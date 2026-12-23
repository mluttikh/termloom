import random

import pytest
from rdflib import Graph
from rdflib.compare import isomorphic

from termloom.files.namespaces import STANDARD_PREFIXES
from termloom.files.turtle import parse_turtle, serialize

PREFIXES = {**STANDARD_PREFIXES, "ex": "https://example.org/"}

SAMPLE = """
@prefix ex: <https://example.org/> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
ex:b a skos:Concept ; skos:prefLabel "Bee"@en, "Bij"@nl ; skos:broader ex:a ;
  skos:definition "Line one\\nline two \\"quoted\\""@en .
ex:a a skos:Concept ; skos:prefLabel "Ant"@en ; skos:altLabel "Zed"@en, "Emmet"@en .
ex:S a sh:NodeShape ; sh:property [ sh:path skos:prefLabel ; sh:minCount 1 ] , [ sh:path skos:definition ; sh:in ( "x" "y" ) ] .
ex:scheme a skos:ConceptScheme ; skos:prefLabel "Scheme"@en .
ex:n ex:count 3 ; ex:flag true ; ex:other "1.5"^^<http://www.w3.org/2001/XMLSchema#float> .
"""


def test_roundtrip_preserves_graph():
    g = parse_turtle(SAMPLE)
    out = serialize(g, PREFIXES, ["en", "nl"])
    assert isomorphic(g, parse_turtle(out))


def test_output_is_independent_of_input_order():
    g = parse_turtle(SAMPLE)
    triples = list(g)
    outputs = set()
    for seed in range(5):
        random.Random(seed).shuffle(triples)
        shuffled = Graph()
        for t in triples:
            shuffled.add(t)
        outputs.add(serialize(shuffled, PREFIXES, ["en", "nl"]))
    # Blank node identities differ per parse, but the text must not.
    reparsed = {serialize(parse_turtle(SAMPLE), PREFIXES, ["en", "nl"]) for _ in range(3)}
    assert len(outputs) == 1
    assert reparsed == outputs


def test_idempotent():
    once = serialize(parse_turtle(SAMPLE), PREFIXES, ["en", "nl"])
    twice = serialize(parse_turtle(once), PREFIXES, ["en", "nl"])
    assert once == twice


def test_layout_rules():
    out = serialize(parse_turtle(SAMPLE), PREFIXES, ["en", "nl"])
    # Only used prefixes, sorted.
    prefix_lines = [line for line in out.splitlines() if line.startswith("@prefix")]
    assert prefix_lines == sorted(prefix_lines)
    assert not any("owl:" in line for line in prefix_lines)
    # Concept schemes come first; labels before definitions; default language first.
    assert out.index("ex:scheme") < out.index("ex:a\n")
    block = out[out.index("ex:b\n"):]
    assert block.index("skos:prefLabel") < block.index("skos:definition")
    assert block.index('"Bee"@en') < block.index('"Bij"@nl')
    # Multi-line literal uses long quotes; lists and blank nodes are inline.
    assert '"""Line one' in out
    assert '( "x" "y" )' in out
    assert "sh:property [" in out
    assert "ex:count 3" in out and "ex:flag true" in out


@pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")  # rdflib's JSON-LD parser
def test_to_jsonld_is_the_same_graph_in_order():
    import json

    from termloom.files.turtle import to_jsonld

    text = """@prefix ex: <http://ex.org/> . @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
ex:b ex:p "y"@en, "x", "01"^^xsd:integer, [ ex:q ex:a ] ; a ex:C ; ex:r <http://other.org/a#c.>, ex:a .
ex:a a ex:C ."""
    g = parse_turtle(text)
    doc = to_jsonld(g, dict(g.namespaces()))
    assert isomorphic(Graph().parse(data=json.dumps(doc), format="json-ld"), g)
    assert doc["@context"] == {"ex": "http://ex.org/", "xsd": "http://www.w3.org/2001/XMLSchema#"}
    named = [n for n in doc["@graph"] if not n["@id"].startswith("_:")]
    assert [n["@id"] for n in named] == ["ex:a", "ex:b"]
    assert list(named[1])[:2] == ["@id", "@type"]
    values = named[1]["ex:p"]
    assert values[0] == "x" and values[-1] == {"@value": "y", "@language": "en"}
    assert named[1]["ex:r"][1] == {"@id": "http://other.org/a#c."}  # no short name ends with a dot
