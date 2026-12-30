"""Terms that are values of a class: a class says where its values are (model/ontology.py value_types, editor/values.js)."""

import pytest
from rdflib import Graph, URIRef
from rdflib.namespace import FOAF, OWL, RDF

from termloom.apps.cli import main
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model.ontology import OntologyError, add_class, add_individual, add_property, focus, value_types, with_values
from termloom.model.pipeline import run_questions
from termloom.publishing.digest import make
from termloom.publishing.site import SiteBuilder
from termloom.publishing.site_files import published_graph
from termloom.publishing.site_views import SiteViews
from termloom.services.validate import check_data, validate

T, ONS = "https://example.org/test/", "https://example.org/test/ontology/"


@pytest.fixture
def modes(config):
    def add(*args):
        assert main(["-C", str(config.root), "add", *args]) == 0

    add("term", "Transport mode", "--module", "fleet", "--definition", "A way of moving goods.")
    add("term", "Road transport", "--module", "fleet", "--broader", "transport-mode", "--definition", "Moving goods over roads.")
    add("term", "Express road transport", "--module", "fleet", "--broader", "road-transport", "--definition", "Fast.")
    add("class", "--module", "fleet", "--term", "transport-mode", "--values-under", "Transport mode")
    return load_config(config.root)


def test_every_term_under_it_is_a_value(modes):
    project = load_project(modes)
    cls = URIRef(ONS + "TransportMode")
    assert value_types(project.data) == [(URIRef(T + "express-road-transport"), cls), (URIRef(T + "road-transport"), cls)]
    assert (URIRef(T + "road-transport"), RDF.type, cls) in with_values(project.data)
    assert (URIRef(T + "road-transport"), RDF.type, cls) not in project.data  # the files' own statements stay as they are
    assert not [i for i in validate(project) if i.rule.startswith("value-")]


def test_set_says_it_once(modes, capsys):
    path = modes.root / "vocab/fleet/_ontology/TransportMode.ttl"
    before = path.read_text()
    assert main(["-C", str(modes.root), "set", "TransportMode", "--values-under", "transport-mode"]) == 0
    assert path.read_text() == before
    assert main(["-C", str(modes.root), "set", "TransportMode", "--values-under", "road-transport"]) == 2
    assert "already" in capsys.readouterr().err


def test_what_is_published_says_the_class_of_each_value(modes):
    views = SiteViews(load_project(modes))
    assert (URIRef(T + "road-transport"), RDF.type, URIRef(ONS + "TransportMode")) in published_graph(views)
    found = {e["iri"]: e for e in make(views)["entities"]}
    assert found[T + "road-transport"]["types"] == [ONS + "TransportMode"]
    assert "types" not in found[T + "transport-mode"]


def test_a_term_leads_to_the_one_thing_it_is_the_word_for(modes):
    add_class(modes, "fleet", "Company")
    assert main(["-C", str(modes.root), "add", "term", "Speedy Freight", "--module", "fleet"]) == 0
    add_individual(modes, "fleet", "Speedy Freight", types=["Company"], term="speedy-freight")
    add_individual(modes, "fleet", "Road transport", types=["TransportMode"], term="road-transport")  # a value, which exists twice
    project = load_project(modes)
    link = (URIRef(T + "speedy-freight"), FOAF.focus, URIRef(modes.individuals_ns + "speedy-freight"))
    assert focus(modes, project.data) == [link] and link not in project.data
    g = published_graph(SiteViews(project))
    assert list(g.subject_objects(FOAF.focus)) == [(link[0], link[2])] and (FOAF.focus, RDF.type, OWL.ObjectProperty) in g


def test_a_thing_and_its_term_are_two_views_and_one_search_result(modes):
    add_class(modes, "fleet", "Company")
    assert main(["-C", str(modes.root), "add", "term", "Speedy Freight", "--module", "fleet"]) == 0
    add_individual(modes, "fleet", "Speedy Freight", types=["Company"], term="speedy-freight")
    out = modes.root / "site"
    SiteBuilder(load_project(modes), out).build()
    term, thing = (out / "c/speedy-freight.html").read_text(), (out / "i/speedy-freight.html").read_text()
    assert 'aria-current="page">The term</a><a href="../i/speedy-freight.html">The company</a></nav>' in term
    assert '<a href="../c/speedy-freight.html">The term</a><a href="../i/speedy-freight.html" aria-current="page">The company</a></nav>' in thing
    assert "Models the term" not in thing
    found = "".join(f.read_text() for f in (out / "search/e").iterdir())
    assert '"Term and company"' in found and '"i/speedy-freight.html"' not in found
    for ext in ("ttl", "jsonld"):
        assert "focus" in (out / f"c/speedy-freight.{ext}").read_text() and "focus" not in (out / f"i/speedy-freight.{ext}").read_text()
        g = Graph().parse(out / f"c/speedy-freight.{ext}")
        assert len(list(g.triples((None, FOAF.focus, None)))) == 1


def test_an_individual_for_a_value_exists_twice(modes):
    add_individual(modes, "fleet", "Road transport", types=["TransportMode"], term="road-transport")
    add_individual(modes, "fleet", "Teleport", types=["TransportMode"])
    said = [i.message for i in validate(load_project(modes)) if i.rule == "value-twice"]
    assert len(said) == 2
    assert any("exists twice" in m for m in said) and any("Use the term that means the same" in m for m in said)


def test_a_rule_can_name_a_value(modes):
    add_property(modes, "fleet", "uses mode", range="TransportMode")
    add_class(modes, "fleet", "Road trip", rules=["usesMode value road-transport"])
    g = Graph().parse(modes.root / "vocab/fleet/_ontology/RoadTrip.ttl")
    assert (None, OWL.hasValue, URIRef(T + "road-transport")) in g
    with pytest.raises(OntologyError):  # a term, but not a value
        add_class(modes, "fleet", "Mode trip", rules=["usesMode value transport-mode"])


def test_questions_and_data_know_the_values(modes):
    (modes.root / "questions").mkdir(exist_ok=True)
    (modes.root / "questions/fleet.yaml").write_text(
        "- question: Which transport modes are there?\n  query: SELECT ?x WHERE { ?x a to:TransportMode }\n  expect: [road-transport]\n")
    cfg = load_config(modes.root)
    result, = run_questions(load_project(cfg))["fleet"]
    assert result.status == "pass", result.detail


SHAPE = f"""
@prefix sh: <http://www.w3.org/ns/shacl#> .
<{T}shapes/Trip> a sh:NodeShape ; sh:targetClass <{ONS}Trip> ; sh:property [ sh:path <{ONS}usesMode> ; sh:class <{ONS}TransportMode> ] .
"""


def test_data_may_use_the_values_and_nothing_else(modes):
    project = load_project(modes)
    project.shapes.parse(data=SHAPE, format="turtle")
    data = modes.root / "trips.ttl"
    data.write_text(f"<https://x.example/1> a <{ONS}Trip> ; <{ONS}usesMode> <{T}road-transport> .\n"
                    f"<https://x.example/2> a <{ONS}Trip> ; <{ONS}usesMode> <{T}transport-mode> .\n")
    assert [i.focus for i in check_data(project, [data])] == ["https://x.example/2"]
