"""The two files termloom and a data model exchange, read as RDF: the digest and the binding manifest are JSON-LD
(schemas/*.context.json), and say in RDF what the vocabulary's own files say."""

import json
import re
from pathlib import Path

import pytest
from rdflib import OWL, RDF, RDFS, SKOS, BNode, Graph, Literal, Namespace, URIRef
from rdflib.collection import Collection
from rdflib.namespace import DCTERMS

from termloom.files.config import load_config
from termloom.files.namespaces import ADMS, CMNS_AV
from termloom.files.project import load_project
from termloom.model.data import SCHEMA as MANIFEST_SCHEMA
from termloom.publishing.digest import CONTEXT, SCHEMA, dumps, make
from termloom.publishing.site_views import SiteViews

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
SCHEMAS = SCHEMA.parent
ACME, ACMEO = Namespace("https://example.org/acme/def/"), Namespace("https://example.org/acme/def/ontology/")
CSVW, RR, SDO = Namespace("http://www.w3.org/ns/csvw#"), Namespace("http://www.w3.org/ns/r2rml#"), Namespace("https://schema.org/")
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


def as_rdf(text: str) -> Graph:
    """The file as RDF, with the context from this repository in place of its address (no connection)."""
    data = json.loads(text)
    file = SCHEMAS / data["@context"].rsplit("/", 1)[-1]
    data["@context"] = json.loads(file.read_text(encoding="utf-8"))["@context"]
    return Graph().parse(data=json.dumps(data), format="json-ld")


@pytest.fixture(scope="module")
def views():
    return SiteViews(load_project(load_config(DEMO)))


@pytest.fixture(scope="module")
def digest(views):
    return as_rdf(dumps(make(views)))


@pytest.fixture(scope="module")
def manifest():
    return as_rdf((DEMO / "data/logistics-mart.bindings.json").read_text(encoding="utf-8"))


def said(g: Graph, predicate, of) -> set:
    """What `g` says with a predicate of some things, with the spaces of a text as the digest has them."""
    return {(s, Literal(" ".join(str(o).split()), lang=o.language) if isinstance(o, Literal) and o.language else o)
            for s, o in g.subject_objects(predicate) if s in of and not isinstance(o, BNode)}


@pytest.mark.parametrize("predicate", [RDF.type, SKOS.prefLabel, RDFS.label, SKOS.altLabel, SKOS.hiddenLabel, SKOS.definition,
                                       SKOS.scopeNote, SKOS.example, CMNS_AV.usageNote, SKOS.broader, SKOS.inScheme, SKOS.notation,
                                       SKOS.member, ADMS.status, DCTERMS.isReplacedBy, DCTERMS.subject, RDFS.subClassOf])
def test_the_digest_says_in_rdf_what_the_vocabulary_says(views, digest, predicate):
    own = {*views.concepts, *views.classes, *views.properties, *views.individuals, *(x.iri for x in views.groups)}
    here, there = said(digest, predicate, own), said(views.g, predicate, own)
    if predicate == RDF.type:
        # The digest says that an individual is one, which the files leave out. It has no characteristics of a
        # property: how many each side has is in `relationship`, which has no words in a standard.
        here = {(s, o) for s, o in here if o != OWL.NamedIndividual}
        there = {(s, o) for s, o in there if o not in (OWL.NamedIndividual, OWL.FunctionalProperty)}
        # A term that is a value of a class because of its place under a term: the class says it, not the term's file.
        values = {(URIRef(ACME + m), URIRef(ACME + "ontology/TransportMode")) for m in ("air-transport", "rail-transport", "road-transport", "sea-transport")}
        assert values <= here and not values & there
        there |= values
    assert here == there
    if predicate not in (SKOS.hiddenLabel, SKOS.scopeNote):
        assert here, "the example has none"


def test_an_ordered_group_keeps_its_order(digest):
    [first] = digest.objects(ACME["warehouse-flow"], SKOS.memberList)
    assert list(Collection(digest, first)) == [ACME[x] for x in ("receiving", "put-away", "picking", "packing", "dispatch")]


def test_a_union_of_classes_is_not_all_of_them_at_once(digest):
    """Several rdfs:domain would say that whatever has the property is of every one of the classes."""
    assert (ACMEO.hasShipper, SDO.domainIncludes, ACMEO.Shipment) in digest
    assert not list(digest.triples((None, RDFS.domain, None))) and not list(digest.triples((None, RDFS.range, None)))


def test_the_ontology_and_what_is_outside_it(digest):
    [ontology] = digest.subjects(DCTERMS.title, Literal("Acme Logistics Vocabulary"))
    assert (ontology, DCTERMS.hasPart, ACME.shipping) in digest
    assert (ACME.shipping, DCTERMS.title, Literal("Shipping")) in digest
    assert (SKOS.notation, RDF.type, OWL.DatatypeProperty) in digest


def test_the_manifest_says_what_tables_columns_and_codes_mean(manifest):
    """Every meaning in the JSON is in the RDF, at its own table, column or code."""
    data = json.loads((DEMO / "data/logistics-mart.bindings.json").read_text(encoding="utf-8"))
    tables = {str(name): t for t, name in manifest.subject_objects(RR.tableName)}
    assert set(tables) == {t["name"] for t in data["tables"]}
    meanings = 0
    for t in data["tables"]:
        node = tables[t["name"]]
        columns = Collection(manifest, manifest.value(node, CSVW.column))
        assert [str(manifest.value(c, CSVW.name)) for c in columns] == [c["name"] for c in t["columns"]]
        for one, at, word in [(t, node, RR["class"]), *((c, n, RR.predicate) for c, n in zip(t["columns"], columns, strict=True))]:
            assert set(manifest.objects(at, word)) == ({URIRef(one["is"])} if "is" in one else set())
            assert set(manifest.objects(at, DCTERMS.subject)) == {URIRef(a["iri"]) for a in one.get("about", [])}
            meanings += len(set(manifest.objects(at, word))) + len(set(manifest.objects(at, DCTERMS.subject)))
    codes = {(str(manifest.value(c, SKOS.notation)), str(o)) for c, o in manifest.subject_objects(SKOS.exactMatch)}
    assert codes == {(c["code"], c["means"]) for x in data["code_lists"] for c in x["codes"] if "means" in c}
    assert meanings > 20 and len(codes) > 10


def test_no_field_becomes_a_statement_by_accident(digest, manifest):
    """A field with the name of a prefix would become the namespace itself (the manifest's source has a `schema`)."""
    for g in (digest, manifest):
        spaces = {str(n) for _, n in g.namespaces()}
        assert not [p for p in g.predicates() if str(p) in spaces or not re.search(r"[#/]\w[\w-]*$", str(p))]


def test_both_files_join_in_one_graph(digest, manifest):
    """The question in the guide: which columns hold a property, by the property's name in the vocabulary."""
    guide = (Path(__file__).parent.parent / "docs/guides/engineers/data.md").read_text(encoding="utf-8")
    query = re.search(r'graph\.query\("""(.*?)"""\)', guide, re.DOTALL).group(1)
    found = {tuple(map(str, row)) for row in (digest + manifest).query(query)}
    assert ("mart.fct_shipment", "shipper_key", "has shipper") in found and len(found) > 10


def test_the_contexts_are_published_at_the_address_the_files_give(views):
    assert make(views)["@context"] == CONTEXT
    for schema in (SCHEMA, MANIFEST_SCHEMA):
        address = json.loads(schema.read_text(encoding="utf-8"))["$id"].replace(".schema.json", ".context.json")
        file = address.rsplit("/", 1)[-1]
        assert (SCHEMAS / file).is_file() and (Path(__file__).parent.parent / "docs/schemas" / file).is_file()
    assert CONTEXT.endswith("/schemas/ontology-digest-1.context.json")


def test_a_unit_is_its_code_and_its_term():
    pinned = json.loads((DEMO / "data/logistics-mart.bindings.json").read_text(encoding="utf-8"))
    column = next(c for t in pinned["tables"] for c in t["columns"] if c.get("unit") == "kg")
    column |= {"unit_code": "kg", "unit_is": "http://qudt.org/vocab/unit/KiloGM",
               "quantity_kind": "http://qudt.org/vocab/quantitykind/Mass"}
    g, qudt = as_rdf(json.dumps(pinned)), Namespace("http://qudt.org/schema/qudt/")
    [of] = g.subjects(qudt.hasUnit, URIRef("http://qudt.org/vocab/unit/KiloGM"))
    assert g.value(of, SDO.unitText) == Literal("kg")
    assert g.value(of, SDO.unitCode) == Literal("kg", datatype=qudt.UCUMcs)
    assert g.value(of, qudt.hasQuantityKind) == URIRef("http://qudt.org/vocab/quantitykind/Mass")
