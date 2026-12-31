"""Enough contrast for text, in light and in dark mode, on the website and in the editor.

Both load tokens.css (the colour tokens, made from src/termloom/design/tokens.tokens.json), the website's
style.css and, in the editor, editor.css, so both are checked with the tokens of tokens.css. A rule's text is checked against its own background, or against the page and card colours
when it sets none; a rule that sets only a background is checked with the text colour it inherits (--ink). A
colour that isn't a plain hex value or a token (color-mix, transparent) is left out: this is a check on the
written colours, not a browser."""

import re
from pathlib import Path

import pytest

SRC = Path(__file__).parent.parent / "src" / "termloom"
SITE_CSS = SRC / "templates" / "site" / "static" / "style.css"
TOKENS_CSS = SRC / "templates" / "site" / "static" / "tokens.css"
EDITOR_CSS = SRC / "editor" / "editor.css"

# Rules with a background but no text in them.
NO_TEXT = {".step-bar li.ready",  # a 6px progress bar
           ".subjects .size > span",  # a bar
           ".ed-dot", ".ed-dot.s-approved", ".ed-dot.s-draft", ".ed-dot.s-deprecated", ".ed-dot.s-withdrawn"}  # a status dot on a chip
# Tokens the editor's script sets on the page.
SET_BY_SCRIPT = {"--side-height", "--top-h"}  # treeview.js fitSidebar


def luminance(color: str) -> float:
    h = color.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    channels = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = (c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    x, y = sorted((luminance(a), luminance(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def top_level(selectors: str) -> list[str]:
    """A selector list split at its commas, but not those inside :is(...) or :not(...)."""
    out, depth, start = [], 0, 0
    for i, ch in enumerate(selectors):
        depth += {"(": 1, ")": -1}.get(ch, 0)
        if ch == "," and depth == 0:
            out.append(selectors[start:i])
            start = i + 1
    return [*out, selectors[start:]]


def rules(css: str, dark: bool) -> dict[str, dict[str, str]]:
    """Each selector's declarations as they apply in light or dark mode (dark-mode blocks override)."""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)
    dark_spans = []
    for m in re.finditer(r"@media \(prefers-color-scheme: dark\)\s*\{", css):
        i, depth = m.end(), 1
        while depth:
            depth += {"{": 1, "}": -1}.get(css[i], 0)
            i += 1
        dark_spans.append((m.start(), i))
    out: dict[str, dict[str, str]] = {}
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        in_dark = any(a <= m.start() < b for a, b in dark_spans)
        if in_dark and not dark:
            continue
        selectors = m.group(1).split("{")[-1].strip()
        if selectors.startswith("@") or re.fullmatch(r"[\d.%\s,]+|from|to", selectors):  # at-rules, keyframes
            continue
        decls = {k.strip(): v.strip() for k, v in re.findall(r"([\w-]+)\s*:\s*([^;]+)", m.group(2))}
        for selector in (s.strip() for s in top_level(selectors)):
            out.setdefault(selector, {}).update(decls)
    return out


def low_contrast(css: Path, dark: bool) -> list[str]:
    variables = {k: v for k, v in rules(TOKENS_CSS.read_text(encoding="utf-8"), dark).get(":root", {}).items()
                 if k.startswith("--")}

    def color(value: str | None) -> str | None:
        if not value:
            return None
        m = re.fullmatch(r"var\((--[\w-]+)(?:,\s*([^)]+))?\)", value.strip())
        if m:
            value = variables.get(m.group(1)) or m.group(2)
        value = (value or "").strip()
        return value if re.fullmatch(r"#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}", value) else None

    def background(decls: dict[str, str]) -> str | None:
        return color(decls.get("background") or decls.get("background-color"))

    all_rules = rules(css.read_text(encoding="utf-8"), dark)
    low = []
    for selector, decls in all_rules.items():
        fg, bg = color(decls.get("color")), background(decls)
        if selector in NO_TEXT or not (fg or bg):
            continue
        if not bg and (base := re.sub(r"::?(after|before)$", "", selector)) != selector:
            # a pseudo-element sits on its element's background, set by it or by a rule with fewer classes
            while not (bg := background(all_rules.get(base, {}))) and re.search(r"\.[\w-]+$", base):
                base = re.sub(r"\.[\w-]+$", "", base)
        for f in [fg or variables["--ink"]]:
            for b in [bg] if bg else [variables["--bg"], variables["--card"]]:
                if contrast(f, b) < 4.5:
                    low.append(f"{selector}: {f} on {b} is {contrast(f, b):.2f}:1")
    return low


@pytest.mark.parametrize("dark", [False, True], ids=["light", "dark"])
@pytest.mark.parametrize("css", [SITE_CSS, EDITOR_CSS], ids=["site", "editor"])
def test_text_has_enough_contrast(css, dark):
    low = low_contrast(css, dark)
    assert not low, "\n".join(low)


@pytest.mark.parametrize("css", [SITE_CSS, EDITOR_CSS], ids=["site", "editor"])
def test_the_stylesheets_use_only_tokens_that_exist(css):
    """A token that doesn't exist is no colour at all, in either theme."""
    defined = set(re.findall(r"(--[\w-]+)\s*:", TOKENS_CSS.read_text(encoding="utf-8")))
    text = css.read_text(encoding="utf-8")
    defined |= set(re.findall(r"(--[\w-]+)\s*:", text))
    used = set(re.findall(r"var\((--[\w-]+)", text))
    used -= SET_BY_SCRIPT
    assert used <= defined, sorted(used - defined)


def test_text_on_the_accent_follows_the_theme():
    """White text on the accent is unreadable on dark mode's light blue: it is var(--on-accent)."""
    for css in (SITE_CSS, EDITOR_CSS):
        for selector, decls in rules(css.read_text(encoding="utf-8"), dark=False).items():
            if re.search(r"var\(--(accent|bad)\)", decls.get("background", "")):
                assert decls.get("color", "var(--on-accent)") == "var(--on-accent)", f"{css.name}: {selector}"
