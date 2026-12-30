"""What is in each module and what comes next (the guide), readiness for data and AI, and the competency questions
(questions.py reads them): the questions a module's ontology must answer, each optionally with a SPARQL query that is
run against the data and example files. The engine works out the guide and the readiness (see engine.py).
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from rdflib import Graph

from ..files.project import LoadedProject
from ..files.questions import load_questions, repeated_wordings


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


# -- the guide and readiness ------------------------------------------------------------------------------

def guide(project: LoadedProject, questions: dict | None = None) -> dict:
    """What is in each module, in five steps, and what to do next, in words (editor/guide.js)."""
    from .engine import analyze

    return analyze(project, questions)["guide"]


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


def for_checks(results: dict[str, list[Result]]) -> dict[str, list[dict]]:
    """The questions' results as the checks engine takes them (the guide, editor/guide.js)."""
    return {m: [{"question": r.question, "status": r.status, "data": bool(r.data)} for r in rs] for m, rs in results.items()}


def run_questions(project: LoadedProject) -> dict[str, list[Result]]:
    """Run every question's query against the project's data plus its example data. Per module."""
    from ..files.turtle import parse_turtle
    from .ontology import with_values

    cfg = project.config
    out: dict[str, list[Result]] = defaultdict(list)
    prefixes = "".join(f"PREFIX {p}: <{ns}>\n" for p, ns in {**project.prefixes, **cfg.all_prefixes()}.items())
    examples: dict[str, Graph] = {}
    known = with_values(project.data)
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
        g = known
        if q.data:  # the project's data plus the examples, in a copy
            g = Graph()
            for t in known:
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
            full = {p + ":": ns for p, ns in {**project.prefixes, **cfg.all_prefixes()}.items()}  # acmeo:Pallet, in full
            whole = lambda w: next((ns + w[len(p):] for p, ns in full.items() if w.startswith(p)), w)  # noqa: E731, B023
            miss = [w for w in wanted if w not in got and whole(w) not in got]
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
