"""Static website generator: browse the ontology and give feedback, no server needed."""

from __future__ import annotations

import csv
import difflib
import functools
import hashlib
import html
import io
import json
import re
import shutil
import subprocess
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import quote, urlencode

from jinja2 import Environment, PackageLoader, select_autoescape
from markupsafe import Markup
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import OWL, RDF, RDFS, SKOS
from rdflib.term import Node

from .. import PACKAGE, __version__
from ..files.config import CONFIG_FILE, STAGE_HELP, STAGES, Config, Module
from ..files.history import contributors, project_history
from ..files.project import SITE_MARKER, LoadedProject, is_tombstone, status_of
from ..files.turtle import serialize, to_jsonld
from ..model.codes import codes_of
from ..model.guidance import to_html as guidance_html
from ..services.packs import SERVED, essentials
from .article_site import INLINE_SCRIPT, SPECULATION_RULES


@functools.cache
def _icons() -> dict[str, str]:
    """The icons the editor draws (editor/icons.js, written by scripts/vendor_js.py): the inside of each SVG."""
    text = (PACKAGE / "editor" / "icons.js").read_text(encoding="utf-8")
    found = re.search(r"^export const ICONS = (\{.*\});$", text, re.MULTILINE)
    assert found  # scripts/vendor_js.py writes it so
    return json.loads(found.group(1))


# The icon beside a status, as on the pages page.js draws (STATUS_ICONS there).
STATUS_ICONS = {"approved": "circle-check", "draft": "circle-dashed", "deprecated": "archive", "withdrawn": "ban"}


def icon(name: str, end: bool = False) -> Markup:
    """An icon for the website's templates, drawn as the editor draws it (iconSvg in icons.js): beside words,
    hidden from screen readers."""
    cls = "icon icon-end" if end else "icon"
    return Markup(f'<svg class="{cls}" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" '
                  f'stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" '
                  f'focusable="false">{_icons()[name]}</svg>')


@dataclass
class Ref:
    label: str
    url: str
    iri: str
    definition: str = ""
    status: str = ""


@dataclass
class ConceptView:
    """A term, for the pages that list terms (modules, review campaigns, search) and for its feedback links.
    Its own page is the editor's entity page (editor/page.js), rendered by `entity_pages`."""

    iri: str
    curie: str
    slug: str
    label: str
    module: Module | None
    definition: str = ""
    labels: dict[str, str] = field(default_factory=dict)
    synonyms: dict[str, list[str]] = field(default_factory=dict)
    search_names: dict[str, list[str]] = field(default_factory=dict)  # skos:hiddenLabel: searched, never shown
    example: str = ""
    broader: list[Ref] = field(default_factory=list)
    narrower: list[Ref] = field(default_factory=list)
    related: list[Ref] = field(default_factory=list)
    status: str = ""
    path: list[Ref] = field(default_factory=list)
    file: str = ""
    kind = "term"

    @property
    def url(self) -> str:
        return f"c/{self.slug}.html"


WHAT = {"term": "term", "group": "group", "class": "class", "individual": "individual"}  # what a page calls its item; else "property"
KIND_NAMES = {"class": "Class", "object": "Relationship (object property)", "datatype": "Value (datatype property)",
              "annotation": "Annotation property", "property": "Property", "individual": "Individual"}


@dataclass
class OntoView:
    """A class, property or individual, for the module pages, search and its feedback links. Its own page is
    the editor's entity page (editor/page.js), rendered by `entity_pages`."""

    iri: str
    curie: str
    slug: str
    label: str
    kind: str  # class, object, datatype, annotation, property, individual
    module: Module | None
    definition: str = ""
    labels: dict[str, str] = field(default_factory=dict)
    status: str = ""
    domain: list[Markup] = field(default_factory=list)  # a property's, in words (the module page's list)
    range: list[Markup] = field(default_factory=list)
    types: list[Ref] = field(default_factory=list)  # an individual's classes
    file: str = ""

    @property
    def url(self) -> str:
        return f"{'i' if self.kind == 'individual' else 'o'}/{self.slug}.html"

    @property
    def kind_name(self) -> str:
        return KIND_NAMES.get(self.kind, "Property")

    @property
    def is_class(self) -> bool:
        return self.kind == "class"


@dataclass
class GroupView:
    """A group of terms (skos:Collection, groups.py), for the module and home pages, search and its feedback links.
    Its own page is the editor's entity page (editor/page.js), rendered by `entity_pages`."""

    iri: str
    curie: str
    slug: str
    label: str
    module: Module | None
    definition: str = ""
    labels: dict[str, str] = field(default_factory=dict)
    ordered: bool = False
    count: int = 0  # members
    status: str = ""
    file: str = ""
    kind = "group"

    @property
    def url(self) -> str:
        return f"g/{self.slug}.html"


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


def picture_views(cfg) -> list[dict]:
    """The saved views that are pictures (of connections, or a map), for the website: [{name, title,
    description, connections or map}], by title. Table views are the editor's; unreadable files are left
    out (termloom validate says why)."""
    from ..files.views import ViewError, check, read_views

    out = []
    for path, text in read_views(cfg).items():
        try:
            view = check(text)
        except ViewError:
            continue
        if "connections" in view or "map" in view:
            out.append({"name": path.split("/")[-1][:-len(".json")], **view})
    return sorted(out, key=lambda v: v["title"].lower())


@dataclass
class TreeNode:
    ref: Ref
    children: list[TreeNode]


def answered_questions(results: list) -> list:
    """The questions a module answers (its competency questions that pass), the first ones for newcomers
    (onboarding) first, for "Questions this module answers" on its page."""
    passed = [r for r in results if r.status == "pass"]
    return sorted(passed, key=lambda r: not r.onboarding)


def badge(label: str, score: float | None, minimum: float | None = None) -> str:
    """A badge (as shields.io draws them) with a score: green from 90%, yellow from 70%, else red; red too
    below the project's minimum."""
    value = "–" if score is None else f"{round(score * 100)}%"
    pct = None if score is None else score * 100
    colour = ("#9f9f9f" if pct is None else "#e05d44" if minimum is not None and pct < minimum
              else "#4c1" if pct >= 90 else "#dfb317" if pct >= 70 else "#e05d44")
    a, b = 6 * len(label) + 12, 7 * len(value) + 12
    w = a + b
    text = html.escape(f"{label}: {value}")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="20" role="img" aria-label="{text}">'
            f"<title>{text}</title>"
            f'<rect width="{a}" height="20" fill="#555"/><rect x="{a}" width="{b}" height="20" fill="{colour}"/>'
            f'<g fill="#fff" text-anchor="middle" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11">'
            f'<text x="{a / 2}" y="14">{html.escape(label)}</text><text x="{a + b / 2}" y="14">{value}</text></g></svg>\n')


# Where a term page's "In the data" goes (under Using this term): the page engine leaves this mark, and
# entity.html puts the section there.
IN_DATA = "<!--in-data-->"

NAV_PAGES = {"map.html": "map", "network.html": "network", "views.html": "pictures", "views": "pictures",
             "data": "data", "reviews.html": "reviews", "r": "reviews", "terms.html": "terms", "recent.html": "changes",
             "changes.html": "changes"}
EXPLORE = ("map", "network", "pictures", "data")  # the menu items under Explore
RECENT = 60  # the changes on the Changes page


def nav_current(target: str, ctx: dict) -> str:
    """The menu item of the page at `target` (marked in the menu): "m:<module>" for a module's pages and its
    terms', or a page's key (map, network, pictures, data, reviews), or ""."""
    if target.startswith("m/"):  # m/<id>.html, and m/<id>/progress.html
        return "m:" + target[2:].split("/")[0].removesuffix(".html")
    if target.startswith("a/"):  # the articles and their index
        return "articles"
    module = getattr(ctx.get("c"), "module", None) or ctx.get("module")
    if module is not None and getattr(module, "id", None):
        return f"m:{module.id}"
    return NAV_PAGES.get(target.split("/")[0], "")


class SiteBuilder:
    def __init__(self, project: LoadedProject, out: Path, preview: Preview | None = None, cache: Path | None = None):
        """`cache`: a folder to keep a record of the build in (not `out`, which is published), so that the next
        build into `out` renders only the pages that changed."""
        self.p = project
        self.cache = cache
        self.rendered = 0  # entity pages rendered by the last build (all, or those that changed)
        self.preview = preview
        self.left_out = 0  # entity pages a preview doesn't have (preview.py)
        self.cfg: Config = project.config
        self.out = out
        self.g = project.data
        self.lang = self.cfg.default_language
        self.concepts = project.concepts()
        from ..model.ontology import classes, properties

        self.classes = classes(self.cfg, self.g)
        self.properties = properties(self.cfg, self.g)
        self.onto_slugs = {r: str(r)[len(self.cfg.ontology_ns):] for r in self.classes + self.properties}
        from ..model.ontology import individual_id, individuals

        self.individuals = [i for i in individuals(self.cfg, self.g) if i not in self.onto_slugs]
        self.ind_slugs = {i: individual_id(self.cfg, i) for i in self.individuals}
        self.slugs = self._make_slugs()
        from ..model.groups import groups as read_groups

        concepts = set(self.concepts)
        self.groups = [x for x in read_groups(self.g, self.lang) if x.iri not in concepts]  # a group that is a term too: an error
        self.group_slugs = {x.iri: self._slug(x.iri) for x in self.groups}
        self.narrower = self._narrower_index()
        self.version = _git_version(self.cfg.root)
        self.ontology_pages = 0
        self.env = Environment(
            loader=PackageLoader("termloom", "templates/site"),
            autoescape=select_autoescape(["html"]),
            trim_blocks=True,
            lstrip_blocks=True,
        )
        names: dict = self.env.globals
        names.update({"inline_script": Markup(INLINE_SCRIPT), "speculation_rules": Markup(SPECULATION_RULES),
                      "icon": icon, "status_icons": STATUS_ICONS})
        self.env.filters["change_html"] = change_html
        self.env.filters["isoday"] = _day
        self.env.filters["contributors"] = contributors
        self.history: dict = {}  # file -> [Change], read once in build()
        self.env.filters["day"] = lambda d, year=True: f"{d.day} {d:%B}" + (f" {d.year}" if year else "")
        from ..model.campaigns import load_campaigns

        # Review campaigns aren't shown in previews of pull requests: verdicts belong to the official site.
        self.campaigns = [] if preview else load_campaigns(project)[0]
        self.pictures = picture_views(project.config)
        from .data_site import DataSite

        self.datasite = DataSite(self)  # the data that uses the vocabulary, as much as each source publishes
        from .article_site import ArticleSite

        self.articles = ArticleSite(self, load=False)  # read by build(): Markdown pages about the terms
        self.reviews_of: dict[URIRef, list] = {}
        for c in self.campaigns:
            if c.active():
                for t in c.terms:
                    self.reviews_of.setdefault(t, []).append(c)

    # -- indexes ---------------------------------------------------------------
    def _make_slugs(self) -> dict[URIRef, str]:
        return {c: self._slug(c) for c in self.concepts}

    def _slug(self, node) -> str:
        """A page's file name: its id under the base IRI, or a hash for one that can't be a file name."""
        s, base = str(node), self.cfg.base_iri
        local = s[len(base):] if s.startswith(base) else ""
        return local if re.fullmatch(r"[A-Za-z0-9_\-.]+", local or "") else hashlib.sha1(s.encode()).hexdigest()[:12]

    def _narrower_index(self) -> dict[Node, set[Node]]:
        idx: dict[Node, set[Node]] = {}
        for c, b in self.g.subject_objects(SKOS.broader):
            idx.setdefault(b, set()).add(c)
        for b, c in self.g.subject_objects(SKOS.narrower):
            idx.setdefault(b, set()).add(c)
        return idx

    def ref(self, node, root: str) -> Ref:
        if node in self.ind_slugs:
            return Ref(label=self.onto_label(node), url=root + f"i/{self.ind_slugs[node]}.html", iri=str(node),
                       definition=self._text(node, SKOS.definition) or self._text(node, RDFS.comment),
                       status=status_of(self.g, node))
        if node in self.onto_slugs:
            return Ref(label=self.onto_label(node), url=root + f"o/{self.onto_slugs[node]}.html", iri=str(node),
                       definition=self._text(node, SKOS.definition) or self._text(node, RDFS.comment),
                       status=status_of(self.g, node))
        if node in self.group_slugs:
            return Ref(label=self.p.label(node), url=root + f"g/{self.group_slugs[node]}.html", iri=str(node),
                       definition=self._text(node, SKOS.definition))
        if node in self.slugs:
            return Ref(
                label=self.p.label(node),
                url=root + f"c/{self.slugs[node]}.html",
                iri=str(node),
                definition=self._text(node, SKOS.definition),
                status=status_of(self.g, node),
            )
        definition = ""
        if isinstance(node, URIRef) and self.cfg.external_for(str(node)):  # an external ontology's class: its comment
            texts = [o for p in (SKOS.definition, RDFS.comment) for o in self.p.external.objects(node, p) if isinstance(o, Literal)]
            definition = next((str(o) for o in texts if o.language in (self.lang, None)), "")[:300]
        return Ref(label=self.p.label(node), url=str(node), iri=str(node), definition=definition)

    def _text(self, node, prop, lang: str | None = None) -> str:
        lang = lang or self.lang
        values = [o for o in self.g.objects(node, prop) if isinstance(o, Literal)]
        for v in values:
            if v.language == lang:
                return str(v)
        for v in values:
            if not v.language:
                return str(v)
        return str(values[0]) if values else ""

    def module_of(self, c) -> Module | None:
        schemes = {str(s) for s in self.g.objects(c, SKOS.inScheme)}
        for m in self.cfg.modules:
            if self.cfg.scheme_iri(m.id) in schemes:
                return m
        return None

    def sort_refs(self, refs: list[Ref]) -> list[Ref]:
        return sorted(refs, key=lambda r: r.label.lower())

    def broader_names(self, c) -> list[str]:
        """The names above a term, top first, along its first broader terms (as first_path), for the search."""
        names, node, seen = [], c, set()
        while True:
            parents = sorted(self.g.objects(node, SKOS.broader), key=lambda x: self.p.label(x).lower())
            if not parents or parents[0] in seen:
                break
            node = parents[0]
            seen.add(node)
            names.insert(0, self.p.label(node))
        return names

    def first_path(self, c, root: str) -> list[Ref]:
        path, node, seen = [], c, set()
        while True:
            parents = sorted(self.g.objects(node, SKOS.broader), key=lambda x: self.p.label(x).lower())
            if not parents or parents[0] in seen:
                break
            node = parents[0]
            seen.add(node)
            path.insert(0, self.ref(node, root))
        return path

    def view(self, c: URIRef) -> ConceptView:
        root = "../"
        labels = {}
        for lit in self.g.objects(c, SKOS.prefLabel):
            if isinstance(lit, Literal):
                labels[lit.language or ""] = str(lit)
        synonyms: dict[str, list[str]] = {}
        search_names: dict[str, list[str]] = {}
        for prop, into in ((SKOS.altLabel, synonyms), (SKOS.hiddenLabel, search_names)):
            for lit in self.g.objects(c, prop):
                if isinstance(lit, Literal):
                    into.setdefault(lit.language or "", []).append(str(lit))
            for v in into.values():
                v.sort(key=str.lower)
        file = self.p.file_of(c)
        return ConceptView(
            iri=str(c),
            curie=self.p.curie(c),
            slug=self.slugs[c],
            label=self.p.label(c),
            module=self.module_of(c),
            definition=self._text(c, SKOS.definition),
            labels=labels,
            synonyms=synonyms,
            search_names=search_names,
            example=self._text(c, SKOS.example),
            broader=self.sort_refs([self.ref(b, root) for b in self.g.objects(c, SKOS.broader)]),
            narrower=self.sort_refs([self.ref(n, root) for n in self.narrower.get(c, set())]),
            related=self.sort_refs([self.ref(r, root) for r in set(self.g.objects(c, SKOS.related)) | set(self.g.subjects(SKOS.related, c))]),
            status=status_of(self.g, c),
            file=str(file.relative_to(self.cfg.root)) if file else "",
        )

    def group_view(self, x) -> GroupView:
        file = self.p.file_of(x.iri)
        return GroupView(
            iri=str(x.iri), curie=self.p.curie(x.iri), slug=self.group_slugs[x.iri], label=self.p.label(x.iri),
            module=self.cfg.module_for_path(file) if file else None, definition=x.definition, labels=x.labels,
            ordered=x.ordered, count=len(x.members), status=status_of(self.g, x.iri),
            file=str(file.relative_to(self.cfg.root)) if file else "")

    def group_record(self, x, full: bool = True) -> dict:
        """A group as data, for api/groups.json (`full`: each member with its identifier, name, kind, module and
        status) and the digest (members as IRIs). Members are in the group's order, or sorted by IRI."""
        from .digest import _texts

        file = self.p.file_of(x.iri)
        module = self.cfg.module_for_path(file) if file else None
        out: dict = {"iri": str(x.iri), "id": self.group_slugs[x.iri]}
        if module:
            out["module"] = module.id
        out["name"] = _texts(self.g, x.iri, SKOS.prefLabel) or {self.cfg.default_language: self.p.label(x.iri)}
        definition = _texts(self.g, x.iri, SKOS.definition)
        if definition:
            out["definition"] = definition
        status = status_of(self.g, x.iri)
        if status:
            out["status"] = status
        out["ordered"] = x.ordered
        if not full:
            out["members"] = [str(m) for m in x.members]
        else:
            out["members"] = []
            for m in x.members:
                kind = "term" if m in self.slugs else "group" if m in self.group_slugs else ""
                if not kind:
                    continue  # not of this vocabulary: the checks say so
                e = {"iri": str(m), "id": self.slugs[m] if kind == "term" else self.group_slugs[m], "kind": kind,
                     "name": self.p.label(m)}
                where = self.module_of(m) if kind == "term" else None
                if where:
                    e["module"] = where.id
                if s := status_of(self.g, m):
                    e["status"] = s
                out["members"].append(e)
        out["page"] = f"g/{self.group_slugs[x.iri]}.html"
        return out

    # -- the ontology: classes and properties ------------------------------------
    def onto_label(self, node) -> str:
        from ..model.ontology import label

        return label(self.g, node, self.lang)

    def in_words(self, node, root: str) -> Markup:
        """A class expression (or a named class or datatype) in words, with links to the classes."""
        from ..model.ontology import describe

        refs: list[Ref] = []

        from ..model.ontology import DATATYPE_NAMES

        def name(n) -> str:
            if n in DATATYPE_NAMES or not isinstance(n, URIRef):
                refs.append(Ref(DATATYPE_NAMES.get(n, str(n)), "", ""))
            else:
                refs.append(self.ref(n, root))
            return f"\x00{len(refs) - 1}\x00"

        text = html.escape(describe(self.g, node, self.lang, name=name))
        for i, r in enumerate(refs):
            label = html.escape(r.label)
            link = f'<a href="{html.escape(r.url)}" title="{html.escape(r.definition)}">{label}</a>' if r.url else label
            text = text.replace(f"\x00{i}\x00", link)
        return Markup(text)

    def onto_view(self, s: URIRef) -> OntoView:
        from ..model.ontology import is_class, module_of, property_kind, types_of

        root, g = "../", self.g
        kind = "individual" if s in self.ind_slugs else "class" if is_class(g, s) else property_kind(g, s)
        file = self.p.file_of(s)
        v = OntoView(
            iri=str(s), curie=self.p.curie(s), slug=self.ind_slugs.get(s) or self.onto_slugs[s], label=self.onto_label(s), kind=kind,
            module=module_of(self.cfg, g, s),
            definition=self._text(s, SKOS.definition) or self._text(s, RDFS.comment),
            labels={(o.language or ""): str(o) for o in g.objects(s, RDFS.label) if isinstance(o, Literal)},
            status=status_of(g, s),
            file=str(file.relative_to(self.cfg.root)) if file else "",
        )
        if kind == "individual":
            v.types = self.sort_refs([self.ref(t, root) for t in set(types_of(g, s)) if isinstance(t, URIRef)])
        elif kind != "class":
            v.domain = [self.in_words(d, root) for d in sorted(g.objects(s, RDFS.domain), key=str)]
            v.range = [self.in_words(r, root) for r in sorted(g.objects(s, RDFS.range), key=str)]
        return v

    def write_trees(self, views: dict, onto: dict) -> None:
        """m/<module>.tree.js: each module's terms and its classes as trees, [[name, page, [parents]]], and the
        status of one that is deprecated or withdrawn, for the tree beside an entity's page (app.js). A script, not JSON, so that it loads when the site is opened from
        disk too."""
        for m in self.cfg.modules:
            data = {}
            for kind, items, parent in (
                    ("terms", {c: v for c, v in views.items() if v.module and v.module.id == m.id}, SKOS.broader),
                    ("classes", {s: o for s, o in onto.items() if o.is_class and o.module and o.module.id == m.id}, RDFS.subClassOf)):
                keys = sorted((k for k in items if not is_tombstone(self.g, k)), key=lambda k: (items[k].label.casefold(), str(k)))
                index = {k: i for i, k in enumerate(keys)}
                data[kind] = [[items[k].label, items[k].url, sorted({index[p] for p in self.g.objects(k, parent) if p in index and p != k}),
                               *([items[k].status] if items[k].status in ("deprecated", "withdrawn") else [])]
                              for k in keys]
            text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
            path = self.out / "m" / f"{m.id}.tree.js"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(f"(window.termloomTrees = window.termloomTrees || {{}})[{json.dumps(m.id)}] = {text};\n", encoding="utf-8")

    @staticmethod
    def az(views: dict) -> dict:
        """The Terms page: every term, A to Z, in groups by first letter (# for the rest)."""
        import unicodedata

        def letter(label: str) -> str:
            first = unicodedata.normalize("NFKD", label.strip()[:1]).encode("ascii", "ignore").decode().upper()
            return first if first.isalpha() else "#"

        groups: dict[str, list] = {}
        for v in sorted(views.values(), key=lambda v: (v.label.casefold(), v.slug)):
            groups.setdefault(letter(v.label), []).append(v)
        order = sorted(groups, key=lambda k: (k == "#", k))
        return {"count": len(views), "groups": [{"letter": k, "key": "other" if k == "#" else k.lower(), "terms": groups[k]}
                                               for k in order]}

    def recent(self, views: dict, onto: dict) -> list[dict]:
        """The Changes page: the entities whose file changed most recently (RECENT), by day, newest first."""
        found = []
        for v in [*views.values(), *onto.values()]:
            changes = self.history.get(v.file) if getattr(v, "file", "") else None
            if not changes:
                continue
            what = "term" if v.kind == "term" else KIND_NAMES.get(v.kind, "property").split(" (")[0].lower()
            found.append({"date": changes[0].date, "sha": changes[0].sha, "label": v.label, "url": v.url, "what": what,
                          "module": v.module.title if v.module else "", "message": changes[0].message})
        found.sort(key=lambda x: (x["date"], x["sha"], x["label"].casefold()), reverse=True)
        days: dict[str, dict] = {}  # day -> commit -> what it changed
        for x in found[:RECENT]:
            commit = days.setdefault(_day(x["date"]), {}).setdefault(x["sha"], {"message": x["message"], "entities": []})
            commit["entities"].append(x)
        for commits in days.values():
            for c in commits.values():
                c["entities"].sort(key=lambda x: x["label"].casefold())
        return [{"day": d, "commits": list(commits.values())} for d, commits in days.items()]

    @staticmethod
    def side(v) -> dict | None:
        """The tree beside an entity's page: its module's terms, or (for the ontology) its classes."""
        if not v.module or v.kind == "group":
            return None
        kind = "terms" if v.kind == "term" else "classes"
        return {"module": v.module.id, "title": v.module.title, "kind": kind, "current": v.url,
                "href": f"m/{v.module.id}.html", "label": f"{'Terms' if kind == 'terms' else 'Classes'} in {v.module.title}"}

    def test_cards(self, root: str = "../../") -> dict[str, list[dict]]:
        """Per module, its test cards as the engine checked them (editor/testcards.js), each step of the why linked
        to the page of what it is about (from a module's progress page: `root`)."""
        from ..model.engine import analyze

        out: dict[str, list[dict]] = {}
        for r in analyze(self.p).get("tests", []):
            why = [{"text": w["text"], "url": self.ref(URIRef(w["focus"]), root).url if w.get("focus") else ""} for w in r["why"]]
            out.setdefault(r["module"], []).append({**r, "why": why})
        return out

    def class_tree(self, module: Module, root: str) -> list[TreeNode]:
        from ..model.ontology import module_of

        members = {c for c in self.classes if (m := module_of(self.cfg, self.g, c)) is not None and m.id == module.id}

        def build(c, seen):
            kids = [k for k in self.g.subjects(RDFS.subClassOf, c) if k in members and k not in seen]
            return TreeNode(self.ref(c, root), sorted((build(k, seen | {k}) for k in kids),
                                                      key=lambda n: n.ref.label.lower()))

        tops = [c for c in members if not (set(self.g.objects(c, RDFS.subClassOf)) & members) and not is_tombstone(self.g, c)]
        return sorted((build(c, {c}) for c in tops), key=lambda n: n.ref.label.lower())

    def tree(self, module: Module, root: str) -> list[TreeNode]:
        scheme = URIRef(self.cfg.scheme_iri(module.id))
        members = {c for c in self.concepts if (c, SKOS.inScheme, scheme) in self.g}

        def is_top(c):
            parents = set(self.g.objects(c, SKOS.broader))
            return not (parents & members)

        def build(c, seen):
            kids = [k for k in self.narrower.get(c, set()) if k not in seen]
            nodes = [build(k, seen | {k}) for k in kids]
            return TreeNode(self.ref(c, root), sorted(nodes, key=lambda n: n.ref.label.lower()))

        tops = [build(c, {c}) for c in members if is_top(c) and not is_tombstone(self.g, c)]
        return sorted(tops, key=lambda n: n.ref.label.lower())

    # -- context packs -------------------------------------------------------------
    def guidance(self) -> dict[str, str]:
        """Each module's guidance (guidance.py), in the default language: module id -> text."""
        from ..model.guidance import text_of

        if getattr(self, "_guidance", None) is None:
            self._guidance = {m.id: g for m in self.cfg.modules
                              if (g := text_of(self.p.data, self.cfg.scheme_iri(m.id), self.cfg.default_language))}
        return self._guidance

    def write_packs(self, items: dict, packdata: dict, articles: dict | None = None) -> list:
        """packs/<module>.md and .json (packs.py), from the entities' JSON pages as this build wrote them (what
        `packdata` doesn't have yet is read from the page's JSON file, and kept there)."""
        from ..services.packs import project_packs, write

        entities = {}
        for key, v in items.items():
            k = str(key)
            if k not in packdata:
                path = self.out / (v.url[: -len(".html")] + ".json")
                if not path.is_file():
                    continue
                packdata[k] = essentials(json.loads(path.read_text(encoding="utf-8")))
            entities[k] = packdata[k]
        names = {str(k): v.label for k, v in items.items()}
        packs = project_packs(self.cfg, entities, names, self.p.prefixes, guidance=self.guidance(), articles=articles)
        write(self.out, packs)
        return packs

    # -- readiness for data and AI ------------------------------------------------
    def module_ai_readiness(self, ai: dict, module: Module, root: str, tree: list[TreeNode]) -> dict | None:
        """What a module's page shows of its readiness for data and AI (editor/aiready.js): its score, per
        check how many miss it (a link to the editor's Find and filter, when the site has the editor), and
        per top term whether its whole branch is ready."""
        m = ai["modules"].get(module.id)
        if not m or not m["total"]:
            return None
        editor = self.cfg.github.enabled and not self.preview

        def link(keys: list[str], words: str) -> str:
            if not editor:
                return ""
            state = {"title": f"{module.title}: {words}", "filters": {"module": [module.id], "ready": keys}}
            return f"{root}edit/#facets=" + quote(json.dumps(state, ensure_ascii=False, separators=(",", ":")), safe="")

        checks = [{**c, "n": m["gaps"][c["key"]], "names": m["items"][c["key"]],
                   "href": link([c["key"]], c["gap"]) if m["gaps"][c["key"]] and not c.get("module") else ""}
                  for c in ai["checks"]]
        branches = [{"ref": self.ref(URIRef(node.ref.iri), root), "missing": ai["branches"].get(node.ref.iri, 0)
                     + (1 if node.ref.iri in ai["entities"] else 0)} for node in tree]
        # A retired top term isn't checked: it shows only when something below it isn't ready.
        branches = [b for b in branches if b["ref"].iri in ai["assessed"] or b["missing"]]
        return {"score": m["score"], "ready": m["ready"], "total": m["total"], "complete": m["complete"],
                "checks": checks, "branches": branches, "minimum": ai.get("minimum"),
                "all": link([c["key"] for c in ai["checks"] if not c.get("module")], "missing details for data and AI")
                if m["ready"] < m["total"] else ""}

    def write_ai_readiness(self, ai: dict) -> None:
        """api/readiness.json (the engine's findings, as termloom readiness --ai --format json gives them) and
        badges/ai-ready.svg, the project's score as a badge for a README."""
        (self.out / "api").mkdir(parents=True, exist_ok=True)
        low = ai.get("minimum")
        data = {**{k: v for k, v in ai.items() if k not in ("entities", "assessed", "branches")},
                "met": None if low is None else (ai["score"] or 0) * 100 >= low,
                "entities": {k: ai["entities"].get(k, []) for k in sorted(ai["assessed"])}, "branches": ai["branches"]}
        (self.out / "api" / "readiness.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n",
                                                         encoding="utf-8")
        (self.out / "badges").mkdir(exist_ok=True)
        (self.out / "badges" / "ai-ready.svg").write_text(badge("ready for AI", ai["score"], low), encoding="utf-8")

    # -- feedback ----------------------------------------------------------------
    def feedback_links(self, v: ConceptView | OntoView, version: str = "") -> dict[str, str]:
        """`version`: of the page (the last change of its file), else the site's."""
        gh = self.cfg.github
        if not gh.enabled:
            return {}
        base = f"{gh.url}/issues/new?"
        page = (self.cfg.site_url.rstrip("/") + "/" + v.url) if self.cfg.site_url else v.url
        term = f"{v.label} ({v.iri})"
        common = {"concept": term, "page": page, "version": version or self.version or "unknown"}

        def url(template: str, title: str, **fields) -> str:
            return base + urlencode({"template": template, "title": title, **common, **fields})

        links = {
            "comment": url("term-comment.yml", f"[comment] {v.label}", current=v.definition),
            "change": url("suggest-change.yml", f"[change] {v.label}", current=v.definition),
        }
        if v.kind == "term":
            links["new"] = url("new-term.yml", f"[new term] under {v.label}", parent=term)
        return links

    def review_links(self, v: ConceptView, campaign, question: str = "") -> dict[str, str]:
        """GitHub issue-form links for each verdict on a term in a campaign (on one of its review cards)."""
        gh = self.cfg.github
        if not gh.enabled:
            return {}
        page = (self.cfg.site_url.rstrip("/") + "/" + v.url) if self.cfg.site_url else v.url
        common = {"template": "review.yml", "title": f"[review] {v.label}", "review": campaign.id,
                  "concept": f"{v.label} ({v.iri})", "page": page, "version": self.version or "unknown",
                  **({"question": question} if question else {})}
        return {verdict: f"{gh.url}/issues/new?" + urlencode({**common, "verdict": verdict})
                for verdict in ("Looks good", "Needs a change", "Not sure")}

    def review_items(self, views: dict, campaign) -> list[dict]:
        for t in campaign.terms:  # where each term sits: only review pages show it
            if t in views and not views[t].path:
                views[t].path = self.first_path(t, "../")
        cards = self.review_cards() if campaign.cards else {}
        items: list[dict] = []
        for t in campaign.terms:
            if t not in views:
                continue
            mine = []
            for card in cards.get(str(t), []):
                links = self.review_links(views[t], campaign, card["question"])
                agree, disagree = ("Looks good", "Needs a change") if card["expect"] == "yes" else ("Needs a change", "Looks good")
                answers = [("Yes", agree), ("No", disagree), ("Not sure", "Not sure")]
                mine.append({**card, "answers": [{"answer": a, "verdict": vd, "link": links.get(vd, "")} for a, vd in answers]})
            items.append({"c": views[t], "links": self.review_links(views[t], campaign), "cards": mine})
        if campaign.cards:  # terms with questions their class raises through rules first: surprises hide there
            items.sort(key=lambda i: not any(c["kind"] == "inferred" for c in i["cards"]))
        return items

    def review_cards(self) -> dict[str, list[dict]]:
        """Per term, its review cards (editor/reviewcards.js), each step of a why linked to its page."""
        from ..model.engine import analyze

        out = {}
        for term, cards in (analyze(self.p).get("reviewCards") or {}).items():
            out[term] = [{**c, "why": [{"text": w["text"], "url": self.ref(URIRef(w["focus"]), "../").url
                                        if w.get("focus") else ""} for w in c.get("why") or []]} for c in cards]
        return out

    def repo_links(self, v: ConceptView | OntoView) -> dict[str, str]:
        gh = self.cfg.github
        if not gh.enabled or not v.file:
            return {}
        rel = f"{gh.path}/{v.file}" if gh.path else v.file
        return {
            "view": f"{gh.url}/blob/{gh.branch}/{rel}",
            "edit": f"{gh.url}/edit/{gh.branch}/{rel}",
            "history": f"{gh.url}/commits/{gh.branch}/{rel}",
        }

    # -- output ------------------------------------------------------------------
    def published_graph(self) -> Graph:
        """The data plus derived inverse links, for consumers."""
        g = Graph()
        g.addN((*t, g) for t in self.g)
        g.addN((b, SKOS.narrower, c, g) for c, b in self.g.subject_objects(SKOS.broader))
        g.addN((s, SKOS.hasTopConcept, c, g) for c, s in self.g.subject_objects(SKOS.topConceptOf))
        from ..model.groups import inferred_members

        g.addN((*t, g) for t in inferred_members(self.g))  # an ordered group's members (S36), for tools that don't infer
        if self.cfg.version:
            for s in self.g.subjects(RDF.type, SKOS.ConceptScheme):
                g.add((s, OWL.versionInfo, Literal(self.cfg.version)))
        if self.onto_slugs:
            from ..model.ontology import header

            g += header(self.cfg)
        from ..files.namespaces import declarations

        g += declarations(self.g)
        return g

    def render(self, template: str, target: str, **ctx) -> None:
        depth = target.count("/")
        root = "../" * depth
        html_text = self.env.get_template(template).render(
            cfg=self.cfg, root=root, stages=STAGES, stage_help=STAGE_HELP, version=self.version, tool_version=__version__, asset_v=code_version(),
            preview=self.preview, active_campaigns=[c for c in self.campaigns if c.active()], has_pictures=bool(self.pictures), has_reviews=bool(self.campaigns),
            has_data=bool(self.datasite), has_articles=bool(self.articles),
            mermaid=self.articles.mermaid if self.articles else None,
            built=datetime.now(UTC).strftime("%Y-%m-%d"), nav_current=nav_current(target, ctx), **ctx,
        )
        path = self.out / target
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(html_text, encoding="utf-8")

    def build(self, full: bool = False) -> int:
        """Build the site into `out`. With a cache (and not `full`), a build into the same `out` as the last one
        renders only the entity pages that may have changed (see `affected`); the rest of the site is made
        again. Anything that changes every page (settings, templates, termloom, campaigns) builds it all."""
        record = None if full or self.preview else self.load_record()
        if self.cache:
            (self.cache / RECORD).unlink(missing_ok=True)  # written again at the end: a build that fails leaves none
        if record is None and self.out.exists():
            shutil.rmtree(self.out)
        (self.out / "assets").mkdir(parents=True, exist_ok=True)
        (self.out / SITE_MARKER).write_text("A website built by termloom: its .ttl files aren't the vocabulary.\n", encoding="utf-8")
        static = PACKAGE / "templates" / "site" / "static"
        for f in static.iterdir():
            shutil.copy(f, self.out / "assets" / f.name)

        views = {c: self.view(c) for c in self.concepts}
        self.history = project_history(self.cfg.root, [m.path.strip("/") for m in self.cfg.modules]
                                       + ([self.cfg.articles_path] if self.cfg.articles_path else []))
        from .article_site import ArticleSite

        self.articles = ArticleSite(self)  # Markdown pages about the terms (articles.py)
        self.articles.load_history(self.history)
        modules: list[dict] = []
        for m in self.cfg.modules:
            members = [v for v in views.values() if v.module and v.module.id == m.id]
            counts = {}
            for v in members:
                counts[v.status or "unknown"] = counts.get(v.status or "unknown", 0) + 1
            modules.append({"module": m, "count": len(members), "statuses": counts})

        onto = {s: self.onto_view(s) for s in self.classes + self.properties + self.individuals}
        groups = {x.iri: self.group_view(x) for x in self.groups}
        by_name = sorted(groups.values(), key=lambda v: (v.label.casefold(), v.url))
        for item in modules:
            m = item["module"]
            item["classes"] = sum(1 for o in onto.values() if o.is_class and o.module and o.module.id == m.id)
            item["properties"] = sum(1 for o in onto.values() if not o.is_class and o.module and o.module.id == m.id)
        downloads = self.write_downloads()
        if extra := self.articles.download(self.out / "downloads"):
            downloads.append(extra)
        from ..model.engine import analyze
        from ..model.pipeline import readiness, run_questions

        questions = run_questions(self.p)
        ready = readiness(self.p, questions=questions)
        ai = analyze(self.p)["ai"]  # readiness for data and AI, from the same run of the checks engine
        self.write_ai_readiness(ai)
        self.render("index.html", "index.html", modules=modules, total=len(views), groups=by_name,
                    n_classes=len(self.classes), n_properties=len(self.properties), downloads=downloads,
                    ai_score=ai["score"], n_articles=len(self.articles.articles))
        self.render("terms.html", "terms.html", **self.az(views))
        if not self.preview:  # a preview has its own Changes page: what the proposal changes
            self.render("recent.html", "recent.html", days=self.recent(views, onto))
        # How far the vocabulary is: each module's stage and readiness for data and AI, for people (the
        # home page links here; api/readiness.json says the same for machines).
        self.render("progress.html", "progress.html", modules=modules, ai_score=ai["score"],
                    ai_modules={m["module"].id: ai["modules"].get(m["module"].id) for m in modules},
                    ready={m["module"].id: ready.get(m["module"].id) for m in modules})
        cards = self.test_cards()
        from ..changes.spreadsheet import column_help, export, write_xlsx
        from ..model import engine

        about = column_help(self.cfg)
        sheets = {m["module"].id: write_xlsx(export(self.p, [m["module"].id]), about) for m in modules}
        engine.forget()
        for item in modules:
            m = item["module"]
            sheet = f"downloads/{m.id}.xlsx"  # the module's terms, to change in Excel and import again
            (self.out / sheet).write_bytes(sheets[m.id])
            props = sorted((o for o in onto.values() if not o.is_class and o.kind != "individual" and o.module
                            and o.module.id == m.id), key=lambda o: o.label.lower())
            inds = sorted((o for o in onto.values() if o.kind == "individual" and o.module and o.module.id == m.id),
                          key=lambda o: o.label.lower())
            tree = self.tree(m, "../")
            # The module's page is for readers; how far it is (stage, readiness, questions, test cards) is a
            # page of its own, for its steward and the people who help.
            self.render("module-progress.html", f"m/{m.id}/progress.html", module=m, count=item["count"],
                        ai=self.module_ai_readiness(ai, m, "../../", tree), readiness=ready.get(m.id),
                        questions=questions.get(m.id, []), tests=cards.get(m.id, []))
            self.render("module.html", f"m/{m.id}.html", module=m, tree=tree, count=item["count"],
                        answers=answered_questions(questions.get(m.id, [])),
                        statuses=item["statuses"], scheme_definition=self._text(URIRef(self.cfg.scheme_iri(m.id)), SKOS.definition),
                        guidance=guidance_html(self.guidance().get(m.id, "")),
                        class_tree=self.class_tree(m, "../"), n_classes=item["classes"], properties=props, individuals=inds,
                        sheet=sheet, articles=self.articles.for_module(m.id, "../"),
                        groups=[v for v in by_name if v.module and v.module.id == m.id])
        # Every page (or, building on the last build, those that may have changed), and next to it the same for
        # machines: <page>.json, .ttl and .jsonld.
        items = {**views, **onto, **groups}
        state = self.build_state(items)
        todo = items if record is None else {k: items[k] for k in self.affected(record, state, items)}
        if record is not None:
            self.remove_pages(record, state)
        texts = {k: t for k, t in (record or {}).get("texts", {}).items() if k in state["urls"]}
        deps = {k: d for k, d in (record or {}).get("deps", {}).items() if k in state["urls"]}
        # What the context packs use of each page (packs.essentials), kept between builds: unchanged pages
        # aren't read again.
        packdata = {k: d for k, d in (record or {}).get("packdata", {}).items() if k in state["urls"]}
        self.rendered = 0
        # The map's data is made again when a file changed (or it isn't there yet), with the pages.
        new_map = record is None or state["files"] != record.get("files") or not (self.out / "map").is_dir()
        with self.pages_engine(items, needed=bool(todo) or new_map or bool(self.articles)) as pages:
            for key, v, page in self.entity_pages(todo, pages):
                changes = self.history.get(v.file) if v.file else None
                version, changed = (changes[0].sha[:7], _day(changes[0].date)) if changes else ("", "")
                change = self.preview.by_subject.get(v.iri) if self.preview else None
                reviews = [{"campaign": rc, "links": self.review_links(v, rc)} for rc in self.reviews_of.get(key, [])]
                # "In the data" goes where the page engine left its mark (under Using this term).
                before, _, after = (page["html"] if page else "").partition(IN_DATA)
                self.render("entity.html", v.url, c=v, article=Markup(before), article_end=Markup(after),
                            feedback=self.feedback_links(v, version), repo=self.repo_links(v), change=change,
                            reviews=reviews, what=WHAT.get(v.kind, "property"), page_version=version, page_changed=changed,
                            in_data=self.datasite.for_entity(str(key), "../"), math=bool(page and page.get("math")),
                            side=self.side(v))
                self.rendered += 1
                if page:
                    stem = self.out / v.url[:-len(".html")]
                    for ext in ("json", "ttl", "jsonld"):
                        stem.with_suffix(f".{ext}").write_text(page[ext], encoding="utf-8")
                    # The page as Markdown, for a reader's AI chat or a document: its words, as in llms-full.txt.
                    words = page["text"]
                    stem.with_suffix(".md").write_text(words[1:] if words.startswith("## ") else words, encoding="utf-8")
                    texts[str(key)], deps[str(key)] = page["text"], page["deps"]
                    packdata[str(key)] = essentials(json.loads(page["json"]))
            if new_map:  # with the map: the saved pictures (a view changing builds it all, see fingerprint)
                self.write_map_data(pages, items)
                self.write_picture_views(pages, items)
                if self.cfg.site_network:
                    self.write_network_data(pages, items)
            self.articles.write(pages)  # every article page: they show the names and definitions of terms
            main_articles = self.articles.pack_lines(pages.call, SERVED) if pages else {}  # a line in the packs
        self.write_map_page()
        self.write_trees(views, onto)
        self.write_suggest_script()
        picker = self.write_picker(views)
        self.render("picker.html", "picker.html", modules=self.cfg.modules, groups=sorted(groups.values(), key=lambda v: v.label.casefold()),
                    site_url=(self.cfg.site_url.rstrip("/") + "/") if self.cfg.site_url else "https://<this website>/")
        if self.cfg.site_network:
            self.write_network_page()
        if self.pictures:
            self.render("views.html", "views.html", pictures=[{**v, "href": self.picture_href(v, items)} for v in self.pictures])
        with (self.out / "llms-full.txt").open("w", encoding="utf-8") as words:  # every page in words
            words.write(f"# {self.cfg.title}\n\n> Every term, class, property and individual, in words.\n\n")
            from ..model.guidance import PRECEDENCE
            from ..model.guidance import markdown as guidance_markdown

            for m in self.cfg.modules:  # what holds across a module's terms, before the terms
                if text := self.guidance().get(m.id):
                    words.write(f"## Guidance for {m.title}\n\n{PRECEDENCE}\n\n{guidance_markdown(text)}\n")
            for key in items:
                if str(key) in texts:
                    words.write(texts[str(key)] + "\n")
        packs = self.write_packs(items, packdata, main_articles)
        self.write_machine_files(modules, views, onto, downloads, picker, questions, packs, groups)
        shutil.rmtree(self.out / "data", ignore_errors=True)  # a source that is gone, or shows less: its pages too
        # how many each side of a relationship has (page.js), said beside the foreign keys bound to it
        self.datasite.relationships = {k: d["relationship"] for k, d in packdata.items() if d.get("relationship")}
        self.datasite.write()
        from .digest import write as write_digest

        write_digest(self, self.out / "api" / "digest.json")  # for tools that bind data to the ontology
        self.render("feedback.html", "feedback.html")
        if self.campaigns:
            self.render("reviews.html", "reviews.html", campaigns=self.campaigns)
            for rc in self.campaigns:
                self.render("review.html", rc.page, campaign=rc, items=self.review_items(views, rc))
        if self.preview:
            self.render("changes.html", "changes.html", items=self.preview.items,
                        urls={**{c: v.url for c, v in views.items()}, **{s: o.url for s, o in onto.items()},
                              **{s: x.url for s, x in groups.items()}},
                        articles=self.articles.changed(self.preview.articles))
        self.write_search_index(views, onto, groups)
        self.ontology_pages = len(onto)
        if self.preview and self.preview.partial:
            from .preview import affected, trim

            keep = affected(self, state, deps, items)
            self.left_out = trim(self.out, [v.url for k, v in items.items() if k not in keep], self.cfg.site_url)
        if self.cfg.github.enabled and not self.preview:
            from .editor_site import write_editor

            write_editor(self.cfg, self.out / "edit", ready, version=code_version(), articles=self.articles)
        if self.cache and not self.preview:
            self.save_record({**state, "texts": texts, "deps": deps, "packdata": packdata})
        return len(views)

    # -- building on the last build --------------------------------------------------------------------

    def fingerprint(self) -> str:
        """What every page depends on: termloom and its templates, the settings, the site's address, the
        external ontologies and the review campaigns (and which are open). When it changes, every page does."""
        h = hashlib.sha1(code_version().encode())
        config_file = self.cfg.root / CONFIG_FILE
        h.update(config_file.read_bytes() if config_file.is_file() else b"")
        h.update(self.cfg.site_url.encode())
        from ..files.external import files as external_files
        from ..model.campaigns import REVIEW_DIR

        reviews = self.cfg.root / REVIEW_DIR
        for f in [*external_files(self.cfg), *(sorted(reviews.rglob("*")) if reviews.is_dir() else [])]:
            if f.is_file():
                h.update(f.name.encode() + b"\0" + f.read_bytes())
        h.update(",".join(sorted(c.id for c in self.campaigns if c.active())).encode())
        h.update(self.datasite.fingerprint())  # every entity page says where data uses it
        h.update(json.dumps(self.provenance(), sort_keys=True).encode())  # and what AI drafted (provenance.py)
        from ..files.views import read_views

        for path, text in read_views(self.cfg).items():  # saved views: the pictures' pages and the nav
            h.update(path.encode() + b"\0" + text.encode("utf-8"))
        return h.hexdigest()

    def build_state(self, items: dict) -> dict:
        """What the site is built from, file by file: the content and last commit of each file (`files`), the
        entities it is about (`subjects`) and those it mentions (`mentions`), and each entity's page (`urls`)."""
        files, subjects, mentions = self.articles.state()
        for path, text in self.p.texts.items():
            rel = self.cfg.rel(path)
            changes = self.history.get(rel)
            files[rel] = hashlib.sha1(text.encode("utf-8")).hexdigest() + ":" + (changes[0].sha if changes else "")
            g = self.p.files.get(path)
            if g is None:
                continue
            subjects[rel] = sorted({str(x) for x in g.subjects() if isinstance(x, URIRef)})
            mentions[rel] = sorted({str(x) for t in g for x in t if isinstance(x, URIRef)})
        return {"fingerprint": self.fingerprint(), "out": str(self.out), "files": files, "subjects": subjects,
                "mentions": mentions, "urls": {str(k): v.url for k, v in items.items()}}

    def load_record(self) -> dict | None:
        """The record of the last build into this `out`, if building on it is safe."""
        if not self.cache or not (self.cache / RECORD).is_file() or not (self.out / "index.html").is_file():
            return None
        try:
            record = json.loads((self.cache / RECORD).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if record.get("out") != str(self.out) or record.get("fingerprint") != self.fingerprint():
            return None
        return record

    def save_record(self, record: dict) -> None:
        if not self.cache:
            return
        self.cache.mkdir(parents=True, exist_ok=True)
        tmp = self.cache / (RECORD + ".tmp")
        tmp.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self.cache / RECORD)

    def affected(self, record: dict, state: dict, items: dict) -> set:
        """The entities whose page may differ from the last build: those of the files that changed, those
        those files mention (and their broader classes), and the pages that showed any of those. A class is
        followed further than a term: its subclasses show its rules and the properties of its domain."""
        old, new = record, state
        changed = {f for f in old["files"].keys() | new["files"].keys() if old["files"].get(f) != new["files"].get(f)}
        pages = new["urls"].keys() | old["urls"].keys()
        own, mentioned = set(), set()
        for f in changed:
            for side in (old, new):
                own.update(side["subjects"].get(f, ()))
                mentioned.update(side["mentions"].get(f, ()))
        own |= {k for k in pages if old["urls"].get(k) != new["urls"].get(k)}  # new, gone or moved
        own &= pages
        mentioned &= pages
        classes = {str(c) for c in self.classes}
        for k in [k for k in own | mentioned if k in classes]:
            mentioned |= {str(a) for a in self.g.transitive_objects(URIRef(k), RDFS.subClassOf) if str(a) in classes}
        showed: dict[str, set] = {}
        for page, keys in old.get("deps", {}).items():
            for k in keys:
                showed.setdefault(k, set()).add(page)
        out = own | mentioned
        # A term a changed file mentions may have gained or lost a narrower term: the pictures that show it
        # say how many it has (lens.js `below`).
        for k in own | mentioned:
            out |= showed.get(k, set())
        return {k for k in items if str(k) in out}

    def remove_pages(self, record: dict, state: dict) -> None:
        """Delete the pages (and their data) of entities that are gone or got another address."""
        for k, url in record["urls"].items():
            if state["urls"].get(k) != url:
                stem = self.out / url[:-len(".html")]
                for ext in (".html", ".json", ".ttl", ".jsonld", ".md"):
                    stem.with_suffix(ext).unlink(missing_ok=True)

    @contextmanager
    def pages_engine(self, every: dict, needed: bool = True, module=None):
        """The editor's sitepages.js (run by the checks engine) with the project loaded, for the pages and the
        map; `every`: every entity (key -> view), to link to. None when not `needed`. `module`: an
        engine.Module("sitepages") of the caller's own, instead of the one the process shares (termloom mcp
        keeps its project loaded while a build in the same process loads another)."""
        if not needed:
            yield None
            return
        from ..model import engine
        from ..model.editor_data import external_data, settings

        rel = self.cfg.rel
        files = {rel(path): text for path, text in self.p.texts.items()}
        urls = {v.iri: v.url for v in every.values()}
        pages = module or engine.module("sitepages")
        payload = {"settings": settings(self.cfg, "github"), "files": files, "external": external_data(self.cfg), "urls": urls,
                   "site": self.cfg.site_url.rstrip("/") + "/" if self.cfg.site_url else "",
                   "chats": self.cfg.site_ai_chats,  # asked about a page by its address: only with site.url
                   "before": self.preview.before if self.preview else {},  # a proposal: Lens and Map show what it does
                   "provenance": self.provenance(),  # what AI drafted, marked while it holds (provenance.py)
                   # the articles, for the article section of term pages and the article pages (article_site.py)
                   "articles": self.articles.engine_payload()}
        unreadable = pages.call("load", payload)["unreadable"]
        if unreadable:  # Turtle the editor's parser can't read: as termloom writes it (as engine.analyze)
            by_rel = {rel(path): path for path in self.p.texts}
            for path in unreadable:
                if path in by_rel and by_rel[path] in self.p.files:
                    files[path] = serialize(self.p.files[by_rel[path]], self.p.prefixes, self.cfg.languages)
            pages.call("load", payload)
        try:
            yield pages
        finally:
            pages.call("unload", {})
            pages.release()

    def provenance(self) -> list[dict]:
        """The records of AI-drafted text (provenance.py) that weren't edited before they were accepted."""
        from ..model.provenance import load

        return [r.to_dict() for r in load(self.cfg) if not r.edited]

    def entity_pages(self, items: dict, pages):
        """(key, view, page) for the page of every term, class, property and individual in `items` (key -> view):
        the editor's entity page (editor/page.js, run by `pages`, from `pages_engine`), so the website and the
        editor show the same page. page: {html: its <article>, json, ttl, jsonld, text} (editor/sitepages.js
        render). A few hundred at a time, so a big site's pages aren't all in memory."""
        if not items:
            return

        # On a phone the feedback panel comes after the whole page: a line under the definition leads to it.
        jump = ("" if self.preview or not (self.cfg.feedback.enabled or self.cfg.github.enabled) else
                '<p class="fb-jump">Is this right? <a href="#fb-title">Ask or comment</a> · '
                '<a href="#fb-title">Suggest a change</a></p>')

        def request(v) -> dict:
            change = self.preview.by_subject.get(v.iri) if self.preview else None
            top = self.env.get_template("what-changed.html").render(change=change) if change else ""
            return {"key": v.iri, "history": [c.to_dict() for c in self.history.get(v.file, [])],
                    "repo": self.repo_links(v) or None, "file": v.file,
                    "slots": {"top": top, "afterDefinition": jump, "inData": IN_DATA}}

        keys = list(items)
        for i in range(0, len(keys), 500):
            chunk = keys[i:i + 500]
            for key, page in zip(chunk, pages.call("render", {"pages": [request(items[k]) for k in chunk]}), strict=True):
                yield key, items[key], page

    def write_map_data(self, pages, items: dict) -> None:
        """The Map's data (editor/map.js, through sitepages.js): map/terms.js and map/classes.js, each a script
        that hands its tree to the page, so the map also works on a site opened from disk."""
        dates = {}
        for key, v in items.items():
            changes = self.history.get(v.file) if v.file else None
            if changes:
                dates[str(key)] = changes[0].date[:10]
        shutil.rmtree(self.out / "map", ignore_errors=True)
        for path, text in pages.call("mapFiles", {"dates": dates}).items():
            target = self.out / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8")

    def write_network_data(self, pages, items: dict) -> None:
        """The Network's data (editor/network.js: its dots, links and layout): network/data.js."""
        dates = {}
        for key, v in items.items():
            changes = self.history.get(v.file) if v.file else None
            if changes:
                dates[str(key)] = changes[0].date[:10]
        shutil.rmtree(self.out / "network", ignore_errors=True)
        for path, text in pages.call("networkFiles", {"dates": dates}).items():
            target = self.out / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8")

    def write_network_page(self) -> None:
        """network.html and assets/network.js (editor/networkview.js and the page's loader)."""
        from ..model import engine

        loader = (PACKAGE / "templates" / "site" / "network" / "loader.js").read_text(encoding="utf-8")
        (self.out / "assets" / "network.js").write_text(
            f"(function () {{\n{engine.bundle('networkview')}\n{loader}}})();\n", encoding="utf-8")
        self.render("network.html", "network.html")

    def write_picture_views(self, pages, items: dict) -> None:
        """A page for each saved picture of connections (views/<name>.html), with the picture as an SVG file
        of its own and as Mermaid text."""
        shutil.rmtree(self.out / "views", ignore_errors=True)
        drawn = [v for v in self.pictures if "connections" in v]
        if not drawn:
            return
        made = pages.call("pictureFiles", {"views": [{"name": v["name"], "title": v["title"],
                                                      "connections": v["connections"]} for v in drawn]})
        for v in drawn:
            f = made.get(v["name"])
            focus = items.get(URIRef(v["connections"]["focus"]))
            self.render("view.html", f"views/{v['name']}.html", view=v, made=f,
                        figure=Markup(f["figure"]) if f else None, focus_url=focus.url if focus else "")
            if f:
                (self.out / "views" / f"{v['name']}.svg").write_text(f["svg"], encoding="utf-8")

    def picture_href(self, view: dict, items: dict) -> str:
        """Where a saved view is on the website, from the site's root: its page, or the map as it was saved."""
        if "connections" in view:
            return f"views/{view['name']}.html"
        m = view["map"]
        parts = [m["of"]]
        at = m.get("at", "")
        if at in {x.id for x in self.cfg.modules}:
            parts.append(f"m={quote(at)}")
        elif at and URIRef(at) in items:
            parts.append(f"at={quote(items[URIRef(at)].url)}")
        if m.get("colour"):
            parts.append(f"colour={m['colour']}")
        return "map.html#" + "&".join(parts)

    def write_suggest_script(self) -> None:
        """assets/suggest.js: Suggest mode on term pages (editor/suggestview.js and suggest.js)."""
        from ..model import engine

        (self.out / "assets" / "suggest.js").write_text(f"(function () {{\n{engine.bundle('suggestview')}}})();\n",
                                                       encoding="utf-8")

    def write_picker(self, views: dict) -> dict:
        """The term picker, for other web pages (forms in data-entry tools): assets/picker.js (editor/pickerview.js)
        and api/picker/<module>.json, each module's terms with what the picker shows and finds them by. Returns
        {module id: path}, for api/index.json."""
        from ..model import engine

        DCT_REPLACED = URIRef("http://purl.org/dc/terms/isReplacedBy")
        (self.out / "assets" / "picker.js").write_text(f"(function () {{\n{engine.bundle('pickerview')}}})();\n",
                                                      encoding="utf-8")
        folder = self.out / "api" / "picker"
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(parents=True, exist_ok=True)
        paths = {}
        for m in self.cfg.modules:
            terms = []
            for c, v in sorted(views.items(), key=lambda kv: (kv[1].label.lower(), kv[1].url)):
                if not v.module or v.module.id != m.id:
                    continue
                definition = {}
                for lit in self.g.objects(c, SKOS.definition):
                    if isinstance(lit, Literal) and str(lit).strip():
                        definition.setdefault(lit.language or "", " ".join(str(lit).split()))
                t = {"iri": v.iri, "id": v.slug, "name": v.labels or {"": v.label}}
                if v.synonyms:
                    t["other"] = v.synonyms
                if v.search_names:
                    t["searchOnly"] = v.search_names
                if definition:
                    t["definition"] = definition
                up = [str(b) for b in self.g.objects(c, SKOS.broader) if isinstance(b, URIRef)]
                if up:
                    t["up"] = sorted(up)
                if v.status:
                    t["status"] = v.status
                replaced = sorted(str(o) for o in self.g.objects(c, DCT_REPLACED) if isinstance(o, URIRef))
                if replaced:  # the first, as the page's replacedBy (a term split in two names both on its page)
                    t["replacedBy"] = replaced[0]
                t["page"] = v.url
                terms.append(t)
            data = {"module": m.id, "title": m.title, "languages": list(self.cfg.languages),
                    "default": self.cfg.default_language, "terms": terms}
            path = f"api/picker/{m.id}.json"
            (self.out / path).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8")
            paths[m.id] = path
        # Pages on other sites read these: let them (Cloudflare Pages and Netlify read _headers; GitHub Pages
        # allows it already; .htaccess for Apache).
        (self.out / "_headers").write_text(HEADERS, encoding="utf-8")
        return paths

    def write_map_page(self) -> None:
        """map.html and assets/map.js (editor/mapview.js and the page's loader)."""
        from ..model import engine

        loader = (PACKAGE / "templates" / "site" / "map" / "loader.js").read_text(encoding="utf-8")
        (self.out / "assets" / "map.js").write_text(f"(function () {{\n{engine.bundle('mapview')}\n{loader}}})();\n",
                                                   encoding="utf-8")
        self.render("map.html", "map.html", has_classes=(self.out / "map" / "classes.js").exists())

    def write_machine_files(self, modules: list[dict], views: dict, onto: dict, downloads: list[dict],
                            picker: dict | None = None, questions: dict | None = None, packs: list | None = None,
                            groups: dict | None = None) -> None:
        """For programs and language models: api/index.json and api/m/<module>.json (every module, with each
        term's page and data), llms.txt (llmstxt.org) and .htaccess (content negotiation on Apache)."""
        site = self.cfg.site_url.rstrip("/") + "/" if self.cfg.site_url else ""

        def entry(v) -> dict:
            stem = v.url[:-len(".html")]
            return {"iri": str(v.iri), "id": v.slug, "name": v.label, "kind": v.kind, "status": v.status or None,
                    "page": v.url, "json": f"{stem}.json", "ttl": f"{stem}.ttl", "jsonld": f"{stem}.jsonld", "md": f"{stem}.md"}

        api = self.out / "api" / "m"
        shutil.rmtree(api, ignore_errors=True)  # a module that is gone: its file too
        api.mkdir(parents=True, exist_ok=True)
        records = [self.group_record(x) for x in self.groups]  # every group, its members in order: for systems
        (self.out / "api" / "groups.json").write_text(json.dumps({"groups": records}, ensure_ascii=False, indent=1) + "\n",
                                                     encoding="utf-8")
        index = {"title": self.cfg.title, "description": self.cfg.description or None, "version": self.cfg.version or None,
                 "site": site or None, "modules": [], "groups": "api/groups.json",
                 "downloads": [f"downloads/{d['name']}" for d in downloads],
                 "llms": "llms.txt", "digest": "api/digest.json", "readiness": "api/readiness.json",
                 "packs": [f"packs/{p.name}.json" for p in packs or []]}
        if picker:
            index["picker"] = {"script": "assets/picker.js", "page": "picker.html", "modules": picker}
        everything = sorted([*views.values(), *onto.values(), *(groups or {}).values()], key=lambda v: (v.label.lower(), v.url))
        for item in modules:
            m = item["module"]

            def mine(kinds: set[str], module_id: str = m.id) -> list[dict]:
                return [entry(v) for v in everything if v.kind in kinds and v.module and v.module.id == module_id]

            data = {"id": m.id, "title": m.title, "page": f"m/{m.id}.html", "terms": mine({"term"}), "classes": mine({"class"}),
                    "properties": mine({"object", "datatype", "annotation"}), "individuals": mine({"individual"}),
                    "groups": mine({"group"}),
                    # The competency questions, as people ask them (the first for newcomers marked), and
                    # whether the module answers each: for assistants that pick a question to start from.
                    "questions": [{"question": r.question, "phrasings": r.phrasings, "onboarding": r.onboarding,
                                   "answered": r.status == "pass"} for r in (questions or {}).get(m.id, [])]}
            (api / f"{m.id}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            index["modules"].append({"id": m.id, "title": m.title, "page": f"m/{m.id}.html", "json": f"api/m/{m.id}.json",
                                     **{k: len(data[k]) for k in ("terms", "classes", "properties", "individuals", "groups")}})
        if self.datasite:
            index["data"] = "api/data.json"
            (self.out / "api" / "data.json").write_text(json.dumps(self.datasite.api(), ensure_ascii=False, indent=1) + "\n",
                                                       encoding="utf-8")
        else:
            (self.out / "api" / "data.json").unlink(missing_ok=True)
        (self.out / "api" / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

        lines = [f"# {self.cfg.title}", ""]
        n_onto = sum(1 for o in onto.values() if o.kind != "individual")
        lines += [f"> {self.cfg.description}" if self.cfg.description else
                  f"> A shared vocabulary: {len(views)} terms{f', {n_onto} classes and properties' if n_onto else ''}, with their definitions.", ""]
        lines += [("Every term, group of terms, class, property and individual has a page (HTML) and the same as data next to it: "
                   "<page>.md (the page in words, as Markdown), <page>.json (what the page shows, with the summary in words), "
                   "<page>.ttl (Turtle) and <page>.jsonld (JSON-LD). For example c/<id>.html, c/<id>.md."), "", "## Modules", ""]
        for item in modules:
            m = item["module"]
            about = f" {m.description}" if getattr(m, "description", "") else ""
            classes = f", {item['classes']} classes" if item.get("classes") else ""
            lines.append(f"- [{m.title}]({site}m/{m.id}.html): {item['count']} terms{classes}.{about}")
        lines += ["", "## Data", ""]
        lines += [f"- [{d['label']}]({site}downloads/{d['name']}): everything" for d in downloads]
        lines += [f"- [API]({site}api/index.json): every module, with each term's page and data (JSON)",
                  f"- [Every term in words]({site}llms-full.txt): names, definitions and how they connect, as text", ""]
        if packs:
            lines += ["## Context packs", "",
                      "Each module's approved vocabulary, compact (at most "
                      f"{self.cfg.site_pack_size:,} bytes each): read the one for the domain at hand first.", ""]
            lines += [f"- [{p.title}]({site}packs/{p.name}.md)" + (f" (JSON: {site}packs/{p.name}.json)") for p in packs]
            lines.append("")
        lines += self.datasite.llms(site)
        lines += self.articles.llms(site)
        (self.out / "llms.txt").write_text("\n".join(lines), encoding="utf-8")
        (self.out / ".htaccess").write_text(HTACCESS, encoding="utf-8")

    def write_downloads(self, d: Path | None = None, name: str = "") -> list[dict]:
        from ..changes.spreadsheet import safe_cell

        d = d or self.out / "downloads"
        d.mkdir(parents=True, exist_ok=True)
        g = self.published_graph()
        name = name or self.cfg.prefix
        files = []
        ttl = serialize(g, self.p.prefixes, self.cfg.languages)
        (d / f"{name}.ttl").write_text(ttl, encoding="utf-8")
        files.append({"name": f"{name}.ttl", "label": "Turtle (RDF)"})
        with (d / f"{name}.jsonld").open("w", encoding="utf-8") as f:
            # Without indent: much faster (the C encoder), and smaller.
            f.write(json.dumps(to_jsonld(g, {**dict(g.namespaces()), **self.p.prefixes}), ensure_ascii=False, separators=(",", ":")))
        files.append({"name": f"{name}.jsonld", "label": "JSON-LD"})
        if len(self.p.shapes):
            (d / f"{name}-shapes.ttl").write_text(serialize(self.p.shapes, self.p.prefixes, self.cfg.languages), encoding="utf-8")
            files.append({"name": f"{name}-shapes.ttl", "label": "SHACL rules"})
        buf = io.StringIO()
        writer = csv.writer(buf)
        row = lambda cells: writer.writerow([safe_cell(x) for x in cells])  # noqa: E731
        langs = self.cfg.languages
        row(["id", "module", "label", "definition", "broader", "synonyms", "related", "status",
                         *[f"label@{lang}" for lang in langs[1:]], *[f"definition@{lang}" for lang in langs[1:]], "codes"])
        for c in self.concepts:
            m = self.module_of(c)
            row([
                self.slugs[c], m.id if m else "", self.p.label(c), self._text(c, SKOS.definition),
                "; ".join(sorted(self.slugs.get(b, str(b)) for b in self.g.objects(c, SKOS.broader))),
                "; ".join(sorted(str(a) for a in self.g.objects(c, SKOS.altLabel) if getattr(a, "language", None) in (None, self.lang))),
                "; ".join(sorted(self.slugs.get(r, str(r)) for r in self.g.objects(c, SKOS.related))),
                status_of(self.g, c),
                *[self._label_exact(c, lang) for lang in langs[1:]],
                *[self._text_exact(c, SKOS.definition, lang) for lang in langs[1:]],
                "; ".join(x.code if not x.system else f"{x.code} ({self.p.curie(URIRef(x.system))})" for x in codes_of(self.g, c)),
            ])
        (d / f"{name}.csv").write_text(buf.getvalue(), encoding="utf-8")
        files.append({"name": f"{name}.csv", "label": "Spreadsheet (CSV)"})
        return files

    def _label_exact(self, c, lang):
        return self._text_exact(c, SKOS.prefLabel, lang)

    def _text_exact(self, c, prop, lang):
        for o in self.g.objects(c, prop):
            if isinstance(o, Literal) and o.language == lang:
                return str(o)
        return ""

    def write_search_index(self, views: dict, onto: dict | None = None, groups: dict | None = None) -> None:
        """The site's search (editor/sitesearch.js): an index in small files under search/, which the search box
        loads as it needs them, and assets/search.js, which finds in them as the editor's Finder does."""
        from ..model import engine

        entries = []
        for v in views.values():
            codes = [x.code for x in codes_of(self.g, URIRef(v.iri))]  # found by its code too: "ROAD"
            entries.append({"l": v.label, "o": [x for lang, x in sorted(v.labels.items()) if lang != self.lang],
                            "s": [s for lang in sorted(v.synonyms) for s in v.synonyms[lang]] + codes,
                            "h": [s for lang in sorted(v.search_names) for s in v.search_names[lang]], "d": v.definition,
                            "u": v.url, "m": v.module.title if v.module else "", "x": v.status, "g": "term",
                            "w": " › ".join(self.broader_names(URIRef(v.iri))), "md": v.module.title if v.module else ""})
        for o in (onto or {}).values():
            entries.append({"l": o.label, "o": [x for lang, x in sorted(o.labels.items()) if lang != self.lang], "s": [],
                            "d": o.definition, "u": o.url, "x": o.status, "g": "ontology",
                            "md": o.module.title if o.module else "",
                            "m": (o.module.title + " · " if o.module else "") + o.kind_name.split(" (")[0].lower()})
        for x in (groups or {}).values():  # a group: found by its names, beside the terms
            entries.append({"l": x.label, "o": [n for lang, n in sorted(x.labels.items()) if lang != self.lang], "s": [],
                            "d": x.definition, "u": x.url, "x": x.status, "g": "group", "md": x.module.title if x.module else "",
                            "m": (f"{x.module.title} · " if x.module else "") + f"group of {x.count} term{'s' if x.count != 1 else ''}"})
        entries += [{**e, "g": "data"} for e in self.datasite.search_entries()]  # "where is shipment weight stored?"
        entries += [{**e, "g": "article"} for e in self.articles.search_entries()]
        shutil.rmtree(self.out / "search", ignore_errors=True)  # the last build's files: their keys may have changed
        for path, text in engine.module("sitesearch").call("indexFiles", {"entries": entries}).items():
            target = self.out / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8")
        loader = (PACKAGE / "templates" / "site" / "search" / "loader.js").read_text(encoding="utf-8")
        (self.out / "assets" / "search.js").write_text(
            f"(function () {{\n{engine.bundle('sitesearch')}\n{loader}}})();\n", encoding="utf-8")

# Content negotiation on Apache: a page's address without .html gives what the client asks for in Accept.
HTACCESS = """# Made by termloom build. On Apache (with mod_rewrite), a page's address without .html gives the
# page or its data, as the client asks: c/pallet with "Accept: text/turtle" is c/pallet.ttl.
AddType text/turtle .ttl
AddType application/ld+json .jsonld
AddType application/json .json
AddType text/markdown .md
<IfModule mod_rewrite.c>
RewriteEngine On
RewriteCond %{HTTP_ACCEPT} text/turtle
RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.ttl [L]
RewriteCond %{HTTP_ACCEPT} application/ld\\+json
RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.jsonld [L]
RewriteCond %{HTTP_ACCEPT} application/json
RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.json [L]
RewriteCond %{HTTP_ACCEPT} text/markdown
RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.md [L]
RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.html [L]
</IfModule>
# The term picker on other sites reads the data (api/): let it.
<IfModule mod_headers.c>
<FilesMatch "\\.json$">
Header set Access-Control-Allow-Origin "*"
</FilesMatch>
</IfModule>
"""

# Made by termloom build, for Cloudflare Pages and Netlify: the term picker on other sites may read api/.
HEADERS = """/api/*
  Access-Control-Allow-Origin: *
"""

@functools.cache
def code_version() -> str:
    """A short hash of termloom's code for the website: its version, the site's templates and scripts and the
    editor. Added to the addresses of the site's scripts and stylesheet (?v=), so that a browser that keeps
    them for a while (GitHub Pages: ten minutes) loads the new ones as soon as a page of a new build asks
    for them, rather than showing new pages with old code."""
    h = hashlib.sha1(__version__.encode())
    here = PACKAGE
    for folder in (here / "templates" / "site", here / "editor"):
        for f in sorted(folder.rglob("*")):
            if f.is_file() and "__pycache__" not in f.parts:
                h.update(f.relative_to(here).as_posix().encode() + b"\0" + f.read_bytes())
    return h.hexdigest()[:10]


RECORD = "build.json"  # in the cache folder: what the last build made, to build on it


def _day(iso: str) -> str:
    """'3 March 2026' from an ISO date."""
    from datetime import datetime

    try:
        d = datetime.fromisoformat(iso)
    except (TypeError, ValueError):
        return ""
    return f"{d.day} {d.strftime('%B')} {d.year}"


def _git_version(root: Path) -> str:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=root, capture_output=True,
                              text=True, check=True).stdout.strip()
    except Exception:  # noqa: BLE001 (no Git, or no commit: no version)
        return ""


def _word_diff(old: str, new: str) -> Markup:
    """Show only the words that changed: removed words struck through, added words highlighted."""
    a, b = re.findall(r"\S+|\s+", old), re.findall(r"\S+|\s+", new)
    out = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == "equal":
            out.append(html.escape("".join(a[i1:i2])))
            continue
        if i2 > i1:
            out.append(f"<del>{html.escape(''.join(a[i1:i2]))}</del>")
        if j2 > j1:
            out.append(f"<ins>{html.escape(''.join(b[j1:j2]))}</ins>")
    return Markup("".join(out))


def change_html(f) -> Markup:
    """One field change (diff.FieldChange) as HTML."""
    esc = lambda items: html.escape(", ".join(items))  # noqa: E731
    if len(f.old) == 1 and len(f.new) == 1:
        old, new = f.old[0], f.new[0]
        if difflib.SequenceMatcher(None, old, new).ratio() > 0.5:
            return _word_diff(old, new)
        return Markup(f"<del>{html.escape(old)}</del> → <ins>{html.escape(new)}</ins>")
    if f.old and f.new:
        return Markup(f"<del>{esc(f.old)}</del> → <ins>{esc(f.new)}</ins>")
    if f.new:
        return Markup(f"<ins>{esc(f.new)}</ins> (added)")
    return Markup(f"<del>{esc(f.old)}</del> (removed)")
