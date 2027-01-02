"""``termloom edit``: the local server of the browser editor (src/termloom/editor/), which saves straight into the
project's files. Its settings and data are in project_data.py, its page and files in editor_site.py."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import shutil
import subprocess
import threading
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from .. import PACKAGE
from ..adapters import web_page
from ..files.config import Config
from ..model.project_data import editor_settings, external_data, snapshot
from ..publishing.editor_site import EDITOR_DIR, EDITOR_FILES, KATEX_DIR, editor_page
from . import beside

SITE_STATIC = PACKAGE / "templates" / "site" / "static"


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
        self.beside = beside.addresses(config)  # where the editors of the data sources are, on this computer
        self._digest: tuple[tuple, bytes] | None = None  # the files it was made of, and the digest
        self._digesting = threading.Lock()

    def resolve(self, rel: str, deleting: bool = False) -> Path:
        """Only term and ontology files may be read or written: .ttl files inside a module folder, but not the
        module's other own files. Ontology files: _ontology/<Id>.ttl, _ontology.ttl and _individuals/<id>.ttl;
        groups of terms: _groups/<id>.ttl (groups.py). A module's _scheme.ttl, where its code systems are declared (codes.py), may be changed, never deleted.
        And saved views: views/<name>.json; the answers to what a data source asks for: data/<source>.answers.json
        (answers.py); the answers to a module's guide: guide/<module>.json (guidefile.py); sources: sources/<name>.md (source_files.py); and articles: .md files and pictures in the articles folder, not in a
        folder or with a name that starts with _ or . (articles.py)."""
        from ..changes.authoring import SCHEME_FILE
        from ..changes.tidy import ONTOLOGY_DIR, ONTOLOGY_FILE
        from ..files.config import reserved_name
        from ..files.views import is_view_path
        from ..model.groups import GROUPS_DIR
        from ..model.ontology import INDIVIDUALS_DIR

        root = self.cfg.root.resolve()
        path = (root / rel).resolve()
        if is_view_path(rel) and path.parent == (root / "views").resolve():
            return path
        if self.answers_path(rel) and path.parent == (root / "data").resolve():
            return path
        if self.guide_path(rel) and path.parent == (root / "guide").resolve():
            return path
        if self.source_path(rel) and path.parent == (root / "sources").resolve():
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

    def answers_path(self, rel: str) -> bool:
        """Whether `rel` holds the answers to one of the project's data sources."""
        from ..model.answers import FILE

        found = FILE.fullmatch(rel)
        return bool(found) and any(s.name == found[1] for s in self.cfg.data)

    def guide_path(self, rel: str) -> bool:
        """Whether `rel` holds the answers to the guide of one of the project's modules."""
        from ..model.guidefile import FILE

        found = FILE.fullmatch(rel)
        return bool(found) and any(m.id == found[1] for m in self.cfg.modules)

    @staticmethod
    def source_path(rel: str) -> bool:
        """Whether `rel` is the file of one of the project's sources."""
        from ..files.source_files import FILE

        return FILE.fullmatch(rel) is not None

    def article_path(self, rel: str) -> bool:
        """Whether `rel` is an article (.md) or a picture of one, below the articles folder and not reserved."""
        from ..model.articles import PICTURE_SUFFIXES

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
        from ..model.articles import PICTURE_SUFFIXES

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
        """A new module, as `termloom add module` makes it (the editor's New module…), and CODEOWNERS made again
        when the project has one."""
        with self._saving:
            return self._add_module(data)

    def _add_module(self, data: dict) -> dict:
        from ..changes.authoring import add_module_to_config
        from ..changes.routing import update_codeowners
        from ..files.config import ConfigError

        module_id = str(data.get("id", "")).strip()
        if any(m.id == module_id for m in self.cfg.modules):
            raise EditError(409, f"There is already a module '{module_id}'.")
        try:
            module = add_module_to_config(self.cfg, module_id, str(data.get("title", "")), str(data.get("aim", "")),
                                          str(data.get("steward", "")), str(data.get("description", "")),
                                          [str(q) for q in data.get("questions") or []])
        except ConfigError as e:
            raise EditError(400, str(e)) from e
        update_codeowners(self.cfg)
        return {"id": module.id, "path": module.path}

    def address(self, data: dict) -> dict:
        """Another web address for the vocabulary (changes/address.py): what it changes, and with `write` also done. Then the page has to
        be loaded again."""
        from ..changes.address import AddressError, change_address, write
        from ..files.config import load_config

        with self._saving:
            try:
                found = change_address(self.cfg, str(data["address"]), str(data.get("prefix") or ""))
                if data.get("write") is True:
                    write(self.cfg, found)
                    self.cfg = load_config(self.cfg.root)
            except AddressError as e:
                raise EditError(400, str(e)) from e
            except OSError as e:
                raise EditError(500, f"Nothing was changed: {e.strerror or e}.") from e
        return {"files": list(found.changes), "elsewhere": found.elsewhere}

    def modules(self, data: dict) -> dict:
        """Rename, join or remove a module (changes/modules.py): what it changes, and with `write` also done. Then the page has to be
        loaded again."""
        from ..changes.modules import ModuleError, join_modules, remove_module, rename_module, write
        from ..files.config import load_config

        action, module, to = str(data["action"]), str(data["module"]), str(data.get("to") or "")
        with self._saving:
            try:
                if action == "rename":
                    found = rename_module(self.cfg, module, to, str(data.get("title") or ""))
                elif action == "join":
                    found = join_modules(self.cfg, module, to)
                elif action == "remove":
                    found = remove_module(self.cfg, module)
                else:
                    raise EditError(400, f"There is no action '{action}' for a module.")
                if data.get("write") is True:
                    write(self.cfg, found)
                    self.cfg = load_config(self.cfg.root)
            except ModuleError as e:
                raise EditError(400, str(e)) from e
            except OSError as e:
                raise EditError(500, f"Nothing was changed: {e.strerror or e}.") from e
        return {"module": found.module, "files": sorted(found.changes), "notes": found.notes, "elsewhere": found.elsewhere}

    def commit(self, changes: list[dict], ai: list | None = None, discarded: list | None = None) -> dict:
        """Write and delete several files: all are checked first, so either all change or none does.
        `text` None deletes the file; `sha` is what the file must be now (None: it must not exist).
        `ai`: the AI drafts the person used on the form ({entity, field, lang, text, task, model}): those still
        there, exactly, get a record of where they came from (provenance.py). `discarded`: the drafts the person
        discarded ({task, reason}), counted for the yield of AI suggestions."""
        with self._saving:
            return self._commit(changes, ai, discarded)

    def _commit(self, changes: list[dict], ai: list | None, discarded: list | None) -> dict:
        from ..files.fmt import format_text
        from ..files.history import rename_case

        plan = []
        going = {c["path"] for c in changes if c.get("base64") is None and c["text"] is None}
        for c in changes:
            if c.get("base64") is not None:  # a picture of an article
                path = self.picture(c)
                plan.append((path, c["base64"]))
                continue
            path, text, sha = self.resolve(c["path"], deleting=c["text"] is None), c["text"], c.get("sha")
            recased = False
            if sha is None and text is not None and path.parent.is_dir():
                clash = next((p.name for p in path.parent.iterdir()
                              if p.name != path.name and p.name.casefold() == path.name.casefold()), "")
                # pallet.ttl becomes Pallet.ttl: the old one goes in the same step
                recased = bool(clash) and path.with_name(clash).relative_to(self.cfg.root.resolve()).as_posix() in going
                if clash and not recased:
                    raise EditError(409, f"There is already a file {clash} whose name differs only in "
                                         "upper/lower case. Choose another identifier.")
            current = path.read_bytes() if path.exists() and not recased else None
            if (current is None) != (sha is None) or (current is not None and blob_sha(current) != sha):
                raise EditError(409, "This term was changed outside the editor in the meantime. It has been "
                                     "reloaded; please make your change again.")
            if self.is_picture(c["path"]) and text is not None:
                raise EditError(400, "A picture is sent as base64.")
            if text is not None and self.source_path(c["path"]):
                from ..files.source_files import parse_source

                why = parse_source(path.stem, text)["error"]
                if why:
                    raise EditError(400, f"This source can't be saved: {why}.")
            if text is not None and path.suffix.lower() == ".md":  # an article: as articles.js writes it
                if "\r" in text or "\0" in text or (text and not text.endswith("\n")):
                    raise EditError(500, "The editor wrote the article with unusual line endings. Please report this; "
                                         "nothing was saved.")
                if len(text.encode("utf-8")) > ARTICLE_LIMIT:
                    raise EditError(400, "This article is longer than 1 MB. Split it into several articles.")
            elif text is not None and self.answers_path(c["path"]):
                from ..model.answers import AnswersError, dumps
                from ..model.answers import check as check_answers

                try:
                    given = check_answers(text)
                except AnswersError as e:
                    raise EditError(400, f"This answer can't be saved: {e}.") from e
                if dumps(given) != text:
                    raise EditError(500, "The editor wrote the answers differently from termloom. Please report this; "
                                         "nothing was saved.")
            elif text is not None and self.guide_path(c["path"]):
                from ..model import guidefile

                try:
                    said = guidefile.check(text)
                except guidefile.GuideFileError as e:
                    raise EditError(400, f"This answer can't be saved: {e}.") from e
                if guidefile.dumps(said) != text:
                    raise EditError(500, "The editor wrote the answers differently from termloom. Please report this; "
                                         "nothing was saved.")
            elif text is not None and path.suffix == ".json":  # a saved view
                from ..files.views import ViewError, canonical, check

                try:
                    view = check(text)
                except ViewError as e:
                    raise EditError(400, f"This view can't be saved: {e}.") from e
                if canonical(view) != text:
                    raise EditError(500, "The editor wrote the view differently from termloom. Please report this; "
                                         "nothing was saved.")
            elif text is not None:
                try:
                    same, why = format_text(self.cfg, text) == text, None
                except Exception as e:  # noqa: BLE001 (raised again below, unless Git has this text)
                    same, why = False, e
                # The browser's formatter must agree with termloom check --fix. Putting back what Git has is always fine; asking Git
                # last, as that takes a process for each file.
                if not same and text != self.original(c["path"]).get("text"):
                    if why:
                        raise EditError(400, f"The editor produced Turtle that can't be read: {why}") from why
                    raise EditError(500, "The editor's Turtle differs from 'termloom check --fix'. Please report this; "
                                         "nothing was saved.")
            plan.append((path, text))
        plan.sort(key=lambda x: x[1] is not None)  # what goes first
        folders = [(self.cfg.root / m.path).resolve() for m in self.cfg.modules]
        articles = (self.cfg.root / (self.cfg.articles_path or "views")).resolve()
        try:
            write_all([(path, text.encode("utf-8") if isinstance(text, str) else text) for path, text in plan])
        except OSError as e:
            raise EditError(500, f"Nothing was saved: {e.strerror or e} ({Path(e.filename).name if e.filename else 'a file'}).") from e
        top = self.cfg.root.resolve()
        rename_case(top, sorted(going), [path.relative_to(top).as_posix() for path, text in plan if text is not None])
        for path, text in plan:
            if text is None:
                parent = path.parent  # remove folders left empty (by-letter layout), not the module's own
                while parent not in folders and parent != articles and parent.is_dir() and not any(parent.iterdir()):
                    parent.rmdir()
                    parent = parent.parent
        if ai:
            self.record_ai(plan, ai)
        if discarded:
            from ..model.provenance import record_discards

            record_discards(self.cfg, discarded)
        # The editor checks what was saved itself, with the checks engine (in a worker): validating the whole
        # project here would make every save as slow as `termloom check`.
        return {"issues": []}

    def picture(self, c: dict) -> Path:
        """A picture to write (`base64`), checked: its path, its sha (it must be new, or unchanged since read), its
        kind and size (articles.picture_problem). Returns its path; its bytes replace c["base64"] in the plan."""
        from ..model.articles import picture_problem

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
        """From the project's Git history: {stale: {article id: why it may be out of date}, staleChanges: {article id: the
        texts before and after} (articles.out_of_date), edited: {article id: when its text changed since it was checked},
        former: names terms had that links still use (articles.former_names)}."""
        from ..files.history import project_history
        from ..files.project import load_project
        from ..model.articles import check, out_of_date, text_changed

        project = load_project(self.cfg)
        folders = [m.path for m in self.cfg.modules] + [self.cfg.articles_path]
        history = project_history(self.cfg.root, folders)
        found = check(project, history)
        if not found["articles"]:
            return {"stale": {}, "staleChanges": {}, "edited": {}, "former": {}}
        stale = out_of_date(project, found["articles"], history)
        return {"stale": {k: v["why"] for k, v in stale.items()}, "staleChanges": {k: v["changes"] for k, v in stale.items() if v["changes"]},
                "edited": text_changed(self.cfg, found["articles"], history), "former": found["former"]}

    def me(self) -> dict:
        """Who works on this computer, for "I checked this": the account on GitHub, or else the name that Git puts in commits."""
        from ..adapters.github_api import GitHubError, login

        try:
            api = login(self.cfg) if self.cfg.github.enabled else None
            if api is not None and (name := api.request("GET", "/user").get("login")):
                return {"name": f"@{name}"}
        except (GitHubError, OSError):
            pass
        r = subprocess.run(["git", "config", "user.name"], cwd=self.cfg.root, capture_output=True, text=True, encoding="utf-8")
        return {"name": r.stdout.strip()}

    def record_ai(self, plan: list, used: list) -> None:
        """Records of the AI drafts that were saved as they were drafted (a person's edit makes them theirs)."""
        from ..files.turtle import parse_turtle
        from ..model.provenance import FIELDS, Record, files_for, prompt_of, today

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

    def digest(self) -> bytes:
        """The digest of the files as they are now, for the editors of data (beside.py); made again when a file changed."""
        from ..publishing.digest import dumps
        from . import api

        with self._digesting:
            now = self._stamp()
            if self._digest is None or self._digest[0] != now:
                try:
                    text = dumps(api.load(self.cfg.root).digest())
                except api.ProjectError as exc:
                    raise EditError(409, f"The digest can't be made: {exc}") from exc
                self._digest = (now, text.encode("utf-8"))
            return self._digest[1]

    def _stamp(self) -> tuple:
        """The project's data files as they are on disk now: another program may change them too."""
        out = []
        for folder, inside, names in os.walk(self.cfg.root):
            inside[:] = sorted(d for d in inside if not d.startswith(".") and d not in ("dist", "_site", "node_modules"))
            for name in sorted(names):
                if name.endswith((".ttl", ".yaml", ".yml", ".json")):
                    try:
                        s = os.stat(os.path.join(folder, name))
                    except OSError:  # gone in the meantime
                        continue
                    out.append((folder, name, s.st_mtime_ns, s.st_size))
        return tuple(out)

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
        from ..files.history import file_history

        path = self.resolve(rel)
        return [{"date": c.date, "author": c.author, "message": c.message, "url": "", "draft": False}
                for c in file_history(self.cfg.root, path.relative_to(self.cfg.root.resolve()).as_posix())]

    def feedback(self) -> dict:
        """The open feedback issues, when the project is on GitHub and a token (GITHUB_TOKEN, or the GitHub
        CLI's) can read them. Read once per editing session."""
        if self._feedback is None:
            from ..adapters.github_api import GitHubError, login

            self._feedback = {"available": False, "issues": []}
            api = login(self.cfg) if self.cfg.github.enabled else None
            if api is not None:
                try:
                    issues = api.paginate("issues?state=open&labels=feedback")
                    self._feedback = {"available": True, "issues": [i for i in issues if "pull_request" not in i]}
                except (GitHubError, OSError):
                    pass
        return self._feedback

    def _github(self):
        """GitHub, with a sign-in of this computer (GITHUB_TOKEN, or the GitHub CLI's)."""
        from ..adapters.github_api import login

        api = login(self.cfg) if self.cfg.github.enabled else None
        if api is None:
            raise EditError(400, "There is no sign-in for GitHub on this computer. Run: gh auth login")
        return api

    def suggestion(self, number: int) -> dict:
        """A reader's suggestion, as it is on GitHub now."""
        from ..adapters.github_api import GitHubError
        from ..services.suggestions import suggestion_issue

        try:
            return suggestion_issue(self._github(), number)
        except (GitHubError, OSError) as e:
            raise EditError(502, f"GitHub didn't give the suggestion: {e}") from e

    def decide(self, data: dict) -> dict:
        """Accept or decline a reader's suggestion, on GitHub (services/suggestions.py)."""
        from ..adapters.github_api import GitHubError
        from ..services.suggestions import SuggestionError, decide

        accept, reason = data["accept"] is True, str(data.get("reason") or "").strip()
        if not accept and not reason:
            raise EditError(400, "Say why it isn't taken over.")
        try:
            done = decide(self._github(), int(data["number"]), str(data["seen"]), accept, data.get("body"), reason)
        except SuggestionError as e:
            raise EditError(400, str(e)) from e
        except (GitHubError, OSError) as e:
            raise EditError(502, f"GitHub refused it: {e}") from e
        if not done:
            raise EditError(409, "The suggestion changed while you looked at it. It has been loaded again; please look once more.")
        self._feedback = self._waiting = None  # read again
        return {"ok": True}

    def page(self, data: dict) -> dict:
        """What a web page says about itself, to fill in a source; only when the project allows it (web_page.py)."""
        if not self.cfg.lookups.sources:
            raise EditError(403, "This project doesn't look sources up. An admin can switch it on: lookups.sources in ontology.yaml.")
        try:
            return web_page.read_page(str(data["url"]))
        except web_page.PageError as e:
            raise EditError(422, str(e)) from e

    def version(self) -> dict:
        """What Propose would do with the changes now (services/versions.py)."""
        from ..adapters.github_api import login
        from ..services.versions import GitError, look

        try:
            return look(self.cfg, [c["path"] for c in self.changes()], login(self.cfg) if self.cfg.github.enabled else None).to_dict()
        except GitError as e:
            raise EditError(500, str(e)) from e

    def propose(self, data: dict) -> dict:
        """Propose the changes on GitHub, save them as a version in Git, or go on after a proposal was accepted: `do`. Only
        what the person saw (`seen`). No file is saved meanwhile."""
        from ..adapters.github_api import login
        from ..services import versions

        do, seen = data["do"], str(data["seen"])
        title, body = str(data.get("title") or ""), str(data.get("body") or "")
        with self._saving:
            files = [c["path"] for c in self.changes()]
            api = login(self.cfg) if self.cfg.github.enabled else None
            try:
                if do == "propose":
                    done = versions.propose(self.cfg, files, api, seen, title, body, str(data.get("text") or ""))
                elif do == "save":
                    done = versions.save(self.cfg, files, seen, title, body)
                elif do == "goon":
                    done = versions.go_on(self.cfg, files, api, seen)
                else:
                    raise EditError(400, "Propose, save, or go on?")
            except versions.Moved as e:
                raise EditError(409, str(e)) from e
            except versions.VersionError as e:
                raise EditError(400, str(e)) from e
        self._feedback = self._waiting = None  # read again
        return done

    def waiting(self) -> dict:
        """Open suggestions and pull requests, by how long they have waited for a decision (waiting.py), when the
        project is on GitHub and a token can read them. Read once per editing session."""
        if self._waiting is None:
            from ..adapters.github_api import GitHubError, login
            from ..services.waiting import waiting

            self._waiting = {"available": False, "items": []}
            api = login(self.cfg) if self.cfg.github.enabled else None
            if api is not None:
                try:
                    self._waiting = {"available": True, "items": [w.to_dict() for w in waiting(self.cfg, api)]}
                except (GitHubError, OSError):
                    pass
        return self._waiting

    def questions(self) -> dict:
        """The competency questions' results per module, as the checks engine takes them for the guide. That
        needs the whole project loaded: also a question without a query of its own can have an answer, from its form."""
        from ..files.project import load_project
        from ..files.questions import load_questions
        from ..model.pipeline import for_checks, run_questions

        if not load_questions(self.cfg)[0]:
            return {}
        return for_checks(run_questions(load_project(self.cfg)))

    def changes(self) -> list[dict]:
        from ..files.project import modules_before
        from ..files.views import VIEWS_DIR, is_view_path

        folders = [m.path for m in self.cfg.modules] + [m["path"] for m in modules_before(self.cfg)] + list(self.cfg.shapes) + ([VIEWS_DIR] if (self.cfg.root / VIEWS_DIR).is_dir() else []) \
            + (["sources"] if (self.cfg.root / "sources").is_dir() else []) + (["guide"] if (self.cfg.root / "guide").is_dir() else []) \
            + (["data"] if self.cfg.data and (self.cfg.root / "data").is_dir() else []) \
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
            if not rel.endswith(".ttl") and not is_view_path(rel) and not self.answers_path(rel) and not self.guide_path(rel) \
                    and not self.source_path(rel) and not self.article_path(rel):
                continue
            status = "added" if "?" in code or "A" in code else "removed" if "D" in code else "modified"
            out.append({"path": rel, "status": status})
        return out


def suggest(config: Config, data: dict, assistant=None) -> dict:
    """AI drafts for a term as it is on the form (`turtle`: its file as it would be saved)."""
    from rdflib import URIRef

    from ..files.project import load_project
    from ..files.turtle import parse_turtle
    from ..services import ai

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

        def send(self, status: int, body: bytes, content_type: str, headers: dict[str, str] | None = None) -> None:
            self.send_response(status)
            for name, value in (headers or {}).items():
                self.send_header(name, value)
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
                    self.send_json(editor_settings(editor.cfg, "local"))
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
                elif p == "/edit/api/suggestion":
                    number = parse_qs(url.query).get("number", [""])[0]
                    if not number.isdigit():
                        raise EditError(400, "Which suggestion?")
                    self.send_json(editor.suggestion(int(number)))
                elif p == "/edit/api/feedback":
                    self.send_json(editor.feedback())
                elif p == "/edit/api/waiting":
                    self.send_json(editor.waiting())
                elif p == "/edit/api/version":
                    self.send_json(editor.version())
                elif p == "/edit/api/me":
                    self.send_json(editor.me())
                elif p == "/edit/api/stale":
                    self.send_json(editor.stale())
                elif p == "/edit/api/beside":
                    self.send_json(beside.running(editor.beside))
                elif p == "/api/digest.json":  # for the editors of data (beside.py)
                    self.send(200, editor.digest(), "application/json; charset=utf-8", {"Link-Template": beside.OFFERS})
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
            if urlparse(self.path).path == "/edit/api/suggestion":
                try:
                    data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                    return self.send_json(editor.decide(data))
                except EditError as e:
                    return self.send_json({"message": str(e)}, e.status)
                except (ValueError, KeyError, TypeError) as e:
                    return self.send_json({"message": f"Bad request: {e}"}, 400)
            if urlparse(self.path).path == "/edit/api/version":
                try:
                    data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                    return self.send_json(editor.propose(data))
                except EditError as e:
                    return self.send_json({"message": str(e)}, e.status)
                except (ValueError, KeyError, TypeError) as e:
                    return self.send_json({"message": f"Bad request: {e}"}, 400)
            if urlparse(self.path).path == "/edit/api/page":
                try:
                    data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                    return self.send_json(editor.page(data))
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
            if (path := urlparse(self.path).path) in ("/edit/api/address", "/edit/api/modules"):
                try:
                    data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                    return self.send_json(editor.address(data) if path.endswith("/address") else editor.modules(data))
                except EditError as e:
                    return self.send_json({"message": str(e)}, e.status)
                except (ValueError, KeyError, TypeError, AttributeError) as e:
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
    """A local server for a browser that asks for many files at once: the editor starts with some 70 JavaScript files,
    which a browser fetches in parallel. With socketserver's queue of 5 waiting connections, the rest were reset
    and a page could stay at "Loading the vocabulary…"."""

    request_queue_size = 128
    daemon_threads = True


#: The checks engine's parts the server's requests use (articles, questions; writing and usage for AI drafts; the digest's relationships).
ENGINES = ("articles", "questions", "writing", "usage", "relationships")


def start_engines() -> None:
    """Start the engine's parts before the server answers: a V8 engine started in a request's thread, while the
    server ran, crashed the process now and then (on Linux). Each takes a few hundredths of a second."""
    from ..model import engine

    for name in ENGINES:
        engine.module(name)


def serve(config: Config, port: int = 8001, open_browser: bool = True, term: str = "") -> None:
    start_engines()
    editor = LocalEditor(config)
    server = Server(("127.0.0.1", port), make_handler(editor, port))
    url = f"http://127.0.0.1:{port}/edit/" + (f"#term={term}" if term else "")
    print(f"Editor for {config.title} at {url}  (Ctrl+C to stop)")
    print("Changes are saved straight into the project's files; propose them with Changes in the editor, or commit them with Git.")
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
