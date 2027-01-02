"""Static website generator: browse the ontology and give feedback, no server needed."""

from __future__ import annotations

import functools
import json
import re
import shutil
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlencode

from jinja2 import Environment, PackageLoader, select_autoescape
from markupsafe import Markup
from rdflib import URIRef
from rdflib.namespace import DCTERMS, SKOS

from .. import PACKAGE, __version__
from ..files.config import AIM_HELP, AIMS
from ..files.history import contributors
from ..files.namespaces import CMNS_AV
from ..files.project import SITE_MARKER, LoadedProject
from ..files.released import released
from ..files.source_files import shown_sources
from ..model.articles import find
from ..model.facts import cite
from ..model.guidance import to_html as guidance_html
from ..services.packs import SERVED, essentials
from .addresses import write_addresses
from .article_site import INLINE_SCRIPT, SPECULATION_RULES
from .feed import address as feed_address
from .feed import write_feeds
from .key_words import in_turn, key_words, named_in_definitions
from .preview import Preview
from .site_cache import RECORD, affected, build_state, load_record, remove_pages, save_record
from .site_files import (
    write_ai_readiness,
    write_downloads,
    write_improve_script,
    write_machine_files,
    write_old_pages,
    write_packs,
    write_picker,
    write_picture_views,
    write_search_index,
    write_sources,
    write_suggest_script,
    write_trees,
    write_words,
)
from .site_html import STATUS_ICONS, change_html, code_version, credit, credits, day_words, icon, nav_current
from .site_views import WHAT, ConceptView, GroupView, OntoView, SiteViews


def picture_views(cfg) -> list[dict]:
    """The saved views that are pictures (of connections), for the website: [{name, title,
    description, connections}], by title. Table views are the editor's; unreadable files are left
    out (termloom check says why)."""
    from ..files.views import ViewError, check, read_views

    out = []
    for path, text in read_views(cfg).items():
        try:
            view = check(text)
        except ViewError:
            continue
        if "connections" in view:
            out.append({"name": path.split("/")[-1][:-len(".json")], **view})
    return sorted(out, key=lambda v: v["title"].lower())


def answered_questions(results: list) -> list:
    """The questions a module answers (its competency questions that pass), the first ones for newcomers
    (onboarding) first, for "Questions this module answers" on its page."""
    passed = [r for r in results if r.status == "pass"]
    return sorted(passed, key=lambda r: not r.onboarding)


# Where a term page's "In the data" goes (under Using this term): the page engine leaves this mark, and
# entity.html puts the section there.
IN_DATA = "<!--in-data-->"


MANY_SUBJECTS = 8  # more modules than this: the home page shows them without their words, and with a filter


@dataclass
class Content:
    """What the pages say, worked out once per build."""

    views: dict[URIRef, ConceptView]
    onto: dict[URIRef, OntoView]
    groups: dict[URIRef, GroupView]
    modules: list[dict]  # {module, count, statuses, classes}
    downloads: list[dict]
    questions: dict  # module id -> the results of its competency questions
    guides: dict  # module id -> what is in it, in five steps, and what to do next (editor/guide.js)
    ai: dict  # readiness for data and AI, as the engine gives it
    picker: dict = field(default_factory=dict)  # module id -> the term picker's data

    @functools.cached_property
    def items(self) -> dict:
        """Everything that has a page of its own."""
        return {**self.views, **self.onto, **self.groups}

    @functools.cached_property
    def groups_by_name(self) -> list[GroupView]:
        return sorted(self.groups.values(), key=lambda v: (v.label.casefold(), v.url))


@dataclass
class Made:
    """What the entity pages gave, for the files made from them and for the next build. By the entity's IRI."""

    state: dict  # site_cache.build_state
    texts: dict[str, str]  # the page in words
    deps: dict[str, list]  # the entities it shows
    packdata: dict[str, dict]  # what the context packs use of it (packs.essentials): unchanged pages aren't read again
    articles: dict = field(default_factory=dict)  # each main article's line in the packs


class SiteBuilder(SiteViews):
    """Builds the website of a project into the folder `out`."""

    def __init__(self, project: LoadedProject, out: Path, preview: Preview | None = None, cache: Path | None = None):
        """`cache`: a folder to keep a record of the build in (not `out`, which is published), so that the next
        build into `out` renders only the pages that changed."""
        super().__init__(project, preview)
        self.cache = cache
        self.out = out
        self.rendered = 0  # entity pages rendered by the last build (all, or those that changed)
        self.left_out = 0  # entity pages a preview doesn't have (preview.py)
        self.ontology_pages = 0
        self.env = Environment(
            loader=PackageLoader("termloom", "templates/site"),
            autoescape=select_autoescape(["html"]),
            trim_blocks=True,
            lstrip_blocks=True,
        )
        names: dict = self.env.globals
        names.update({"inline_script": Markup(INLINE_SCRIPT), "speculation_rules": Markup(SPECULATION_RULES),
                      "icon": icon, "status_icons": STATUS_ICONS, "credit": credit, "credits": credits, "cite": cite})
        self.env.filters["change_html"] = change_html
        self.env.filters["isoday"] = day_words
        self.env.filters["contributors"] = contributors
        self.env.filters["day"] = lambda d, year=True: f"{d.day} {d:%B}" + (f" {d.year}" if year else "")
        from ..model.campaigns import load_campaigns

        # Review campaigns aren't shown in previews of pull requests: verdicts belong to the official site.
        self.campaigns = [] if preview else load_campaigns(project)[0]
        self.pictures = picture_views(project.config)
        from .data_site import DataSite

        self.datasite = DataSite(self)  # the data that uses the vocabulary, as much as each source publishes
        self.reviews_of: dict[URIRef, list] = {}
        for c in self.campaigns:
            if c.active():
                for t in c.terms:
                    self.reviews_of.setdefault(t, []).append(c)

    @functools.cached_property
    def sources(self) -> list[dict]:
        """The project's own sources (sources/*.md), as others may see them."""
        return shown_sources(self.cfg.root)

    @functools.cached_property
    def has_sources(self) -> bool:
        """Whether there is a source, so that there is a page Sources: one with a file, or named by ontology.yaml, a term, or a
        footnote."""
        return (bool(self.cfg.sources or self.sources) or any((None, p, None) in self.g for p in (DCTERMS.source, CMNS_AV.directSource))
                or any(re.search(r"^\s*\[\^[^\]\s]+\]:|\^\[", x, re.MULTILINE) for x in find(self.cfg).texts.values()))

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

    def render(self, template: str, target: str, **ctx) -> None:
        depth = target.count("/")
        root = "../" * depth
        html_text = self.env.get_template(template).render(
            cfg=self.cfg, root=root, has_feeds=bool(feed_address(self)), aims=AIMS, aim_help=AIM_HELP, version=self.version, tool_version=__version__, asset_v=code_version(),
            preview=self.preview, active_campaigns=[c for c in self.campaigns if c.active()], has_pictures=bool(self.pictures), has_reviews=bool(self.campaigns),
            has_sources=self.has_sources, has_data=bool(self.datasite), data_site=self.datasite.switch(root) if self.datasite else None, has_articles=bool(self.articles),
            mermaid=self.articles.mermaid if self.articles else None,
            built=datetime.now(UTC).strftime("%Y-%m-%d"), nav_current=nav_current(target, ctx), **ctx,
        )
        path = self.out / target
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(html_text, encoding="utf-8")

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

    # -- the build ---------------------------------------------------------------
    def build(self, full: bool = False) -> int:
        """Build the site into `out`. With a cache (and not `full`), a build into the same `out` as the last one
        renders only the entity pages that may have changed (see site_cache.affected); the rest of the site is made
        again. Anything that changes every page (settings, templates, termloom, campaigns) builds it all."""
        record = None if full or self.preview else load_record(self)
        self._start(record)
        c = self._read()
        self._overview_pages(c)
        self._module_pages(c)
        made = self._entity_pages(c, record)
        self._pages_with_scripts(c)
        self._words(c, made)
        self._machine_files(c, made)
        self._review_and_change_pages(c)
        write_search_index(self, c.views, c.onto, c.groups)
        self.ontology_pages = len(c.onto)
        if self.preview and self.preview.partial:
            from .preview import affected as affected_by_proposal
            from .preview import trim

            keep = affected_by_proposal(self, made.state, made.deps, c.items)
            self.left_out = trim(self.out, [v.url for k, v in c.items.items() if k not in keep], self.cfg.site_url)
        if self.cfg.github.enabled and not self.preview:
            from .editor_site import write_editor

            write_editor(self.cfg, self.out / "edit", version=code_version(), articles=self.articles, questions=c.questions)
        # An identifier leads to the website, never to a preview of it.
        addresses = [] if self.preview else write_addresses(self, c.items, (record or {}).get("addresses", []))
        if self.cache and not self.preview:
            save_record(self, {**made.state, "addresses": addresses, "texts": made.texts, "deps": made.deps, "packdata": made.packdata})
        return len(c.views)

    def _start(self, record: dict | None) -> None:
        """An empty folder, or the last build's when building on it (`record`), with the website's own files in it."""
        if self.out.exists() and not (self.out / SITE_MARKER).is_file() and (not self.out.is_dir() or any(self.out.iterdir())):
            raise FileExistsError(f"{self.out} holds something else than a website built by termloom, and building there would "
                                  "delete it. Choose an empty or new folder.")
        if self.cache:
            (self.cache / RECORD).unlink(missing_ok=True)  # written again at the end: a build that fails leaves none
        if record is None and self.out.exists():
            shutil.rmtree(self.out)
        (self.out / "assets").mkdir(parents=True, exist_ok=True)
        (self.out / SITE_MARKER).write_text("A website built by termloom: its .ttl files aren't the vocabulary.\n", encoding="utf-8")
        static = PACKAGE / "templates" / "site" / "static"
        for f in static.iterdir():
            shutil.copy(f, self.out / "assets" / f.name)

    def _read(self) -> Content:
        """Everything the pages say, worked out once. The downloads are written here too: the home page lists them."""
        views = {c: self.view(c) for c in self.concepts}
        self.read_articles()
        onto = {s: self.onto_view(s) for s in self.classes + self.properties + self.individuals}
        groups = {x.iri: self.group_view(x) for x in self.groups}
        modules: list[dict] = []
        for m in self.cfg.modules:
            members = [v for v in views.values() if v.module and v.module.id == m.id]
            counts = {}
            for v in members:
                counts[v.status or "unknown"] = counts.get(v.status or "unknown", 0) + 1
            modules.append({"module": m, "count": len(members), "statuses": counts,
                            "classes": sum(1 for o in onto.values() if o.is_class and o.module and o.module.id == m.id)})
        downloads = write_downloads(self, self.out / "downloads")
        if extra := self.articles.download(self.out / "downloads"):
            downloads.append(extra)
        from ..model.engine import analyze
        from ..model.pipeline import run_questions

        questions = run_questions(self.p)
        found = analyze(self.p, questions)
        return Content(views, onto, groups, modules, downloads, questions, found["guide"], found["ai"])

    def _overview_pages(self, c: Content) -> None:
        """The home page, the terms A to Z, what changed recently, and how far the vocabulary is."""
        write_ai_readiness(self, c.ai)
        subjects = self.subjects(c)
        # The words to try stand under the subjects; where those show none (many) or there is one, under the search.
        many = len(subjects) > MANY_SUBJECTS
        examples = in_turn([x["words"] for x in subjects]) if many or len(subjects) == 1 else []
        self.render("index.html", "index.html", modules=subjects, unreleased=released(self.cfg) == [], many=many, examples=examples,
                    total=len(c.views), groups=c.groups_by_name, n_classes=len(self.classes), n_properties=len(self.properties),
                    downloads=c.downloads, articles=sorted(self.articles.listed(""), key=lambda a: a["date"], reverse=True),
                    changed=[] if self.preview else self.changed_lately(c.views, c.onto))
        self.render("terms.html", "terms.html", **self.az(c.views))
        self.render("terms-by-subject.html", "terms-by-subject.html", **self.by_subject(c.views))
        if not self.preview:  # a preview has its own Changes page: what the proposal changes
            self.render("recent.html", "recent.html", days=self.recent(c.views, c.onto))
        write_feeds(self, self.changed(c.views, c.onto))
        # How far the vocabulary is: each module's steps and readiness for data and AI, for people (the
        # home page links here; api/readiness.json says the same for machines).
        self.render("progress.html", "progress.html", modules=c.modules, ai_score=c.ai["score"],
                    ai_modules={m["module"].id: c.ai["modules"].get(m["module"].id) for m in c.modules},
                    guides=c.guides)

    def subjects(self, c: Content) -> list[dict]:
        """Each module for the home page: {module, about, words: the terms to know first, all: how many there are, what}. A
        module with only an ontology shows its classes."""
        classes = [o for o in c.onto.values() if o.is_class]
        of_terms, of_classes = named_in_definitions(c.views.values()), named_in_definitions(classes)
        out = []
        for item in c.modules:
            m = item["module"]
            what, everything, named = ("terms", c.views.values(), of_terms) if item["count"] else ("classes", classes, of_classes)
            members = [v for v in everything if v.module and v.module.id == m.id]
            out.append({"module": m, "about": self.text(URIRef(self.cfg.scheme_iri(m.id)), SKOS.definition) or m.description,
                        "words": key_words(members, named), "all": len(members), "what": what})
        return out

    def _module_pages(self, c: Content) -> None:
        """Each module's page, the page of how far it is, and its terms as a spreadsheet."""
        cards = self.test_cards()
        from ..changes.spreadsheet import column_help, export, write_xlsx
        from ..model import engine

        about = column_help(self.cfg)
        sheets = {m["module"].id: write_xlsx(export(self.p, [m["module"].id]), about) for m in c.modules}
        engine.forget()
        for item in c.modules:
            m = item["module"]
            sheet = f"downloads/{m.id}.xlsx"  # the module's terms, to change in Excel and import again
            (self.out / sheet).write_bytes(sheets[m.id])
            props = sorted((o for o in c.onto.values() if not o.is_class and o.kind != "individual" and o.module
                            and o.module.id == m.id), key=lambda o: o.label.lower())
            inds = sorted((o for o in c.onto.values() if o.kind == "individual" and o.module and o.module.id == m.id),
                          key=lambda o: o.label.lower())
            tree = self.tree(m, "../")
            # The module's page is for readers; how far it is (its steps, readiness, questions, test cards) is a
            # page of its own, for its steward and the people who help.
            self.render("module-progress.html", f"m/{m.id}/progress.html", module=m, count=item["count"],
                        ai=self.module_ai_readiness(c.ai, m, "../../", tree), guide=c.guides[m.id],
                        questions=c.questions.get(m.id, []), tests=cards.get(m.id, []))
            self.render("module.html", f"m/{m.id}.html", module=m, aim=c.guides[m.id]["aim"], tree=tree, count=item["count"],
                        answers=answered_questions(c.questions.get(m.id, [])),
                        statuses=item["statuses"], scheme_definition=self.text(URIRef(self.cfg.scheme_iri(m.id)), SKOS.definition),
                        guidance=guidance_html(self.guidance().get(m.id, "")),
                        class_tree=self.class_tree(m, "../"), n_classes=item["classes"], properties=props, individuals=inds,
                        sheet=sheet, articles=self.articles.for_module(m.id, "../"),
                        groups=[v for v in c.groups_by_name if v.module and v.module.id == m.id])

    def _entity_pages(self, c: Content, record: dict | None) -> Made:
        """The page of every term, class, property, individual and group (or, building on the last build, of those that
        may have changed), and next to it the same for machines: <page>.json, .ttl, .jsonld and .md. With them, from the
        same engine: the article pages, and the saved pictures."""
        state = build_state(self, c.items)
        todo = c.items if record is None else {k: c.items[k] for k in affected(self, record, state, c.items)}
        if record is not None:
            remove_pages(self, record, state)

        def kept(what: str) -> dict:
            return {k: x for k, x in (record or {}).get(what, {}).items() if k in state["urls"]}

        made = Made(state, kept("texts"), kept("deps"), kept("packdata"))
        self.rendered = 0
        changed = record is None or state["files"] != record.get("files")
        with self.pages_engine(c.items, needed=bool(todo) or changed or bool(self.articles)) as pages:
            for key, v, page in self.entity_pages(todo, pages):
                self._entity_page(key, v, page)
                self.rendered += 1
                if page:
                    made.texts[str(key)], made.deps[str(key)] = page["text"], page["deps"]
                    made.packdata[str(key)] = essentials(json.loads(page["json"]))
            if changed:  # the saved pictures (a view changing builds it all, see site_cache.fingerprint)
                write_picture_views(self, pages, c.items)
            if pages and self.has_sources:
                write_sources(self, pages)
            self.articles.write(self, pages)  # every article page: they show the names and definitions of terms
            made.articles = self.articles.pack_lines(pages.call, SERVED) if pages else {}
        return made

    def _entity_page(self, key, v, page: dict | None) -> None:
        """One entity's page (`page`: what the editor's page engine made of it), and the same for machines."""
        changes = self.history.get(v.file) if v.file else None
        version, changed = (changes[0].sha[:7], day_words(changes[0].date)) if changes else ("", "")
        change = self.preview.by_subject.get(v.iri) if self.preview else None
        reviews = [{"campaign": rc, "links": self.review_links(v, rc)} for rc in self.reviews_of.get(key, [])]
        # "In the data" goes where the page engine left its mark (under Using this term).
        before, _, after = (page["html"] if page else "").partition(IN_DATA)
        self.render("entity.html", v.url, c=v, article=Markup(before), article_end=Markup(after),
                    feedback=self.feedback_links(v, version), repo=self.repo_links(v), change=change,
                    reviews=reviews, what=WHAT.get(v.kind, "property"), page_version=version, page_changed=changed,
                    in_data=self.datasite.for_entity(str(key), "../"), math=bool(page and page.get("math")),
                    side=self.side(v))
        if page:
            stem = self.out / v.url[:-len(".html")]
            for ext in ("json", "ttl", "jsonld"):
                stem.with_suffix(f".{ext}").write_text(page[ext], encoding="utf-8")
            # The page as Markdown, for a reader's AI chat or a document: its words, as in llms-full.txt.
            words = page["text"]
            stem.with_suffix(".md").write_text(words[1:] if words.startswith("## ") else words, encoding="utf-8")

    def _pages_with_scripts(self, c: Content) -> None:
        """The saved pictures and the term picker, and the scripts that term pages load."""
        write_old_pages(self)
        write_trees(self, c.views, c.onto)
        write_suggest_script(self)
        if self.articles:
            write_improve_script(self)
        write_words(self)
        c.picker = write_picker(self, c.views)
        self.render("picker.html", "picker.html", modules=self.cfg.modules, groups=sorted(c.groups.values(), key=lambda v: v.label.casefold()),
                    site_url=(self.cfg.site_url.rstrip("/") + "/") if self.cfg.site_url else "https://<this website>/")
        if self.pictures:
            self.render("views.html", "views.html", pictures=self.pictures)

    def _words(self, c: Content, made: Made) -> None:
        """llms-full.txt: every page in words."""
        with (self.out / "llms-full.txt").open("w", encoding="utf-8") as words:
            words.write(f"# {self.cfg.title}\n\n> Every term, class, property and individual, in words.\n\n")
            from ..model.guidance import PRECEDENCE
            from ..model.guidance import markdown as guidance_markdown

            for m in self.cfg.modules:  # what holds across a module's terms, before the terms
                if text := self.guidance().get(m.id):
                    words.write(f"## Guidance for {m.title}\n\n{PRECEDENCE}\n\n{guidance_markdown(text)}\n")
            for key in c.items:
                if str(key) in made.texts:
                    words.write(made.texts[str(key)] + "\n")

    def _machine_files(self, c: Content, made: Made) -> None:
        """The context packs, the API, the pages of the data sources, and the digest."""
        packs = write_packs(self, c.items, made.packdata, made.articles)
        write_machine_files(self, c.modules, c.views, c.onto, c.downloads, c.picker, c.questions, packs, c.groups)
        shutil.rmtree(self.out / "data", ignore_errors=True)  # a source that is gone, or shows less: its pages too
        # how many each side of a relationship has (page.js), said beside the foreign keys bound to it
        self.datasite.relationships = {k: d["relationship"] for k, d in made.packdata.items() if d.get("relationship")}
        self.datasite.write()
        from .digest import write as write_digest

        # for tools that bind data to the ontology
        write_digest(self, self.out / "api" / "digest.json", self.datasite.relationships)

    def _review_and_change_pages(self, c: Content) -> None:
        """How to give feedback, the review campaigns, and in a preview what the proposal changes."""
        self.render("feedback.html", "feedback.html")
        if self.campaigns:
            self.render("reviews.html", "reviews.html", campaigns=self.campaigns)
            for rc in self.campaigns:
                self.render("review.html", rc.page, campaign=rc, items=self.review_items(c.views, rc))
        if self.preview:
            self.render("changes.html", "changes.html", items=self.preview.items,
                        urls={**{k: v.url for k, v in c.views.items()}, **{s: o.url for s, o in c.onto.items()},
                              **{s: x.url for s, x in c.groups.items()}},
                        articles=self.articles.changed(self.preview.articles, self.preview.articles_before))
