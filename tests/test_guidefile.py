"""The guide's questions answered with a no (guide/<module>.json, guidefile.py): read, saved, checked, renamed and reviewed."""

import json

import pytest

from termloom.apps.cli import main
from termloom.apps.editing import EditError, LocalEditor
from termloom.changes.routing import classify_files
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model import engine, guidefile
from termloom.model.pipeline import guide
from termloom.services.validate import validate


def text(about, why=""):
    """The file as the editor writes it."""
    return engine.module("guideanswers").call("nosText", {"choose-classes": [{"about": about, "why": why}]})


@pytest.fixture
def asked(project_dir):
    """A project whose question names the term Vehicle, and that term's IRI."""
    settings = project_dir / "ontology.yaml"
    settings.write_text(settings.read_text(encoding="utf-8").replace("aim: vocabulary", "aim: ontology"), encoding="utf-8")
    questions = project_dir / "questions" / "fleet.yaml"
    questions.parent.mkdir(exist_ok=True)
    questions.write_text("- question: Which kinds of vehicle are there?\n", encoding="utf-8")
    task = next(t for t in guide(load_project(load_config(project_dir)))["fleet"]["tasks"] if t["key"] == "choose-classes")
    return project_dir, task["items"][0]


def test_a_saved_no_is_not_asked_again(asked, capsys):
    folder, vehicle = asked
    LocalEditor(load_config(folder)).commit([{"path": "guide/fleet.json", "text": text([vehicle], 'Één "lijst"'), "sha": None}])
    saved = (folder / "guide" / "fleet.json").read_text(encoding="utf-8")
    assert json.loads(saved) == {"choose-classes": [{"about": [vehicle], "why": 'Één "lijst"'}]}
    assert guidefile.dumps(guidefile.check(saved)) == saved
    assert main(["-C", str(folder), "guide", "fleet"]) == 0
    out = capsys.readouterr().out
    assert "Answered with no, in guide/fleet.json:" in out and 'Vehicle: stays a term (Één "lijst")' in out


@pytest.mark.parametrize("path, content", [
    ("guide/nope.json", "{}\n"), ("guide/../ontology.json", "{}\n"), ("guide/fleet.json", "[]\n"),
    ("guide/fleet.json", '{"is-a": [{"about": ["one"]}]}\n'), ("guide/fleet.json", '{"other": []}\n')])
def test_only_answers_of_a_module_are_saved(project_dir, path, content):
    with pytest.raises(EditError):
        LocalEditor(load_config(project_dir)).commit([{"path": path, "text": content, "sha": None}])
    assert not (project_dir / "guide").exists()


def test_validate_names_a_file_it_cannot_read(asked):
    folder, vehicle = asked
    (folder / "guide").mkdir()
    file = folder / "guide" / "fleet.json"
    file.write_text('{"is-a": [{"about": ["one"]}]}', encoding="utf-8")
    found = [i for i in validate(load_project(load_config(folder))) if i.rule == "guide-answers"]
    assert [(i.severity, i.file) for i in found] == [("error", "guide/fleet.json")] and "2 identifiers" in found[0].message
    file.write_text(text([vehicle]), encoding="utf-8")
    assert not [i for i in validate(load_project(load_config(folder))) if i.rule == "guide-answers"]


def test_a_rename_takes_the_answers_along(asked):
    from termloom.changes.rename import rename

    folder, vehicle = asked
    (folder / "guide").mkdir()
    (folder / "guide" / "fleet.json").write_text(text([vehicle]), encoding="utf-8")
    plan = rename(load_config(folder), vehicle, "means-of-transport")
    assert not plan.problems
    assert guidefile.check(plan.changes["guide/fleet.json"]) == {"choose-classes": [{"about": [plan.new]}]}


def test_an_answer_is_a_minor_change_of_its_module(project_dir):
    [reason] = classify_files(load_config(project_dir), ["guide/fleet.json"], "", "")
    assert (reason.level, reason.module) == ("minor", "fleet")
