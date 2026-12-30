"""Business codes (codes.py, editor/codes.js): skos:notation in a code system, in the checks, the spreadsheet,
the digest and the website. The example project's transport modes have codes in "Transport codes"."""

import json
import re
import shutil
from pathlib import Path

import pytest
from rdflib import URIRef

from termloom.changes.spreadsheet import VERSION, apply_import, export, plan_import
from termloom.files.config import load_config
from termloom.files.fields import FIELDS
from termloom.files.project import load_project
from termloom.model.codes import Code, code_systems, codes_of
from termloom.model.engine import analyze
from termloom.publishing.digest import make
from termloom.publishing.site import SiteBuilder

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
ACME = "https://example.org/acme/def/"
SYSTEM = ACME + "transport-codes"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


@pytest.fixture
def demo(tmp_path):
    root = tmp_path / "demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    return root


def table(sheet):
    return [list(sheet.columns), *[list(r) for r in sheet.rows]]


def row(tbl, term_id):
    return next(r for r in tbl[1:] if r[0] == term_id)


def issues(root, rule=None):
    found = analyze(load_project(load_config(root)))["issues"]
    return [i for i in found if rule is None or i["rule"] == rule]


def test_code_systems_and_codes_of_the_example():
    project = load_project(load_config(DEMO))
    systems = code_systems(project.data, project.config)
    assert [(s.iri, s.id, s.labels, s.module) for s in systems] == [
        (SYSTEM, "transport-codes", {"en": "Transport codes", "nl": "Vervoerscodes"}, "shipping")]
    assert codes_of(project.data, URIRef(ACME + "road-transport")) == [Code(SYSTEM, "ROAD")]
    assert codes_of(project.data, URIRef(ACME + "transport-mode")) == []
    # A restricted datatype is a kind of value, not a code system.
    assert not [s for s in systems if "unitCount" in s.iri]


def test_the_example_has_no_code_problems():
    assert not [i for i in issues(DEMO) if i["rule"].startswith("code-")]


def test_a_code_means_one_term_in_its_system(demo):
    f = demo / "vocab/shipping/rail-transport.ttl"
    f.write_text(f.read_text().replace('"RAIL"', '"ROAD"'))
    [found] = issues(demo, "code-unique")
    assert found["severity"] == "error" and found["focus"] == SYSTEM
    assert "the code 'ROAD' is used by more than one term: Rail transport (acme:rail-transport), Road transport" in found["message"]


def test_codes_in_no_system_count_per_module(demo):
    for name in ("pallet", "parcel"):
        f = demo / f"vocab/shipping/{name}.ttl"
        f.write_text(f.read_text().replace("skos:inScheme acme:shipping", 'skos:inScheme acme:shipping ;\n    skos:notation "P"'))
    f = demo / "vocab/warehousing/distribution-centre.ttl"
    f.write_text(f.read_text().replace("skos:inScheme acme:warehousing", 'skos:inScheme acme:warehousing ;\n    skos:notation "P"'))
    [found] = issues(demo, "code-unique")
    assert found["focus"] == ACME + "shipping" and "the code 'P', in no code system, is used by more than one term" in found["message"]
    assert "Distribution" not in found["message"]


def test_a_term_beside_or_below_coded_terms_needs_a_code(demo):
    (demo / "vocab/shipping/pipeline-transport.ttl").write_text("""\
@prefix acme: <https://example.org/acme/def/> .
@prefix adms: <http://www.w3.org/ns/adms#> .
@prefix admsstatus: <http://purl.org/adms/status/> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

acme:pipeline-transport a skos:Concept ;
    skos:prefLabel "Pipeline transport"@en ;
    skos:broader acme:transport-mode ;
    skos:inScheme acme:shipping ;
    adms:status admsstatus:UnderDevelopment .

acme:crude-pipeline a skos:Concept ;
    skos:prefLabel "Crude pipeline"@en ;
    skos:broader acme:pipeline-transport ;
    skos:inScheme acme:shipping ;
    adms:status admsstatus:UnderDevelopment .

acme:old-mode a skos:Concept ;
    skos:prefLabel "Old mode"@en ;
    skos:broader acme:transport-mode ;
    skos:inScheme acme:shipping ;
    adms:status admsstatus:Deprecated .
""")
    found = {i["focus"]: i["message"] for i in issues(demo, "code-missing")}
    # Beside coded terms; a deprecated one is left out, and the term below an uncoded one isn't asked.
    assert set(found) == {ACME + "pipeline-transport"}
    assert "has no code in Transport codes, though the other narrower terms of Transport mode have one" in found[ACME + "pipeline-transport"]
    # Below a coded term.
    f = demo / "vocab/shipping/pipeline-transport.ttl"
    f.write_text(f.read_text().replace('skos:inScheme acme:shipping ;\n    adms:status admsstatus:UnderDevelopment .\n\nacme:crude',
                                       'skos:inScheme acme:shipping ;\n    skos:notation "PIPE"^^acme:transport-codes ;\n    adms:status admsstatus:UnderDevelopment .\n\nacme:crude', 1))
    found = {i["focus"]: i["message"] for i in issues(demo, "code-missing")}
    assert set(found) == {ACME + "crude-pipeline"} and "its broader term Pipeline transport has one" in found[ACME + "crude-pipeline"]


def test_a_group_may_have_its_code_in_another_system_than_the_terms_below_it(demo):
    """Transport mode is a group in one list; the modes below it are the codes of another."""
    scheme, mode = demo / "vocab/shipping/_scheme.ttl", demo / "vocab/shipping/transport-mode.ttl"
    scheme.write_text(scheme.read_text() + """
acme:group-codes a rdfs:Datatype ;
    rdfs:label "Group codes"@en ;
    rdfs:isDefinedBy acme:shipping .
""")
    text = mode.read_text().rstrip()
    mode.write_text(text[:-1].rstrip() + ' ;\n    skos:notation "MODE"^^acme:group-codes .\n')
    assert issues(demo, "code-missing") == []
    # Once one of them has a code in the group's system, the others need one too.
    road = demo / "vocab/shipping/road-transport.ttl"
    road.write_text(road.read_text().replace('"ROAD"^^acme:transport-codes', '"ROAD"^^acme:transport-codes, "R"^^acme:group-codes'))
    found = {i["focus"]: i["message"] for i in issues(demo, "code-missing")}
    assert set(found) == {ACME + f"{m}-transport" for m in ("air", "rail", "sea")}
    assert all("has no code in Group codes, though its broader term Transport mode has one" in m for m in found.values())
    # A term with no code at all is still missing from the list of the terms beside it, and only from that one.
    road.write_text(road.read_text().replace('"ROAD"^^acme:transport-codes, "R"^^acme:group-codes', '"ROAD"^^acme:transport-codes'))
    sea = demo / "vocab/shipping/sea-transport.ttl"
    sea.write_text(sea.read_text().replace(' ;\n    skos:notation "SEA"^^acme:transport-codes', ""))
    [found] = issues(demo, "code-missing")
    assert found["focus"] == ACME + "sea-transport" and "has no code in Transport codes" in found["message"]


def test_a_code_in_a_system_the_project_does_not_declare(demo):
    f = demo / "vocab/shipping/sea-transport.ttl"
    f.write_text(f.read_text().replace("acme:transport-codes", "acme:transport-code"))
    [found] = issues(demo, "code-system")
    assert found["severity"] == "warning" and "has the code 'SEA' in acme:transport-code, which isn't a code system" in found["message"]


def test_the_spreadsheet_shows_and_changes_codes(demo):
    config = load_config(demo)
    sheet = table(export(load_project(config), ["shipping"]))
    cols = sheet[0]
    assert cols.index("codes") == cols.index("usage_rules") + 1 == cols.index("scope_note") + 2
    assert row(sheet, "road-transport")[cols.index("codes")] == "ROAD (Transport codes)"
    assert row(sheet, "transport-mode")[cols.index("codes")] == ""
    # Without codes (or usage rules, experts, search-only names or notes), the checksum leaves the column out, as
    # before the column existed: the checksum of a sheet made by termloom 0.1.
    project = load_project(config)
    values = dict(zip(cols, row(sheet, "transport-mode")))  # a column the sheet leaves out is empty in every row
    later = {"codes", "usage_rules", "experts", "search_names", "note", "history_note", "editorial_note", "sources", "quoted_from", "groups",
             "exact_match", "close_match", "broad_match", "narrow_match", "related_match"}
    columns = {f.sheet["column"]: f for f in FIELDS if f.sheet}
    first = [k for k in columns if k not in later] + [f"{k}@nl" for k, f in columns.items() if f.sheet.get("translated") and k not in later]
    # Nor the scope note and examples in another language (scope_note@nl, since 0.6.0; examples@nl, since 0.25) while they are empty.
    newer = ("scope_note@nl", "examples@nl")
    assert not any(values.get(k) for k in newer)
    text = "\x1f".join(values.get(k, "") for k in first if k not in newer)
    checksum = 0x811C9DC5  # 32-bit FNV-1a
    for b in text.encode():
        checksum = ((checksum ^ b) * 0x01000193) & 0xFFFFFFFF
    assert values[VERSION] == f"{checksum:08x}"

    row(sheet, "road-transport")[cols.index("codes")] = "RD (transport-codes); R"
    row(sheet, "rail-transport")[cols.index("codes")] = "RAIL (Transport codes)"  # the same, written as it was
    new = dict.fromkeys(cols, "")
    new.update(label="Pipeline transport", broader="Transport mode", codes="PIPE (Vervoerscodes)")
    sheet.append([new[c] for c in cols])
    plan = plan_import(project, sheet, "shipping")
    assert not plan.problems
    assert [c.sentence for c in plan.changes] == ["Road transport: codes changed", "New term: Pipeline transport (pipeline-transport)"]
    apply_import(plan)
    after = load_project(config)
    assert codes_of(after.data, URIRef(ACME + "road-transport")) == [Code("", "R"), Code(SYSTEM, "RD")]
    assert codes_of(after.data, URIRef(ACME + "pipeline-transport")) == [Code(SYSTEM, "PIPE")]
    assert 'skos:notation "R",\n        "RD"^^acme:transport-codes .' in (demo / "vocab/shipping/road-transport.ttl").read_text()


def test_the_spreadsheet_refuses_a_system_it_does_not_know(demo):
    config = load_config(demo)
    sheet = table(export(load_project(config), ["shipping"]))
    row(sheet, "road-transport")[sheet[0].index("codes")] = "ROAD (Lorry codes)"
    plan = plan_import(load_project(config), sheet, "shipping")
    assert plan.problems == [f"Row {next(i for i, r in enumerate(sheet) if r[0] == 'road-transport') + 1} (Road transport): "
                             "unknown code system 'Lorry codes' in 'codes'. Use the name of one of the project's code "
                             "systems (Transport codes)."]


def test_a_module_without_code_systems_has_no_codes_column(config):
    assert "codes" not in export(load_project(config)).columns


def test_the_digest_carries_codes_and_code_systems(demo, tmp_path):
    d = make(SiteBuilder(load_project(load_config(demo)), tmp_path / "site"))
    road = next(e for e in d["entities"] if e["iri"] == ACME + "road-transport")
    assert road["notations"] == [{"code": "ROAD", "system": SYSTEM}]
    assert "notations" not in next(e for e in d["entities"] if e["iri"] == ACME + "transport-mode")
    assert d["ontology"]["codeSystems"] == [{"iri": SYSTEM, "name": {"en": "Transport codes", "nl": "Vervoerscodes"},
                                             "definition": "The codes Acme's systems store for a transport mode.",
                                             "module": "shipping"}]


def test_the_website_shows_codes(demo, tmp_path):
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(demo)), out).build()
    road = (out / "c" / "road-transport.html").read_text()
    assert re.search(r'<dt>Code <a class="explain"[^>]*>\?</a></dt><dd><code class="code">ROAD</code> <span class="muted">in Transport codes</span></dd>', road)  # the fact box
    mode = (out / "c" / "transport-mode.html").read_text()
    assert 'Road transport</a> <code class="code" title="Transport codes">ROAD</code></span>' in mode  # a narrower one's chip
    assert json.loads((out / "c" / "road-transport.json").read_text())["codes"] == [{"code": "ROAD", "system": SYSTEM}]
    assert "- Code: ROAD (Transport codes)." in (out / "llms-full.txt").read_text()
    # Found by its code, and in the release's spreadsheet.
    shards = "".join(p.read_text() for p in (out / "search" / "n").glob("*.js"))
    assert '"ROAD"' in shards
    [csv] = (out / "downloads").glob("*.csv")
    lines = csv.read_text().splitlines()
    assert lines[0].endswith(",codes") and any(x.startswith("road-transport,") and x.endswith(",ROAD (acme:transport-codes)") for x in lines)


def test_a_code_from_the_command_line(demo, capsys):
    from termloom.apps.cli import main

    def run(*args):
        code = main(["-C", str(demo), "set", *args])
        said = capsys.readouterr()
        return code, said.out + said.err

    road = demo / "vocab/shipping/road-transport.ttl"
    before = road.read_text()
    code, out = run("road-transport", "--add", "code", "RD (Transport codes)", "--dry-run")
    assert code == 0 and "code: ROAD (Transport codes) → RD (Transport codes), ROAD (Transport codes)" in out and road.read_text() == before
    assert run("road-transport", "--remove", "code", "ROAD", "--add", "code", "RD (transport-codes)")[0] == 0
    assert '"RD"^^acme:transport-codes' in road.read_text() and '"ROAD"' not in road.read_text()
    assert "has that already" in run("road-transport", "--add", "code", "RD (Transport codes)")[1]
    code, out = run("road-transport", "--add", "code", "RAIL (Transport codes)")
    assert code == 2 and "Rail transport has the code RAIL (Transport codes) already. A code means one term." in out
    assert "There is no code 'SEA' to remove. Its codes: RD (Transport codes)." in run("road-transport", "--remove", "code", "SEA")[1]


def test_the_only_code_system_can_be_left_out(demo, capsys):
    from termloom.apps.cli import main

    def add(code):
        return main(["-C", str(demo), "set", "road-transport", "--add", "code", code]), capsys.readouterr().err

    assert add("RD")[0] == 0
    assert '"RD"^^acme:transport-codes' in (demo / "vocab/shipping/road-transport.ttl").read_text()
    assert add("R (Short codes)") == (2, "Error: There is no code system 'Short codes'. There is: Transport codes.\n")
    scheme = demo / "vocab/shipping/_scheme.ttl"
    scheme.write_text(scheme.read_text() + '\nacme:short-codes a rdfs:Datatype ; rdfs:label "Short codes"@en ; rdfs:isDefinedBy acme:shipping .\n')
    code, err = add("R")
    assert code == 2 and "Say which code system 'R' is in, such as: --add code \"R (Short codes)\"." in err
