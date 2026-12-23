"""The browser editor (src/termloom/editor/): its settings and data, for the website and for
``termloom edit``, which serves it locally and saves straight into the project's files."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import threading
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from .config import CONFIG_FILE, SETTINGS, Config
from .namespaces import STATUSES

EDITOR_DIR = Path(__file__).parent / "editor"
SITE_STATIC = Path(__file__).parent / "templates" / "site" / "static"
KATEX_DIR = Path(__file__).parent / "templates" / "site" / "katex"  # served as edit/katex/, for the article preview
EDITOR_FILES = ["index.html", "app.js", "shared.js", "aidraftview.js", "boardview.js", "bulkview.js", "changes.js", "changesview.js", "expressionview.js", "facetsview.js", "inspectorview.js", "mappingview.js", "ontologyview.js", "pageview.js", "paletteview.js", "patternsview.js", "reviewroomview.js", "settingsview.js", "tableview.js", "termrulesview.js", "termview.js", "widgets.js", "workspaceview.js", "articleview.js", "articleedit.js", "caret.js", "ui.js", "icons.js", "switcher.js", "sidebar.js", "inbox.js", "model.js", "ontology.js", "backends.js", "turtle.js", "store.js", "tree.js", "fields.js", "find.js", "facets.js", "page.js", "define.js", "sitepages.js", "sitesearch.js", "checks-worker.js", "checks.js", "rules.json", "sheet.js", "workbook.js", "bulk.js", "lens.js", "lensview.js", "gestures.js", "map.js", "mapview.js", "compare.js", "testcards.js", "consequences.js", "datause.js", "relationships.js", "agent.js", "questions.js", "el.js", "waiting.js", "reviewcards.js", "suggest.js", "suggestview.js", "picker.js", "pickerview.js", "reviewroom.js", "patterns.js", "duplicates.js", "mentions.js", "codes.js", "groups.js", "aiready.js", "usage.js", "writing.js", "contrasts.js", "experts.js", "edits.js", "forpython.js", "rename.js", "network.js", "networkview.js", "lookup.js", "shapes.js", "termrules.js", "expressions.js", "articles.js", "markdownit.js", "mdfootnote.js", "katex.js", "editor.css"]


def settings(config: Config, mode: str, readiness: dict | None = None) -> dict:
    """What the editor needs to know about the project (settings.json). `readiness`: per module, what it
    still needs for its next stage (pipeline.readiness), shown on the module's page in the editor."""
    from .config import STAGE_HELP, STAGES
    from .ontology import DATATYPE_NAMES, DATATYPES
    from .pages import public_url
    from .site import LANGUAGE_NAMES

    gh = config.github
    return {
        "mode": mode,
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
        "modules": [{"id": m.id, "title": m.title, "path": m.path.strip("/"), "steward": m.steward,
                     "layout": m.layout, "stage": m.stage, "stageLabel": m.stage_label,
                     **({"readiness": readiness[m.id].to_dict()} if readiness and m.id in readiness else {})}
                    for m in config.modules],
        "stages": STAGES,
        "stageHelp": STAGE_HELP,
        "siteUrl": public_url(config),
        "feedbackEndpoint": config.feedback.endpoint if config.feedback.enabled else "",
        "review": {"waitingDays": config.review.waiting_days, "escalateTo": config.review.escalate_to},
        "readinessAI": config.ai_readiness.to_dict(),
        "githubWeb": config.github.web_url,  # experts and stewards are users of this server (experts.js)
        "packSize": config.site_pack_size,
        "external": [{"prefix": e.prefix, "namespace": e.namespace, "title": e.title} for e in config.external],
        # Outside services: off unless the project switched them on (lookups in ontology.yaml).
        "lookups": {"wikidata": config.lookups.wikidata, "vocabularies": config.lookups.vocabularies},
        # AI drafts, only on this computer (termloom edit): the key stays in the server's environment.
        "ai": {"model": config.ai.model_name, "provider": config.ai.provider}
        if config.ai.enabled and mode == "local" else None,
        "github": {"repo": gh.repo, "branch": gh.branch, "path": gh.path.strip("/"), "apiUrl": gh.api_url,
                   "webUrl": gh.web_url} if gh.enabled else None,
        # Articles (articles.py): their folder, and where the preview loads Mermaid from (None: diagrams as text).
        "articles": {"path": config.articles_path, "mermaid": _mermaid(config, mode)} if config.articles_path else None,
        # The Settings screen: every project setting with what it does, and the file they are in. What the project
        # has set only on this computer: the website's copy of this file is public.
        "configFile": CONFIG_FILE,
        "settingsHelp": [list(row) for row in SETTINGS],
        "projectValues": project_values(config) if mode == "local" else None,
        "configText": _config_text(config) if mode == "local" else None,  # Open as YAML (on GitHub: read from the repository)
    }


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


def _mermaid(config: Config, mode: str) -> dict | None:
    """Where the editor's article preview loads Mermaid from: as the website's pages do (article_site.py)."""
    from .article_site import MERMAID_CDN, MERMAID_SRI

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
    """The Turtle of every module file, the saved views, the test cards, the Turtle of the external
    ontologies, which the checks engine needs to run in the browser, and where data uses each entity
    (snapshot.json). `published`: for the editor on the website, which shows of each data source only what
    the website may. And the articles: on this computer their texts; on the website (`articles`: the build's
    article_site.ArticleSite) only their index and what may be out of date, as an article's text is read when
    it is opened (design D13)."""
    from .data import for_editor
    from .patterns import read_patterns
    from .pipeline import load_tests
    from .provenance import load as load_provenance
    from .views import read_views

    external = {}
    for e in config.external:
        path = config.root / e.file
        if path.is_file():
            external[Path(e.file).as_posix()] = path.read_text(encoding="utf-8")
    return {"files": {p.relative_to(config.root).as_posix(): p.read_text(encoding="utf-8") for p in module_files(config)},
            "views": read_views(config), "tests": load_tests(config), "external": external,
            "patterns": read_patterns(config), "data": for_editor(config, published),
            "provenance": [r.to_dict() for r in load_provenance(config) if not r.edited],
            **({"articles": _articles(config, published, articles)} if config.articles_path else {})}


def _articles(config: Config, published: bool, site) -> dict:
    from .articles import find, payload

    found = find(config)
    if not published:
        p = payload(config, found)
        return {"folder": found.folder, "texts": {path: a["text"] for path, a in p["articles"].items()},
                "assets": p["assets"]}
    index = site.articles if site else []
    return {"folder": found.folder, "index": index, "assets": {path: {"size": n} for path, n in found.assets.items()},
            "stale": {a["id"]: site.info.get(a["id"], {}).get("stale", "") for a in index if site.info.get(a["id"], {}).get("stale")}
            if site else {}, "former": site.former if site else {}}


def external_data(config: Config) -> dict:
    """The external ontologies' classes, properties and terms (external.json)."""
    from rdflib import Graph

    from .external import editor_data
    from .turtle import parse_turtle

    g = Graph()
    for e in config.external:
        path = config.root / e.file
        if path.is_file():
            g += parse_turtle(path.read_text(encoding="utf-8"), str(path))
    return editor_data(config, g)


def editor_page(config: Config, mode: str, version: str = "") -> str:
    """index.html, with a policy that lets it run the editor's own scripts (and Mermaid, from where the project has
    it) and nothing else: the page keeps the person's GitHub token, so a script that got into a text or an address
    must not run. A meta tag, as GitHub Pages sends no headers of a site's own."""
    page = (EDITOR_DIR / "index.html").read_text(encoding="utf-8")
    if version:
        page = versioned(page, version)
    inline = [base64.b64encode(hashlib.sha256(s.encode()).digest()).decode() for s in re.findall(r"<script>(.*?)</script>", page, re.DOTALL)]
    m = _mermaid(config, mode) if config.articles_path else None
    scripts = " ".join(["'self'", *(f"'sha256-{x}'" for x in inline), *([m["src"]] if m and m["sri"] else [])])
    policy = f"script-src {scripts}; object-src 'none'; base-uri 'self'"
    return page.replace('<meta charset="utf-8">', f'<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="{policy}">', 1)


def write_editor(config: Config, out: Path, readiness: dict | None = None, version: str = "", articles=None) -> None:
    """Put the editor at <site>/edit/, for editing on GitHub from the published website. With a `version`
    (site.code_version), its files ask for each other with ?v=<version>, so that a browser loads all the new
    ones after a new build rather than a mix of new and kept old ones (see versioned)."""
    out.mkdir(parents=True, exist_ok=True)
    for name in EDITOR_FILES:
        if name == "index.html":
            (out / name).write_text(editor_page(config, "github", version), encoding="utf-8")
        elif version and name.endswith(".js"):
            (out / name).write_text(versioned((EDITOR_DIR / name).read_text(encoding="utf-8"), version), encoding="utf-8")
        else:
            shutil.copy(EDITOR_DIR / name, out / name)
    (out / "settings.json").write_text(json.dumps(settings(config, "github", readiness), ensure_ascii=False),
                                       encoding="utf-8")
    (out / "snapshot.json").write_text(json.dumps(snapshot(config, published=True, articles=articles), ensure_ascii=False),
                                       encoding="utf-8")
    shutil.rmtree(out / "katex", ignore_errors=True)
    if config.articles_path:  # for formulas in the article preview
        shutil.copytree(KATEX_DIR, out / "katex")
    (out / "external.json").write_text(json.dumps(external_data(config), ensure_ascii=False, separators=(",", ":")),
                                       encoding="utf-8")


# The editor's own files as other files name them: "./ui.js" in an import, "checks-worker.js" for the Worker,
# "rules.json", "app.js" and "editor.css" in index.html, and the site's "../assets/tokens.css" and "style.css".
_OWN_FILE = re.compile(r"""(?P<q>["'])(?P<path>(?:\./)?(?:""" + "|".join(re.escape(n) for n in EDITOR_FILES if n != "index.html")
                       + r""")|\.\./assets/(?:tokens|style)\.css)(?P=q)""")


def versioned(text: str, version: str) -> str:
    """`text` (one of the editor's files) with ?v=<version> on the names of the editor's own files."""
    return _OWN_FILE.sub(lambda m: f"{m['q']}{m['path']}?v={version}{m['q']}", text)


def blob_sha(data: bytes) -> str:
    """Git's object id for a file's content, used to notice concurrent changes."""
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


# -- the local server -------------------------------------------------------------------------------

ARTICLE_LIMIT = 1024 * 1024  # bytes of an article's text


def write_all(files: list[tuple[Path, bytes | None]]) -> None:
    """Write (or, with None, delete) all these files or, when one can't be, none: each is written beside its place
    first, then put there at once, so nobody reads half a file. Raises OSError, with everything as it was."""
    ready: list[Path] = []
    done: list[tuple[Path, bytes | None]] = []  # what was put in place, and what was there
    try:
        for path, data in files:
            if data is not None:
                path.parent.mkdir(parents=True, exist_ok=True)
                new = path.with_name(f".{path.name}.saving")
                ready.append(new)
                new.write_bytes(data)
                if path.exists():
                    shutil.copymode(path, new)
        for path, data in files:
            before = path.read_bytes() if path.exists() else None
            if data is None:
                path.unlink(missing_ok=True)
            else:
                os.replace(path.with_name(f".{path.name}.saving"), path)
            done.append((path, before))
    except OSError:
        for path, before in reversed(done):
            if before is None:
                path.unlink(missing_ok=True)
            else:
                path.write_bytes(before)
        raise
    finally:
        for new in ready:
            new.unlink(missing_ok=True)


class EditError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class LocalEditor:
    def __init__(self, config: Config):
        self.cfg = config
        self._saving = threading.Lock()  # one save at a time: each checks the files, then writes them
        self._feedback: dict | None = None
        self._waiting: dict | None = None

    def resolve(self, rel: str, deleting: bool = False) -> Path:
        """Only term and ontology files may be read or written: .ttl files inside a module folder, but not the
        module's other own files. Ontology files: _ontology/<Id>.ttl, _ontology.ttl and _individuals/<id>.ttl;
        groups of terms: _groups/<id>.ttl (groups.py). A module's _scheme.ttl, where its code systems are declared (codes.py), may be changed, never deleted.
        And saved views: views/<name>.json; and articles: .md files and pictures in the articles folder, not in a
        folder or with a name that starts with _ or . (articles.py)."""
        from .authoring import SCHEME_FILE
        from .config import reserved_name
        from .groups import GROUPS_DIR
        from .ontology import INDIVIDUALS_DIR
        from .tidy import ONTOLOGY_DIR, ONTOLOGY_FILE
        from .views import is_view_path

        root = self.cfg.root.resolve()
        path = (root / rel).resolve()
        if is_view_path(rel) and path.parent == (root / "views").resolve():
            return path
        if self.article_path(rel):
            return path
        for folder in ((root / d.strip("/")).resolve() for d in self.cfg.shapes):  # SHACL rules
            if path.suffix == ".ttl" and folder in path.parents:
                return path
        for folder in ((root / m.path).resolve() for m in self.cfg.modules):
            if path.suffix != ".ttl" or folder not in path.parents:
                continue
            parts = path.relative_to(folder).parts
            if not reserved_name(parts[0]) or (parts[0] in (ONTOLOGY_DIR, INDIVIDUALS_DIR, GROUPS_DIR) and len(parts) == 2) \
                    or parts == (ONTOLOGY_FILE,) or (parts == (SCHEME_FILE,) and not deleting):
                return path
        raise EditError(403, f"Not a term, ontology, SHACL or article file of this project: {rel}")

    def article_path(self, rel: str) -> bool:
        """Whether `rel` is an article (.md) or a picture of one, below the articles folder and not reserved."""
        from .articles import PICTURE_SUFFIXES

        folder = self.cfg.articles_path
        if not folder or not rel.startswith(folder + "/") or "\\" in rel:
            return False
        parts = rel[len(folder) + 1:].split("/")
        if any(not p or p.startswith(("_", ".")) for p in parts):
            return False
        root = self.cfg.root.resolve()
        if (root / folder).resolve() not in (root / rel).resolve().parents:
            return False
        return Path(rel).suffix.lower() in (".md", *PICTURE_SUFFIXES)

    @staticmethod
    def is_picture(rel: str) -> bool:
        from .articles import PICTURE_SUFFIXES

        return Path(rel).suffix.lower() in PICTURE_SUFFIXES

    def contents(self, rel: str, data: bytes) -> dict:
        """A file's content for the editor: its text, or a picture's bytes as base64."""
        if self.is_picture(rel):
            return {"base64": base64.b64encode(data).decode("ascii"), "size": len(data)}
        return {"text": data.decode("utf-8")}

    def read(self, rel: str) -> dict:
        path = self.resolve(rel)
        if not path.exists():
            return {"exists": False}
        data = path.read_bytes()
        return {"exists": True, **self.contents(rel, data), "sha": blob_sha(data)}

    def write(self, rel: str, text: str, sha: str | None) -> dict:
        result = self.commit([{"path": rel, "text": text, "sha": sha}])
        return {"sha": blob_sha(text.encode("utf-8")), "issues": result["issues"]}

    def add_module(self, data: dict) -> dict:
        """A new module, as `termloom add-module` makes it (the editor's New module…), and CODEOWNERS made again
        when the project has one."""
        with self._saving:
            return self._add_module(data)

    def _add_module(self, data: dict) -> dict:
        from .authoring import add_module_to_config
        from .config import ConfigError
        from .routing import CODEOWNERS, codeowners

        module_id = str(data.get("id", "")).strip()
        if any(m.id == module_id for m in self.cfg.modules):
            raise EditError(409, f"There is already a module '{module_id}'.")
        try:
            module = add_module_to_config(self.cfg, module_id, str(data.get("title", "")), str(data.get("stage", "")),
                                          str(data.get("steward", "")), str(data.get("description", "")))
        except ConfigError as e:
            raise EditError(400, str(e)) from e
        owners = self.cfg.root / CODEOWNERS
        if owners.is_file():
            owners.write_text(codeowners(self.cfg), encoding="utf-8")
        return {"id": module.id, "path": module.path}

    def commit(self, changes: list[dict], ai: list | None = None, discarded: list | None = None) -> dict:
        """Write and delete several files: all are checked first, so either all change or none does.
        `text` None deletes the file; `sha` is what the file must be now (None: it must not exist).
        `ai`: the AI drafts the person used on the form ({entity, field, lang, text, task, model}): those still
        there, exactly, get a record of where they came from (provenance.py). `discarded`: the drafts the person
        discarded ({task, reason}), counted for the yield of AI suggestions."""
        with self._saving:
            return self._commit(changes, ai, discarded)

    def _commit(self, changes: list[dict], ai: list | None, discarded: list | None) -> dict:
        from .fmt import format_text

        plan = []
        for c in changes:
            if c.get("base64") is not None:  # a picture of an article
                path = self.picture(c)
                plan.append((path, c["base64"]))
                continue
            path, text, sha = self.resolve(c["path"], deleting=c["text"] is None), c["text"], c.get("sha")
            if sha is None and text is not None and path.parent.is_dir():
                clash = next((p.name for p in path.parent.iterdir()
                              if p.name != path.name and p.name.casefold() == path.name.casefold()), "")
                if clash:
                    raise EditError(409, f"There is already a file {clash} whose name differs only in "
                                         "upper/lower case. Choose another identifier.")
            current = path.read_bytes() if path.exists() else None
            if (current is None) != (sha is None) or (current is not None and blob_sha(current) != sha):
                raise EditError(409, "This term was changed outside the editor in the meantime. It has been "
                                     "reloaded; please make your change again.")
            if self.is_picture(c["path"]) and text is not None:
                raise EditError(400, "A picture is sent as base64.")
            if text is not None and path.suffix.lower() == ".md":  # an article: as articles.js writes it
                if "\r" in text or "\0" in text or (text and not text.endswith("\n")):
                    raise EditError(500, "The editor wrote the article with unusual line endings. Please report this; "
                                         "nothing was saved.")
                if len(text.encode("utf-8")) > ARTICLE_LIMIT:
                    raise EditError(400, "This article is longer than 1 MB. Split it into several articles.")
            elif text is not None and path.suffix == ".json":  # a saved view
                from .views import ViewError, canonical, check

                try:
                    view = check(text)
                except ViewError as e:
                    raise EditError(400, f"This view can't be saved: {e}.") from e
                if canonical(view) != text:
                    raise EditError(500, "The editor wrote the view differently from termloom. Please report this; "
                                         "nothing was saved.")
            elif text is not None and text != self.original(c["path"]).get("text"):  # putting back is always fine
                try:
                    canonical = format_text(self.cfg, text)
                except Exception as e:
                    raise EditError(400, f"The editor produced Turtle that can't be read: {e}") from e
                if canonical != text:  # the browser's formatter must agree with termloom fmt
                    raise EditError(500, "The editor's Turtle differs from 'termloom fmt'. Please report this; "
                                         "nothing was saved.")
            plan.append((path, text))
        folders = [(self.cfg.root / m.path).resolve() for m in self.cfg.modules]
        articles = (self.cfg.root / (self.cfg.articles_path or "views")).resolve()
        try:
            write_all([(path, text.encode("utf-8") if isinstance(text, str) else text) for path, text in plan])
        except OSError as e:
            raise EditError(500, f"Nothing was saved: {e.strerror or e} ({Path(e.filename).name if e.filename else 'a file'}).") from e
        for path, text in plan:
            if text is None:
                parent = path.parent  # remove folders left empty (by-letter layout), not the module's own
                while parent not in folders and parent != articles and parent.is_dir() and not any(parent.iterdir()):
                    parent.rmdir()
                    parent = parent.parent
        if ai:
            self.record_ai(plan, ai)
        if discarded:
            from .provenance import record_discards

            record_discards(self.cfg, discarded)
        # The editor checks what was saved itself, with the checks engine (in a worker): validating the whole
        # project here would make every save as slow as `termloom validate`.
        return {"issues": []}

    def picture(self, c: dict) -> Path:
        """A picture to write (`base64`), checked: its path, its sha (it must be new, or unchanged since read), its
        kind and size (articles.picture_problem). Returns its path; its bytes replace c["base64"] in the plan."""
        from .articles import picture_problem

        rel = str(c.get("path", ""))
        path = self.resolve(rel)
        if not self.is_picture(rel):
            raise EditError(403, f"Not a picture of an article: {rel}")
        try:
            data = base64.b64decode(str(c["base64"]), validate=True)
        except (ValueError, TypeError) as e:
            raise EditError(400, f"The picture {rel} can't be read: {e}") from e
        why = picture_problem(rel, data)
        if why:
            raise EditError(400, f"The picture {Path(rel).name} can't be added: {why}.")
        current = path.read_bytes() if path.exists() else None
        sha = c.get("sha")
        if (current is None) != (sha is None) or (current is not None and blob_sha(current) != sha):
            raise EditError(409, f"The picture {Path(rel).name} was changed outside the editor in the meantime.")
        c["base64"] = data
        return path

    def raw(self, rel: str) -> tuple[bytes, str]:
        """A picture of an article, for the preview: its bytes and content type."""
        path = self.resolve(rel)
        if not self.is_picture(rel) or not path.is_file():
            raise EditError(404, f"No picture {rel}")
        types = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
                 ".webp": "image/webp", ".svg": "image/svg+xml"}
        return path.read_bytes(), types[path.suffix.lower()]

    def stale(self) -> dict:
        """From the project's Git history: {stale: {article id: why it may be out of date} (articles.out_of_date),
        former: names terms had that links still use (articles.former_names)}."""
        from .articles import check, out_of_date
        from .history import project_history
        from .project import load_project

        project = load_project(self.cfg)
        folders = [m.path for m in self.cfg.modules] + [self.cfg.articles_path]
        history = project_history(self.cfg.root, folders)
        found = check(project, history)
        if not found["articles"]:
            return {"stale": {}, "former": {}}
        return {"stale": out_of_date(project, found["articles"], history), "former": found["former"]}

    def record_ai(self, plan: list, used: list) -> None:
        """Records of the AI drafts that were saved as they were drafted (a person's edit makes them theirs)."""
        from .provenance import FIELDS, Record, files_for, prompt_of, today
        from .turtle import parse_turtle

        by = subprocess.run(["git", "config", "user.name"], cwd=self.cfg.root, capture_output=True,
                            text=True).stdout.strip() or os.environ.get("USER", "")
        records: dict = {}
        for path, text in plan:
            if text is None or path.suffix != ".ttl":
                continue
            g = parse_turtle(text, str(path))
            for u in used:
                if not isinstance(u, dict) or u.get("field") not in FIELDS or u.get("task") not in (
                        "definition", "synonyms", "broader", "translation"):
                    continue
                r = Record(entity=str(u.get("entity", "")), field=u["field"], lang=str(u.get("lang") or ""),
                           text=str(u.get("text", "")), task=u["task"], model=str(u.get("model", ""))[:80],
                           prompt=prompt_of(u["task"]), source="termloom edit", accepted_by=by, date=today())
                if r.holds(g):
                    records.setdefault(path, []).append(r)
        for path, text in files_for(self.cfg, records, texts={p: t for p, t in plan if t is not None}).items():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")

    def original(self, rel: str) -> dict:
        """The file as in Git's last commit (HEAD), the version before this editing session."""
        path = self.resolve(rel)
        r = subprocess.run(["git", "show", f"HEAD:./{path.relative_to(self.cfg.root.resolve()).as_posix()}"],
                           cwd=self.cfg.root, capture_output=True)
        if r.returncode != 0:
            return {"exists": False}
        return {"exists": True, **self.contents(rel, r.stdout)}

    def history(self, rel: str) -> list[dict]:
        """The commits that changed a file, newest first; uncommitted changes are not in it."""
        from .history import file_history

        path = self.resolve(rel)
        return [{"date": c.date, "author": c.author, "message": c.message, "url": "", "draft": False}
                for c in file_history(self.cfg.root, path.relative_to(self.cfg.root.resolve()).as_posix())]

    def feedback(self) -> dict:
        """The open feedback issues, when the project is on GitHub and a token (GITHUB_TOKEN, or the GitHub
        CLI's) can read them. Read once per editing session."""
        if self._feedback is None:
            from .github_api import GitHubError, login

            self._feedback = {"available": False, "issues": []}
            api = login(self.cfg) if self.cfg.github.enabled else None
            if api is not None:
                try:
                    issues = api.paginate("issues?state=open&labels=feedback")
                    self._feedback = {"available": True, "issues": [i for i in issues if "pull_request" not in i]}
                except (GitHubError, OSError):
                    pass
        return self._feedback

    def waiting(self) -> dict:
        """Open suggestions and pull requests, by how long they have waited for a decision (waiting.py), when the
        project is on GitHub and a token can read them. Read once per editing session."""
        if self._waiting is None:
            from .github_api import GitHubError, login
            from .waiting import waiting

            self._waiting = {"available": False, "items": []}
            api = login(self.cfg) if self.cfg.github.enabled else None
            if api is not None:
                try:
                    self._waiting = {"available": True, "items": [w.to_dict() for w in waiting(self.cfg, api)]}
                except (GitHubError, OSError):
                    pass
        return self._waiting

    def questions(self) -> dict:
        """The competency questions' results per module, as the checks engine takes them for readiness. Their
        SPARQL queries need the whole project loaded, so that happens only when a question has a query."""
        from .pipeline import load_questions, run_questions
        from .project import load_project

        questions = load_questions(self.cfg)[0]
        if any(q.query for q in questions):
            results = run_questions(load_project(self.cfg))
            return {m: [{"status": r.status, "data": bool(r.data)} for r in rs] for m, rs in results.items()}
        out: dict[str, list] = {}
        for q in questions:
            out.setdefault(q.module, []).append({"status": "open", "data": bool(q.data)})
        return out

    def changes(self) -> list[dict]:
        from .views import VIEWS_DIR, is_view_path

        folders = [m.path for m in self.cfg.modules] + list(self.cfg.shapes) + ([VIEWS_DIR] if (self.cfg.root / VIEWS_DIR).is_dir() else []) \
            + ([self.cfg.articles_path] if self.cfg.articles_path and (self.cfg.root / self.cfg.articles_path).is_dir() else [])
        # -z: names as they are (without it, Git escapes Überblick.md). A renamed file is one removed and one added.
        r = subprocess.run(["git", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", *folders],
                           cwd=self.cfg.root, capture_output=True)
        if r.returncode != 0:
            return []
        top = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=self.cfg.root, capture_output=True,
                             text=True).stdout.strip()
        out = []
        for line in filter(None, os.fsdecode(r.stdout).split("\0")):
            code, name = line[:2], line[3:]
            path = (Path(top) / name).resolve()
            try:
                rel = path.relative_to(self.cfg.root.resolve()).as_posix()
            except ValueError:
                continue
            if not rel.endswith(".ttl") and not is_view_path(rel) and not self.article_path(rel):
                continue
            status = "added" if "?" in code or "A" in code else "removed" if "D" in code else "modified"
            out.append({"path": rel, "status": status})
        return out


def suggest(config: Config, data: dict, assistant=None) -> dict:
    """AI drafts for a term as it is on the form (`turtle`: its file as it would be saved)."""
    from rdflib import URIRef

    from . import ai
    from .project import load_project
    from .turtle import parse_turtle

    task, term = str(data.get("task", "")), URIRef(str(data.get("iri", "")))
    if task not in ("definition", "synonyms", "translations", "broader"):
        raise EditError(400, f"Unknown task '{task}'.")
    project = load_project(config)
    if data.get("turtle"):
        try:
            draft = parse_turtle(str(data["turtle"]))
        except Exception as exc:  # the form makes valid Turtle, so this is unusual
            raise EditError(400, f"The form can't be read: {exc}") from exc
        project.data.remove((term, None, None))
        for t in draft.triples((term, None, None)):
            project.data.add(t)
    try:
        assistant = assistant or ai.Assistant(config.ai)
        if task == "definition" and data.get("count") == 3:
            drafts = ai.definition_choices(project, assistant, term, 3)
        elif task == "definition":
            drafts = ai.definitions(project, assistant, [term])
        elif task == "synonyms":
            drafts = ai.synonyms(project, assistant, term)
        elif task == "translations":
            drafts = ai.translations(project, assistant, [term])
        else:
            drafts = ai.broader(project, assistant, term)
    except ai.AIError as exc:
        raise EditError(502, str(exc)) from exc
    return {"model": assistant.model, "drafts": [
        {"kind": d.kind, "value": d.value, "values": d.values, "lang": d.lang, "label": d.label, "why": d.why,
         **({"iri": config.base_iri + d.value} if d.kind == "broader" else {})} for d in drafts]}


def make_handler(editor: LocalEditor, port: int):
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):  # keep the terminal quiet
            pass

        def send(self, status: int, body: bytes, content_type: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def send_raw(self, data: bytes, kind: str) -> None:
            # A picture for an <img>: an SVG opened on its own can't run a script on this origin.
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
            self.end_headers()
            self.wfile.write(data)

        def send_json(self, data, status: int = 200) -> None:
            self.send(status, json.dumps(data, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

        def guard(self, write: bool) -> bool:
            # Only this computer's browser, on this address (no DNS rebinding); writes need a header that
            # other websites can't send without permission (no cross-site requests).
            if self.headers.get("Host") not in allowed_hosts or (write and self.headers.get("X-Termloom") != "1"):
                self.send_json({"message": "Forbidden"}, 403)
                return False
            return True

        def do_GET(self):
            if not self.guard(False):
                return
            url = urlparse(self.path)
            p = url.path
            try:
                if p in ("/", "/edit"):
                    self.send_response(302)
                    self.send_header("Location", "/edit/")
                    self.end_headers()
                elif p == "/edit/settings.json":
                    # No readiness: the editor works it out with the checks engine, quickly, as files change.
                    self.send_json(settings(editor.cfg, "local"))
                elif p == "/edit/snapshot.json":
                    self.send_json(snapshot(editor.cfg))
                elif p == "/edit/external.json":
                    self.send_json(external_data(editor.cfg))
                elif p == "/edit/api/file":
                    self.send_json(editor.read(parse_qs(url.query).get("path", [""])[0]))
                elif p == "/edit/api/original":
                    self.send_json(editor.original(parse_qs(url.query).get("path", [""])[0]))
                elif p == "/edit/api/questions":
                    self.send_json(editor.questions())
                elif p == "/edit/api/changes":
                    self.send_json({"files": editor.changes()})
                elif p == "/edit/api/history":
                    self.send_json({"commits": editor.history(parse_qs(url.query).get("path", [""])[0])})
                elif p == "/edit/api/feedback":
                    self.send_json(editor.feedback())
                elif p == "/edit/api/waiting":
                    self.send_json(editor.waiting())
                elif p == "/edit/api/stale":
                    self.send_json(editor.stale())
                elif p == "/edit/api/raw":
                    data, kind = editor.raw(parse_qs(url.query).get("path", [""])[0])
                    self.send_raw(data, kind)
                elif p == "/edit/api/mermaid.js":
                    m = editor.cfg.articles_mermaid
                    if m in ("cdn", "off") or not (editor.cfg.root / m).is_file():
                        raise EditError(404, "Not found")
                    self.send(HTTPStatus.OK, (editor.cfg.root / m).read_bytes(), "text/javascript; charset=utf-8")
                else:
                    self.static(p)
            except EditError as e:
                self.send_json({"message": str(e)}, e.status)

        def do_PUT(self):
            if not self.guard(True):
                return
            if urlparse(self.path).path != "/edit/api/file":
                return self.send_json({"message": "Not found"}, 404)
            try:
                data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                self.send_json(editor.write(data["path"], data["text"], data.get("sha")))
            except EditError as e:
                self.send_json({"message": str(e)}, e.status)
            except (ValueError, KeyError) as e:
                self.send_json({"message": f"Bad request: {e}"}, 400)

        def do_POST(self):
            if not self.guard(True):
                return
            if urlparse(self.path).path == "/edit/api/suggest":
                try:
                    data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                    return self.send_json(suggest(editor.cfg, data))
                except EditError as e:
                    return self.send_json({"message": str(e)}, e.status)
                except (ValueError, KeyError, TypeError) as e:
                    return self.send_json({"message": f"Bad request: {e}"}, 400)
            if urlparse(self.path).path == "/edit/api/module":
                try:
                    data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                    return self.send_json(editor.add_module(data))
                except EditError as e:
                    return self.send_json({"message": str(e)}, e.status)
                except (ValueError, AttributeError) as e:
                    return self.send_json({"message": f"Bad request: {e}"}, 400)
            if urlparse(self.path).path != "/edit/api/commit":
                return self.send_json({"message": "Not found"}, 404)
            try:
                data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                changes = data["changes"]
                if not isinstance(changes, list) or not changes:
                    raise ValueError("no changes")
                self.send_json(editor.commit(changes, data.get("ai"), data.get("discarded")))
            except EditError as e:
                self.send_json({"message": str(e)}, e.status)
            except (ValueError, KeyError, TypeError) as e:
                self.send_json({"message": f"Bad request: {e}"}, 400)

        def static(self, p: str) -> None:
            types = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                     ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2"}
            if p in ("/edit/", "/edit/index.html"):
                return self.send(200, editor_page(editor.cfg, "local").encode("utf-8"), types[".html"])
            if p.startswith("/edit/") and p[6:] in EDITOR_FILES:
                f = EDITOR_DIR / p[6:]
            elif p.startswith("/edit/katex/") and ".." not in p and (KATEX_DIR / p[12:]).is_file():
                f = KATEX_DIR / p[12:]
            elif p.startswith("/assets/") and "/" not in p[8:] and (SITE_STATIC / p[8:]).is_file():
                f = SITE_STATIC / p[8:]
            else:
                return self.send_json({"message": "Not found"}, 404)
            self.send(HTTPStatus.OK, f.read_bytes(), types.get(f.suffix, "application/octet-stream"))

    return Handler


class Server(ThreadingHTTPServer):
    """A local server for a browser that asks for many files at once: the editor is some 60 JavaScript modules,
    which a browser fetches in parallel. With socketserver's queue of 5 waiting connections, the rest were reset
    and a page could stay at "Loading the vocabulary…"."""

    request_queue_size = 128
    daemon_threads = True


#: The checks engine's parts the server's requests use (articles, questions; writing and usage for AI drafts).
ENGINES = ("articles", "questions", "writing", "usage")


def start_engines() -> None:
    """Start the engine's parts before the server answers: a V8 engine started in a request's thread, while the
    server ran, crashed the process now and then (on Linux). Each takes a few hundredths of a second."""
    from . import engine

    for name in ENGINES:
        engine.module(name)


def serve(config: Config, port: int = 8001, open_browser: bool = True, term: str = "") -> None:
    start_engines()
    editor = LocalEditor(config)
    server = Server(("127.0.0.1", port), make_handler(editor, port))
    url = f"http://127.0.0.1:{port}/edit/" + (f"#term={term}" if term else "")
    print(f"Editor for {config.title} at {url}  (Ctrl+C to stop)")
    print("Changes are saved straight into the project's files; commit them with Git as usual.")
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
