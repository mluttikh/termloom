"""What another version of an ontology that the project uses read-only (external/) means for the project, in words: what is gone,
retired, renamed or described differently there, and which of the project's own things refer to it. Worked out by the editor's
code (editor/outside.js), so that the Review room says the same."""

from __future__ import annotations

from ..files.config import Config
from ..files.project import LoadedProject
from ..model import engine

SHOWN = 30


def compare(before: LoadedProject, head: LoadedProject) -> list[dict]:
    """What is different between the outside ontologies of two versions of the project, for what `head` uses of them."""
    texts = [{p.config.rel(f): text for f, text in p.external_texts.items()} for p in (before, head)]
    return changed(head, before.config, texts[0], head.config, texts[1]) if texts[0] != texts[1] else []


def changed(project: LoadedProject, old: Config, before: dict[str, str], new: Config, after: dict[str, str]) -> list[dict]:
    """The same for the texts ({external/cco.ttl: Turtle}) and settings of the two versions. See outsideChanges in outside.js."""
    entries = [[{"prefix": e.prefix, "namespace": e.namespace, "title": e.title, "version": e.version, "file": e.file} for e in c.external]
               for c in (old, new)]
    m = engine.module("outside")
    try:
        return m.call("outsideInWords", {
            "before": before, "after": after, "was": entries[0], "now": entries[1], "prefixes": project.prefixes,
            "files": {project.config.rel(p): t for p, t in project.texts.items()}, "lang": project.config.default_language})
    finally:
        m.release()


def render(changes: list[dict], markdown: bool = False) -> str:
    """For the terminal, or as a section of a pull request's comment. "" when there are none."""
    strong, mark = (lambda s: f"**{s}**" if markdown else s), "❗ " if markdown else ""
    lines = ["### Other ontologies that this project uses", ""] if markdown and changes else []
    for c in changes:
        was, now, touched = c["before"], c["after"], c["touched"]
        versions = "" if was == now else f" {was} → {now or '?'}" if was else f" {now}"
        lines.append(f"{strong(c['title'] + versions)}: {c['counted']}.")
        if not touched:
            lines += ["Nothing that this project uses of it is different.", ""]
            continue
        lines += [f"What this project uses, and is different ({len(touched)}):", ""]
        for t in touched[:SHOWN]:
            lines.append(f"- {mark if t['level'] != 'other' else ''}{strong(t['name'])} ({t['curie']}) {t['text']}")
            if t["texts"]:
                quote = "> " if markdown else ""
                lines += [f"  {quote}Before: {t['texts'][0]}", *(["  >"] if markdown else []), f"  {quote}Now: {t['texts'][1]}"]
        if len(touched) > SHOWN:
            lines.append(f"- And {len(touched) - SHOWN} more.")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n" if changes else ""
