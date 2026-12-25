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
    assert s["lookups"] == {"wikidata": False, "vocabularies": []}  # outside services: off by default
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
        "Road train (to:RoadTrain): can never have members: it is a kind of Trailer and of Vehicle, which never overlap.",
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
