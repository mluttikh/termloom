"""Data that uses the vocabulary: the data sources' binding manifests (data.py), pulled, summarised and checked."""

import json
import re
import shutil
from pathlib import Path

import pytest
from test_digest import conforms

from termloom.apps.cli import main
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project
from termloom.model import data
from termloom.services.validate import _data_checks

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
ACME, ACMEO = "https://example.org/acme/def/", "https://example.org/acme/def/ontology/"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


def manifest(version: str = "2.3.0", *, extra_columns: tuple = (), tables: tuple = ()) -> dict:
    """A manifest as varda writes it: a fact table of shipments, with a coded column and a measure."""
    columns = [
        {"name": "shipper_key", "type": "integer", "required": True, "role": "foreign_key",
         "joins": "mart.dim_party", "on": "party_key", "is": f"{ACMEO}hasShipper"},
        {"name": "mode", "type": "string", "role": "degenerate_dimension", "codes": "TransportModeCode"},
        {"name": "weight", "type": "decimal", "role": "measure", "unit": "kg", "additivity": "additive",
         "about": [{"iri": f"{ACMEO}grossWeight", "match": "close"}]},
        *extra_columns,
    ]
    return {
        "format": "binding-manifest/1",
        "source": {"name": "logistics-mart", "version": version, "engine": "postgres", "schema": "mart",
                   "producer": "varda"},
        "ontologies": [{"name": "acme", "title": "Acme", "version": "1.5.0"}],
        "tables": [{"name": "mart.fct_shipment", "model": "FctShipment", "role": "fact",
                    "grain": ["shipment_number"], "is": f"{ACMEO}Shipment", "columns": columns},
                   {"name": "mart.dim_party", "role": "dimension", "is": f"{ACMEO}Party",
                    "columns": [{"name": "party_key", "type": "integer", "role": "surrogate_key",
                                 "unbound": "technical"}]},
                   *tables],
        "code_lists": [{"name": "TransportModeCode", "kinds_of": f"{ACME}transport-mode",
                        "codes": [{"code": "ROAD", "means": f"{ACME}road-transport", "title": "Road"},
                                  {"code": "RAIL", "means": f"{ACME}rail-transport", "title": "Rail"}]}],
    }


@pytest.fixture
def project(tmp_path):
    """The example, with its data source's manifest replaced by a file beside it, and not pulled yet."""
    root = tmp_path / "demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom", "data"))
    (tmp_path / "bindings.json").write_text(json.dumps(manifest()), encoding="utf-8")
    config = root / "ontology.yaml"
    text = config.read_text(encoding="utf-8").split("\n# Data sources")[0]  # the example's own source: replaced
    config.write_text(text + f"\ndata:\n  - name: logistics-mart\n    manifest: {tmp_path / 'bindings.json'}\n",
                      encoding="utf-8")
    return root


def publish(tmp_path: Path, value: dict) -> None:
    (tmp_path / "bindings.json").write_text(json.dumps(value), encoding="utf-8")


def test_the_manifest_schema_describes_what_varda_writes():
    schema = json.loads(data.SCHEMA.read_text(encoding="utf-8"))
    assert schema["properties"]["format"]["const"] == data.FORMAT
    assert conforms(manifest(), schema, schema) == []
    assert conforms(on_its_own_site(manifest()), schema, schema) == []
    wrong = manifest()
    wrong["tables"][0]["columns"][2]["additivity"] = "summable"
    assert conforms(wrong, schema, schema) == ["$.tables[0].columns[2].additivity: 'summable' not one of "
                                               "['additive', 'semi_additive', 'non_additive']"]


def test_a_data_source_is_listed_in_ontology_yaml(project):
    (source,) = load_config(project).data
    assert (source.name, source.title, source.publish) == ("logistics-mart", "logistics-mart", "full")
    text = (project / "ontology.yaml").read_text(encoding="utf-8")
    (project / "ontology.yaml").write_text(text + "    publish: everything\n", encoding="utf-8")
    with pytest.raises(ConfigError, match="publish must be full, names, counts or impact-only"):
        load_config(project)
    (project / "ontology.yaml").write_text(text + "  - name: logistics-mart\n    manifest: x.json\n", encoding="utf-8")
    with pytest.raises(ConfigError, match="listed twice"):
        load_config(project)


def test_a_reader_refuses_another_format():
    with pytest.raises(data.DataError, match="termloom reads binding-manifest/1"):
        data.read(json.dumps({**manifest(), "format": "binding-manifest/2"}), "x.json")
    with pytest.raises(data.DataError, match="doesn't name its source"):
        data.read(json.dumps({**manifest(), "source": {}}), "x.json")
    assert data.read(json.dumps({**manifest(), "format": "binding-manifest/1.1"}), "x.json")


def test_every_use_of_an_entity_is_found():
    found = data.by_entity(manifest())
    assert [u.place for u in found[f"{ACMEO}Shipment"]] == ["mart.fct_shipment"]
    assert [(u.place, u.how) for u in found[f"{ACMEO}grossWeight"]] == [("mart.fct_shipment.weight", "about")]
    assert [u.place for u in found[f"{ACME}road-transport"]] == ["mart.fct_shipment.mode (code ROAD)"]
    assert [u.how for u in found[f"{ACME}transport-mode"]] == ["codes"]
    many = [data.Use("x", f"mart.t{i}") for i in range(7)]
    assert data.places(many) == "mart.t0, mart.t1, mart.t2, mart.t3, mart.t4 and 2 more"


def test_a_pull_pins_the_manifest_and_says_what_changed(project, tmp_path):
    cfg = load_config(project)
    (first,) = data.pull(cfg)
    assert (first.old, first.new, first.unchanged) == (None, "2.3.0", False)
    pinned = project / "data" / "logistics-mart.bindings.json"
    assert json.loads(pinned.read_text(encoding="utf-8")) == manifest()
    assert data.pull(cfg)[0].unchanged

    publish(tmp_path, manifest("2.4.0", extra_columns=(
        {"name": "packaging", "type": "string", "is": f"{ACME}package-unit"},
        {"name": "gross", "type": "decimal", "about": [{"iri": f"{ACMEO}grossWeight", "match": "exact"}]},
    ), tables=({"name": "mart.dim_carrier", "is": f"{ACMEO}Carrier", "columns": []},)))
    (second,) = data.pull(cfg, "logistics-mart", lambda iri: iri.rsplit("/", 1)[-1])
    assert (second.old, second.new) == ("2.3.0", "2.4.0")
    assert second.changes == [
        "1 new table: mart.dim_carrier",
        "2 new columns: mart.fct_shipment.gross, mart.fct_shipment.packaging",
        "now used: Carrier, by 1 place",
        "1 more place uses grossWeight",
        "now used: package-unit, by 1 place",
    ]
    with pytest.raises(data.DataError, match="no data source 'warehouse'"):
        data.pull(cfg, "warehouse")


def test_the_checks_follow_what_data_uses(project, tmp_path):
    def found() -> list[tuple[str, str]]:
        issues = []
        _data_checks(load_project(load_config(project)), issues)
        return [(i.rule, i.message) for i in issues]

    assert found() == [("data-not-pulled", "Data source 'logistics-mart' isn't pulled yet, so the checks don't know "
                        "what it uses. Run 'termloom data pull logistics-mart' and commit "
                        "data/logistics-mart.bindings.json.")]
    data.pull(load_config(project))
    assert found() == []

    # Data uses a retired term, and one that was deleted.
    publish(tmp_path, manifest(extra_columns=(
        {"name": "packaging", "type": "string", "is": f"{ACME}package-unit"},
        {"name": "teleport", "type": "string", "about": [{"iri": f"{ACME}teleportation", "match": "exact"}]},
        {"name": "web", "type": "string", "is": "https://schema.org/url"},
    )))
    data.pull(load_config(project))
    (missing, retired) = sorted(found())
    assert missing == ("data-missing", "acme:teleportation isn't in the vocabulary, but logistics-mart 2.3.0 uses it: "
                       "mart.fct_shipment.teleport. Put it back and deprecate it instead, so the data team learns "
                       "what to use in its place.")
    assert retired[0] == "data-retired"
    assert retired[1].startswith("Package unit (acme:package-unit) is deprecated, but logistics-mart 2.3.0 still "
                                 "uses it: mart.fct_shipment.packaging. They'll be told to use Shipping unit")

    (project / "data" / "logistics-mart.bindings.json").write_text("{", encoding="utf-8")
    assert [r for r, _ in found()] == ["data-manifest"]


def test_the_command_pulls_and_lists(project, capsys):
    assert main(["-C", str(project), "data", "list"]) == 0
    assert "not pulled yet" in capsys.readouterr().out
    assert main(["-C", str(project), "data", "pull"]) == 0
    assert "logistics-mart: 2.3.0, pinned in data/logistics-mart.bindings.json." in capsys.readouterr().out
    assert main(["-C", str(project), "data", "pull", "logistics-mart"]) == 0
    assert "logistics-mart: 2.3.0, unchanged." in capsys.readouterr().out
    assert main(["-C", str(project), "data", "list"]) == 0
    assert "2.3.0: 2 tables, 4 columns, 7 entities used" in capsys.readouterr().out
    assert main(["-C", str(project), "data", "pull", "warehouse"]) == 2


def test_a_check_says_what_is_newer_and_changes_nothing(project, tmp_path, capsys):
    check = ["-C", str(project), "data", "pull", "--check"]
    pinned = project / "data" / "logistics-mart.bindings.json"
    assert main(check) == 1
    assert "logistics-mart: not pulled yet, and 2.3.0 is there." in capsys.readouterr().out
    assert not pinned.exists()
    assert main(check[:-1]) == 0
    capsys.readouterr()
    assert main(check) == 0
    assert capsys.readouterr().out == "logistics-mart: 2.3.0, up to date.\n"
    before = pinned.read_bytes()

    more = ({"name": "packaging", "type": "string", "is": f"{ACME}package-unit"},)
    publish(tmp_path, manifest("2.4.0", extra_columns=more))
    assert main(check) == 1
    said = capsys.readouterr().out
    assert "logistics-mart: 2.3.0 is pinned, and 2.4.0 is there now." in said
    assert "  1 new column: mart.fct_shipment.packaging" in said
    assert "Run 'termloom data pull'" in said
    # The same version can change too, when a team forgets to give it another.
    publish(tmp_path, manifest("2.3.0", extra_columns=more))
    assert main(check) == 1
    assert "2.3.0 is pinned, and it has changed since." in capsys.readouterr().out
    assert pinned.read_bytes() == before


def test_doctor_says_that_the_pinned_file_is_old(project, tmp_path):
    from termloom.apps.doctor import Doctor

    def said() -> list[tuple[str, str]]:
        return [(c.status, c.message) for c in Doctor(load_config(project), None).run() if c.area == "Data"]

    data.pull(load_config(project))
    assert said() == [("ok", "logistics-mart: 2.3.0 is pinned, and there is nothing newer.")]
    publish(tmp_path, manifest("2.4.0"))
    assert said() == [("warn", "logistics-mart: 2.3.0 is pinned, and 2.4.0 is there now. "
                       "The checks don't know what it uses now.")]
    (tmp_path / "bindings.json").unlink()
    ((status, message),) = said()
    assert status == "warn"
    assert "Can't see whether logistics-mart has something newer: No such file" in message


# -- on the website -----------------------------------------------------------------------------------------


def built(project, tmp_path, publish: str = "full", change=None) -> Path:
    """The example's website, with the data source shown as `publish` says; `change` edits its manifest first."""
    from termloom.publishing.site import SiteBuilder

    publish_to = tmp_path / "bindings.json"
    value = manifest(extra_columns=({"name": "packaging", "type": "string", "is": f"{ACME}package-unit",
                                     "description": "How the goods are packed."},))
    value["tables"][0]["description"] = "Every shipment sent."
    value["wanted"] = [{"column": "mart.fct_shipment.temp_c", "description": "The temperature kept at."}]
    publish_to.write_text(json.dumps(change(value) if change else value), encoding="utf-8")
    with (project / "ontology.yaml").open("a", encoding="utf-8") as f:
        f.write(f"    title: Logistics data mart\n    publish: {publish}\n")
    cfg = load_config(project)
    data.pull(cfg)
    out = tmp_path / "site"
    SiteBuilder(load_project(cfg), out).build(full=True)
    return out


def text(path: Path) -> str:
    import html
    import re

    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", path.read_text(encoding="utf-8"))))


def test_the_website_shows_where_data_uses_each_entity(project, tmp_path):
    out = built(project, tmp_path)
    assert "In the data Logistics data mart 2.3.0: 1 place mart.fct_shipment.mode holds the code ROAD for it" \
        in text(out / "c/road-transport.html")
    assert "mart.fct_shipment.packaging is it" in text(out / "c/package-unit.html")
    assert "mart.fct_shipment.weight is close to it" in text(out / "o/grossWeight.html")
    assert "mart.fct_shipment has a row for each (through Shipment )" in text(out / "c/shipment.html")
    assert "In the data" not in text(out / "c/air-transport.html")

    table = text(out / "data/logistics-mart/mart.fct_shipment.html")
    assert "Every shipment sent." in table and "How the goods are packed." in table
    assert "is Package unit Deprecated" in table  # the status badge, in sentence case
    assert "codes, each a kind of Transport mode : ROAD Road transport RAIL Rail transport" in table
    assert "joins mart.dim_party on party_key Many-to-one: exactly one Shipper per Shipment; any number" in table
    source = text(out / "data/logistics-mart.html")
    assert "Asked for" in source and "mart.fct_shipment.temp_c : The temperature kept at." in source
    assert switch(out / "c/shipment.html")[1] == ("Data", "../data/index.html", False)

    api = json.loads((out / "api/data.json").read_text(encoding="utf-8"))
    assert api["sources"][0] == {"name": "logistics-mart", "title": "Logistics data mart", "version": "2.3.0",
                                 "publish": "full", "page": "data/logistics-mart.html", "tables": 2, "columns": 5}
    assert api["entities"][f"{ACME}road-transport"] == [
        {"source": "logistics-mart", "table": "mart.fct_shipment", "column": "mode", "how": "code", "code": "ROAD"}]
    assert json.loads((out / "api/index.json").read_text(encoding="utf-8"))["data"] == "api/data.json"
    assert "## Data that uses the vocabulary" in (out / "llms.txt").read_text(encoding="utf-8")
    index = "".join(p.read_text(encoding="utf-8") for p in (out / "search").rglob("*") if p.is_file())
    assert "mart.fct_shipment.weight" in index


# What varda adds to a manifest when the data's documentation has an address of its own.
ELSEWHERE = {"site": "https://data.example.org/mart", "table": {"title": "Shipment", "owner": "Transport",
                                                                "page": "tables/shipment.html"},
             "column": "tables/shipment.html#mode"}


def on_its_own_site(value: dict, site: str = ELSEWHERE["site"]) -> dict:
    value["source"]["site"] = site
    value["tables"][0].update(ELSEWHERE["table"])
    value["tables"][0]["columns"][1]["page"] = ELSEWHERE["column"]
    return value


def test_a_term_links_to_the_table_on_the_datas_own_website(project, tmp_path):
    out = built(project, tmp_path, change=on_its_own_site)
    term = (out / "c/road-transport.html").read_text(encoding="utf-8")
    assert '<a href="https://data.example.org/mart/tables/shipment.html#mode" data-card=' in term
    assert "Shipment ( mart.fct_shipment.mode ) holds the code ROAD for it Owner: Transport" in text(out / "c/road-transport.html")
    # A column without a place of its own there: its table's page. A table without a page there: the one here.
    assert 'href="https://data.example.org/mart/tables/shipment.html" data-card=' in \
        (out / "o/grossWeight.html").read_text(encoding="utf-8")
    assert '<a href="../data/logistics-mart/mart.dim_party.html" data-card="../data/logistics-mart/mart.dim_party.json">' in \
        (out / "o/Party.html").read_text(encoding="utf-8")
    # The pages here say where it is, and who answers for it.
    assert 'href="https://data.example.org/mart/">its website</a>' in \
        (out / "data/logistics-mart.html").read_text(encoding="utf-8")
    assert "Shipment mart.fct_shipment Transport Fact table" in text(out / "data/logistics-mart.html")
    assert '<a href="https://data.example.org/mart/tables/shipment.html" data-card=' in \
        (out / "data/logistics-mart.html").read_text(encoding="utf-8")
    api = json.loads((out / "api/data.json").read_text(encoding="utf-8"))
    assert api["sources"][0]["site"] == "https://data.example.org/mart/"
    assert api["entities"][f"{ACME}road-transport"][0]["page"] == "https://data.example.org/mart/tables/shipment.html#mode"


def test_a_table_has_one_page(project, tmp_path):
    """The address a table has here sends readers on to its page on the data's own website, to the column they came
    for; and nothing here links to the old address."""
    out = built(project, tmp_path, change=on_its_own_site)
    old = (out / "data/logistics-mart/mart.fct_shipment.html").read_text(encoding="utf-8")
    there = "https://data.example.org/mart/tables/shipment.html"
    assert f'<meta http-equiv="refresh" content="0; url={there}">' in old and f'<link rel="canonical" href="{there}">' in old
    assert f'var p={{"mode": "{there}#mode"}}' in old and f'location.replace(Object.prototype.hasOwnProperty.call(p,h)?p[h]:"{there}")' in old
    assert "Shipment (mart.fct_shipment) is on the website of Logistics data mart." in text(out / "data/logistics-mart/mart.fct_shipment.html").replace("</a>", "")
    assert "<table" not in old
    # The other table has no page there: it keeps the one here.
    assert "party_key" in text(out / "data/logistics-mart/mart.dim_party.html")
    for page in [*out.rglob("*.html"), *(out / "search").rglob("*.js")]:
        assert "logistics-mart/mart.fct_shipment.html" not in page.read_text(encoding="utf-8"), page
    index = "".join(p.read_text(encoding="utf-8") for p in (out / "search").rglob("*.js"))
    assert f'"{there}#mode"' in index and f'"{there}"' in index and '"data/logistics-mart/mart.dim_party.html"' in index


def test_a_name_from_a_manifest_cannot_become_a_script(project, tmp_path):
    def change(value: dict) -> dict:
        on_its_own_site(value)
        value["tables"][0]["title"] = "</script><script>alert(1)</script>"
        value["tables"][0]["columns"][1]["page"] = "tables/shipment.html#</script><script>alert(1)</script>"
        return value

    out = built(project, tmp_path, change=change)
    old = (out / "data/logistics-mart/mart.fct_shipment.html").read_text(encoding="utf-8")
    assert old.count("<script>") == 1 and old.count("</script>") == 1


def test_a_link_to_a_table_has_a_card(project, tmp_path):
    """What the website shows when someone points at the link: from a file here, also when the table's page isn't."""
    out = built(project, tmp_path, change=on_its_own_site)
    term = (out / "c/road-transport.html").read_text(encoding="utf-8")
    assert 'data-card="../data/logistics-mart/mart.fct_shipment.json" data-column="mode">Shipment</a>' in term
    assert 'data-card="../data/logistics-mart/mart.dim_party.json">' in (out / "data/logistics-mart.html").read_text(encoding="utf-8")
    card = json.loads((out / "data/logistics-mart/mart.fct_shipment.json").read_text(encoding="utf-8"))
    assert {k: v for k, v in card.items() if k != "columns"} == {
        "name": "mart.fct_shipment", "title": "Shipment", "kind": "Fact table", "source": "Logistics data mart",
        "owner": "Transport", "grain": ["shipment_number"], "description": "Every shipment sent."}
    assert card["columns"]["weight"] == {"type": "decimal", "unit": "kg"}
    assert card["columns"]["packaging"]["description"] == "How the goods are packed."
    app = (out / "assets/app.js").read_text(encoding="utf-8")
    assert "a.dataset.card" in app and "fillTable(d, a.dataset.column)" in app


def test_a_card_says_no_more_than_the_source_publishes(project, tmp_path):
    out = built(project, tmp_path, "names", change=on_its_own_site)
    said = (out / "data/logistics-mart/mart.fct_shipment.json").read_text(encoding="utf-8")
    assert "mode" in said and not any(x in said for x in ("owner", "Transport", "description", "Every shipment"))


def test_counts_give_no_cards(project, tmp_path):
    out = built(project, tmp_path, "counts")
    assert not list((out / "data").rglob("*.json"))


def test_the_search_finds_a_table_by_the_other_names_of_what_it_means(project, tmp_path):
    from termloom.model import engine
    from termloom.publishing.data_site import DataSite
    from termloom.publishing.site import SiteBuilder

    built(project, tmp_path, change=on_its_own_site)
    site = DataSite(SiteBuilder(load_project(load_config(project)), tmp_path / "again"))
    [table] = [e for e in site.search_entries() if e["l"] == "Shipment"]
    assert "consignment" in table["s"] and "mart.fct_shipment" in table["s"]
    assert table["m"] == "Logistics data mart · table mart.fct_shipment"
    files = engine.module("sitesearch").call("indexFiles", {"entries": site.search_entries()})
    assert "consignment" in "".join(files.values())


def switch(page: Path) -> list[tuple[str, str, bool]]:
    """The top bar's switch: each side's name, where it goes, and whether you are there."""
    found = re.search(r'<nav class="site-switch"[^>]*>(.*?)</nav>', page.read_text(encoding="utf-8"))
    return [(name, href, "aria-current" in rest) for href, rest, name in
            re.findall(r'<a href="([^"]*)"([^>]*)>(\w+)</a>', found[1])] if found else []


def test_the_top_bar_switches_to_the_data(project, tmp_path):
    out = built(project, tmp_path)
    assert switch(out / "index.html") == [("Vocabulary", "index.html", True), ("Data", "data/index.html", False)]
    assert switch(out / "data/logistics-mart.html") == [("Vocabulary", "../index.html", False), ("Data", "../data/index.html", True)]
    home = (out / "index.html").read_text(encoding="utf-8")
    assert "Data sources</a>" not in home  # the switch goes there already
    assert 'aria-label="Search terms, articles and tables"' in (out / "terms.html").read_text(encoding="utf-8")


def test_the_switch_goes_to_the_datas_own_website(project, tmp_path):
    """The list of sources is then under Explore."""
    out = built(project, tmp_path, change=on_its_own_site)
    assert switch(out / "c/shipment.html") == [("Vocabulary", "../index.html", True), ("Data", "https://data.example.org/mart/", False)]
    listed = out / "data/index.html"
    assert switch(listed)[0] == ("Vocabulary", "../index.html", True)
    assert '<a href="../data/index.html" aria-current="page">Data sources</a>' in listed.read_text(encoding="utf-8")


def test_names_say_no_owner(project, tmp_path):
    out = built(project, tmp_path, "names", change=on_its_own_site)
    assert "Shipment ( mart.fct_shipment.mode )" in text(out / "c/road-transport.html")
    for page in ("c/road-transport.html", "data/logistics-mart.html", "data/logistics-mart/mart.fct_shipment.html"):
        assert "Transport</td>" not in (out / page).read_text(encoding="utf-8")
        assert "wner: Transport" not in text(out / page)


@pytest.mark.parametrize("site", ["javascript:alert(1)//", "data.example.org", "//data.example.org/", "https://", ""])
def test_only_an_address_on_the_web_becomes_a_link(site):
    value = on_its_own_site(manifest(), site)
    assert data.website(value) == ""
    assert data.page_of(value, value["tables"][0]) == ""


@pytest.mark.parametrize("page", ["https://elsewhere.example.org/x.html", "//elsewhere.example.org/x.html", "../x.html",
                                  "javascript:alert(1)", ""])
def test_a_page_is_on_the_sources_own_website(page):
    value = on_its_own_site(manifest())
    assert data.page_of(value, {"page": page}) == ""
    assert data.page_of(value, {"page": page}, value["tables"][0]) == "https://data.example.org/mart/tables/shipment.html"


def test_a_source_shows_only_what_it_publishes(project, tmp_path):
    out = built(project, tmp_path, "counts")
    assert "Logistics data mart 2.3.0: used 1 time" in text(out / "c/road-transport.html")
    assert "mart.fct_shipment" not in text(out / "c/road-transport.html")
    assert not (out / "data/logistics-mart").exists()
    assert "doesn't publish its tables and columns" in text(out / "data/logistics-mart.html")
    api = json.loads((out / "api/data.json").read_text(encoding="utf-8"))
    assert api["entities"][f"{ACME}road-transport"] == [{"source": "logistics-mart", "count": 1}]
    index = "".join(p.read_text(encoding="utf-8") for p in (out / "search").rglob("*") if p.is_file())
    assert "mart.fct_shipment" not in index


def test_an_amount_with_a_currency_per_row_says_what_adds_up(project, tmp_path):
    def value(additivity: str, *over: str, **more) -> dict:
        return {"name": f"{additivity}_value", "type": "decimal", "role": "measure", "additivity": additivity,
                "unit_from": "currency_key", "not_summed_over": [*over, "currency_key"], **more}

    said = manifest(extra_columns=(value("additive"), value("semi_additive", "date_key", aggregate="last"), value("non_additive")))
    schema = json.loads(data.SCHEMA.read_text(encoding="utf-8"))
    assert conforms(said, schema, schema) == []
    page = text(built(project, tmp_path, change=lambda _: said) / "data/logistics-mart/mart.fct_shipment.html")
    assert "decimal, in the unit that currency_key gives" in page
    # The last value goes with the date, never with the currency.
    assert "Don't sum across date_key ; take the last value. Add up or compare only rows with the same currency_key ." in page
    assert "Don't sum. Compare only rows with the same currency_key ." in page
    assert page.count("only rows with the same") == 3


def test_a_column_can_be_about_a_thing_whose_number_is_in_the_row(project, tmp_path):
    """A unit's shipper is the shipper of its shipment, whose number is in each unit. The relationship is right, then."""
    from termloom.services.validate import validate

    def scans(of: dict | None) -> dict:
        shipper = {"name": "shipper_key", "type": "integer", "required": True, "role": "foreign_key",
                   "joins": "mart.dim_party", "on": "party_key", "is": f"{ACMEO}hasShipper", **({"of": of} if of else {})}
        return manifest(tables=({"name": "mart.fct_scan", "role": "fact", "is": f"{ACMEO}ShippingUnit", "columns": [
            {"name": "shipment_number", "type": "string", "role": "degenerate_dimension"}, shipper]},))

    def said() -> list[str]:
        config = load_config(project)
        data.pull(config)
        return [i.message for i in validate(load_project(config)) if "fct_scan" in i.message and i.rule == "data-relationship"]

    publish(tmp_path, scans(None))
    [found] = said()
    assert "whose rows are Shipping units" in found
    thing = {"column": "shipment_number", "is": f"{ACMEO}Shipment"}
    schema = json.loads(data.SCHEMA.read_text(encoding="utf-8"))
    assert conforms(scans(thing), schema, schema) == []
    publish(tmp_path, scans(thing))
    assert said() == []
    [_, join] = data.joins(scans(thing))
    assert join["from"] == f"{ACMEO}Shipment" and join["by"] == "shipment_number"
    publish(tmp_path, scans({"column": "carrier_number", "is": f"{ACMEO}Carrier"}))
    [found] = said()
    assert "where each carrier_number is a Carrier, joined to" in found
    table = text(built(project, tmp_path, change=lambda _: scans(thing)) / "data/logistics-mart/mart.fct_scan.html")
    assert "of the Shipment with this shipment_number joins mart.dim_party" in table


def test_names_leave_out_the_descriptions_and_impact_only_shows_nothing(project, tmp_path):
    from termloom.publishing.data_site import sources

    out = built(project, tmp_path, "names")
    table = text(out / "data/logistics-mart/mart.fct_shipment.html")
    assert "mart.fct_shipment.packaging" not in table  # columns are rows of the table, by name
    assert "packaging" in table and "How the goods are packed." not in table and "Every shipment sent." not in table
    text_ = (project / "ontology.yaml").read_text(encoding="utf-8").replace("publish: names", "publish: impact-only")
    (project / "ontology.yaml").write_text(text_, encoding="utf-8")

    class Builder:  # what sources() reads of a SiteBuilder
        cfg = load_config(project)

    assert sources(Builder()) == []


def test_the_example_pins_what_its_data_source_publishes():
    """The example's data source: its pinned manifest is the one it publishes, and the vocabulary has everything
    it uses (run `termloom -C examples/acme-logistics data pull` after changing the data source)."""
    cfg = load_config(DEMO)
    (source,) = cfg.data
    published = data.read(data.fetch(cfg, source.manifest), source.manifest)
    assert json.loads(data.file_of(cfg, source).read_text(encoding="utf-8")) == published
    issues = []
    _data_checks(load_project(cfg), issues)
    assert issues == []


def test_the_editor_learns_where_data_uses_each_entity(project, tmp_path):
    from termloom.model.project_data import snapshot

    publish(tmp_path, {**manifest(), "wanted": [{"column": "mart.fct_shipment.co2", "description": "CO2 emitted."}]})
    config = load_config(project)
    data.pull(config)
    [mine] = snapshot(config)["data"]
    assert mine["label"] == "logistics-mart 2.3.0" and mine["wanted"] == [{"column": "mart.fct_shipment.co2",
                                                                           "description": "CO2 emitted."}]
    assert mine["uses"][f"{ACME}road-transport"] == [{"table": "mart.fct_shipment", "column": "mode", "how": "code",
                                                      "code": "ROAD"}]
    # its foreign keys, with the classes of both tables' rows: the relationship checks (relationships.js) read them
    assert mine["joins"] == [{"table": "mart.fct_shipment", "column": "shipper_key", "is": f"{ACMEO}hasShipper",
                              "joins": "mart.dim_party", "on": "party_key", "required": True,
                              "from": f"{ACMEO}Shipment", "to": f"{ACMEO}Party"}]
    # The editor published with the website shows of a source only what the website may: names, or how many.
    assert snapshot(config, published=True)["data"] == [mine]
    config.data[0].publish = "impact-only"
    [hidden] = snapshot(config, published=True)["data"]
    assert "uses" not in hidden and "wanted" not in hidden
    assert hidden["counts"][f"{ACME}road-transport"] == 1 and hidden["counts"][f"{ACMEO}Shipment"] == 1
    assert "joins" not in hidden, "the names of its tables and columns aren't shown either"
    assert snapshot(config)["data"] == [mine], "the local editor shows everything"


def test_the_pull_request_says_what_a_change_does_to_data(project, capsys):
    import subprocess

    data.pull(load_config(project))
    for args in (["init", "-q"], ["add", "."], ["commit", "-qm", "base"]):
        subprocess.run(["git", "-c", "user.email=t@example.org", "-c", "user.name=t", *args], cwd=project, check=True,
                       capture_output=True)
    road = project / "vocab" / "shipping" / "road-transport.ttl"
    road.write_text(road.read_text(encoding="utf-8").replace("admsstatus:Completed", "admsstatus:Deprecated"),
                    encoding="utf-8")
    rail = project / "vocab" / "shipping" / "rail-transport.ttl"
    rail.write_text(rail.read_text(encoding="utf-8").replace('skos:definition "', 'skos:definition "Reworded. '),
                    encoding="utf-8")
    capsys.readouterr()
    assert main(["-C", str(project), "diff", "--base", "HEAD"]) == 0
    out = capsys.readouterr().out
    assert ("- ❗ 1 column in logistics-mart 2.3.0: mart.fct_shipment.mode (code ROAD) still uses Road transport. "
            "Say what replaces it, so the data team knows what to use instead.") in out
    assert ("- The new definition reaches 1 column in logistics-mart 2.3.0: mart.fct_shipment.mode (code RAIL), in "
            "the descriptions it generates when it next pulls the digest.") in out
    assert out.index("❗ 1 column") < out.index("The new definition reaches")


def test_foreign_keys_are_checked_against_the_relationships_they_are_bound_to(tmp_path):
    """U1: the example's data keeps one carrier and one transport mode per shipment, and the ontology says so ("At
    most one value"). Without that, the ontology lets a shipment have any number (data-cardinality). The data keeps
    one shipper and one consignee too, which the rules of Shipment say ("exactly 1"), so those aren't reported; nor
    is a foreign key bound to nothing."""
    from test_engine import anyone

    from termloom.model.engine import analyze

    def found(root):
        return [i for i in analyze(load_project(load_config(root)))["issues"] if i["rule"].startswith("data-")]

    assert found(DEMO) == []
    root = tmp_path / "demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    anyone(root, "hasCarrier")
    anyone(root, "usesTransportMode")
    found = found(root)
    assert [(i["rule"], i["severity"], i["focus"]) for i in found] == [
        ("data-cardinality", "info", f"{ACMEO}hasCarrier"), ("data-cardinality", "info", f"{ACMEO}usesTransportMode")]
    assert found[0]["message"].startswith("has carrier (acmeo:hasCarrier): logistics-mart 1.0.0 keeps at most one "
                                          "Carrier for each Shipment, in mart.fct_shipment.carrier_key → mart.dim_carrier")
    assert found[0]["file"] == "vocab/shipping/_ontology/hasCarrier.ttl"
