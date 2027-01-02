"""A project as the JavaScript reads it: its settings and its files. The browser editor gets them as settings.json,
snapshot.json and external.json; the engine (engine.py: the checks, the edits, the website's pages) gets the same settings.

The settings and the snapshot have a format with a version, and a schema in schemas/ that names every field. A new field
keeps the version. When a field goes or means something else, raise it here and in editor/app.js: an editor with older
scripts then says that the page must be loaded again. They are for termloom's own parts; other tools read the
digest (digest.py)."""

from __future__ import annotations

from pathlib import Path

from .. import PACKAGE
from ..files.config import CONFIG_FILE, SETTINGS, Config
from ..files.foundation import meanings
from ..files.namespaces import STATUSES

SETTINGS_FORMAT = "project-settings/1"
SNAPSHOT_FORMAT = "project-snapshot/1"
SETTINGS_SCHEMA = PACKAGE / "schemas" / "project-settings-1.schema.json"
SNAPSHOT_SCHEMA = PACKAGE / "schemas" / "project-snapshot-1.schema.json"


def project_settings(config: Config) -> dict:
    """The project's settings that every part reads: the checks, the edits and the pages in Python's engine, and the
    editor. The schema's required fields (schemas/project-settings-1.schema.json)."""
    from ..files.config import AIMS, LANGUAGE_NAMES
    from ..files.source_files import shown_sources
    from .ontology import DATATYPE_NAMES, DATATYPES

    return {
        "format": SETTINGS_FORMAT,
        "title": config.title,
        "baseIri": config.base_iri,
        "prefix": config.prefix,
        "languages": config.languages,
        "defaultLanguage": config.default_language,
        "languageNames": {lang: LANGUAGE_NAMES.get(lang, lang) for lang in config.languages},
        "prefixes": config.all_prefixes(),
        "ontologyNs": config.ontology_ns,
        "individualsNs": config.individuals_ns,
        # SHACL rules: their folders (new rules for a class go in the first) and the namespace of new shapes.
        "shapes": {"dirs": [d.strip("/") for d in config.shapes], "ns": config.base_iri + "shapes/"},
        "datatypeNames": {str(k): v for k, v in DATATYPE_NAMES.items()},
        "datatypeChoices": [[str(DATATYPES[n]), n] for n in ("text", "language text", "number", "whole number",
                                                             "yes/no", "date", "date and time", "time",
                                                             "duration", "link")],
        "statuses": {name: str(iri) for name, iri in STATUSES.items()},
        "modules": [{"id": m.id, "title": m.title, "iri": config.scheme_iri(m.id), "path": m.path.strip("/"), "steward": m.steward,
                     "layout": m.layout, "letters": m.letters, "aim": m.aim,
                     "description": m.description} for m in config.modules],
        "aims": AIMS,
        "external": [{"prefix": e.prefix, "namespace": e.namespace, "title": e.title} for e in config.external],
        "meanings": meanings(config),  # what the general classes of the foundation mean, for messages
        "readinessAI": config.ai_readiness.to_dict(),
        "githubWeb": config.github.web_url,  # experts and stewards are users of this server (experts.js)
        "packSize": config.site_pack_size,  # module guidance must leave room in its context packs
        "sourceFiles": shown_sources(config.root),  # sources/*.md, each as others may see it
    }


def editor_settings(config: Config, mode: str, questions: dict | None = None) -> dict:
    """What the editor gets (settings.json): the project's settings, and what only its screens need. `mode`: "local"
    (termloom edit) or "github" (on the website, where this file is public). `questions`: the results of
    each module's questions (pipeline.run_questions), which the editor on the website can't run itself, for the guide."""
    from ..files.config import AIM_HELP, public_url
    from ..files.project import address_before, modules_before
    from ..files.questions import modules_with_questions
    from ..files.released import released
    from .pipeline import for_checks

    gh = config.github
    out = project_settings(config)
    asked, some = for_checks(questions or {}), modules_with_questions(config)
    for m in out["modules"]:
        m["aim"] = m["aim"] or ("ontology" if m["id"] in some else "")  # its classes the editor sees itself
        if questions is not None:
            m["questions"] = asked.get(m["id"], [])
    return {
        **out,
        "mode": mode,
        "aimHelp": AIM_HELP,
        "siteUrl": public_url(config),
        "feedbackEndpoint": config.feedback.endpoint if config.feedback.enabled else "",
        "review": {"waitingDays": config.review.waiting_days, "escalateTo": config.review.escalate_to},
        "askSource": config.editor_ask_source,
        "released": released(config),  # the identifiers that are permanent (released.js)
        "addressBefore": address_before(config) if mode == "local" else "",
        "modulesBefore": modules_before(config) if mode == "local" else [],
        "usedElsewhere": used_elsewhere(config, mode),
        # Outside services: off unless the project switched them on (lookups in ontology.yaml).
        "lookups": {"wikidata": config.lookups.wikidata, "vocabularies": config.lookups.vocabularies,
                    "sources": config.lookups.sources},
        # AI drafts, only on this computer (termloom edit): the key stays in the server's environment.
        "ai": {"model": config.ai.model_name, "provider": config.ai.provider}
        if config.ai.enabled and mode == "local" else None,
        "github": {"repo": gh.repo, "branch": gh.branch, "path": gh.path.strip("/"), "apiUrl": gh.api_url,
                   "webUrl": gh.web_url} if gh.enabled else None,
        # Articles (articles.py): their folder, and where the preview loads Mermaid from (None: diagrams as text).
        "articles": {"path": config.articles_path, "mermaid": mermaid_source(config, mode)} if config.articles_path else None,
        # The Settings screen: every project setting with what it does, and the file they are in. What the project
        # has set only on this computer: the website's copy of this file is public.
        "configFile": CONFIG_FILE,
        "settingsHelp": [list(row) for row in SETTINGS],
        "projectValues": project_values(config) if mode == "local" else None,
        "configText": _config_text(config) if mode == "local" else None,  # Open as YAML (on GitHub: read from the repository)
    }


def used_elsewhere(config: Config, mode: str = "local") -> dict[str, list[str]]:
    """{identifier: the files that name it, of those the editor doesn't change when it gets another one}: example data, questions,
    patterns, review campaigns, articles and the records of AI drafts. `termloom rename` changes them (changes/rename.py). On
    the website (mode "github") without the names of the files."""
    import yaml

    from ..files.external import files as external_files
    from ..files.project import iter_ttl_files
    from ..files.released import names_in
    from .articles import find
    from .provenance import PROV_DIR

    root, prefixes = config.root, config.all_prefixes()
    seen = {p.resolve() for p in module_files(config)} | set(external_files(config))
    texts = {p.relative_to(root).as_posix(): p.read_text(encoding="utf-8", errors="replace") for p in
             [*(p for p in iter_ttl_files(root) if p.resolve() not in seen),
              *(p for folder in ("questions", "patterns", "reviews") for p in sorted((root / folder).glob("*.y*ml"))),
              *sorted((root / PROV_DIR).rglob("*.yaml"))]}
    out: dict[str, list[str]] = {}
    for path, text in {**texts, **find(config).texts}.items():
        named = names_in(text, config, prefixes)
        if path.startswith("reviews/"):
            try:
                chosen = (yaml.safe_load(text) or {}).get("terms") or {}
                named |= {config.base_iri + str(i) for i in chosen.get("ids") or []}
            except (yaml.YAMLError, AttributeError, TypeError):  # termloom check says so
                pass
        for iri in sorted(named):
            out.setdefault(iri, []).append(path)
    return out if mode == "local" else {iri: [] for iri in out}


def _config_text(config: Config) -> str | None:
    try:
        return (config.root / CONFIG_FILE).read_text(encoding="utf-8")
    except OSError:
        return None


def project_values(config: Config) -> dict[str, str]:
    """What ontology.yaml sets, as the Settings screen shows it: {"site.url": "https://…", "data[].name": "mart, crm"}."""
    import yaml

    try:
        raw = yaml.safe_load((config.root / CONFIG_FILE).read_text(encoding="utf-8")) or {}
    except (OSError, yaml.YAMLError):
        return {}

    def shown(value) -> str:
        if isinstance(value, dict):
            return f"{len(value)} {'entry' if len(value) == 1 else 'entries'}"
        if isinstance(value, list):
            return ", ".join(shown(x) for x in value) if all(not isinstance(x, dict | list) for x in value) else f"{len(value)} items"
        if isinstance(value, bool):
            return "true" if value else "false"
        return str(value)

    out = {}
    for key, _default, _about in SETTINGS:
        head, _, rest = key.partition("[].")
        node = raw
        for part in head.split("."):
            node = node.get(part) if isinstance(node, dict) else None
        if node is None:
            continue
        if rest:  # a field of each item of a list: theirs, one after the other
            values = [x.get(rest) for x in node if isinstance(x, dict) and x.get(rest) is not None] if isinstance(node, list) else []
            if values:
                out[key] = ", ".join(shown(v) for v in values)
        elif key != "modules":
            out[key] = shown(node)
    return out


def mermaid_source(config: Config, mode: str) -> dict | None:
    """Where the editor's article preview loads Mermaid from: as the website's pages do (article_site.py)."""
    from .articles import MERMAID_CDN, MERMAID_SRI

    if config.articles_mermaid == "off":
        return None
    if config.articles_mermaid == "cdn":
        return {"src": MERMAID_CDN, "sri": MERMAID_SRI}
    return {"src": "api/mermaid.js" if mode == "local" else "../assets/mermaid.js", "sri": ""}


def module_files(config: Config) -> list[Path]:
    """Every file in the module folders, and the SHACL rules. The editor changes term, ontology and shape
    files, and reads the others too, for instance to see that a class models a term."""
    files = []
    for folder in [config.root / m.path for m in config.modules] + [config.root / d for d in config.shapes]:
        if folder.is_dir():
            files += sorted(p for p in folder.rglob("*.ttl") if p not in files)
    return files


def snapshot(config: Config, published: bool = False, articles=None) -> dict:
    """The Turtle of every module file, the saved views, the answers to the guide, the test cards, the Turtle of the external
    ontologies, which the checks engine needs to run in the browser, and where data uses each entity
    (snapshot.json). `published`: for the editor on the website, which shows of each data source only what
    the website may. And the articles: on this computer their texts; on the website (`articles`: the build's
    article_site.ArticleSite) only their index and what may be out of date, as an article's text is read when
    it is opened (design D13)."""
    from ..files.questions import load_tests
    from ..files.views import read_views
    from .data import for_editor
    from .guidefile import read_guide_files
    from .patterns import read_patterns
    from .provenance import load as load_provenance

    external = {}
    for e in config.external:
        path = config.root / e.file
        if path.is_file():
            external[Path(e.file).as_posix()] = path.read_text(encoding="utf-8")
    return {"format": SNAPSHOT_FORMAT,
            "files": {p.relative_to(config.root).as_posix(): p.read_text(encoding="utf-8") for p in module_files(config)},
            "views": read_views(config), "guide": read_guide_files(config), "tests": load_tests(config), "external": external,
            "patterns": read_patterns(config), "data": for_editor(config, published),
            "provenance": [r.to_dict() for r in load_provenance(config) if not r.edited],
            **({"articles": _articles(config, published, articles)} if config.articles_path else {})}


def _articles(config: Config, published: bool, site) -> dict:
    from .articles import find, payload
    from .data import for_articles

    found = find(config)
    if not published:
        p = payload(config, found)
        return {"folder": found.folder, "texts": {path: a["text"] for path, a in p["articles"].items()},
                "assets": p["assets"], "tables": p["tables"]}
    index = site.articles if site else []
    return {"folder": found.folder, "index": index, "assets": {path: {"size": n} for path, n in found.assets.items()},
            "tables": for_articles(config),
            "stale": {a["id"]: site.info.get(a["id"], {}).get("stale", "") for a in index if site.info.get(a["id"], {}).get("stale")}
            if site else {},
            "staleChanges": {a["id"]: found for a in index if (found := site.info.get(a["id"], {}).get("changes"))} if site else {},
            "edited": {a["id"]: found for a in index if (found := site.info.get(a["id"], {}).get("edited"))} if site else {},
            "former": site.former if site else {}}


def external_data(config: Config) -> dict:
    """The external ontologies' classes, properties and terms (external.json)."""
    from rdflib import Graph

    from ..files.external import editor_data
    from ..files.turtle import parse_turtle

    g = Graph()
    for e in config.external:
        path = config.root / e.file
        if path.is_file():
            g += parse_turtle(path.read_text(encoding="utf-8"), str(path))
    return editor_data(config, g)
