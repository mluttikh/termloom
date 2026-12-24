"""The design kit: termloom's colours, shared parts and icons as a folder another tool can copy, so its pages look the same.

    python scripts/tokens.py              # writes the tokens, and then this kit
    python scripts/design_kit.py          # writes only the kit, after a change to style.css or the icons
    python scripts/design_kit.py --check  # fail when docs/design-kit/ is not what the sources make

It is made from what termloom's own pages use, so it can't say anything else: tokens.css as it is, parts.css from the
top of style.css (down to its "header"), and the icons. style.css also has the editor's classes there; parts.css has
only the rules for the classes in PARTS. The documentation serves the folder, at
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

# The classes the kit has a look for: docs/contributing (The design kit) says what each is for.
PARTS = {"muted", "small", "btn", "primary", "ghost", "danger", "input", "badge", "s-approved", "s-draft", "s-deprecated",
         "s-withdrawn", "chip", "card", "icon", "icon-end", "label", "hovercard", "hc-where", "hc-name", "hc-def", "hc-about",
         "hc-note"}


def selectors(text: str) -> list[str]:
    """A selector list, or what is in an :is(), split at its own commas."""
    out, depth, start = [], 0, 0
    for i, ch in enumerate(text):
        depth += {"(": 1, ")": -1}.get(ch, 0)
        if ch == "," and depth == 0:
            out.append(text[start:i])
            start = i + 1
    return [x.strip() for x in [*out, text[start:]]]


def kept(selector: str) -> str:
    """The selector with only the kit's classes, or "" when it is about something else."""
    def choose(m: re.Match) -> str:
        mine = [x for x in map(kept, selectors(m.group(1))) if x]
        return "#" if not mine else mine[0] if len(mine) == 1 else f":is({', '.join(mine)})"  # "#": nothing of it

    out = re.sub(r":is\(([^()]*)\)", choose, selector)
    return "" if "#" in out or set(re.findall(r"\.([\w-]+)", out)) - PARTS else out


def parts(css: str) -> str:
    """The kit's rules, from the top of style.css."""
    css = css[:css.index("\n/* header */\n")]
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)
    out = []
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        mine = [x for x in map(kept, selectors(" ".join(m.group(1).split()))) if x]
        if mine:
            says = [d.strip() for d in m.group(2).split(";") if d.strip()]
            out.append(", ".join(mine) + " {\n" + "".join(f"  {' '.join(d.split())};\n" for d in says) + "}\n")
    return ("/* The parts of termloom's design kit: buttons, inputs, badges, chips, cards, icons and hover cards.\n"
            "   Made by termloom's scripts/design_kit.py: don't edit. It uses the tokens in tokens.css. */\n" + "".join(out))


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
    files = {"tokens.css": (STATIC / "tokens.css").read_text(encoding="utf-8"),
             "parts.css": parts((STATIC / "style.css").read_text(encoding="utf-8")),
             "icons.json": icons()}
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
