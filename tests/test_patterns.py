"""Pattern forms (patterns/*.yaml): termloom new-from-pattern, validate, and the editor's snapshot."""

from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model.project_data import snapshot
from termloom.services.validate import validate

PATTERN = """title: Kind of vehicle
creates: term
module: fleet
fields:
  - id: kind
    title: Kind
name:
  en: "{kind} vehicle"
  nl: "{kind} voertuig"
definition: "A vehicle that is {kind|lower}."
parents: [Vehicle]
"""


def test_new_from_pattern_creates_a_term_per_row(project_dir, capsys):
    from termloom.apps.cli import main

    (project_dir / "patterns").mkdir()
    (project_dir / "patterns" / "vehicle-kind.yaml").write_text(PATTERN)
    rows = project_dir / "rows.csv"
    rows.write_text("Kind\nElectric\nArmoured\n")
    assert main(["--project", str(project_dir), "new-from-pattern", "vehicle-kind", str(rows), "--dry-run"]) == 0
    assert "Would create 2 terms" in capsys.readouterr().out
    assert not (project_dir / "vocab" / "fleet" / "electric-vehicle.ttl").exists()
    assert main(["--project", str(project_dir), "new-from-pattern", "vehicle-kind", str(rows)]) == 0
    text = (project_dir / "vocab" / "fleet" / "electric-vehicle.ttl").read_text()
    assert '"Electric vehicle"@en' in text and '"Electric voertuig"@nl' in text
    assert '"A vehicle that is electric."@en' in text and "skos:broader t:vehicle" in text
    assert not [i for i in validate(load_project(load_config(project_dir))) if i.severity == "error"]
    # again: every row clashes with what is there now, so nothing is written
    assert main(["--project", str(project_dir), "new-from-pattern", "vehicle-kind", str(rows)]) == 1
    assert 'There is already a term with the identifier "electric-vehicle"' in capsys.readouterr().out


def test_a_pattern_that_cant_be_used_is_an_error(project_dir):
    (project_dir / "patterns").mkdir()
    (project_dir / "patterns" / "bad.yaml").write_text(PATTERN.replace("{kind|lower}", "{size}"))
    (project_dir / "patterns" / "broken.yaml").write_text("title: [unclosed\n")
    issues = [i for i in validate(load_project(load_config(project_dir))) if i.rule == "pattern"]
    assert [(i.file, i.message) for i in issues] == [
        ("patterns/bad.yaml", "The pattern can't be used: {size} isn't one of the fields (kind)."),
        ("patterns/broken.yaml", issues[1].message),
    ]
    assert "isn't valid YAML" in issues[1].message
    assert snapshot(load_config(project_dir))["patterns"]["patterns/bad.yaml"]["title"] == "Kind of vehicle"
