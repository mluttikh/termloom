"""Articles (articles.py with editor/articles.js): finding them, their front matter, validate, routing, the setting
and the vendored Markdown libraries."""

import subprocess
import sys
from pathlib import Path

import pytest

from termloom.changes.routing import MINOR, classify_files, codeowners
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project
from termloom.model.articles import find, front_matter_yaml
from termloom.services.validate import RULES, validate

ROOT = Path(__file__).resolve().parents[1]
T = "https://example.org/test/"
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 100


def write(root: Path, path: str, text: str | bytes) -> None:
    p = root / path
    p.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(text, bytes):
        p.write_bytes(text)
    else:
        p.write_text(text, encoding="utf-8")


def test_the_articles_folder_and_its_reserved_names(config):
    write(config.root, "articles/fleet/trucks.md", "# Trucks\n")
    write(config.root, "articles/fleet/truck.png", PNG)
    write(config.root, "articles/_terms/truck.md", "a card\n")
    write(config.root, "articles/.obsidian/app.json", "{}")
    write(config.root, "articles/fleet/notes.txt", "x")
    found = find(config)
    assert list(found.texts) == ["articles/fleet/trucks.md"]
    assert found.assets == {"articles/fleet/truck.png": len(PNG)}


def test_front_matter_as_yaml_reads_it():
    assert front_matter_yaml("# no front matter") == {}
    assert front_matter_yaml("---\nabout: [truck]\nchecked: 2026-12-14\ndraft: yes\nn: 3\nx:\n  y: 1\n---\n") == {
        "data": {"about": ["truck"], "checked": "2026-12-14", "draft": "true", "n": "3", "x": None}}
    assert "yamlError" in front_matter_yaml("---\nabout: [truck\n---\n")
    assert front_matter_yaml("---\n- a\n---\n") == {"yamlError": "it isn't a list of settings (key: value)"}


def test_validate_checks_the_articles(config):
    write(config.root, "articles/fleet/trucks.md",
          "---\nabout: [truck, boat]\n---\n# Trucks\n\nA truck has a [[driver]] and a [[ship]]. ![](truck.png)\n")
    write(config.root, "articles/fleet/truck.png", PNG)
    write(config.root, "articles/fleet/bad.svg", '<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>')
    found = {(i.severity, i.rule, i.file) for i in validate(load_project(config)) if i.rule.startswith("article")}
    assert found == {("error", "article-about", "articles/fleet/trucks.md"), ("warning", "article-link", "articles/fleet/trucks.md"),
                     ("warning", "article-picture", "articles/fleet/trucks.md"), ("error", "article-unsafe-svg", "articles/fleet/bad.svg")}
    assert all(r in RULES for _, r, _ in found)


def test_an_article_about_a_term_is_clean(config):
    write(config.root, "articles/fleet/trucks.md", "---\ntitle: Trucks in practice\nabout: truck\n---\nA truck has a [[driver]].\n")
    assert [i for i in validate(load_project(config)) if i.rule.startswith("article")] == []


def test_articles_are_a_minor_change_and_their_module_is_the_folder(config):
    reasons = classify_files(config, ["articles/fleet/trucks.md", "articles/fleet/truck.png", "articles/overview.md"])
    assert [(r.level, r.module, r.text) for r in reasons] == [
        (MINOR, "fleet", "changes articles/fleet/truck.png"), (MINOR, "fleet", "adds or changes the article articles/fleet/trucks.md"),
        (MINOR, "", "adds or changes the article articles/overview.md")]


def test_the_steward_owns_the_modules_articles_once_there_are_any(config):
    assert "/articles/" not in codeowners(config)
    (config.root / "articles").mkdir()
    assert "/questions/fleet.yaml @fleet-owner\n/articles/fleet/ @fleet-owner\n" in codeowners(config)


@pytest.mark.parametrize(("value", "want"), [(None, "articles"), ({"path": "docs/articles/"}, None), ({"path": ""}, ""),
                                             ({"path": "notes"}, "notes"), ({"path": "../x"}, None), ({"path": "vocab/fleet"}, None),
                                             ({"path": "_notes"}, None), ("articles", None)])
def test_the_articles_setting(config, value, want):
    import yaml

    raw = yaml.safe_load((config.root / "ontology.yaml").read_text())
    raw.pop("articles", None)
    if value is not None:
        raw["articles"] = value
    (config.root / "ontology.yaml").write_text(yaml.safe_dump(raw, sort_keys=False))
    if want is None:
        with pytest.raises(ConfigError, match="articles"):
            load_config(config.root)
    else:
        assert load_config(config.root).articles_path == want


def test_no_articles_when_switched_off(config):
    import yaml

    raw = yaml.safe_load((config.root / "ontology.yaml").read_text())
    raw["articles"] = {"path": ""}
    (config.root / "ontology.yaml").write_text(yaml.safe_dump(raw, sort_keys=False))
    write(config.root, "articles/fleet/trucks.md", "---\nabout: boat\n---\n")
    cfg = load_config(config.root)
    assert find(cfg).texts == {}
    assert not [i for i in validate(load_project(cfg)) if i.rule.startswith("article")]


def test_the_vendored_libraries_are_the_pinned_ones():
    out = subprocess.run([sys.executable, str(ROOT / "scripts" / "vendor_js.py"), "--check"], capture_output=True, text=True)
    assert out.returncode == 0, out.stdout + out.stderr
