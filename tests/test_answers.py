"""The answers to the terms data asks for (answers.py): from a request in a manifest to the digest the data team pulls."""

import json

import pytest
from test_data import ACME, ACMEO, manifest, project, publish  # noqa: F401 - the fixture
from test_digest import conforms

from termloom.apps.cli import main
from termloom.apps.editing import EditError, LocalEditor, blob_sha
from termloom.changes.routing import MINOR, classify_files
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model import answers, data
from termloom.model.project_data import snapshot
from termloom.publishing import digest
from termloom.publishing.site_views import SiteViews
from termloom.services.validate import _data_checks

ASKED = "The number of units of a SKU in stock at one moment"
ON_HAND = {"id": "Stock.on_hand", "column": "mart.fct_stock.on_hand", "description": ASKED}
FAX = {"id": "Party.fax", "column": "mart.dim_party.fax", "description": "The fax number of a party"}
FILE = "data/logistics-mart.answers.json"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


@pytest.fixture
def asked(project, tmp_path):  # noqa: F811
    publish(tmp_path, {**manifest(), "wanted": [ON_HAND, FAX]})
    data.pull(load_config(project))
    return project


def run(project, *args) -> int:  # noqa: F811
    return main(["-C", str(project), *args])


def made(project) -> dict:  # noqa: F811
    return digest.make(SiteViews(load_project(load_config(project))))


def open_ones(project) -> list[str]:  # noqa: F811
    return [r.id for r in data.requests(load_project(load_config(project))) if r.answer is None]


def test_a_new_term_answers_the_request_it_was_made_for(asked, capsys):
    assert "requests" not in made(asked)
    assert run(asked, "add", "--module", "warehousing", "--label", "Quantity on hand", "--definition", ASKED + ".",
               "--answers", "logistics-mart/Stock.on_hand") == 0
    assert "It answers logistics-mart/Stock.on_hand" in capsys.readouterr().out
    iri = f"{ACME}quantity-on-hand"
    assert json.loads((asked / FILE).read_text(encoding="utf-8")) == {"Stock.on_hand": {"asked": ASKED, "term": iri}}
    found = made(asked)
    assert found["requests"] == [{"source": "logistics-mart", "id": "Stock.on_hand", "asked": ASKED, "status": "answered", "iri": iri}]
    schema = json.loads((digest.PACKAGE / "schemas/ontology-digest-1.schema.json").read_text(encoding="utf-8"))
    assert conforms(found, schema, schema) == [] and json.loads(digest.dumps(found)) == found
    assert open_ones(asked) == ["Party.fax"]


def test_an_answer_can_be_a_term_that_is_there_or_a_no(asked, capsys):
    assert run(asked, "data", "answer", "Stock.on_hand", "Shipping unit") == 1
    assert "acme:shipping-unit, acmeo:ShippingUnit. Use one of these" in capsys.readouterr().err  # a term and a class
    assert run(asked, "data", "answer", "Stock.on_hand", "acmeo:grossWeight") == 0
    assert run(asked, "data", "answer", "logistics-mart/Party.fax", "--no", "Nobody uses it.") == 0
    assert [(r["id"], r.get("iri"), r.get("why")) for r in made(asked)["requests"]] == [
        ("Party.fax", None, "Nobody uses it."), ("Stock.on_hand", f"{ACMEO}grossWeight", None)]
    capsys.readouterr()
    assert run(asked, "data", "requests") == 0
    said = capsys.readouterr().out
    assert "no term: Nobody uses it." in said and "answered: gross weight (acmeo:grossWeight)" in said and "open" not in said
    assert run(asked, "data", "answer", "Party.fax", "--reopen") == 0
    assert open_ones(asked) == ["Party.fax"]
    assert run(asked, "data", "answer", "Stock.on_hand", "--reopen") == 0
    assert not (asked / FILE).exists(), "without answers there is no file"


@pytest.mark.parametrize("args", [("Nobody.asked", "shipment"), ("Party.fax", "no-such-term"), ("Party.fax",),
                                  ("Party.fax", "shipment", "--no", "both")])
def test_what_cannot_be_an_answer_is_refused(asked, capsys, args):
    assert run(asked, "data", "answer", *args) in (1, 2)
    assert capsys.readouterr().err and not (asked / FILE).exists()


def test_a_term_for_a_request_nobody_made_is_not_added(asked, capsys):
    assert run(asked, "add", "--module", "warehousing", "--label", "Fill rate", "--answers", "Nobody.asked") == 1
    assert "termloom data requests" in capsys.readouterr().err
    assert not list(asked.rglob("fill-rate.ttl"))


def test_an_answer_is_to_the_words_of_the_request(asked, tmp_path, capsys):
    run(asked, "data", "answer", "Stock.on_hand", "shipment")
    run(asked, "data", "answer", "Party.fax", "--no", "Nobody uses it.")
    publish(tmp_path, {**manifest(), "wanted": [{**ON_HAND, "description": "The stock at the end of a day"}]})
    capsys.readouterr()
    assert run(asked, "data", "pull") == 0
    said = capsys.readouterr().out
    assert "asked again, in other words: Stock.on_hand" in said
    assert "no longer asked for: Party.fax, which was answered with a no (Nobody uses it.)" in said
    assert "1 new request for a term: mart.fct_stock.on_hand" in said
    assert not (asked / FILE).exists() and "requests" not in made(asked)


def test_an_identifier_alone_makes_no_new_request():
    old = {**manifest(), "wanted": [{k: v for k, v in ON_HAND.items() if k != "id"}]}
    assert data.changes(old, {**manifest(), "wanted": [ON_HAND]}) == []


def test_an_answer_follows_the_term_and_goes_with_it(asked):
    config = load_config(asked)
    [request, _] = data.requests(load_project(config))
    data.answer(config, request, term=f"{ACME}no-such-term")
    issues = []
    _data_checks(load_project(config), issues)
    [issue] = [i for i in issues if i.rule == "data-answers"]
    assert "isn't in the vocabulary" in issue.message and "open again" in issue.message
    assert open_ones(asked) == ["Stock.on_hand", "Party.fax"] and "requests" not in made(asked)
    data.answer(config, request, term=f"{ACME}shipment")
    assert run(asked, "rename", "shipment", "consignment-unit") == 0
    assert made(asked)["requests"][0]["iri"] == f"{ACME}consignment-unit"


def test_a_broken_file_is_said_and_answers_nothing(asked):
    (asked / FILE).write_text('{"Party.fax": {"asked": "x"}}', encoding="utf-8")
    issues = []
    _data_checks(load_project(load_config(asked)), issues)
    assert [(i.rule, i.severity) for i in issues if i.rule == "data-answers"] == [("data-answers", "error")]
    assert len(open_ones(asked)) == 2


@pytest.mark.parametrize("publishes", ["counts", "impact-only"])
def test_a_source_that_shows_no_names_has_no_requests_in_the_digest(asked, publishes):
    run(asked, "data", "answer", "Stock.on_hand", "shipment")
    with (asked / "ontology.yaml").open("a", encoding="utf-8") as f:
        f.write(f"    publish: {publishes}\n")
    assert "requests" not in made(asked)
    assert all("answers" not in d for d in snapshot(load_config(asked), published=True)["data"])


def test_the_website_shows_the_answers(asked, tmp_path):
    from termloom.publishing.site import SiteBuilder

    run(asked, "data", "answer", "Stock.on_hand", "shipment")
    run(asked, "data", "answer", "Party.fax", "--no", "Nobody <b>uses</b> it.")
    SiteBuilder(load_project(load_config(asked)), tmp_path / "site").build(full=True)
    page = (tmp_path / "site/data/logistics-mart.html").read_text(encoding="utf-8")
    assert '<strong>Answered:</strong> <a href="../c/shipment.html">Shipment</a>' in page
    assert "<strong>No term:</strong> Nobody &lt;b&gt;uses&lt;/b&gt; it." in page


def test_the_editor_saves_an_answer_with_the_term(asked):
    config = load_config(asked)
    editor = LocalEditor(config)
    text = answers.dumps({"Party.fax": {"asked": FAX["description"], "no": "Geen – één keer gevraagd."}})
    editor.write(FILE, text, None)
    assert (asked / FILE).read_text(encoding="utf-8") == text
    assert snapshot(config)["data"][0]["answers"]["Party.fax"]["no"].startswith("Geen")
    with pytest.raises(EditError, match="can't be saved"):
        editor.write(FILE, '{"Party.fax": {}}', blob_sha(text.encode()))
    with pytest.raises(EditError, match="differently"):
        editor.write(FILE, json.dumps(json.loads(text)), blob_sha(text.encode()))
    for other in ("data/logistics-mart.bindings.json", "data/unknown.answers.json", "data/../data/x.answers.json"):
        with pytest.raises(EditError, match="Not a term"):
            editor.write(other, text, None)
    editor.commit([{"path": FILE, "text": None, "sha": blob_sha(text.encode())}])
    assert not (asked / FILE).exists() and data.file_of(config, config.data[0]).is_file()


def test_an_answer_is_a_minor_change(asked):
    [reason] = classify_files(load_config(asked), [FILE])
    assert reason.level == MINOR and "answers what data asks for" in reason.text
