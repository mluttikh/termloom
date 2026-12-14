"""The browser editor (src/termloom/editor/): its settings and data, for the website and for
``termloom edit``, which serves it locally and saves straight into the project's files."""

from __future__ import annotations

import hashlib
import json
import re
import os
import shutil
import subprocess
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from .config import Config
from .namespaces import STATUSES

EDITOR_DIR = Path(__file__).parent / "editor"
SITE_STATIC = Path(__file__).parent / "templates" / "site" / "static"
EDITOR_FILES = ["index.html", "app.js", "ui.js", "model.js", "ontology.js", "backends.js", "turtle.js", "store.js", "tree.js", "find.js", "facets.js", "page.js", "define.js", "sitepages.js", "sitesearch.js", "checks-worker.js", "checks.js", "rules.json", "sheet.js", "bulk.js", "lens.js", "lensview.js", "map.js", "mapview.js", "compare.js", "testcards.js", "consequences.js", "datause.js", "agent.js", "questions.js", "el.js", "waiting.js", "reviewcards.js", "suggest.js", "suggestview.js", "picker.js", "pickerview.js", "reviewroom.js", "patterns.js", "duplicates.js", "mentions.js", "codes.js", "aiready.js", "usage.js", "writing.js", "contrasts.js", "experts.js", "rename.js", "network.js", "networkview.js", "lookup.js", "shapes.js", "expressions.js", "articles.js", "markdownit.js", "mdfootnote.js", "katex.js", "editor.css"]


def settings(config: Config, mode: str, readiness: dict | None = None) -> dict:
    """What the editor needs to know about the project (settings.json). `readiness`: per module, what it
    still needs for its next stage (pipeline.readiness), shown on the module's page in the editor."""
    from .config import STAGES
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
    }


def module_files(config: Config) -> list[Path]:
    """Every file in the module folders, and the SHACL rules. The editor changes term, ontology and shape
    files, and reads the others too, for instance to see that a class models a term."""
    files = []
    for folder in [config.root / m.path for m in config.modules] + [config.root / d for d in config.shapes]:
        if folder.is_dir():
            files += sorted(p for p in folder.rglob("*.ttl") if p not in files)
    return files


def snapshot(config: Config, published: bool = False) -> dict:
    """The Turtle of every module file, the saved views, the test cards, the Turtle of the external
    ontologies, which the checks engine needs to run in the browser, and where data uses each entity
    (snapshot.json). `published`: for the editor on the website, which shows of each data source only what
    the website may."""
    from .data import for_editor
    from .patterns import read_patterns
    from .provenance import load as load_provenance
    from .pipeline import load_tests
    from .views import read_views

    external = {}
    for e in config.external:
        path = config.root / e.file
        if path.is_file():
            external[Path(e.file).as_posix()] = path.read_text(encoding="utf-8")
    return {"files": {p.relative_to(config.root).as_posix(): p.read_text(encoding="utf-8") for p in module_files(config)},
            "views": read_views(config), "tests": load_tests(config), "external": external,
            "patterns": read_patterns(config), "data": for_editor(config, published),
            "provenance": [r.to_dict() for r in load_provenance(config) if not r.edited]}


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


def write_editor(config: Config, out: Path, readiness: dict | None = None, version: str = "") -> None:
    """Put the editor at <site>/edit/, for editing on GitHub from the published website. With a `version`
    (site.code_version), its files ask for each other with ?v=<version>, so that a browser loads all the new
    ones after a new build rather than a mix of new and kept old ones (see versioned)."""
    out.mkdir(parents=True, exist_ok=True)
    for name in EDITOR_FILES:
        if version and name.endswith((".html", ".js")):
            (out / name).write_text(versioned((EDITOR_DIR / name).read_text(encoding="utf-8"), version), encoding="utf-8")
        else:
            shutil.copy(EDITOR_DIR / name, out / name)
    (out / "settings.json").write_text(json.dumps(settings(config, "github", readiness), ensure_ascii=False),
                                       encoding="utf-8")
    (out / "snapshot.json").write_text(json.dumps(snapshot(config, published=True), ensure_ascii=False),
                                       encoding="utf-8")
    (out / "external.json").write_text(json.dumps(external_data(config), ensure_ascii=False, separators=(",", ":")),
                                       encoding="utf-8")


# The editor's own files as other files name them: "./ui.js" in an import, "checks-worker.js" for the Worker,
# "rules.json", "app.js" and "editor.css" in index.html, and the site's "../assets/style.css".
_OWN_FILE = re.compile(r"""(?P<q>["'])(?P<path>(?:\./)?(?:%s)|\.\./assets/style\.css)(?P=q)"""
                       % "|".join(re.escape(n) for n in EDITOR_FILES if n != "index.html"))


def versioned(text: str, version: str) -> str:
    """`text` (one of the editor's files) with ?v=<version> on the names of the editor's own files."""
    return _OWN_FILE.sub(lambda m: f"{m['q']}{m['path']}?v={version}{m['q']}", text)


def blob_sha(data: bytes) -> str:
    """Git's object id for a file's content, used to notice concurrent changes."""
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


# -- the local server -------------------------------------------------------------------------------

class EditError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class LocalEditor:
    def __init__(self, config: Config):
        self.cfg = config
        self._feedback: dict | None = None
        self._waiting: dict | None = None

    def resolve(self, rel: str, deleting: bool = False) -> Path:
        """Only term and ontology files may be read or written: .ttl files inside a module folder, but not the
        module's other own files. Ontology files: _ontology/<Id>.ttl, _ontology.ttl and _individuals/<id>.ttl.
        A module's _scheme.ttl, where its code systems are declared (codes.py), may be changed, never deleted.
        And saved views: views/<name>.json."""
        from .authoring import SCHEME_FILE
        from .config import reserved_name
        from .ontology import INDIVIDUALS_DIR
        from .tidy import ONTOLOGY_DIR, ONTOLOGY_FILE
        from .views import is_view_path

        root = self.cfg.root.resolve()
        path = (root / rel).resolve()
        if is_view_path(rel) and path.parent == (root / "views").resolve():
            return path
        for folder in ((root / d.strip("/")).resolve() for d in self.cfg.shapes):  # SHACL rules
            if path.suffix == ".ttl" and folder in path.parents:
                return path
        for folder in ((root / m.path).resolve() for m in self.cfg.modules):
            if path.suffix != ".ttl" or folder not in path.parents:
                continue
            parts = path.relative_to(folder).parts
            if not reserved_name(parts[0]) or (parts[0] in (ONTOLOGY_DIR, INDIVIDUALS_DIR) and len(parts) == 2) \
                    or parts == (ONTOLOGY_FILE,) or (parts == (SCHEME_FILE,) and not deleting):
                return path
        raise EditError(403, f"Not a term, ontology or SHACL file of this project: {rel}")

    def read(self, rel: str) -> dict:
        path = self.resolve(rel)
        if not path.exists():
            return {"exists": False}
        data = path.read_bytes()
        return {"exists": True, "text": data.decode("utf-8"), "sha": blob_sha(data)}

    def write(self, rel: str, text: str, sha: str | None) -> dict:
        result = self.commit([{"path": rel, "text": text, "sha": sha}])
        return {"sha": blob_sha(text.encode("utf-8")), "issues": result["issues"]}

    def commit(self, changes: list[dict], ai: list | None = None) -> dict:
        """Write and delete several files: all are checked first, so either all change or none does.
        `text` None deletes the file; `sha` is what the file must be now (None: it must not exist).
        `ai`: the AI drafts the person used on the form ({entity, field, lang, text, task, model}): those still
        there, exactly, get a record of where they came from (provenance.py)."""
        from .fmt import format_text

        plan = []
        for c in changes:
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
            if text is not None and path.suffix == ".json":  # a saved view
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
        for path, text in plan:
            if text is None:
                path.unlink(missing_ok=True)
                parent = path.parent  # remove folders left empty (by-letter layout), not the module's own
                while parent not in folders and parent.is_dir() and not any(parent.iterdir()):
                    parent.rmdir()
                    parent = parent.parent
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text, encoding="utf-8")
        if ai:
            self.record_ai(plan, ai)
        # The editor checks what was saved itself, with the checks engine (in a worker): validating the whole
        # project here would make every save as slow as `termloom validate`.
        return {"issues": []}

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
        for path, text in files_for(self.cfg, records).items():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")

    def original(self, rel: str) -> dict:
        """The file as in Git's last commit (HEAD), the version before this editing session."""
        path = self.resolve(rel)
        r = subprocess.run(["git", "show", f"HEAD:./{path.relative_to(self.cfg.root.resolve()).as_posix()}"],
                           cwd=self.cfg.root, capture_output=True)
        if r.returncode != 0:
            return {"exists": False}
        return {"exists": True, "text": r.stdout.decode("utf-8")}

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

        folders = [m.path for m in self.cfg.modules] + ([VIEWS_DIR] if (self.cfg.root / VIEWS_DIR).is_dir() else [])
        r = subprocess.run(["git", "status", "--porcelain", "--untracked-files=all", "--", *folders],
                           cwd=self.cfg.root, capture_output=True, text=True)
        if r.returncode != 0:
            return []
        top = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=self.cfg.root, capture_output=True,
                             text=True).stdout.strip()
        out = []
        for line in r.stdout.splitlines():
            code, name = line[:2], line[3:].split(" -> ")[-1].strip('"')
            path = (Path(top) / name).resolve()
            try:
                rel = path.relative_to(self.cfg.root.resolve()).as_posix()
            except ValueError:
                continue
            if not rel.endswith(".ttl") and not is_view_path(rel):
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
        if task == "definition":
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
        def log_message(self, fmt, *args):  # keep the terminal quiet
            pass

        def send(self, status: int, body: bytes, content_type: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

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
            if urlparse(self.path).path != "/edit/api/commit":
                return self.send_json({"message": "Not found"}, 404)
            try:
                data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                changes = data["changes"]
                if not isinstance(changes, list) or not changes:
                    raise ValueError("no changes")
                self.send_json(editor.commit(changes, data.get("ai")))
            except EditError as e:
                self.send_json({"message": str(e)}, e.status)
            except (ValueError, KeyError, TypeError) as e:
                self.send_json({"message": f"Bad request: {e}"}, 400)

        def static(self, p: str) -> None:
            types = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                     ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml"}
            if p.startswith("/edit/") and p[6:] in (EDITOR_FILES + [""]):
                f = EDITOR_DIR / (p[6:] or "index.html")
            elif p.startswith("/assets/") and "/" not in p[8:] and (SITE_STATIC / p[8:]).is_file():
                f = SITE_STATIC / p[8:]
            else:
                return self.send_json({"message": "Not found"}, 404)
            self.send(HTTPStatus.OK, f.read_bytes(), types.get(f.suffix, "application/octet-stream"))

    return Handler


def serve(config: Config, port: int = 8001, open_browser: bool = True, term: str = "") -> None:
    editor = LocalEditor(config)
    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(editor, port))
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
