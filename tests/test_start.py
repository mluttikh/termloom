"""The first hour: `termloom init` asks what it needs, and a new project has only what everybody uses."""

import subprocess

import pytest

from termloom.apps import upgrade
from termloom.apps.cli import main
from termloom.apps.doctor import Doctor
from termloom.apps.scaffold import PARTS, init_project, part_of, short_name, templates
from termloom.changes.authoring import read_csv_specs
from termloom.files.config import load_config

ABOUT = {"title": "Harbour words", "base_iri": "https://data.example.com/def/", "prefix": "hw"}


@pytest.fixture
def answers(monkeypatch):
    """Somebody at a terminal, who gives these answers."""
    asked: list[str] = []

    def give(*said):
        left = list(said)

        def answer(question):
            asked.append(question)
            if not left:
                raise EOFError
            return left.pop(0)

        monkeypatch.setattr("sys.stdin.isatty", lambda: True, raising=False)
        monkeypatch.setattr("builtins.input", answer)
        return asked
    return give


def git(root, *args):
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.org", *args], cwd=root, check=True, capture_output=True)


# -- init -------------------------------------------------------------------------------------------------

def test_init_asks_and_explains_the_address(tmp_path, monkeypatch, answers, capsys):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "notes.txt").write_text("not mine")
    asked = answers("Harbour words", "", "notaniri", "")
    assert main(["init"]) == 0
    assert asked == ["What is it called? [Our vocabulary]: ", "In which folder? A dot is this one. [harbour-words]: ",
                     *["Address [https://w3id.org/harbour-words/]: "] * 2]
    out = capsys.readouterr().out
    assert "It must be a whole web address" in out and "never changes" in out and "ask for it at https://github.com/perma-id/w3id.org" in out
    assert "cd harbour-words, then termloom edit" in out and "Before you publish: ask for https://w3id.org/harbour-words/" in out
    cfg = load_config(tmp_path / "harbour-words")
    assert (cfg.title, cfg.base_iri, cfg.prefix) == ("Harbour words", "https://w3id.org/harbour-words/", "harbour")
    assert sorted(p.name for p in tmp_path.iterdir()) == ["harbour-words", "notes.txt"]


def test_init_asks_only_what_was_not_given(tmp_path, answers, capsys):
    asked = answers("", "https://data.example.com/def")
    assert main(["init", str(tmp_path / "our-pallets")]) == 0
    assert asked[0] == "What is it called? [Our pallets]: " and len(asked) == 2
    assert load_config(tmp_path / "our-pallets").base_iri == "https://data.example.com/def/"
    assert "w3id.org" not in capsys.readouterr().out.split("Created")[1]
    assert main(["init", str(tmp_path / "x"), "--title", "T", "--base-iri", "https://e.org/"]) == 0 and len(asked) == 2
    assert main(["init", str(tmp_path / "x")]) == 2 and len(asked) == 2  # there is one: said before any question


def test_init_that_is_stopped_makes_nothing(tmp_path, answers, capsys):
    answers("Harbour words")
    assert main(["init", str(tmp_path / "new")]) == 1
    assert "Nothing was made." in capsys.readouterr().out and not (tmp_path / "new").exists()


def test_init_in_a_script_says_what_it_needs(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr("sys.stdin.isatty", lambda: False, raising=False)
    assert main(["init", str(tmp_path / "new"), "--title", "T"]) == 2
    err = capsys.readouterr().err
    assert "--title" in err and "--base-iri" in err and "https://data.example.com/def/" in err and not (tmp_path / "new").exists()


@pytest.mark.parametrize("title, prefix", [
    ("Harbour words", "harbour"), ("The vocabulary of Acme Logistics", "al"), ("Warehousing", "warehous"), ("Schema", "schemav"),
    ("Basic Food Objects", "bfov"), ("2025 terms", "v2025"), ("Our vocabulary", "ov"), ("集装箱", "term"), ("X", "xv")])
def test_a_prefix_from_the_title(title, prefix):
    assert short_name(title) == prefix


def test_a_prefix_that_turtle_cannot_have_is_refused(tmp_path, capsys):
    assert main(["init", str(tmp_path / "new"), "--title", "T", "--base-iri", "https://e.org/", "--prefix", "my words"]) == 2
    assert "The prefix 'my words' can't be used" in capsys.readouterr().err and not (tmp_path / "new").exists()


# -- the optional parts -------------------------------------------------------------------------------------

def test_a_new_project_has_only_what_everybody_uses(tmp_path):
    names = {p.relative_to(tmp_path).as_posix() for p in init_project(tmp_path, **ABOUT)}
    optional = {n for n in templates() if part_of(n)}
    assert names == set(templates()) - optional and len(names) < 25
    assert {part_of(n) for n in optional} == set(PARTS)
    assert not Doctor(load_config(tmp_path), None).run() or not any("missing" in c.message for c in Doctor(load_config(tmp_path), None).run())
    assert main(["-C", str(tmp_path), "check"]) == 0


@pytest.mark.parametrize("setting, part", [
    ("reasoner: hermit\n", "reasoner"), ("ai:\n  provider: anthropic\n", "ai"),
    ("data:\n  - name: mart\n    manifest: https://data.example.com/mart.bindings.json\n", "data")])
def test_a_part_comes_when_it_is_switched_on(tmp_path, setting, part, capsys):
    init_project(tmp_path, **ABOUT, repo="acme/harbour")
    git(tmp_path, "init", "-q")
    git(tmp_path, "add", "-A")
    git(tmp_path, "commit", "-qm", "x")
    assert main(["-C", str(tmp_path), "upgrade"]) == 0 and "up to date" in capsys.readouterr().out
    with (tmp_path / "ontology.yaml").open("a") as f:
        f.write(setting)
    [said] = [c for c in Doctor(load_config(tmp_path), None).run() if "missing" in c.message]
    assert "ontology.yaml switches on" in said.message and f"termloom upgrade --add {part}" in said.fix
    assert main(["-C", str(tmp_path), "upgrade", "--yes"]) == 0
    [name] = [n for n in templates() if part_of(n) == part]
    assert (tmp_path / name).is_file() and f"Added:\n  {name}" in capsys.readouterr().out
    git(tmp_path, "add", "-A")
    git(tmp_path, "commit", "-qm", "y")
    (tmp_path / name).unlink()  # somebody doesn't want it
    assert main(["-C", str(tmp_path), "upgrade", "--yes"]) == 0
    assert not (tmp_path / name).exists() and "Not in your project, so left out" in capsys.readouterr().out
    assert main(["-C", str(tmp_path), "upgrade", "--yes", "--add", part]) == 0 and (tmp_path / name).is_file()


def test_the_feedback_bot_can_be_added_before_its_address_is_known(tmp_path, capsys):
    init_project(tmp_path, **ABOUT, repo="acme/harbour")
    assert main(["-C", str(tmp_path), "upgrade", "--yes", "--add", "feedback-bot"]) == 0  # new files only: also without Git
    assert "Deploy the feedback bot: see feedback-bot/README.md" in capsys.readouterr().out
    assert {n for n in templates() if part_of(n) == "feedback-bot"} == \
        {p.relative_to(tmp_path).as_posix() for p in tmp_path.rglob("*") if p.is_file() and part_of(p.relative_to(tmp_path).as_posix())}
    assert 'GITHUB_REPO = "acme/harbour"' in (tmp_path / "feedback-bot/wrangler.toml").read_text()
    with pytest.raises(SystemExit):
        main(["-C", str(tmp_path), "upgrade", "--add", "coffee"])


def test_an_older_project_keeps_the_parts_it_has(tmp_path):
    init_project(tmp_path, **ABOUT, parts=PARTS)
    (tmp_path / "feedback-bot/dev.mjs").unlink()
    out = upgrade.plan(load_config(tmp_path))
    assert not out.changes and out.missing == ["feedback-bot/dev.mjs"]


# -- a list of words ------------------------------------------------------------------------------------------

def test_import_csv_knows_everyday_headings(config, tmp_path):
    (tmp_path / "l.csv").write_text("Term;Meaning\nPallet;A platform.\nCrate;\n", encoding="utf-8")
    assert [(s.label, s.definition) for s in read_csv_specs(config, tmp_path / "l.csv", "fleet")] == [("Pallet", "A platform."), ("Crate", "")]


def test_many_new_words_are_saved_without_asking_git_for_each(config, monkeypatch):
    from termloom.apps.editing import LocalEditor
    from termloom.files.fmt import format_text

    editor = LocalEditor(config)
    monkeypatch.setattr(editor, "original", lambda rel: pytest.fail(f"asked Git for {rel}"))
    text = '<https://example.org/test/w{}> a skos:Concept ; skos:prefLabel "W{}"@en ; skos:inScheme <https://example.org/test/fleet> .'
    head = "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n"
    editor.commit([{"path": f"vocab/fleet/w{i}.ttl", "text": format_text(config, head + text.format(i, i)), "sha": None} for i in range(5)])
    assert (config.root / "vocab/fleet/w4.ttl").is_file()
