"""Modules: another identifier or name, joining two, and removing an empty one (`termloom refactor module`, `join`, `remove`)."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from termloom.apps.cli import main
from termloom.apps.editing import EditError, LocalEditor
from termloom.changes.modules import ModuleError, guidance, join_modules, remove_module, rename_module, write
from termloom.files.config import load_config
from termloom.files.project import load_project, modules_before
from termloom.model.engine import analyze

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


@pytest.fixture
def demo(tmp_path):
    root = tmp_path / "demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    return root


def texts(root):
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob("*") if p.is_file() and not {".git", ".termloom"} & set(p.parts)}


def errors(root):
    return sorted((i["rule"], i["message"]) for i in analyze(load_project(load_config(root)))["issues"] if i["severity"] != "info")


def git(root, *args):
    subprocess.run(["git", "-c", "user.name=x", "-c", "user.email=x@example.org", *args], cwd=root, check=True, capture_output=True)


def test_everything_named_after_a_module_follows_and_the_way_back_gives_the_same_files(demo, capsys):
    (demo / "articles/index.md").write_text("# Start\n\nSee [the flow](warehousing/flow-through-the-warehouse.md), [[warehousing/flow-through-the-warehouse]] and `vocab/warehousing/`.\n")
    (demo / "guide").mkdir(exist_ok=True)
    (demo / "guide/warehousing.json").write_text("{}\n")
    before, problems = texts(demo), errors(demo)
    assert main(["-C", str(demo), "refactor", "module", "warehousing", "storage", "--title", "Storage", "--dry-run"]) == 0
    assert "nothing written" in capsys.readouterr().out and texts(demo) == before
    assert main(["-C", str(demo), "refactor", "module", "warehousing", "storage", "--title", "Storage"]) == 0
    now = texts(demo)
    assert not (demo / "vocab/warehousing").exists() and not (demo / "articles/warehousing").exists()
    assert {"vocab/storage/_scheme.ttl", "vocab/storage/warehouse.ttl", "articles/storage/flow-through-the-warehouse.md", "guide/storage.json"} <= set(now)
    assert b'skos:prefLabel "Storage"@en' in now["vocab/storage/_scheme.ttl"]
    assert json.loads(now["views/warehousing-by-status.json"])["filters"]["module"] == ["storage"]
    assert b"module: storage" in now["reviews/warehousing-2027.yaml"] and b"/vocab/storage/ @mluttikh" in now[".github/CODEOWNERS"]
    assert now["articles/index.md"] == before["articles/index.md"].replace(b"warehousing/", b"storage/")
    assert [(m.id, m.title, m.path) for m in load_config(demo).modules][1] == ("storage", "Storage", "vocab/storage")
    digest = "data-sources/logistics-mart/meaning/acme-1.0.0.digest.json"
    assert now[digest] == before[digest]  # what a release said
    assert errors(demo) == problems
    assert main(["-C", str(demo), "refactor", "module", "storage", "warehousing", "--title", "Warehousing"]) == 0
    assert texts(demo) == before


def test_two_modules_become_one(demo, capsys):
    (demo / "questions/warehousing.yaml").write_text("# Ours\n- question: Where is the pallet?\n")
    terms, problems = {str(c) for c in load_project(load_config(demo)).concepts()}, errors(demo)
    assert main(["-C", str(demo), "refactor", "join", "warehousing", "shipping"]) == 0
    out = capsys.readouterr().out
    assert "guidance of both" in out and "The description of Warehousing isn't kept" in out
    cfg = load_config(demo)
    assert [m.id for m in cfg.modules] == ["shipping"] and not (demo / "vocab/warehousing").exists()
    assert "# Extra" in (demo / "ontology.yaml").read_text() and "# Ontologies and vocabularies used" in (demo / "ontology.yaml").read_text()
    assert {str(c) for c in load_project(cfg).concepts()} == terms  # every identifier is as it was
    scheme = (demo / "vocab/shipping/_scheme.ttl").read_text()
    assert scheme.count("## Covers") == 1 and "acme:transport-codes" in scheme and "acme:warehousing" not in scheme
    assert (demo / "questions/shipping.yaml").read_text().endswith("# Ours\n- question: Where is the pallet?\n")
    assert {rule for rule, message in errors(demo) if (rule, message) not in problems} <= {"long-guidance"}


def test_a_file_that_both_have_stops_it(demo):
    (demo / "articles/shipping/flow-through-the-warehouse.md").write_text("# Another\n")
    before = texts(demo)
    with pytest.raises(ModuleError, match="same name already"):
        join_modules(load_config(demo), "warehousing", "shipping")
    assert texts(demo) == before


def test_only_an_empty_module_can_go(demo, capsys):
    with pytest.raises(ModuleError, match="isn't empty: it has terms, classes or groups and articles"):
        remove_module(load_config(demo), "warehousing")
    before = texts(demo)
    assert main(["-C", str(demo), "add", "module", "returns", "--title", "Returns", "--steward", "@mluttikh"]) == 0
    main(["-C", str(demo), "github", "owners"])
    view = demo / "views/returns.json"
    view.write_text('{"title": "Returns", "filters": {"module": ["returns"]}, "query": ""}')
    with pytest.raises(ModuleError, match=r"views/returns.json still chooses Returns"):
        remove_module(load_config(demo), "returns")
    view.unlink()
    there = texts(demo)
    assert main(["-C", str(demo), "refactor", "remove", "returns", "--dry-run"]) == 0 and texts(demo) == there
    assert main(["-C", str(demo), "refactor", "remove", "returns"]) == 0
    assert texts(demo) == before and not (demo / "vocab/returns").exists()


def test_what_a_module_can_not_be_called(demo):
    cfg = load_config(demo)
    for to, why in (("shipping", "already a module"), ("pallet", "already a term"), ("a b", "can't be an identifier"), ("Warehousing", "upper/lower")):
        with pytest.raises(ModuleError, match=why):
            rename_module(cfg, "warehousing", to)
    with pytest.raises(ModuleError, match="Nothing|already"):
        rename_module(cfg, "warehousing")
    (demo / "vocab/storage").mkdir()
    (demo / "vocab/storage/notes.txt").write_text("mine")
    with pytest.raises(ModuleError, match="already a folder"):
        rename_module(cfg, "warehousing", "storage")


def test_after_a_release_only_the_name_changes(demo):
    git(demo, "init", "-q", "-b", "main")
    git(demo, "config", "core.autocrlf", "false")
    settings = demo / "ontology.yaml"
    settings.write_text("version: 1.0.0\n" + settings.read_text())
    git(demo, "add", "-A")
    git(demo, "commit", "-qm", "Release")
    git(demo, "tag", "v1.0.0")
    cfg = load_config(demo)
    for act in (lambda: rename_module(cfg, "warehousing", "storage"), lambda: join_modules(cfg, "warehousing", "shipping"), lambda: remove_module(cfg, "warehousing")):
        with pytest.raises(ModuleError, match="in a release"):
            act()
    found = rename_module(cfg, "warehousing", title="Storage: all of it")
    assert set(found.changes) == {"ontology.yaml", "vocab/warehousing/_scheme.ttl"}
    write(cfg, found)
    assert load_config(demo).module("warehousing").title == "Storage: all of it"
    assert main(["-C", str(demo), "add", "module", "returns"]) == 0  # newer than the release
    write(load_config(demo), rename_module(load_config(demo), "returns", "sent-back"))
    assert (demo / "vocab/sent-back/_scheme.ttl").exists()


def test_the_editor_shows_it_first_and_lists_what_moved(demo):
    git(demo, "init", "-q", "-b", "main")
    git(demo, "add", "-A")
    git(demo, "commit", "-qm", "Start")
    editor, before = LocalEditor(load_config(demo)), texts(demo)
    ask = {"action": "rename", "module": "warehousing", "to": "storage", "title": ""}
    seen = editor.modules(ask)
    assert texts(demo) == before and "vocab/storage/warehouse.ttl" in seen["files"] and seen["module"] == "storage"
    assert editor.modules({**ask, "write": True})["files"] == seen["files"]
    assert editor.cfg.modules[1].id == "storage" and [m["id"] for m in modules_before(editor.cfg)] == ["warehousing"]
    listed = {c["path"]: c["status"] for c in editor.changes()}
    assert listed["vocab/warehousing/warehouse.ttl"] == "removed" and listed["vocab/storage/warehouse.ttl"] == "added"
    with pytest.raises(EditError):
        editor.modules({"action": "burn", "module": "storage"})


def test_guidance_of_two_modules_goes_together_under_its_headings():
    one, two = "## Covers\nShipments.\n\n## Defaults\n- Kilograms.", "Read this first.\n\n## Defaults\n- Kilograms.\n\n## Covers\nWarehouses."
    assert guidance(one, two) == "Read this first.\n\n## Covers\nShipments.\nWarehouses.\n\n## Defaults\n- Kilograms."


def test_a_proposal_takes_a_renamed_module_along_as_a_whole(demo):
    from termloom.services.versions import look

    git(demo, "init", "-q", "-b", "main")
    settings = demo / "ontology.yaml"
    settings.write_text(settings.read_text().replace("  repo: mluttikh/acme-logistics-demo", "  repo: "))
    git(demo, "add", "-A")
    git(demo, "commit", "-qm", "Start")
    editor = LocalEditor(load_config(demo))
    editor.modules({"action": "rename", "module": "warehousing", "to": "storage", "write": True})
    now = look(editor.cfg, [c["path"] for c in editor.changes()], None)
    assert "reviews/warehousing-2027.yaml" in now.also and not now.others
