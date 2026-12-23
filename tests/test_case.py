"""Identifiers and files that differ only in upper/lower case: same file on Windows and macOS."""

import pytest

from termloom.changes.authoring import ConceptSpec, add_concept, import_csv
from termloom.files.config import load_config
from termloom.files.names import AuthoringError
from termloom.files.project import load_texts
from termloom.services.validate import validate

TERM = """@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix t: <https://example.org/test/> .

t:{id}
    a skos:Concept ;
    skos:prefLabel "{label}"@en ;
    skos:inScheme t:fleet ;
    skos:topConceptOf t:fleet .
"""


def clashes(config, files):
    texts = {config.root / path: TERM.format(id=cid, label=label) for path, (cid, label) in files.items()}
    return [i for i in validate(load_texts(config, texts)) if i.rule == "case-clash"]


def test_identifiers_differing_in_case_are_an_error(config):
    found = clashes(config, {"vocab/fleet/pallet.ttl": ("pallet", "Pallet"), "vocab/fleet/Pallet.ttl": ("Pallet", "Big pallet")})
    assert len(found) == 1  # one message, not one per identifier and one per file
    assert "t:Pallet (Big pallet) and t:pallet (Pallet) differ only in upper/lower case" in found[0].message
    assert found[0].severity == "error"


def test_file_names_differing_in_case_are_an_error(config):
    found = clashes(config, {"vocab/fleet/crate.ttl": ("crate", "Crate"), "vocab/fleet/Crate.ttl": ("wooden-crate", "Wooden crate")})
    assert len(found) == 1
    assert "The files vocab/fleet/Crate.ttl and vocab/fleet/crate.ttl differ only" in found[0].message


def test_same_ids_in_different_modules_are_found(config):
    found = clashes(config, {"vocab/fleet/box.ttl": ("box", "Box"), "vocab/other/big-box.ttl": ("Box", "Big box")})
    assert len(found) == 1 and "t:Box" in found[0].message


def test_a_clean_project_has_no_case_problems(config):
    assert clashes(config, {"vocab/fleet/a.ttl": ("a", "A"), "vocab/fleet/b.ttl": ("b", "B")}) == []


def test_add_refuses_an_id_differing_only_in_case(config):
    with pytest.raises(AuthoringError, match="There is already a term 'truck'"):
        add_concept(config, ConceptSpec(label="Truck XL", module="fleet", id="Truck"))
    assert not any(p.name == "Truck.ttl" for p in (config.root / "vocab" / "fleet").iterdir())


def test_csv_import_refuses_clashing_ids_before_writing_anything(config, tmp_path):
    csv = tmp_path / "new.csv"
    csv.write_text("id,module,label\ncrate,fleet,Crate\nCrate,fleet,Big crate\nTRUCK,fleet,Big truck\n")
    with pytest.raises(AuthoringError) as e:
        import_csv(config, csv)
    assert "'Crate' and 'crate'" in str(e.value) and "'TRUCK' and 'truck'" in str(e.value)
    assert not (config.root / "vocab" / "fleet" / "crate.ttl").exists()


def test_validate_command_fails_on_a_clash(project_dir):
    from termloom.apps.cli import main

    (project_dir / "vocab" / "fleet" / "big-van.ttl").write_text(TERM.format(id="Van", label="Big van"))
    assert main(["--project", str(project_dir), "validate"]) == 1
    assert any(i.rule == "case-clash" for i in validate(__import__("termloom.files.project", fromlist=["x"]).load_project(load_config(project_dir))))
