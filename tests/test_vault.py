"""termloom convert to obsidian: a card per term for Obsidian, which termloom never reads; Obsidian's personal files out of Git."""

import json

from termloom.apps.cli import main
from termloom.apps.doctor import OK, WARN, Doctor
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model.articles import find
from termloom.publishing.vault import MARK, SETTINGS, make_vault


def test_a_card_per_term_with_its_names_and_place(config):
    r = make_vault(config, load_project(config))
    cards = config.root / "articles/_terms"
    assert sorted(p.name for p in cards.iterdir()) == ["driver.md", "truck.md", "van.md", "vehicle.md"]
    assert r.written == 4 and r.unchanged == 0
    truck = (cards / "truck.md").read_text()
    assert truck.startswith("---\ntitle: Truck\naliases:\n  - Truck\n  - Vrachtwagen\n  - lorry\n" + MARK + "\n---\n# Truck\n")
    assert "\nA large motor vehicle for transporting goods.\n" in truck
    assert "- A kind of: [[vehicle|Vehicle]]\n" in truck and "- Related: [[driver|Driver]]\n" in truck
    assert "- Module: Fleet\n" in truck and "`t:truck`" in truck
    assert "- Status: draft\n" in (cards / "van.md").read_text()
    # They aren't articles: validate and the website never see them.
    assert not find(config).texts


def test_made_again_and_tidied_without_touching_notes(config):
    project = load_project(config)
    make_vault(config, project)
    cards = config.root / "articles/_terms"
    (cards / "gone.md").write_text("---\naliases:\n  - Gone\n" + MARK + "\n---\n# Gone\n")
    (cards / "mine.md").write_text("# My own note\n")
    again = make_vault(config, project)
    assert again.written == 0 and again.unchanged == 4 and again.removed == ["gone.md"]
    assert (cards / "mine.md").is_file()


def test_gitignore_and_obsidian_settings_once(config):
    ignore = config.root / ".gitignore"
    assert "/articles/_terms/" in ignore.read_text()  # a new project's has them
    ignore.write_text("dist/")
    r = make_vault(config, load_project(config))
    assert r.gitignore == ["/articles/_terms/", "**/.obsidian/workspace*.json"]
    assert ignore.read_text().startswith("dist/\n# Obsidian")
    assert json.loads(r.settings.read_text()) == SETTINGS and r.settings == config.root / "articles/.obsidian/app.json"
    r.settings.write_text("{}")
    again = make_vault(config, load_project(config))
    assert again.gitignore == [] and ignore.read_text().count("/articles/_terms/") == 1
    assert again.settings is None and r.settings.read_text() == "{}"  # never overwritten


def test_names_are_quoted_where_yaml_would_read_them_otherwise():
    import yaml

    from termloom.publishing.vault import _yaml_text

    for name in ["Truck", "Yes", "No", "1.5", "Type: A", "#1 pick", "- dash", "it's", '"quoted"', "a #b", "Null", " pad"]:
        assert yaml.safe_load(f"x: {_yaml_text(name)}")["x"] == name, name
    assert _yaml_text("Truck") == "Truck" and _yaml_text("Yes") == '"Yes"'


def test_the_command(config, capsys):
    assert main(["-C", str(config.root), "convert", "to", "obsidian"]) == 0
    out = capsys.readouterr().out
    assert "4 term cards in articles/_terms/ (4 written, 0 as they were)." in out
    assert "Open the folder articles/ as a vault in Obsidian." in out
    raw = (config.root / "ontology.yaml").read_text()
    (config.root / "ontology.yaml").write_text(raw + "articles:\n  path: ''\n")
    assert main(["-C", str(config.root), "convert", "to", "obsidian"]) == 2
    assert "switched off" in capsys.readouterr().err


def test_doctor_says_when_obsidians_files_would_go_into_git(config):
    (config.root / "articles/.obsidian").mkdir(parents=True)
    (config.root / ".gitignore").write_text("dist/\n")
    warn = [c.message for c in Doctor(config, None).run() if c.status == WARN and "Obsidian" in c.message]
    assert warn == ["The project is an Obsidian vault, but Git doesn't ignore **/.obsidian/workspace*.json."]
    make_vault(load_config(config.root), load_project(config))
    assert any("Obsidian" in c.message for c in Doctor(config, None).run() if c.status == OK)
