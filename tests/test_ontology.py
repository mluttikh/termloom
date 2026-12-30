"""OWL classes and properties: adding them, checking them, and the round trip through ontology tools."""

import pytest
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, OWL, RDF, RDFS, SKOS

from termloom.apps.api import Project
from termloom.apps.cli import main
from termloom.changes.bundle import merge, split
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project
from termloom.model.ontology import OntologyError, add_class, add_property, class_id, describe, property_id
from termloom.services.validate import validate

T = "https://example.org/test/"
OT = T + "ontology/"
ONTO = "vocab/fleet/_ontology"


def issues(config):
    """The problems, but not that the module has classes while its aim is still shared words, or
    that its terms have no Dutch definitions (test_pipeline.py)."""
    return {(i.rule, i.severity) for i in validate(load_project(config)) if i.rule not in ("aim-behind", "missing-translation")}


@pytest.fixture
def model(config):
    """Vehicle and Truck model the terms; a driver; a weight."""
    add_class(config, "fleet", term="vehicle")
    add_class(config, "fleet", term="truck", subclass_of=["Vehicle"])
    add_class(config, "fleet", "Person", definition="A human being.", subclass_of=["schema:Person"])
    add_property(config, "fleet", "has driver", definition="Who drives it.", domain=["Vehicle"], range="Person")
    add_property(config, "fleet", "has weight", definition="In kilograms.", domain=["Vehicle"], range="number")
    return config


def test_ids_follow_owl_conventions():
    assert class_id("Pallet jack") == "PalletJack" and class_id("café") == "Cafe"
    assert property_id("has weight") == "hasWeight" and property_id("Weight in kg") == "weightInKg"


def test_several_domains_mean_both(model):
    """RDF: whatever has the property is a member of every domain. People often mean either, so validate says it."""
    def said():
        return [i.message for i in validate(load_project(model)) if i.rule == "several-domains"]

    add_property(model, "fleet", "is insured by", definition="Who insures it.", domain=["Vehicle", "Truck"], range="Person")
    assert not said()  # a truck is a vehicle already
    add_property(model, "fleet", "is owned by", definition="Who owns it.", domain=["Vehicle", "Person"], range="Person")
    assert len(said()) == 1 and "has several domains. Everything that has this property then counts as both Person and Vehicle." in said()[0]
    path = model.root / ONTO / "isInsuredBy.ttl"
    path.write_text(path.read_text().replace("rdfs:range to:Person", "rdfs:range to:Person, to:Vehicle"))
    assert any("has several ranges. Everything this property links to then counts as both" in m for m in said())


def test_classes_and_properties_get_their_own_files(model):
    from rdflib.namespace import XSD

    root = model.root
    assert sorted(p.name for p in (root / ONTO).iterdir()) == [
        "Person.ttl", "Truck.ttl", "Vehicle.ttl", "hasDriver.ttl", "hasWeight.ttl"]
    g = Graph().parse(root / ONTO / "Truck.ttl")
    truck = URIRef(OT + "Truck")
    assert (truck, RDF.type, OWL.Class) in g and (truck, RDFS.subClassOf, URIRef(OT + "Vehicle")) in g
    assert (truck, DCTERMS.subject, URIRef(T + "truck")) in g  # models the term, doesn't replace it
    assert (truck, RDFS.isDefinedBy, URIRef(T + "fleet")) in g
    assert (truck, RDFS.label, Literal("Vrachtwagen", lang="nl")) in g  # names and definitions come from the term
    assert any(str(o).startswith("A large motor vehicle") for o in g.objects(truck, SKOS.definition))
    assert (URIRef(OT + "Person"), RDFS.subClassOf, URIRef("https://schema.org/Person")) in Graph().parse(
        root / ONTO / "Person.ttl")
    weight = Graph().parse(root / ONTO / "hasWeight.ttl")
    assert (URIRef(OT + "hasWeight"), RDF.type, OWL.DatatypeProperty) in weight
    assert (URIRef(OT + "hasWeight"), RDFS.range, XSD.decimal) in weight
    assert (URIRef(OT + "hasDriver"), RDF.type, OWL.ObjectProperty) in Graph().parse(root / ONTO / "hasDriver.ttl")
    assert not issues(model)
    assert main(["-C", str(root), "check", "--only", "format"]) == 0


@pytest.mark.parametrize("call, message", [
    (lambda c: add_class(c, "fleet", "Vehicle"), "already a class or property 'Vehicle'"),
    (lambda c: add_class(c, "fleet", "vehicle", id="vehicle"), "differs only in upper/lower case"),
    (lambda c: add_class(c, "fleet", "Bus", subclass_of=["Spaceship"]), "Cannot find a class called 'Spaceship'"),
    (lambda c: add_property(c, "fleet", "weight", kind="object", range="number"), "is a datatype"),
    (lambda c: add_property(c, "fleet", "load", kind="datatype", range="Vehicle"), "is a class"),
    (lambda c: add_property(c, "fleet", "size", range="number", inverse_of="has driver"), "Only object properties"),
    (lambda c: add_class(c, "fleet", "Bus", rules=["hasDriver some Persn"]), "In 'hasDriver some Persn': There is no class"),
])
def test_mistakes_are_refused(model, call, message):
    with pytest.raises(OntologyError, match=message):
        call(model)


def test_the_ontology_namespace_is_configurable(config):
    path = config.root / "ontology.yaml"
    path.write_text(path.read_text() + "\nontology:\n  iri: https://example.org/onto#\n  prefix: ex\n")
    cfg = load_config(config.root)
    assert cfg.class_iri("Truck") == "https://example.org/onto#Truck" and cfg.ontology_iri == "https://example.org/onto"
    add_class(cfg, "fleet", "Truck")
    assert "ex:Truck" in (cfg.root / ONTO / "Truck.ttl").read_text()
    path.write_text(path.read_text().replace("https://example.org/onto#", T))
    with pytest.raises(ConfigError, match="must differ from base_iri"):
        load_config(config.root)


def test_validation_explains_ontology_mistakes(model):
    from rdflib.namespace import XSD

    root = model.root
    (root / ONTO / "Broken.ttl").write_text(f"""
@prefix owl: <{OWL}> . @prefix rdfs: <{RDFS}> . @prefix dcterms: <{DCTERMS}> .
@prefix xsd: <{XSD}> . @prefix skos: <{SKOS}> . @prefix t: <{T}> . @prefix to: <{OT}> .
to:Wagon a owl:Class ; rdfs:subClassOf to:Cart, [ a owl:Restriction ; owl:onProperty to:pulls ;
    owl:someValuesFrom to:Cart ] ; dcterms:subject t:nothing .
to:Cart a owl:Class ; rdfs:label "Cart"@en ; rdfs:subClassOf to:Wagon ; rdfs:isDefinedBy t:fleet .
to:hasName a owl:ObjectProperty ; rdfs:label "has name"@en ; rdfs:range xsd:string ; rdfs:isDefinedBy t:fleet .
to:carries a owl:DatatypeProperty ; rdfs:label "carries"@en ; rdfs:range to:Cart ; rdfs:isDefinedBy t:fleet .
to:Lorry a owl:Class ; rdfs:label "Truck"@en ; rdfs:isDefinedBy t:fleet ; skos:definition "x"@en .
t:Shed a owl:Class .
<{OT[:-1]}> a owl:Ontology .
""")
    found = issues(model)
    for rule in ("class-name", "class-module", "class-loop", "unknown-term", "unknown-property", "range-kind"):
        assert (rule, "error") in found, rule
    for rule in ("class-definition", "duplicate-class-name", "class-namespace", "ontology-header"):
        assert (rule, "warning") in found, rule
    messages = [i.message for i in validate(load_project(model))]
    assert any("refers to a property that does not exist: to:pulls" in m for m in messages)
    assert any("holds a value (a datatype property), but its range Cart is a class" in m for m in messages)


def test_a_term_that_is_also_a_class_is_flagged(config):
    path = config.root / "vocab/fleet/truck.ttl"
    path.write_text(path.read_text().replace("a skos:Concept", "a skos:Concept, owl:Class").replace(
        "@prefix", f"@prefix owl: <{OWL}> .\n@prefix", 1))
    assert ("concept-as-class", "info") in issues(config)


def test_restrictions_are_put_in_words():
    g = Graph().parse(data=f"""@prefix owl: <{OWL}> . @prefix rdfs: <{RDFS}> . @prefix to: <{OT}> .
to:hasWheel rdfs:label "has wheel"@en . to:Wheel rdfs:label "Wheel"@en . to:Truck rdfs:label "Truck"@en .
to:Van rdfs:label "Van"@en .
to:X rdfs:subClassOf
  [ owl:onProperty to:hasWheel ; owl:someValuesFrom to:Wheel ],
  [ owl:onProperty to:hasWheel ; owl:minQualifiedCardinality 4 ; owl:onClass to:Wheel ],
  [ owl:unionOf ( to:Truck to:Van ) ],
  [ owl:onProperty to:hasWheel ; owl:allValuesFrom [ owl:complementOf to:Truck ] ] .
""", format="turtle")
    texts = sorted(describe(g, o, "en") for o in g.objects(URIRef(OT + "X"), RDFS.subClassOf))
    assert texts == ["Truck or Van", "has wheel: at least 4 Wheel", "has wheel: at least one Wheel",
                     "has wheel: only (not Truck)"]


def test_the_ontology_goes_through_protege_and_back(model):
    root = model.root
    (root / "vocab/fleet/_ontology.ttl").write_text(
        f"@prefix owl: <{OWL}> . @prefix to: <{OT}> .\n[] a owl:AllDisjointClasses ; owl:members ( to:Truck to:Person ) .\n")
    assert main(["-C", str(root), "check", "--fix"]) == 0
    text = merge(model, ["fleet"])
    assert "owl:Ontology" in text  # the header, made from ontology.yaml
    assert split(model, text, ["fleet"], dry_run=True).changed == []  # unchanged round trip

    # Edited in Protégé: a new class with a restriction, the usual declarations, and a header.
    edited = Graph().parse(data=text, format="turtle")
    bus = URIRef(OT + "Bus")
    edited.add((bus, RDF.type, OWL.Class))
    edited.add((bus, RDFS.label, Literal("Bus", lang="en")))
    edited.add((bus, SKOS.definition, Literal("A vehicle for many passengers.", lang="en")))
    edited.add((bus, RDFS.subClassOf, URIRef(OT + "Vehicle")))
    edited.add((bus, RDFS.isDefinedBy, URIRef(T + "fleet")))
    edited.add((SKOS.prefLabel, RDF.type, OWL.AnnotationProperty))
    result = split(model, edited, ["fleet"])
    assert not result.problems
    assert [p.relative_to(root).as_posix() for p in result.added] == [f"{ONTO}/Bus.ttl"]
    assert (root / "vocab/fleet/_ontology.ttl").exists() and not result.changed
    assert not issues(model)


def test_the_change_summary_names_classes_and_puts_rules_in_words(model):
    from termloom.changes.diff import compute_changes, render_markdown
    from termloom.files.project import load_texts

    base = load_project(model)
    root = model.root
    texts = {p: p.read_text() for p in root.rglob("*.ttl")}
    truck = root / ONTO / "Truck.ttl"
    texts[truck] = texts[truck].replace(
        "rdfs:subClassOf to:Vehicle", "rdfs:subClassOf to:Vehicle, [ a owl:Restriction ; owl:onProperty to:hasDriver ; "
        "owl:someValuesFrom to:Person ]")
    add_class(model, "fleet", "Bus", definition="A vehicle for many passengers.", subclass_of=["Vehicle"])
    texts[root / ONTO / "Bus.ttl"] = (root / ONTO / "Bus.ttl").read_text()
    head = load_texts(model, texts)
    text = render_markdown(compute_changes(base, head))
    assert "- New class **Bus** (`to:Bus`) under *Vehicle*" in text
    assert "added rule: has driver: at least one Person" in text


def test_class_ids_that_differ_only_in_case_are_an_error(model):
    path = model.root / ONTO / "Truck.ttl"
    (model.root / ONTO / "extra.ttl").write_text(path.read_text().replace("to:Truck", "to:TRUCK"))
    assert ("case-clash", "error") in issues(model)


def page(path) -> str:
    """A page of the website, without the links' tooltips."""
    import re

    return re.sub(r' title="[^"]*"', "", path.read_text())


def test_the_website_has_pages_for_classes_and_properties(model, tmp_path):
    from termloom.publishing.site import SiteBuilder

    (model.root / ONTO / "Truck.ttl").write_text((model.root / ONTO / "Truck.ttl").read_text().replace(
        "rdfs:subClassOf to:Vehicle", "rdfs:subClassOf to:Vehicle, [ a owl:Restriction ; owl:onProperty to:hasDriver ; "
        "owl:someValuesFrom to:Person ]"))
    (model.root / "vocab/fleet/_ontology.ttl").write_text(
        f"@prefix owl: <{OWL}> . @prefix to: <{OT}> .\n[] a owl:AllDisjointClasses ; owl:members ( to:Vehicle to:Person ) .\n")
    out = tmp_path / "site"
    builder = SiteBuilder(load_project(model), out)
    builder.build()
    assert builder.ontology_pages == 5
    truck = page(out / "o/Truck.html")
    assert '<a href="../o/hasDriver.html"' in truck and "at least one" in truck  # the rule, with links
    assert 'href="../c/truck.html"' in truck  # the term it models
    assert 'Properties from <a href="../o/Vehicle.html">Vehicle</a>' in truck  # inherited property
    assert "Every <strong>Truck</strong> is a <a href=\"../o/Vehicle.html\">Vehicle</a>." in truck  # the summary
    assert "[comment] Truck" in truck.replace("%5B", "[").replace("%5D", "]").replace("+", " ")
    assert "Propose a narrower term" not in truck  # not on classes
    vehicle = page(out / "o/Vehicle.html")
    assert 'href="../o/Person.html"' in vehicle.split("Never also")[1].split("</div>")[0]
    assert "<td>number</td>" in vehicle  # datatypes in words
    weight = (out / "o/hasWeight.html").read_text()
    assert "Value (datatype property)" in weight
    # One word, two views: links between the two pages, which keep their own addresses.
    term = page(out / "c/truck.html")
    assert '<a href="../c/truck.html" aria-current="page">The term</a><a href="../o/Truck.html">The class</a></nav>' in term
    assert '<a href="../c/truck.html">The term</a><a href="../o/Truck.html" aria-current="page">The class</a></nav>' in truck
    assert "In the ontology it is the class" not in term and "Models the term" not in truck  # the views say it
    assert "The term and the class share this definition." in term and "The term and the class share this definition." in truck
    assert 'class="views"' not in page(out / "o/Person.html")  # no term
    assert "to:hasDriver some to:Person" in truck and "SubClassOf:" in truck  # in formal notation
    module = (out / "m/fleet.html").read_text()
    assert 'id="classes"' in module and "../o/hasDriver.html" in module
    assert "owl:Ontology" in (out / "downloads/t.ttl").read_text()
    found = "".join(f.read_text() for f in (out / "search/e").iterdir())
    assert '"o/Person.html"' in found  # classes are found too
    assert '"o/Truck.html"' not in found and '["Truck","c/truck.html","Term and class"' in found  # but a word once


def test_feedback_on_a_class_reaches_its_steward(model):
    from termloom.services.triage import triage

    result = triage(load_project(model), f"### Term\n\nTruck ({OT}Truck)\n\n### Your comment\n\nAnd vans?")
    assert result.found and result.concept == OT + "Truck" and result.module == "fleet"
    assert result.assignee == "fleet-owner"


CONTRADICTIONS = {
    # file content (after the prefixes) -> what the message must say
    "to:Truck rdfs:subClassOf to:Person .": "Truck (to:Truck): can never have members: it is a kind of Person and of Vehicle, which never overlap.",
    "to:Truck owl:disjointWith to:Vehicle .": "it is a kind of Vehicle, and also declared never to overlap with it.",
    ("to:Vehicle rdfs:subClassOf [ owl:onProperty to:hasDriver ; owl:maxCardinality 1 ] .\n"
     "to:Truck rdfs:subClassOf [ owl:onProperty to:hasDriver ; owl:minQualifiedCardinality 2 ; owl:onClass to:Person ] ."):
        "has driver must have at least 2 Person, and at most 1 (from Vehicle).",
    ("to:hasDriver a owl:FunctionalProperty .\n"
     "to:Truck rdfs:subClassOf [ owl:onProperty to:hasDriver ; owl:minCardinality 2 ] ."):
        "has driver must have at least 2, but has driver has only one value.",
    ("to:Truck rdfs:subClassOf [ owl:onProperty to:hasDriver ; owl:allValuesFrom to:Person ],"
     " [ owl:onProperty to:hasDriver ; owl:someValuesFrom to:Vehicle ] ."):
        "every has driver must be a Person, but it must have at least one Vehicle, and those never overlap.",
    "to:Truck rdfs:subClassOf [ owl:onProperty to:hasDriver ; owl:someValuesFrom to:Truck ] .":
        "it must have at least one Truck as has driver, but the values of has driver are always a Person",
}


def test_a_class_that_needs_an_impossible_one_points_to_it(model):
    (model.root / ONTO / "extra.ttl").write_text(f"@prefix owl: <{OWL}> . @prefix rdfs: <{RDFS}> . @prefix to: <{OT}> .\n"
        "[] a owl:AllDisjointClasses ; owl:members ( to:Vehicle to:Person ) .\n"
        'to:Ghost a owl:Class ; rdfs:label "Ghost"@en ; rdfs:subClassOf to:Person , to:Vehicle .\nto:haunts a owl:ObjectProperty ; rdfs:label "haunts"@en ; rdfs:range to:Ghost .\n'
        "to:Truck rdfs:subClassOf [ a owl:Restriction ; owl:onProperty to:haunts ; owl:someValuesFrom to:Ghost ] .\n", encoding="utf-8")
    found = [i.message for i in validate(load_project(model)) if i.rule == "unsatisfiable-class"]
    assert any("it must have at least one Ghost as haunts, and Ghost can never have members; see that class's problem." in x for x in found), found
    assert not any(x.startswith("Truck") and "never overlap" in x for x in found)
    assert any("Ghost (to:Ghost): can never have members: it is a kind of Person and of Vehicle" in x for x in found)


@pytest.mark.parametrize("content", list(CONTRADICTIONS))
def test_classes_that_can_never_have_members_are_explained(model, content):
    root = model.root
    (root / "vocab/fleet/_ontology.ttl").write_text(
        f"@prefix owl: <{OWL}> . @prefix to: <{OT}> .\n[] a owl:AllDisjointClasses ; owl:members ( to:Vehicle to:Person ) .\n")
    (root / ONTO / "extra.ttl").write_text(f"@prefix owl: <{OWL}> . @prefix rdfs: <{RDFS}> . @prefix to: <{OT}> .\n{content}\n")
    problems = [i for i in validate(load_project(model)) if i.rule == "unsatisfiable-class"]
    assert len(problems) == 1, [p.message for p in problems]  # Truck only, not again for its subclasses
    assert CONTRADICTIONS[content] in problems[0].message
    assert problems[0].severity == "error"


def test_rules_that_fit_together_are_fine(model):
    (model.root / ONTO / "extra.ttl").write_text(f"""@prefix owl: <{OWL}> . @prefix rdfs: <{RDFS}> . @prefix to: <{OT}> .
to:Vehicle rdfs:subClassOf [ owl:onProperty to:hasDriver ; owl:maxCardinality 2 ] .
to:Truck rdfs:subClassOf [ owl:onProperty to:hasDriver ; owl:qualifiedCardinality 1 ; owl:onClass to:Person ],
    [ owl:onProperty to:hasDriver ; owl:allValuesFrom to:Person ], [ owl:onProperty to:hasDriver ; owl:someValuesFrom to:Person ] .
""")
    assert not [i for i in validate(load_project(model)) if i.rule == "unsatisfiable-class"]


@pytest.mark.parametrize("content", list(CONTRADICTIONS))
def test_the_editor_finds_the_same_problems(model, content):
    """The editor's model (while you edit) and the engine's project checks (validate) see the same problems."""
    import json
    import shutil
    import subprocess
    from pathlib import Path

    from termloom.model.project_data import editor_settings, snapshot

    if not shutil.which("node"):
        pytest.skip("node is not installed")
    root = model.root
    (root / "vocab/fleet/_ontology.ttl").write_text(
        f"@prefix owl: <{OWL}> . @prefix to: <{OT}> .\n[] a owl:AllDisjointClasses ; owl:members ( to:Vehicle to:Person ) .\n")
    (root / ONTO / "extra.ttl").write_text(f"@prefix owl: <{OWL}> . @prefix rdfs: <{RDFS}> . @prefix to: <{OT}> .\n{content}\n")
    found = [i for i in validate(load_project(model)) if i.rule == "unsatisfiable-class"]
    payload = {"settings": editor_settings(model, "local"), "files": snapshot(model)["files"]}
    script = Path(__file__).parent / "js" / "consistency_parity.mjs"
    r = subprocess.run(["node", str(script)], input=json.dumps(payload), capture_output=True, text=True, check=True)
    editor = json.loads(r.stdout)
    assert [p["cls"] for p in editor] == [i.focus for i in found] and found
    assert all(i.message.endswith(p["text"]) for p, i in zip(editor, found))


def test_value_patterns_match_the_shared_cases():
    """The editor checks values with the same patterns (tests/js/values.test.mjs runs these cases too)."""
    import json
    from pathlib import Path

    from rdflib.namespace import XSD

    from termloom.model.ontology import fits

    cases = json.loads((Path(__file__).parent / "value-cases.json").read_text())["cases"]
    wrong = [(dt, v) for dt, v, ok in cases if fits(v, XSD[dt]) != ok]
    assert not wrong


def test_rules_and_full_definitions_in_manchester_syntax(model):
    """add-class --rule / --defined-as take the editor's text view; names are ids, 'names' or prefix:name."""
    from termloom.model.expressions import read, to_text

    root = model.root
    assert main(["-C", str(root), "add", "class", "--module", "fleet", "Driven truck", "--subclass-of", "Truck",
                 "--definition", "A truck with a driver.",
                 "--rule", "'has weight' some number", "--rule", "hasDriver exactly 1 Person",
                 "--defined-as", "Truck and (hasDriver some Person)"]) == 0
    g = Graph().parse(root / ONTO / "DrivenTruck.ttl")
    s = URIRef(OT + "DrivenTruck")
    short = lambda v: str(v).replace("http://www.w3.org/2001/XMLSchema#", "xsd:").rsplit("/", 1)[-1]  # noqa: E731
    assert sorted(to_text(read(g, o), short) for o in g.objects(s, RDFS.subClassOf) if not isinstance(o, URIRef)) == [
        "hasDriver exactly 1 Person", "hasWeight some xsd:decimal"]
    assert [to_text(read(g, o), short) for o in g.objects(s, OWL.equivalentClass)] == ["Truck and (hasDriver some Person)"]
    assert describe(g, g.value(s, OWL.equivalentClass), "en", short) == "Truck and (hasDriver: at least one Person)"
    assert not issues(model)
    assert main(["-C", str(root), "check", "--only", "format"]) == 0


def test_property_characteristics_chains_and_same_properties(model, tmp_path):
    """add-property --characteristic / --same-as / --disjoint-with / --chain; validate and the website."""
    from termloom.publishing.site import SiteBuilder

    root = model.root
    assert main(["-C", str(root), "add", "property", "--module", "fleet", "has co-driver", "--domain", "Vehicle",
                 "--range", "Person", "--definition", "A second driver.", "--characteristic", "irreflexive",
                 "--disjoint-with", "has driver"]) == 0
    assert main(["-C", str(root), "add", "property", "--module", "fleet", "has driver of driver",
                 "--domain", "Vehicle", "--range", "Person", "--definition", "Who drives its driver.",
                 "--chain", "has driver, has driver", "--same-as", "schema:knows"]) == 0
    g = Graph().parse(root / ONTO / "hasDriverOfDriver.ttl")
    chain = g.value(URIRef(OT + "hasDriverOfDriver"), OWL.propertyChainAxiom)
    from rdflib.collection import Collection

    assert list(Collection(g, chain)) == [URIRef(OT + "hasDriver")] * 2
    assert not issues(model)
    with pytest.raises(OntologyError, match="Only object properties can be transitive"):
        add_property(model, "fleet", "mass", range="number", characteristics=["transitive"])
    out = tmp_path / "site"
    SiteBuilder(load_project(model), out).build()
    chain = page(out / "o/hasDriverOfDriver.html")
    assert 'Property chain</dt><dd><a href="../o/hasDriver.html">has driver</a>, then <a href="../o/hasDriver.html">' in chain
    assert "Equivalent to</dt>" in chain and "<dt>Domain <a" in chain and "<dt>Range <a" in chain
    assert "<dd>irreflexive</dd>" in page(out / "o/hasCoDriver.html")
    # A chain on a property with at most one value is something reasoners can't handle.
    path = root / ONTO / "hasDriverOfDriver.ttl"
    path.write_text(path.read_text().replace("a owl:ObjectProperty", "a owl:ObjectProperty, owl:FunctionalProperty"))
    assert ("property-axioms", "error") in issues(model)


def test_a_value_property_with_limits(model):
    from rdflib.namespace import XSD

    assert main(["-C", str(model.root), "add", "property", "--module", "fleet", "plate", "--domain", "Vehicle",
                 "--definition", "The registration plate.", "--range", "text[maxLength 8, pattern \"^[A-Z0-9-]+$\"]"]) == 0
    g = Graph().parse(model.root / ONTO / "plate.ttl")
    rng = g.value(URIRef(OT + "plate"), RDFS.range)
    assert g.value(rng, OWL.onDatatype) == XSD.string
    assert describe(g, rng, "en", lambda n: "text") == "text (at most 8 characters, matching ^[A-Z0-9-]+$)"
    assert not issues(model)
    with pytest.raises(OntologyError, match="Only kinds of value have limits"):
        add_property(model, "fleet", "boss", range="Person[>= 1]")


def test_keys_divisions_and_same_or_different_individuals(model, tmp_path):
    """add-class --key / --divided-into; add-individual --same-as / --different-from; validate and the website."""
    from rdflib.collection import Collection

    from termloom.publishing.site import SiteBuilder

    root = model.root
    add_class(model, "fleet", "Van", definition="A small truck.", subclass_of=["Vehicle"])
    assert main(["-C", str(root), "add", "class", "--module", "fleet", "Road vehicle", "--definition", "Any vehicle.",
                 "--divided-into", "Truck, Van", "--key", "has weight"]) == 0
    g = Graph().parse(root / ONTO / "RoadVehicle.ttl")
    s = URIRef(OT + "RoadVehicle")
    assert list(Collection(g, g.value(s, OWL.disjointUnionOf))) == [URIRef(OT + "Truck"), URIRef(OT + "Van")]
    assert list(Collection(g, g.value(s, OWL.hasKey))) == [URIRef(OT + "hasWeight")]
    with pytest.raises(OntologyError, match="two or more classes"):
        add_class(model, "fleet", "Odd", divided_into=["Truck"])
    for label, extra in (("Jan", []), ("Piet", ["--different-from", "jan", "--same-as", "https://example.org/people/piet"])):
        assert main(["-C", str(root), "add", "individual", "--module", "fleet", label, "--type", "Person", *extra]) == 0
    assert not issues(model)
    out = tmp_path / "site"
    SiteBuilder(load_project(model), out).build()
    page = (out / "o/RoadVehicle.html").read_text()
    assert 'Divided into</span> <a href="../o/Truck.html"' in page and '?</a></span> <a href="../o/hasWeight.html"' in page and "Identified by <a class" in page
    piet = next((out / "i").glob("piet*.html")).read_text()
    assert "Different from</span> <a href=" in piet and "Same as</span>" in piet and "<h2>Values</h2>" not in piet
    ind = root / "vocab/fleet/_individuals/piet.ttl"
    ind.write_text(ind.read_text().replace("owl:differentFrom", "owl:sameAs <https://example.org/test/id/jan> ;\n    owl:differentFrom"))
    assert ("individual-same", "error") in issues(model)


def test_a_number_and_a_property_of_several_steps(model):
    """OWL reasoners stop at a rule that counts what a chain gives, and at its inverse."""
    root = str(model.root)
    add = lambda *a: main(["-C", root, "add", "property", "--module", "fleet", *a])  # noqa: E731
    assert add("has backup driver", "--definition", "The driver of its driver.", "--domain", "Vehicle", "--range", "Person",
               "--chain", "has driver, has driver") == 0
    assert add("is backup driver of", "--definition", "The other way round.", "--domain", "Person", "--range", "Vehicle",
               "--inverse-of", "has backup driver") == 0
    assert not issues(model)
    rule = "isBackupDriverOf {} Vehicle"
    assert main(["-C", root, "add", "class", "--module", "fleet", "Backup driver", "--definition", "A driver who steps in.",
                 "--subclass-of", "Person", "--rule", rule.format("some")]) == 0
    assert not issues(model)
    assert main(["-C", root, "add", "class", "--module", "fleet", "Single backup driver", "--definition", "One who steps in once.",
                 "--subclass-of", "Person", "--rule", rule.format("exactly 1")]) == 0
    assert issues(model) == {("property-steps", "warning")}


def test_names_in_other_languages_on_the_command_line(model, capsys):
    import dataclasses

    add = lambda cfg, langs: add_class(cfg, "fleet", "Trailer", definition="Pulled by a truck.",  # noqa: E731
                                       translations={"name": langs, "definition": {}})
    with pytest.raises(OntologyError, match="has no language 'xx'"):
        add(model, {"xx": "?"})
    path = add(dataclasses.replace(model, languages=["en", "nl"]), {"nl": "Aanhanger"})
    assert '"Aanhanger"@nl' in path.read_text(encoding="utf-8")


def test_add_to_a_class_that_exists(model, capsys):
    """add-to-class: rules need relations, and relations need the class first. Nothing is written twice or taken away."""
    from termloom.model.expressions import read, to_text

    def run(*args):
        return main(["-C", str(model.root), "set", *args])

    path, s = model.root / ONTO / "Truck.ttl", URIRef(OT + "Truck")
    before = set(Graph().parse(path).triples((None, None, None)))
    rule = ["Truck", "--rule", "'has driver' exactly 1 Person", "--defined-as", "Vehicle and (hasDriver some Person)", "--disjoint-with", "Person"]
    assert run(*rule) == 0 and "Changed" in capsys.readouterr().out
    g, text = Graph().parse(path), path.read_text()
    short = lambda v: str(v).rsplit("/", 1)[-1]  # noqa: E731
    assert "hasDriver exactly 1 Person" in [to_text(read(g, o), short) for o in g.objects(s, RDFS.subClassOf)]
    assert (s, OWL.disjointWith, URIRef(OT + "Person")) in g
    assert {t for t in before if not any(type(x).__name__ == "BNode" for x in t)} <= set(g)
    assert run(*rule) == 0 and "says that already" in capsys.readouterr().out and path.read_text() == text
    assert main(["-C", str(model.root), "check", "--only", "format"]) == 0
    assert run("Truck") == 2 and run("Truck", "--subclass-of", "Truck") == 2 and run("Nothing such", "--rule", "hasDriver some Person") == 2
    assert path.read_text() == text


def test_an_expected_answer_in_the_short_form(model):
    from termloom.model.pipeline import run_questions

    folder = model.root / "questions"
    folder.mkdir(exist_ok=True)
    prefix = next(p for p, ns in model.all_prefixes().items() if ns == OT)
    query = "  query: SELECT ?x WHERE { ?x a owl:Class }\n"
    (folder / "fleet.yaml").write_text(
        f"- question: Which classes are there?\n{query}  expect: ['{prefix}:Truck', Person, '{OT}Vehicle']\n"
        f"- question: Is there a ship?\n{query}  expect: ['{prefix}:Ship']\n")
    assert [r.status for r in run_questions(load_project(model))["fleet"]] == ["pass", "fail"]


def test_a_class_with_another_definition_than_its_term_is_told(model):
    def said():
        return [(i.severity, i.message) for i in validate(load_project(model)) if i.rule == "class-definition-differs"]

    assert not said()  # a new class takes the definition of its term
    term, cls = model.root / "vocab/fleet/truck.ttl", model.root / ONTO / "Truck.ttl"
    text = next(str(o) for o in Graph().parse(term).objects(URIRef(T + "truck"), SKOS.definition) if o.language == "en")
    before = term.read_text()
    term.write_text(before.replace(text, "A crate for moving cats."))
    [(severity, message)] = said()
    assert severity == "info" and "has another definition than its term Truck" in message
    # Only the spaces differ, or the class has no definition in that language: nothing to say.
    term.write_text(before.replace(text, text.replace(" ", "  ", 1)))
    assert not said()
    term.write_text(before.replace(text, "A crate for moving cats."))
    here = cls.read_text()
    cls.write_text(here.replace(f'"{text}"@en', f'"{text}"@fr'))
    assert not said()
    # The class says that its definition is one of its own.
    assert "cmns-av:adaptedFrom" in message
    cls.write_text(here + f"\n<{OT}Truck> <https://www.omg.org/spec/Commons/AnnotationVocabulary/adaptedFrom> <{T}truck> .\n")
    assert not said()


def test_a_class_added_with_a_definition_of_its_own_says_so(model):
    same = add_class(model, "fleet", term="truck", id="Same")
    apart = add_class(model, "fleet", term="truck", id="Apart", definition="A motor vehicle made to carry goods, over 3.5 t.")
    assert "adaptedFrom" not in same.read_text() and "cmns-av:adaptedFrom" in apart.read_text()
    assert not [i for i in validate(load_project(model)) if i.rule == "class-definition-differs"]


def test_a_class_changes_with_the_definition_of_its_term(model):
    project = Project(model.root)
    cls = model.root / ONTO / "Truck.ttl"
    set_to = lambda text: project.apply([{"edit": "setText", "term": T + "truck", "field": "definition", "lang": "en", "to": text}])  # noqa: E731
    set_to("A motor vehicle that carries goods.")
    files = project.save()
    assert cls.resolve() in [f.resolve() for f in files] and '"A motor vehicle that carries goods."@en' in cls.read_text()
    # Until it says that it has a definition of its own.
    cls.write_text(cls.read_text() + f"\n<{OT}Truck> <https://www.omg.org/spec/Commons/AnnotationVocabulary/adaptedFrom> <{T}truck> .\n")
    project = Project(model.root)
    set_to("A road vehicle that carries goods.")
    project.save()
    assert '"A motor vehicle that carries goods."@en' in cls.read_text()
