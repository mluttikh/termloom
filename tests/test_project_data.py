"""What termloom's JavaScript gets of a project (project_data.py) is what the schemas say, for the engine and the editor."""

import json
import re
import shutil

import pytest
from test_digest import DEMO, conforms

from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model import engine
from termloom.model.pipeline import run_questions
from termloom.model.project_data import (
    SETTINGS_FORMAT,
    SETTINGS_SCHEMA,
    SNAPSHOT_FORMAT,
    SNAPSHOT_SCHEMA,
    editor_settings,
    project_settings,
    snapshot,
)
from termloom.publishing.editor_site import EDITOR_DIR, write_editor

SETTINGS = json.loads(SETTINGS_SCHEMA.read_text(encoding="utf-8"))
SNAPSHOT = json.loads(SNAPSHOT_SCHEMA.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def demo(tmp_path_factory):
    root = tmp_path_factory.mktemp("p") / "demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    return load_config(root)


def test_every_part_gets_the_same_settings():
    """The engine's settings are the schema's required fields, and the editor has the same ones, and its own."""
    demo = load_config(DEMO)
    shared = project_settings(demo)
    assert conforms(shared, SETTINGS, SETTINGS) == [] and list(shared) == SETTINGS["required"]
    demo.lookups.vocabularies = [{"title": "AGROVOC", "url": "https://agrovoc.fao.org/browse/rest/v1/", "vocab": "agrovoc", "lang": ""}]
    demo.ai.provider = "anthropic"
    for mode in ("local", "github"):
        mine = editor_settings(demo, mode)
        assert conforms(mine, SETTINGS, SETTINGS) == [] and set(mine) == set(SETTINGS["properties"])
        assert {k: mine[k] for k in shared} == shared


def test_the_published_settings_and_files_are_what_the_schemas_say(demo, tmp_path):
    project = load_project(demo)
    write_editor(demo, tmp_path / "edit", version="abc", questions=run_questions(project))
    mine = json.loads((tmp_path / "edit/settings.json").read_text(encoding="utf-8"))
    assert conforms(mine, SETTINGS, SETTINGS) == [] and any(m["questions"] for m in mine["modules"])
    assert any(q["question"] and q["status"] == "pass" for m in mine["modules"] for q in m["questions"])  # for the guide
    assert mine["projectValues"] is mine["configText"] is mine["ai"] is None  # the file is public
    files = json.loads((tmp_path / "edit/snapshot.json").read_text(encoding="utf-8"))
    assert conforms(files, SNAPSHOT, SNAPSHOT) == [] and files["data"] and "texts" not in files["articles"]


def test_the_files_on_this_computer_are_what_the_schema_says(demo):
    files = snapshot(demo)
    assert conforms(files, SNAPSHOT, SNAPSHOT) == [] and files["tests"] and files["patterns"] and files["articles"]["texts"]


def test_the_formats_are_the_ones_the_editor_reads():
    assert SETTINGS["properties"]["format"]["const"] == SETTINGS_FORMAT
    assert SNAPSHOT["properties"]["format"]["const"] == SNAPSHOT_FORMAT
    app = (EDITOR_DIR / "app.js").read_text(encoding="utf-8")
    formats = re.search(r"const FORMATS = \{ settings: \"(.+?)\", snapshot: \"(.+?)\" \};", app)
    assert formats and formats.groups() == (SETTINGS_FORMAT, SNAPSHOT_FORMAT)


def test_files_the_engine_cannot_read_are_given_as_termloom_writes_them(demo):
    project = load_project(demo)
    path = "vocab/shipping/pallet.ttl"
    given = []

    def call(x):
        given.append(dict(x["files"]))
        return {"unreadable": [path, "vocab/shipping/no-such-file.ttl"] if len(given) == 1 else []}

    engine.with_files(project, call)
    first, second = given
    assert first.keys() == second.keys() and second[path] == engine.rewritten(project, [path])[path]
    assert {p for p in first if first[p] != second[p]} <= {path}


def test_a_project_can_turn_off_the_question_where_a_definition_comes_from(tmp_path):
    from termloom.files.config import ConfigError

    root = shutil.copytree(DEMO, tmp_path / "demo", ignore=shutil.ignore_patterns("dist", ".termloom"))
    path = root / "ontology.yaml"
    text = path.read_text(encoding="utf-8")
    assert editor_settings(load_config(root), "local")["askSource"] is True
    path.write_text(text + "\neditor:\n  ask_source: false\n", encoding="utf-8")
    assert editor_settings(load_config(root), "local")["askSource"] is False
    path.write_text(text + "\neditor:\n  ask_source: sometimes\n", encoding="utf-8")
    with pytest.raises(ConfigError, match="true or false"):
        load_config(root)
