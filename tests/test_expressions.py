"""Class expressions: the cases in tests/expression-cases.json are shared with the editor's expressions.js."""

import json
from pathlib import Path

import pytest
from rdflib import Graph, URIRef
from rdflib.namespace import OWL

from termloom.files.turtle import parse_turtle, serialize
from termloom.model.expressions import ExpressionError, parse, read, to_text, write

CASES = json.loads((Path(__file__).parent / "expression-cases.json").read_text(encoding="utf-8"))
SUBJECT = URIRef(CASES["names"]["Vehicle"].rsplit("/", 1)[0] + "/Thing1")


def resolve(name, prop):
    return CASES["names"].get(name) or CASES["labels"].get(name)


def short(v):
    for k, x in CASES["names"].items():
        if x == v and ":" not in k:
            return k
    for p, ns in CASES["prefixes"].items():
        if v.startswith(ns):
            return f"{p}:{v[len(ns):]}"
    return f"<{v}>"


@pytest.mark.parametrize("case", CASES["cases"], ids=[c["text"] for c in CASES["cases"]])
def test_text_to_turtle_and_back(case):
    x = parse(case["text"], resolve)
    g = Graph()
    g.add((SUBJECT, OWL.equivalentClass, write(g, x)))
    assert serialize(g, CASES["prefixes"]) == case["turtle"]
    back = parse_turtle(case["turtle"])
    node = back.value(SUBJECT, OWL.equivalentClass)
    assert to_text(read(back, node), short) == case["printed"]
    assert parse(case["printed"], resolve) == read(back, node)  # printing loses nothing


@pytest.mark.parametrize("case", CASES["errors"], ids=[c["text"] or "empty" for c in CASES["errors"]])
def test_mistakes_are_explained(case):
    with pytest.raises(ExpressionError) as e:
        parse(case["text"], resolve)
    assert str(e.value) == case["error"]


def test_what_the_model_lacks_is_kept_as_written():
    g = parse_turtle("""@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
<https://x/A> owl:equivalentClass [ a owl:Restriction ; owl:onProperty <https://x/age> ;
    owl:someValuesFrom [ a <http://www.w3.org/2000/01/rdf-schema#Datatype> ; owl:onDatatype xsd:integer ;
        owl:withRestrictions ( [ xsd:totalDigits 3 ] ) ] ] .""")
    node = g.value(URIRef("https://x/A"), OWL.equivalentClass)
    x = read(g, node)
    assert x == {"t": "fixed", "node": node}
    assert to_text(x, short) is None
