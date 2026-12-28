"""The project's own sources (files/source_files.py, sources/<key>.md): reading them, what others may see, and their pages."""

import json
import re
import shutil
from pathlib import Path

import pytest
import yaml
from rdflib import RDF, Graph, Literal, URIRef
from rdflib.namespace import DC, DCTERMS, OWL, SKOS
from test_sources import build, read

from termloom.apps.cli import main
from termloom.apps.editing import EditError, LocalEditor, blob_sha
from termloom.changes.bundle import merge, split
from termloom.changes.routing import MINOR, classify_files
from termloom.changes.spreadsheet import apply_import, export, plan_import
from termloom.files.config import load_config
from termloom.files.namespaces import CMNS_AV
from termloom.files.project import load_project
from termloom.files.source_files import FILE, parse_source, read_sources, shown, shown_sources, source_iri
from termloom.model import engine
from termloom.model.project_data import editor_settings
from termloom.publishing.digest import dumps, make
from termloom.publishing.site_views import SiteViews
from termloom.services.validate import validate

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = yaml.safe_load((ROOT / "tests/fixtures/sources/every_kind.yaml").read_text(encoding="utf-8"))
T = "https://example.org/test/"
SECRETS = ("https://sharepoint.example/pol-14", "Eighteen minutes", "Contract with Fast Freight", "Legal desk", "Annex 2")


def write(root, key, text="", **data):
    folder = root / "sources"
    folder.mkdir(exist_ok=True)
    head = yaml.safe_dump(data, allow_unicode=True, sort_keys=False, width=10**6)
    (folder / f"{key}.md").write_text(f"---\n{head}---\n{text}\n", encoding="utf-8")


def about_truck(root, more):
    truck = root / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text() + more)


def issues(root, rule="source-"):
    return [(i.severity, i.rule, i.message) for i in validate(load_project(load_config(root))) if i.rule.startswith(rule)]


@pytest.fixture
def sourced(config):
    root = config.root
    write(root, "en-1", "About a [[truck]].", type="standard", title="Trucks", number="EN 1", publisher="CEN", date="2003", replaced_by="en-2")
    write(root, "en-2", type="standard", title="Trucks", number="EN 2", url="https://example.org/en-2")
    write(root, "pol-14", "Eighteen minutes is late.", type="document", genre="policy", title="On time", url=SECRETS[0], access="internal", owner="Customer service")
    write(root, "deal", "Annex 2 says it.", type="document", title="Contract with Fast Freight", access="restricted", owner="Legal desk")
    about_truck(root, f"\n<{T}truck> <{CMNS_AV.directSource}> <{T}sources/en-1#clause%203.1> ; <{DCTERMS.source}> <{T}sources/deal> .\n")
    (root / "articles").mkdir()
    (root / "articles/late.md").write_text("# Late\n\nLate is after 15 minutes [@pol-14, section 2], or [@deal, page 9].\n")
    return root


def test_a_source_of_every_kind_can_be_written_and_read(tmp_path):
    for key, data in EXAMPLES.items():
        write(tmp_path, key, data.get("body", ""), **{k: v for k, v in data.items() if k != "body"})
    found = read_sources(tmp_path)
    assert {s["key"]: {**s["data"], **({"body": s["text"]} if s["text"] else {})} for s in found} == EXAMPLES
    kinds = set(re.findall(r'^  (\w+): kind\("', (ROOT / "src/termloom/editor/sourcefiles.js").read_text(encoding="utf-8"), re.MULTILINE))
    assert {d["type"] for d in EXAMPLES.values()} == kinds
    problems = engine.module("sourcechecks").call("sourceProblems", {"files": found})
    assert [p["message"] for p in problems if p["severity"] == "error"] == []
    lines = engine.module("sourcelists").call("citations", shown_sources(tmp_path))
    assert all(lines) and len(lines) == len(EXAMPLES)


def test_the_guide_names_every_kind_and_field():
    page = (ROOT / "docs/guides/stewards/sources.md").read_text(encoding="utf-8")
    said = (ROOT / "src/termloom/editor/sourcefiles.js").read_text(encoding="utf-8")
    fields = re.findall(r'"(\w+)"', said.split("export const SOURCE_FIELDS = ", 1)[1].split("]", 1)[0])
    kinds = re.findall(r'^  (\w+): kind\("', said, re.MULTILINE)
    assert len(fields) == 26 and len(kinds) == 18
    assert [x for x in [*fields, *kinds] if f"`{x}`" not in page] == []


def test_values_are_read_as_they_are_written(tmp_path):
    (tmp_path / "sources").mkdir()
    (tmp_path / "sources/a.md").write_text("---\ntype: software\ntitle: No\nversion: 3.10\ndate: 2026-12-27\nin: {a: b}\n---\n")
    (tmp_path / "sources/README.md").write_text("How we name sources.")
    [a] = read_sources(tmp_path)
    assert a["data"] == {"type": "software", "title": "No", "version": "3.10", "date": "2026-12-27"} and a["unread"] == ["in"]
    (tmp_path / "sources/b.md").write_text("Only words.")
    (tmp_path / "sources/c.md").write_text('---\ntitle: "open\n---\n')
    assert [bool(s["error"]) for s in read_sources(tmp_path)] == [False, True, True]


@pytest.mark.parametrize("access", ["restricted", "secret", "Internal", ["internal"]])
def test_an_access_that_is_not_known_shows_nothing(tmp_path, access):
    write(tmp_path, "a", "Text", type="book", title="Hidden", url="https://x.example", access=access)
    assert shown_sources(tmp_path) == [{"key": "a", "data": {"type": "other", "title": "A restricted source", "access": "restricted"}, "text": ""}]


def test_a_source_has_a_page_with_what_rests_on_it(sourced, tmp_path):
    out = tmp_path / "site"
    build(sourced, out)
    page = read(out, "sources/en-1.html")
    assert "<h1>EN 1: Trucks</h1>" in page and '<a class="term-link" href="../c/truck.html"' in page
    assert 'Replaced by <a href="../sources/en-2.html">EN 2: Trucks</a>' in page
    assert "(replaced by EN 2)" in read(out, "c/truck.html")
    assert '1 definition with its words: <a href="../c/truck.html">Truck</a> <span class="muted small">(clause 3.1)</span>' in page
    assert '<a href="../sources.html" aria-current="page">Sources</a>' in page
    truck = read(out, "c/truck.html")
    assert '<span class="label">Quoted from</span> <a href="../sources/en-1.html"' in truck and ">EN 1</a>, clause 3.1" in truck
    assert "Nothing names it yet." in read(out, "sources/en-2.html")
    late = read(out, "a/late.html")
    assert '<a class="source-link" href="../sources/pol-14.html">On time</a>, policy, internal, ask Customer service, section 2.' in late
    assert '<a href="sources/en-1.html">EN 1: Trucks</a>' in read(out, "sources.html")
    g = Graph().parse(out / "sources/en-1.ttl")
    node = URIRef(T + "sources/en-1")
    assert (node, RDF.type, DCTERMS.BibliographicResource) in g and (node, DCTERMS.isReplacedBy, URIRef(T + "sources/en-2")) in g
    assert json.loads(read(out, "sources/en-1.json"))["number"] == "EN 1"


def test_nothing_that_is_published_tells_what_is_internal_or_restricted(sourced, tmp_path):
    out = tmp_path / "site"
    build(sourced, out)
    texts = {f.relative_to(out).as_posix(): f.read_text(encoding="utf-8", errors="ignore") for f in out.rglob("*") if f.is_file()}
    assert {(name, s) for name, text in texts.items() for s in SECRETS if s in text} == set()
    assert "sources/deal.html" not in texts and "On time" in texts["sources/pol-14.html"]
    assert "page 9" not in texts["sources.html"]
    for mode in ("local", "github"):
        assert not any(s in json.dumps(editor_settings(load_config(sourced), mode)) for s in SECRETS)
    everything = Graph().parse(next(out.glob("downloads/*.ttl")))
    assert (URIRef(T + "sources/pol-14"), DCTERMS.title, Literal("On time")) in everything
    assert set(everything.predicates(URIRef(T + "sources/deal"))) == {RDF.type, DCTERMS.bibliographicCitation}


def test_the_data_of_a_page_says_what_its_sources_are(sourced, tmp_path):
    out = tmp_path / "site"
    write(sourced, "en-2", 'Not "this".', type="standard", title='The "new" trucks \\ é', number="EN 2", url="https://example.org/en-2")
    build(sourced, out)
    en1, en2 = URIRef(T + "sources/en-1"), URIRef(T + "sources/en-2")
    everything = Graph().parse(next(out.glob("downloads/*.ttl")))
    for g in (Graph().parse(out / "c/truck.ttl"), Graph().parse(out / "c/truck.jsonld", format="json-ld")):
        for node in (en1, en2, URIRef(T + "sources/deal")):  # those it names, and the one that came in the place of the first
            assert set(g.predicate_objects(node)) == set(everything.predicate_objects(node)) != set()
        assert (en2, DCTERMS.title, Literal('The "new" trucks \\ é')) in g and not list(g.predicates(URIRef(T + "sources/pol-14")))
    assert "Built: the sources" not in read(out, "c/driver.ttl")


def test_the_merged_file_says_what_the_sources_are_and_split_leaves_them_out(sourced, capsys):
    config = load_config(sourced)
    before = {p: p.read_bytes() for p in sourced.rglob("*") if p.is_file()}
    text = merge(config)
    en1 = URIRef(T + "sources/en-1")
    g = Graph().parse(data=text, format="turtle")
    assert (en1, DCTERMS.publisher, Literal("CEN")) in g and (URIRef(T + "sources/en-2"), RDF.type, DCTERMS.BibliographicResource) in g
    assert not any(s in text for s in SECRETS) and not list(g.predicates(URIRef(T + "sources/pol-14")))
    assert "BibliographicResource" not in merge(config, sources=False)
    g.add((en1, RDF.type, OWL.NamedIndividual))  # as Protégé does
    g.add((DCTERMS.BibliographicResource, RDF.type, OWL.Class))
    r = split(config, g)
    assert (r.changed, r.added, r.removed, r.problems, r.left_out, r.sources) == ([], [], [], [], [], [])
    g.set((en1, DCTERMS.publisher, Literal("ISO")))
    edited = sourced / "dist" / "edited.ttl"
    edited.parent.mkdir()
    g.serialize(edited, format="turtle")
    assert main(["-C", str(sourced), "split", str(edited)]) == 0
    said = capsys.readouterr().out
    assert "Change them in the editor, or in their own files:\n  - sources/en-1.md\n" in said and "No changes." in said
    edited.unlink()
    assert before == {p: p.read_bytes() for p in sourced.rglob("*") if p.is_file()}


def test_the_digest_says_in_words_what_a_definition_rests_on(sourced, tmp_path):
    about_truck(sourced, f'\n<{T}truck> <{DCTERMS.source}> <{T}sources/en-2>, <https://trucks.example/rules>, <javascript:alert(1)>, "The road act"@en .\n'
                         f"<{T}truck> <{DCTERMS.source}> <{T}sources/pol-14#section%202>, <{T}sources/gone> .\n")
    digest = make(SiteViews(load_project(load_config(sourced))))
    truck = next(e for e in digest["entities"] if e["iri"] == T + "truck")
    assert truck["citations"][0] == {"text": "EN 1: Trucks, CEN, 2003, clause 3.1", "quoted": True}
    assert truck["citations"][1:] == [
        {"text": "A restricted source"}, {"text": "EN 2: Trucks", "url": "https://example.org/en-2"},
        {"text": "On time, policy, internal, ask Customer service, section 2"}, {"text": "The road act"}, {"text": "gone"},
        {"text": "https://trucks.example/rules", "url": "https://trucks.example/rules"}, {"text": "javascript:alert(1)"}]
    assert sum("citations" in e for e in digest["entities"]) == 1 and not any(s in dumps(digest) for s in SECRETS)
    context = json.loads((ROOT / "src/termloom/schemas/ontology-digest-1.context.json").read_text(encoding="utf-8"))["@context"]
    g = Graph().parse(data=json.dumps({**digest, "@context": context}), format="json-ld")
    assert {str(o) for o in g.objects(URIRef(T + "truck"), DC.source)} == {c["text"] for c in truck["citations"]}


def test_identifiers_of_sources_open_their_page(sourced, tmp_path):
    settings = sourced / "ontology.yaml"
    text = settings.read_text(encoding="utf-8")
    config = yaml.safe_load(text)
    config.setdefault("site", {})["url"] = T
    settings.write_text(yaml.safe_dump(config, sort_keys=False), encoding="utf-8")
    out = tmp_path / "site"
    build(sourced, out)
    assert "../../sources/en-1.html" in read(out, "sources/en-1/index.html")
    assert not (out / "sources/deal").exists()


def test_building_on_the_last_build_follows_a_source(sourced, tmp_path):
    out, cache = tmp_path / "site", tmp_path / "cache"
    build(sourced, out, cache)
    write(sourced, "en-1", type="standard", title="Lorries", number="EN 1 A")
    (sourced / "sources/en-2.md").unlink()
    build(sourced, out, cache)
    assert ">EN 1 A</a>, clause 3.1" in read(out, "c/truck.html") and not (out / "sources/en-2.html").exists()


def test_validate_reports_the_files_and_the_names_without_one(sourced, monkeypatch, tmp_path):
    monkeypatch.delenv("GITHUB_EVENT_PATH", raising=False)
    assert issues(sourced) == [("warning", "source-replaced", "Truck (t:truck): rests on EN 1, and EN 2 came in its place. Does it still hold?")]
    old = sourced / "sources/en-1.md"  # kept on purpose
    old.write_text(old.read_text().replace("replaced_by: en-2", "replaced_by: en-2\nkept_for: truck"))
    assert issues(sourced) == []
    about_truck(sourced, f"\n<{T}truck> <{DCTERMS.source}> <{T}sources/nothing> .\n")
    write(sourced, "bad", type="boek", title="B")
    write(sourced, "wiki", type="webpage", title="W", url="http://wiki/x")
    assert [(s, r) for s, r, _ in issues(sourced)] == [("error", "source-file"), ("warning", "source-access"), ("warning", "source-unknown")]
    event = tmp_path / "event.json"
    monkeypatch.setenv("GITHUB_EVENT_PATH", str(event))
    for private, n in ((True, 1), (False, 3)):  # in a public repository also the policy's address, and the contract
        event.write_text(json.dumps({"repository": {"private": private}}))
        assert len(issues(sourced, "source-access")) == n
    event.write_text("{}")
    assert len(issues(sourced, "source-access")) == 1


def test_a_spreadsheet_has_a_source_as_people_type_it(sourced):
    project = load_project(load_config(sourced))
    sheet = export(project, ["fleet"])
    rows, cols = [list(r) for r in sheet.rows], list(sheet.columns)
    row = next(r for r in rows if r[0] == "truck")
    assert row[cols.index("quoted_from")] == "@en-1, clause 3.1" and row[cols.index("sources")] == "@deal"
    assert plan_import(project, [cols, *rows], "fleet").changes == []
    row[cols.index("quoted_from")] = "@en-2, clause 4"
    plan = plan_import(project, [cols, *rows], "fleet")
    assert not plan.problems
    apply_import(plan)
    g = load_project(load_config(sourced)).data
    assert list(g.objects(URIRef(T + "truck"), CMNS_AV.directSource)) == [URIRef(T + "sources/en-2#clause%204")]
    assert (URIRef(T + "truck"), SKOS.prefLabel, None) in g


def test_python_and_the_editor_make_the_same_address(config):
    said = ["@en-1", "@en-1, clause 3.1", " @en-1 ,  p. 2,  line 3 ", "@k, 50% of (it) & \"more\"!", "@k, §7: a/b#c", "en-1", "@en 1", "a@b.example"]
    settings = editor_settings(config, "local")
    for text in said:
        assert engine.module("sourcefiles").call("iriFor", {"settings": settings, "text": text}) == source_iri(config.base_iri, text), text


def test_a_change_to_a_source_is_minor(config):
    assert [r.level for r in classify_files(config, ["sources/en-1.md"])] == [MINOR]


AWKWARD = ["Only words.", "---\ntitle: T\n", "---\n---\nText", "---\r\ntype: book\r\ntitle: 'It''s'\r\n---\r\nA\r\nB\r\n", "---\ntype: [a, 'b, c']\ntitle: \"\\u00e9: x\"\n---\n",
           "---\naccess: internal # for now\ntitle: T # x\nurl: https://x.example/#a\n---\nSecret", "---\naccess:\n  a: b\ntitle: T\n---\n", "---\naccess: [internal]\ntitle: T\n---\nSecret",
           "---\naccess: Internal\ntitle: T\n---\n", "---\naccess:\ntitle: T\nauthors:\n- A\n- B, C\n---\n"]


def test_the_editor_and_python_read_and_write_the_same(tmp_path):
    """What the website's build shows of a source is what the editor shows of it: nothing more, whoever reads the file."""
    edit = engine.module("sourceedit")
    data = [{k: v for k, v in d.items() if k != "body"} for d in EXAMPLES.values()]
    texts = edit.call("written", [{"data": d, "text": e.get("body", "")} for d, e in zip(data, EXAMPLES.values(), strict=True)])
    assert [parse_source("x", t)["data"] for t in texts] == data
    for text, theirs in zip([*texts, *AWKWARD], edit.call("readAll", [*texts, *AWKWARD]), strict=True):
        mine = parse_source("x", text)
        assert bool(theirs["error"]) == bool(mine["error"]), text
        assert theirs["shown"] == shown(mine), text
        if not mine["error"]:
            assert (theirs["data"], theirs["text"]) == (mine["data"], mine["text"]), text


def test_the_editor_saves_a_source(config):
    editor, path = LocalEditor(config), "sources/en-1.md"
    text = "---\ntype: standard\ntitle: Trucks\n---\nAbout it.\n"
    editor.write(path, text, None)
    assert read_sources(config.root)[0]["data"]["title"] == "Trucks" and editor.read(path)["text"] == text
    for wrong in ("Only words.\n", '---\ntitle: "open\n---\n'):
        with pytest.raises(EditError, match="can't be saved"):
            editor.write(path, wrong, blob_sha(text.encode()))
    with pytest.raises(EditError, match="changed outside"):
        editor.write(path, text, None)
    for other in ("sources/README.md", "sources/a/b.md", "sources/../ontology.yaml", "sources/../sources/a.md", "sources/a.txt", "sources/.a.md"):
        assert not FILE.fullmatch(other)
        with pytest.raises(EditError, match="Not a term"):
            editor.write(other, text, None)
    editor.commit([{"path": path, "text": None, "sha": blob_sha(text.encode())}])
    assert read_sources(config.root) == []


def test_the_website_has_the_list_for_zotero_and_latex(sourced, tmp_path):
    out = tmp_path / "site"
    build(sourced, out)
    csl = json.loads(read(out, "sources.csl.json"))
    assert [(x["id"], x["type"]) for x in csl] == [("en-1", "standard"), ("en-2", "standard"), ("pol-14", "document")]
    assert csl[2] == {"id": "pol-14", "type": "document", "title": "On time", "genre": "policy", "custom": {"kind": "document", "access": "internal", "owner": "Customer service"}}
    assert json.loads(read(out, "sources/en-1.csl.json")) == [csl[0]]
    bib = read(out, "sources.bib")
    assert bib.count("\n@") == 2 and read(out, "sources/en-1.bib") in bib and not (out / "sources/deal.bib").exists()
    for text in (bib, json.dumps(csl)):
        assert "deal" not in text and "Fast Freight" not in text and SECRETS[0] not in text
    assert 'href="sources.csl.json" download' in read(out, "sources.html") and 'href="en-1.bib" download' in read(out, "sources/en-1.html")
    shutil.rmtree(sourced / "sources")
    build(sourced, out)
    assert not (out / "sources.bib").exists() and not (out / "sources.csl.json").exists()
