"""The design kit (docs/design-kit): termloom's colours, shared parts and icons, for a tool whose pages look the same.
It is made from what termloom's own pages use (scripts/design_kit.py), so it can't say anything else."""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent
KIT = ROOT / "docs" / "design-kit"
sys.path.insert(0, str(ROOT / "scripts"))

import design_kit  # noqa: E402


def test_the_kit_is_made_from_the_pages_own_styles():
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "design_kit.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    kit = json.loads((KIT / "kit.json").read_text(encoding="utf-8"))
    assert {f.name for f in KIT.iterdir()} == {*kit["files"], "kit.json"}


def test_the_parts_stand_on_their_own():
    """Only the kit's classes, each of them, and only tokens the kit has: nothing of termloom's editor."""
    css = re.sub(r"/\*.*?\*/", "", (KIT / "parts.css").read_text(encoding="utf-8"), flags=re.DOTALL)
    chosen = " ".join(re.findall(r"([^{}]+)\{", css))
    assert set(re.findall(r"\.([a-z][\w-]*)", chosen)) == design_kit.PARTS
    assert "#" not in chosen and ":is()" not in chosen
    tokens = set(re.findall(r"(--[\w-]+):", (KIT / "tokens.css").read_text(encoding="utf-8")))
    assert set(re.findall(r"var\((--[\w-]+)", css)) <= tokens
    assert {"--bridge", "--bridge-soft"} <= tokens


def test_a_selector_keeps_only_what_the_kit_has():
    kept = design_kit.kept
    assert kept(":is(.btn, .ed-btn).primary:hover:not(:disabled)") == ".btn.primary:hover:not(:disabled)"
    assert kept(":is(.btn.ghost, .ed-btn.link).danger") == ".btn.ghost.danger"
    assert kept(":is(.lens-chip, .map-key):hover") == "" == kept("#ed-search") == kept(".toolbar button")
    assert kept("a:hover") == "a:hover" and kept("::placeholder") == "::placeholder"


def test_the_icons_come_with_their_licence_and_the_statuses():
    icons = json.loads((KIT / "icons.json").read_text(encoding="utf-8"))
    assert icons["licence"].startswith("ISC License") and "Lucide" in icons["licence"]
    assert set(icons["statuses"]) == {"approved", "draft", "deprecated", "withdrawn"}
    assert set(icons["statuses"].values()) <= set(icons["icons"])
