"""editor/fields.js: what each field is called, once, for the form, the checks, the Review room, the spreadsheet, the
change summaries and the approvals."""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from rdflib import Literal, URIRef
from rdflib.namespace import SKOS

from termloom.changes.diff import compute_changes, render_markdown
from termloom.changes.spreadsheet import export, plan_import
from termloom.files.fields import BY_PROPERTY, FIELDS, SOURCE
from termloom.files.fmt import file_text
from termloom.files.project import load_project, load_project_at_revision
from termloom.model.project_data import editor_settings

T = "https://example.org/test/"
TRUCK = URIRef(T + "truck")


def test_every_entry_is_complete_and_no_property_has_two_names():
    assert len({f.id for f in FIELDS}) == len(FIELDS)
    assert len(BY_PROPERTY) == sum(len(f.properties) for f in FIELDS)
    known = set(re.findall(r"^//   ([a-zA-Z, ]+?)  ", SOURCE.read_text(encoding="utf-8"), re.MULTILINE))
    known = {k.strip() for group in known for k in group.split(",")} | {"a"}  # the keys that the file explains
    entries = json.loads(re.search(r"^export const FIELDS = (.*?^\]);", SOURCE.read_text(encoding="utf-8"), re.MULTILINE | re.DOTALL)[1])
    assert {k for e in entries for k in e} <= known
    for f in FIELDS:
        assert f.change in ("", "minor", "language"), f.id
        assert f.one == f.one.strip() and f.one[0].islower(), f.id


def node(script, value=None):
    """What a script with the editor's modules prints, as JSON; process.argv[1] is `value`."""
    r = subprocess.run(["node", "--input-type=module", "-e", script, json.dumps(value)], cwd=Path(__file__).parents[1], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="needs Node.js")


@needs_node
def test_python_and_the_editor_read_the_same_list():
    found = node("""import * as F from "./src/termloom/editor/fields.js";
      console.log(JSON.stringify(F.FIELDS.map((f) => [f.id, f.properties ? F.propertyOf(f) : "", F.withArticle(f), F.changed(f)])));""")
    assert found == [[f.id, str(f.properties[0]) if f.properties else "", f.with_article, f.changed] for f in FIELDS]


@needs_node
def test_one_change_has_one_name_everywhere(config):
    """Another name for Truck: in the pull request's summary, its approvals, the Review room and an import."""
    def git(*args):
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.org", *args], cwd=config.root, check=True, capture_output=True)

    git("init", "-q")
    git("add", "-A")
    git("commit", "-qm", "first")
    base = load_project_at_revision(config, "HEAD")
    path = config.root / "vocab/fleet/truck.ttl"
    before = path.read_text(encoding="utf-8")
    g = load_project(config).files[path]
    g.add((TRUCK, SKOS.altLabel, Literal("HGV", lang="en")))
    path.write_text(file_text(config, g), encoding="utf-8")
    head = load_project(config)
    changes = compute_changes(base, head)

    assert 'added other name: "HGV" (en)' in render_markdown(changes)
    [field] = changes[0].fields
    assert (field.name, field.many) == ("other name", "other names")
    assert [r.text for r in changes[0].reasons] == ["adds another name to Truck"]
    [entity] = node("""import { proposalChanges } from "./src/termloom/editor/reviewroom.js";
      const [before, after, settings] = JSON.parse(process.argv[1]);
      console.log(JSON.stringify(proposalChanges({ "vocab/fleet/truck.ttl": before }, { "vocab/fleet/truck.ttl": after }, { settings })));""",
                    [before, path.read_text(encoding="utf-8"), editor_settings(config, "local")])
    assert [c["text"] for c in entity["changes"]] == ['Other name (en): "HGV"']

    path.write_text(before, encoding="utf-8")
    project = load_project(config)
    sheet = export(project, ["fleet"])
    rows = [list(r) for r in sheet.rows]
    row = next(r for r in rows if r[0] == "truck")
    row[sheet.columns.index("synonyms")] += "; HGV"
    assert [c.sentence for c in plan_import(project, [list(sheet.columns), *rows], "fleet").changes] == ["Truck: other names changed"]
