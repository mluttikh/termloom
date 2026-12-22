"""The ontology pipeline: each module has a stage (vocabulary, metadata, taxonomy, thesaurus, ontology,
knowledge graph; see STAGES in config.py). This module holds what depends on it:

- checks that only make sense from a stage on, and readiness: what a module still needs for its next stage
  (both worked out by the engine, see engine.py);
- competency questions: the questions a module's ontology must answer, in ``questions/<module>.yaml``,
  each optionally with a SPARQL query that is run against the data and example files.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

import yaml
from rdflib import Graph, URIRef

from .config import STAGES, Config, Module
from .project import LoadedProject

STAGE_KEYS = list(STAGES)
QUESTIONS_DIR = "questions"


def next_stage(module: Module) -> str | None:
    i = module.stage_index
    return STAGE_KEYS[i + 1] if i + 1 < len(STAGE_KEYS) else None


# -- checks for validate ------------------------------------------------------------------------------
# The rules that depend on a module's stage are checked by the engine (editor/checks.js, see engine.py),
# with the others. What stays here are the competency questions: their SPARQL queries run with rdflib.

def question_checks(project: LoadedProject, add, results: dict | None = None) -> None:
    """Problems with the competency questions: files that can't be read, and questions not answered."""
    questions, problems = load_questions(project.config)
    for q in problems:
        add("error", "competency-question", None, q)
    for w in repeated_wordings(questions):
        add("warning", "competency-question", None, w)
    for rs in (results if results is not None else run_questions(project)).values():
        for r in rs:
            if r.status == "fail":
                add("warning", "competency-question", None,
                    f"{r.file}: the ontology doesn't answer '{r.question}' as expected: {r.detail}")
            elif r.status == "error":
                add("error", "competency-question", None, f"{r.file}: the query of '{r.question}' fails: {r.detail}")
            for note in r.notes:
                add("info", "competency-question", None, f"{r.file}: '{r.question}': {note}")


# -- readiness ----------------------------------------------------------------------------------------

@dataclass
class Check:
    stage: str  # the stage that needs it
    text: str  # what it checks, as a goal
    ok: bool
    detail: str = ""  # e.g. "37 of 39 terms"
    items: list[str] = field(default_factory=list)  # the first few that miss it, as "Label (prefix:id)"
    advice: bool = False  # worth doing, but doesn't hold the module back

    def to_dict(self) -> dict:
        return {"stage": self.stage, "text": self.text, "ok": self.ok, "detail": self.detail, "items": self.items,
                "advice": self.advice}


@dataclass
class Readiness:
    module: Module
    next: str | None
    checks: list[Check]  # for the current and the next stage

    @property
    def ready(self) -> bool:
        return all(c.ok or c.advice for c in self.checks)

    def groups(self) -> list[tuple[str, str, list[Check]]]:
        """(stage, "earlier" | "now" | "next", checks) in order; of earlier stages only what is still open."""
        out = []
        for stage in STAGE_KEYS:
            checks = [c for c in self.checks if c.stage == stage]
            when = "now" if stage == self.module.stage else "next" if stage == self.next else "earlier"
            if when == "earlier":
                checks = [c for c in checks if not c.ok]
            if checks:
                out.append((stage, when, checks))
        return out

    def to_dict(self) -> dict:
        return {"stage": self.module.stage, "next": self.next, "nextLabel": STAGES.get(self.next or "", ""),
                "ready": self.ready, "checks": [c.to_dict() for c in self.checks]}


def readiness(project: LoadedProject, questions: dict | None = None) -> dict[str, Readiness]:
    """For each module: the checks of its own stage and of the next one (what it still needs to move up). The
    engine works them out (moduleChecks in editor/checks.js); `questions` are run_questions' results."""
    from .engine import analyze

    found = analyze(project, questions)["readiness"]
    out = {}
    for m in project.config.modules:
        r: dict = found.get(m.id) or {"next": next_stage(m), "checks": []}
        out[m.id] = Readiness(m, r["next"], [Check(**c) for c in r["checks"]])
    return out


def ai_readiness(project: LoadedProject) -> dict:
    """Readiness for data and AI: the engine's checklist per term, class and property, per module and for
    the project (aiready.js), with the rubric in ontology.yaml (readiness.ai)."""
    from .engine import analyze

    found = analyze(project)
    return found["ai"]


def render_ai_readiness(ready: dict, titles: dict[str, str], fmt: str = "text", minimum: float | None = None) -> str:
    """Readiness for data and AI in words: text for people, markdown for a workflow's summary."""
    def pct(x: float | None) -> str:
        return "–" if x is None else f"{round(x * 100)}%"

    checks = ready["checks"]
    score, low = ready["score"], minimum if minimum is not None else ready.get("minimum")
    verdict = ""
    if low is not None:
        verdict = (f" The minimum is {low:g}%: " + ("met." if score is not None and score * 100 >= low else "not met."))
    head = (f"Ready for data and AI: {pct(score)} of the checks pass; {ready['ready']} of {ready['total']} terms, "
            f"classes and properties are ready.{verdict}")
    lines: list[str] = []
    if fmt == "markdown":
        lines += ["## Ready for data and AI", "", head, "",
                  "| Module | Score | Ready | " + " | ".join(c["text"] for c in checks) + " |",
                  "|---|---:|---:|" + "---:|" * len(checks)]
        for mid, m in ready["modules"].items():
            if not m["total"]:
                continue
            gaps = [("✗" if c.get("module") else str(m["gaps"][c["key"]])) if m["gaps"][c["key"]] else "✓" for c in checks]
            lines.append(f"| {titles.get(mid, mid)} | {pct(m['score'])} | {m['ready']} of {m['total']} | "
                         + " | ".join(gaps) + " |")
        for p in ready["project"]:
            lines += ["", f"{'✓' if p['ok'] else '✗'} {p['text']}" + ("" if p["ok"] else ": " + "; ".join(p["items"]))]
        lines += ["", "A number is how many terms, classes and properties miss that check; ✗ a check of the module itself."]
        return "\n".join(lines) + "\n"
    lines += [head, ""]
    for mid, m in ready["modules"].items():
        if not m["total"]:
            continue
        title = f"{titles.get(mid, mid)}: {pct(m['score'])}, {m['ready']} of {m['total']} ready" \
            + (" (complete)" if m["complete"] else "")
        lines += [title, "-" * len(title)]
        for c in checks:
            n = m["gaps"][c["key"]]
            if c.get("module"):  # a check of the module itself: its reason, not a count
                lines.append(f"  {'✗' if n else '✓'} {c['text']}" + (f": {'; '.join(m['items'][c['key']])}" if n else ""))
                continue
            lines.append(f"  {'✗' if n else '✓'} {c['text']}" + (f": {n} {c['gap']}" if n else ""))
            for item in m["items"][c["key"]] if n else []:
                lines.append(f"      {item}")
            if n > len(m["items"][c["key"]]):
                lines.append(f"      and {n - len(m['items'][c['key']])} more")
        lines.append("")
    if ready["project"]:
        lines += ["The project", "-----------"]
        for p in ready["project"]:
            lines.append(f"  {'✓' if p['ok'] else '✗'} {p['text']}")
            lines += [f"      {item}" for item in p["items"]]
        lines.append("")
    return "\n".join(lines)


# -- competency questions -----------------------------------------------------------------------------

@dataclass
class Question:
    module: str
    file: str
    question: str
    query: str = ""
    expect: str | list = "some"  # "some", "none", or a list of identifiers that must be among the answers
    data: list[str] = field(default_factory=list)  # example data files, relative to the project
    phrasings: list[str] = field(default_factory=list)  # other ways people ask it (2-4 is plenty)
    onboarding: bool = False  # a good first question for someone new to the module


@dataclass
class Result:
    question: str
    file: str
    status: str  # "pass", "fail", "error" (the query can't run), "open" (no query yet)
    detail: str = ""
    data: list[str] = field(default_factory=list)
    query: str = ""
    generated: bool = False  # the query is termloom's, from the question's form (editor/questions.js)
    notes: list[str] = field(default_factory=list)  # what the question presupposes that isn't so
    phrasings: list[str] = field(default_factory=list)
    onboarding: bool = False

    def to_dict(self) -> dict:
        return {"question": self.question, "status": self.status, "detail": self.detail,
                **({"phrasings": self.phrasings} if self.phrasings else {}),
                **({"onboarding": True} if self.onboarding else {})}


def _question_files(cfg: Config, problems: list[str], texts: Mapping[str, str | Path] | None = None):
    """(module id, file, [items]) for each questions file that can be read; problems with the others.
    `texts`: the files' texts by name (as at a Git revision), instead of those on disk."""
    folder = cfg.root / QUESTIONS_DIR
    if texts is None:
        if not folder.is_dir():
            return
        texts = {p.name: p for p in folder.glob("*.y*ml")}
    modules = {m.id for m in cfg.modules}
    for name in sorted(texts):
        stem = name.rsplit(".", 1)[0]
        rel = f"{QUESTIONS_DIR}/{name}"
        if stem not in modules:
            problems.append(f"{rel}: there is no module '{stem}'; name the file after a module's id.")
            continue
        text = texts[name]
        try:
            items = yaml.safe_load(text if isinstance(text, str) else text.read_text(encoding="utf-8")) or []
        except yaml.YAMLError as e:
            problems.append(f"{rel} can't be read: {e}")
            continue
        if isinstance(items, dict):
            items = items.get("questions") or []
        if not isinstance(items, list):
            problems.append(f"{rel} should be a list of questions.")
            continue
        yield stem, rel, items


def load_tests(cfg: Config, texts: dict[str, str] | None = None) -> list[dict]:
    """The test cards of every module: the items `- test: Every Pallet is a Shipping unit` in the questions
    files, as [{text, module, file}]. The engine checks them (editor/testcards.js). `texts`: the questions
    files by name, as at a Git revision (project.files_at_revision)."""
    out = []
    for module, rel, items in _question_files(cfg, [], texts):
        for item in items:
            if isinstance(item, dict) and isinstance(item.get("test"), str) and item["test"].strip():
                out.append({"text": item["test"].strip(), "module": module, "file": rel})
    return out


def load_questions(cfg: Config) -> tuple[list[Question], list[str]]:
    """The competency questions of every module, and the problems with the files (test cards aside)."""
    questions: list[Question] = []
    problems: list[str] = []
    for module, rel, items in _question_files(cfg, problems):
        for i, item in enumerate(items, 1):
            if isinstance(item, str):
                item = {"question": item}
            if isinstance(item, dict) and "test" in item:
                if not isinstance(item["test"], str) or not item["test"].strip() or set(item) - {"test"}:
                    problems.append(f"{rel}, item {i}: a test card is one sentence, `- test: Every X is a Y`.")
                continue
            if not isinstance(item, dict) or not str(item.get("question", "")).strip():
                problems.append(f"{rel}, question {i}: needs 'question'.")
                continue
            expect = item.get("expect", "some")
            if not (expect in ("some", "none") or isinstance(expect, list)):
                problems.append(f"{rel}, question {i}: 'expect' is some, none, or a list of identifiers.")
                continue
            data = item.get("data") or []
            data = [data] if isinstance(data, str) else [str(d) for d in data]
            missing = [d for d in data if not (cfg.root / d).is_file()]
            if missing:
                problems.append(f"{rel}, question {i}: the example data {', '.join(missing)} doesn't exist.")
                continue
            phrasings = item.get("phrasings") or []
            if isinstance(phrasings, str):
                phrasings = [phrasings]
            if not isinstance(phrasings, list) or not all(isinstance(x, str) and x.strip() for x in phrasings):
                problems.append(f"{rel}, question {i}: 'phrasings' is a list of other ways to ask it.")
                continue
            onboarding = item.get("onboarding", False)
            if not isinstance(onboarding, bool):
                problems.append(f"{rel}, question {i}: 'onboarding' is true or false.")
                continue
            text = str(item["question"]).strip()
            phrasings = list(dict.fromkeys(x.strip() for x in phrasings if x.strip().lower() != text.lower()))
            questions.append(Question(module, rel, text, str(item.get("query") or "").strip(), expect, data,
                                      phrasings, onboarding))
    return questions, problems


def repeated_wordings(questions: list[Question]) -> list[str]:
    """Wordings (a question or one of its phrasings) that two questions of a module share: an assistant
    that reads them can't tell which question is meant."""
    seen: dict[tuple[str, str], str] = {}
    out = []
    for q in questions:
        for text in [q.question, *q.phrasings]:
            key = (q.module, " ".join(text.lower().split()))
            if key in seen and seen[key] != q.question:
                out.append(f"{q.file}: \"{text}\" is a wording of both \"{seen[key]}\" and \"{q.question}\". "
                           "Keep it for one of them.")
            seen.setdefault(key, q.question)
    return out


def example_files(cfg: Config) -> set[Path]:
    """The example data files the competency questions use (resolved paths). They are Turtle files in the
    project, but not part of the vocabulary: the project leaves them out, and fmt formats them."""
    if not (cfg.root / QUESTIONS_DIR).is_dir():
        return set()
    return {(cfg.root / d).resolve() for q in load_questions(cfg)[0] for d in q.data}


def run_questions(project: LoadedProject) -> dict[str, list[Result]]:
    """Run every question's query against the project's data plus its example data. Per module."""
    from .turtle import parse_turtle

    cfg = project.config
    out: dict[str, list[Result]] = defaultdict(list)
    prefixes = "".join(f"PREFIX {p}: <{ns}>\n" for p, ns in {**project.prefixes, **cfg.all_prefixes()}.items())
    examples: dict[str, Graph] = {}
    questions = load_questions(cfg)[0]
    forms = _question_forms(project, [q.question for q in questions if not q.query])
    for q in questions:
        r = Result(q.question, q.file, "open", "no query yet", q.data, q.query, phrasings=q.phrasings,
                   onboarding=q.onboarding)
        out[q.module].append(r)
        needs_data = False
        if not q.query:
            form = forms.get(q.question) or {}
            r.notes = list(form.get("missing") or []) + list(form.get("notes") or [])
            if form.get("missing"):
                r.detail = form["missing"][0]
            if not form.get("query"):
                continue
            r.query, r.generated, needs_data = form["query"], True, form.get("needsData", False)
        g = project.data
        if q.data:  # the project's data plus the examples, in a copy
            g = Graph()
            for t in project.data:
                g.add(t)
        try:
            for d in q.data:
                if d not in examples:
                    examples[d] = parse_turtle((cfg.root / d).read_text(encoding="utf-8"), d) if d.endswith(".ttl") \
                        else Graph().parse(cfg.root / d)
                for t in examples[d]:
                    g.add(t)
            res = g.query(prefixes + r.query)
        except Exception as e:  # noqa: BLE001 (syntax errors in the query or the data)
            r.status, r.detail = "error", (str(e).strip() or type(e).__name__).splitlines()[0][:300]
            continue
        if res.type == "ASK":
            answers, found = [], bool(res.askAnswer)
        else:
            answers = [str(v) for row in res for v in row if v is not None]
            found = bool(answers)
        if r.generated and needs_data and not found:  # a question about data, without data to answer it yet
            r.detail = "termloom can answer it from its form, but there is no data yet: add example data"
            continue
        if q.expect == "some":
            ok, detail = found, f"{len(answers)} answer{'' if len(answers) == 1 else 's'}" if answers else ("yes" if found else "no answers")
        elif q.expect == "none":
            ok, detail = not found, "no answers" if not found else f"{len(answers) or 'some'} answers, expected none"
        else:
            wanted = [str(x) for x in q.expect]
            got = {a.rsplit("/", 1)[-1].rsplit("#", 1)[-1] for a in answers} | set(answers)
            miss = [w for w in wanted if w not in got and project.curie(URIRef(w)) not in got]
            ok, detail = not miss, "all expected answers" if not miss else f"missing {', '.join(miss)}"
        r.status, r.detail = ("pass" if ok else "fail"), detail + (" (termloom's query, from the question's form)" if r.generated else "")
    return dict(out)


def _question_forms(project: LoadedProject, texts: list[str]) -> dict[str, dict]:
    """For questions without a query: what the engine reads in them (editor/questions.js), by text."""
    if not texts:
        return {}
    from . import engine

    rel = project.config.rel
    m = engine.module("questions")
    try:
        found = m.call("readQuestions", {"files": {rel(p): t for p, t in project.texts.items()}, "questions": texts})
    finally:
        m.release()
    return dict(zip(texts, found, strict=True))


def questions_path(cfg: Config, module_id: str) -> Path:
    return cfg.root / QUESTIONS_DIR / f"{module_id}.yaml"
