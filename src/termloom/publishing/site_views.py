"""What the website shows about a term, class, property, individual or group: its names, its links and where it sits, and the
lists and trees of them. Nothing here writes a page: SiteBuilder (site.py) does, and termloom ai serve, the digest and
Obsidian's cards use the same views."""

from __future__ import annotations

import hashlib
import html
import json
import re
import subprocess
from collections import Counter
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING
from urllib.parse import quote

from markupsafe import Markup
from rdflib import Literal, URIRef
from rdflib.namespace import RDFS, SKOS
from rdflib.term import Node

from ..files.config import Config, Module
from ..files.history import project_history
from ..files.project import LoadedProject, is_tombstone, status_of
from .site_html import day_words

if TYPE_CHECKING:
    from .preview import Preview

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
class TreeNode:
    ref: Ref
    children: list[TreeNode]
    under: frozenset[str] = frozenset()  # the IRIs of all below it, at every level: one with two places counts once

    def __post_init__(self) -> None:
        self.under = frozenset().union(*(n.under | {n.ref.iri} for n in self.children))

    @property
    def below(self) -> int:
        return len(self.under)


RECENT = 60  # the changes on the Changes page


def _git_version(root: Path) -> str:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=root, capture_output=True,
                              text=True, check=True).stdout.strip()
    except Exception:  # noqa: BLE001 (no Git, or no commit: no version)
        return ""


class SiteViews:
    """The views of a project's entities, and the indexes to make them."""

    def __init__(self, project: LoadedProject, preview: Preview | None = None):
        self.p = project
        self.preview = preview
        self.cfg: Config = project.config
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
        self.history: dict = {}  # file -> [Change], until read_articles reads it
        from .article_site import ArticleSite

        self.articles = ArticleSite(self, load=False)  # Markdown pages about the terms (articles.py): see read_articles

    def read_articles(self) -> None:
        """Read the articles and the Git history, which says what may be out of date in them."""
        from .article_site import ArticleSite

        self.history = project_history(self.cfg.root, [m.path.strip("/") for m in self.cfg.modules]
                                       + ([self.cfg.articles_path] if self.cfg.articles_path else []))
        self.articles = ArticleSite(self)
        self.articles.load_history(self.history)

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
                       definition=self.text(node, SKOS.definition) or self.text(node, RDFS.comment),
                       status=status_of(self.g, node))
        if node in self.onto_slugs:
            return Ref(label=self.onto_label(node), url=root + f"o/{self.onto_slugs[node]}.html", iri=str(node),
                       definition=self.text(node, SKOS.definition) or self.text(node, RDFS.comment),
                       status=status_of(self.g, node))
        if node in self.group_slugs:
            return Ref(label=self.p.label(node), url=root + f"g/{self.group_slugs[node]}.html", iri=str(node),
                       definition=self.text(node, SKOS.definition))
        if node in self.slugs:
            return Ref(
                label=self.p.label(node),
                url=root + f"c/{self.slugs[node]}.html",
                iri=str(node),
                definition=self.text(node, SKOS.definition),
                status=status_of(self.g, node),
            )
        definition = ""
        if isinstance(node, URIRef) and self.cfg.external_for(str(node)):  # an external ontology's class: its comment
            texts = [o for p in (SKOS.definition, RDFS.comment) for o in self.p.external.objects(node, p) if isinstance(o, Literal)]
            definition = next((str(o) for o in texts if o.language in (self.lang, None)), "")[:300]
        return Ref(label=self.p.label(node), url=str(node), iri=str(node), definition=definition)

    def text(self, node, prop, lang: str | None = None) -> str:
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
            definition=self.text(c, SKOS.definition),
            labels=labels,
            synonyms=synonyms,
            search_names=search_names,
            example=self.text(c, SKOS.example),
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
            definition=self.text(s, SKOS.definition) or self.text(s, RDFS.comment),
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

    def by_subject(self, views: dict, root: str = "") -> dict:
        """The Terms page by subject: each module's terms as a tree. At each level first the terms that have others below
        them, the largest first, then the rest by name. A module is open, and so is a branch with more than half of what
        its parent has: closed, it would hide most of it. `rest`: the terms that no tree has, such as the old
        identifier of a renamed term. `usual`: the status that most terms have, said once above the tree."""
        def arrange(nodes: list[TreeNode], whole: int) -> dict:
            branches = sorted((n for n in nodes if n.children), key=lambda n: (-n.below, n.ref.label.casefold()))
            return {"branches": [{"ref": n.ref, "count": n.below, "open": n.below * 2 > whole, **arrange(n.children, n.below)}
                                 for n in branches],
                    "single": [n.ref for n in nodes if not n.children]}

        modules, shown = [], set()
        for m in self.cfg.modules:
            top = TreeNode(Ref(m.title, f"{root}m/{m.id}.html", self.cfg.scheme_iri(m.id)), self.tree(m, root))
            shown |= top.under
            if top.children:
                modules.append({"ref": top.ref, "count": top.below, "open": True, **arrange(top.children, top.below)})
        statuses = Counter(v.status for v in views.values() if v.status)
        usual = statuses.most_common(1)[0][0] if statuses else ""
        rest = sorted((self.ref(c, root) for c in views if str(c) not in shown), key=lambda r: r.label.casefold())
        return {"count": len(views), "modules": modules, "rest": rest, "largest": max((m["count"] for m in modules), default=1),
                "usual": usual, "all_same": statuses[usual] == len(views)}

    def recent(self, views: dict, onto: dict) -> list[dict]:
        """The Changes page: the entities and articles whose file changed most recently (RECENT), by day, newest first."""
        found = [{**x, "date": x["changes"][0].date, "sha": x["changes"][0].sha, "message": x["changes"][0].message}
                 for x in self.changed(views, onto)]
        found.sort(key=lambda x: (x["date"], x["sha"], x["label"].casefold()), reverse=True)
        days: dict[str, dict] = {}  # day -> commit -> what it changed
        for x in found[:RECENT]:
            commit = days.setdefault(day_words(x["date"]), {}).setdefault(x["sha"], {"message": x["message"], "entities": []})
            commit["entities"].append(x)
        for commits in days.values():
            for c in commits.values():
                c["entities"].sort(key=lambda x: x["label"].casefold())
        return [{"day": d, "commits": list(commits.values())} for d, commits in days.items()]

    def changed_lately(self, views: dict, onto: dict, most: int = 3) -> list[dict]:
        """For the home page: the terms that changed last, or their classes, {label, url: the term's, day}, newest first;
        in a project without terms, whatever changed. None when all came in one change: that is the start."""
        terms = {v.label.casefold(): v.url for v in views.values()}
        found = [x for x in self.changed(views, onto) if x["what"] != "article" and (not terms or x["label"].casefold() in terms)]
        if len({x["changes"][0].sha for x in found}) < 2:
            return []
        found.sort(key=lambda x: x["label"].casefold())
        found.sort(key=lambda x: (x["changes"][0].date, x["changes"][0].sha), reverse=True)
        names: dict[str, dict] = {}
        for x in found:
            names.setdefault(x["label"].casefold(), {"label": x["label"], "url": terms.get(x["label"].casefold(), x["url"]),
                                                       "day": day_words(x["changes"][0].date)})
        return list(names.values())[:most]

    def changed(self, views: dict, onto: dict) -> list[dict]:
        """Every entity and article with a history: {label, url, what, module, module_id, changes: [Change], newest first}."""
        found = []
        for v in [*views.values(), *onto.values()]:
            changes = self.history.get(v.file) if getattr(v, "file", "") else None
            if not changes:
                continue
            what = "term" if v.kind == "term" else KIND_NAMES.get(v.kind, "property").split(" (")[0].lower()
            found.append({"label": v.label, "url": v.url, "what": what, "module": v.module.title if v.module else "",
                          "module_id": v.module.id if v.module else "", "changes": changes})
        modules = {m.id: m.title for m in self.cfg.modules}
        for a in self.articles.articles:
            changes = self.history.get(a["path"])
            if changes:
                module = self.articles.module_of(a)
                found.append({"label": a["title"], "url": self.articles.urls[a["id"]], "what": "article",
                              "module": modules.get(module, ""), "module_id": module, "changes": changes})
        return found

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

    def review_cards(self) -> dict[str, list[dict]]:
        """Per term, its review cards (editor/reviewcards.js), each step of a why linked to its page."""
        from ..model.engine import analyze

        out = {}
        for term, cards in (analyze(self.p).get("reviewCards") or {}).items():
            out[term] = [{**c, "why": [{"text": w["text"], "url": self.ref(URIRef(w["focus"]), "../").url
                                        if w.get("focus") else ""} for w in c.get("why") or []]} for c in cards]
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

    def guidance(self) -> dict[str, str]:
        """Each module's guidance (guidance.py), in the default language: module id -> text."""
        from ..model.guidance import text_of

        if getattr(self, "_guidance", None) is None:
            self._guidance = {m.id: g for m in self.cfg.modules
                              if (g := text_of(self.p.data, self.cfg.scheme_iri(m.id), self.cfg.default_language))}
        return self._guidance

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

    def provenance(self) -> list[dict]:
        """The records of AI-drafted text (provenance.py) that weren't edited before they were accepted."""
        from ..model.provenance import load

        return [r.to_dict() for r in load(self.cfg) if not r.edited]

    @contextmanager
    def pages_engine(self, every: dict, needed: bool = True, module=None):
        """The editor's sitepages.js (run by the checks engine) with the project loaded, for the pages and the
        map; `every`: every entity (key -> view), to link to. None when not `needed`. `module`: an
        engine.Module("sitepages") of the caller's own, instead of the one the process shares (termloom ai serve
        keeps its project loaded while a build in the same process loads another)."""
        if not needed:
            yield None
            return
        from ..files.source_files import shown_sources
        from ..model import engine
        from ..model.project_data import external_data
        from .site_files import source_keys, source_page

        urls = {v.iri: v.url for v in every.values()}
        urls |= {f"{self.cfg.base_iri}sources/{key}": source_page(key) for key in source_keys(shown_sources(self.cfg.root))}
        pages = module or engine.module("sitepages")
        engine.with_files(
            self.p, lambda given: pages.call("load", given),
            external=external_data(self.cfg), urls=urls,
            site=self.cfg.site_url.rstrip("/") + "/" if self.cfg.site_url else "",
            chats=self.cfg.site_ai_chats,  # asked about a page by its address: only with site.url
            before=self.preview.before if self.preview else {},  # a proposal: Lens shows what it does
            provenance=self.provenance(),  # what AI drafted, marked while it holds (provenance.py)
            articles=self.articles.engine_payload())  # for the term pages' section and the article pages (article_site.py)
        try:
            yield pages
        finally:
            pages.call("unload", {})
            pages.release()
