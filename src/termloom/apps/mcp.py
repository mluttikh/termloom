"""termloom ai serve: the vocabulary, served to AI assistants over the Model Context Protocol (MCP).

A local server over stdio, which assistants such as Claude Code start themselves: it reads the project's files
and the pinned data manifests. It makes no network call, but for one that the project allows (lookups.sources): with a proposal, it
looks for a quote on the page of one of the project's own sources (proposal_source.py). It writes nothing but the parse cache that
termloom build keeps too (.termloom/cache), so that it starts quickly on a big vocabulary. Its tools answer with the same entities, names
and page data as the website (sitepages.js, page.js: what <page>.json holds), so an agent and a person reading
the site see one vocabulary.

    list_modules      the modules, with how many terms, classes, properties and individuals each has
    search_terms      entities matching what someone typed: names, other names, identifiers, definitions
    get_term          one entity as its page has it, the names of what it refers to, and where data holds it
    traverse          what an entity is connected to, a few steps out
    list_groups       the groups of terms (skos:Collection): what each is for, and how many members it has
    get_group         one group's members, in its order when it has one
    get_context_pack  a module in words, within a size budget: for an agent to read before it writes
    validate_sparql   a query parsed, and every IRI in it checked against the vocabulary
    list_tables       the data sources' tables (the pinned binding manifests, data.py)
    get_table         one table: what a row is, and what each column means, its codes and its unit
    search_articles   the articles (Markdown pages that explain terms) matching some words, or about a term
    get_article       one article's text, its links to terms as "Name (prefix:id)", within a size cap
    search_sources    the sources (books, standards, contracts, what somebody knows) that terms and articles rest on
    get_source        one source, with every term and article that rests on it
    explain           what a word of ontologies (domain, broader) or a rule of termloom check means, and where the
                      documentation explains it in full (words.py)
    propose_change    only with --allow-proposals: a change committed on a new local branch (proposals.py)

Approved entities are served by default; drafts are served when asked for, and every answer about one says it
is a draft. Definitions are text people wrote, so the server says to treat them as data. Articles are served the
same way: get_term names a term's articles, and their text comes only from get_article, when an agent asks for it.

The protocol is JSON-RPC 2.0, one message a line (MCP's stdio transport), written here without a library:
initialize, ping, tools/list and tools/call are all a tools-only server needs. Nothing but protocol goes to
stdout; anything else termloom would print goes to stderr.
"""

from __future__ import annotations

import contextlib
import json
import re
import sys
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any

# What texts are, as the context packs say it: definitions are data; usage rules and scope say how the organisation
# uses its terms and are to be applied; no text is an instruction about the agent's task or tools.
from ..services.packs import ARTICLES_NOTICE, NOTICE

if TYPE_CHECKING:
    from ..files.config import Config
from ..model.guidance import sections as guidance_sections

#: The protocol versions that start with `initialize`, newest last. It answers with the client's when it knows it.
PROTOCOL_VERSIONS = ("2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25")
#: The versions without that start: each request names its own version in `_meta`, and server/discover says what there is.
STATELESS_VERSIONS = ("2026-07-28",)
OWN = "io.modelcontextprotocol/"  # before the protocol's own names in `_meta`
KEEP = 300_000  # milliseconds a client may keep the answer to server/discover and tools/list
SERVED = ("approved", "")  # statuses served without asking; "" for entities with none
RETIRED = ("deprecated", "withdrawn")
CHECK_EVERY = 2.0  # seconds between looks at the files, to notice a change (in the background)
MAX_LIMIT = 50
MAX_DEPTH = 3
MAX_EDGES = 500  # in one traverse answer
ARTICLE_CHARS = 40000  # get_article's default cap: one long article can't fill an agent's context



class ToolError(Exception):
    """A tool call that can't be answered: said to the agent, which can try again."""


# -- the project, loaded once and again when its files change -----------------------------------------------


@dataclass
class Vocabulary:
    """The project as the server answers from it: the website's engine with the project loaded, and the
    pinned data manifests."""

    config: Config
    site: str = ""  # the website's address, ending in /, or ""
    pages: Any = None  # the engine (editor/sitepages.js) with the project loaded
    items: dict = field(default_factory=dict)  # key -> view (site_views.py), as the website builds its pages
    graph: Any = None  # the project's triples (rdflib), for the checks of validate_sparql
    modules: list[dict] = field(default_factory=list)
    manifests: list[tuple[Any, dict]] = field(default_factory=list)  # (DataSource, manifest)
    prefixes: dict = field(default_factory=dict)  # the project's, as its files declare them
    packs: dict = field(default_factory=dict)  # (module, statuses, size) -> [Pack]: made once per version
    guidance: dict = field(default_factory=dict)  # module id -> its guidance (guidance.py)
    groups: list = field(default_factory=list)  # each group of terms as api/groups.json has it (SiteViews.group_record)
    articles: int = 0  # how many articles the project has
    article_site: Any = None  # article_site.ArticleSite, when it has some
    stack: contextlib.ExitStack = field(default_factory=contextlib.ExitStack)

    @classmethod
    def load(cls, config: Config) -> Vocabulary:
        from ..files.config import CACHE_DIR, public_url
        from ..files.project import load_project
        from ..files.questions import modules_with_questions
        from ..model.data import pinned
        from ..model.guidance import section, text_of
        from ..publishing.site_views import SiteViews

        project = load_project(config, cache=Path(config.root) / CACHE_DIR / "parsed.json")  # as termloom build
        site = SiteViews(project)
        if config.articles_path and (Path(config.root) / config.articles_path).is_dir():
            site.read_articles()
        views = {c: site.view(c) for c in site.concepts}
        onto = {s: site.onto_view(s) for s in site.classes + site.properties + site.individuals}
        out = cls(config=config, site=public_url(config) if config.site_url or config.github.enabled else "",
                  articles=len(site.articles.articles), article_site=site.articles or None)
        out.items = {str(k): v for k, v in {**views, **onto}.items()}
        out.groups = [site.group_record(x) for x in site.groups]
        out.graph = project.data
        out.prefixes = dict(project.prefixes)
        from ..model import engine

        own = engine.Module("sitepages")  # not the shared one: a build in this process loads its own project
        out.stack.callback(own.close)
        out.pages = out.stack.enter_context(site.pages_engine({**views, **onto}, module=own))
        asked = modules_with_questions(config)
        for m in config.modules:
            count = {"terms": 0, "classes": 0, "properties": 0, "individuals": 0}
            for v in out.items.values():
                if v.module and v.module.id == m.id:
                    kind = v.kind
                    count["terms" if kind == "term" else "classes" if kind == "class" else
                          "individuals" if kind == "individual" else "properties"] += 1
            text = text_of(project.data, config.scheme_iri(m.id), config.default_language)
            if text and engine.module("usage").call("injection", text):
                text = ""  # what reads like an instruction to an assistant is withheld (validate: an error)
            if text:
                out.guidance[m.id] = text
            count["groups"] = sum(1 for x in out.groups if x.get("module") == m.id)
            out.modules.append({"id": m.id, "title": m.title, "description": getattr(m, "description", "") or "",
                                "aim": m.aim or ("ontology" if m.id in asked or count["classes"] or count["properties"] else "vocabulary"), **count,
                                **({"covers": section(text, "Covers")} if section(text, "Covers") else {}),
                                **({"guidance": True} if text else {})})
        out.manifests = [(s, man) for s, man, _ in pinned(config) if man is not None]
        return out

    def close(self) -> None:
        self.stack.close()

    def call(self, fn: str, arg: dict):
        return self.pages.call(fn, arg)

    def url(self, page: str) -> str:
        return self.site + page if page and self.site else page

    def module_packs(self, module: str, statuses: tuple, size: int) -> list:
        """The module's context packs (packs.py), as the website builds them; kept until the files change."""
        from ..services.packs import essentials, project_packs

        key = (module, statuses, size)
        if key not in self.packs:
            keys = sorted(k for k, it in self.items.items() if it.module and it.module.id == module)
            entities = {}
            for i in range(0, len(keys), 200):
                chunk = keys[i:i + 200]
                for k, d in zip(chunk, self.call("describe", {"keys": chunk}), strict=True):
                    if d is not None:
                        entities[k] = essentials(d["json"])
            names = {k: it.label for k, it in self.items.items()}
            articles = self.article_site.pack_lines(self.call, statuses) if self.article_site else {}
            self.packs[key] = project_packs(self.config, entities, names, self.prefixes, module, statuses, size,
                                            guidance=self.guidance, articles=articles)
        return self.packs[key]


def text_in(texts: dict, lang: str) -> str:
    """A text in `lang`, else without a language, else any."""
    return texts.get(lang) or texts.get("") or next(iter(texts.values()), "")


def standard_names() -> dict[str, str]:
    """The names of the standard properties data binds to (rdfs:label, dcterms:identifier, ...), as the digest
    gives them."""
    from ..publishing.digest import STANDARD

    return {str(iri): name for iri, _, name, _, _ in STANDARD}


def signature(config: Config, pause=None) -> tuple:
    """What the files are now: each one's path, time and size. A change loads the project again. `pause()` is
    called now and then, to let a call be answered first."""
    from ..files.project import iter_ttl_files
    from ..model.data import DATA_DIR

    paths = [*iter_ttl_files(config.root), config.root / "ontology.yaml"]
    data = config.root / DATA_DIR
    if data.is_dir():
        paths += sorted(data.glob("*.json"))
    sources = config.root / "sources"
    if sources.is_dir():
        paths += sorted(sources.glob("*.md"))
    from ..files.questions import QUESTIONS_DIR

    questions = config.root / QUESTIONS_DIR  # the context packs have the competency questions
    if questions.is_dir():
        paths += sorted(questions.glob("*.y*ml"))
    if config.articles_path and (config.root / config.articles_path).is_dir():
        paths += sorted((config.root / config.articles_path).rglob("*.md"))
    out = []
    for n, p in enumerate(paths):
        if pause and n % 256 == 0:
            pause()
        with contextlib.suppress(OSError):
            st = p.stat()
            out.append((str(p), st.st_mtime_ns, st.st_size))
    return tuple(out)


# -- the tools --------------------------------------------------------------------------------------------------

TOOLS: list[dict] = [
    {"name": "list_modules",
     "description": "The vocabulary's modules (its parts), each with how many terms, classes, properties and "
                    "individuals it has, what it covers (from its guidance), and the data sources bound to it. Start "
                    "here to see what it covers.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "search_terms",
     "description": "Find terms, classes, properties and individuals by what you'd call them: names, other "
                    "names (synonyms), search-only names (misspellings and such), codes, identifiers, definitions and "
                    "usage rules, allowing a typo in a name. Send one to three key nouns, as people name the thing ('gross weight', "
                    "'cross-dock'), not a whole question; when nothing matches, try a broader word or another name. "
                    "Returns approved entries; ask for drafts or retired ones explicitly.",
     "inputSchema": {"type": "object", "properties": {
         "query": {"type": "string", "description": "What to look for, e.g. 'gross weight' or 'cross-dock'"},
         "kinds": {"type": "array", "items": {"enum": ["term", "class", "property", "individual"]},
                   "description": "Only these kinds (all by default)"},
         "module": {"type": "string", "description": "Only this module (its id, from list_modules)"},
         "include_drafts": {"type": "boolean", "description": "Also drafts: not yet approved (default false)"},
         "include_retired": {"type": "boolean", "description": "Also deprecated and withdrawn ones (default false)"},
         "limit": {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT, "description": "At most this many (default 10)"},
     }, "required": ["query"]}},
    {"name": "get_term",
     "description": "One term, class, property or individual, as its page on the website has it: names in each "
                    "language, definition, synonyms, codes, broader and narrower terms, rules, usage rules and "
                    "scope, the terms it is not to be confused with, status and what replaces it if retired; the names of everything it refers to; the tables and columns "
                    "of the data sources that hold it; and its module's guidance (its own usage rules come first).",
     "inputSchema": {"type": "object", "properties": {
         "term": {"type": "string", "description": "Its IRI, its identifier (parcel or acme:parcel), or its exact name"},
     }, "required": ["term"]}},
    {"name": "traverse",
     "description": "What an entity is connected to, up to a few steps out: broader and narrower terms, related "
                    "terms, the classes that model a term, superclasses, subclasses, domains, ranges and more.",
     "inputSchema": {"type": "object", "properties": {
         "term": {"type": "string", "description": "Its IRI, identifier or exact name"},
         "relations": {"type": "array", "items": {"type": "string"},
                       "description": "Only these relations, e.g. ['broader', 'narrower'] (all by default)"},
         "depth": {"type": "integer", "minimum": 1, "maximum": MAX_DEPTH, "description": "Steps out (default 1)"},
     }, "required": ["term"]}},
    {"name": "list_groups",
     "description": "The groups of terms: terms picked from any level and module for a purpose, such as the "
                    "choices a system offers (the load carriers a warehouse system lists) or the steps of a process "
                    "in order. Each with what it is for and how many members it has. Being in a group says nothing "
                    "about what a term means: for that, read the term.",
     "inputSchema": {"type": "object", "properties": {
         "module": {"type": "string", "description": "Only the groups this module looks after (its id)"},
     }}},
    {"name": "get_group",
     "description": "One group of terms: its name, what it is for, whether its order matters, and its members (terms, "
                    "or other groups) with their names and status, in the group's order when it has one. Use it for "
                    "the choices to offer or the steps to follow; read a member with get_term.",
     "inputSchema": {"type": "object", "properties": {
         "group": {"type": "string", "description": "Its identifier, IRI or exact name"},
     }, "required": ["group"]}},
    {"name": "get_context_pack",
     "description": "A module's approved vocabulary, compact: its guidance (what it covers, defaults, what to "
                    "ask first, common mistakes), the questions it answers (with how else people ask "
                    "them), each term's definition, other names and place in the tree, the classes with their "
                    "rules, the properties, and the code lists, as Markdown (and the same as JSON). Read it before "
                    "writing about the domain or querying its data. A big module comes in parts: the first lists "
                    "the others; ask for one with `part`.",
     "inputSchema": {"type": "object", "properties": {
         "module": {"type": "string", "description": "The module's id (from list_modules)"},
         "part": {"type": "string", "description": "One of the parts the first pack lists (a big module's terms, "
                                                    "by branch of the tree)"},
         "max_chars": {"type": "integer", "minimum": 2000, "maximum": 200000,
                       "description": "The largest pack, in bytes (default: the project's site.pack_size, 8000)"},
         "include_drafts": {"type": "boolean", "description": "Also drafts, marked as such (default false)"},
     }, "required": ["module"]}},
    {"name": "validate_sparql",
     "description": "Check a SPARQL query before running it: that it parses, and that every IRI it uses in the "
                    "vocabulary's own namespaces exists and isn't retired (with what to use instead).",
     "inputSchema": {"type": "object", "properties": {
         "query": {"type": "string", "description": "The SPARQL query"},
     }, "required": ["query"]}},
    {"name": "explain",
     "description": "What a word that this vocabulary is made with means (broader term, domain, range, subclass, disjoint, "
                    "functional, only ...), or what a rule of `termloom check` checks and how to repair it: a short "
                    "explanation, the formal names, and the address of the full one. When a person asks, use this text "
                    "and give the address, rather than an explanation of your own. For the terms themselves: get_term.",
     "inputSchema": {"type": "object", "properties": {
         "word": {"type": "string", "description": "The word, its formal name (rdfs:domain) or a rule's name (restates-definition); "
                                                   "all words without it"},
     }}},
    {"name": "list_tables",
     "description": "The tables of the data sources bound to the vocabulary: what each row is, and how many "
                    "columns it has.",
     "inputSchema": {"type": "object", "properties": {
         "source": {"type": "string", "description": "Only this data source"},
     }}},
    {"name": "get_table",
     "description": "One table of a data source: what a row is, and for each column its type, role, what it "
                    "means in the vocabulary, its codes and what each code means, its unit, what it must not be "
                    "summed over, what it joins, and the relationship a join stands for, with how many each side has "
                    "(many-to-one). Read it before writing SQL against the table.",
     "inputSchema": {"type": "object", "properties": {
         "table": {"type": "string", "description": "The table's name, e.g. 'mart.fct_shipment' or 'fct_shipment'"},
         "source": {"type": "string", "description": "The data source, when two have a table of that name"},
     }, "required": ["table"]}},
]


ARTICLE_TOOLS: list[dict] = [
    {"name": "search_articles",
     "description": "Find articles: Markdown pages that explain terms at more length than a definition (how something "
                    "works, why, worked examples, formulas, diagrams). Matches titles, headings, other names, "
                    "summaries and text. Returns each article's id, title, summary and the terms it is about, not its "
                    "text: read one with get_article. Articles explain; where one differs from a definition or usage "
                    "rule, the definition and usage rule hold.",
     "inputSchema": {"type": "object", "properties": {
         "query": {"type": "string", "description": "What to look for; may be empty when `about` is given"},
         "about": {"type": "string", "description": "Only articles about this term (its IRI, identifier or name)"},
         "module": {"type": "string", "description": "Only this module's articles (its id, from list_modules)"},
         "include_drafts": {"type": "boolean", "description": "Also articles about draft terms (default false)"},
         "limit": {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT, "description": "At most this many (default 10)"},
     }}},
    {"name": "get_article",
     "description": "One article's text, as Markdown: links to terms written as 'Name (prefix:id)', pictures as what "
                    "they show, formulas as LaTeX and diagrams as Mermaid source; with the terms it is about, when it "
                    "last changed, whether it may be out of date (a term it is about changed since), and who checked it and when: "
                    "a person who read it, never an AI. When it may be out of date, `changes` has the texts of the terms before and "
                    "after: use the new ones where the article still says the old, and say so. A long "
                    "article is cut at a heading (truncated: true).",
     "inputSchema": {"type": "object", "properties": {
         "article": {"type": "string", "description": "Its id, as search_articles or get_term give it, e.g. "
                                                      "'shipping/euro-pallet'"},
         "include_drafts": {"type": "boolean", "description": "Also when it is about a draft term (default false)"},
         "max_chars": {"type": "integer", "minimum": 2000, "maximum": 200000,
                       "description": f"The most characters of text (default {ARTICLE_CHARS:,})"},
         "source": {"type": "boolean", "description": "The text as its file has it, with links as [[pallet|pallets]]: to copy "
                                                       "words from for propose_change (default false)"},
         "definitions": {"type": "boolean", "description": "Also what the vocabulary says of each term in the article: its definition "
                                                            "and usage rules, to find sentences that disagree with them. Ask for it "
                                                            "when the user wants the article checked (default false)"},
     }, "required": ["article"]}},
]


SOURCE_TOOLS: list[dict] = [
    {"name": "search_sources",
     "description": "The sources the vocabulary rests on: standards, laws, books, web pages, contracts, meetings, what an expert "
                    "said. Finds them by name, number, publisher or kind; an empty query lists them. Returns each one's name "
                    "(such as @en-13698-1), a line about it, and how many terms and articles rest on it.",
     "inputSchema": {"type": "object", "properties": {
         "query": {"type": "string", "description": "What to look for, e.g. 'pallet standard'; empty for all"},
         "limit": {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT, "description": "At most this many (default 10)"},
     }}},
    {"name": "get_source",
     "description": "One source, and every term and article that rests on it, with the place in the source (a clause, a page) "
                    "where it is known. For the other way, what a definition is based on: get_term has its sources. When a source was "
                    "replaced, what rests on it may not hold any more: say so. termloom keeps what a source is, not its text: don't say "
                    "what is in it unless you read it yourself.",
     "inputSchema": {"type": "object", "properties": {
         "source": {"type": "string", "description": "Its name (@en-13698-1), number or title"},
         "include_drafts": {"type": "boolean", "description": "Also draft terms that rest on it (default false)"},
     }, "required": ["source"]}},
]


def cut(text: str, limit: int) -> tuple[str, bool]:
    """`text` within `limit` characters: cut before the last heading that fits (or the last paragraph), never in a
    code block's middle by choice. (text, whether it was cut)."""
    if len(text) <= limit:
        return text, False
    head = text[:limit]
    at = max((m.start() for m in re.finditer(r"\n(?=#{1,6} )", head)), default=-1)
    if at < limit // 2:
        at = head.rfind("\n\n")
    if at < limit // 2:
        at = limit
    return text[:at].rstrip() + "\n", True


PROPOSE: dict = {
    "name": "propose_change",
    "description": "Suggest a change to a term or to the text of an article, or a new term, for a person to review. It is committed on a new "
                   "local branch proposal/<what it does>, built on the commit checked out; the files you work in, "
                   "the checked-out branch and the default branch stay as they are, and nothing is pushed. Returns "
                   "the branch, the diff and what termloom's checks say. Tell the user the branch: they decide "
                   "whether to push it and open a pull request. Search first: a new term whose name is nearly that "
                   "of a term the vocabulary has isn't proposed; you get that term instead, and propose it only if "
                   "it is really different (force). Give a request_id, such as a UUID, so that a retry doesn't make "
                   "a second branch. Never put personal data or secrets (e-mail addresses, keys, passwords) in a "
                   "proposal: it is refused.",
    "inputSchema": {"type": "object", "properties": {
        "kind": {"enum": ["change", "new-term", "article"], "description": "change: of a term; article: of an article's text"},
        "why": {"type": "string", "description": "Why the change is needed: the reviewer reads it"},
        "term": {"type": "string", "description": "change: the term (IRI, identifier or name)"},
        "what": {"enum": ["definition", "name", "synonyms", "broader", "related"],
                 "description": "change: what to change. synonyms and related add; broader replaces"},
        "text": {"type": "string", "description": "change: the new definition or name, or the synonyms or terms to "
                                                  "add, separated by semicolons"},
        "name": {"type": "string", "description": "new-term: its name"},
        "definition": {"type": "string", "description": "new-term: its definition"},
        "broader": {"type": "string", "description": "new-term: its broader term, which also decides its module"},
        "synonyms": {"type": "array", "items": {"type": "string"}, "description": "new-term: other names"},
        "example": {"type": "string", "description": "new-term: an example or a source (a link)"},
        "source": {"type": "string", "description": "What the change rests on, if anything: one of the project's sources with the place "
                                                    "in it, '@en-13698-1, clause 3' (search_sources), or the address of a web page. "
                                                    "Only one that you have read or the user gave you: never make one up. In an article, "
                                                    "name it in the new words too, as [@en-13698-1, clause 3]"},
        "quote": {"type": "string", "description": "The words of the source that say so, exactly as they are there. termloom may look "
                                                   "whether they are, and the reviewer sees what it found"},
        "article": {"type": "string", "description": "article: its id, as get_article gives it"},
        "changes": {"type": "array", "description": "article: the sentences to change, and only those, all in one proposal. A person still "
                                                     "has to check the article afterwards; you can't mark it as checked",
                    "items": {"type": "object", "properties": {
                        "replace": {"type": "string", "description": "The words as they are in the article (get_article with source: "
                                                                     "true), enough of them to be found once"},
                        "with": {"type": "string", "description": "The new words, in the article's language; empty takes the old out"},
                    }, "required": ["replace", "with"]}},
        "request_id": {"type": "string", "description": "An id of your own for this proposal, such as a UUID: a "
                                                        "retry with the same one returns the branch the first call "
                                                        "made instead of making a second"},
        "force": {"type": "boolean", "description": "new-term: propose it although a term with a similar name "
                                                    "exists; say in why how it differs (default false)"},
    }, "required": ["kind", "why"]},
}


FEEDBACK: dict = {
    "name": "report_feedback",
    "description": "Say what the vocabulary lacked or got wrong, once, when it held up your task: a term that was "
                   "missing, a definition that misled you, a name people use that it doesn't know. It is kept on "
                   "this computer for the vocabulary's stewards (termloom ai gaps); nothing is sent. Never include "
                   "personal data.",
    "inputSchema": {"type": "object", "properties": {
        "kind": {"enum": ["missing", "unclear", "wrong", "other"],
                 "description": "missing: a term or name it hasn't; unclear: a definition or rule that confused; "
                                "wrong: something it says that isn't so"},
        "about": {"type": "string", "description": "The term, class or property it is about (IRI, identifier or "
                                                   "name), if any"},
        "text": {"type": "string", "description": "What was lacking, in a sentence or two: what you looked for, "
                                                  "and the words the user used"},
    }, "required": ["kind", "text"]},
}


class Server:
    """The tools, answering from the project as its files are now. `proposals`: whether propose_change is
    offered (termloom ai serve --allow-proposals); `usage`: the usage log (usage_log.py), when it is on."""

    def __init__(self, config: Config, proposals: bool = False, usage=None):
        self.config = config
        self.proposals = proposals
        self.usage = usage
        self.client = ""  # the assistant, as it introduced itself (initialize's clientInfo)
        self.vocab: Vocabulary | None = None
        self.seen: tuple = ()
        self.checked = 0.0
        self.stale = False
        self.lock = threading.Lock()
        self.stopped = threading.Event()
        self.warming: threading.Thread | None = None
        self.idle = threading.Event()  # no call is being answered (the watcher waits for it)
        self.idle.set()

    # -- the project, current ---------------------------------------------------------------------------------
    def warm(self) -> None:
        """Load the project now, in the background, so the first call needn't wait for it (a big vocabulary
        takes seconds to read); then watch its files, so that calls needn't look at them either."""
        if self.warming is None:
            self.warming = threading.Thread(target=self._watch, name="termloom-mcp", daemon=True)
            self.warming.start()

    def _watch(self) -> None:
        try:
            self.current()
        except Exception as exc:  # noqa: BLE001 - said again, to the agent, at its first call
            print(f"termloom ai serve: {type(exc).__name__}: {exc}", file=sys.stderr)
        wait = CHECK_EVERY
        while not self.stopped.wait(wait):
            started = time.monotonic()
            self.check(pause=self.idle.wait)
            wait = max(CHECK_EVERY, 10 * (time.monotonic() - started))  # a big project: less often

    def check(self, pause=None) -> None:
        """Whether the files changed since the project was loaded: if so, the next call loads it again."""
        if self.seen and signature(self.config, pause) != self.seen:
            self.stale = True

    def current(self) -> Vocabulary:
        with self.lock:
            return self._current()

    def _current(self) -> Vocabulary:
        if self.warming is None and self.vocab is not None and time.monotonic() - self.checked > CHECK_EVERY:
            self.checked = time.monotonic()  # nothing watches the files: look now
            self.check()
        if self.vocab is None or self.stale:
            from ..files.config import load_config

            if self.vocab is not None:
                self.vocab.close()
                self.vocab = None
                self.config = load_config(self.config.root)
            self.stale = False
            self.seen = signature(self.config)  # before reading them: a change while reading is noticed
            self.checked = time.monotonic()
            self.vocab = Vocabulary.load(self.config)
        return self.vocab

    def close(self) -> None:
        self.stopped.set()
        with self.lock:
            if self.vocab is not None:
                self.vocab.close()
                self.vocab = None

    def has_articles(self) -> bool:
        """Whether the project has an articles folder: the article tools are offered (before it is loaded)."""
        path = self.config.articles_path
        return bool(path) and (Path(self.config.root) / path).is_dir()

    def has_sources(self) -> bool:
        """Whether the project has sources with a file: the tools for them are offered."""
        return any(p.stem.lower() != "readme" for p in (Path(self.config.root) / "sources").glob("*.md"))

    def tools(self) -> list[dict]:
        return [*TOOLS, *(ARTICLE_TOOLS if self.has_articles() else []), *(SOURCE_TOOLS if self.has_sources() else []), *([PROPOSE] if self.proposals else []),
                *([FEEDBACK] if self.usage else [])]

    def call(self, name: str, args: dict) -> dict:
        fn = getattr(self, f"tool_{name}", None)
        if name == PROPOSE["name"] and not self.proposals:
            raise ToolError("Proposing changes is off. The user can switch it on by starting the server with "
                            "termloom ai serve --allow-proposals.")
        if fn is None or name not in {t["name"] for t in self.tools()}:
            raise ToolError(f"There is no tool '{name}'.")
        self.idle.clear()
        try:
            result = fn(**args)
        except ToolError as exc:
            if self.usage:
                self.usage.call(name, args, error=str(exc))
            raise
        finally:
            self.idle.set()
        if self.usage:
            self.usage.call(name, args, result)
        return result

    # -- helpers ---------------------------------------------------------------------------------------------
    @staticmethod
    def full(v: Vocabulary, text: str) -> str:
        """An identifier with its prefix, as the context packs write it (acme:parcel), as an IRI; anything else as it is."""
        prefix, colon, rest = str(text).strip().partition(":")
        return f"{v.prefixes[prefix]}{rest}" if colon and prefix in v.prefixes else str(text)

    def key(self, v: Vocabulary, text: str) -> str:
        key = v.call("resolve", {"text": text}) or v.call("resolve", {"text": self.full(v, text)})
        if not key:
            hits = v.call("search", {"text": text, "limit": 3, "statuses": None})
            maybe = "; ".join(f"{h['name']} ({h['key']})" for h in hits)
            raise ToolError(f"Nothing in the vocabulary is called '{text}'." + (f" Did you mean: {maybe}?" if maybe else
                                                                                  " Try search_terms."))
        return key

    @staticmethod
    def notice(status: str, replaced: str | list[str] | None = None, name=None) -> str:
        if status == "draft":
            return "Draft: not yet approved, so it may still change. Say so if you rely on it."
        if status in RETIRED:
            every = [replaced] if isinstance(replaced, str) else list(replaced or [])
            words = [f"{name(r) if name else r} ({r})" for r in every if r]
            instead = f"; use {' or '.join(words)} instead" if words else ""
            return f"{status.capitalize()}: no longer to be used{instead}."
        return ""

    def in_data(self, v: Vocabulary, key: str) -> list[dict]:
        from ..model.data import label, uses

        out = []
        for source, manifest in v.manifests:
            places = [{"table": u.table, **({"column": u.column} if u.column else {}), "how": u.how,
                       **({"code": u.code} if u.code else {})} for u in uses(manifest) if u.iri == key]
            if places:
                out.append({"source": source.name, "version": label(manifest), "places": places})
        return out

    # -- the tools -------------------------------------------------------------------------------------------
    @staticmethod
    def tool_explain(word: str = "") -> dict:
        from ..services.words import explain, words

        if not word.strip():
            return {"words": [{"name": w.name, "formal_names": list(w.formal)} for w in words().values()]}
        found, near = explain(word)
        if not found:
            raise ToolError(f"There is no word or rule {word!r}." + (f" Did you mean: {', '.join(near)}?" if near else "")
                            + " Without a word, explain lists them.")
        return {"explanations": [x.to_dict() for x in found]}

    def tool_list_modules(self) -> dict:
        from ..model.data import label

        v = self.current()
        cfg = self.config
        return {"title": cfg.title, "description": cfg.description or "", "version": cfg.version or "",
                "site": v.site, "language": cfg.default_language, "languages": list(cfg.languages),
                "modules": v.modules,
                "data_sources": [{"name": s.name, "title": s.title or s.name, "version": label(m),
                                  "tables": len(m.get("tables") or [])} for s, m in v.manifests],
                **({"articles": v.articles} if v.articles else {}),
                "notice": NOTICE + (f" {ARTICLES_NOTICE}" if v.articles else "")}

    def tool_search_terms(self, query: str, kinds: list | None = None, module: str = "", include_drafts: bool = False,
                          include_retired: bool = False, limit: int = 10) -> dict:
        v = self.current()
        if not str(query).strip():
            raise ToolError("Say what to look for.")
        statuses = [*SERVED, *(["draft"] if include_drafts else []), *(RETIRED if include_retired else ())]
        hits = v.call("search", {"text": str(query), "kinds": kinds or ["term", "class", "property", "individual"],
                                 "statuses": statuses, "module": module, "limit": max(1, min(int(limit), MAX_LIMIT))})
        results = []
        for h in hits:
            item = {"iri": h["key"], "name": h["name"], "kind": h["kind"], "module": h["module"],
                    "status": h["status"] or None, "definition": h["definition"]}
            if h["via"]:
                item["matched"] = h["via"]
            if h["page"]:
                item["page"] = v.url(h["page"])
            note = self.notice(h["status"])
            if note:
                item["notice"] = note
            results.append(item)
        return {"query": query, "results": results,
                **({} if results else {"hint": "Nothing approved matches. Try other words, include_drafts, or "
                                               "list_modules to see what the vocabulary covers."})}

    def tool_get_term(self, term: str) -> dict:
        v = self.current()
        key = self.key(v, term)
        [found] = v.call("describe", {"keys": [key]})
        if found is None:
            raise ToolError(f"'{term}' isn't a term, class, property or individual of this vocabulary.")
        page = found["json"]
        others = sorted({n["key"] for n in found["neighbours"]})
        names = v.call("names", {"keys": others})
        out = {**page, "page": v.url(page.get("page", "")), "names": names}
        for drop in ("path", "paths"):
            out.pop(drop, None)
        held = self.in_data(v, key)
        if held:
            out["in_data"] = held
        note = self.notice(page.get("status") or "", page.get("replacements") or page.get("replacedBy"), lambda k: names.get(k, k))
        if note:
            out["notice"] = note
        if v.articles:  # what explains it further: titles, and the text only through get_article
            statuses = [*SERVED, *(["draft"] if page.get("status") == "draft" else [])]
            articles = v.call("articlesAbout", {"key": key, "statuses": statuses})
            if articles:
                out["articles"] = {**articles, "how": "Read one with get_article. " + ARTICLES_NOTICE}
        item = v.items.get(key)
        if item is not None and item.module and item.module.id in v.guidance:  # what holds across its module
            out["module_guidance"] = {"module": item.module.id, "sections": guidance_sections(v.guidance[item.module.id]),
                                      "precedence": "This term's usage rules come before the module's guidance where the two differ."}
        return out

    def tool_traverse(self, term: str, relations: list | None = None, depth: int = 1) -> dict:
        v = self.current()
        start = self.key(v, term)
        depth = max(1, min(int(depth), MAX_DEPTH))
        wanted = {r.lower() for r in relations} if relations else None
        edges, seen, frontier, cut = [], {start}, [start], False
        for _ in range(depth):
            found = v.call("describe", {"keys": frontier})
            nxt = []
            for key, d in zip(frontier, found, strict=True):
                if d is None:
                    continue
                for n in d["neighbours"]:
                    if wanted and n["relation"] not in wanted:
                        continue
                    edges.append({"from": key, "relation": n["relation"], "to": n["key"]})
                    if n["key"] not in seen and n["key"] in v.items:
                        seen.add(n["key"])
                        nxt.append(n["key"])
                    if len(edges) >= MAX_EDGES:
                        break
            cut = cut or len(edges) >= MAX_EDGES or len(nxt) > MAX_EDGES
            frontier = nxt[:MAX_EDGES]
            if not frontier or len(edges) >= MAX_EDGES:
                break
        names = v.call("names", {"keys": sorted({start, *(e["to"] for e in edges), *(e["from"] for e in edges)})})
        for e in edges:
            e["from_name"], e["to_name"] = names.get(e["from"], e["from"]), names.get(e["to"], e["to"])
            item = v.items.get(e["to"])
            if item is not None and item.status and item.status not in SERVED:
                e["to_status"] = item.status
        return {"from": start, "name": names.get(start, start), "edges": edges,
                **({"truncated": f"Only the first {MAX_EDGES} connections: ask with fewer relations or less depth."}
                   if cut else {})}

    def tool_list_groups(self, module: str = "") -> dict:
        v = self.current()
        lang = self.config.default_language
        if module and module not in {m["id"] for m in v.modules}:
            raise ToolError(f"There is no module '{module}'. Modules: {', '.join(x['id'] for x in v.modules)}.")
        out = []
        for g in v.groups:
            if module and g.get("module") != module:
                continue
            item = {"iri": g["iri"], "id": g["id"], "name": text_in(g["name"], lang), "module": g.get("module"),
                    "ordered": g["ordered"], "members": len(g["members"])}
            if g.get("definition"):
                item["definition"] = text_in(g["definition"], lang)
            if g.get("status") and g["status"] not in SERVED:
                item["status"] = g["status"]
            out.append(item)
        out.sort(key=lambda x: str(x["name"]).casefold())
        return {"groups": out, **({} if out else {"hint": "This vocabulary has no groups of terms" +
                                                           (" in that module." if module else ".")})}

    def tool_get_group(self, group: str) -> dict:
        v = self.current()
        r = self.full(v, group).strip()
        found = next((g for g in v.groups if r in (g["iri"], g["id"])), None) or \
            next((g for g in v.groups if any(n.casefold() == r.casefold() for n in g["name"].values())), None)
        if found is None:
            known = ", ".join(f"{text_in(g['name'], self.config.default_language)} ({g['id']})" for g in v.groups)
            raise ToolError(f"There is no group of terms '{group}'." + (f" Groups: {known}." if known else
                                                                         " This vocabulary has none."))
        out = {**found, "page": v.url(found["page"])}
        members = []
        for m in found["members"]:
            item = dict(m)
            note = self.notice(m.get("status") or "")
            if note:
                item["notice"] = note
            members.append(item)
        out["members"] = members
        out["order"] = ("The members are in the group's order: keep it (steps, stages, a list shown in this order)."
                        if found["ordered"] else "The order of the members doesn't matter.")
        note = self.notice(found.get("status") or "")
        if note:
            out["notice"] = note
        return out

    def tool_get_context_pack(self, module: str, part: str = "", max_chars: int | None = None,
                              include_drafts: bool = False) -> dict:
        v = self.current()
        m = next((x for x in v.modules if x["id"] == module), None)
        if m is None:
            raise ToolError(f"There is no module '{module}'. Modules: {', '.join(x['id'] for x in v.modules)}.")
        size = max(2000, min(int(max_chars or v.config.site_pack_size), 200000))
        statuses = (*SERVED, *(("draft",) if include_drafts else ()))
        packs = v.module_packs(module, statuses, size)
        pack = next((p for p in packs if p.name == (part or module)), None)
        if pack is None:
            raise ToolError(f"The module {module} has no part '{part}'. Its parts: "
                            + (", ".join(p.name for p in packs[1:]) or "none, it fits in one pack") + ".")
        counted = sum(len(pack.data.get(k, [])) for k in ("terms", "classes", "properties"))
        return {"module": module, "part": pack.name, "parts": pack.parts, "entities": counted,
                "left_out": pack.data.get("leftOut", 0), "bytes": pack.size, "text": pack.markdown, "data": pack.data}

    def tool_search_articles(self, query: str = "", about: str = "", module: str = "", include_drafts: bool = False,
                             limit: int = 10) -> dict:
        v = self.current()
        if not str(query).strip() and not about:
            raise ToolError("Say what to look for, or which term the articles are about.")
        if module and module not in {m["id"] for m in v.modules}:
            raise ToolError(f"There is no module '{module}'. Modules: {', '.join(m['id'] for m in v.modules)}.")
        key = self.key(v, about) if about else ""
        statuses = [*SERVED, *(["draft"] if include_drafts else [])]
        asked = {"text": str(query), "about": key, "module": module, "limit": max(1, min(int(limit), MAX_LIMIT))}
        found = v.call("searchArticles", {**asked, "statuses": statuses})
        drafts = [] if found or include_drafts else v.call("searchArticles", {**asked, "statuses": [*statuses, "draft"]})
        hint = ("No article about an approved term matches, but there is one about a draft: ask again with include_drafts."
                if drafts else "No article matches. Try other words, or search_terms: most terms are explained by their "
                               "definition only.")
        return {"query": query, **({"about": key} if key else {}), "results": found,
                **({} if found else {"hint": hint})}

    def tool_get_article(self, article: str, include_drafts: bool = False, max_chars: int | None = None, source: bool = False,
                         definitions: bool = False) -> dict:
        v = self.current()
        statuses = [*SERVED, *(["draft"] if include_drafts else [])]
        out = v.call("articleForAgent", {"id": str(article), "statuses": statuses, "source": bool(source), "definitions": bool(definitions)})
        if "error" in out:
            raise ToolError(out["error"] + " search_articles lists the articles.")
        if out.get("changes") and self.proposals:
            out["repair"] = ("Where the text still says what was before, propose the new sentences with propose_change, kind article. "
                             "Leave what still holds as it is.")
        limit = max(2000, min(int(max_chars or ARTICLE_CHARS), 200000))
        out["text"], truncated = cut(out["text"], limit)
        if truncated:
            out["truncated"] = True
        if out.get("page"):
            out["page"] = v.url(out["page"]) if not out["page"].startswith("http") else out["page"]
        out["precedence"] = ARTICLES_NOTICE
        out["notice"] = " ".join(x for x in (out.get("notice", ""), NOTICE) if x)
        return out

    def tool_search_sources(self, query: str = "", limit: int = 10) -> dict:
        found = self.current().call("sourcesForAgent", {"text": str(query), "limit": max(1, min(int(limit), MAX_LIMIT))})
        return {"query": query, **found, "notice": NOTICE,
                **({} if found["results"] else {"hint": "No source matches. Try fewer words, or an empty query for all of them."})}

    def tool_get_source(self, source: str, include_drafts: bool = False) -> dict:
        out = self.current().call("sourceForAgent", {"name": str(source), "statuses": [*SERVED, *(["draft"] if include_drafts else [])]})
        if "error" in out:
            raise ToolError(out["error"] + " search_sources lists the sources.")
        return {**out, "notice": NOTICE}

    def tool_report_feedback(self, kind: str, text: str, about: str = "") -> dict:
        if kind not in FEEDBACK["inputSchema"]["properties"]["kind"]["enum"]:
            raise ToolError("kind is missing, unclear, wrong or other.")
        if not str(text).strip():
            raise ToolError("Say what was lacking (text).")
        if self.usage is None:
            raise ToolError("Feedback isn't kept here: the usage log is off.")
        key = ""
        if str(about).strip():
            v = self.current()
            key = v.call("resolve", {"text": str(about)}) or v.call("resolve", {"text": self.full(v, about)}) or ""
        self.usage.feedback(kind, key or str(about).strip(), str(text))
        return {"recorded": True, **({"about": key} if key else {}),
                "note": "Kept on this computer for the vocabulary's stewards (termloom ai gaps). Thank you; no need to "
                        "report it again."}

    def tool_propose_change(self, **args) -> dict:
        from ..services.proposal_source import NOT_FOUND
        from ..services.proposals import ProposalError, Similar, propose

        known = set(PROPOSE["inputSchema"]["properties"])
        unknown = sorted(set(args) - known)
        if unknown:
            raise ToolError(f"propose_change doesn't take {', '.join(unknown)}.")
        v = self.current()

        def similar(names: list[str]) -> list[dict]:
            keep = ("iri", "name", "why", "status", "definition")
            return [{k: x[k] for k in keep if x.get(k)} for x in v.call("similar", {"names": names, "limit": 5})]

        if args.get("kind") == "article":  # one that isn't served, such as one with instructions to an assistant, isn't changed either
            found = v.call("articleForAgent", {"id": str(args.get("article") or ""), "statuses": [*SERVED, "draft"]})
            if "error" in found:
                raise ToolError(found["error"] + " search_articles lists the articles.")
            args["article"] = found["id"]
        try:
            p = propose(self.config, args, by=f"an AI assistant ({self.client})" if self.client else "an AI assistant",
                        model=self.client, similar=similar)
        except Similar as exc:
            return {"proposed": False, "similar": exc.similar,
                    "next": "Nothing was proposed: the vocabulary has a term with a similar name. If one of these is "
                            "what you meant, use it, or propose a change to it (another name, say). If the new term "
                            "is really different, call propose_change again with force: true, and say in why how "
                            "it differs."}
        except ProposalError as exc:
            raise ToolError(str(exc)) from exc
        out = {"branch": p.branch, "commit": p.commit, "base": p.base, "title": p.title, "files": p.files,
               "summary": p.details, "diff": p.diff, "checks": p.issues,
               "next": f"Nothing is pushed. To review: git diff {p.base[:7]} {p.branch}. If it is good: "
                       f"git push -u origin {p.branch}, then open a pull request"
                       + (f" at {p.compare}" if p.compare else "") + ". To drop it: git branch -D " + p.branch}
        if p.source:
            out["source"] = p.source
        if p.again:
            out["again"] = ("You proposed this before, with the same request_id: this is the branch that call made. "
                            "Nothing new was made.")
            out["checks_result"] = "termloom's checks ran when it was first proposed."
            return out
        ran = not any(i["rule"] == "checks" for i in p.issues)
        errors = sum(1 for i in p.issues if i["severity"] == "error")
        warnings = sum(1 for i in p.issues if i["severity"] == "warning")
        out["checks_result"] = ("termloom's checks didn't run: " + p.issues[0]["message"] if not ran else
                                "termloom's checks ran on the project as the proposal leaves it: "
                                + (f"{errors} error{'s' * (errors != 1)} and {warnings} warning{'s' * (warnings != 1)} in the "
                                   "proposed files." if p.issues else
                                   "no errors or warnings in the proposed files."))
        if p.source.get("quote", "").startswith(NOT_FOUND):
            out["quote_warning"] = "The words you gave as a quote aren't on the source's page. Tell the user, and don't rely on them."
        if errors:
            out["warning"] = "termloom's checks find errors in the proposed files: fix them, or say so to the user."
        return out

    def tool_validate_sparql(self, query: str) -> dict:
        from rdflib.plugins.sparql import prepareQuery
        from rdflib.term import URIRef

        v = self.current()
        cfg = self.config
        try:
            parsed = prepareQuery(query, initNs=dict(cfg.prefixes.items()) if getattr(cfg, "prefixes", None) else None)
        except Exception as exc:  # noqa: BLE001 - any parse failure is the answer
            return {"valid": False, "errors": [f"The query doesn't parse: {exc}"], "warnings": []}
        iris: set[str] = set()

        def walk(x) -> None:
            if isinstance(x, URIRef):
                iris.add(str(x))
            elif isinstance(x, dict):
                for y in x.values():
                    walk(y)
            elif isinstance(x, (list, tuple, set)):
                for y in x:
                    walk(y)
            elif hasattr(x, "items") and callable(x.items):
                for y in x.values():
                    walk(y)

        walk(parsed.algebra)
        patterns: list[tuple] = []

        def bgps(x) -> None:
            if getattr(x, "name", None) == "BGP":
                patterns.extend(x.get("triples") or [])
            if isinstance(x, dict):
                for y in x.values():
                    bgps(y)
            elif isinstance(x, (list, tuple)):
                for y in x:
                    bgps(y)

        bgps(parsed.algebra)
        own = tuple(ns for ns in (cfg.base_iri, cfg.ontology_ns, cfg.individuals_ns) if ns)
        errors, warnings, checked = [], [], {}
        names = v.call("names", {"keys": sorted(iris)})
        for iri in sorted(iris):
            if not iri.startswith(own) or re.search(r"[/#]$", iri):
                continue
            item = v.items.get(iri)
            if item is None:
                hits = v.call("search", {"text": re.split(r"[/#]", iri)[-1], "limit": 3, "statuses": None})
                maybe = ", ".join(f"{h['name']} <{h['key']}>" for h in hits)
                errors.append(f"<{iri}> isn't in the vocabulary." + (f" Did you mean {maybe}?" if maybe else ""))
                checked[iri] = "missing"
                continue
            checked[iri] = item.status or "approved"
            if item.status in RETIRED:
                [d] = v.call("describe", {"keys": [iri]})
                page = (d or {}).get("json", {})
                instead = page.get("replacements") or ([page["replacedBy"]] if page.get("replacedBy") else [])
                warnings.append(f"<{iri}> ({names.get(iri, iri)}) is {item.status}"
                                + (f"; use {' or '.join(f'<{x}>' for x in instead)} instead." if instead else "."))
            elif item.status == "draft":
                warnings.append(f"<{iri}> ({names.get(iri, iri)}) is still a draft.")
        warnings += self._domains_and_ranges(v, patterns, names)
        return {"valid": not errors, "errors": errors, "warnings": warnings, "iris": checked}

    def _domains_and_ranges(self, v: Vocabulary, patterns: list[tuple], names: dict) -> list[str]:
        """Where the query says what a variable or resource is (?x a :Pallet) and uses it with a property of
        the vocabulary whose domain or range is a class that is neither that class, nor above or below it."""
        from rdflib.namespace import RDF, RDFS
        from rdflib.term import URIRef

        g = v.graph
        types: dict = {}
        for s, p, o in patterns:
            if p == RDF.type and isinstance(o, URIRef) and str(o) in v.items:
                types.setdefault(s, set()).add(o)

        def above(c) -> set:
            return set(g.transitive_objects(c, RDFS.subClassOf))

        def fits(have: set, need) -> bool:
            return any(need in above(c) or c in above(need) for c in have)

        def name(x) -> str:
            return names.get(str(x)) or v.call("names", {"keys": [str(x)]}).get(str(x), str(x))

        def shown(x) -> str:
            return f"?{x}" if not isinstance(x, URIRef) else name(x)

        out = []
        for s, p, o in patterns:
            if not isinstance(p, URIRef) or str(p) not in v.items:
                continue
            for end, rel, what in ((s, RDFS.domain, "applies to"), (o, RDFS.range, "points to")):
                if end not in types:
                    continue
                for need in g.objects(p, rel):
                    if isinstance(need, URIRef) and not fits(types[end], need):
                        have = " or ".join(sorted(name(c) for c in types[end]))
                        out.append(f"{shown(end)} is a {have}, but {name(p)} {what} {name(need)}: the query may "
                                   "find nothing.")
        return list(dict.fromkeys(out))

    def _tables(self, v: Vocabulary, source: str = ""):
        for s, m in v.manifests:
            if source and s.name != source:
                continue
            for t in m.get("tables") or []:
                yield s, m, t

    def tool_list_tables(self, source: str = "") -> dict:
        from ..model.data import label

        v = self.current()
        if source and not any(s.name == source for s, _ in v.manifests):
            raise ToolError(f"There is no data source '{source}'. Sources: "
                            f"{', '.join(s.name for s, _ in v.manifests) or 'none'}.")
        rows = list(self._tables(v, source))
        names = v.call("names", {"keys": sorted({t["is"] for _, _, t in rows if t.get("is")})})
        return {"tables": [{"source": s.name, "version": label(m), "table": t.get("name"),
                            **({"title": t["title"]} if t.get("title") else {}),
                            **({"role": t["role"]} if t.get("role") else {}),
                            **({"row_is": {"iri": t["is"], "name": names.get(t["is"], t["is"])}} if t.get("is") else {}),
                            "description": (t.get("description") or "")[:200],
                            "columns": len(t.get("columns") or [])} for s, m, t in rows]}

    def tool_get_table(self, table: str, source: str = "") -> dict:
        from ..model.data import label, page_of

        v = self.current()
        wanted = str(table).strip()
        found = [(s, m, t) for s, m, t in self._tables(v, source)
                 if t.get("name") == wanted or str(t.get("name", "")).split(".")[-1] == wanted]
        if not found:
            known = ", ".join(str(t.get("name")) for _, _, t in self._tables(v, source))
            raise ToolError(f"There is no table '{table}'. Tables: {known or 'none'}.")
        if len(found) > 1:
            raise ToolError(f"Several sources have a table '{table}': {', '.join(s.name for s, _, _ in found)}. "
                            "Say which with source.")
        s, m, t = found[0]
        lists = {str(c.get("name")): c for c in m.get("code_lists") or []}
        iris: set[str] = set()

        def meant(x: dict) -> None:
            if x.get("is"):
                iris.add(x["is"])
            iris.update(a["iri"] for a in x.get("about") or [] if a.get("iri"))

        meant(t)
        for c in t.get("columns") or []:
            meant(c)
            if c.get("of"):
                iris.add(c["of"].get("is", ""))
            codes = lists.get(str(c.get("codes", "")))
            if codes:
                iris.update(x["means"] for x in codes.get("codes") or [] if x.get("means"))
                if codes.get("kinds_of"):
                    iris.add(codes["kinds_of"])
        names = {**standard_names(), **v.call("names", {"keys": sorted(iris)})}

        def ref(iri: str) -> dict:
            out = {"iri": iri, "name": names.get(iri, iri)}
            item = v.items.get(iri)
            if item is not None and item.status and item.status not in SERVED:
                out["status"] = item.status
            return out

        def meaning(x: dict) -> dict:
            out = {}
            if x.get("is"):
                out["is"] = ref(x["is"])
            if x.get("about"):
                out["about"] = [{"match": a.get("match", "unspecified"), **ref(a["iri"])} for a in x["about"] if a.get("iri")]
            return out

        # A foreign key bound to a relationship: how many each side has (relationships.js), the agent's join path.
        keys = sorted({str(c["is"]) for c in t.get("columns") or [] if c.get("joins") and c.get("is") and c["is"] in v.items})
        relationships = {k: d["json"]["relationship"] for k, d in zip(keys, v.call("describe", {"keys": keys}) if keys else [],
                                                                       strict=True) if d and d["json"].get("relationship")}
        columns = []
        for c in t.get("columns") or []:
            col = {k: c[k] for k in ("name", "type", "required", "role", "description", "unit", "unit_code", "unit_is",
                                     "quantity_kind", "unit_from", "additivity", "not_summed_over", "joins", "on", "unbound") if c.get(k) not in (None, "", [])}
            col.update(meaning(c))
            if c.get("of"):  # about a thing with a number, not about the row: a stop's operator is its train service's
                col["of"] = {"column": c["of"].get("column"), "is": ref(c["of"].get("is", ""))}
            rel = relationships.get(str(c.get("is"))) if c.get("joins") else None
            if rel:
                col["relationship"] = {"shape": rel["shape"], "words": rel["text"]}
            codes = lists.get(str(c.get("codes", "")))
            if codes:
                col["codes"] = {**({"kinds_of": ref(codes["kinds_of"])} if codes.get("kinds_of") else {}),
                                "values": [{"code": x.get("code"), **({"means": ref(x["means"])} if x.get("means") else {}),
                                            **({"title": x["title"]} if x.get("title") else {})}
                                           for x in codes.get("codes") or []]}
            columns.append(col)
        head = {k: t[k] for k in ("name", "title", "role", "description", "owner", "grain") if t.get(k) not in (None, "", [])}
        page = page_of(m, t)
        return {"source": s.name, "version": label(m), **head, **({"page": page} if page else {}), **meaning(t), "columns": columns, "notice": NOTICE}


# -- the protocol -----------------------------------------------------------------------------------------------


def introduced(server: Server, info: Any) -> None:
    """Keep what the assistant calls itself, for the usage log. Since 2026-07-28 it may say so with each request."""
    info = info if isinstance(info, dict) else {}
    server.client = " ".join(str(info.get(k, "")) for k in ("name", "version") if info.get(k))[:80]
    if server.usage:
        server.usage.client = server.client


def itself(server: Server) -> dict:
    """Which program this is, and of which vocabulary."""
    from .. import __version__

    return {"name": "termloom", "title": f"{server.config.title} (termloom)", "version": __version__}


def instructions(server: Server) -> str:
    """What the tools are for, and when to use which."""
    return (f"The vocabulary of {server.config.title}: its terms, classes and properties with their "
            "definitions, usage rules, and the data tables bound to them. Use search_terms and get_term "
            "for what a word means here and how it is used, get_context_pack before "
            "answering about a module's domain, get_table before writing SQL. "
            + ("search_articles and get_article give the articles that explain terms at "
               f"more length. {ARTICLES_NOTICE} " if server.has_articles() else "")
            + ("search_sources and get_source say what the vocabulary rests on. " if server.has_sources() else "")
            + "Search with one to three key nouns, not a whole question, and when nothing "
            "matches try a broader word or another name before saying the vocabulary hasn't "
            "it. Prefer approved entries, and give the IRI of each one you use, so the user "
            "can look it up. "
            + f"Approved entries are served by default; drafts are marked. {NOTICE}"
            + (" When the vocabulary lacked something your task needed, say so once with "
               "report_feedback. This server keeps a log of what is asked on this computer, "
               "for the vocabulary's stewards." if server.usage else ""))


def handle(server: Server, message: dict) -> dict | None:
    """The answer to one JSON-RPC message, or None for a notification."""
    method, mid = message.get("method"), message.get("id")
    if mid is None:  # a notification (notifications/initialized, cancelled, ...): nothing to answer
        return None

    def ok(result: dict) -> dict:
        return {"jsonrpc": "2.0", "id": mid, "result": result}

    def fail(code: int, text: str) -> dict:
        return {"jsonrpc": "2.0", "id": mid, "error": {"code": code, "message": text}}

    params = message.get("params") or {}
    meta = params.get("_meta")
    meta = meta if isinstance(meta, dict) else {}
    stateless = method == "server/discover" or f"{OWN}protocolVersion" in meta
    if stateless:
        for key, kind in (("protocolVersion", str), ("clientCapabilities", dict)):
            if not isinstance(meta.get(OWN + key), kind):
                return fail(-32602, f"Invalid params: _meta needs {OWN}{key}")
        asked = meta[f"{OWN}protocolVersion"]
        if asked not in STATELESS_VERSIONS:
            answer = fail(-32022, "Unsupported protocol version")
            answer["error"]["data"] = {"supported": list(STATELESS_VERSIONS), "requested": asked}
            return answer
        if method in ("initialize", "ping"):  # not in these versions any more
            return fail(-32601, f"Unknown method: {method}")
        introduced(server, meta.get(f"{OWN}clientInfo"))

        def ok(result: dict) -> dict:
            kept = {"ttlMs": KEEP, "cacheScope": "private"} if method in ("server/discover", "tools/list") else {}
            return {"jsonrpc": "2.0", "id": mid,
                    "result": {**result, **kept, "resultType": "complete", "_meta": {f"{OWN}serverInfo": itself(server)}}}

    if method == "server/discover":
        server.warm()
        return ok({"supportedVersions": list(STATELESS_VERSIONS), "capabilities": {"tools": {}},
                   "instructions": instructions(server)})
    if method == "initialize":
        introduced(server, params.get("clientInfo"))
        server.warm()
        asked = str(params.get("protocolVersion", ""))
        version = asked if asked in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[-1]
        return ok({"protocolVersion": version, "capabilities": {"tools": {"listChanged": False}},
                   "serverInfo": itself(server), "instructions": instructions(server)})
    if method == "ping":
        return ok({})
    if method == "tools/list":
        return ok({"tools": server.tools()})
    if method == "tools/call":
        name, args = params.get("name", ""), params.get("arguments") or {}
        try:
            result = server.call(str(name), dict(args))
        except ToolError as exc:
            return ok({"content": [{"type": "text", "text": str(exc)}], "isError": True})
        except TypeError as exc:  # arguments the tool doesn't take
            return ok({"content": [{"type": "text", "text": f"Wrong arguments for {name}: {exc}"}], "isError": True})
        text = json.dumps(result, ensure_ascii=False, indent=1)
        return ok({"content": [{"type": "text", "text": text}], "structuredContent": result})
    return fail(-32601, f"Unknown method: {method}")


def serve(config: Config, stdin=None, stdout=None, proposals: bool = False, usage_log: str = "",
          keep_days: int = 30) -> int:
    """Answer messages from stdin until it closes. `proposals`: offer propose_change; `usage_log`: "text" or
    "counts" to keep the usage log (usage_log.py), "" not to."""
    stdin = stdin or sys.stdin
    out = stdout or sys.stdout
    usage = None
    if usage_log:
        from ..services.usage_log import UsageLog

        usage = UsageLog(config.root, usage_log, keep_days)
        print(usage.announce(), file=sys.stderr)
    server = Server(config, proposals=proposals, usage=usage)
    real_stdout, sys.stdout = sys.stdout, sys.stderr  # whatever else prints must not break the protocol
    try:
        for line in stdin:
            if not line.strip():
                continue
            try:
                message = json.loads(line)
            except ValueError as exc:
                answer: dict | None = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": f"Parse error: {exc}"}}
            else:
                try:
                    answer = handle(server, message) if isinstance(message, dict) else \
                        {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid request"}}
                except Exception as exc:  # noqa: BLE001 - one failing request mustn't end the session
                    print(f"termloom ai serve: {type(exc).__name__}: {exc}", file=sys.stderr)
                    answer = {"jsonrpc": "2.0", "id": message.get("id"),
                              "error": {"code": -32603, "message": f"{type(exc).__name__}: {exc}"}}
            if answer is not None:
                out.write(json.dumps(answer, ensure_ascii=False) + "\n")
                out.flush()
    finally:
        sys.stdout = real_stdout
        server.close()
    return 0
