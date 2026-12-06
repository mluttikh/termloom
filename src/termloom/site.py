"""Static website generator: browse the ontology and give feedback, no server needed."""

from __future__ import annotations

import csv
import difflib
import hashlib
import html
import io
import json
import re
import shutil
import subprocess
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

from jinja2 import Environment, PackageLoader, select_autoescape
from markupsafe import Markup
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import OWL, RDF, RDFS, SKOS

from . import __version__
from .config import STAGES, Config, Module
from .history import contributors, project_history
from .project import LoadedProject, status_of
from .turtle import serialize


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


WHAT = {"term": "term", "class": "class", "individual": "individual"}  # what a page calls its item; else "property"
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
class Preview:
    """A site built for a proposed change (pull request) instead of the official version."""

    number: str  # pull-request number, or "" for a local preview
    items: list  # diff.ChangeItem
    official_url: str = ""  # address of the official site
    discussion_url: str = ""  # where to comment on the proposal

    @property
    def by_subject(self) -> dict:
        return {str(i.subject): i for i in self.items}

    @property
    def title(self) -> str:
        return f"proposal #{self.number}" if self.number else "proposed changes"


@dataclass
class TreeNode:
    ref: Ref
    children: list["TreeNode"]


class SiteBuilder:
    def __init__(self, project: LoadedProject, out: Path, preview: Preview | None = None):
        self.p = project
        self.preview = preview
        self.cfg: Config = project.config
        self.out = out
        self.g = project.data
        self.lang = self.cfg.default_language
        self.concepts = project.concepts()
        from .ontology import classes, properties

        self.classes = classes(self.cfg, self.g)
        self.properties = properties(self.cfg, self.g)
        self.onto_slugs = {r: str(r)[len(self.cfg.ontology_ns):] for r in self.classes + self.properties}
        from .ontology import individual_id, individuals

        self.individuals = [i for i in individuals(self.cfg, self.g) if i not in self.onto_slugs]
        self.ind_slugs = {i: individual_id(self.cfg, i) for i in self.individuals}
        self.slugs = self._make_slugs()
        self.narrower = self._narrower_index()
        self.version = _git_version(self.cfg.root)
        self.ontology_pages = 0
        self.env = Environment(
            loader=PackageLoader("termloom", "templates/site"),
            autoescape=select_autoescape(["html"]),
            trim_blocks=True,
            lstrip_blocks=True,
        )
        self.env.filters["change_html"] = change_html
        self.env.filters["isoday"] = _day
        self.env.filters["contributors"] = contributors
        self.history: dict = {}  # file -> [Change], read once in build()
        self.env.filters["day"] = lambda d, year=True: f"{d.day} {d:%B}" + (f" {d.year}" if year else "")
        from .reviews import load_campaigns

        # Review campaigns aren't shown in previews of pull requests: verdicts belong to the official site.
        self.campaigns = [] if preview else load_campaigns(project)[0]
        self.reviews_of: dict[URIRef, list] = {}
        for c in self.campaigns:
            if c.active():
                for t in c.terms:
                    self.reviews_of.setdefault(t, []).append(c)

    # -- indexes ---------------------------------------------------------------
    def _make_slugs(self) -> dict[URIRef, str]:
        slugs = {}
        base = self.cfg.base_iri
        for c in self.concepts:
            s = str(c)
            local = s[len(base):] if s.startswith(base) else ""
            if not re.fullmatch(r"[A-Za-z0-9_\-.]+", local or ""):
                local = hashlib.sha1(s.encode()).hexdigest()[:12]
            slugs[c] = local
        return slugs

    def _narrower_index(self) -> dict[URIRef, set[URIRef]]:
        idx: dict[URIRef, set[URIRef]] = {}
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
        for lit in self.g.objects(c, SKOS.altLabel):
            if isinstance(lit, Literal):
                synonyms.setdefault(lit.language or "", []).append(str(lit))
        for v in synonyms.values():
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
            example=self._text(c, SKOS.example),
            broader=self.sort_refs([self.ref(b, root) for b in self.g.objects(c, SKOS.broader)]),
            narrower=self.sort_refs([self.ref(n, root) for n in self.narrower.get(c, set())]),
            related=self.sort_refs([self.ref(r, root) for r in set(self.g.objects(c, SKOS.related)) | set(self.g.subjects(SKOS.related, c))]),
            status=status_of(self.g, c),
            path=self.first_path(c, root),
            file=str(file.relative_to(self.cfg.root)) if file else "",
        )

    # -- the ontology: classes and properties ------------------------------------
    def onto_label(self, node) -> str:
        from .ontology import label

        return label(self.g, node, self.lang)

    def in_words(self, node, root: str) -> Markup:
        """A class expression (or a named class or datatype) in words, with links to the classes."""
        from .ontology import describe

        refs: list[Ref] = []

        from .ontology import DATATYPE_NAMES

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
        from .ontology import is_class, module_of, property_kind, types_of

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

    def class_tree(self, module: Module, root: str) -> list[TreeNode]:
        from .ontology import module_of

        members = {c for c in self.classes if (m := module_of(self.cfg, self.g, c)) is not None and m.id == module.id}

        def build(c, seen):
            kids = [k for k in self.g.subjects(RDFS.subClassOf, c) if k in members and k not in seen]
            return TreeNode(self.ref(c, root), sorted((build(k, seen | {k}) for k in kids),
                                                      key=lambda n: n.ref.label.lower()))

        tops = [c for c in members if not (set(self.g.objects(c, RDFS.subClassOf)) & members)]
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

        tops = [build(c, {c}) for c in members if is_top(c)]
        return sorted(tops, key=lambda n: n.ref.label.lower())

    # -- feedback ----------------------------------------------------------------
    def feedback_links(self, v: ConceptView | OntoView) -> dict[str, str]:
        gh = self.cfg.github
        if not gh.enabled:
            return {}
        base = f"{gh.url}/issues/new?"
        page = (self.cfg.site_url.rstrip("/") + "/" + v.url) if self.cfg.site_url else v.url
        term = f"{v.label} ({v.iri})"
        common = {"concept": term, "page": page, "version": self.version or "unknown"}

        def url(template: str, title: str, **fields) -> str:
            return base + urlencode({"template": template, "title": title, **common, **fields})

        links = {
            "comment": url("term-comment.yml", f"[comment] {v.label}", current=v.definition),
            "change": url("suggest-change.yml", f"[change] {v.label}", current=v.definition),
        }
        if v.kind == "term":
            links["new"] = url("new-term.yml", f"[new term] under {v.label}", parent=term)
        return links

    def review_links(self, v: ConceptView, campaign) -> dict[str, str]:
        """GitHub issue-form links for each verdict on a term in a campaign."""
        gh = self.cfg.github
        if not gh.enabled:
            return {}
        page = (self.cfg.site_url.rstrip("/") + "/" + v.url) if self.cfg.site_url else v.url
        common = {"template": "review.yml", "title": f"[review] {v.label}", "review": campaign.id,
                  "concept": f"{v.label} ({v.iri})", "page": page, "version": self.version or "unknown"}
        return {verdict: f"{gh.url}/issues/new?" + urlencode({**common, "verdict": verdict})
                for verdict in ("Looks good", "Needs a change", "Not sure")}

    def review_items(self, views: dict, campaign) -> list[dict]:
        return [{"c": views[t], "links": self.review_links(views[t], campaign)} for t in campaign.terms if t in views]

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
        for t in self.g:
            g.add(t)
        for c, b in self.g.subject_objects(SKOS.broader):
            g.add((b, SKOS.narrower, c))
        for c, s in self.g.subject_objects(SKOS.topConceptOf):
            g.add((s, SKOS.hasTopConcept, c))
        if self.cfg.version:
            for s in self.g.subjects(RDF.type, SKOS.ConceptScheme):
                g.add((s, OWL.versionInfo, Literal(self.cfg.version)))
        if self.onto_slugs:
            from .ontology import header

            g += header(self.cfg)
        return g

    def render(self, template: str, target: str, **ctx) -> None:
        depth = target.count("/")
        root = "../" * depth
        html_text = self.env.get_template(template).render(
            cfg=self.cfg, root=root, stages=STAGES, version=self.version, tool_version=__version__,
            preview=self.preview, active_campaigns=[c for c in self.campaigns if c.active()],
            built=datetime.now(timezone.utc).strftime("%Y-%m-%d"), **ctx,
        )
        path = self.out / target
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(html_text, encoding="utf-8")

    def build(self) -> int:
        if self.out.exists():
            shutil.rmtree(self.out)
        (self.out / "assets").mkdir(parents=True)
        static = Path(__file__).parent / "templates" / "site" / "static"
        for f in static.iterdir():
            shutil.copy(f, self.out / "assets" / f.name)

        views = {c: self.view(c) for c in self.concepts}
        self.history = project_history(self.cfg.root, [m.path.strip("/") for m in self.cfg.modules])
        modules = []
        for m in self.cfg.modules:
            members = [v for v in views.values() if v.module and v.module.id == m.id]
            counts = {}
            for v in members:
                counts[v.status or "unknown"] = counts.get(v.status or "unknown", 0) + 1
            modules.append({"module": m, "count": len(members), "statuses": counts})

        onto = {s: self.onto_view(s) for s in self.classes + self.properties + self.individuals}
        for item in modules:
            m = item["module"]
            item["classes"] = sum(1 for o in onto.values() if o.is_class and o.module and o.module.id == m.id)
            item["properties"] = sum(1 for o in onto.values() if not o.is_class and o.module and o.module.id == m.id)
        downloads = self.write_downloads()
        self.render("index.html", "index.html", modules=modules, total=len(views),
                    n_classes=len(self.classes), n_properties=len(self.properties), downloads=downloads)
        from .pipeline import readiness, run_questions

        questions = run_questions(self.p)
        ready = readiness(self.p, questions=questions)
        from .spreadsheet import column_help, export, write_xlsx

        for item in modules:
            m = item["module"]
            sheet = f"downloads/{m.id}.xlsx"  # the module's terms, to change in Excel and import again
            (self.out / sheet).write_bytes(write_xlsx(export(self.p, [m.id]), column_help(self.cfg)))
            props = sorted((o for o in onto.values() if not o.is_class and o.kind != "individual" and o.module
                            and o.module.id == m.id), key=lambda o: o.label.lower())
            inds = sorted((o for o in onto.values() if o.kind == "individual" and o.module and o.module.id == m.id),
                          key=lambda o: o.label.lower())
            self.render("module.html", f"m/{m.id}.html", module=m, tree=self.tree(m, "../"), count=item["count"],
                        readiness=ready.get(m.id), questions=questions.get(m.id, []),
                        statuses=item["statuses"], scheme_definition=self._text(URIRef(self.cfg.scheme_iri(m.id)), SKOS.definition),
                        class_tree=self.class_tree(m, "../"), n_classes=item["classes"], properties=props, individuals=inds,
                        sheet=sheet)
        # Every page, and next to it the same for machines: <page>.json, .ttl and .jsonld; and llms-full.txt.
        with (self.out / "llms-full.txt").open("w", encoding="utf-8") as full:
            full.write(f"# {self.cfg.title}\n\n> Every term, class, property and individual, in words.\n\n")
            for key, v, page in self.entity_pages({**views, **onto}):
                change = self.preview.by_subject.get(v.iri) if self.preview else None
                reviews = [{"campaign": rc, "links": self.review_links(v, rc)} for rc in self.reviews_of.get(key, [])]
                self.render("entity.html", v.url, c=v, article=Markup(page["html"] if page else ""), feedback=self.feedback_links(v),
                            repo=self.repo_links(v), change=change, reviews=reviews, what=WHAT.get(v.kind, "property"))
                if page:
                    stem = self.out / v.url[:-len(".html")]
                    for ext in ("json", "ttl", "jsonld"):
                        stem.with_suffix(f".{ext}").write_text(page[ext], encoding="utf-8")
                    full.write(page["text"] + "\n")
        self.write_machine_files(modules, views, onto, downloads)
        self.render("feedback.html", "feedback.html")
        if self.campaigns:
            self.render("reviews.html", "reviews.html", campaigns=self.campaigns)
            for rc in self.campaigns:
                self.render("review.html", rc.page, campaign=rc, items=self.review_items(views, rc))
        if self.preview:
            self.render("changes.html", "changes.html", items=self.preview.items,
                        urls={**{c: v.url for c, v in views.items()}, **{s: o.url for s, o in onto.items()}})
        self.write_search_index(views, onto)
        self.ontology_pages = len(onto)
        if self.cfg.github.enabled and not self.preview:
            from .editing import write_editor

            write_editor(self.cfg, self.out / "edit", ready)
        return len(views)

    def entity_pages(self, items: dict):
        """(key, view, page) for the page of every term, class, property and individual in `items` (key -> view):
        the editor's entity page (editor/page.js, run by the checks engine), so the website and the editor show
        the same page. page: {html: its <article>, json, ttl, jsonld, text} (editor/sitepages.js render). A few
        hundred at a time, so a big site's pages aren't all in memory."""
        from . import engine
        from .editing import external_data, settings

        root = self.cfg.root.resolve()

        def rel(path: Path) -> str:
            try:
                return path.resolve().relative_to(root).as_posix()
            except ValueError:
                return str(path)

        files = {rel(path): text for path, text in self.p.texts.items()}
        urls = {v.iri: v.url for v in items.values()}
        pages = engine.module("sitepages")
        payload = {"settings": settings(self.cfg, "github"), "files": files, "external": external_data(self.cfg), "urls": urls,
                   "site": self.cfg.site_url.rstrip("/") + "/" if self.cfg.site_url else ""}
        unreadable = pages.call("load", payload)["unreadable"]
        if unreadable:  # Turtle the editor's parser can't read: as termloom writes it (as engine.analyze)
            by_rel = {rel(path): path for path in self.p.texts}
            for path in unreadable:
                if path in by_rel and by_rel[path] in self.p.files:
                    files[path] = serialize(self.p.files[by_rel[path]], self.p.prefixes, self.cfg.languages)
            pages.call("load", payload)
        def request(v) -> dict:
            change = self.preview.by_subject.get(v.iri) if self.preview else None
            top = self.env.get_template("what-changed.html").render(change=change) if change else ""
            return {"key": v.iri, "history": [c.to_dict() for c in self.history.get(v.file, [])],
                    "repo": self.repo_links(v) or None, "file": v.file,
                    "slots": {"top": top, "connections": neighbourhood_svg(v) if v.kind == "term" else ""}}

        keys = list(items)
        try:
            for i in range(0, len(keys), 500):
                chunk = keys[i:i + 500]
                for key, page in zip(chunk, pages.call("render", {"pages": [request(items[k]) for k in chunk]}), strict=True):
                    yield key, items[key], page
        finally:
            pages.call("unload", {})
            pages.release()

    def write_machine_files(self, modules: list[dict], views: dict, onto: dict, downloads: list[dict]) -> None:
        """For programs and language models: api/index.json and api/m/<module>.json (every module, with each
        term's page and data), llms.txt (llmstxt.org) and .htaccess (content negotiation on Apache)."""
        site = self.cfg.site_url.rstrip("/") + "/" if self.cfg.site_url else ""

        def entry(v) -> dict:
            stem = v.url[:-len(".html")]
            return {"iri": str(v.iri), "id": v.slug, "name": v.label, "kind": v.kind, "status": v.status or None,
                    "page": v.url, "json": f"{stem}.json", "ttl": f"{stem}.ttl", "jsonld": f"{stem}.jsonld"}

        api = self.out / "api" / "m"
        api.mkdir(parents=True, exist_ok=True)
        index = {"title": self.cfg.title, "description": self.cfg.description or None, "version": self.cfg.version or None,
                 "site": site or None, "modules": [], "downloads": [f"downloads/{d['name']}" for d in downloads],
                 "llms": "llms.txt"}
        everything = sorted([*views.values(), *onto.values()], key=lambda v: (v.label.lower(), v.url))
        for item in modules:
            m = item["module"]

            def mine(kinds: set[str], module_id: str = m.id) -> list[dict]:
                return [entry(v) for v in everything if v.kind in kinds and v.module and v.module.id == module_id]

            data = {"id": m.id, "title": m.title, "page": f"m/{m.id}.html", "terms": mine({"term"}), "classes": mine({"class"}),
                    "properties": mine({"object", "datatype", "annotation"}), "individuals": mine({"individual"})}
            (api / f"{m.id}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            index["modules"].append({"id": m.id, "title": m.title, "page": f"m/{m.id}.html", "json": f"api/m/{m.id}.json",
                                     **{k: len(data[k]) for k in ("terms", "classes", "properties", "individuals")}})
        (self.out / "api" / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

        lines = [f"# {self.cfg.title}", ""]
        n_onto = sum(1 for o in onto.values() if o.kind != "individual")
        lines += [f"> {self.cfg.description}" if self.cfg.description else
                  f"> A shared vocabulary: {len(views)} terms{f', {n_onto} classes and properties' if n_onto else ''}, with their definitions.", ""]
        lines += [("Every term, class, property and individual has a page (HTML) and the same as data next to it: "
                   "<page>.json (what the page shows, with the summary in words), <page>.ttl (Turtle) and <page>.jsonld "
                   "(JSON-LD). For example c/<id>.html, c/<id>.json."), "", "## Modules", ""]
        for item in modules:
            m = item["module"]
            about = f" {m.description}" if getattr(m, "description", "") else ""
            classes = f", {item['classes']} classes" if item.get("classes") else ""
            lines.append(f"- [{m.title}]({site}m/{m.id}.html): {item['count']} terms{classes}.{about}")
        lines += ["", "## Data", ""]
        lines += [f"- [{d['label']}]({site}downloads/{d['name']}): everything" for d in downloads]
        lines += [f"- [API]({site}api/index.json): every module, with each term's page and data (JSON)",
                  f"- [Every term in words]({site}llms-full.txt): names, definitions and how they connect, as text", ""]
        (self.out / "llms.txt").write_text("\n".join(lines), encoding="utf-8")
        (self.out / ".htaccess").write_text(HTACCESS, encoding="utf-8")

    def write_downloads(self, d: Path | None = None, name: str = "") -> list[dict]:
        d = d or self.out / "downloads"
        d.mkdir(parents=True, exist_ok=True)
        g = self.published_graph()
        name = name or self.cfg.prefix
        files = []
        ttl = serialize(g, self.p.prefixes, self.cfg.languages)
        (d / f"{name}.ttl").write_text(ttl, encoding="utf-8")
        files.append({"name": f"{name}.ttl", "label": "Turtle (RDF)"})
        g.serialize(destination=str(d / f"{name}.jsonld"), format="json-ld", auto_compact=True)
        files.append({"name": f"{name}.jsonld", "label": "JSON-LD"})
        if len(self.p.shapes):
            (d / f"{name}-shapes.ttl").write_text(serialize(self.p.shapes, self.p.prefixes, self.cfg.languages), encoding="utf-8")
            files.append({"name": f"{name}-shapes.ttl", "label": "SHACL rules"})
        buf = io.StringIO()
        writer = csv.writer(buf)
        langs = self.cfg.languages
        writer.writerow(["id", "module", "label", "definition", "broader", "synonyms", "related", "status",
                         *[f"label@{l}" for l in langs[1:]], *[f"definition@{l}" for l in langs[1:]]])
        for c in self.concepts:
            m = self.module_of(c)
            writer.writerow([
                self.slugs[c], m.id if m else "", self.p.label(c), self._text(c, SKOS.definition),
                "; ".join(sorted(self.slugs.get(b, str(b)) for b in self.g.objects(c, SKOS.broader))),
                "; ".join(sorted(str(a) for a in self.g.objects(c, SKOS.altLabel) if getattr(a, "language", None) in (None, self.lang))),
                "; ".join(sorted(self.slugs.get(r, str(r)) for r in self.g.objects(c, SKOS.related))),
                status_of(self.g, c),
                *[self._label_exact(c, l) for l in langs[1:]],
                *[self._text_exact(c, SKOS.definition, l) for l in langs[1:]],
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

    def write_search_index(self, views: dict, onto: dict | None = None) -> None:
        """The site's search (editor/sitesearch.js): an index in small files under search/, which the search box
        loads as it needs them, and assets/search.js, which finds in them as the editor's Finder does."""
        from . import engine

        entries = []
        for v in views.values():
            entries.append({"l": v.label, "o": [x for lang, x in v.labels.items() if lang != self.lang],
                            "s": [s for syns in v.synonyms.values() for s in syns], "d": v.definition,
                            "u": v.url, "m": v.module.title if v.module else "", "x": v.status})
        for o in (onto or {}).values():
            entries.append({"l": o.label, "o": [x for lang, x in o.labels.items() if lang != self.lang], "s": [],
                            "d": o.definition, "u": o.url, "x": o.status,
                            "m": (o.module.title + " · " if o.module else "") + o.kind_name.split(" (")[0].lower()})
        for path, text in engine.module("sitesearch").call("indexFiles", {"entries": entries}).items():
            target = self.out / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8")
        loader = (Path(__file__).parent / "templates" / "site" / "search" / "loader.js").read_text(encoding="utf-8")
        (self.out / "assets" / "search.js").write_text(
            f"(function () {{\n{engine.bundle('sitesearch')}\n{loader}}})();\n", encoding="utf-8")

# Content negotiation on Apache: a page's address without .html gives what the client asks for in Accept.
HTACCESS = """# Made by termloom build. On Apache (with mod_rewrite), a page's address without .html gives the
# page or its data, as the client asks: c/pallet with "Accept: text/turtle" is c/pallet.ttl.
AddType text/turtle .ttl
AddType application/ld+json .jsonld
AddType application/json .json
<IfModule mod_rewrite.c>
RewriteEngine On
RewriteCond %{HTTP_ACCEPT} text/turtle
RewriteRule ^([coi])/([^/.]+)$ $1/$2.ttl [L]
RewriteCond %{HTTP_ACCEPT} application/ld\\+json
RewriteRule ^([coi])/([^/.]+)$ $1/$2.jsonld [L]
RewriteCond %{HTTP_ACCEPT} application/json
RewriteRule ^([coi])/([^/.]+)$ $1/$2.json [L]
RewriteRule ^([coi])/([^/.]+)$ $1/$2.html [L]
</IfModule>
"""

LANGUAGE_NAMES = {
    "en": "English", "nl": "Dutch", "de": "German", "fr": "French", "es": "Spanish", "it": "Italian",
    "pt": "Portuguese", "da": "Danish", "sv": "Swedish", "no": "Norwegian", "fi": "Finnish", "pl": "Polish",
}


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
    except Exception:
        return ""


# -- neighbourhood diagram ------------------------------------------------------
def _clip(text: str, n: int = 26) -> str:
    return text if len(text) <= n else text[: n - 1] + "…"


def neighbourhood_svg(v: ConceptView, max_items: int = 8) -> str:
    """A small static diagram: broader terms | this term | narrower terms, related below."""
    W, BW, BH, GAP = 760, 200, 36, 12
    cols = {"broader": 24, "self": 280, "narrower": 536}
    broader, narrower, related = v.broader[:max_items], v.narrower[:max_items], v.related[:max_items]
    rows = max(len(broader), len(narrower), 1)
    top = 40
    side_h = rows * (BH + GAP) - GAP
    cy = top + side_h / 2
    rel_top = top + side_h + 40
    H = int(rel_top + (len(related) * (BH + GAP)) + (16 if related else -16))
    e = html.escape
    parts = [
        f'<svg class="graph" viewBox="0 0 {W} {H}" role="img" aria-label="How {e(v.label)} relates to other terms">',
        '<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="arrowhead"/></marker></defs>',
    ]
    if broader:
        parts.append(f'<text x="{cols["broader"]}" y="22" class="col">Broader</text>')
    if narrower:
        parts.append(f'<text x="{cols["narrower"]}" y="22" class="col">Narrower</text>')

    def node(x, y, ref: Ref | None, label: str, cls: str) -> str:
        inner = (f'<rect x="{x}" y="{y}" width="{BW}" height="{BH}" rx="8" class="{cls}"/>'
                 f'<text x="{x + BW / 2}" y="{y + BH / 2 + 4.5}" text-anchor="middle" class="{"me-t" if cls == "me" else "n-t"}">{e(_clip(label))}</text>')
        if ref is None:
            return inner
        return f'<a href="{e(ref.url)}"><title>{e(ref.label)}: {e(ref.definition)}</title>{inner}</a>'

    def ys(n):
        start = cy - (n * (BH + GAP) - GAP) / 2
        return [start + i * (BH + GAP) for i in range(n)]

    for y, r in zip(ys(len(broader)), broader):
        parts.append(f'<path d="M{cols["broader"] + BW} {y + BH / 2} C {cols["self"] - 30} {y + BH / 2}, {cols["broader"] + BW + 30} {cy}, {cols["self"]} {cy}" class="edge" marker-end="url(#arr)"/>')
        parts.append(node(cols["broader"], y, r, r.label, "n"))
    for y, r in zip(ys(len(narrower)), narrower):
        parts.append(f'<path d="M{cols["self"] + BW} {cy} C {cols["narrower"] - 30} {cy}, {cols["self"] + BW + 30} {y + BH / 2}, {cols["narrower"]} {y + BH / 2}" class="edge" marker-end="url(#arr)"/>')
        parts.append(node(cols["narrower"], y, r, r.label, "n"))
    if len(v.narrower) > max_items:
        parts.append(f'<text x="{cols["narrower"]}" y="{top + side_h + 18}" class="col">+{len(v.narrower) - max_items} more</text>')
    if related:
        parts.append(f'<text x="{cols["self"] + BW / 2 + 8}" y="{rel_top - 14}" class="col">Related</text>')
    for i, r in enumerate(related):
        y = rel_top + i * (BH + GAP)
        parts.append(f'<path d="M{cols["self"] + BW / 2} {cy + BH / 2} V {y}" class="edge rel"/>' if i == 0 else "")
        parts.append(node(cols["self"], y, r, r.label, "n rel"))
    parts.append(node(cols["self"], cy - BH / 2, None, v.label, "me"))
    if not (broader or narrower or related):
        parts.append(f'<text x="{W / 2}" y="{cy + BH}" text-anchor="middle" class="col">No links to other terms yet</text>')
    parts.append("</svg>")
    return "".join(parts)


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
