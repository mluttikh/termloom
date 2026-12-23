"""The notes of a GitHub release, from the changelog: what the publish workflow puts on the release page.

    python scripts/release_notes.py 0.2.0 > notes.md

The notes are the version's summary (the paragraphs under its heading in docs/changelog.md), the names
of what it adds and changes, how to install it, and links. Write the summary in the changelog, in the
release's pull request: it is what people read on GitHub.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = "https://mluttikh.github.io/termloom/"
DEMO = "https://mluttikh.github.io/acme-logistics-demo/"
DEMO_REPO = "https://github.com/mluttikh/acme-logistics-demo"


class NotesError(Exception):
    pass


def section(changelog: str, version: str) -> str:
    """The changelog's part for `version`: from its heading to the next version's."""
    m = re.search(rf"^## {re.escape(version)} \(\d{{4}}-\d{{2}}-\d{{2}}\)\n(.*?)(?=^## |\Z)", changelog, re.MULTILINE | re.DOTALL)
    if not m:
        raise NotesError(f"docs/changelog.md has no heading '## {version} (date)': move the Unreleased part under "
                         "one before tagging.")
    return m.group(1)


def notes(changelog: str, version: str) -> str:
    part = section(changelog, version)
    summary, _, rest = part.partition("\n### ")
    rest = "### " + rest if rest else ""
    out = [summary.strip()] if summary.strip() else []
    # Per subsection (Added, Changed, ...): the bold names of its items, or its first words.
    for head, body in re.findall(r"^### ([^\n]+)\n(.*?)(?=^### |\Z)", rest, re.MULTILINE | re.DOTALL):
        items = []
        for item in re.findall(r"^- (.+?)(?=^- |^\S|\Z)", body, re.MULTILINE | re.DOTALL):
            name = re.match(r"\*\*(.+?)\.?\*\*", item)
            words = item.split()
            items.append(name.group(1).rstrip(".,") if name else " ".join(words).rstrip(".") if len(words) <= 15
                         else " ".join(words[:12]).rstrip(".,;:") + " …")
        if items:
            text = "; ".join(items)
            out.append(f"**{head.strip()}:** {text}" + ("" if text.endswith("…") else "."))
    out.append("```bash\npip install --upgrade termloom    # or: uv tool upgrade termloom\ntermloom upgrade                  # in each project: its workflows and website\n```")
    out.append("\n".join([f"- Everything in this release: {DOCS}changelog/", f"- Documentation: {DOCS}",
                          f"- Demo: [website]({DEMO}), [repository]({DEMO_REPO})"]))
    # The changelog's links are relative to the documentation (guides/x.md#y); on GitHub they need the site.
    return re.sub(r"\]\((?!https?:|#)([^)#\s]+?)\.md(#[^)\s]*)?\)", lambda m: f"]({DOCS}{m.group(1)}/{m.group(2) or ''})",
                  "\n\n".join(out)) + "\n"


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__.strip().splitlines()[2].strip(), file=sys.stderr)
        return 2
    try:
        print(notes((ROOT / "docs" / "changelog.md").read_text(encoding="utf-8"), argv[0].removeprefix("v")), end="")
    except NotesError as e:
        print(e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
