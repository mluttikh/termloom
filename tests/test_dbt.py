"""dbt projects as data sources (R10.1): a dbt manifest.json read as a binding manifest.

The fixtures are what dbt 1.10 wrote for a small project (`dbt parse`, `dbt docs generate`), trimmed to the
fields termloom reads; schema.yml is the project's, for reference."""

import copy
import json
import shutil
from pathlib import Path

import pytest

from termloom.files.config import ConfigError, DataSource, load_config
from termloom.model import data
from termloom.model.dbt import Vocabulary, convert

FIXTURES = Path(__file__).parent / "fixtures" / "dbt"
DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
ACME = "https://example.org/acme/def/"
MANIFEST = (FIXTURES / "manifest.json").read_text()
CATALOG = (FIXTURES / "catalog.json").read_text()
VOCABULARY = Vocabulary(
    {"acme": ACME, "acmeo": ACME + "ontology/", "rdfs": "http://www.w3.org/2000/01/rdf-schema#",
     "dcterms": "http://purl.org/dc/terms/"},
    lambda term: {"ROAD": ACME + "road-transport", "SEA": ACME + "sea-transport", "AIR": ACME + "air-transport",
                  "RAIL": ACME + "rail-transport"} if term == ACME + "transport-mode" else {})


def source(**extra) -> DataSource:
    return DataSource(name="shipping", title="Shipping models", dbt="target/manifest.json", **extra)


def tables(manifest: dict) -> dict:
    return {t["name"]: t for t in manifest["tables"]}


def test_a_dbt_project_is_a_binding_manifest():
    manifest, notes = convert(MANIFEST, source(), VOCABULARY, catalog=CATALOG)
    assert notes == []
    assert manifest["format"] == "binding-manifest/1"
    assert manifest["source"] == {"name": "shipping", "title": "Shipping models", "engine": "duckdb",
                                  "schema": "mart", "producer": "termloom, from dbt 1.10.23"}
    found = tables(manifest)
    assert list(found) == ["mart.dim_carrier", "mart.fct_shipment", "mart.stg_shipments"]
    carrier = found["mart.dim_carrier"]
    assert carrier["is"] == ACME + "ontology/Carrier" and carrier["model"] == "dim_carrier"
    assert carrier["description"] == "A transport company that moves shipments."
    assert carrier["columns"][0] == {"name": "carrier_id", "type": "integer", "required": True}
    assert carrier["columns"][1]["is"] == "http://purl.org/dc/terms/identifier"
    columns = {c["name"]: c for c in found["mart.fct_shipment"]["columns"]}
    assert list(columns) == ["shipment_number", "tracking_number", "carrier_id", "transport_mode_code",
                             "total_gross_weight_kg", "load_batch", "pallet_count"]  # the table's order
    assert columns["carrier_id"] == {"name": "carrier_id", "type": "integer", "joins": "mart.dim_carrier",
                                     "on": "carrier_id", "is": ACME + "ontology/hasCarrier"}
    assert columns["total_gross_weight_kg"]["about"] == [{"iri": ACME + "ontology/grossWeight", "match": "close"}]
    assert columns["load_batch"]["unbound"] == "technical"
    assert columns["transport_mode_code"]["codes"] == "transport-mode"
    assert manifest["code_lists"] == [{"name": "transport-mode", "kinds_of": ACME + "transport-mode", "codes": [
        {"code": "ROAD", "means": ACME + "road-transport"}, {"code": "SEA", "means": ACME + "sea-transport"},
        {"code": "AIR", "means": ACME + "air-transport"}, {"code": "RAIL", "means": ACME + "rail-transport"}]}]
    assert manifest["wanted"] == [{"id": "fct_shipment.pallet_count", "column": "mart.fct_shipment.pallet_count",
                                   "description": "How many pallets the shipment holds."}]
    # What termloom reads of any manifest: the uses of each entity.
    used = data.by_entity(data.read(json.dumps(manifest), "x"))
    assert {ACME + "ontology/Shipment", ACME + "ontology/hasCarrier", ACME + "road-transport"} <= set(used)


def test_without_a_catalog_the_documented_columns_are_read():
    manifest, _ = convert(MANIFEST, source(), VOCABULARY)
    carrier = tables(manifest)["mart.dim_carrier"]["columns"]
    assert [(c["name"], c["type"]) for c in carrier] == [("carrier_id", "integer"), ("scac", "unknown"),
                                                        ("carrier_name", "unknown")]
    assert tables(manifest)["mart.stg_shipments"]["columns"] == []


def test_include_ephemeral_and_packages_choose_the_models():
    manifest, _ = convert(MANIFEST, source(include=["marts.*"]), VOCABULARY)
    assert list(tables(manifest)) == ["mart.dim_carrier", "mart.fct_shipment"]
    manifest, _ = convert(MANIFEST, source(include=["dim_*"]), VOCABULARY)
    assert list(tables(manifest)) == ["mart.dim_carrier"]
    raw = json.loads(MANIFEST)
    raw["nodes"]["model.acme_mart.stg_shipments"]["config"]["materialized"] = "ephemeral"
    other = copy.deepcopy(raw["nodes"]["model.acme_mart.dim_carrier"])
    raw["nodes"]["model.dbt_utils.calendar"] = {**other, "package_name": "dbt_utils", "name": "calendar",
                                                "alias": "calendar", "unique_id": "model.dbt_utils.calendar"}
    manifest, _ = convert(json.dumps(raw), source(), VOCABULARY)
    assert list(tables(manifest)) == ["mart.dim_carrier", "mart.fct_shipment"]
    with pytest.raises(data.DataError, match="no models of the project acme_mart matching nothing"):
        convert(MANIFEST, source(include=["nothing"]), VOCABULARY)


def test_what_meta_cant_say_is_noted_and_left_out():
    raw = json.loads(MANIFEST)
    carrier = raw["nodes"]["model.acme_mart.dim_carrier"]
    carrier["config"]["meta"] = {"ontology": "nope:Carrier"}
    carrier["columns"]["scac"]["config"]["meta"] = {"ontology": {"is": "dcterms:identifier", "sameAs": "x"}}
    carrier["columns"]["carrier_name"]["config"]["meta"] = {"ontology": ["rdfs:label"]}
    shipment = raw["nodes"]["model.acme_mart.fct_shipment"]
    shipment["columns"]["load_batch"]["config"]["meta"] = {"ontology": {"unbound": "later"}}
    shipment["columns"]["transport_mode_code"]["config"]["meta"] = {"ontology": {"codes": "acme:transport-mode"}}
    test = next(n for n in raw["nodes"].values() if (n.get("test_metadata") or {}).get("name") == "accepted_values")
    test["test_metadata"]["kwargs"]["values"] = ["ROAD", "TRAIN"]
    manifest, notes = convert(json.dumps(raw), source(include=["marts.*"]), VOCABULARY)
    assert notes == [
        "dim_carrier: 'nope:Carrier' is no IRI, nor a CURIE of the vocabulary's prefixes; it is left out",
        "dim_carrier.scac: meta.ontology has sameAs, which termloom doesn't read; it reads broad, close, codes, exact, "
        "is, narrow, related, unbound",
        "dim_carrier.carrier_name: meta.ontology is an IRI, or a mapping with is, close, codes, unbound and the "
        "like; it is left out",
        "fct_shipment.transport_mode_code: TRAIN is no code of a term below acme:transport-mode",
        "fct_shipment.load_batch: unbound is technical, pending, external, out_of_scope, not 'later'",
    ]
    found = tables(manifest)
    assert "is" not in found["mart.dim_carrier"]
    assert found["mart.dim_carrier"]["columns"][1]["is"] == "http://purl.org/dc/terms/identifier"
    assert manifest["code_lists"][0]["codes"] == [{"code": "ROAD", "means": ACME + "road-transport"},
                                                  {"code": "TRAIN"}]


def test_codes_without_accepted_values_are_every_code_below_the_term():
    raw = json.loads(MANIFEST)
    raw["nodes"] = {k: n for k, n in raw["nodes"].items()
                    if (n.get("test_metadata") or {}).get("name") != "accepted_values"}
    manifest, _ = convert(json.dumps(raw), source(), VOCABULARY)
    assert [c["code"] for c in manifest["code_lists"][0]["codes"]] == ["AIR", "RAIL", "ROAD", "SEA"]


def test_a_file_that_isnt_a_dbt_manifest_is_refused():
    with pytest.raises(data.DataError, match="isn't a dbt manifest"):
        convert(json.dumps({"format": "binding-manifest/1"}), source(), VOCABULARY)
    with pytest.raises(data.DataError, match="isn't JSON"):
        convert("{", source(), VOCABULARY)


def test_a_source_is_a_manifest_or_a_dbt_project(tmp_path):
    root = tmp_path / "p"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns(".termloom", "dist"))
    path = root / "ontology.yaml"
    text = path.read_text()
    both = text.replace("    manifest: data-sources/logistics-mart/bindings.json\n",
                        "    manifest: data-sources/logistics-mart/bindings.json\n    dbt: target/manifest.json\n")
    path.write_text(both)
    with pytest.raises(ConfigError, match="either a 'manifest'"):
        load_config(root)
    path.write_text(text.replace("    manifest: data-sources/logistics-mart/bindings.json\n",
                                 "    manifest: data-sources/logistics-mart/bindings.json\n    include: [x]\n"))
    with pytest.raises(ConfigError, match="goes with dbt"):
        load_config(root)


def test_pull_pins_a_dbt_project_with_the_vocabularys_codes(tmp_path):
    """End to end: the codes mean the demo's own terms, a draft (Rail transport) included."""
    from termloom.files.project import load_project

    root = tmp_path / "p"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns(".termloom", "dist"))
    (root / "dbt").mkdir()
    shutil.copy(FIXTURES / "manifest.json", root / "dbt" / "manifest.json")
    shutil.copy(FIXTURES / "catalog.json", root / "dbt" / "catalog.json")
    path = root / "ontology.yaml"
    path.write_text(path.read_text().replace(
        "data:\n", "data:\n  - name: shipping-dbt\n    dbt: dbt/manifest.json\n    include: [marts.*]\n", 1))
    config = load_config(root)
    project = load_project(config)
    pulled = data.pull(config, "shipping-dbt", vocabulary=Vocabulary.of(project, config))
    assert pulled[0].notes == []
    manifest = json.loads((root / "data" / "shipping-dbt.bindings.json").read_text())
    assert manifest["code_lists"][0]["codes"][3] == {"code": "RAIL", "means": ACME + "rail-transport"}
    assert tables(manifest)["mart.fct_shipment"]["columns"][0]["type"] == "integer"  # from the catalog
    again = data.pull(config, "shipping-dbt", vocabulary=Vocabulary.of(project, config))
    assert again[0].unchanged
