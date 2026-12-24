"""The editors of the data beside this one (beside.py): what each serves the other, and an answer that is ahead of the manifest."""

import json
import threading
import urllib.request
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from test_answers import ASKED, FAX, FILE, ON_HAND, asked, made, run  # noqa: F401 - the fixture
from test_data import manifest, project, publish  # noqa: F401 - the fixture

from termloom.apps import beside
from termloom.apps.editing import LocalEditor, Server, make_handler
from termloom.files.config import ConfigError, load_config
from termloom.model import data

pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")
IRI = "https://example.org/acme/def/cross-dock"


@contextmanager
def data_editor(name: str, links: str = '"/#/at/{place}"; rel="edit-form"', status: int = 200):
    """An editor of data, with this source open."""
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            self.send_response(status)
            self.send_header("Location", "http://127.0.0.1:1/")
            self.send_header("Link-Template", links)
            self.end_headers()
            self.wfile.write(json.dumps({"format": "binding-manifest/1", "source": {"name": name}, "tables": []}).encode())

    with serving(ThreadingHTTPServer(("127.0.0.1", 0), Handler)) as at:
        yield at


@contextmanager
def serving(server):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}/"
    finally:
        server.shutdown()
        server.server_close()


def test_an_editor_of_the_data_is_found_by_the_source_it_has_open():
    with data_editor("logistics-mart") as at:
        assert beside.running({"logistics-mart": at}) == {"logistics-mart": {"open": f"{at}#/at/{{place}}"}}
        assert beside.running({"finance-mart": at}) == {}, "another project is open in it"
    assert beside.running({"logistics-mart": at}) == {}, "it was stopped"
    assert beside.running({}) == {}


def test_an_editor_only_gives_links_to_itself():
    with data_editor("m", '"https://evil.example/{place}"; rel="edit-form", "javascript:x{place}"; rel="edit-form"') as at:
        assert beside.running({"m": at}) == {}
    with data_editor("m", status=302) as at:
        assert beside.running({"m": at}) == {}, "a redirect isn't followed"
    here = "http://127.0.0.1:8001/"
    assert beside.offers('"/a?q={x},\\"y"; title="b; c, d"; rel="edit-form", </b>; rel="next", "/c"; rel="create-form"', here) \
        == {"edit-form": here + 'a?q={x},\\"y', "create-form": here + "c"}
    assert set(beside.offers(beside.OFFERS, here)) == {"edit-form", "create-form"}


def test_a_local_file_says_where_to_look(project):  # noqa: F811
    config, local = load_config(project), project / "ontology.local.yaml"
    assert beside.addresses(config) == {"logistics-mart": beside.USUAL}
    for text, found in [("data: {logistics-mart: 'http://localhost:9000'}", {"logistics-mart": "http://localhost:9000/"}),
                        ("data: {logistics-mart: false}", {}), ("", {"logistics-mart": beside.USUAL})]:
        local.write_text(text, encoding="utf-8")
        assert beside.addresses(config) == found
    for text, problem in [("data: {logistics-mart: 'https://evil.example/'}", "an address on this computer"),
                          ("data: {logistics-mart: 'http://127.0.0.1.evil.example/'}", "an address on this computer"),
                          ("data: {mart: 'http://127.0.0.1:1/'}", "no data source 'mart'"), ("data: [x]", "lists the data sources"),
                          ("- x", "lists the data sources"), ("data: {", "can't be read")]:
        local.write_text(text, encoding="utf-8")
        with pytest.raises(ConfigError, match=problem):
            beside.addresses(config)


def test_the_editor_serves_the_digest_of_the_files_as_they_are_now(project):  # noqa: F811
    server = Server(("127.0.0.1", 0), BaseHTTPRequestHandler)
    server.RequestHandlerClass = make_handler(LocalEditor(load_config(project)), server.server_address[1])
    with serving(server) as at:
        def ask():
            with urllib.request.urlopen(at + "api/digest.json") as r:
                return json.loads(r.read()), r.headers["Link-Template"]

        found, links = ask()
        names = {e["iri"]: e["name"] for e in found["entities"]}
        assert found["format"] == "ontology-digest/1" and names[IRI]["en"] == "Cross-dock"
        assert beside.offers(links, at)["edit-form"] == f"{at}edit/#iri={{iri}}"
        path = next(Path(project).rglob("cross-dock.ttl"))
        path.write_text(path.read_text(encoding="utf-8").replace('"Cross-dock"@en', '"Transfer hub"@en'), encoding="utf-8")
        assert {e["iri"]: e["name"] for e in ask()[0]["entities"]}[IRI]["en"] == "Transfer hub", "nothing has to be saved in the editor"


def test_an_answer_can_be_ahead_of_the_manifest(asked, tmp_path):  # noqa: F811
    """Started from the data's own editor: the request isn't in the pinned manifest yet."""
    asks = "What a machine is worth"
    ahead = {"Machine.worth": {"asked": asks, "term": IRI}, "Party.fax": {"asked": "The number of its fax", "no": "Use e-mail."}}
    (asked / FILE).write_text(json.dumps({**ahead, "Stock.on_hand": {"asked": ASKED, "no": "Use Inventory."}}), encoding="utf-8")
    assert {(r["id"], r["asked"]) for r in made(asked)["requests"]} == {
        ("Machine.worth", asks), ("Party.fax", "The number of its fax"), ("Stock.on_hand", ASKED)}
    pull = lambda *wanted: (publish(tmp_path, {**manifest(), "wanted": list(wanted)}), data.pull(load_config(asked)))[1][0]  # noqa: E731
    kept = lambda: set(json.loads((asked / FILE).read_text(encoding="utf-8")))  # noqa: E731
    assert pull(ON_HAND, FAX).answers == [] and kept() == {"Machine.worth", "Party.fax", "Stock.on_hand"}
    assert len(pull(FAX).answers) == 1 and kept() == {"Machine.worth", "Party.fax"}, "this one was asked for, and isn't any more"
    worth = {"id": "Machine.worth", "column": "mart.dim_machine.worth", "description": asks}
    assert pull(FAX, worth).answers == [] and "Machine.worth" in kept()
    assert len(pull(FAX).answers) == 1 and kept() == {"Party.fax"}


def test_the_checks_workflow_writes_its_summary_outside_the_project():
    """In the project, termloom diff would say that the proposal changes that file too."""
    workflow = Path(beside.__file__).parents[1] / "templates/project/_github/workflows/ontology-checks.yml"
    text = workflow.read_text(encoding="utf-8")
    assert text.count("summary.md") == text.count('"$RUNNER_TEMP/summary.md"') > 0


def test_the_files_say_how_the_editors_on_the_websites_open_something(project):  # noqa: F811
    """What a website can't say in a header: the same templates, relative to its address, and only within it."""
    from termloom.files.project import load_project
    from termloom.publishing import digest
    from termloom.publishing.site_views import SiteViews

    config = load_config(project)
    made = digest.make(SiteViews(load_project(config)))["ontology"]
    assert made["links"] == digest.LINKS and made["site"].endswith("/")
    assert beside.offers(beside.OFFERS, "http://127.0.0.1:1/") == {k: f"http://127.0.0.1:1/{v}" for k, v in made["links"].items()}
    site = "https://acme.example/mart/"
    for links, found in [({"edit-form": "edit/#/at/{place}"}, f"{site}edit/#/at/{{place}}"), (None, ""), ([], ""), ({}, ""),
                         ({"edit-form": "https://evil.example/{place}"}, ""), ({"edit-form": "../{place}"}, ""),
                         ({"edit-form": "javascript:x{place}"}, ""), ({"edit-form": "edit/"}, "")]:
        assert data.editor_of({"source": {"name": "m", "site": site, "links": links}}) == found
    assert data.editor_of({"source": {"name": "m", "links": {"edit-form": "edit/{place}"}}}) == ""
