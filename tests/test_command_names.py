"""The commands that people read about exist, and `termloom` alone shows them."""

import argparse
import re
from pathlib import Path

from termloom.apps.cli import build_parser, main

ROOT = Path(__file__).parents[1]
CODE = re.compile(r"^[ \t]*```.*?^[ \t]*```|`[^`\n]+`", re.MULTILINE | re.DOTALL)  # in a page: a block, or a few words
USED = re.compile(r"(?:`|^\s*(?:\$ |(?:- )?run: )?|&& |\| |uvx |uv run )termloom((?: (?:-C|--project) \S+)*(?: [a-z][a-z-]*)+)", re.MULTILINE)


def _unknown(words: list[str]) -> str:
    """The first word that should be a command and isn't, or ""."""
    parser = build_parser()
    for word in words:
        inner = next((a for a in parser._actions if isinstance(a, argparse._SubParsersAction)), None)
        if inner is None:
            return ""  # the rest are arguments
        if word not in inner.choices:
            return word
        parser = inner.choices[word]
    return ""


def test_every_command_in_a_page_or_template_exists():
    pages = [ROOT / "README.md", *(p for p in (ROOT / "docs").rglob("*.md") if p.name not in ("changelog.md", "upgrade.md")),
             *(p for p in (ROOT / "src/termloom/templates/project").rglob("*") if p.suffix in (".md", ".yml", ".yaml")),
             *(p for p in (ROOT / "examples/acme-logistics").rglob("*") if p.suffix in (".md", ".yml", ".yaml") and "dist" not in p.parts)]
    wrong, seen = [], 0
    for page in pages:
        text = page.read_text(encoding="utf-8")
        for m in USED.finditer("\n".join(CODE.findall(text)) if page.suffix == ".md" else text):
            seen += 1
            words = re.sub(r"(?:-C|--project) \S+", "", m[1]).split()
            if words[0] != "help" and _unknown(words):
                wrong.append(f"{page.relative_to(ROOT)}: termloom {' '.join(words)}")
    assert not wrong
    assert seen > 200


def test_termloom_alone_shows_the_commands_in_groups(capsys):
    assert main([]) == 0
    out = capsys.readouterr().out
    assert "\nEvery day\n  edit " in out and "\nMore\n  sheet " in out and out.count("\n") < 60
