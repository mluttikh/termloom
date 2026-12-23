"""Which pages a pull request's preview has: those its changes affect. The links to every other page go to the
website, which is at ../../ (a preview is published in preview/pr-<number>/), so a preview stays small however big
the vocabulary is. The pages that aren't about one entity (modules, search, map, articles, downloads) are all there."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

from ..files.config import CONFIG_FILE, Config

EXTS = ("html", "json", "ttl", "jsonld", "md")  # an entity's page, and the same for machines beside it
WEBSITE = "../../"  # from a preview's folder to the website's
TEXTS = {".html", ".js", ".json", ".md", ".txt", ".svg"}
_PATH = r"([a-z]/[\w%~.-]+\.(?:html|jsonld|json|ttl|md))"


@dataclass
class Preview:
    """A site built for a proposed change (pull request) instead of the official version."""

    number: str  # pull-request number, or "" for a local preview
    items: list  # diff.SubjectChange
    official_url: str = ""  # address of the official site
    discussion_url: str = ""  # where to comment on the proposal
    before: dict = field(default_factory=dict)  # changed files as they were: {path: text, or None if new}
    articles: list = field(default_factory=list)  # the paths of the articles it adds, changes or deletes
    changed: list | None = field(default_factory=list)  # every file of the project it changes; None: not known
    articles_before: dict = field(default_factory=dict)  # those articles as they were: {path: text}
    partial: bool = False  # only the pages it affects, with links to the website for the rest (preview.py)
    own_mermaid: bool = False  # the project's own Mermaid file (articles.mermaid) is as in the official version

    @property
    def by_subject(self) -> dict:
        return {str(i.subject): i for i in self.items if i.subject}

    @property
    def title(self) -> str:
        return f"proposal #{self.number}" if self.number else "proposed changes"


def every_page_because(config: Config, changed: list[str]) -> str:
    """The changed file (relative to the project) that may change every page, so that a preview has them all; ""
    when the changes stay with the entities they are about. A file that isn't known here counts as one."""
    from ..files.questions import QUESTIONS_DIR
    from ..model.patterns import PATTERNS_DIR
    from ..model.provenance import PROV_DIR

    modules = tuple(m.path.strip("/") + "/" for m in config.modules)
    own = tuple(f"{d.strip('/')}/" for d in (config.articles_path, PATTERNS_DIR, QUESTIONS_DIR, ".github") if d)
    shapes = tuple(s.strip("/") for s in config.shapes)
    for path in changed:
        if path == CONFIG_FILE or path.startswith(shapes or ("\0",)):
            return path
        if (path.startswith(modules) and path.endswith(".ttl")) or path.startswith(own):
            continue
        if path.startswith(PROV_DIR + "/"):  # what AI drafted: marked on the pages of that file's entities
            continue
        if "/" not in path:  # README.md, .gitignore
            continue
        return path
    return ""


def affected(site, state: dict, deps: dict, items: dict) -> set:
    """The entities (of `items`) whose page the proposal may change, as site_cache.affected says it for a build on
    the last one: here the last build is the version the proposal changes, of which only its files are known."""
    from rdflib import Graph, URIRef

    from ..model.provenance import PROV_DIR

    preview, new = site.preview, state
    old = {"files": dict(new["files"]), "subjects": dict(new["subjects"]), "mentions": dict(new["mentions"]),
           "urls": new["urls"], "deps": deps}
    for path, text in preview.before.items():
        old["files"][path] = "before"
        old["subjects"][path] = old["mentions"][path] = []
        if text:
            g = Graph().parse(data=text, format="turtle")
            old["subjects"][path] = [str(s) for s in set(g.subjects()) if isinstance(s, URIRef)]
            old["mentions"][path] = [str(x) for x in {x for t in g for x in t} if isinstance(x, URIRef)]
    names = {}  # what an article's text calls a term
    if preview.articles:
        for k, v in items.items():
            names.setdefault(Path(v.url).stem.casefold(), str(k))
            names.setdefault(v.label.casefold(), str(k))
    for path, text in preview.articles_before.items():
        words = re.findall(r"\[\[([^\]|#]+)", text) + re.findall(r"[\w][\w -]*", text.split("\n---", 1)[0])
        old["files"][path] = "before"
        old["mentions"][path] = [names[w] for x in words if (w := x.strip().casefold()) in names]
        old["subjects"].setdefault(path, [])
    for path in preview.changed or []:
        if path.startswith(PROV_DIR + "/"):
            old["files"][str(Path(path).relative_to(PROV_DIR).with_suffix(".ttl").as_posix())] = "before"
    from .site_cache import affected as affected_since

    return affected_since(site, old, new, items)


def trim(out: Path, urls: list[str], address: str) -> int:
    """Delete the pages `urls` (and what is beside them) from the site in `out`, and send every link to them to the
    website. `address`: the preview's own, as in texts for machines. Returns how many pages went."""
    gone = set()
    for url in urls:
        for ext in EXTS:
            path = f"{url[:-len('.html')]}.{ext}"
            if (out / path).is_file():
                (out / path).unlink()
                gone.add(path)
    if not gone:
        return 0
    website = re.sub(r"preview/pr-[^/]+/$", "", address)
    link = re.compile(rf"(?<![\w./%-])({re.escape(address)}|(?:\.\./)*){_PATH}" if address else rf"(?<![\w./%-])((?:\.\./)*){_PATH}")

    def elsewhere(m: re.Match) -> str:
        if m[2] not in gone:
            return m[0]
        return (website if address and m[1] == address else m[1] + WEBSITE) + m[2]

    for f in out.rglob("*"):
        if f.suffix in TEXTS and f.is_file() and f.relative_to(out).parts[0] != "assets":
            text = f.read_text(encoding="utf-8")
            new = link.sub(elsewhere, text)
            if new != text:
                f.write_text(new, encoding="utf-8")
    return len(urls)
