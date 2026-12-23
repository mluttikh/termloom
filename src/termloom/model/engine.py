"""The checks engine. The checks of terms, classes, properties and individuals, and what a module still
needs for its next stage, have one implementation: in JavaScript (editor/checks.js), so that the editor
in the browser finds exactly what `termloom validate`, the website build and CI find.

termloom runs it in V8, the JavaScript engine of Chrome and Node.js, which the `mini-racer` package brings
with it: nothing else to install. On a system mini-racer has no build for, it uses Node.js instead, if it
is installed. The editor's modules are ES modules; `bundle` joins the ones the engine needs into one
script for V8, each in its own scope, as the browser would load them.

The engine reads the Turtle that `termloom fmt` writes. A file that rdflib can read but the engine can't
(Turtle written by other tools) is passed to it as termloom writes it, so the checks see the same data.
"""

from __future__ import annotations

import atexit
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import weakref
from collections.abc import Callable
from functools import cache

from .. import PACKAGE
from ..files.project import LoadedProject, is_shape_file
from ..files.turtle import serialize

EDITOR = PACKAGE / "editor"
RUNNER = EDITOR / "run.mjs"  # runs a module with Node.js, where mini-racer has no build
NODE_MAJOR = 20


class EngineError(RuntimeError):
    pass


# -- the engine's modules, as one script -------------------------------------------------------------

IMPORT = re.compile(r'^import \{([^}]*)\} from "\./([a-z-]+)\.js";[ \t]*$', re.MULTILINE)
EXPORT_DECLARATION = re.compile(r"^export ((?:async )?function\*? |class |const |let )([A-Za-z_$][\w$]*)", re.MULTILINE)
EXPORT_LIST = re.compile(r"^export \{([^}]*)\};?[ \t]*$", re.MULTILINE)


def _names(spec: str) -> list[tuple[str, str]]:
    """`a, b as c` -> [(a, a), (b, c)]."""
    out = []
    for part in filter(None, (x.strip() for x in spec.split(","))):
        name, _, alias = part.partition(" as ")
        out.append((name.strip(), (alias or name).strip()))
    return out


@cache
def bundle(entry: str = "checks") -> str:
    """The module `entry` and the modules it imports, as one script: each module runs in its own function
    scope, in strict mode, after those it imports, and its exports are the object `__m_<name>`."""
    order: list[str] = []
    sources: dict[str, str] = {}

    def visit(name: str, path: tuple[str, ...] = ()) -> None:
        if name in sources:
            return
        if name in path:
            raise EngineError(f"the editor's modules import each other in a loop: {' -> '.join((*path, name))}")
        text = (EDITOR / f"{name}.js").read_text(encoding="utf-8")
        for _, dep in IMPORT.findall(text):
            visit(dep, (*path, name))
        sources[name] = text
        order.append(name)

    visit(entry)
    parts = []
    for name in order:
        text = sources[name]
        imports = [f"const {{ {', '.join(n if n == a else f'{n}: {a}' for n, a in _names(spec))} }} = __m_{dep};"
                   for spec, dep in IMPORT.findall(text)]
        exported = [n for _, n in EXPORT_DECLARATION.findall(text)]
        exported += [f"{a}: {n}" if a != n else n for spec in EXPORT_LIST.findall(text) for n, a in _names(spec)]
        body = EXPORT_LIST.sub("", EXPORT_DECLARATION.sub(r"\1\2", IMPORT.sub("", text)))
        if re.search(r"^\s*(import|export)\b", body, re.MULTILINE):
            raise EngineError(f"editor/{name}.js has an import or export the engine can't bundle")
        parts.append(f"const __m_{name} = (() => {{\n\"use strict\";\n{chr(10).join(imports)}\n{body}\n"
                     f"return {{ {', '.join(exported)} }};\n}})();\n")
    return "".join(parts)


# -- running it --------------------------------------------------------------------------------------


def node() -> str:
    """The Node.js program, or an EngineError that says what to do."""
    exe = shutil.which("node")
    if exe is None:
        raise EngineError("termloom runs its checks with the mini-racer package, which has no build for this "
                          f"system. Install Node.js (version {NODE_MAJOR} or later) from https://nodejs.org, or "
                          "with your package manager, and termloom uses that instead.")
    return exe


class Module:
    """One of the editor's modules (editor/<name>.js), loaded once, whose exported functions Python calls with
    JSON: in V8 (mini-racer), or in a Node.js process that stays open for the calls (editor/run.mjs). A
    module may keep what a call loaded for the next calls (the site build loads the project once)."""

    def __init__(self, name: str):
        self.name = name
        self.v8 = None
        self.process: subprocess.Popen | None = None
        self.project: Callable[[], LoadedProject | None] = lambda: None  # the project whose files it keeps (ask)
        # One call at a time: a module keeps what a call loaded, and a server (termloom edit) answers in threads.
        self.lock = threading.RLock()
        if os.environ.get("TERMLOOM_ENGINE") != "node":
            with _V8:  # see _V8
                self._start_v8(name)

    def _start_v8(self, name: str) -> None:
        try:
            from py_mini_racer import MiniRacer
        except ImportError:
            return  # Node.js instead, at the first call
        self.v8 = MiniRacer()
        self.v8.eval(bundle(name) + f"""
function __call(fn, input) {{
  const out = __m_{name}[fn](JSON.parse(input));
  return out === undefined ? "null" : JSON.stringify(out);
}}""")

    def call(self, fn: str, arg):
        with self.lock:
            if self.v8 is not None:
                with _V8:
                    return self._call(fn, arg)
            return self._call(fn, arg)

    def _call(self, fn: str, arg):
        text = json.dumps(arg, ensure_ascii=False)
        if self.v8 is not None:
            from py_mini_racer import JSEvalException

            try:
                return json.loads(self.v8.call("__call", fn, text))
            except JSEvalException as e:
                message = str(e).strip().splitlines()
                raise EngineError(f"The checks engine failed: {message[0] if message else type(e).__name__}") from e
        if self.process is None or self.process.poll() is not None:
            self.project = lambda: None
            self.errors = tempfile.TemporaryFile()  # noqa: SIM115 (closed with the process) not a pipe: a full one would stop Node.js
            self.process = subprocess.Popen([node(), str(RUNNER), self.name], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                            stderr=self.errors, text=True, encoding="utf-8")
        stdin, stdout = self.process.stdin, self.process.stdout
        assert stdin and stdout  # both are pipes
        try:
            stdin.write(json.dumps({"fn": fn, "arg": arg}, ensure_ascii=False) + "\n")
            stdin.flush()
            line = stdout.readline()
        except OSError:
            line = ""
        if not line:
            self.process.wait(timeout=10)
            self.errors.seek(0)
            err = self.errors.read().decode("utf-8", "replace").strip().splitlines()
            raise EngineError("The checks engine failed: " + (next((x for x in reversed(err) if x.strip()), "") or "Node.js stopped"))
        out = json.loads(line)
        if "error" in out:
            raise EngineError(f"The checks engine failed: {out['error']}")
        return out["value"]

    def release(self) -> None:
        """Give back the memory of what the calls made and no longer need (V8 keeps it until it collects). Under
        the lock: collecting while another thread calls into the same engine crashes the process (termloom edit
        answers in threads)."""
        with self.lock, _V8:
            if self.v8 is not None:
                self.v8.low_memory_notification()

    def close(self) -> None:
        if self.process is not None:
            if self.process.stdin:
                self.process.stdin.close()
            self.process.wait(timeout=10)
            self.process = None
            self.errors.close()


_MODULES: dict[str, Module] = {}
# One thing at a time in V8, in the whole process: starting an engine, a call, or giving memory back. Starting one
# while another thread was in V8 crashed termloom edit (it answers in threads); so did two starting at once.
_V8 = threading.RLock()
_LOADING = threading.Lock()  # around module(): one Module per name, also when threads ask at once


def module(name: str) -> Module:
    """The editor's module `name`, loaded (kept for the run)."""
    with _LOADING:
        if name not in _MODULES:
            _MODULES[name] = Module(name)
        return _MODULES[name]


@atexit.register
def reset() -> None:
    """Forget the loaded modules (and end their Node.js processes): the next call loads them again."""
    for m in _MODULES.values():
        try:
            m.close()
        except (OSError, subprocess.TimeoutExpired):
            pass
    _MODULES.clear()


def run(payload: dict) -> dict:
    """The checks of a project (checks.js checkProject)."""
    checks = module("checks")
    try:
        return checks.call("checkProject", payload)
    finally:
        checks.release()  # the project's model is garbage now: the site build loads its own next


def settings(config) -> dict:
    """What the engine needs to know about the project (a part of the editor's settings.json)."""
    from ..files.config import STAGES
    from ..files.namespaces import STATUSES
    from .ontology import DATATYPE_NAMES

    return {
        "baseIri": config.base_iri,
        "prefix": config.prefix,
        "title": config.title,
        "shapes": {"dirs": [d.strip("/") for d in config.shapes]},
        "ontologyNs": config.ontology_ns,
        "individualsNs": config.individuals_ns,
        "languages": config.languages,
        "defaultLanguage": config.default_language,
        "prefixes": config.all_prefixes(),
        "modules": [{"id": m.id, "title": m.title, "path": m.path.strip("/"), "layout": m.layout, "steward": m.steward,
                     "stage": m.stage} for m in config.modules],
        "statuses": {name: str(iri) for name, iri in STATUSES.items()},
        "stages": list(STAGES),
        "external": [{"prefix": e.prefix, "namespace": e.namespace, "title": e.title} for e in config.external],
        "datatypeNames": {str(k): v for k, v in DATATYPE_NAMES.items()},
        "readinessAI": config.ai_readiness.to_dict(),
        "githubWeb": config.github.web_url,  # experts and stewards are users of this server (experts.js)
        "packSize": config.site_pack_size,  # module guidance must leave room in its context packs
    }


def ask(project: LoadedProject, fn: str, arg):
    """Call `fn` of editor/forpython.js, which keeps the project's files between calls."""
    m = module("forpython")
    with m.lock:
        if m.project() is not project:
            cfg = project.config
            files = {cfg.rel(path): text for path, text in project.texts.items()}
            given = {"settings": settings(cfg), "files": files, "unreadable": [cfg.rel(e.path) for e in project.errors]}
            if unreadable := m.call("open", given):  # the module's Turtle reader knows less than rdflib
                files |= {cfg.rel(path): serialize(g, project.prefixes, cfg.languages) for path, g in project.files.items()
                          if cfg.rel(path) in unreadable}
                m.call("open", given)
            m.project = weakref.ref(project)
        return m.call(fn, arg)


def forget() -> None:
    """Give back the memory of the project that is kept for `ask`: for a program that goes on with other work."""
    m = module("forpython")
    with m.lock:
        if m.project() is not None:
            m.call("close", None)
            m.project = lambda: None
            m.release()


def provenance_records(project: LoadedProject) -> list[dict]:
    """The records of AI-drafted text (provenance.py), for readiness: AI text a person hasn't checked."""
    from .provenance import load

    return [r.to_dict() for r in load(project.config)]


def review_terms(project: LoadedProject) -> list[str]:
    """The terms of the open review campaigns that ask with cards (campaigns.py), for their cards."""
    from .campaigns import load_campaigns

    return sorted({str(t) for c in load_campaigns(project)[0] if c.cards and c.active() for t in c.terms})


def analyze(project: LoadedProject, questions: dict | None = None) -> dict:
    """{issues, readiness} for a loaded project, from the engine (kept with the project). `questions`: the
    results of the competency questions (pipeline.run_questions), run if not given."""
    if project.engine_results is not None and questions is None:
        return project.engine_results
    from ..files.questions import load_tests
    from .data import for_editor
    from .pipeline import run_questions

    cfg = project.config
    rel = cfg.rel

    if questions is None:
        questions = run_questions(project)
    files, others, by_rel, shapes = {}, [], {}, {}
    for path, text in project.texts.items():
        if is_shape_file(cfg, path):
            others.append(rel(path))
            shapes[rel(path)] = text  # the rules for terms (termrules.js)
        else:
            files[rel(path)] = text
            by_rel[rel(path)] = project.files[path]
    external = {rel(p): t for p, t in project.external_texts.items()}
    payload = {
        "settings": settings(cfg),
        "files": files,
        "external": external,
        "paths": others + [rel(e.path) for e in project.errors],
        "prefixes": project.prefixes,
        "questions": {m: [{"status": r.status, "data": bool(r.data)} for r in rs] for m, rs in questions.items()},
        "tests": load_tests(cfg),
        "reviewTerms": review_terms(project),
        "provenance": provenance_records(project),
        "shapes": shapes,
        "data": for_editor(cfg),  # the data's foreign keys, for the relationship checks
    }
    out = run(payload)
    if out["unreadable"]:
        ext_graphs = {}
        for p in project.external_texts:
            from ..files.turtle import parse_turtle

            ext_graphs[rel(p)] = lambda p=p: parse_turtle(project.external_texts[p], str(p))
        for path in out["unreadable"]:
            if path in files:
                files[path] = serialize(by_rel[path], project.prefixes, cfg.languages)
            elif path in external:
                external[path] = serialize(ext_graphs[path](), project.prefixes, cfg.languages)
        out = run(payload)
    project.engine_results = out
    return out
