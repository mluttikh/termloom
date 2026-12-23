"""termloom vault: the articles folder as an Obsidian vault (design: reports/Articles design.html, part 5).

Obsidian resolves [[links]] to files. termloom resolves [[euro-pallet]] to a term, which has no file in the articles
folder, so Obsidian would show it as a link to nothing and offer to make a note of it. `termloom vault` writes a card
per term in <articles>/_terms/<id>.md: its names as Obsidian's aliases, its definition, and its broader and related
terms as [[links]]. Obsidian then opens [[euro-pallet]], completes the terms' names as you type and draws the
vocabulary in its graph. termloom never reads the cards (names that start with _ are reserved), they are made again
each time, and Git ignores them: they are a view of the vocabulary, which stays the authority.

It also adds what Obsidian keeps for one person (.obsidian/workspace*.json) to .gitignore, and, in a folder that
has no Obsidian settings yet, the settings that fit termloom: wikilinks, new pictures in assets/ next to the
article, properties shown.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

from rdflib import Literal, URIRef
from rdflib.namespace import DCTERMS, SKOS

from ..files.config import Config
from ..files.project import LoadedProject, is_tombstone, status_of

CARDS = "_terms"
MARK = "termloom: generated"  # in a card's front matter: only such files are replaced or removed
NOTE = "Made by `termloom vault` from the vocabulary: change the term in termloom, not here. This file is made again."
# Obsidian's settings for a new vault (.obsidian/app.json): what termloom reads and writes.
SETTINGS = {"useMarkdownLinks": False, "newLinkFormat": "shortest", "alwaysUpdateLinks": True,
            "attachmentFolderPath": "./assets", "propertiesInDocument": "visible"}
IGNORED = ["**/.obsidian/workspace*.json"]


@dataclass
class VaultResult:
    folder: Path  # the articles folder, which Obsidian opens as a vault
    written: int = 0
    unchanged: int = 0
    removed: list[str] = field(default_factory=list)
    gitignore: list[str] = field(default_factory=list)  # lines added
    settings: Path | None = None  # Obsidian's settings, when written


def _yaml_text(s: str) -> str:
    """A text as the front-matter subset writes it: plain when that reads back the same, else in double quotes."""
    plain = s and s == s.strip() and s[0] not in "-?:,[]{}#&*!|>'\"%@`" and ": " not in s and " #" not in s \
        and s.lower() not in ("true", "false", "null", "yes", "no", "~") and not s.replace(".", "", 1).isdigit()
    return s if plain else json.dumps(s, ensure_ascii=False)


def _texts(graph, node, prop, lang: str) -> list[str]:
    """The texts of a property, the default language first, each once."""
    values = [o for o in graph.objects(node, prop) if isinstance(o, Literal)]
    values.sort(key=lambda o: (o.language != lang, o.language or "", str(o)))
    out = []
    for o in values:
        if str(o) not in out:
            out.append(str(o))
    return out


def card(project: LoadedProject, node: URIRef, ids: dict[URIRef, str], page: str = "") -> str:
    """One term's card: its names as aliases, its definition, its place among the other terms."""
    g, cfg = project.data, project.config
    lang = cfg.default_language
    name = project.label(node)
    aliases = [x for x in [*_texts(g, node, SKOS.prefLabel, lang), *_texts(g, node, SKOS.altLabel, lang)] if x != name]
    link = lambda k: f"[[{ids[k]}|{project.label(k)}]]" if k in ids else project.label(k)  # noqa: E731
    lines = ["---", f"title: {_yaml_text(name)}", "aliases:", *[f"  - {_yaml_text(a)}" for a in [name, *aliases]],
             MARK, "---", f"# {name}", "", f"> {NOTE}", ""]
    definition = (_texts(g, node, SKOS.definition, lang) or [""])[0]
    lines += [definition or "*No definition yet.*", ""]
    status = status_of(g, node)
    facts = []
    if status and status != "approved":
        facts.append(f"Status: {status}")
    replaced = [o for o in g.objects(node, DCTERMS.isReplacedBy) if isinstance(o, URIRef)]
    if replaced:
        facts.append("Use instead: " + ", ".join(link(k) for k in sorted(replaced, key=str)))
    for label, prop in (("A kind of", SKOS.broader), ("Related", SKOS.related)):
        keys = sorted((o for o in g.objects(node, prop) if isinstance(o, URIRef)), key=lambda k: project.label(k).lower())
        if keys:
            facts.append(f"{label}: " + ", ".join(link(k) for k in keys))
    module = next((m for m in cfg.modules if (node, SKOS.inScheme, URIRef(cfg.scheme_iri(m.id))) in g), None)
    if module:
        facts.append(f"Module: {module.title}")
    facts.append(f"Identifier: `{project.curie(node)}`" + (f" · [On the website]({page})" if page else ""))
    lines += [f"- {f}" for f in facts]
    return "\n".join(lines) + "\n"


def _gitignore(root: Path, lines: list[str]) -> list[str]:
    """Adds `lines` to the project's .gitignore (made when there is none); returns those it added."""
    path = root / ".gitignore"
    text = path.read_text(encoding="utf-8") if path.is_file() else ""
    have = {x.strip() for x in text.splitlines()}
    new = [x for x in lines if x not in have]
    if new:
        head = "" if not text or text.endswith("\n") else "\n"
        path.write_text(text + head + "# Obsidian (termloom vault): the term cards, and what Obsidian keeps for one person\n"
                        + "\n".join(new) + "\n", encoding="utf-8")
    return new


def make_vault(config: Config, project: LoadedProject) -> VaultResult:
    """Writes the term cards, removes those of terms that are gone, and adds the .gitignore lines and (in a folder
    without Obsidian settings) the settings. Raises ValueError when the project has no articles folder setting."""
    if not config.articles_path:
        raise ValueError("Articles are switched off (articles.path is empty in ontology.yaml).")
    folder = config.root / config.articles_path
    cards = folder / CARDS
    cards.mkdir(parents=True, exist_ok=True)
    out = VaultResult(folder=folder)
    base = config.base_iri
    terms = [c for c in project.concepts() if str(c).startswith(base) and not is_tombstone(project.data, c)
             and "/" not in str(c)[len(base):] and str(c)[len(base):]]
    ids = {c: str(c)[len(base):] for c in terms}
    pages = {}
    from ..files.config import public_url

    if config.site_url or config.github.enabled:
        from .site import SiteBuilder

        site = public_url(config)
        sb = SiteBuilder(project, config.root / "dist" / "site")  # only its addresses: nothing is written
        pages = {c: f"{site}c/{sb.slugs[c]}.html" for c in terms if c in sb.slugs}
    keep = set()
    for c in terms:
        path = cards / f"{ids[c]}.md"
        keep.add(path.name.lower())
        text = card(project, c, ids, pages.get(c, ""))
        if path.is_file() and path.read_text(encoding="utf-8") == text:
            out.unchanged += 1
            continue
        path.write_text(text, encoding="utf-8")
        out.written += 1
    for path in sorted(cards.glob("*.md")):
        if path.name.lower() in keep:
            continue
        head = path.read_text(encoding="utf-8", errors="replace")[:2000]
        if head.startswith("---\n") and f"\n{MARK}\n" in head:  # a card of a term that is gone; never someone's note
            path.unlink()
            out.removed.append(path.name)
    out.gitignore = _gitignore(config.root, [f"/{config.articles_path.strip('/')}/{CARDS}/", *IGNORED])
    if not (folder / ".obsidian").exists() and not (config.root / ".obsidian").exists():
        out.settings = folder / ".obsidian" / "app.json"
        out.settings.parent.mkdir()
        out.settings.write_text(json.dumps(SETTINGS, indent=2) + "\n", encoding="utf-8")
    return out
