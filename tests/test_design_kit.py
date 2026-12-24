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
    parts, frame = (re.sub(r"/\*.*?\*/", "", (KIT / f"{name}.css").read_text(encoding="utf-8"), flags=re.DOTALL)
                    for name in ("parts", "frame"))
    named = [set(re.findall(r"\.([a-z][\w-]*)", " ".join(re.findall(r"([^{}]+)\{", css)))) for css in (parts, frame)]
    assert named[0] == design_kit.PARTS and named[1] - design_kit.PARTS == design_kit.FRAME
    css = parts + frame
    assert css.count("{") == css.count("}") and frame.count("@media") == 2
    chosen = " ".join(re.findall(r"([^{}]+)\{", css))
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


def test_the_theme_is_the_one_of_the_pages():
    """One script: a website on the same address has the same theme, and shows it before the page is drawn."""
    from termloom.publishing.article_site import INLINE_SCRIPT

    script = (KIT / "theme.js").read_text(encoding="utf-8")
    assert INLINE_SCRIPT in script
    assert ".theme-toggle" in script and ".theme-switch" in script and "search" not in script.lower()


def test_the_icons_come_with_their_licence_and_the_statuses():
    icons = json.loads((KIT / "icons.json").read_text(encoding="utf-8"))
    assert icons["licence"].startswith("ISC License") and "Lucide" in icons["licence"]
    assert set(icons["statuses"]) == {"approved", "draft", "deprecated", "withdrawn"}
    assert set(icons["statuses"].values()) <= set(icons["icons"])
