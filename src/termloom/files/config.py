"""Project configuration (``ontology.yaml``)."""

from __future__ import annotations

import difflib
import os
import re
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

import yaml

CONFIG_FILE = "ontology.yaml"
CACHE_DIR = ".termloom/cache"  # what termloom keeps between runs (it ignores itself in Git)

# What a module is for. Keys are stored in ontology.yaml, labels are shown to people.
AIMS: dict[str, str] = {
    "vocabulary": "Shared words",
    "ontology": "An ontology",
}
# What each aim means, in one line, wherever its name is shown to readers.
AIM_HELP: dict[str, str] = {
    "vocabulary": "people use the same words, with the same meaning",
    "ontology": "shared words, and also classes, relations and rules to record facts with",
}


# Every setting in ontology.yaml: (key, default, description). The documentation's settings reference
# is generated from this list, and a test checks that load_config reads nothing that isn't in it.
SETTINGS: list[tuple[str, str, str]] = [
    ("title", "(required)", "The vocabulary's name, shown on the website and in issues."),
    ("description", '""', "One or two sentences about the vocabulary, shown on the website's home page."),
    ("base_iri", "(required)", "Start of every term's identifier: a term's IRI is `base_iri` + its id. Must end with "
     "`/` or `#`. It can change until the first release, with `termloom refactor address`: that changes every file that says it. Under "
     "`site.url`, the identifiers [open in a browser](../guides/stewards/publishing.md#identifiers-that-open)."),
    ("prefix", "(required)", "Short name for `base_iri` in Turtle files and messages, such as `acme` in `acme:pallet`."),
    ("version", '""', "The version of the last release, such as `1.2.0`. `termloom release prepare` sets it; it is "
     "published as `owl:versionInfo`. See [Releases](../guides/engineers/releases.md)."),
    ("license.title", '""', "The license others may use the vocabulary under, such as `CC BY 4.0`. The website shows it at the "
     "foot of every page and at the downloads, and it is in the downloads and in `api/digest.json`. See "
     "[The license and where it comes from](../guides/stewards/publishing.md#the-license-and-where-it-comes-from)."),
    ("license.url", '""', "The address of the license's text, such as `https://creativecommons.org/licenses/by/4.0/`. In RDF "
     "it is the `dcterms:license`."),
    ("sources[].title", "(required)", "What the vocabulary was made from, such as a standard or a data set that asks for "
     "credit. Shown at the foot of every page. A term's own source goes in the term, under *Sources*."),
    ("sources[].url", '""', "Its address. In RDF it is a `dcterms:source`."),
    ("creators[].name", "(required)", "Who made the vocabulary: a person or an organization, as it should be named in a citation. See "
     "[Who made it, and how to cite it](../guides/stewards/publishing.md#who-made-it-and-how-to-cite-it)."),
    ("creators[].url", '""', "Their address, such as an ORCID (`https://orcid.org/…`) or a website. In RDF it is a `dcterms:creator`."),
    ("contributors[].name", "(required)", "Who helped. Published in the downloads as `dcterms:contributor`."),
    ("contributors[].url", '""', "Their address."),
    ("publisher.name", '""', "The organization that publishes the vocabulary. Published in the downloads as `dcterms:publisher`."),
    ("publisher.url", '""', "Its address."),
    ("created", '""', "When the vocabulary was first made: a day, a month or a year, as in `2019-03-01`, `2019-03` or `2019`. A new "
     "project has the day it was made."),
    ("published_before", "false", "Whether others could use the vocabulary before it came into termloom. Then every identifier is permanent from "
     "the start, and not from the first release here: one that changes leaves a signpost. `termloom init --from` sets it."),
    ("languages", "[en]", "Languages of names and definitions. The first is the default; the others are "
     "translations."),
    ("prefixes", "{}", "Extra prefixes for links to other vocabularies, such as `wd: http://www.wikidata.org/entity/`."),
    ("shapes", "[shapes]", "Folders with SHACL rules that every term must satisfy. The editor's form follows those about how many of a field a term has: see Rules for terms."),
    ("reasoner", '""', "`hermit` or `elk`: the OWL reasoner `termloom check --only reasoner` uses, and with it the *Reasoner* "
     "workflow checks every pull request. Off by default. See [Run a reasoner](../guides/engineers/reasoner.md)."),
    ("github.repo", '""', "The repository as `owner/name`. Enables the feedback buttons, history links and the "
     "editor on the website."),
    ("github.branch", "main", "The branch the website is published from and pull requests go to."),
    ("github.path", '""', "Folder of this project inside the repository, when it isn't the repository's root."),
    ("github.host", "github.com", "`github.com`, `<company>.ghe.com`, or the address of your GitHub Enterprise Server."),
    ("github.api", '""', "The REST API address. Leave empty: it is derived from `github.host`."),
    ("site.url", '""', "Address of the published website. `termloom github setup` fills it in."),
    ("site.publishing", "branch", "`branch`: the `gh-pages` branch holds the website and a preview of every pull "
     "request. `actions`: GitHub's own Pages deployment, official website only, for organisations whose rules "
     "don't let workflows update any branch."),
    ("site.pack_size", "8000", "The largest context pack (`packs/<module>.md` on the website, `get_context_pack` in "
     "`termloom ai serve`), in bytes. A module that doesn't fit is split: its model in one pack, its terms by branch."),
    ("site.ai_chats", "[]", "AI chats each page's *Use this page* menu offers to ask about it: `claude`, `chatgpt`. "
     "The chat opens with a link to the page's Markdown, so it needs `site.url` and a website the chat can read. "
     "Off unless you list them: the reader's question goes to that service."),
    ("articles.path", "articles", "Folder of the articles: Markdown pages about the terms, with pictures, formulas "
     "and diagrams, which an article's `about` links to the terms it explains. Empty: no articles. See "
     "[Write articles](../guides/stewards/articles.md)."),
    ("articles.mermaid", "cdn", "Where the website's pages load Mermaid from, to draw the articles' diagrams: `cdn` "
     "(jsDelivr, version 12.4.1, checked against a pinned hash), `off` (diagrams are shown as their text), or a "
     "file of the project such as `vendor/mermaid.min.js`, served from the website."),
    ("ontology.iri", "<base_iri>ontology/", "Namespace of the ontology's classes and properties: a class's IRI is "
     "this + its id, e.g. `…/def/ontology/Pallet`. Must end with `/` or `#`. Choose it before adding the first "
     "class."),
    ("individuals.iri", "<base_iri>id/", "Namespace of the ontology's individuals (named things, such as a "
     "particular carrier or a transport mode): an individual's IRI is this + its id. When `base_iri` ends with "
     "`/def/`, the default is the `/id/` next to it, as is usual. Must end with `/` or `#`."),
    ("individuals.prefix", "<prefix>id", "Short name for `individuals.iri`, such as `acmeid` in `acmeid:speedy-freight`."),
    ("ontology.prefix", "<prefix>o", "Short name for `ontology.iri`, such as `acmeo` in `acmeo:Pallet`."),
    ("ontology.title", "<title> ontology", "The ontology's name, in the generated `owl:Ontology` header."),
    ("ontology.imports", "[]", "IRIs of other ontologies this one imports (`owl:imports`), such as "
     "`https://www.w3.org/ns/org`."),
    ("feedback.endpoint", '""', "Address of the feedback bot. When set, the website's buttons open a form on the "
     "page itself; when empty, they open GitHub's issue forms."),
    ("feedback.turnstile_site_key", '""', "Optional Cloudflare Turnstile site key, for spam protection on the "
     "website's forms."),
    ("feedback.notify", "false", "Offer an email field on the website's forms, so senders hear about replies and "
     "when their feedback is closed. Needs email set up in the feedback bot and the notify-senders workflow; see "
     "[Feedback bot](../guides/admins/feedback-bot.md#email-notifications)."),
    ("review.waiting_days", "5", "Working days a suggestion or pull request may wait for a decision. After that it "
     "is escalated: to the module's steward, and when it waited twice as long (or the module has none) to "
     "`review.escalate_to`. The Workspace shows how long each has waited. See "
     "[Approve major changes](../guides/stewards/approval.md#waiting-too-long)."),
    ("review.escalate_to", '""', "GitHub user (`@name`) or team who decides what waited too long with the steward: "
     "the maintainers. They also approve what no steward can: a steward's own major changes, and changes to the "
     "settings, the SHACL rules and the workflows. Empty: only the steward is asked. See "
     "[Approve major changes](../guides/stewards/approval.md#when-the-steward-is-the-author)."),
    ("review.steward_approval", "required", "What the *Steward approval* check does with a major change. `required`: it "
     "fails until the steward has approved, and someone else approves a steward's own change. `others`: a steward's "
     "own change passes, and everyone else's needs the steward. `advisory`: it says who should approve, and never "
     "fails. See [Choose how strict the check is](../guides/stewards/approval.md#choose-how-strict-the-check-is)."),
    ("foundation", "none", "The top-level ontology that the project's classes build on: `bfo` (Basic Formal Ontology), `cco` (BFO with the "
     "Common Core Ontologies) or `iof` (BFO with IOF Core). `termloom external foundation` sets it and puts the copies in "
     "`external/`. See [Build on a foundation](../guides/engineers/foundation.md)."),
    ("external[].prefix", "(required)", "Short name of an ontology or vocabulary used read-only, such as `schema`. "
     "Its classes, properties and terms are in `external/<prefix>.ttl`; add one with `termloom external add`."),
    ("external[].namespace", "(required)", "The start of its identifiers, such as `https://schema.org/`."),
    ("external[].title", "the prefix", "Its name, shown in the editor."),
    ("external[].names_only", "false", "Whether its copy has only names and codes, without definitions and links: for one whose license "
     "doesn't allow more (`termloom external add … --names-only`)."),
    ("external[].version", '""', "The version of the copy, for an ontology that `termloom external foundation` put there."),
    ("external[].source", '""', "Where `termloom external add` downloaded it from, to update it later."),
    ("data[].name", "(required)", "Short name of a data source that uses the vocabulary, such as `logistics-mart`: "
     "letters, digits, dots, dashes and underscores. Its manifest is pinned as `data/<name>.bindings.json`. See "
     "[Data that uses the vocabulary](../guides/engineers/data.md)."),
    ("data[].manifest", "(this or `dbt`)", "Where the source publishes its binding manifest (`bindings.json`, which "
     "varda writes): a web address, such as the latest release's download, or a file in the project. `termloom "
     "data pull` reads it from here."),
    ("data[].dbt", "(this or `manifest`)", "For a dbt project: where its `target/manifest.json` is, a web address or "
     "a file. `termloom data pull` reads the models, their columns and tests, and what the `ontology` key of their "
     "`meta` says they mean. See [dbt projects](../guides/engineers/data.md#dbt-projects)."),
    ("data[].include", "every model", "Of a dbt project, the models to read: patterns of their names or paths, "
     "such as `[marts.*]` or `[dim_*, fct_*]`."),
    ("data[].title", "the name", "The source's name, shown on the website."),
    ("data[].publish", "full", "How much of the source the website shows: `full` (tables and columns, "
     "with descriptions and owners), `names` (tables and columns, without descriptions), `counts` (how many columns use each "
     "term) or `impact-only` (nothing on the website; only the checks and the editor know). For a private "
     "source, choose less than `full`."),
    ("editor.ask_source", "true", "Ask where a definition comes from, once for each term, after somebody saves a new or changed definition that "
     "has no [source](../guides/stewards/sources.md#on-a-term). It never stops anyone from saving. Also shows the card *No source yet* in the Workspace."),
    ("lookups.wikidata", "false", "Offer *Look up* in Wikidata on the editor's term forms and in the mapping view. "
     "Off by default: it sends the term's name to Wikidata when someone clicks it."),
    ("lookups.vocabularies", "[]", "Other vocabularies to look terms up in, through their Skosmos REST API: "
     "`{title, url, vocab, lang}` with `url` like `https://finto.fi/rest/v1/` and `vocab` like `yso`. Also off "
     "until listed."),
    ("lookups.sources", "false", "Offer *Look it up* on the form of a [source](../guides/stewards/sources.md#look-it-up): it fills in the title, "
     "authors and date from a DOI (doi.org), an ISBN (openlibrary.org) or a web page (that page itself, only in "
     "`termloom edit`). Off by default: it sends them the DOI, ISBN or address when someone clicks it."),
    ("ai.provider", '""', "Which AI service drafts suggestions (`termloom ai suggest`, and *Suggest* in `termloom edit`): "
     "`anthropic`, or `openai` for any server with an OpenAI-compatible API (OpenAI, Azure OpenAI, Ollama, ...). Off "
     "when empty: the service receives the terms it is asked about. See [AI suggestions](../guides/engineers/ai.md)."),
    ("ai.model", "`claude-opus-5-5` for anthropic", "The model to use. Required for `openai`."),
    ("ai.url", '""', "For `openai`: the server's API address, such as `https://api.openai.com/v1` (the default) or "
     "`http://localhost:11434/v1` for Ollama."),
    ("ai.key", "`ANTHROPIC_API_KEY` or `OPENAI_API_KEY`", "The name of the environment variable that holds the API key "
     "(on GitHub: a repository secret). Never the key itself. For anthropic, `ant auth login` also works."),
    ("readiness.ai.checks", "every check", "The checks of readiness for data and AI that count (`termloom guide --ai "
     "--ai`): definition, names, synonyms, datatype, owner, approved, ai-checked, disambiguated, clean-text, "
     "guidance and prefixes; expert only when named."),
    ("readiness.ai.minimum", "none", "The lowest score (a percentage) `termloom guide --ai` accepts; below it the "
     "exit code is 1, so the Ontology checks workflow fails."),
    ("readiness.ai.allow", "[]", "Abbreviations names may use, such as `[SKU, ETA]`, besides well-known ones such as "
     "ID, ISO and VAT."),
    ("modules[].id", "(required)", "The module's identifier; also the last part of its scheme's IRI."),
    ("modules[].iri", "`base_iri` + the id", "The module's own address (its `skos:ConceptScheme`). Only for a vocabulary that had another one before it "
     "came to termloom; `termloom init --from` fills it in."),
    ("modules[].title", "the id", "The module's name, shown on the website."),
    ("modules[].path", "vocab/<id>", "Folder with the module's term files."),
    ("modules[].steward", '""', "GitHub user (`@name`) or team who looks after the module; feedback is assigned "
     "to them."),
    ("modules[].aim", "worked out", "What the module is for: `vocabulary` (shared words) or `ontology` (also classes, relations and "
     "rules). Left out, a module with classes, questions or test cards is an ontology."),
    ("modules[].description", '""', "A sentence about the module, shown on its page and on the website's home page."),
    ("modules[].layout", "flat", "`flat`: `<path>/<id>.ttl`. `by-letter`: `<path>/<first letter>/<id>.ttl`, for "
     "modules with more than about 800 terms. Change it with `termloom set --layout`."),
    ("modules[].letters", "1", "With `layout: by-letter`: how many characters of the id get a folder, each inside the "
     "one before. With 2, `30213100` is in `<path>/3/0/`. `termloom set --layout` chooses it, so that no folder gets too "
     "many files."),
]


class ConfigError(Exception):
    """Raised when ontology.yaml is missing or invalid."""


LAYOUTS = ("flat", "by-letter")
FOUNDATIONS = ("bfo", "cco", "iof")  # what each is: foundation.py
MAX_LETTERS = 6  # sub-folders inside each other, with layout: by-letter

# Names starting with this, directly in a module folder, are module-level files and folders:
# _scheme.ttl, _ontology.ttl, _ontology/<Id>.ttl and _individuals/<id>.ttl. They never hold terms, so
# term ids may not start with it. See tidy.py and docs/concepts/file-structure.md.
RESERVED_PREFIX = "_"

# New term ids: letters, digits, dashes, dots and underscores, starting with a letter or digit. No "/",
# so <base_iri>ontology/... (the planned namespace of OWL classes and properties) can't clash with a term.
ID_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]*")
LANGUAGE_NAMES = {
    "en": "English", "nl": "Dutch", "de": "German", "fr": "French", "es": "Spanish", "it": "Italian",
    "pt": "Portuguese", "da": "Danish", "sv": "Swedish", "no": "Norwegian", "fi": "Finnish", "pl": "Polish",
}


def reserved_id(cid: str) -> bool:
    return cid.startswith(RESERVED_PREFIX)


def reserved_name(name: str) -> bool:
    """A file or folder name, directly in a module folder, that is reserved for module-level content.
    The folder "_" itself isn't: `layout: by-letter` keeps ids starting with other characters there."""
    return name.startswith(RESERVED_PREFIX) and name != RESERVED_PREFIX


@dataclass
class Module:
    id: str
    title: str
    path: str
    steward: str = ""
    aim: str = ""  # a key of AIMS; "": worked out from what is in it (editor/guide.js)
    description: str = ""
    layout: str = "flat"  # "flat": <path>/<id>.ttl; "by-letter": <path>/<first letter>/<id>.ttl
    iri: str = ""  # its address, when that isn't base_iri + id
    letters: int = 1  # by-letter: how many characters of the id get a folder, each inside the one before

    def term_file(self, cid: str) -> str:
        """Where a term's file belongs, relative to the project root."""
        base = self.path.strip("/")
        if self.layout == "by-letter":
            # A folder per character, not one named "con" or "aux": Windows has no folders with such names.
            folders = [c if c.isascii() and c.isalnum() else "_" for c in cid[:self.letters].lower()]
            return "/".join([base, *(folders or ["_"]), f"{cid}.ttl"])
        return f"{base}/{cid}.ttl"


@dataclass
class GitHubConfig:
    repo: str = ""  # "owner/name"
    branch: str = "main"
    path: str = ""  # folder of this project inside the repository ("" = repository root)
    host: str = "github.com"  # github.com, <company>.ghe.com, or your GitHub Enterprise Server
    api: str = ""  # REST API address; derived from host when empty

    @property
    def enabled(self) -> bool:
        return "/" in self.repo and not self.repo.startswith("your-org/")

    @property
    def web_url(self) -> str:
        """Address of the GitHub server, e.g. https://github.com or https://github.example.com."""
        host = self.host.strip().rstrip("/") or "github.com"
        return host if "://" in host else f"https://{host}"

    @property
    def hostname(self) -> str:
        return self.web_url.split("://", 1)[1]

    @property
    def api_url(self) -> str:
        """REST API address: api.github.com, api.<company>.ghe.com, or <server>/api/v3."""
        if self.api:
            return self.api.rstrip("/")
        scheme, host = self.web_url.split("://", 1)
        if host == "github.com":
            return "https://api.github.com"
        if host.endswith(".ghe.com"):
            return f"{scheme}://api.{host}"
        return f"{scheme}://{host}/api/v3"

    @property
    def url(self) -> str:
        return f"{self.web_url}/{self.repo}" if self.repo else ""


@dataclass
class FeedbackConfig:
    endpoint: str = ""  # URL of the feedback bot; enables the form on the website
    turnstile_site_key: str = ""  # optional Cloudflare Turnstile key (spam protection)
    notify: bool = False  # offer an email field, so senders hear about replies (the bot keeps the address)

    @property
    def enabled(self) -> bool:
        return self.endpoint.startswith(("https://", "http://"))


@dataclass
class ReviewConfig:
    waiting_days: int = 5  # working days a suggestion or pull request may wait for a decision
    escalate_to: str = ""  # who is asked after the steward (the maintainers): @user or @org/team
    steward_approval: str = "required"  # one of STEWARD_APPROVAL: how strict the 'Steward approval' check is


STEWARD_APPROVAL = ("required", "others", "advisory")


@dataclass
class AIReadinessConfig:
    """The rubric of readiness for data and AI (readiness.ai in ontology.yaml; editor/aiready.js)."""

    checks: list[str] = field(default_factory=list)  # the checks that count; [] = all
    minimum: float | None = None  # the lowest score (percent) `termloom guide --ai` accepts
    allow: list[str] = field(default_factory=list)  # abbreviations the project allows in names

    def to_dict(self) -> dict:
        return {"checks": self.checks, "minimum": self.minimum, "allow": self.allow}


AI_READINESS_CHECKS = ("definition", "names", "synonyms", "datatype", "owner", "approved", "ai-checked",
                       "disambiguated", "clean-text", "guidance", "prefixes", "expert")


@dataclass
class IndividualsConfig:
    iri: str = ""  # namespace of individuals; "" = <base_iri>id/ (or .../id/ next to a base_iri ending in /def/)
    prefix: str = ""  # "" = <prefix>id


@dataclass
class OntologyConfig:
    iri: str = ""  # namespace of classes and properties; "" = <base_iri>ontology/
    prefix: str = ""  # "" = <prefix>o
    title: str = ""
    imports: list[str] = field(default_factory=list)


@dataclass
class External:
    """An ontology or vocabulary used read-only: classes to build on, terms to map to."""

    prefix: str
    namespace: str
    title: str = ""
    source: str = ""
    version: str = ""  # of a foundation's copy (foundation.py)
    names_only: bool = False  # the copy has no definitions and links: their license may not allow it

    @property
    def file(self) -> str:
        return f"{EXTERNAL_DIR}/{self.prefix}.ttl"


EXTERNAL_DIR = "external"


@dataclass
class DataSource:
    """A data source whose tables and columns are bound to the vocabulary; see data.py."""

    name: str
    manifest: str = ""  # where its bindings.json is; or, for a dbt project, dbt:
    title: str = ""
    publish: str = "full"  # full | names | counts | impact-only: how much the website shows
    dbt: str = ""  # where the dbt project's manifest.json is: read as a binding manifest (dbt.py)
    include: list[str] = field(default_factory=list)  # of a dbt project, the models to read (patterns)

    @property
    def location(self) -> str:
        """Where `termloom data pull` reads it from."""
        return self.dbt or self.manifest


@dataclass
class Credit:
    """The vocabulary's license, a source it was made from, or who made it: a name, and an address if it has one."""

    title: str
    url: str = ""

    def to_dict(self, key: str = "title") -> dict[str, str]:
        """`key`: what its name is called; "name" for a person or an organization."""
        return {key: self.title, **({"url": self.url} if self.url else {})}


@dataclass
class Lookups:
    """Outside services the editor may ask while creating terms. All off unless switched on."""

    wikidata: bool = False
    vocabularies: list[dict] = field(default_factory=list)  # Skosmos: {title, url, vocab, lang}
    sources: bool = False  # doi.org, openlibrary.org and web pages

    @property
    def enabled(self) -> bool:
        return self.wikidata or bool(self.vocabularies) or self.sources


@dataclass
class AIConfig:
    """The AI service that drafts suggestions. Off unless `provider` is set."""

    provider: str = ""  # "anthropic" or "openai" (any OpenAI-compatible server)
    model: str = ""
    url: str = ""
    key: str = ""  # the NAME of the environment variable with the key

    @property
    def enabled(self) -> bool:
        return bool(self.provider)

    @property
    def model_name(self) -> str:
        return self.model or ("claude-opus-5-5" if self.provider == "anthropic" else "")

    @property
    def key_variable(self) -> str:
        return self.key or ("ANTHROPIC_API_KEY" if self.provider == "anthropic" else "OPENAI_API_KEY")


@dataclass
class Config:
    root: Path
    title: str
    base_iri: str
    prefix: str
    description: str = ""
    version: str = ""  # of the last release
    license: Credit | None = None  # what others may use it under
    sources: list[Credit] = field(default_factory=list)  # what it was made from
    creators: list[Credit] = field(default_factory=list)  # who made it
    contributors: list[Credit] = field(default_factory=list)  # who helped
    publisher: Credit | None = None
    published_before: bool = False  # it had users before it came into termloom (released.py)
    created: str = ""  # a day, a month or a year, as in 2019-03-01, 2019-03 or 2019
    reasoner: str = ""  # hermit or elk; "" means the Reasoner workflow skips its check
    languages: list[str] = field(default_factory=lambda: ["en"])
    prefixes: dict[str, str] = field(default_factory=dict)
    modules: list[Module] = field(default_factory=list)
    github: GitHubConfig = field(default_factory=GitHubConfig)
    shapes: list[str] = field(default_factory=lambda: ["shapes"])
    site_url: str = ""
    site_publishing: str = "branch"  # branch: gh-pages branch with previews; actions: official site only
    site_pack_size: int = 8000  # bytes: the largest context pack (packs.py); a bigger module is split
    site_ai_chats: list[str] = field(default_factory=list)  # AI chats a page offers to ask about it (outside services: off)
    articles_path: str = "articles"  # folder of the articles (articles.py); "" means no articles
    articles_mermaid: str = "cdn"  # where pages load Mermaid from: cdn, off, or a .js file of the project
    feedback: FeedbackConfig = field(default_factory=FeedbackConfig)
    review: ReviewConfig = field(default_factory=ReviewConfig)
    ontology: OntologyConfig = field(default_factory=OntologyConfig)
    individuals: IndividualsConfig = field(default_factory=IndividualsConfig)
    external: list[External] = field(default_factory=list)
    foundation: str = ""  # bfo, cco or iof (foundation.py): the top-level ontology to build on; "": none
    data: list[DataSource] = field(default_factory=list)
    editor_ask_source: bool = True  # ask where a definition comes from, after saving one without a source
    lookups: Lookups = field(default_factory=Lookups)
    ai: AIConfig = field(default_factory=AIConfig)
    ai_readiness: AIReadinessConfig = field(default_factory=AIReadinessConfig)
    unknown: list[str] = field(default_factory=list)  # settings that termloom doesn't know, in words (validate reports them)

    @property
    def ontology_ns(self) -> str:
        """Namespace of the ontology's classes and properties."""
        return self.ontology.iri or self.base_iri + "ontology/"

    @property
    def ontology_prefix(self) -> str:
        return self.ontology.prefix or self.prefix + "o"

    @property
    def individuals_ns(self) -> str:
        """Namespace of the individuals."""
        if self.individuals.iri:
            return self.individuals.iri
        return self.base_iri[:-4] + "id/" if self.base_iri.endswith("/def/") else self.base_iri + "id/"

    @property
    def namespaces(self) -> tuple[str, str, str]:
        """Where the project's own identifiers start: terms, classes and properties, individuals."""
        return (self.base_iri, self.ontology_ns, self.individuals_ns)

    @property
    def individuals_prefix(self) -> str:
        return self.individuals.prefix or self.prefix + "id"

    @property
    def ontology_iri(self) -> str:
        """The IRI of the ontology itself (its owl:Ontology header): the namespace without its last / or #."""
        return self.ontology_ns[:-1]

    def class_iri(self, resource_id: str) -> str:
        return self.ontology_ns + resource_id

    @property
    def default_language(self) -> str:
        return self.languages[0] if self.languages else "en"

    def module(self, module_id: str) -> Module:
        for m in self.modules:
            if m.id == module_id:
                return m
        known = ", ".join(m.id for m in self.modules) or "none"
        raise ConfigError(f"Unknown module '{module_id}'. Known modules: {known}")

    def module_for_path(self, path: Path) -> Module | None:
        path = path.resolve()
        for m in self.modules:
            mdir = (self.root / m.path).resolve()
            if mdir == path or mdir in path.parents:
                return m
        return None

    def concept_iri(self, concept_id: str) -> str:
        return self.base_iri + concept_id

    def scheme_iri(self, module_id: str) -> str:
        """A module's address: that of its skos:ConceptScheme."""
        return next((m.iri for m in self.modules if m.id == module_id and m.iri), "") or self.base_iri + module_id

    def rel(self, path: Path) -> str:
        """`path` relative to the project's folder, with forward slashes (a path outside it: as it is). The
        root is resolved already, so a path under it needs no resolving, nor Path objects: both are slow for
        many files."""
        text, root = os.fspath(path), self._root_prefix
        if text.startswith(root):
            return text[len(root):].replace(os.sep, "/")
        try:
            return Path(path).resolve().relative_to(self.root).as_posix()
        except ValueError:
            return text

    @property
    def _root_prefix(self) -> str:
        return os.fspath(self.root).rstrip(os.sep) + os.sep

    def all_prefixes(self) -> dict[str, str]:
        """Standard prefixes, overridden by the project's own."""
        from .namespaces import STANDARD_PREFIXES

        merged = dict(STANDARD_PREFIXES)
        merged.update(self.prefixes)
        merged[self.prefix] = self.base_iri
        merged.setdefault(self.ontology_prefix, self.ontology_ns)
        merged.setdefault(self.individuals_prefix, self.individuals_ns)
        for e in self.external:
            merged.setdefault(e.prefix, e.namespace)
        return merged

    def external_for(self, iri: str) -> External | None:
        """The external ontology an IRI belongs to (the longest namespace that fits)."""
        fits = [e for e in self.external if iri.startswith(e.namespace)]
        return max(fits, key=lambda e: len(e.namespace)) if fits else None


def find_root(start: Path | None = None) -> Path:
    """Find the directory containing ontology.yaml, walking up from ``start``."""
    current = (start or Path.cwd()).resolve()
    for candidate in [current, *current.parents]:
        if (candidate / CONFIG_FILE).is_file():
            return candidate
    raise ConfigError(
        f"No {CONFIG_FILE} found in {current} or any parent folder. "
        "Run 'termloom init' to create a project, or pass --project."
    )


def _publishing(value) -> str:
    value = str(value or "branch")
    if value not in ("branch", "actions"):
        raise ConfigError(f"site.publishing must be 'branch' or 'actions', not '{value}'")
    return value


def _read_yaml(root: Path, text: str | None):
    """What ontology.yaml says, or a ConfigError that says where it can't be read."""
    try:
        return yaml.safe_load((root / CONFIG_FILE).read_text(encoding="utf-8") if text is None else text) or {}
    except UnicodeDecodeError as exc:
        raise ConfigError(f"{CONFIG_FILE} {not_utf8(exc)}") from None
    except ValueError as exc:  # a date such as 2019-02-30
        raise ConfigError(f"{CONFIG_FILE} has a date that doesn't exist: {exc}.") from None
    except yaml.YAMLError as exc:
        mark = getattr(exc, "problem_mark", None)
        why = " ".join(str(getattr(exc, "problem", None) or "it isn't valid YAML").split())
        raise ConfigError(f"{CONFIG_FILE} can't be read{f', at line {mark.line + 1}' if mark else ''}: {why}. The cause is often "
                          "just above: a missing quote, a tab, or a line that starts too far to the left or right.") from None


def not_utf8(exc: UnicodeDecodeError) -> str:
    """Why a file can't be read as text, and what to do: "isn't in UTF-8 (line 3): ..."."""
    line = exc.object[:exc.start].count(b"\n") + 1
    return f"isn't in UTF-8 (line {line}). Open it in your text editor and save it with the encoding UTF-8."


def iri_problem(iri: str) -> str:
    """Why `iri` can't be the start of the identifiers, in words that follow its name; "" when it can."""
    if not re.fullmatch(r"https?://[^\s/?#<>\"{}|\\^`]+[/?#][^\s<>\"{}|\\^`]*", iri):
        return f"must be a whole web address, such as https://data.example.com/def/, not '{iri}'"
    if not iri.endswith(("/", "#")):
        return "must end with '/' or '#'"
    return ""


# Settings whose keys are the project's own, and those of a list's entries that SETTINGS describes in one row.
_FREE = {"prefixes"}
# Settings that termloom had, and what to do about one that is still there.
_GONE = {"site.network": "The Network page is gone since termloom 0.26, and so this setting does nothing. `termloom upgrade` takes it out."}
_ENTRIES = {"lookups.vocabularies[]": ("title", "url", "vocab", "lang")}


def unknown_settings(raw: dict) -> list[str]:
    """The keys in ontology.yaml that termloom doesn't know, each in words, with the setting that looks like it. A typing
    mistake would otherwise be a setting that silently does nothing."""
    known = {key for key, _default, _about in SETTINGS} | {f"{at}.{k}" for at, keys in _ENTRIES.items() for k in keys}
    out = []

    def look(value, at: str) -> None:
        if isinstance(value, list):
            for x in value:
                look(x, f"{at}[]")
        elif isinstance(value, dict) and at not in _FREE:
            start = f"{at}." if at else ""
            here = {k[len(start):].split(".")[0].removesuffix("[]") for k in known if k.startswith(start)}
            if not here:  # a setting with one value: load_config says it when it has the wrong kind
                return
            for key, x in value.items():
                if str(key) in here:
                    look(x, f"{start}{key}")
                    continue
                if f"{start}{key}" in _GONE:
                    out.append(_GONE[f"{start}{key}"])
                    continue
                name = str(value.get("id") or value.get("name") or value.get("prefix") or "") if at.endswith("[]") else ""
                where = (f" of {at.removesuffix('[]')}" if at else "") + (f" '{name}'" if name else "")
                close = difflib.get_close_matches(str(key), sorted(here), 1)
                out.append(f"'{key}'{where} isn't a setting that termloom knows, so it does nothing."
                           + (f" Do you mean '{close[0]}'?" if close else ""))

    look(raw, "")
    return out


def load_config(root: Path | None = None, text: str | None = None) -> Config:
    """The project's settings. `text`: read these instead of the file's, such as ontology.yaml at another revision."""
    root = find_root(root)
    raw = _read_yaml(root, text)
    if not isinstance(raw, dict):
        raise ConfigError(f"{CONFIG_FILE} must contain a mapping")

    missing = [k for k in ("title", "base_iri", "prefix") if not raw.get(k)]
    if missing:
        raise ConfigError(f"{CONFIG_FILE} is missing required fields: {', '.join(missing)}")

    base_iri = str(raw["base_iri"])
    if problem := iri_problem(base_iri):
        raise ConfigError(f"base_iri {problem}")

    modules = []
    for m in raw.get("modules") or []:
        if "id" not in m:
            raise ConfigError("every module needs an 'id'")
        aim = str(m.get("aim") or "")
        if aim and aim not in AIMS:
            raise ConfigError(f"module '{m['id']}': unknown aim '{aim}' (use one of {', '.join(AIMS)})")
        layout = str(m.get("layout", "flat"))
        if layout not in LAYOUTS:
            raise ConfigError(f"module '{m['id']}': unknown layout '{layout}' (use one of {', '.join(LAYOUTS)})")
        letters = m.get("letters", 1)
        if type(letters) is not int or not 1 <= letters <= MAX_LETTERS:
            raise ConfigError(f"module '{m['id']}': letters must be a whole number from 1 to {MAX_LETTERS}")
        iri = str(m.get("iri") or "").strip()
        if iri and (problem := iri_problem(iri.rstrip("/#") + "/")):
            raise ConfigError(f"module '{m['id']}': iri {problem}")
        modules.append(
            Module(
                id=str(m["id"]),
                title=str(m.get("title", m["id"])),
                path=str(m.get("path", f"vocab/{m['id']}")),
                steward=str(m.get("steward", "")),
                aim=aim,
                description=str(m.get("description", "")),
                layout=layout,
                letters=letters,
                iri=iri,
            )
        )
    addresses = [m.iri or base_iri + m.id for m in modules]
    if twice := next((m for m, a in zip(modules, addresses, strict=True) if addresses.count(a) > 1), None):
        raise ConfigError(f"module '{twice.id}' has the same address as another module: {twice.iri or base_iri + twice.id}")

    gh = raw.get("github") or {}
    site = raw.get("site") or {}
    fb = raw.get("feedback") or {}
    onto = raw.get("ontology") or {}
    ontology = OntologyConfig(iri=str(onto.get("iri", "") or ""), prefix=str(onto.get("prefix", "") or ""),
                              title=str(onto.get("title", "") or ""),
                              imports=[str(x) for x in onto.get("imports") or []])
    if ontology.iri and (problem := iri_problem(ontology.iri)):
        raise ConfigError(f"ontology.iri {problem}")
    if (ontology.iri or base_iri + "ontology/") == base_iri:
        raise ConfigError("ontology.iri must differ from base_iri, so classes and terms can't get the same IRI")
    ind = raw.get("individuals") or {}
    individuals = IndividualsConfig(iri=str(ind.get("iri", "") or ""), prefix=str(ind.get("prefix", "") or ""))
    if individuals.iri and (problem := iri_problem(individuals.iri)):
        raise ConfigError(f"individuals.iri {problem}")
    if individuals.iri in (base_iri, ontology.iri or base_iri + "ontology/"):
        raise ConfigError("individuals.iri must differ from base_iri and ontology.iri")
    external = []
    for e in raw.get("external") or []:
        if not isinstance(e, dict) or not e.get("prefix") or not e.get("namespace"):
            raise ConfigError("every entry of 'external' needs a 'prefix' and a 'namespace'")
        external.append(External(prefix=str(e["prefix"]), namespace=str(e["namespace"]),
                                 title=str(e.get("title") or e["prefix"]), source=str(e.get("source") or ""),
                                 version=str(e.get("version") or ""),
                                 names_only=bool(e.get("names_only"))))
    data = []
    for d in raw.get("data") or []:
        if not isinstance(d, dict) or not d.get("name") or bool(d.get("manifest")) == bool(d.get("dbt")):
            raise ConfigError("every entry of 'data' needs a 'name' and either a 'manifest' (where its "
                              "bindings.json is) or, for a dbt project, 'dbt' (where its manifest.json is)")
        include = d.get("include") or []
        if isinstance(include, str):
            include = [include]
        if not isinstance(include, list) or (include and not d.get("dbt")):
            raise ConfigError(f"data source '{d['name']}': include is a list of the dbt models to read, such as "
                              "[marts.*], and goes with dbt")
        if not ID_PATTERN.fullmatch(str(d["name"])):
            raise ConfigError(f"data source '{d['name']}': a name is letters, digits, dots, dashes and underscores")
        publish = str(d.get("publish") or "full")
        if publish not in ("full", "names", "counts", "impact-only"):
            raise ConfigError(f"data source '{d['name']}': publish must be full, names, counts or impact-only, "
                              f"not '{publish}'")
        if any(x.name == str(d["name"]) for x in data):
            raise ConfigError(f"data source '{d['name']}' is listed twice")
        data.append(DataSource(name=str(d["name"]), manifest=str(d.get("manifest") or ""),
                               title=str(d.get("title") or d["name"]), publish=publish,
                               dbt=str(d.get("dbt") or ""), include=[str(x) for x in include]))
    ed = raw.get("editor") or {}
    if not isinstance(ask := ed.get("ask_source", True), bool):
        raise ConfigError(f"editor.ask_source must be true or false, not '{ask}'")
    lk = raw.get("lookups") or {}
    vocabularies = []
    for v in lk.get("vocabularies") or []:
        if not isinstance(v, dict) or not str(v.get("url", "")).startswith("https://") or not v.get("vocab"):
            raise ConfigError("every entry of 'lookups.vocabularies' needs an https 'url' (a Skosmos REST API) and a 'vocab'")
        vocabularies.append({"title": str(v.get("title") or v["vocab"]), "url": str(v["url"]).rstrip("/") + "/",
                             "vocab": str(v["vocab"]), "lang": str(v.get("lang") or "")})
    ai = raw.get("ai") or {}
    ai_config = AIConfig(provider=str(ai.get("provider") or "").lower(), model=str(ai.get("model") or ""),
                         url=str(ai.get("url") or ""), key=str(ai.get("key") or ""))
    if ai_config.provider not in ("", "anthropic", "openai"):
        raise ConfigError(f"ai.provider must be 'anthropic' or 'openai', not '{ai_config.provider}'")
    if ai_config.key and not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", ai_config.key):
        raise ConfigError("ai.key is the name of an environment variable that holds the key, such as "
                          "ANTHROPIC_API_KEY; never put the key itself in ontology.yaml")
    if ai_config.provider == "openai" and not ai_config.model:
        raise ConfigError("ai.model is required for the 'openai' provider")
    ai_readiness = _ai_readiness((raw.get("readiness") or {}).get("ai") if isinstance(raw.get("readiness"), dict)
                                 else None)
    rv = raw.get("review") or {}
    try:
        waiting = int(rv.get("waiting_days", 5))
    except (TypeError, ValueError):
        waiting = 0
    if waiting < 1:
        raise ConfigError("review.waiting_days must be a whole number of working days, 1 or more")
    strict = str(rv.get("steward_approval") or "required").strip().lower()
    if strict not in STEWARD_APPROVAL:
        raise ConfigError(f"review.steward_approval must be 'required', 'others' or 'advisory', not '{strict}'")
    review = ReviewConfig(waiting_days=waiting, escalate_to=str(rv.get("escalate_to") or "").strip(),
                          steward_approval=strict)
    articles = _articles(raw.get("articles"), modules)
    reasoner = str(raw.get("reasoner") or "").strip().lower()
    if reasoner not in ("", "hermit", "elk"):
        raise ConfigError(f"reasoner must be 'hermit' or 'elk', not '{reasoner}'")
    foundation = str(raw.get("foundation") or "").strip().lower()
    if foundation not in ("", "none", *FOUNDATIONS):
        raise ConfigError(f"foundation must be {', '.join(FOUNDATIONS)} or none, not '{foundation}'")
    if not isinstance(before := raw.get("published_before", False), bool):
        raise ConfigError(f"published_before must be true or false, not '{before}'")
    return Config(
        root=root,
        title=str(raw["title"]),
        base_iri=base_iri,
        prefix=str(raw["prefix"]),
        description=str(raw.get("description", "")),
        version=str(raw.get("version") or "").strip(),
        license=_credit(raw["license"], "license") if raw.get("license") else None,
        sources=_sources(raw.get("sources")),
        creators=_people(raw.get("creators"), "creators"),
        contributors=_people(raw.get("contributors"), "contributors"),
        publisher=_credit(raw["publisher"], "publisher", "name") if raw.get("publisher") else None,
        created=_created(raw.get("created")),
        published_before=before,
        reasoner=reasoner,
        languages=[str(x) for x in raw.get("languages") or ["en"]],
        prefixes={str(k): str(v) for k, v in (raw.get("prefixes") or {}).items()},
        modules=modules,
        github=GitHubConfig(repo=str(gh.get("repo", "")), branch=str(gh.get("branch", "main")),
                            path=str(gh.get("path", "") or "").strip("/"),
                            host=str(gh.get("host", "") or "github.com"), api=str(gh.get("api", "") or "")),
        shapes=[str(x) for x in raw.get("shapes") or ["shapes"]],
        site_url=str(site.get("url", "")),
        site_publishing=_publishing(site.get("publishing", "branch")),
        site_pack_size=_pack_size(site.get("pack_size", 8000)),
        site_ai_chats=_ai_chats(site.get("ai_chats")),
        articles_path=articles[0],
        articles_mermaid=articles[1],
        feedback=FeedbackConfig(endpoint=str(fb.get("endpoint", "") or ""),
                                turnstile_site_key=str(fb.get("turnstile_site_key", "") or ""),
                                notify=bool(fb.get("notify", False))),
        review=review,
        ontology=ontology,
        individuals=individuals,
        external=external,
        foundation="" if foundation == "none" else foundation,
        data=data,
        editor_ask_source=ask,
        lookups=Lookups(wikidata=bool(lk.get("wikidata", False)), vocabularies=vocabularies,
                        sources=lk.get("sources") is True),
        ai=ai_config,
        ai_readiness=ai_readiness,
        unknown=unknown_settings(raw),
    )


def _credit(raw, where: str, key: str = "title") -> Credit:
    """`license`, or an entry of `sources`: {title, url}; who made it: {name, url}."""
    if not isinstance(raw, dict) or not str(raw.get(key) or "").strip():
        example = ("{title: CC BY 4.0, url: https://creativecommons.org/licenses/by/4.0/}" if where == "license"
                   else "- {title: UN/LOCODE, url: https://unece.org/trade/uncefact/unlocode}" if key == "title"
                   else f"{'' if where == 'publisher' else '- '}{{name: Example Freight Institute, url: https://freight.example.com/}}")
        raise ConfigError(f"{where} needs a '{key}', and a 'url' if it has one, as in {example}")
    url = str(raw.get("url") or "").strip()
    if url and not re.fullmatch(r"https?://[^\s/<>\"{}|\\^`]+[^\s<>\"{}|\\^`]*", url):
        raise ConfigError(f"{where}: url is a whole web address, starting with https://, not '{url}'")
    return Credit(title=" ".join(str(raw[key]).split()), url=url)


def _people(raw, setting: str) -> list[Credit]:
    """`creators` and `contributors`: who made it, and who helped."""
    if raw is not None and not isinstance(raw, list):
        raise ConfigError(f"{setting} is a list, as in - {{name: Example Freight Institute, url: https://freight.example.com/}}")
    return [_credit(x, f"every entry of '{setting}'", "name") for x in raw or []]


def _created(raw) -> str:
    """A day, a month or a year. YAML reads 2019-03-01 as a date and 2019 as a number."""
    text = "" if raw is None else str(raw).strip()
    if text:
        try:
            if not re.fullmatch(r"\d{4}(-\d\d){0,2}", text):
                raise ValueError
            date.fromisoformat(text + "-01" * ((10 - len(text)) // 3))
        except ValueError:
            raise ConfigError(f"created is a day, a month or a year, as in 2019-03-01, 2019-03 or 2019, not '{text}'") from None
    return text


def _sources(raw) -> list[Credit]:
    if raw is not None and not isinstance(raw, list):
        raise ConfigError("sources is a list, as in - {title: UN/LOCODE, url: https://unece.org/trade/uncefact/unlocode}")
    return [_credit(x, "every entry of 'sources'") for x in raw or []]


# Folders of the project that hold something else, which can't be the articles' folder.
OTHER_FOLDERS = ("vocab", "shapes", "views", "questions", "reviews", "external", "data", "provenance", "patterns",
                 "tests", "site", "_site", "docs")


def _articles(raw, modules) -> tuple[str, str]:
    """(path, mermaid) of the articles setting."""
    if raw is None:
        return "articles", "cdn"
    if not isinstance(raw, dict):
        raise ConfigError("articles has a 'path': the folder of the articles, such as articles")
    mermaid = str(raw.get("mermaid") or "cdn").strip()
    if mermaid not in ("cdn", "off") and (not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9._/-]*\.js", mermaid)
                                          or ".." in mermaid.split("/")):
        raise ConfigError("articles.mermaid is cdn (the default), off, or a .js file of the project, such as "
                          f"vendor/mermaid.min.js, not '{mermaid}'")
    path = raw.get("path", "articles")
    path = "" if path is None else str(path).strip().strip("/")
    if not path:
        return "", mermaid
    parts = path.split("/")
    if (any(p in ("", ".", "..") or p.startswith((".", "_")) for p in parts) or "\\" in path
            or not re.fullmatch(r"[A-Za-z0-9._/-]+", path)):
        raise ConfigError(f"articles.path must be a folder inside the project, such as articles, not '{path}'")
    taken = [m.path.strip("/") for m in modules] + list(OTHER_FOLDERS)
    clash = next((t for t in taken if path == t or path.startswith(t + "/") or t.startswith(path + "/")), "")
    if clash:
        raise ConfigError(f"articles.path '{path}' overlaps the folder {clash}: give the articles a folder of their own")
    return path, mermaid


AI_CHATS = ("claude", "chatgpt")


def _ai_chats(value) -> list[str]:
    chats = [str(x).strip().lower() for x in (value or [])] if isinstance(value, list | tuple | type(None)) else None
    if chats is None or any(c not in AI_CHATS for c in chats):
        raise ConfigError(f"site.ai_chats is a list of AI chats a page offers to ask about it: {', '.join(AI_CHATS)}")
    return list(dict.fromkeys(chats))


def _pack_size(value) -> int:
    try:
        size = int(value)
    except (TypeError, ValueError):
        size = 0
    if size < 2000:
        raise ConfigError("site.pack_size is the largest context pack in bytes, 2000 or more, such as 8000")
    return size


def _ai_readiness(raw) -> AIReadinessConfig:
    if raw is None:
        return AIReadinessConfig()
    if not isinstance(raw, dict):
        raise ConfigError("readiness.ai has 'checks', 'minimum' and 'allow' (see the guide 'Ready for data and AI')")
    checks = [str(c) for c in raw.get("checks") or []]
    wrong = [c for c in checks if c not in AI_READINESS_CHECKS]
    if wrong:
        raise ConfigError(f"readiness.ai.checks: there is no check '{wrong[0]}'; the checks are "
                          + ", ".join(AI_READINESS_CHECKS))
    minimum = raw.get("minimum")
    if minimum is not None:
        try:
            minimum = float(str(minimum).rstrip("%"))
        except ValueError:
            minimum = -1.0
        if not 0 <= minimum <= 100:
            raise ConfigError("readiness.ai.minimum is a percentage from 0 to 100, such as 80")
    allow = raw.get("allow") or []
    if not isinstance(allow, list):
        raise ConfigError("readiness.ai.allow is a list of abbreviations, such as [SKU, ETA]")
    return AIReadinessConfig(checks=checks, minimum=minimum, allow=[str(a) for a in allow])


def public_url(config: Config) -> str:
    """Address of the published site: site.url or, on github.com, the usual GitHub Pages address.

    Elsewhere (Enterprise Server, ghe.com, or privately published sites, which get a random
    address) the address can't be guessed: `termloom github setup` stores it in site.url."""
    if config.site_url:
        return config.site_url.rstrip("/") + "/"
    if config.github.enabled and config.github.hostname == "github.com":
        owner, name = config.github.repo.split("/", 1)
        host = f"{owner.lower()}.github.io"
        return f"https://{host}/" if name.lower() == host else f"https://{host}/{name}/"
    return ""
