"""What somebody new does wrong first gets a sentence that helps, and nothing written that they didn't ask for."""

import hashlib
import shutil
from pathlib import Path

import pytest
import yaml

from termloom.apps.about import ABOUT, GITHUB, OWN, WRITES
from termloom.apps.cli import build_parser, main
from termloom.files.config import ConfigError, load_config, unknown_settings
from termloom.files.project import load_project
from termloom.services.validate import validate

ROOT = Path(__file__).parents[1]
DEMO = ROOT / "examples/acme-logistics"


def files(root: Path) -> dict[str, str]:
    return {p.relative_to(root).as_posix(): hashlib.sha1(p.read_bytes()).hexdigest() for p in sorted(root.rglob("*")) if p.is_file()}


def found(root: Path, rule: str) -> list[tuple[str, str]]:
    return [(i.severity, i.message) for i in validate(load_project(load_config(root))) if i.rule == rule]


# -- --dry-run ----------------------------------------------------------------------------------------

OUTSIDE = """@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
<https://partner.example.com/def/Truck> a owl:Class ; rdfs:label "Truck"@en .
"""
PARTNER = ["--prefix", "partner", "--namespace", "https://partner.example.com/def/"]
DRY = {
    "external": [["external", "add", "{tmp}/partner.ttl", *PARTNER], ["external", "remove", "prov"],
                 ["external", "update", "prov", "--source", "{tmp}/prov.ttl"]],
    "import-sheet": [["sheet", "import", "{tmp}/sheet.csv", "--module", "shipping"]],
    "new-from-pattern": [["sheet", "fill", "container-size", "{tmp}/pattern.csv"]],
    "rename": [["rename", "pallet", "load-pallet"]],
    "modules": [["refactor", "module", "warehousing", "storage"], ["refactor", "join", "warehousing", "shipping"]],
    "move": [["refactor", "move", "pallet", "--to", "warehousing"]],
    "address": [["refactor", "address", "https://w3id.org/acme/def/", "--prefix", "freight"]],
    "set": [["set", "pallet", "--status", "draft", "--add", "related", "Parcel"]],
    "split": [["convert", "from", "{tmp}/edited.ttl", "--module", "shipping"]],
    "check": [["check", "--fix"], ["check", "--only", "tidy", "--fix"]],
    "source": [["source", "collect", "--all"], ["source", "import", "{tmp}/list.json"]],
    "layout": [["set", "Pallet", "--key", "tracking number"], ["set", "shipping", "--layout", "by-letter"]],
    "upgrade": [["upgrade"]],
    "add": [["add", "term", "Half pallet", "--broader", "Pallet"], ["add", "class", "Barge", "--module", "shipping"], ["add", "property", "has colour", "--module", "shipping"],
            ["add", "individual", "Inland shipping", "--module", "shipping", "--type", "Pallet"], ["add", "module", "fleet", "--steward", "@ann"]],
    "foundation": [["external", "foundation", "cco"]],
    "obsidian": [["convert", "to", "obsidian"]],
    "owners": [["github", "owners"]],
    "record": [["ai", "record", "prune"]],
}
ELSEWHERE = {("refactor", "remove"),  # the demo has no empty module: test_modules.py
             ("ci", "accept"), ("propose",), ("release",), ("init",),  # test_suggestions.py, test_lookup.py, test_conduct.py
             ("data",), ("source", "check"),  # they ask other places: test_conduct.py
             *(("github", x) for x in ("setup", "reviews", "waiting")), ("ai", "suggest"), *(("ci", x) for x in ("route", "pages", "comment", "notify", "triage"))}


def commands_of(parser, name=()):
    """Every command that does something: ("sheet", "import")."""
    inner = parser._subparsers._group_actions[0].choices if parser._subparsers else {}
    return {k: v for part, sub in inner.items() for k, v in commands_of(sub, (*name, part)).items()} or {name: parser}


def test_every_command_with_a_dry_run_is_tested_here():
    can = {n for n, s in commands_of(build_parser()).items() if any("--dry-run" in a.option_strings for a in s._actions)}
    tested = {n for n in can for args in DRY.values() for a in args if tuple(a[:len(n)]) == n}
    assert can == tested | ELSEWHERE
    assert {" ".join(n) for n in can} == {n for n, about in ABOUT.items() if about.does in (WRITES, GITHUB, OWN)}  # so every command that writes has it


@pytest.mark.parametrize("args", [a for all_ in DRY.values() for a in all_], ids=lambda a: "-".join(a[:2]))
def test_a_dry_run_writes_nothing(tmp_path, args, capsys):
    root = tmp_path / "demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    (tmp_path / "partner.ttl").write_text(OUTSIDE)
    (tmp_path / "prov.ttl").write_text((root / "external/prov.ttl").read_text().replace("Agent", "Actor"))
    (tmp_path / "sheet.csv").write_text("id;label;definition\npallet;Pallet;Something else.\nhalf-pallet;Half pallet;A small one.\n")
    (tmp_path / "pattern.csv").write_text(",".join(v["id"] for v in yaml.safe_load((root / "patterns/container-size.yaml").read_text())["fields"]) + "\nTen-foot,0.5\n")
    pallet = root / "vocab/shipping/pallet.ttl"
    (tmp_path / "edited.ttl").write_text(pallet.read_text().replace("A flat", "A level"))
    (tmp_path / "list.json").write_text('[{"id": "craft", "type": "book", "title": "The Craft of Research"}]')
    if args[0] == "check":  # something to repair
        pallet.write_text(pallet.read_text().replace(" ;", "  ;", 1))
        pallet.rename(pallet.with_name("wrong.ttl"))
    before = files(root)
    code = main(["-C", str(root), *[a.replace("{tmp}", str(tmp_path)) for a in args], "--dry-run"])
    said = capsys.readouterr()
    assert files(root) == before
    assert code == 0, said.err
    assert "ould " in said.out or "othing" in said.out, said.out


def test_external_without_a_dry_run_still_writes(tmp_path, project_dir, capsys):
    (tmp_path / "partner.ttl").write_text(OUTSIDE)
    add = ["-C", str(project_dir), "external", "add", str(tmp_path / "partner.ttl"), *PARTNER]
    assert main([*add, "--dry-run"]) == 0
    assert "Would add partner as 'partner': 1 classes" in capsys.readouterr().out and not load_config(project_dir).external
    assert main(add) == 0 and (project_dir / "external/partner.ttl").is_file()
    remove = ["-C", str(project_dir), "external", "remove", "partner"]
    assert main([*remove, "--dry-run"]) == 0 and (project_dir / "external/partner.ttl").is_file()
    assert main(remove) == 0 and not load_config(project_dir).external
    assert main([*remove, "--dry-run"]) == 2  # nothing by that name


# -- ontology.yaml ------------------------------------------------------------------------------------

@pytest.mark.parametrize("iri", ["notaniri", "data.example.com/def/", "https://", "https:///def/", "https://data.example.com/my def/", "file:///def/"])
def test_the_base_iri_is_a_web_address(tmp_path, project_dir, iri, capsys):
    assert main(["init", str(tmp_path / "new"), "--title", "T", "--base-iri", iri, "--prefix", "t2"]) == 2
    assert "must be a whole web address, such as https://data.example.com/def/" in capsys.readouterr().err
    assert not (tmp_path / "new/ontology.yaml").exists()
    settings = project_dir / "ontology.yaml"
    for key in ("base_iri", "ontology", "individuals"):
        data = yaml.safe_load(settings.read_text())
        data[key] = iri if key == "base_iri" else {"iri": iri}
        with pytest.raises(ConfigError, match="web address"):
            load_config(project_dir, yaml.safe_dump(data))


def test_init_still_adds_the_last_slash(tmp_path):
    assert main(["init", str(tmp_path / "new"), "--title", "T", "--base-iri", "https://data.example.com/def", "--prefix", "t"]) == 0
    assert load_config(tmp_path / "new").base_iri == "https://data.example.com/def/"


def test_a_setting_with_a_typing_mistake_is_an_error(project_dir, capsys):
    settings = project_dir / "ontology.yaml"
    text = settings.read_text()
    assert found(project_dir, "unknown-setting") == []
    settings.write_text(text.replace("languages:", "languagez:").replace("steward:", "stewart:"))
    assert found(project_dir, "unknown-setting") == [
        ("error", "'languagez' isn't a setting that termloom knows, so it does nothing. Do you mean 'languages'?"),
        ("error", "'stewart' of modules 'fleet' isn't a setting that termloom knows, so it does nothing. Do you mean 'steward'?")]
    assert main(["-C", str(project_dir), "check"]) == 1
    assert "Do you mean 'steward'?" in capsys.readouterr().out


def test_settings_that_are_right_are_not_reported():
    for path in [DEMO / "ontology.yaml", *(ROOT / "examples").glob("*/ontology.yaml")]:
        assert unknown_settings(yaml.safe_load(path.read_text(encoding="utf-8"))) == []
    assert unknown_settings({"prefixes": {"anything": "https://x.example/"}, "lookups": {"vocabularies": [{"url": "u", "vocab": "v"}]},
                             "readiness": {"ai": {"minimum": 80}}, "sources": [{"title": "t"}], "license": {"title": "t", "url": "u"}}) == []
    assert unknown_settings({"readiness": {"ai": {"minimun": 80}}, "lookups": {"vocabularies": [{"urls": "u"}]}}) == [
        "'minimun' of readiness.ai isn't a setting that termloom knows, so it does nothing. Do you mean 'minimum'?",
        "'urls' of lookups.vocabularies isn't a setting that termloom knows, so it does nothing. Do you mean 'url'?"]


def test_yaml_that_cannot_be_read(project_dir, capsys):
    settings = project_dir / "ontology.yaml"
    text = settings.read_text()
    settings.write_text(text + 'review: "open\n')
    assert main(["-C", str(project_dir), "check"]) == 2
    err = capsys.readouterr().err
    assert err.startswith("Error: ontology.yaml can't be read, at line ") and "a missing quote" in err
    settings.write_bytes(text.encode() + b"# caf\xe9\n")
    assert main(["-C", str(project_dir), "check"]) == 2
    assert f"isn't in UTF-8 (line {text.count(chr(10)) + 1})" in capsys.readouterr().err


# -- Turtle files -------------------------------------------------------------------------------------

@pytest.mark.parametrize("old, new, line, words", [
    ('"@en ;', '"@en', None, "a '.' or ';' is missing"),
    ("t:van\n", "u:van\n", None, "the prefix 'u:' isn't declared"),
    ('Van"@en', "Van", None, "no closing quote"),
    ("@prefix", "<<<<<<< HEAD\n@prefix", 1, "Git left two versions here"),
    ("@prefix", "hello\n@prefix", 1, "this isn't Turtle"),
])
def test_a_syntax_error_says_what_is_wrong(project_dir, old, new, line, words):
    path = project_dir / "vocab/fleet/van.ttl"
    text = path.read_text()
    assert old in text
    path.write_text(text.replace(old, new, 1))
    ((severity, message),) = found(project_dir, "syntax")
    assert severity == "error" and words in message and "<>" not in message
    assert f"at line {line}" in message if line else "at line " in message


def test_a_file_that_is_not_utf8(project_dir, capsys):
    (project_dir / "vocab/fleet/van.ttl").write_bytes(b"# line 1\n# caf\xe9\n")
    assert found(project_dir, "syntax") == [("error", "The file could not be read: it isn't in UTF-8 (line 2). Open it in your text editor "
                                             "and save it with the encoding UTF-8.")]
    for command in (["check"], ["check", "--only", "tidy", "--fix"], ["guide"], ["build", "--out", str(project_dir / "dist")]):
        main(["-C", str(project_dir), *command])  # none ends in a traceback
    capsys.readouterr()
    assert main(["-C", str(project_dir), "check", "--fix"]) == 1 and "isn't in UTF-8 (line 2)" in capsys.readouterr().out
    assert main(["-C", str(project_dir), "edit"]) == 2
    assert "Error: vocab/fleet/van.ttl isn't in UTF-8 (line 2)" in capsys.readouterr().err
    assert (project_dir / "vocab/fleet/van.ttl").read_bytes() == b"# line 1\n# caf\xe9\n"


# -- the first terms ----------------------------------------------------------------------------------

def test_a_project_without_modules(tmp_path, monkeypatch, capsys):
    root = str(tmp_path / "new")
    assert main(["init", root, "--title", "T", "--base-iri", "https://data.example.com/def/", "--prefix", "t"]) == 0
    capsys.readouterr()
    assert main(["-C", root, "guide"]) == 0
    assert "Add the first module" in capsys.readouterr().out
    opened = []
    monkeypatch.setattr("termloom.apps.editing.serve", lambda cfg, **_: opened.append(cfg.title))
    assert main(["-C", root, "edit"]) == 0 and opened == ["T"]


def test_a_draft_may_wait_for_its_definition(project_dir, capsys):
    add = ["-C", str(project_dir), "add", "term", "--module", "fleet"]
    assert main([*add, "Bus", "--broader", "Vehicle"]) == 0
    assert "It has no definition yet" in capsys.readouterr().out
    assert found(project_dir, "shape") == [("warning", "Bus (t:bus): has no definition yet.")]
    assert main(["-C", str(project_dir), "check"]) == 0
    assert main([*add, "Tram", "--broader", "Vehicle", "--status", "approved"]) == 0
    assert ("error", "Tram (t:tram): has no definition yet.") in found(project_dir, "shape")
    # The editor's own check says the same.
    from termloom.model.engine import analyze

    said = {i["message"]: i["severity"] for i in analyze(load_project(load_config(project_dir)))["issues"] if i["rule"] == "shape"}
    assert said == {"Bus (t:bus): has no definition yet.": "warning", "Tram (t:tram): has no definition yet.": "error"}


def test_a_project_can_ask_a_definition_of_drafts_too(project_dir):
    shapes = project_dir / "shapes/vocabulary.ttl"
    shapes.write_text(shapes.read_text().replace('sh:message "has no definition yet." ;', 'sh:message "has no definition yet." ;\n    sh:severity sh:Violation ;'))
    main(["-C", str(project_dir), "add", "term", "--module", "fleet", "Bus", "--broader", "Vehicle"])
    assert found(project_dir, "shape") == [("error", "Bus (t:bus): has no definition yet.")]
    from termloom.model.engine import analyze

    assert [i["severity"] for i in analyze(load_project(load_config(project_dir)))["issues"] if i["rule"] == "shape"] == ["error"]


def test_a_spreadsheet_from_a_european_excel(project_dir, tmp_path, capsys):
    sheet = tmp_path / "terms.csv"
    sheet.write_text("label;definition;broader\nBus;A vehicle for many people, with a driver.;Vehicle\nTram;A bus on rails.;Vehicle\n")
    run = ["-C", str(project_dir), "sheet", "import", str(sheet), "--module", "fleet"]
    assert main(run) == 0
    out = capsys.readouterr().out
    assert "Done: add 2 terms" in out and "Note:" not in out
    assert "for many people, with a driver." in (project_dir / "vocab/fleet/bus.ttl").read_text()
    assert main(run) == 1
    assert "there is already a term 'bus'. To change it" in (err := capsys.readouterr().err) and "add --new-only" in err
    sheet.write_text(sheet.read_text() + "Metro;A train under the city.;Vehicle\n")
    assert main([*run, "--new-only"]) == 0
    assert "2 are in the project already, and stay as they are." in (out := capsys.readouterr().out) and "Done: add 1 term." in out
    sheet.write_text("Begriff;Text\nBus;Ein Fahrzeug.\n")
    assert main(run) == 1
    assert "a 'label' column. It starts with: Begriff; Text" in capsys.readouterr().err


# -- on GitHub and on the website ---------------------------------------------------------------------

def test_waiting_says_what_is_missing(project_dir, monkeypatch, capsys):
    for name in ("GITHUB_TOKEN", "GH_TOKEN", "GITHUB_REPOSITORY", "GITHUB_ACTIONS"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr("termloom.adapters.github_api.login", lambda config: None)  # no GitHub CLI
    assert main(["-C", str(project_dir), "github", "waiting"]) == 3
    assert "sign in first" in (err := capsys.readouterr().err) and "401" not in err
    settings = project_dir / "ontology.yaml"
    settings.write_text(settings.read_text().replace("acme/test-vocab", ""))
    assert main(["-C", str(project_dir), "github", "waiting"]) == 3
    assert "no repository on GitHub yet" in capsys.readouterr().err


def test_a_module_page_counts_properties_and_individuals_apart(tmp_path):
    root = tmp_path / "demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    assert main(["-C", str(root), "build", "--out", str(tmp_path / "site")]) == 0
    import re

    home = (tmp_path / "site/index.html").read_text(encoding="utf-8")
    pages = " ".join(p.read_text(encoding="utf-8") for p in (tmp_path / "site/m").glob("*.html"))
    of_modules = re.findall(r"class(?:es)? and (\d+) propert(?:y|ies)", pages)
    assert sum(map(int, of_modules)) == int(re.search(r"· (\d+) propert", home)[1])  # type: ignore[index]
    assert re.search(r", \d+ individuals?:", pages)
