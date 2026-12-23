"""`termloom rename`: an identifier changes and the old one stays as a tombstone (the editor's plan is
tested in tests/js/rename.test.mjs). The other files it changes, the checks, the digest and the website."""

import json
import shutil
from pathlib import Path

import pytest

from termloom.apps.cli import main
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model.engine import analyze
from termloom.publishing.digest import make
from termloom.publishing.site import SiteBuilder

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
ACME = "https://example.org/acme/def/"
ONT = ACME + "ontology/"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


@pytest.fixture
def demo(tmp_path):
    root = tmp_path / "demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    return root


def problems(root):
    return [(i["rule"], i["message"]) for i in analyze(load_project(load_config(root)))["issues"] if i["severity"] != "info"]


def test_renaming_a_property_changes_every_file_that_uses_it(demo, capsys):
    before = problems(demo)
    assert main(["-C", str(demo), "rename", "acmeo:trackingNumber", "trackingCode"]) == 0
    out = capsys.readouterr().out
    assert "tracking number: acmeo:trackingNumber becomes acmeo:trackingCode." in out
    assert "vocab/shipping/_ontology/trackingNumber.ttl  (the old identifier: deprecated, renamed)" in out
    folder = demo / "vocab/shipping/_ontology"
    assert "rdfs:range xsd:string" in (folder / "trackingCode.ttl").read_text()
    stub = (folder / "trackingNumber.ttl").read_text()
    assert "dcterms:isReplacedBy acmeo:trackingCode" in stub and "rdfs:range" not in stub
    assert 'skos:historyNote "Renamed on ' in stub
    assert "owl:hasKey ( acmeo:trackingCode )" in (folder / "Shipment.ttl").read_text()
    # What the editor doesn't see: SHACL rules, example data (its own prefixes kept), the questions' queries.
    assert "sh:path acmeo:trackingCode" in (demo / "shapes/Shipment.ttl").read_text()
    data = (demo / "examples/shipments.ttl").read_text()
    assert 'acmeo:trackingCode "ACME-1001"' in data and "data:S-1001" in data and "trackingNumber" not in data
    assert '?s acmeo:trackingCode "ACME-1001"' in (demo / "questions/shipping.yaml").read_text()
    # Nothing new to fix: the tombstone needs no definition, domain or range, and the question still holds.
    assert problems(demo) == before


def test_renaming_a_term_keeps_a_tombstone_out_of_the_tree_and_marks_it_in_the_digest(demo, tmp_path):
    view = demo / "views/pallets-and-where-they-are-stored.json"
    assert main(["-C", str(demo), "rename", "pallet", "pallet-unit"]) == 0
    assert json.loads(view.read_text())["connections"]["focus"] == ACME + "pallet-unit"
    assert view.read_text().endswith("}\n")
    assert "skos:broader acme:pallet-unit" in (demo / "vocab/shipping/euro-pallet.ttl").read_text()
    assert "acme:pallet-unit" in (demo / "vocab/shipping/_groups/load-carriers.ttl").read_text()  # its groups too
    assert problems(demo) == problems(DEMO)
    p = load_project(load_config(demo))
    d = make(SiteBuilder(p, tmp_path / "site"))
    old = next(e for e in d["entities"] if e["iri"] == ACME + "pallet")
    assert (old["status"], old["replacedBy"], old["renamed"]) == ("deprecated", [ACME + "pallet-unit"], True)
    assert "why" not in old
    assert "renamed" not in next(e for e in d["entities"] if e["iri"] == ACME + "package-unit")  # deprecated, not renamed
    out = tmp_path / "site"
    SiteBuilder(p, out).build()
    page = (out / "c" / "pallet.html").read_text()
    assert "pallet-unit.html" in page and "Renamed on" in page  # its page stays, and says where it went
    shipping = (out / "m" / "shipping.html").read_text()
    assert 'href="../c/pallet-unit.html"' in shipping and 'href="../c/pallet.html"' not in shipping  # not in the tree


def test_what_can_not_be_renamed(demo, capsys):
    assert main(["-C", str(demo), "rename", "nothing", "x"]) == 1
    assert "There is no term, class, property or individual 'nothing'." in capsys.readouterr().err
    assert main(["-C", str(demo), "rename", "pallet", "Pallet"]) == 1
    assert "Only upper/lower case would change" in capsys.readouterr().err
    assert main(["-C", str(demo), "rename", "package-unit", "packing-unit"]) == 1
    assert "This term is deprecated: it keeps its identifier." in capsys.readouterr().err
    assert main(["-C", str(demo), "rename", "acmeo:Pallet", "acme:PalletUnit"]) == 1
    assert "same namespace" in capsys.readouterr().err
    assert main(["-C", str(demo), "rename", "acmeo:Pallet", "PalletUnit", "--dry-run"]) == 0
    assert "Would change 4 files" in capsys.readouterr().out
    assert not (demo / "vocab/shipping/_ontology/PalletUnit.ttl").exists()
