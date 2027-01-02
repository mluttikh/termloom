"""`termloom rename`: an identifier changes and the old one stays as a tombstone (the editor's plan is
tested in tests/js/rename.test.mjs). The other files it changes, the checks, the digest and the website."""

import json
import re
import shutil
from pathlib import Path

import pytest

from termloom.apps.cli import main
from termloom.changes.rename import rename
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.files.released import released
from termloom.model.engine import analyze
from termloom.model.project_data import used_elsewhere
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
    assert main(["-C", str(demo), "rename", "nothing", "x"]) == 2
    assert "There is no term, class, property or individual 'nothing'." in capsys.readouterr().err
    assert main(["-C", str(demo), "rename", "pallet", "Pallet"]) == 2
    assert "Only upper/lower case would change" in capsys.readouterr().err
    assert main(["-C", str(demo), "rename", "package-unit", "packing-unit"]) == 2
    assert "This term is deprecated: it keeps its identifier." in capsys.readouterr().err
    assert main(["-C", str(demo), "rename", "acmeo:Pallet", "acme:PalletUnit"]) == 2
    assert "same namespace" in capsys.readouterr().err
    assert main(["-C", str(demo), "rename", "acmeo:Pallet", "PalletUnit", "--dry-run"]) == 0
    assert "Would change 4 files" in capsys.readouterr().out
    assert not (demo / "vocab/shipping/_ontology/PalletUnit.ttl").exists()


# -- what was never in a release goes without a trace -----------------------------------------------------------


def git(root, *args):
    import subprocess

    return subprocess.run(["git", "-c", "user.name=Ann", "-c", "user.email=ann@example.org", *args], cwd=root, check=True,
                          capture_output=True, text=True).stdout


def unused(root):
    """A project that no data source uses."""
    config = root / "ontology.yaml"
    config.write_text(re.sub(r"(?ms)^data:\n(?:[ #].*\n|\n)*", "", config.read_text()))
    return root


def tagged(root, tag="v1.0.0"):
    git(root, "init", "-q")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "first")
    git(root, "tag", tag)
    return root


def test_before_the_first_release_the_old_identifier_goes(demo, capsys):
    unused(demo)
    record = demo / "provenance/vocab/shipping/pallet.yaml"
    record.parent.mkdir(parents=True)
    record.write_text(f"- {{entity: {ACME}pallet, field: definition, lang: en, text: A flat thing., task: definition, model: m}}\n"
                      f"- {{entity: {ACME}other, field: definition, lang: en, text: Other., task: definition, model: m}}\n")
    (demo / "reviews/some.yaml").write_text("title: Some\nterms:\n  ids: [euro-pallet, pallet]\n")
    assert main(["-C", str(demo), "rename", "pallet", "pallet-unit"]) == 0
    out = capsys.readouterr().out
    assert "vocab/shipping/pallet.ttl  (goes)" in out and "The old identifier is gone" in out
    assert not (demo / "vocab/shipping/pallet.ttl").exists()
    assert "skos:broader acme:pallet-unit" in (demo / "vocab/shipping/euro-pallet.ttl").read_text()
    assert "ids: [euro-pallet, pallet-unit]" in (demo / "reviews/some.yaml").read_text()
    assert ACME + "pallet-unit" in (demo / "provenance/vocab/shipping/pallet-unit.yaml").read_text()
    assert ACME + "pallet" not in record.read_text() and ACME + "other" in record.read_text()
    left = [p for p in demo.rglob("*") if p.suffix in (".ttl", ".yaml", ".json") and p.is_file() and "data-sources" not in p.parts
            and p.parent.name != "data" and re.search(r"acme:pallet(?![\w-])|acme/def/pallet(?![\w-])", p.read_text())]
    assert left == []


def test_a_signpost_when_asked_for_and_when_data_uses_it(demo, capsys):
    assert main(["-C", str(demo), "rename", "pallet", "pallet-unit"]) == 0
    assert "a data source uses it" in capsys.readouterr().out
    unused(demo)
    assert main(["-C", str(demo), "rename", "euro-pallet", "epal", "--signpost"]) == 0
    assert "dcterms:isReplacedBy acme:epal" in (demo / "vocab/shipping/euro-pallet.ttl").read_text()


def test_only_capitals_change_before_a_release_and_git_sees_it(demo):
    tagged(unused(demo), "first")  # not the tag of a release
    assert main(["-C", str(demo), "rename", "pallet", "Pallet"]) == 0
    assert "Pallet.ttl" in {p.name for p in (demo / "vocab/shipping").iterdir()}
    assert "acme:Pallet\n" in (demo / "vocab/shipping/Pallet.ttl").read_text()
    git(demo, "add", "-A")
    files = git(demo, "ls-files", "vocab/shipping").split()
    assert "vocab/shipping/Pallet.ttl" in files and "vocab/shipping/pallet.ttl" not in files
    assert main(["-C", str(demo), "check", "--only", "tidy"]) == 0


def test_what_was_in_a_release_stays(demo):
    tagged(unused(demo))
    new = demo / "vocab/shipping/roll-cage.ttl"
    new.write_text((demo / "vocab/shipping/euro-pallet.ttl").read_text().replace("acme:euro-pallet", "acme:roll-cage"))
    cfg = load_config(demo)
    found = released(cfg)
    assert ACME + "pallet" in found and ONT + "Shipment" in found and ACME + "roll-cage" not in found
    assert rename(cfg, "pallet", "pallet-unit").held == "release"
    assert rename(cfg, "roll-cage", "cage").signpost is False
    # The tag of the last release isn't here, or the vocabulary had users before: nobody can say, so everything stays.
    (demo / "ontology.yaml").write_text("version: 1.1.0\n" + (demo / "ontology.yaml").read_text())
    assert released(load_config(demo)) is None and rename(load_config(demo), "roll-cage", "cage").held == "unknown"


def test_no_release_yet_and_a_life_before_termloom(demo):
    assert released(load_config(demo)) == []
    (demo / "ontology.yaml").write_text("published_before: true\n" + (demo / "ontology.yaml").read_text())
    assert released(load_config(demo)) is None


def test_the_tags_of_the_repository_around_a_project_are_not_its_own(tmp_path):
    root = tmp_path / "all" / "words"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    tagged(root.parent)
    assert released(load_config(root)) == []
    config = root / "ontology.yaml"
    config.write_text(config.read_text().replace('path: "" ', "path: words "))
    assert released(load_config(root)) == []
    git(root, "tag", "words-v1.0.0")
    assert ACME + "pallet" in released(load_config(root))


def test_the_editor_hears_what_names_an_identifier_elsewhere(demo):
    found = used_elsewhere(load_config(demo))
    assert found[ONT + "trackingNumber"] and "examples/shipments.ttl" in found[ONT + "trackingNumber"]
    assert all(not files for files in used_elsewhere(load_config(demo), "github").values())


def test_the_home_page_says_that_identifiers_can_still_change(demo, tmp_path):
    def home(name):
        SiteBuilder(load_project(load_config(demo)), tmp_path / name).build()
        return (tmp_path / name / "index.html").read_text()

    said = "no release yet: identifiers can still change"
    assert said in home("one")
    (demo / "ontology.yaml").write_text("published_before: true\n" + (demo / "ontology.yaml").read_text())
    assert said not in home("two")
