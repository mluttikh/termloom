"""The design tokens: one file (src/termloom/design/tokens.tokens.json) for the colours, radii, shadows and
fonts of the website and the editor. tokens.css is made from it by scripts/tokens.py; the stylesheets use
its tokens, never a colour, radius or pixel font size of their own, so the two can't drift apart."""

import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).parent.parent
STATIC = ROOT / "src" / "termloom" / "templates" / "site" / "static"
SHEETS = [STATIC / "style.css", ROOT / "src" / "termloom" / "editor" / "editor.css"]
SOURCE = ROOT / "src" / "termloom" / "design" / "tokens.tokens.json"


def test_tokens_css_is_made_from_the_token_file():
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "tokens.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr


def test_the_token_file_is_in_the_design_tokens_format():
    """Every token has a $type (its own or its group's) and a value of that type; colours as the 2025.10 format
    writes them (colour space and components); a dark value only for colours."""
    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    sys.path.insert(0, str(ROOT / "scripts"))
    import tokens
    seen = list(tokens.tokens(data, []))
    assert len(seen) > 40
    for path, kind, t in seen:
        assert kind in {"color", "dimension", "shadow", "fontFamily", "duration", "cubicBezier", "number", "fontWeight"}, path
        if kind == "color" and not tokens.is_ref(t["$value"]):
            assert {"colorSpace", "components"} <= set(t["$value"]), path
        elif kind == "dimension":
            assert t["$value"]["unit"] in {"px", "rem", "em"}, path  # em: the format allows px and rem; one tag needs em
        if "$extensions" in t:
            assert kind == "color", path
        tokens.value(kind, tokens.resolve(data, t))  # can be written as CSS, in both themes
        tokens.value(kind, tokens.resolve(data, t, dark=True))


def strip(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)


@pytest.mark.parametrize("sheet", SHEETS, ids=["site", "editor"])
def test_the_stylesheets_have_no_colours_radii_or_font_sizes_of_their_own(sheet):
    css = strip(sheet.read_text(encoding="utf-8"))
    assert not re.findall(r"#[0-9a-fA-F]{3,8}\b", css), "a colour: add a token"
    assert not re.findall(r"\b(?:rgba?|hsla?|oklch|lab|lch)\(", css), "a colour: add a token"
    assert not [r for r in re.findall(r"border-radius:\s*([^;}]+)", css) if re.search(r"\d(?:px|em|rem|%)", r)], "a radius: use --radius-*"
    assert not re.findall(r"font(?:-size)?:\s*\.?[\d.]+(?:px|rem)", css), "a font size: use a step of the type scale (--text-*)"
    assert "prefers-color-scheme" not in css, "the dark theme is in tokens.css"


def test_every_page_loads_the_tokens_before_its_styles():
    base = (ROOT / "src" / "termloom" / "templates" / "site" / "base.html").read_text(encoding="utf-8")
    assert base.index("assets/tokens.css") < base.index("assets/style.css") < base.index("<script>")
    editor = (ROOT / "src" / "termloom" / "editor" / "index.html").read_text(encoding="utf-8")
    assert editor.index("../assets/tokens.css") < editor.index("../assets/style.css") < editor.index("editor.css") < editor.index("<script>")


def test_the_scales_are_small():
    """Four radii, a type scale of eight steps (and the pictures' own sizes), three shadows and a highlight."""
    css = (STATIC / "tokens.css").read_text(encoding="utf-8")
    assert len(re.findall(r"--radius[\w-]*:", css)) == 4
    assert len(re.findall(r"--text-(?:xs|sm|base|md|lg|xl|2xl|3xl):", css)) == 8
    assert set(re.findall(r"(--shadow-[\w-]+):", css)) == {"--shadow-menu", "--shadow-dialog", "--shadow-panel", "--shadow-node"}
    used = set()
    for sheet in SHEETS:
        used |= set(re.findall(r"var\((--text-[\w-]+)\)", sheet.read_text(encoding="utf-8")))
    assert len(used) <= 12, sorted(used)


def test_each_kind_of_control_has_one_look():
    """Buttons, inputs, badges, counts and chips are styled once, in the Components block of style.css; the
    editor's own rules don't give them a colour, edge or corner of their own; badges never look like buttons;
    labels aren't in capitals."""
    site = strip((STATIC / "style.css").read_text(encoding="utf-8"))
    editor = strip(SHEETS[1].read_text(encoding="utf-8"))
    for kind in (".btn, .ed-btn", ".badge, .ed-tag", ".ed-count, .ed-badge", ".chip, .ed-chip", ".ed-card-move"):
        assert kind in site, kind
    for selector in (".ed-btn", ".ed-btn.primary", ".ed-tool", ".ed-tag", ".ed-badge", ".ed-count", ".ed-sev", ".lens-chip"):
        for decls in re.findall(rf"(?m)^{re.escape(selector)}\s*\{{([^}}]*)\}}", editor):
            assert not re.search(r"\b(background|border(-radius)?|color)\s*:", decls), f"editor.css gives {selector} a look: {decls}"
    badge = re.search(r"\.badge, \.ed-tag, \.ed-sev \{([^}]*)\}", site).group(1)
    assert "var(--radius-sm)" in badge and "cursor: default" in badge and "border:" not in badge
    assert "uppercase" not in re.sub(r"::first-letter \{[^}]*\}", "", site + editor)
