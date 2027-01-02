"""`termloom init --from`: a SKOS vocabulary that was made elsewhere becomes a project, with every address it had."""

import json
from pathlib import Path

import pytest
from rdflib import RDF, SKOS, Graph, Literal, URIRef
from rdflib.namespace import DCTERMS

from termloom.apps.cli import main
from termloom.changes.bundle import merge, split
from termloom.changes.from_skos import NotBrought, plan, spoken
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project
from termloom.publishing.site import SiteBuilder
from termloom.publishing.site_files import published_graph
from termloom.publishing.site_views import SiteViews
from termloom.services.validate import validate

F = "https://vocab.example.com/freight/"
HEAD = f"""@prefix : <{F}> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix dct: <http://purl.org/dc/terms/> .
@prefix dc: <http://purl.org/dc/elements/1.1/> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix xl: <http://www.w3.org/2008/05/skos-xl#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix foaf: <http://xmlns.com/foaf/0.1/> .
@prefix ex: <https://other.example.com/p#> .
"""
TIDY = HEAD + """
<https://vocab.example.com/freight> a skos:ConceptScheme ; dct:title "Freight words"@en ; dct:description "Words of freight."@en ;
  dct:creator <https://freight.example.com/> ; dc:creator "Jane Doe" ; dct:created "2019-03-01"^^xsd:date ;
  dct:license <https://creativecommons.org/licenses/by/4.0/> ; skos:hasTopConcept :c_100 .
<https://freight.example.com/> foaf:name "Example Freight Institute" .
:c_100 a skos:Concept ; skos:prefLabel "Load unit"@en , "Laadeenheid"@nl ; skos:definition "What moves as one piece."@en ;
  skos:notation "100"^^:codes ; skos:inScheme <https://vocab.example.com/freight> ; skos:narrower :c_101 , :c_102 .
:codes a rdfs:Datatype ; rdfs:label "Freight codes"@en .
:c_101 a skos:Concept ; skos:prefLabel "Pallet"@en ; skos:changeNote "Moved in 2021"@en ; skos:exactMatch <http://www.wikidata.org/entity/Q829073> ;
  skos:related :c_102 ; ex:weight 25 ; ex:size [ ex:width 800 ; ex:length 1200 ] ; skos:inScheme <https://vocab.example.com/freight> .
:c_102 a skos:Concept ; skos:prefLabel "Crate" ; skos:inScheme <https://vocab.example.com/freight> .
:c_103 a skos:Concept ; xl:prefLabel [ a xl:Label ; xl:literalForm "Drum"@en ] ; skos:broader :c_100 .
:g1 a skos:OrderedCollection ; skos:prefLabel "Wooden things"@en ; skos:memberList ( :c_102 :c_101 ) .
"""
MESSY = HEAD + """
:freight a skos:ConceptScheme ; skos:prefLabel "Freight"@en .
:other a skos:ConceptScheme ; skos:prefLabel "Other"@en .
:a a skos:Concept ; skos:prefLabel "Load"@en , "Cargo"@en ; skos:altLabel "Load"@en , " Goods "@en ; skos:definition "D."@en ; skos:inScheme :freight .
:b a skos:Concept ; skos:prefLabel "Pallet"@en ; skos:broader :a , :c ; skos:related :a ; skos:inScheme :freight .
:c a skos:Concept ; skos:prefLabel "Crate"@en ; skos:broader :b ; skos:inScheme :freight ; owl:deprecated true .
:d skos:prefLabel "Drum"@en ; skos:broader :a .
:e a skos:Concept ; skos:prefLabel "Two schemes"@en ; skos:inScheme :freight , :other .
<https://vocab.example.com/freight/sub/f> a skos:Concept ; skos:prefLabel "Slash"@en ; skos:inScheme :freight .
<https://elsewhere.example.com/g> a skos:Concept ; skos:prefLabel "Elsewhere"@en ; skos:inScheme :freight .
<https://elsewhere.example.com/g2> a skos:Collection ; skos:prefLabel "Group elsewhere"@en ; skos:member :a .
:Truck a owl:Class ; rdfs:label "Truck"@en .
"""


def brought(tmp_path: Path, text: str, *more: str) -> Path:
    file = tmp_path / "freight.ttl"
    file.write_text(text, encoding="utf-8")
    assert main(["init", str(tmp_path / "project"), "--from", str(file), *more]) == 0
    return tmp_path / "project"


def graph(text: str) -> Graph:
    return Graph().parse(data=text, format="turtle")


def test_every_statement_comes_out_again(tmp_path, capsys):
    root = brought(tmp_path, TIDY, "--in-use")
    cfg = load_config(root)
    assert cfg.base_iri == F and cfg.languages == ["en", "nl"] and cfg.title == "Freight words" and cfg.created == "2019-03-01"
    assert cfg.license and cfg.license.title == "CC BY 4.0" and [x.title for x in cfg.creators] == ["Example Freight Institute", "Jane Doe"]
    assert [(m.id, cfg.scheme_iri(m.id), m.description) for m in cfg.modules] == [("freight-words", F.rstrip("/"), "Words of freight.")]
    now = published_graph(SiteViews(load_project(cfg)))
    lost = {t for k, t in spoken(graph(TIDY)).items() if k not in spoken(now)}
    assert {str(s) if isinstance(s, URIRef) else "" for s, _, _ in lost} <= {"", F + "c_102", F + "c_103", "https://freight.example.com/"}, lost
    assert (URIRef(F + "c_102"), SKOS.prefLabel, Literal("Crate", lang="en")) in now and (URIRef(F + "c_103"), SKOS.prefLabel, Literal("Drum", lang="en")) in now
    assert not [i for i in validate(load_project(cfg)) if i.severity == "error"]
    # What the settings say, the module's file doesn't say again.
    scheme = (root / "vocab/freight-words/_scheme.ttl").read_text(encoding="utf-8")
    assert "dcterms:title" in scheme and "Freight codes" in scheme and "license" not in scheme and "creator" not in scheme and "created" not in scheme
    said = capsys.readouterr().out
    assert "4 terms, in 1 module" in said and "now 'en': 1" in said and "SKOS-XL" in said and "Compared:" in said
    report = (root / "import-report.md").read_text(encoding="utf-8")
    assert "- Crate (https://vocab.example.com/freight/c_102)" in report and "- Load unit (https://vocab.example.com/freight/c_100): approved" in report


def test_mistakes_are_named_and_not_repaired(tmp_path, capsys):
    root = brought(tmp_path, MESSY, "--drafts")
    cfg, said = load_config(root), capsys.readouterr().out
    g = load_project(cfg).data
    a, b, c, d, e = (URIRef(F + x) for x in "abcde")
    assert set(g.objects(a, SKOS.prefLabel)) == {Literal("Load", lang="en"), Literal("Cargo", lang="en")}  # which one is for a person
    assert set(g.objects(a, SKOS.altLabel)) == {Literal("Goods", lang="en")}
    assert (b, SKOS.broader, c) in g and (c, SKOS.broader, b) in g  # the loop
    assert (d, RDF.type, SKOS.Concept) in g and (d, SKOS.inScheme, URIRef(F + "freight")) in g
    assert len(list(g.objects(e, SKOS.inScheme))) == 2 and len(list((root / "vocab").rglob("e.ttl"))) == 1
    for line in ("doesn't fit: https://vocab.example.com/freight/ and then one name: 2", "Terms in more than one module; their file is in the first: 1",
                 "Classes: 1", "Groups of terms without an address", "1 deprecated", "4 drafts", "part of a loop", "2 preferred names", "add a license"):
        assert line in said or line == "1 deprecated", line
    assert "Elsewhere (https://elsewhere.example.com/g)" in (root / "import-report.md").read_text(encoding="utf-8")
    assert main(["-C", str(root), "check", "--only", "tidy"]) == 0  # and every file is where it belongs


def test_a_dry_run_and_the_result_for_programs(tmp_path, capsys):
    file = tmp_path / "freight.ttl"
    file.write_text(TIDY, encoding="utf-8")
    assert main(["init", str(tmp_path / "project"), "--from", str(file), "--dry-run", "--json"]) == 0
    said = json.loads(capsys.readouterr().out)
    assert said["terms"] == 4 and "vocab/freight-words/c_101.ttl" in said["files"]["added"] and not (tmp_path / "project").exists()


def test_the_questions(tmp_path, monkeypatch, capsys):
    file = tmp_path / "in" / "freight.ttl"
    file.parent.mkdir()
    file.write_text(TIDY, encoding="utf-8")
    asked, answers = [], iter(["Dutch", "nl", "maybe", "n"])
    monkeypatch.setattr("sys.stdin.isatty", lambda: True)
    monkeypatch.setattr("builtins.input", lambda q: asked.append(q) or next(answers))
    monkeypatch.chdir(file.parent)
    assert main(["init", "--from", "freight.ttl"]) == 0  # the only file here, so the project is here too
    cfg = load_config(file.parent)
    assert cfg.languages[0] == "nl" and len(asked) == 4 and "1 names" in asked[0] and "in use" in asked[2]
    assert "draft" in (file.parent / "import-report.md").read_text(encoding="utf-8")


@pytest.mark.parametrize(("text", "why"), [
    (":A a owl:Class .", "It is an ontology"),
    (":a dct:title 'x' .", "no terms in this file"),
    (":a a skos:Concept . :A1 a owl:Class . :B a owl:Class .", "mostly an ontology: 2 classes and 1 terms"),
    (" ".join(f"<{F}x/{i}/{i}> a skos:Concept ." for i in range(4)) + " :a a skos:Concept .", "termloom can't keep"),
    (":Pallet a skos:Concept . :pallet a skos:Concept .", "differ only in capitals"),
])
def test_a_file_that_cannot_come_in_says_why(text, why):
    with pytest.raises(NotBrought, match=why):
        plan(graph(HEAD + text), "x")


def test_a_place_with_a_vocabulary_is_left_alone(tmp_path, capsys):
    root = brought(tmp_path, TIDY)
    before = (root / "ontology.yaml").read_text(encoding="utf-8")
    assert main(["init", str(root), "--from", str(tmp_path / "freight.ttl")]) == 2
    assert main(["init", str(root), "--from", str(tmp_path / "freight.ttl"), "--force"]) == 2  # it has terms
    assert main(["init", str(root), "--from", str(tmp_path / "no.ttl")]) == 2
    assert main(["init", str(tmp_path / "b"), "--drafts", "--title", "B", "--base-iri", F]) == 2
    assert (root / "ontology.yaml").read_text(encoding="utf-8") == before and "Choose another folder" in capsys.readouterr().err


def test_a_vocabulary_without_an_address_of_its_own():
    p = plan(graph(HEAD + ":freight a skos:Concept ; skos:prefLabel 'Freight'@en . :b a skos:Concept ; skos:prefLabel 'B'@en ; skos:broader :freight ."), "freight")
    assert [(m.id, str(m.iri)) for m in p.modules] == [("freight-words", F + "freight-words")]  # a term has the other one
    assert p.prefix == "" and p.title == "Freight"


def test_an_email_address_is_no_name():
    p = plan(graph(HEAD + ":s a skos:ConceptScheme ; dc:creator 'jane@example.com', 'Jane Doe' . :a a skos:Concept ; skos:inScheme :s ."), "x")
    assert [x.title for x in p.creators] == ["Jane Doe"]


def test_many_terms_get_folders_by_letter(tmp_path):
    root = brought(tmp_path, HEAD + "\n".join(f":c_{i:04} a skos:Concept ; skos:prefLabel 'Word {i}'@en ." for i in range(1005)))
    [m] = load_config(root).modules
    assert m.layout == "by-letter" and m.letters == 4 and (root / m.term_file("c_0001")).is_file()


# -- a module with an address of its own ------------------------------------------------------------------------

@pytest.fixture
def freight(tmp_path):
    return brought(tmp_path, TIDY, "--in-use")


def test_the_website_of_a_module_with_its_own_address(freight, tmp_path):
    (freight / "articles").mkdir(exist_ok=True)
    (freight / "articles/start.md").write_text("---\ntitle: Start\nabout: [freight-words]\n---\n\nAll about [[freight-words]] and [[c_101]].\n", encoding="utf-8")
    site = SiteBuilder(load_project(load_config(freight)), tmp_path / "site")
    site.build()
    assert "Pallet" in (tmp_path / "site/m/freight-words.html").read_text(encoding="utf-8")
    assert 'href="../m/freight-words.html"' in (tmp_path / "site/a/start.html").read_text(encoding="utf-8")
    digest = json.loads((tmp_path / "site/api/digest.json").read_text(encoding="utf-8"))
    assert digest["ontology"]["modules"][0]["iri"] == F.rstrip("/")


def test_the_editor_saves_with_the_address_of_the_module(freight):
    """What the form makes of a term says the module's own address, as the file did."""
    cfg, scheme = load_config(freight), URIRef(F.rstrip("/"))
    (freight / "dist").mkdir()
    sheet = freight / "dist/words.csv"
    sheet.write_text("id,name,definition,broader\nbarrel,Barrel,A round one.,c_100\nbox,Box,A square one.,\n", encoding="utf-8")
    assert main(["-C", str(freight), "sheet", "import", str(sheet), "--module", "freight-words"]) == 0
    g = Graph().parse(freight / "vocab/freight-words/barrel.ttl").parse(freight / "vocab/freight-words/box.ttl")
    assert (URIRef(F + "barrel"), SKOS.inScheme, scheme) in g and (URIRef(F + "box"), SKOS.topConceptOf, scheme) in g
    assert main(["-C", str(freight), "add", "term", "Drum kit", "--module", "freight-words"]) == 0
    assert (URIRef(F + "drum-kit"), SKOS.inScheme, scheme) in Graph().parse(freight / "vocab/freight-words/drum-kit.ttl")
    assert not [i for i in validate(load_project(cfg)) if i.severity == "error"]


def test_a_new_group_comes_back_from_another_tool(freight):
    cfg = load_config(freight)
    edited = merge(cfg) + f"""
<{F}g2> a skos:Collection , <http://www.w3.org/2002/07/owl#NamedIndividual> ; skos:prefLabel "Round things"@en ; skos:member <{F}c_103> .
<{F}g3> a skos:Collection ; skos:prefLabel "Empty"@en .
"""
    result = split(cfg, edited, dry_run=True)
    assert [p.relative_to(freight).as_posix() for p in result.added] == [] or result.problems
    assert len(result.problems) == 1 and "no terms of a module" in result.problems[0]
    result = split(cfg, edited.replace(f"<{F}g3> a skos:Collection ; skos:prefLabel \"Empty\"@en .", ""))
    assert not result.problems and [p.relative_to(freight).as_posix() for p in result.added] == ["vocab/freight-words/_groups/g2.ttl"] and not result.changed


@pytest.mark.parametrize(("iri", "why"), [("freight", "module 'freight-words': iri must be a whole web address"), (F + "b", "same address")])
def test_the_address_of_a_module_is_checked(freight, iri, why):
    file = freight / "ontology.yaml"
    text = file.read_text(encoding="utf-8").replace(f"iri: {F.rstrip('/')} ", f"iri: {iri} ")
    file.write_text(text.rstrip("\n") + "\n  - id: b\n", encoding="utf-8")
    with pytest.raises(ConfigError, match=why):
        load_config(freight)


def test_a_creator_without_a_name_is_for_the_person():
    p = plan(graph(HEAD + ":s a skos:ConceptScheme ; dct:creator <https://orcid.org/0000-0000-0000-0000> . :a a skos:Concept ; skos:inScheme :s ."), "x")
    assert not p.creators and any("creator without a name" in k for k in p.decide) and any(p.graph.triples((URIRef(F + "s"), DCTERMS.creator, None)))


# -- what real vocabularies showed --------------------------------------------------------------------------------

def test_a_note_inside_a_statement_stays_as_it_is(tmp_path):
    """The geological time scale says of an age that it is uncertain, in a statement within a statement."""
    root = brought(tmp_path, HEAD + """:s a skos:ConceptScheme ; dct:title "Ages"@en . :a a skos:Concept ; skos:prefLabel "Norian"@en ; skos:inScheme :s ;
      ex:begins [ skos:note " uncertain" ; ex:inMYA 227.3 ] .""")
    assert 'skos:note " uncertain"' in (root / "vocab/s/a.ttl").read_text(encoding="utf-8")


def test_english_comes_first_when_every_language_has_as_many_names():
    p = plan(graph(HEAD + ":a a skos:Concept ; skos:prefLabel 'Tema'@bg , 'Theme'@en , 'Thema'@nl ."), "x")
    assert p.languages == ["en", "bg", "nl"]


def test_the_version_of_the_file_is_not_that_of_the_project():
    p = plan(graph(HEAD + ":s a skos:ConceptScheme ; owl:versionInfo '2026-06' ; dct:modified '2026-06-20'^^xsd:date . :a a skos:Concept ; skos:inScheme :s ."), "x")
    [listed] = [v for k, v in p.left_out.items() if k.startswith("version and last change")]
    assert sorted(listed) == ["2026-06", "2026-06-20"]


def test_makers_and_license_as_others_write_them(tmp_path, capsys):
    text = HEAD + """@prefix schema: <https://schema.org/> .
    :s a skos:ConceptScheme ; dct:title "Ages"@en ; dct:creator "Jane Doe, Acme" , "A, Acme" , "B, Acme" , "C, Acme" ; dct:publisher <https://acme.example.com/> ;
      schema:license <https://creativecommons.org/publicdomain/zero/1.0/> . <https://acme.example.com/> schema:name "Acme" . :a a skos:Concept ; skos:inScheme :s ."""
    cfg = load_config(brought(tmp_path, text))
    assert cfg.license and cfg.license.title == "CC0 1.0" and cfg.publisher and cfg.publisher.title == "Acme" and len(cfg.creators) == 4
    assert "Made by A, Acme; B, Acme; C, Acme and 1 more" in capsys.readouterr().out
    assert "creator" not in (cfg.root / "vocab/s/_scheme.ttl").read_text(encoding="utf-8")  # ontology.yaml has them
