"""How usage rules, scope notes and guidance are written, and what they say across terms (R9.1 part 5): checked by
termloom validate through the engine (editor/writing.js, checks.js), and the data names against the pinned data
sources (validate.py)."""

import shutil
from pathlib import Path

import pytest
import yaml

from termloom.changes.authoring import import_csv
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.services.validate import validate

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
CMNS = "@prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .\n"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


def add_lines(root: Path, path: str, *lines: str) -> None:
    """Adds statements to the first resource of a file, right after its type."""
    file = root / path
    text = file.read_text(encoding="utf-8")
    if "cmns-av:" not in text:
        text = CMNS + text
    marker = next(m for m in ("a skos:Concept ;\n", "a skos:ConceptScheme ;\n") if m in text)
    file.write_text(text.replace(marker, marker + "".join(f"    {x} ;\n" for x in lines), 1), encoding="utf-8")


def found(root: Path, *rules: str) -> dict[str, list]:
    out: dict[str, list] = {r: [] for r in rules}
    for i in validate(load_project(load_config(root))):
        if i.rule in out:
            out[i.rule].append(i)
    return out


def test_how_a_text_is_written_is_checked_where_it_is(config):
    root = config.root
    add_lines(root, "vocab/fleet/truck.ttl",
              'cmns-av:usageNote "Use Truck, not …, for …, because …."@en',
              'cmns-av:usageNote "NEVER count vans as trucks, because vans are counted apart."@en',
              'skos:scopeNote "Covers large vehicles. See https://wiki.example.org/trucks."@en')
    add_lines(root, "vocab/fleet/van.ttl", 'cmns-av:usageNote "The AI must use Van for city deliveries, because they fit the zones."@en',
              'cmns-av:usageNote "Vans should ideally be used in town, because they fit the low-emission zones."@en')
    f = found(root, "placeholder", "shouting", "link-in-text", "addressed-to-ai", "vague-modality", "missing-reason")
    [placeholder] = f["placeholder"]
    assert placeholder.severity == "error" and placeholder.file == "vocab/fleet/truck.ttl"
    assert placeholder.message.startswith('Truck (t:truck): Usage rule "Use Truck, not …, for …, because ….": "…" is still a placeholder')
    assert '"NEVER" in capitals' in f["shouting"][0].message
    assert f["link-in-text"] and f["addressed-to-ai"] and f["vague-modality"]
    assert [i.message.split(":")[0] for i in f["missing-reason"]] == []  # every rule here gives one


def test_the_same_rule_twice_and_rules_that_contradict_each_other(config):
    root = config.root
    same = 'cmns-av:usageNote "Count vehicles on the last day of the month, because the fleet changes daily."@en'
    add_lines(root, "vocab/fleet/truck.ttl", same,
              'cmns-av:usageNote "Use Truck, not Van, for deliveries in town, because a truck carries more."@en')
    add_lines(root, "vocab/fleet/van.ttl", same,
              'cmns-av:usageNote "Use Van, not Truck, for town deliveries, because a van fits the zones."@en')
    f = found(root, "duplicate-usage-rule", "conflicting-usage-rules")
    assert sorted(i.message.partition("): ")[0] for i in f["duplicate-usage-rule"]) == ["Truck (t:truck", "Van (t:van"]
    assert "has the same usage rule as Van" in next(i.message for i in f["duplicate-usage-rule"] if "Truck" in i.message[:6])
    [a, b] = sorted(f["conflicting-usage-rules"], key=lambda i: i.message)
    assert "while Van says" in a.message and "while Truck says" in b.message


def test_a_rule_that_repeats_the_definition_and_names_of_retired_terms_or_synonyms(config):
    root = config.root
    add_lines(root, "vocab/fleet/truck.ttl",
              'cmns-av:usageNote "A truck is a large motor vehicle for transporting goods."@en')
    add_lines(root, "vocab/fleet/vehicle.ttl", "<http://www.w3.org/2002/07/owl#deprecated> true",
              "<http://purl.org/dc/terms/isReplacedBy> <https://example.org/test/truck>")
    add_lines(root, "vocab/fleet/driver.ttl", 'skos:scopeNote "Covers people who drive a vehicle or a lorry for us."@en')
    f = found(root, "restates-definition", "names-retired-term", "names-synonym")
    [restates] = f["restates-definition"]
    assert restates.severity == "info" and restates.message.startswith("Truck (t:truck)")
    retired = {i.message.partition(":")[0]: i.message for i in f["names-retired-term"]}
    assert "its scope note names Vehicle, which is retired; Truck replaces it." in retired["Driver (t"]
    assert "its usage rule names Vehicle" in retired["Truck (t"]  # "a large motor vehicle"
    [synonym] = f["names-synonym"]
    assert 'its scope note says "lorry", another name of Truck.' in synonym.message


def test_a_synonym_inside_a_longer_name_is_no_other_name(config, tmp_path):
    """"Agreement" is another name of Contract, but a framework agreement is a term itself."""
    csv = tmp_path / "more.csv"
    csv.write_text("id,module,label,synonyms,scope_note\ncontract,fleet,Contract,agreement,\n"
                   "framework,fleet,Framework agreement,,\n"
                   "pool,fleet,Pool,,It stays open to suppliers where a framework agreement is closed.\n"
                   "deal,fleet,Deal,,Under a framework agreement or another agreement.\n", encoding="utf-8")
    import_csv(load_config(config.root), csv)
    [one] = found(config.root, "names-synonym")["names-synonym"]
    assert one.message.startswith("Deal (t:deal)")


def test_too_many_contrasts_guidance_too_big_and_the_steward_as_expert(config, tmp_path):
    root = config.root
    csv = tmp_path / "more.csv"
    csv.write_text("id,module,label,definition\nminibus,fleet,Minibus,A small vehicle for passengers.\n"
                   "trailer,fleet,Trailer,A vehicle without an engine.\n"
                   "tractor,fleet,Tractor,A vehicle that pulls a trailer.\n", encoding="utf-8")
    import_csv(load_config(root), csv)
    add_lines(root, "vocab/fleet/vehicle.ttl",
              'skos:scopeNote "Covers any of them. Not Truck, not Tractor, not Minibus and not Trailer: those are kinds of it."@en')
    raw = yaml.safe_load((root / "ontology.yaml").read_text())
    raw.setdefault("site", {})["pack_size"] = 2000
    (root / "ontology.yaml").write_text(yaml.safe_dump(raw, sort_keys=False))
    long = "## Covers\\n" + "Trucks, vans and buses we own or hire, and the people who drive them. " * 16
    add_lines(root, "vocab/fleet/_scheme.ttl", f'cmns-av:usageNote "{long}"@en')
    add_lines(root, "vocab/fleet/truck.ttl", "dcat:contactPoint <https://github.com/fleet-owner>")
    text = (root / "vocab/fleet/truck.ttl").read_text()
    (root / "vocab/fleet/truck.ttl").write_text("@prefix dcat: <http://www.w3.org/ns/dcat#> .\n" + text)
    f = found(root, "many-contrasts", "guidance-too-big", "expert-is-steward")
    [many] = f["many-contrasts"]
    assert "is set apart from 4 terms (Minibus, Tractor, Trailer, Truck)" in many.message
    [big] = f["guidance-too-big"]
    assert big.severity == "error" and "more than the pack size (site.pack_size, 2,000 bytes)" in big.message
    [steward] = f["expert-is-steward"]
    assert steward.severity == "info" and "names @fleet-owner, the steward of Fleet" in steward.message


def test_data_names_are_checked_against_the_pinned_data_sources(tmp_path):
    root = tmp_path / "acme"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    add_lines(root, "vocab/shipping/shipment.ttl",
              'cmns-av:usageNote "Use mart.fct_shipment, not shipped_at_utc, for transit time, because the fact table is complete."@en')
    [unknown] = found(root, "unknown-data-name")["unknown-data-name"]
    assert unknown.message.startswith("Shipment (acme:shipment): a usage rule names shipped_at_utc, which the pinned data")
    assert "fct_shipment" not in unknown.message


def test_the_demo_has_no_writing_findings():
    """The gate for false positives: the demo's texts are written as the guide says, so no check fires."""
    rules = {"placeholder", "addressed-to-ai", "shouting", "vague-modality", "missing-reason", "link-in-text",
             "use-in-definition", "wrong-field", "duplicate-usage-rule", "conflicting-usage-rules", "restates-definition",
             "names-retired-term", "names-synonym", "many-contrasts", "guidance-too-big", "expert-is-steward",
             "unknown-data-name"}
    assert [i for i in validate(load_project(load_config(DEMO))) if i.rule in rules] == []
