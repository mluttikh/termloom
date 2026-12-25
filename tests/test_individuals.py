from pathlib import Path

import pytest
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import OWL, RDF, RDFS

from termloom.apps.cli import main
from termloom.apps.editing import EditError, LocalEditor
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project
from termloom.model.ontology import OntologyError, add_class, add_individual, add_property, individuals
from termloom.services.validate import validate

ONS = "https://example.org/test/ontology/"
IND = "https://example.org/test/id/"


@pytest.fixture
def onto(config):
    add_class(config, "fleet", "Vehicle")
    add_class(config, "fleet", "Truck", subclass_of=["Vehicle"])
    add_class(config, "fleet", "Person")
    add_property(config, "fleet", "has driver", domain=["Vehicle"], range="Person")
    add_property(config, "fleet", "max load", domain=["Truck"], range="number")
    add_property(config, "fleet", "first registered", domain=["Vehicle"], range="date")
    return load_config(config.root)


def rules(project, focus=""):
    return sorted({(i.rule, i.message) for i in validate(project) if i.rule.startswith(("individual", "unknown-class"))
                   and (not focus or i.focus == focus)})


def test_the_namespace_of_individuals(config, tmp_path):
    assert config.individuals_ns == IND and config.individuals_prefix == "tid"
    assert config.all_prefixes()["tid"] == IND
    cfg_path = config.root / "ontology.yaml"
    cfg_path.write_text(cfg_path.read_text().replace("base_iri: https://example.org/test/", "base_iri: https://example.org/test/def/"))
    assert load_config(config.root).individuals_ns == "https://example.org/test/id/"  # next to /def/
    cfg_path.write_text(cfg_path.read_text() + "individuals:\n  iri: https://example.org/test/def/\n")
    with pytest.raises(ConfigError, match="must differ"):
        load_config(config.root)


def test_add_individual_with_values(onto, capsys):
    from rdflib.namespace import XSD

    assert main(["-C", str(onto.root), "add-individual", "--module", "fleet", "--label", "Jan de Vries",
                 "--type", "Person"]) == 0
    assert main(["-C", str(onto.root), "add-individual", "--module", "fleet", "--label", "Truck 12", "--type", "Truck",
                 "--value", "has driver=Jan de Vries", "--value", "max load=18000", "--value",
                 "first registered=2019-04-01", "--definition", "The red one."]) == 0
    path = onto.root / "vocab/fleet/_individuals/truck-12.ttl"
    g = Graph().parse(path)
    s = URIRef(IND + "truck-12")
    assert (s, RDF.type, OWL.NamedIndividual) in g and (s, RDF.type, URIRef(ONS + "Truck")) in g
    assert (s, URIRef(ONS + "hasDriver"), URIRef(IND + "jan-de-vries")) in g
    assert (s, URIRef(ONS + "maxLoad"), Literal("18000", datatype=XSD.decimal)) in g
    assert "tid:jan-de-vries" in path.read_text()
    project = load_project(onto)
    assert individuals(onto, project.data) == [URIRef(IND + "jan-de-vries"), URIRef(IND + "truck-12")]
    assert rules(project) == []
    with pytest.raises(OntologyError, match="isn't a date"):
        add_individual(onto, "fleet", "Truck 13", types=["Truck"], values=[("first registered", "1 April 2019")])
    with pytest.raises(OntologyError, match="already an individual"):
        add_individual(onto, "fleet", "TRUCK 12", types=["Truck"])


def test_problems_with_individuals(onto):
    add_individual(onto, "fleet", "Jan", types=["Person"])
    folder = onto.root / "vocab/fleet/_individuals"
    (folder / "odd.ttl").write_text(f"""@prefix o: <{ONS}> .
@prefix tid: <{IND}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
tid:odd a owl:NamedIndividual, o:Truck, o:Person, o:Lorry ;
    rdfs:label "Odd"@en ;
    rdfs:isDefinedBy <https://example.org/test/fleet> ;
    o:hasDriver "Jan", tid:nobody ;
    o:maxLoad "heavy", "12.5"^^xsd:decimal ;
    o:firstRegistered "2019-13-01"^^xsd:date .
tid:jan2 a owl:NamedIndividual, o:Person ;
    rdfs:label "Jan two"@en ;
    rdfs:isDefinedBy <https://example.org/test/fleet> ;
    o:maxLoad 3 .
tid:loose rdfs:label "Loose"@en ; a owl:NamedIndividual .
""")
    disjoint = onto.root / "vocab/fleet/_ontology/Person.ttl"
    disjoint.write_text(disjoint.read_text().rstrip().rstrip(".") + f" ;\n    owl:disjointWith <{ONS}Vehicle> .\n")
    found = rules(load_project(onto))
    texts = "\n".join(m for _, m in found)
    assert ("unknown-class", "Odd (tid:odd): is a member of a class that does not exist: to:Lorry.") in found
    assert "is a Person and a Truck, which never overlap." in texts
    assert 'has the text "Jan" as has driver, which links to things.' in texts
    assert "links as has driver to an individual that does not exist: tid:nobody." in texts
    assert 'has a max load that is the text "heavy", but should be a number.' in texts
    assert 'has a first registered that is "2019-13-01", which isn\'t a date.' in texts
    assert "12.5" not in texts  # a number that fits
    assert "Jan two (tid:jan2): uses max load, which is meant for a Truck, but isn't one." in texts
    assert ("individual-type", "Loose (tid:loose): is an individual that isn't a member of any class. Add its class.") in found
    assert any(r == "individual-module" and "Loose" in m for r, m in found)


def test_the_local_editor_writes_individual_files(onto):
    editor = LocalEditor(onto)
    assert editor.resolve("vocab/fleet/_individuals/truck-12.ttl").name == "truck-12.ttl"
    with pytest.raises(EditError):
        editor.resolve("vocab/fleet/_individuals/deeper/x.ttl")


def test_the_local_editor_writes_shape_files_and_serves_them(onto):
    from termloom.model.project_data import editor_settings, snapshot

    (onto.root / "shapes").mkdir(exist_ok=True)
    (onto.root / "shapes" / "Truck.ttl").write_text("", encoding="utf-8")
    editor = LocalEditor(onto)
    assert editor.resolve("shapes/Truck.ttl").name == "Truck.ttl"  # a class's checks on data
    for path in ("shapes/notes.md", "ontology.yaml"):
        with pytest.raises(EditError):
            editor.resolve(path)
    assert "shapes/Truck.ttl" in snapshot(onto)["files"]
    assert editor_settings(onto, "local")["shapes"] == {"dirs": ["shapes"], "ns": onto.base_iri + "shapes/"}


def test_split_puts_a_new_individual_in_its_folder(onto):
    from termloom.changes.bundle import merge, split

    text = merge(onto) + f"""
<{IND}van-3> a <{ONS}Truck>, <http://www.w3.org/2002/07/owl#NamedIndividual> ;
    <http://www.w3.org/2000/01/rdf-schema#label> "Van 3"@en ;
    <http://www.w3.org/2000/01/rdf-schema#isDefinedBy> <https://example.org/test/fleet> .
"""
    result = split(onto, text)
    assert not result.problems
    assert [p.relative_to(onto.root).as_posix() for p in result.added] == ["vocab/fleet/_individuals/van-3.ttl"]


@pytest.fixture
def apart(project_dir):
    """Terms under .../def/, so the individuals are under .../id/: not below the terms' own address."""
    path = project_dir / "ontology.yaml"
    for file in [path, *(project_dir / "vocab").rglob("*.ttl"), *(project_dir / "shapes").rglob("*.ttl")]:
        file.write_text(file.read_text().replace("https://example.org/test/", "https://example.org/test/def/"))
    config = load_config(project_dir)
    add_class(config, "fleet", "Driver class")
    add_individual(config, "fleet", "Jan", types=["Driver class"], definition="Drives a truck.")
    add_individual(config, "fleet", "Piet", types=["Driver class"], definition="Drives a van.")
    return load_config(project_dir)


def test_split_takes_back_what_a_tool_changed_about_an_individual(apart):
    from termloom.changes.bundle import merge, split

    folder = apart.root / "vocab/fleet/_individuals"
    text = merge(apart)
    assert f"<{IND}>" in text and not IND.startswith(apart.base_iri)
    r = split(apart, text, allow_delete=True)  # nothing changed
    assert (r.changed, r.added, r.removed, r.problems, r.ignored[1:]) == ([], [], [], [], [])  # [0]: the header
    r = split(apart, text.replace("Drives a truck.", "Drives a tram."), allow_delete=True)
    assert [p.name for p in r.changed] == ["jan.ttl"] and r.removed == []
    assert "Drives a tram." in (folder / "jan.ttl").read_text() and (folder / "piet.ttl").exists()
    g = Graph().parse(data=merge(apart), format="turtle")
    g.remove((URIRef(IND + "piet"), None, None))
    g.add((URIRef(IND + "JAN"), RDF.type, URIRef(apart.ontology_ns + "DriverClass")))
    g.add((URIRef(IND + "JAN"), RDFS.isDefinedBy, URIRef(apart.scheme_iri("fleet"))))
    assert any("'JAN' differs from 'jan'" in p for p in split(apart, g.serialize(format="turtle")).problems)
    g.remove((URIRef(IND + "JAN"), None, None))
    r = split(apart, g.serialize(format="turtle"), allow_delete=True)  # one that somebody did remove
    assert [p.name for p in r.removed] == ["piet.ttl"] and [p.name for p in folder.iterdir()] == ["jan.ttl"]


def test_split_never_ignores_what_has_a_file(apart):
    from termloom.changes.bundle import merge, split

    path = apart.root / "vocab/fleet/_ontology.ttl"
    path.write_text('<https://elsewhere.example/x> <http://www.w3.org/2000/01/rdf-schema#label> "X"@en .\n')
    r = split(apart, merge(apart).replace('"X"@en', '"Y"@en'), allow_delete=True)
    assert r.removed == [] and '"Y"@en' in path.read_text()


def test_data_is_checked_against_the_classes_checks(tmp_path):
    """termloom validate --data: the demo's checks on Shipment, with its individuals mixed in for sh:class."""
    from termloom.files.config import load_config
    from termloom.files.project import load_project
    from termloom.services.validate import check_data

    project = load_project(load_config(Path(__file__).parent.parent / "examples" / "acme-logistics"))
    good = project.config.root / "examples" / "shipments.ttl"
    assert check_data(project, [good]) == []
    bad = tmp_path / "bad.ttl"
    bad.write_text("""@prefix acmeo: <https://example.org/acme/def/ontology/> .
<https://example.org/x/1> a acmeo:Shipment ; acmeo:trackingNumber "X-1" ;
    acmeo:usesTransportMode <https://example.org/acme/id/road> .
<https://example.org/x/2> a acmeo:Shipment ; acmeo:trackingNumber "ACME-2" ;
    acmeo:usesTransportMode <https://example.org/acme/def/ontology/Shipment> .
""", encoding="utf-8")
    found = sorted((i.focus, i.message.split(": ", 1)[1]) for i in check_data(project, [bad]))
    assert found == [("https://example.org/x/1", "needs one tracking number such as ACME-1001."),
                     ("https://example.org/x/2", "travels by one transport mode: road, rail, sea or air.")]
    broken = tmp_path / "broken.ttl"
    broken.write_text("<a> <b> .", encoding="utf-8")
    assert [i.rule for i in check_data(project, [broken])] == ["syntax"]


def test_feedback_on_an_individual_reaches_the_steward(apart):
    from termloom.services.triage import triage

    r = triage(load_project(apart), f"### Term\n\n{IND}jan\n")
    assert (r.found, r.label, r.module, r.assignee) == (True, "Jan", "fleet", "fleet-owner")


def test_an_individual_can_be_a_term(onto):
    add_class(onto, "fleet", "Vehicle kind")
    path = add_individual(onto, "fleet", types=["Vehicle kind"], term="truck")
    text = path.read_text()
    assert path.name == "truck.ttl" and "dcterms:subject t:truck" in text and "skos:definition" in text
    own = add_individual(onto, "fleet", "Truck 7", types=["Truck"], term="truck", definition="The seventh truck.").read_text()
    assert 'rdfs:label "Truck 7"@en' in own and own.count("skos:definition") == 1 and "The seventh truck." in own
    project = load_project(onto)
    assert [i for i in validate(project) if i.severity == "error"] == []
    path.write_text(text.replace("dcterms:subject t:truck", "dcterms:subject t:tractor"))
    assert [i.message for i in validate(load_project(onto)) if i.rule == "unknown-term"] == [
        "Truck (tid:truck): is linked to a term that does not exist: t:tractor."]


def test_problems_in_data_are_said_in_words(tmp_path):
    from termloom.services.validate import check_data

    project = load_project(load_config(Path(__file__).parent.parent / "examples" / "acme-logistics"))
    shapes = Graph().parse(data="""@prefix sh: <http://www.w3.org/ns/shacl#> . @prefix o: <https://example.org/acme/def/ontology/> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> . @prefix x: <https://example.org/x/> .
x:S a sh:NodeShape ; sh:targetClass o:Shipment ;
  sh:property [ sh:path x:weight ; sh:minCount 1 ; sh:maxCount 1 ; sh:datatype xsd:integer ; sh:minInclusive 0 ],
    [ sh:path x:mode ; sh:minCount 2 ; sh:class o:TransportMode ], [ sh:path x:code ; sh:pattern "^A" ; sh:maxLength 3 ],
    [ sh:path x:size ; sh:in ("S" "L") ], [ sh:path [ sh:inversePath x:holds ] ; sh:minCount 1 ],
    [ sh:path x:note ; sh:or ([ sh:minLength 9 ] [ sh:datatype xsd:integer ]) ] .""", format="turtle")
    project.shapes = shapes
    for local, name in (("weight", "gross weight"), ("mode", "transport mode"), ("holds", "holds")):
        project.data.add((URIRef("https://example.org/x/" + local), RDFS.label, Literal(name, lang="en")))
    data = tmp_path / "data.ttl"
    data.write_text("""@prefix o: <https://example.org/acme/def/ontology/> . @prefix x: <https://example.org/x/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
x:one a o:Shipment .
x:two a o:Shipment ; rdfs:label "Second" ; x:weight -5, "heavy" ; x:mode <https://example.org/acme/id/road>, x:one ; x:code "BCDE" ;
  x:size "M" ; x:note "no" . x:box x:holds x:two .""")
    said = [i.message for i in check_data(project, [data])]
    assert not [m for m in said if "<" in m or "-1" in m]
    assert [m for m in said if m.startswith("Shipment one: ")] == [
        "Shipment one: gross weight is missing", "Shipment one: holds (the other way round) is missing",
        "Shipment one: transport mode is missing: it needs at least 2"]
    second = [m.removeprefix("Second (https://example.org/x/two): ") for m in said if m.startswith("Second")]
    assert second == ['code: "BCDE" doesn\'t match the pattern ^A', 'code: "BCDE" is longer than 3 characters',
                      'gross weight: "-5" is less than 0', 'gross weight: "heavy" isn\'t a whole number',
                      "gross weight: at most 1 value, but it has 2", 'note: "no" doesn\'t meet a check (sh:or)',
                      'size: "M" isn\'t one of the values it can have', "transport mode: one isn't a Transport mode"]
