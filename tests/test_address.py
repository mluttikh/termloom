"""`termloom refactor address`: another web address for the whole vocabulary, in every file, until the first release."""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from termloom.apps.cli import main
from termloom.apps.editing import EditError, LocalEditor
from termloom.changes.address import AddressError, change_address
from termloom.changes.rename import _in_text
from termloom.files.config import load_config
from termloom.files.project import address_before, load_project
from termloom.model.engine import analyze

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
OLD, NEW = "https://example.org/acme/def/", "https://w3id.org/freight/terms/"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


@pytest.fixture
def demo(tmp_path):
    root = tmp_path / "demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    return root


def texts(root):
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob("*") if p.is_file() and ".git" not in p.parts}


def found(root):
    return sorted((i["rule"], i["severity"]) for i in analyze(load_project(load_config(root)))["issues"])


def test_every_file_follows_and_the_way_back_gives_the_same_files(demo, capsys):
    before, problems = texts(demo), found(demo)
    assert main(["-C", str(demo), "refactor", "address", NEW, "--prefix", "fr", "--dry-run"]) == 0
    assert "nothing written" in capsys.readouterr().out and texts(demo) == before
    assert main(["-C", str(demo), "refactor", "address", NEW, "--prefix", "fr"]) == 0
    out = capsys.readouterr().out
    assert f"{OLD} becomes {NEW}, and acme: becomes fr:." in out
    assert "logistics-mart uses the old address in its own project" in out and "feedback bot" in out
    now = texts(demo)
    assert not [p for p, data in now.items() if OLD.encode() in data]
    assert not [p for p, data in now.items() if p.endswith((".ttl", ".yaml")) and "data-sources" not in p and re.search(rb"(?<![\w-])acmeo?:\w", data)]
    cfg = load_config(demo)
    assert (cfg.base_iri, cfg.prefix, cfg.ontology_ns, cfg.individuals_ns) == (NEW, "fr", NEW + "ontology/", NEW + "id/")
    assert found(demo) == problems
    assert main(["-C", str(demo), "check", "--only", "tidy"]) == 0
    assert main(["-C", str(demo), "refactor", "address", OLD, "--prefix", "acme"]) == 0
    shutil.rmtree(demo / ".termloom", ignore_errors=True)
    assert texts(demo) == before


def test_what_an_address_can_not_be(demo):
    cfg = load_config(demo)
    for address, prefix, why in ((OLD, "", "already"), ("https://w3id.org/freight", "", "must end with"), ("freight/", "", "whole web address"),
                                 (NEW, "2x", "prefix"), (NEW, "skos", "in use")):
        with pytest.raises(AddressError, match=why):
            change_address(cfg, address, prefix)


def test_after_a_release_it_is_permanent(demo, capsys):
    config = demo / "ontology.yaml"
    config.write_text("version: 1.0.0\n" + config.read_text())
    assert main(["-C", str(demo), "refactor", "address", NEW]) == 2
    assert "has a release" in capsys.readouterr().err
    config.write_text(config.read_text().replace("version: 1.0.0", "published_before: true"))
    with pytest.raises(AddressError, match="before it came into termloom"):
        change_address(load_config(demo), NEW)


def test_the_websites_pages_stay_where_they_are(demo):
    config = demo / "ontology.yaml"
    config.write_text(config.read_text().replace("https://mluttikh.github.io/acme-logistics-demo/", "https://example.org/acme/def/"))
    (demo / "articles/links.md").write_text(f"# Links\n\n[a page]({OLD}c/pallet.html), {OLD}pallet and {OLD[:-1]}.\n")
    changes = change_address(load_config(demo), NEW).changes
    assert changes["articles/links.md"] == f"# Links\n\n[a page]({OLD}c/pallet.html), {NEW}pallet and {NEW[:-1]}.\n"
    assert f'url: "{OLD}"' in changes["ontology.yaml"]


def test_a_name_in_the_path_of_a_query_follows():
    text = "?s ex:partOf/ex:owner ?o . # https://example.org/ex:owner"
    assert _in_text(text, "https://e.org/owner", "https://e.org/hasOwner", {"ex": "https://e.org/"}) \
        == "?s ex:partOf/ex:hasOwner ?o . # https://example.org/ex:owner"


def test_the_editor_changes_it_and_proposes_it_as_a_whole(demo):
    from termloom.model.project_data import editor_settings
    from termloom.services.versions import look

    def git(*args):
        subprocess.run(["git", "-c", "user.name=Ann", "-c", "user.email=ann@example.org", *args], cwd=demo, check=True, capture_output=True)

    git("init", "-q")
    git("add", "-A")
    git("commit", "-qm", "first")
    editor, before = LocalEditor(load_config(demo)), texts(demo)
    shown = editor.address({"address": NEW})
    assert "ontology.yaml" in shown["files"] and texts(demo) == before
    with pytest.raises(EditError, match="whole web address"):
        editor.address({"address": "x", "write": True})
    editor.address({"address": NEW, "write": True})
    assert editor.cfg.base_iri == NEW and address_before(editor.cfg) == OLD
    settings = editor_settings(editor.cfg, "local")
    assert settings["addressBefore"] == OLD and settings["released"] == []
    mine = [c["path"] for c in editor.changes()]
    also = look(editor.cfg, mine, None).also
    assert sorted({*mine, *also}) == sorted(shown["files"]) and "examples/shipments.ttl" in also
    git("commit", "-qam", "address")
    assert address_before(editor.cfg) == ""
    json.dumps(settings)
