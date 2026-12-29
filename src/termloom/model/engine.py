"""The checks engine. The checks of terms, classes, properties and individuals, and the guide (what is in
a module and what comes next), have one implementation: in JavaScript (editor/checks.js), so that the editor
in the browser finds exactly what `termloom check`, the website build and CI find.

termloom runs it in V8, the JavaScript engine of Chrome and Node.js, which the `mini-racer` package brings
with it: nothing else to install. On a system mini-racer has no build for, it uses Node.js instead, if it
is installed. The editor's modules are ES modules; `bundle` joins the ones the engine needs into one
script for V8, each in its own scope, as the browser would load them.

The engine reads the Turtle that `termloom check --fix` writes. A file that rdflib can read but the engine can't
(Turtle written by other tools) is passed to it as termloom writes it, so the checks see the same data.
"""

from __future__ import annotations

import atexit
import json
import os
import queue
import re
import shutil
import subprocess
import tempfile
import threading
import weakref
from collections.abc import Callable
from concurrent.futures import Future
from functools import cache
from typing import TypeVar

from .. import PACKAGE
from ..files.project import LoadedProject, is_shape_file
from ..files.turtle import serialize
from .project_data import project_settings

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


T = TypeVar("T")


class _OneThread:
    """Runs what it is given in one thread of its own, one thing at a time, and gives back the answer (or raises the
    error) in the thread that asked."""

    def __init__(self) -> None:
        self.work: queue.SimpleQueue[tuple[Callable[[], object], Future]] = queue.SimpleQueue()
        self.thread: threading.Thread | None = None
        self.starting = threading.Lock()

    def _loop(self) -> None:
        while True:
            do, answer = self.work.get()
            try:
                answer.set_result(do())
            except BaseException as e:  # noqa: BLE001 (for the thread that asked)
                answer.set_exception(e)
            del do, answer  # nothing is kept while it waits

    def run(self, do: Callable[[], T]) -> T:
        if threading.current_thread() is self.thread:
            return do()
        with self.starting:
            if self.thread is None:
                self.thread = threading.Thread(target=self._loop, name="termloom-v8", daemon=True)
                self.thread.start()
        answer: Future[T] = Future()
        self.work.put((do, answer))
        return answer.result()

    def later(self, do: Callable[[], object]) -> None:
        """Run it there without waiting: for clean-up, which Python may do in any thread and at any moment."""
        self.work.put((do, Future()))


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
            _V8.run(lambda: self._start_v8(name))

    def _start_v8(self, name: str) -> None:
        try:
            from py_mini_racer import MiniRacer
        except ImportError:
            return  # Node.js instead, at the first call
        self.v8 = MiniRacer()
        # A module that is dropped without close(), as when loading a vocabulary fails halfway: MiniRacer would clean up in
        # the thread that dropped it, which crashed the tests now and then.
        self.dropped = weakref.finalize(self, _V8.later, self.v8.close)
        self.dropped.atexit = False  # _close_all does that, and waits for it
        _OPEN.add(self)
        self.v8.eval(bundle(name) + f"""
function __call(fn, input) {{
  const out = __m_{name}[fn](JSON.parse(input));
  return out === undefined ? "null" : JSON.stringify(out);
}}""")

    def call(self, fn: str, arg):
        with self.lock:
            if self.v8 is not None:
                return _V8.run(lambda: self._call(fn, arg))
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
        with self.lock:
            if self.v8 is not None:
                _V8.run(self.v8.low_memory_notification)

    def close(self) -> None:
        if self.v8 is not None:
            v8, self.v8 = self.v8, None
            self.dropped.detach()
            _V8.run(v8.close)
        if self.process is not None:
            if self.process.stdin:
                self.process.stdin.close()
            self.process.wait(timeout=10)
            self.process = None
            self.errors.close()


_MODULES: dict[str, Module] = {}
_OPEN: weakref.WeakSet[Module] = weakref.WeakSet()  # every module in V8, also those that aren't in _MODULES
# Everything in V8 happens in one thread, whichever thread asks: starting an engine, a call, giving memory back, closing it. V8
# protects some of its memory per thread (on processors that can, on Linux): when one thread was the first to start an
# engine and another, older one started the next, the process crashed. So did two threads in V8 at the same time.
_V8 = _OneThread()
_LOADING = threading.Lock()  # around module(): one Module per name, also when threads ask at once


def module(name: str) -> Module:
    """The editor's module `name`, loaded (kept for the run)."""
    with _LOADING:
        if name not in _MODULES:
            _MODULES[name] = Module(name)
        return _MODULES[name]


@atexit.register
def _close_all() -> None:
    """At the end of the program: what is still open, in V8's own thread."""
    reset()
    for m in list(_OPEN):
        m.close()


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


def rewritten(project: LoadedProject, paths) -> dict[str, str]:
    """These files' Turtle as termloom writes it: for the files the engine can't read, as its Turtle reader knows less
    than rdflib."""
    rel, languages = project.config.rel, project.config.languages
    wanted = set(paths)
    out = {rel(p): serialize(g, project.prefixes, languages) for p, g in project.files.items() if rel(p) in wanted}
    for p, text in project.external_texts.items():
        if rel(p) in wanted:
            from ..files.turtle import parse_turtle

            out[rel(p)] = serialize(parse_turtle(text, str(p)), project.prefixes, languages)
    return out


def with_files(project: LoadedProject, call, **given) -> dict:
    """`call` with the project as the engine takes it: {settings, files: {path: text}} and what else is `given`. A second
    time when the answer names files that the engine couldn't read (`unreadable`), with those as termloom writes them."""
    cfg = project.config
    files = {cfg.rel(path): text for path, text in project.texts.items()}
    payload = {"settings": project_settings(cfg), "files": files, **given}
    out = call(payload)
    if out["unreadable"]:
        files |= rewritten(project, set(out["unreadable"]) & set(files))
        out = call(payload)
    return out


def ask(project: LoadedProject, fn: str, arg):
    """Call `fn` of editor/forpython.js, which keeps the project's files between calls."""
    m = module("forpython")
    with m.lock:
        if m.project() is not project:
            with_files(project, lambda given: m.call("open", given),
                       taken=[project.config.rel(e.path) for e in project.errors])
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
    """{issues, guide, ai, …} for a loaded project, from the engine (kept with the project). `questions`: the
    results of the competency questions (pipeline.run_questions), run if not given."""
    if project.engine_results is not None and questions is None:
        return project.engine_results
    from ..files.questions import load_tests
    from .data import for_editor
    from .guidefile import read_guide_files
    from .pipeline import for_checks, run_questions

    cfg = project.config
    rel = cfg.rel

    if questions is None:
        questions = run_questions(project)
    files, others, shapes = {}, [], {}
    for path, text in project.texts.items():
        if is_shape_file(cfg, path):
            others.append(rel(path))
            shapes[rel(path)] = text  # the rules for terms (termrules.js)
        else:
            files[rel(path)] = text
    external = {rel(p): t for p, t in project.external_texts.items()}
    payload = {
        "settings": project_settings(cfg),
        "files": files,
        "external": external,
        "paths": others + [rel(e.path) for e in project.errors],
        "prefixes": project.prefixes,
        "questions": for_checks(questions),
        "tests": load_tests(cfg),
        "reviewTerms": review_terms(project),
        "provenance": provenance_records(project),
        "shapes": shapes,
        "data": for_editor(cfg),  # the data's foreign keys, for the relationship checks
        "guideFiles": read_guide_files(cfg),  # the guide's questions answered with a no
    }
    out = run(payload)
    if out["unreadable"]:
        for path, text in rewritten(project, out["unreadable"]).items():
            (files if path in files else external)[path] = text
        out = run(payload)
    project.engine_results = out
    return out
