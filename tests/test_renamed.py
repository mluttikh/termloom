"""The old names of commands say the new ones, and the new ones exist."""

import argparse
import re
from pathlib import Path

import pytest

from termloom.apps.cli import build_parser, main
from termloom.apps.renamed import RENAMED, by_hand

ROOT = Path(__file__).parents[1]


@pytest.mark.parametrize("old", RENAMED)
def test_an_old_name_does_nothing_but_say_the_new_one(old, capsys):
    assert main(["-C", "nowhere", *old.split(), "--whatever"]) == 2
    said = capsys.readouterr()
    assert not said.out and f"`termloom {old}` is now `termloom {RENAMED[old]}`." in said.err and said.err.count("\n") == 1


@pytest.mark.parametrize("new", sorted(set(RENAMED.values())))
def test_the_new_name_is_a_command(new):
    words = re.split(r" --| MODULE", new)[0].split()
    parser = build_parser()
    for word in words:
        inner = next((a for a in parser._actions if isinstance(a, argparse._SubParsersAction)), None)
        if inner is None:  # `convert to protege`: an argument
            assert word in ("protege", "obsidian")
            break
        parser = inner.choices[word]


def test_adding_says_what(capsys):
    assert main(["add", "--module", "fleet", "--label", "Bus"]) == 2
    assert "`termloom add term " in capsys.readouterr().err


def test_no_page_or_template_uses_an_old_name():
    pages = [ROOT / "README.md", *(p for p in (ROOT / "docs").rglob("*.md") if p.name != "changelog.md"),
             *(p for p in (ROOT / "src/termloom/templates/project").rglob("*") if p.is_file() and p.suffix != ".ico"),
             *(p for p in (ROOT / "examples/acme-logistics").rglob("*") if p.suffix in (".md", ".yml", ".yaml") and "dist" not in p.parts),
             *(ROOT / "src/termloom").glob("*/*.py"), *(ROOT / "src/termloom/apps/commands").glob("*.py"), *(ROOT / "src/termloom/editor").glob("*.js"), ROOT / "src/termloom/editor/rules.json"]
    wrong = {str(p.relative_to(ROOT)): found for p in pages if p.name != "renamed.py" and (found := by_hand(p.read_text(encoding="utf-8")))}
    assert not wrong


def test_termloom_alone_shows_the_commands_in_groups(capsys):
    assert main([]) == 0
    out = capsys.readouterr().out
    assert "\nEvery day\n  edit " in out and "\nMore\n  sheet " in out and out.count("\n") < 60
