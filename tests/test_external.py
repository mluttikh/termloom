import subprocess

import pytest
from rdflib import URIRef
from rdflib.collection import Collection
from rdflib.namespace import OWL, RDF, SKOS

from termloom.apps.cli import main
from termloom.changes.authoring import ConceptSpec, add_concept
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model.project_data import editor_settings, external_data
from termloom.services.validate import validate

PARTNER = """
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix p: <https://partner.example/def/> .
@prefix other: <https://elsewhere.example/> .

p:Vehicle a owl:Class ; rdfs:label "Vehicle"@en, "Voertuig"@nl, "Fahrzeug"@de ;
    rdfs:comment "Anything that moves goods."@en ; rdfs:subClassOf other:Thing .
p:Lorry a owl:Class ; rdfs:label "Lorry"@en ; rdfs:subClassOf p:Vehicle ; rdfs:seeAlso <https://example.org/x> .
p:hasDriver a owl:ObjectProperty ; rdfs:label "has driver"@en ; rdfs:domain p:Vehicle ;
    <http://www.w3.org/ns/prov#definition> "Who drives it."@en .
p:truck a skos:Concept ; skos:prefLabel "Truck"@en ; skos:definition "A big lorry."@en .
other:Thing a owl:Class ; rdfs:label "Thing"@en .
p:Trailer a owl:Class ; rdfs:label "Trailer"@en ; owl:disjointWith p:Vehicle ;
    rdfs:subClassOf [ a owl:Restriction ; owl:onProperty p:hasDriver ; owl:maxCardinality 0 ] .
p:Ship a owl:Class ; rdfs:label "Ship"@en . p:Plane a owl:Class ; rdfs:label "Plane"@en .
[] a owl:AllDisjointClasses ; owl:members ( p:Lorry p:Ship p:Plane ) .
p:Crew a owl:Class ; rdfs:label "Crew"@en ; owl:disjointUnionOf ( p:Pilot p:Sailor ) .
p:Pilot a owl:Class ; rdfs:label "Pilot"@en . p:Sailor a owl:Class ; rdfs:label "Sailor"@en .
"""


def add_partner(config, tmp_path):
    src = tmp_path.parent / "partner.ttl"  # outside the project
    src.write_text(PARTNER)
    assert main(["-C", str(config.root), "external", "add", str(src), "--prefix", "p",
                 "--namespace", "https://partner.example/def/", "--title", "Partner"]) == 0
    return load_config(config.root)


def test_an_external_ontology_is_kept_compact_and_listed(config, tmp_path):
    config = add_partner(config, tmp_path)
    assert [(e.prefix, e.title) for e in config.external] == [("p", "Partner")]
    text = (config.root / "external/p.ttl").read_text()
    assert "p:Lorry" in text and "Voertuig" in text
    assert "Fahrzeug" not in text  # not one of the project's languages
    assert "seeAlso" not in text and "other:Thing a" not in text  # only names, definitions and links, only its own
    # Adding it again replaces the entry; remove takes it away.
    add_partner(config, tmp_path)
    assert (config.root / "ontology.yaml").read_text().count("prefix: p\n") == 1
    assert main(["-C", str(config.root), "external", "remove", "p"]) == 0
    assert load_config(config.root).external == [] and not (config.root / "external/p.ttl").exists()


def test_only_the_names_of_an_external_ontology(config, tmp_path):
    """Its license may not allow a copy of its definitions."""
    src = tmp_path.parent / "names.ttl"
    src.write_text(PARTNER + 'p:truck skos:notation "TRK" ; skos:altLabel "Lorry"@en .\n')
    args = ["-C", str(config.root), "external", "add", str(src), "--prefix", "p", "--namespace", "https://partner.example/def/"]
    assert main([*args, "--names-only"]) == 0
    for _ in range(2):  # an update keeps the choice
        text = (config.root / "external/p.ttl").read_text()
        assert '"Voertuig"@nl' in text and "a owl:ObjectProperty" in text and '"TRK"' in text
        assert not [x for x in ("moves goods", "Who drives", "big lorry", "subClassOf", "domain", "disjoint", "Disjoint", "altLabel") if x in text]
        [e] = load_config(config.root).external
        assert e.names_only and (config.root / "ontology.yaml").read_text().count("names_only: true") == 1
        assert main(args) == 0
    assert main(["-C", str(config.root), "external", "remove", "p"]) == 0
    assert "names_only" not in (config.root / "ontology.yaml").read_text()
    assert main(args) == 0
    assert "moves goods" in (config.root / "external/p.ttl").read_text()


def test_external_terms_are_not_part_of_the_vocabulary(config, tmp_path):
    config = add_partner(config, tmp_path)
    project = load_project(config)
    assert (URIRef("https://partner.example/def/truck"), RDF.type, SKOS.Concept) not in project.data
    assert project.label(URIRef("https://partner.example/def/Lorry")) == "Lorry"
    assert not [i for i in validate(project) if i.severity == "error"]
    from termloom.files.fmt import format_files

    assert not [r for r in format_files(config, check=True) if r.path.parent.name == "external"]
    # A new term named like an external one doesn't refer to it.
    add_concept(config, ConceptSpec(label="Big truck", module="fleet", broader=["Truck"]))
    assert "t:truck" in (config.root / "vocab/fleet/big-truck.ttl").read_text()


def test_a_class_that_refers_to_a_missing_external_class_is_reported(config, tmp_path):
    config = add_partner(config, tmp_path)
    assert main(["-C", str(config.root), "add-class", "--module", "fleet", "--label", "Tipper",
                 "--subclass-of", "p:Lorry"]) == 0
    assert not [i for i in validate(load_project(config)) if i.rule == "unknown-external"]
    f = next((config.root / "vocab/fleet/_ontology").glob("Tipper.ttl"))
    f.write_text(f.read_text().replace("p:Lorry", "p:Lory"))
    found = [i.message for i in validate(load_project(config)) if i.rule == "unknown-external"]
    assert found == ["Tipper (to:Tipper): refers to p:Lory, which Partner doesn't have."]


def test_the_editor_gets_the_external_items(config, tmp_path):
    config = add_partner(config, tmp_path)
    s = editor_settings(config, "local")
    assert s["external"] == [{"prefix": "p", "namespace": "https://partner.example/def/", "title": "Partner"}]
    assert s["lookups"] == {"wikidata": False, "vocabularies": [], "sources": False}  # outside services: off by default
    items = {x["i"].rsplit("/", 1)[1]: x for x in external_data(config)["items"]}
    assert items["Lorry"] == {"i": "https://partner.example/def/Lorry", "k": "class", "l": "Lorry",
                              "p": ["https://partner.example/def/Vehicle"], "s": "p",
                              "x": ["https://partner.example/def/Plane", "https://partner.example/def/Ship"]}
    assert items["hasDriver"]["k"] == "object" and items["hasDriver"]["dm"] == ["https://partner.example/def/Vehicle"]
    assert items["hasDriver"]["d"] == "Who drives it."  # prov:definition, as PROV-O writes them
    assert items["truck"]["k"] == "concept" and items["truck"]["d"] == "A big lorry."


def test_schema_org_http_identifiers_become_https(config, tmp_path):
    src = tmp_path.parent / "schema-test.ttl"
    src.write_text('@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n'
                   '<http://schema.org/Person> a rdfs:Class ; rdfs:label "Person" ; rdfs:subClassOf <http://schema.org/Thing> .\n'
                   '<http://schema.org/Thing> a rdfs:Class ; rdfs:label "Thing" .\n')
    assert main(["-C", str(config.root), "external", "add", "schema", "--source", str(src)]) == 0
    items = external_data(load_config(config.root))["items"]
    assert [x["i"] for x in items] == ["https://schema.org/Person", "https://schema.org/Thing"]
    assert items[0]["p"] == ["https://schema.org/Thing"]


def test_what_never_overlaps_in_an_external_ontology_counts(config, tmp_path):
    config = add_partner(config, tmp_path)
    text = (config.root / "external/p.ttl").read_text()
    assert "owl:disjointWith p:Vehicle" in text and "owl:AllDisjointClasses" in text and "Restriction" not in text
    items = {x["i"].rsplit("/", 1)[1]: x for x in external_data(config)["items"]}
    assert [x.rsplit("/", 1)[1] for x in items["Ship"]["x"]] == ["Lorry", "Plane"]
    assert items["Pilot"]["p"] == ["https://partner.example/def/Crew"] and "x" not in items["Vehicle"]

    def add(label, *parents):
        args = [x for p in parents for x in ("--subclass-of", p)]
        assert main(["-C", str(config.root), "add-class", "--module", "fleet", "--label", label, *args]) == 0

    add("Road train", "p:Lorry", "p:Trailer")  # a Lorry is a Vehicle, which never overlaps with Trailer
    add("Flying boat", "p:Ship", "p:Plane")
    add("Sea pilot", "p:Pilot", "p:Sailor")
    add("Tipper", "p:Lorry")
    found = {i.message for i in validate(load_project(config)) if i.rule == "unsatisfiable-class"}
    assert found == {
        "Flying boat (to:FlyingBoat): can never have members: it is a kind of Plane and of Ship, which never overlap.",
        "Road train (to:RoadTrain): can never have members: it is a kind of Trailer and of Lorry, and nothing can be both: every Lorry is a kind of Vehicle, which never overlaps with Trailer.",
        "Sea pilot (to:SeaPilot): can never have members: it is a kind of Pilot and of Sailor, which never overlap."}


def test_the_reasoner_reads_the_external_ontologies(config, tmp_path):
    from termloom.files.turtle import parse_turtle
    from termloom.services.reason import Explanation, explain, reasoner_input

    config = add_partner(config, tmp_path)
    project = load_project(config)
    g = parse_turtle(reasoner_input(project))
    p = "https://partner.example/def/"
    assert (URIRef(p + "Trailer"), OWL.disjointWith, URIRef(p + "Vehicle")) in g
    groups = [sorted(str(m).rsplit("/", 1)[1] for m in Collection(g, head)) for head in g.objects(None, OWL.members)]
    assert groups == [["Lorry", "Plane", "Ship"]]
    assert [len(Collection(g, head)) for head in g.objects(None, OWL.disjointUnionOf)] == [2]
    assert (URIRef(p + "truck"), None, None) not in g  # its terms say nothing about classes
    link = f"[Trailer]({p}Trailer)"
    f = explain(project, "unsatisfiable", Explanation(p + "Trailer", "Trailer", [f"{link} DisjointWith {link}"]), "HermiT")
    assert f.kind == "outside" and f.file == "external/p.ttl"
    assert f.message.startswith("Trailer (p:Trailer), in Partner: can never have members (HermiT), because:")


CODES = """
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix c: <https://codes.example/list/> .
c:30213100 a skos:Concept ; skos:notation "30213100" ; skos:prefLabel "Portable computers"@en ; skos:broader c:30213000 .
c:30213000 a skos:Concept ; skos:notation "30213000" ; skos:prefLabel "Personal computers"@en .
"""


def test_a_code_list_of_others_keeps_its_codes_and_a_wrong_code_is_noticed(config, tmp_path):
    """Such as CPV: 9,454 codes without a definition, that others maintain. It is read, not copied."""
    from termloom.publishing.site import SiteBuilder

    src = tmp_path.parent / "codes.ttl"
    src.write_text(CODES)
    assert main(["-C", str(config.root), "external", "add", str(src), "--prefix", "c",
                 "--namespace", "https://codes.example/", "--title", "Product codes"]) == 0
    config = load_config(config.root)
    item = next(x for x in external_data(config)["items"] if x["i"].endswith("/30213100"))
    assert (item["c"], item["l"]) == ("30213100", "Portable computers")

    truck = config.root / "vocab/fleet/truck.ttl"
    links = ["list/30213100", "list/99999999", "other-list/7"]  # there, not there, and of a list that the copy doesn't have
    truck.write_text(truck.read_text() + "".join(
        f"\n<https://example.org/test/truck> <{SKOS.closeMatch}> <https://codes.example/{x}> .\n" for x in links))
    found = [i for i in validate(load_project(config)) if i.rule == "unknown-external"]
    assert [i.message for i in found] == ["Truck (t:truck): is linked to c:list/99999999, which Product codes doesn't have."]
    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    page = (out / "c/truck.html").read_text()
    assert 'Portable computers</a> <span class="muted">30213100 · Product codes</span>' in page
    assert ">codes.example/list/99999999</a>" in page


def test_importing_a_code_list_points_to_the_other_way(config, tmp_path, capsys):
    rows = tmp_path / "codes.csv"
    rows.write_text("id,label\n" + "".join(f"c{n},Product {n}\n" for n in range(120)))
    assert main(["-C", str(config.root), "import-csv", str(rows), "--module", "fleet"]) == 0
    out = capsys.readouterr().out
    assert "120 of them have no definition" in out and "termloom external add" in out
    rows.write_text("id,label\nd1,A thing\n")
    assert main(["-C", str(config.root), "import-csv", str(rows), "--module", "fleet"]) == 0
    assert "no definition" not in capsys.readouterr().out


NEWER = """
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix p: <https://partner.example/def/> .
<https://partner.example/def> a owl:Ontology ; owl:versionInfo "Version 2.0" .
p:Vehicle a owl:Class ; rdfs:label "Vehicle"@en ; rdfs:comment "Anything with wheels that moves goods."@en ; rdfs:subClassOf p:Asset .
p:Asset a owl:Class ; rdfs:label "Asset"@en .
p:L2 a owl:Class ; rdfs:label "Lorry"@en ; rdfs:subClassOf p:Vehicle .
p:Ship a owl:Class ; rdfs:label "Vessel"@en ; owl:disjointWith p:Plane .
p:Plane a owl:Class ; rdfs:label "Plane"@en ; owl:deprecated true ; <http://purl.obolibrary.org/obo/IAO_0100001> p:Aircraft .
p:Aircraft a owl:Class ; rdfs:label "Aircraft"@en .
p:hasDriver a owl:ObjectProperty ; rdfs:label "has driver"@en ; rdfs:domain p:Asset .
"""


@pytest.fixture
def two_versions(config, tmp_path):
    """A project that uses the first version, and the file of the second."""
    config = add_partner(config, tmp_path)
    for name, broader in (("Tipper", "Lorry"), ("Cart", "Vehicle"), ("Ferry", "Ship"), ("Jet", "Plane")):
        assert main(["-C", str(config.root), "add-class", "--module", "fleet", "--label", name, "--definition", f"A {name}.", "--subclass-of", f"p:{broader}",
                     *(["--rule", "p:hasDriver some p:Vehicle"] if name == "Cart" else [])]) == 0
    src = tmp_path.parent / "partner-2.ttl"
    src.write_text(NEWER)
    return config, src


def test_what_another_version_means_for_the_project(two_versions, capsys):
    config, src = two_versions
    before = {f: f.read_text() for f in (config.root / "external/p.ttl", config.root / "ontology.yaml")}
    update = ["-C", str(config.root), "external", "update", "p", "--source", str(src)]
    capsys.readouterr()
    assert main([*update, "--dry-run"]) == 0
    said = capsys.readouterr().out
    assert "Partner 2.0: 3 new" in said
    assert "- Lorry (p:Lorry) is gone; another one has that name now, p:L2: check that it means the same. Used by: Tipper." in said
    assert "- Plane (p:Plane) is retired" in said and "use Aircraft (p:Aircraft) instead. Used by: Jet." in said
    assert "- Ship (p:Ship) has another name now: Vessel. Used by: Ferry." in said
    assert "is now also a kind of Asset" in said and "Now: Anything with wheels that moves goods." in said
    assert "- has driver (p:hasDriver) has another domain (what it belongs to): Vehicle → Asset. Used by: Cart." in said
    assert "Trailer" not in said  # gone too, and not used here
    assert main(update) == 1  # nobody to ask
    assert all(f.read_text() == text for f, text in before.items())

    assert main([*update, "--yes"]) == 0
    config = load_config(config.root)
    assert [(e.prefix, e.version) for e in config.external] == [("p", "2.0")]
    found = {(i.rule, i.message) for i in validate(load_project(config)) if i.rule.endswith("-external")}
    assert found == {
        ("unknown-external", "Tipper (to:Tipper): refers to Lorry (p:Lorry), which Partner doesn't have any more. Another one has that name now: p:L2. "
                             "Check that it means the same."),
        ("retired-external", "Jet (to:Jet): refers to Plane (p:Plane), which Partner has retired. Use Aircraft (p:Aircraft) instead.")}
    assert "p:Lorry" not in {i["i"] for i in external_data(config)["items"]}  # only its name is left: nobody can choose it
    capsys.readouterr()
    assert main(update) == 0 and "is up to date" in capsys.readouterr().out


def test_a_pull_request_says_what_another_version_changes(two_versions, capsys):
    config, src = two_versions
    git = lambda *a: subprocess.run(["git", "-C", str(config.root), "-c", "user.name=t", "-c", "user.email=t@example.org", *a], check=True, capture_output=True)  # noqa: E731
    (config.root / "questions").mkdir(exist_ok=True)
    git("init", "-q")
    git("add", "-A")
    git("commit", "-qm", "one")
    assert main(["-C", str(config.root), "external", "update", "p", "--source", str(src), "--yes"]) == 0
    capsys.readouterr()
    assert main(["-C", str(config.root), "diff", "--base", "HEAD"]) == 0
    said = capsys.readouterr().out
    assert "**Partner 2.0**: 3 new" in said and "- ❗ **Lorry** (p:Lorry) is gone" in said
    assert "work as before" not in said and "None: the terms and the ontology stay as they are." in said


def test_a_name_that_the_other_ontology_does_not_have(config, tmp_path, capsys):
    config = add_partner(config, tmp_path)
    add = ["-C", str(config.root), "add-class", "--module", "fleet", "--label", "Tipper", "--subclass-of"]
    assert main([*add, "p:Lorrey"]) == 2
    assert "There is no class 'p:Lorrey' in the project's copy of Partner. Did you mean 'p:Lorry'?" in capsys.readouterr().err
    assert main([*add, "p:lorry"]) == 0  # by its name


def test_an_update_needs_to_know_where_from(config, tmp_path, capsys):
    config = add_partner(config, tmp_path)
    capsys.readouterr()
    assert main(["-C", str(config.root), "external", "update", "p"]) != 0 and "--source" in capsys.readouterr().err
    assert main(["-C", str(config.root), "external", "update", "q"]) != 0 and "this project has: p" in capsys.readouterr().err
