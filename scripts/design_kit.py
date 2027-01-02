"""The design kit: termloom's colours, shared parts and icons as a folder another tool can copy, so its pages look the same;
and what an editor in a browser needs to save on GitHub, so that both do it in the same way.

    python scripts/tokens.py              # writes the tokens, and then this kit
    python scripts/design_kit.py          # writes only the kit, after a change to style.css or the icons
    python scripts/design_kit.py --check  # fail when docs/design-kit/ is not what the sources make

It is made from what termloom's own pages use, so it can't say anything else: tokens.css as it is, parts.css and
frame.css from the top of style.css (its Components, and The frame), theme.js from the script in every page's head and
the theme's part of app.js, the icons, and github.js from the editor as it is. style.css also has the editor's classes there; the kit has only the rules for
the classes in PARTS and FRAME. The documentation serves the folder, at
https://mluttikh.github.io/termloom/design-kit/. varda keeps a copy, and its tests fail when that copy is changed by
hand. kit.json says what is in it, with a checksum of each file; `version` changes when any of them does.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "src" / "termloom" / "templates" / "site" / "static"
KIT = ROOT / "docs" / "design-kit"

# The classes the kit has a look for: docs/contributing/design.md (The design kit) says what each is for.
PARTS = {"muted", "small", "btn", "primary", "ghost", "danger", "input", "badge", "s-approved", "s-draft", "s-deprecated",
         "s-withdrawn", "chip", "card", "icon", "icon-end", "label", "hovercard", "hc-where", "hc-name", "hc-def", "hc-about",
         "hc-note", "explain", "explained"}
FRAME = {"wrap", "top", "top-inner", "brand", "site-switch", "js", "js-only", "search", "search-pop", "results", "r-group",
         "r-name", "r-meta", "r-def", "r-note", "active", "crumbs", "foot", "theme-switch", "theme-toggle", "rail", "rail-head",
         "facts-box"}


def selectors(text: str) -> list[str]:
    """A selector list, or what is in an :is(), split at its own commas."""
    out, depth, start = [], 0, 0
    for i, ch in enumerate(text):
        depth += {"(": 1, ")": -1}.get(ch, 0)
        if ch == "," and depth == 0:
            out.append(text[start:i])
            start = i + 1
    return [x.strip() for x in [*out, text[start:]]]


def kept(selector: str, known: set[str] = PARTS) -> str:
    """The selector with only the kit's classes, or "" when it is about something else."""
    def choose(m: re.Match) -> str:
        mine = [x for x in (kept(x, known) for x in selectors(m.group(1))) if x]
        return "#" if not mine else mine[0] if len(mine) == 1 else f":is({', '.join(mine)})"  # "#": nothing of it

    out = re.sub(r":is\(([^()]*)\)", choose, selector)
    return "" if "#" in out or set(re.findall(r"\.([\w-]+)", out)) - known else out


def rules(css: str, known: set[str]) -> str:
    """The rules in `css` for the classes in `known`, one declaration a line."""
    out = []
    for m in re.finditer(r"(@media[^{}]+)\{((?:[^{}]*\{[^{}]*\})*)\s*\}|([^{}]+)\{([^{}]*)\}", css):
        if m.group(1):
            inside = rules(m.group(2), known)
            if inside:
                out.append(f"{m.group(1).strip()} {{\n{inside}}}\n")
            continue
        mine = [x for x in (kept(x, known) for x in selectors(" ".join(m.group(3).split()))) if x]
        if mine:
            says = [d.strip() for d in m.group(4).split(";") if d.strip()]
            out.append(", ".join(mine) + " {\n" + "".join(f"  {' '.join(d.split())};\n" for d in says) + "}\n")
    return "".join(out)


def looks(css: str) -> tuple[str, str]:
    """parts.css and frame.css, from the top of style.css."""
    top, frame = css[:css.index("\n/* header */\n")].split("\n/* == The frame", 1)
    plain = [re.sub(r"/\*.*?\*/", "", x, flags=re.DOTALL) for x in (top, "/*" + frame)]
    made = "   Made by termloom's scripts/design_kit.py: don't edit. It uses the tokens in tokens.css. */\n"
    return ("/* The parts of termloom's design kit: buttons, inputs, badges, chips, cards, icons and hover cards.\n" + made
            + rules(plain[0], PARTS),
            "/* The frame of termloom's design kit: the top bar, the switch between Vocabulary and Data, the search, where you\n"
            "   are, the fact box, On this page, the theme and the footer. Load it after parts.css.\n" + made
            + rules(plain[1], PARTS | FRAME))


def theme() -> str:
    """The theme's script: what a page's head runs before it is drawn, and what makes the two controls work."""
    from termloom.publishing.article_site import INLINE_SCRIPT

    app = (STATIC / "app.js").read_text(encoding="utf-8")
    controls = app[app.index("  // ---- theme: "):app.index("  // ---- search ---")].rstrip()
    return ("// Light, dark or as the computer is set. Made by termloom's scripts/design_kit.py: don't edit.\n"
            "// Load it in the head, after the stylesheets. The choice is kept under one name, so on one address\n"
            "// (organisation.github.io) the vocabulary's website and the data's have the same theme.\n"
            f"{INLINE_SCRIPT}\naddEventListener(\"DOMContentLoaded\", () => {{\n{controls}\n}});\n")


def icons() -> str:
    from termloom.publishing.site_html import STATUS_ICONS
    from termloom.publishing.site_html import icons as drawn

    source = (ROOT / "src/termloom/editor/icons.js").read_text(encoding="utf-8")
    comment = [line.removeprefix("//").strip() for line in source.splitlines() if line.startswith("//")]
    return json.dumps({
        "about": "The inside of each icon's <svg>, 24 by 24, drawn with a stroke of 1.75 in the colour of the text; and "
                 "the icon beside each status.",
        "from": comment[0], "licence": "\n".join(comment[3:]).strip(),
        "statuses": STATUS_ICONS, "icons": drawn()}, indent=1, ensure_ascii=False) + "\n"


def build() -> dict[str, str]:
    """Each file of the kit, by name."""
    parts, frame = looks((STATIC / "style.css").read_text(encoding="utf-8"))
    files = {"tokens.css": (STATIC / "tokens.css").read_text(encoding="utf-8"),
             "parts.css": parts, "frame.css": frame, "theme.js": theme(),
             "icons.json": icons(),
             "github.js": (ROOT / "src/termloom/editor/github.js").read_text(encoding="utf-8")}
    sums = {name: hashlib.sha256(text.encode()).hexdigest() for name, text in sorted(files.items())}
    version = hashlib.sha256("".join(sums.values()).encode()).hexdigest()[:12]
    return {**files, "kit.json": json.dumps({"name": "termloom design kit", "version": version, "files": sums}, indent=1) + "\n"}


def main() -> int:
    files = build()
    stale = [name for name, text in files.items()
             if not (KIT / name).is_file() or (KIT / name).read_text(encoding="utf-8") != text]
    if "--check" in sys.argv:
        if stale:
            print(f"docs/design-kit is out of date ({', '.join(stale)}): run python scripts/design_kit.py")
        return 1 if stale else 0
    KIT.mkdir(parents=True, exist_ok=True)
    for name in stale:
        (KIT / name).write_text(files[name], encoding="utf-8")
    print(f"wrote docs/design-kit ({', '.join(stale)})" if stale else "docs/design-kit is up to date")
    return 0


if __name__ == "__main__":
    sys.exit(main())
