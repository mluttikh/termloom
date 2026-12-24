"""The ontology digest: what a tool that binds data to the ontology reads (digest.py, and its JSON Schema)."""

import json
import shutil
from pathlib import Path

import pytest

from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.publishing.digest import FORMAT, SCHEMA, dumps, make
from termloom.publishing.release import write_files
from termloom.publishing.site import SiteBuilder

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
ACME, ACMEO, XSD = "https://example.org/acme/def/", "https://example.org/acme/def/ontology/", "http://www.w3.org/2001/XMLSchema#"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


def conforms(value, schema: dict, root: dict, where: str = "$") -> list[str]:
    """The ways `value` breaks `schema`, for the parts of JSON Schema that our schemas use (no library)."""
    if "$ref" in schema:
        target = root
        for part in schema["$ref"].removeprefix("#/").split("/"):
            target = target[part]
        return conforms(value, target, root, where)
    out = []
    kinds = {"object": dict, "array": list, "string": str, "boolean": bool, "null": type(None),
             "integer": int, "number": (int, float)}
    if "type" in schema:
        allowed = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        if not any(isinstance(value, kinds[k]) for k in allowed):
            return [f"{where}: not {allowed}"]
    if "const" in schema and value != schema["const"]:
        out.append(f"{where}: not {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        out.append(f"{where}: {value!r} not one of {schema['enum']}")
    if isinstance(value, dict):
        out += [f"{where}: no {k}" for k in schema.get("required", []) if k not in value]
        props = schema.get("properties", {})
        for k, v in value.items():
            if k in props:
                out += conforms(v, props[k], root, f"{where}.{k}")
            elif isinstance(schema.get("additionalProperties"), dict):
                out += conforms(v, schema["additionalProperties"], root, f"{where}.{k}")
            elif props:
                out.append(f"{where}: {k} is not in the schema")
    if isinstance(value, list) and "items" in schema:
        for i, v in enumerate(value):
            out += conforms(v, schema["items"], root, f"{where}[{i}]")
    return out


@pytest.fixture(scope="module")
def project(tmp_path_factory):
    """The example, with what it lacks to show every field: a deprecation's reason, a restricted datatype as a
    range, a union as a domain, a superproperty and an inverse; a term with two scope notes in English and one
    deprecated for two (a term split in two)."""
    root = tmp_path_factory.mktemp("p") / "demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    f = root / "vocab/shipping/package-unit.ttl"
    f.write_text(f.read_text().replace(
        "dcterms:isReplacedBy acme:shipping-unit .",
        'dcterms:isReplacedBy acme:shipping-unit, acme:parcel ;\n    skos:historyNote "Deprecated on 2026-03-01: one word for all units."@en .'))
    f = root / "vocab/shipping/parcel.ttl"
    f.write_text(f.read_text().replace("    skos:broader acme:shipping-unit ;",
                                       '    skos:scopeNote "Not for letters."@en ;\n    skos:broader acme:shipping-unit ;'))
    (root / "vocab/shipping/_ontology/unitCount.ttl").write_text("""\
@prefix acme: <https://example.org/acme/def/> .
@prefix acmeo: <https://example.org/acme/def/ontology/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

acmeo:unitCount a owl:DatatypeProperty ;
    rdfs:label "unit count"@en ;
    skos:definition "How many units something holds."@en ;
    rdfs:domain [ a owl:Class ; owl:unionOf ( acmeo:Shipment acmeo:Container ) ] ;
    rdfs:range [ a rdfs:Datatype ; owl:onDatatype xsd:integer ; owl:withRestrictions ( [ xsd:minInclusive 0 ] ) ] ;
    rdfs:isDefinedBy acme:shipping .

acmeo:shippedBy a owl:ObjectProperty ;
    rdfs:label "shipped by"@en ;
    rdfs:subPropertyOf acmeo:hasShipper ;
    owl:inverseOf acmeo:ships ;
    rdfs:isDefinedBy acme:shipping .
""")
    return load_project(load_config(root))


@pytest.fixture(scope="module")
def digest(project, tmp_path_factory):
    return make(SiteBuilder(project, tmp_path_factory.mktemp("site")))


def entity(digest, iri):
    return next(e for e in digest["entities"] if e["iri"] == iri)


def test_the_digest_is_what_its_schema_says(digest):
    schema = json.loads(SCHEMA.read_text())
    assert digest["format"] == FORMAT == schema["properties"]["format"]["const"]
    assert conforms(digest, schema, schema) == []
    kinds = {e["kind"] for e in digest["entities"]}
    assert {"term", "class", "object", "datatype", "individual"} <= kinds


def test_the_ontology_says_where_its_pages_are(digest):
    o = digest["ontology"]
    assert o["title"] == "Acme Logistics Vocabulary" and o["languages"] == ["en", "nl"] and o["defaultLanguage"] == "en"
    assert o["site"].endswith("/") and o["prefixes"]["acmeo"] == ACMEO
    assert [m["id"] for m in o["modules"]] == ["shipping", "warehousing"]


def test_classes_and_terms_point_at_each_other(digest):
    shipment = entity(digest, ACMEO + "Shipment")
    assert shipment["kind"] == "class" and shipment["terms"] == [ACME + "shipment"]
    assert shipment["name"] == {"en": "Shipment", "nl": "Zending"} and shipment["page"] == "o/Shipment.html"
    assert entity(digest, ACME + "shipment")["classes"] == [ACMEO + "Shipment"]
    assert entity(digest, ACMEO + "Pallet")["superclasses"] == [ACMEO + "ShippingUnit"]


def test_terms_have_their_place_and_other_names(digest):
    road = entity(digest, ACME + "road-transport")
    assert road["broader"] == [ACME + "transport-mode"] and road["otherNames"] == {"en": ["trucking"]}
    assert road["status"] == "approved" and road["module"] == "shipping" and road["page"] == "c/road-transport.html"
    assert road["definition"]["en"].startswith("Moving shipments by truck")
    pallet = entity(digest, ACME + "pallet")
    assert pallet["otherNames"] == {"en": ["skid"]} and pallet["searchNames"] == {"en": ["palet"], "nl": ["palet"]}


def test_properties_have_named_domains_and_ranges(digest):
    shipper = entity(digest, ACMEO + "hasShipper")
    assert shipper["kind"] == "object" and shipper["domain"] == [ACMEO + "Shipment"] and shipper["range"] == [ACMEO + "Shipper"]
    assert entity(digest, ACMEO + "grossWeight")["range"] == [XSD + "decimal"]
    count = entity(digest, ACMEO + "unitCount")
    assert count["domain"] == [ACMEO + "Container", ACMEO + "Shipment"]  # a union: each member
    assert count["range"] == [XSD + "integer"]  # a whole number of at least 0: the base datatype
    by = entity(digest, ACMEO + "shippedBy")
    assert by["superproperties"] == [ACMEO + "hasShipper"] and by["inverse"] == [ACMEO + "ships"]


def test_a_deprecated_term_says_what_instead_and_why(digest):
    old = entity(digest, ACME + "package-unit")
    assert old["status"] == "deprecated" and old["replacedBy"] == [ACME + "parcel", ACME + "shipping-unit"]
    assert old["why"] == "one word for all units."


def test_individuals_have_their_classes(digest):
    road = entity(digest, "https://example.org/acme/id/road")
    assert road["kind"] == "individual" and road["types"] == [ACMEO + "TransportMode"]


def test_one_entity_a_line_and_the_same_bytes_each_time(project, digest, tmp_path):
    text = dumps(digest)
    assert json.loads(text) == digest
    lines = text.splitlines()
    assert lines[0].startswith('{"@context": "') and '"format": "ontology-digest/1"' in lines[0] and lines[1] == '"entities": ['
    assert len(lines) == len(digest["entities"]) + len(digest["groups"]) + 5  # head, and each list: its opening, a line each, the close
    assert dumps(make(SiteBuilder(project, tmp_path))) == text
    assert [e["iri"] for e in digest["entities"]] == sorted(e["iri"] for e in digest["entities"])


def test_the_site_and_the_release_carry_it(project, tmp_path):
    site = tmp_path / "site"
    SiteBuilder(project, site).build()
    index = json.loads((site / "api" / "index.json").read_text())
    assert index["digest"] == "api/digest.json"
    assert json.loads((site / index["digest"]).read_text())["format"] == FORMAT
    files = write_files(project, tmp_path / "release")
    names = [f.name for f in files]
    assert any(n.endswith("-digest.json") for n in names) and all(f.exists() for f in files)


def test_a_relationship_says_how_many_each_side_has(project, digest, tmp_path):
    """So that a data model can explain a join; the website's digest, which a build makes from its pages, says the same."""
    assert entity(digest, ACMEO + "hasShipper")["relationship"] == {
        "shape": "many-to-one", "from": ACMEO + "Shipment", "to": ACMEO + "Shipper", "forward": {"min": 1, "max": 1},
        "reverse": {"min": 0, "max": None},
        "text": "exactly one Shipper per Shipment; any number of Shipments per Shipper"}
    unsaid = entity(digest, ACMEO + "shippedBy")["relationship"]  # no domain or range of its own
    assert unsaid["shape"] == "many-to-many" and "from" not in unsaid
    for e in digest["entities"]:
        assert ("relationship" in e) == (e["kind"] == "object" and "external" not in e), e["iri"]
    SiteBuilder(project, tmp_path / "site").build()
    assert json.loads((tmp_path / "site" / "api" / "digest.json").read_text()) == digest


def test_the_digest_carries_what_data_binds_to_from_outside(digest):
    """The standard properties, always, and the external classes the vocabulary's own entities build on, marked
    external and without a page; a data model binds a name to rdfs:label without restating it."""
    from termloom.publishing.digest import STANDARD

    outside = {e["iri"]: e for e in digest["entities"] if "external" in e}
    label = outside["http://www.w3.org/2000/01/rdf-schema#label"]
    assert label == {"iri": "http://www.w3.org/2000/01/rdf-schema#label", "kind": "annotation", "external": "standard",
                     "name": {"en": "label"}, "definition": {"en": "A human-readable name for the subject."},
                     "range": ["http://www.w3.org/2000/01/rdf-schema#Literal"]}
    assert {str(s[0]) for s in STANDARD} <= set(outside)
    agent = outside["http://www.w3.org/ns/prov#Agent"]
    assert (agent["kind"], agent["external"]) == ("class", "prov")
    assert not any("page" in e or ("status" in e and e["external"] == "standard") for e in outside.values())
    assert all("page" in e for e in digest["entities"] if "external" not in e)


def test_a_term_with_several_scope_notes_has_them_all(digest):
    parcel = entity(digest, ACME + "parcel")
    assert parcel["scope"]["en"].startswith("Covers one packed piece.")  # the first, as before
    assert parcel["scopes"] == {"en": [parcel["scope"]["en"], "Not for letters."]}
    assert "definitions" not in parcel  # one per language: no list
    assert "scopes" not in entity(digest, ACME + "pallet")


def test_groups_are_beside_the_entities_with_their_members(digest):
    """A reader that doesn't know groups skips them: they are in their own list, not entities of a new kind."""
    assert not any(e["kind"] == "group" for e in digest["entities"])
    groups = {g["id"]: g for g in digest["groups"]}
    assert sorted(groups) == ["customer-tracking", "load-carriers", "warehouse-flow"]
    assert groups["warehouse-flow"]["members"] == [ACME + x for x in ("receiving", "put-away", "picking", "packing", "dispatch")]
    assert groups["warehouse-flow"]["ordered"] is True and groups["load-carriers"]["ordered"] is False
    assert groups["load-carriers"]["members"] == sorted(groups["load-carriers"]["members"])
    text = dumps(digest)
    assert text.endswith("\n]}\n") and '"groups": [\n{"definition"' in text
    assert json.loads(text) == digest
