"""Does the hierarchy of a vocabulary help an AI assistant, and do its classes?

Each question of hierarchy/questions.yaml is put to a model that has the real `termloom ai serve`, for the same vocabulary in three
ways:

    words     names, definitions and usage rules
    terms     also the broader term of each term
    classes   also classes and properties with their rules: what termloom does

The files of the project differ, and the server doesn't. The answer is a number, so no model judges another.

    uv run python bench/hierarchy.py                                # how many answers it takes; nothing is asked
    uv run python bench/hierarchy.py --run --model claude-haiku-5-5   # through Claude Code, on your Claude plan
    uv run python bench/hierarchy.py --report                       # what is known so far
"""

from __future__ import annotations

import argparse
import sys
import tempfile
from pathlib import Path

import yaml

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import ask  # noqa: E402

WAYS = ("words", "terms", "classes")
KINDS = ("words", "named", "unnamed", "classes")
BASE = "https://example.org/hollin/"
PREFIXES = f"""@prefix h: <{BASE}> .
@prefix ho: <{BASE}ontology/> .
@prefix adms: <http://www.w3.org/ns/adms#> .
@prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

"""
APPROVED = "adms:status <http://purl.org/adms/status/Completed>"


def read(name: str):
    return yaml.safe_load((HERE / "hierarchy" / name).read_text(encoding="utf-8"))


def questions() -> list[dict]:
    return read("questions.yaml")


# -- the vocabulary ----------------------------------------------------------------------------------------------------

def statements(subject: str, *facts: str) -> str:
    return f"{PREFIXES}{subject}\n    " + " ;\n    ".join(f for f in facts if f) + " .\n"


def term(t: dict, way: str) -> str:
    return statements(f"h:{t['id']}", "a skos:Concept", f'skos:prefLabel "{t["name"]}"@en', f'skos:definition "{t["definition"]}"@en',
                      f'cmns-av:usageNote "{t["rule"]}"@en' if "rule" in t else "",
                      f"skos:broader h:{t['under']}" if "under" in t and way != "words" else "",
                      f"skos:inScheme h:{t['module']}", APPROVED)


def rule(r: list) -> str:
    prop, how, n, what = r
    kind = {"exactly": "qualifiedCardinality", "at most": "maxQualifiedCardinality"}[how]
    return f'[ a owl:Restriction ; owl:onProperty ho:{prop} ; owl:onClass ho:{what} ; owl:{kind} "{n}"^^xsd:nonNegativeInteger ]'


def owl_class(c: dict, terms: dict[str, dict]) -> str:
    same = terms.get(c.get("is", ""), c)
    above = ([f"ho:{c['of']}"] if "of" in c else []) + [rule(r) for r in c.get("rules", [])]
    whole = " ".join(f"ho:{x}" if isinstance(x, str) else f"[ a owl:Restriction ; owl:onProperty ho:{x[0]} ; owl:hasValue h:{x[1]} ]"
                     for x in c.get("same", []))
    return statements(f"ho:{c['id']}", "a owl:Class", f'rdfs:label "{same["name"]}"@en', f'skos:definition "{same["definition"]}"@en',
                      f"dcterms:subject h:{c['is']}" if "is" in c else "", f"rdfs:subClassOf {', '.join(above)}" if above else "",
                      f"owl:hasKey ( ho:{c['key']} )" if "key" in c else "", f"owl:disjointWith ho:{c['not']}" if "not" in c else "",
                      f"owl:equivalentClass [ a owl:Class ; owl:intersectionOf ( {whole} ) ]" if whole else "",
                      f"rdfs:isDefinedBy h:{c['module']}", APPROVED)


def owl_property(p: dict) -> str:
    link = "to" in p or p.get("concept")
    target = f"ho:{p['to']}" if "to" in p else "skos:Concept" if link else "xsd:string"
    return statements(f"ho:{p['id']}", f"a owl:{'Object' if link else 'Datatype'}Property", f'rdfs:label "{p["name"]}"@en',
                      f'skos:definition "{p["definition"]}"@en', f"rdfs:domain ho:{p['from']}", f"rdfs:range {target}",
                      f"rdfs:isDefinedBy h:{p['module']}", APPROVED)


def make_project(root: Path, way: str) -> Path:
    from termloom.apps.scaffold import init_project
    from termloom.changes.authoring import add_module_to_config
    from termloom.files.config import load_config
    from termloom.files.fmt import format_files

    given = read("vocabulary.yaml")
    terms = {t["id"]: t for t in given["terms"]}
    root.mkdir(parents=True)
    init_project(root, title="Hollin Rental Vocabulary", base_iri=BASE, prefix="h", repo="")
    for name, m in given["modules"].items():
        add_module_to_config(load_config(root), name, m["title"], "ontology" if way == "classes" else "vocabulary", "", m["description"])
    for t in terms.values():
        (root / "vocab" / t["module"] / f"{t['id']}.ttl").write_text(term(t, way), encoding="utf-8")
    if way == "classes":
        for x in (*given["classes"], *given["properties"]):
            folder = root / "vocab" / x["module"] / "_ontology"
            folder.mkdir(exist_ok=True)
            (folder / f"{x['id']}.ttl").write_text(owl_property(x) if "from" in x else owl_class(x, terms), encoding="utf-8")
    format_files(load_config(root))
    return root


# -- asking ------------------------------------------------------------------------------------------------------------

class ClaudeCode(ask.ClaudeCode):
    script = HERE / "hierarchy.py"
    system = ("You answer questions of colleagues at Hollin Rental, which rents out machines. Its vocabulary is in the tools: look up what "
              "you need there, and don't guess. End with a line of its own: ANSWER: and the number, without a unit. When the vocabulary "
              "doesn't say what you need, end with ANSWER: unknown.")

    def __call__(self, q: dict, way: str) -> dict:
        return {"kind": q["kind"], **super().__call__(q, way)}


def report(rows: list[dict]) -> str:
    lines = ["| Questions | " + " | ".join(f"`{w}`" for w in WAYS) + " |", "| --- |" + " --- |" * len(WAYS)]
    for kind in (*KINDS, "all"):
        own = [[r for r in rows if r["way"] == w and kind in (r["kind"], "all")] for w in WAYS]
        lines.append(f"| {kind} | " + " | ".join(ask.share(x) for x in own) + " |")
    for name, count in (("Said it didn't know", lambda x: sum(r["how"] == "no answer" for r in x)),
                        ("Tool calls for each answer", lambda x: f"{sum(len(r['calls']) for r in x) / len(x):.1f}"),
                        ("Dollars for each answer, at the prices of the API", lambda x: f"{sum(r['dollars'] for r in x) / len(x):.4f}")):
        each = [[r for r in rows if r["way"] == w] for w in WAYS]
        lines.append(f"| {name} | " + " | ".join(str(count(x)) if x else "-" for x in each) + " |")
    lines += ["", "Right, where not always:", ""]
    for q in questions():
        each = {w: [r for r in rows if r["id"] == q["id"] and r["way"] == w] for w in WAYS}
        if any(r["how"] != "right" for x in each.values() for r in x):
            lines.append(f"- {q['id']} ({q['kind']}): " + ", ".join(
                f"{w} {sum(r['how'] == 'right' for r in x)}/{len(x)}" + (f" {sorted(str(r['answer']) for r in x if r['how'] != 'right')}"
                                                                       if any(r["how"] != "right" for r in x) else "") for w, x in each.items() if x))
    return "\n".join(lines)


class PerWay:
    """Each way has a project of its own."""

    def __init__(self, asks: dict[str, ClaudeCode]):
        self.asks = asks

    def __call__(self, q: dict, way: str) -> dict:
        return self.asks[way](q, way)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    p.add_argument("--run", action="store_true", help="ask; without it nothing is asked")
    p.add_argument("--report", action="store_true", help="show the answers kept so far")
    p.add_argument("--model", default="claude-haiku-5-5")
    p.add_argument("--effort", default="medium")
    p.add_argument("--times", type=int, default=3, help="how often each question is asked in each way (default 3)")
    p.add_argument("--jobs", type=int, default=3, help="how many at the same time (default 3)")
    p.add_argument("--most", type=float, default=50, help="stop when so many percent of a limit of your plan is used (default 50)")
    p.add_argument("--out", type=Path, default=HERE / "results")
    p.add_argument("--serve", type=Path, help=argparse.SUPPRESS)
    p.add_argument("--way", choices=WAYS, help=argparse.SUPPRESS)
    args = p.parse_args(argv)
    if args.serve:
        from termloom.apps import mcp
        from termloom.files.config import load_config

        return mcp.serve(load_config(args.serve))
    out = args.out / f"hierarchy-{args.model}-{args.effort}.jsonl"
    if args.report:
        print(report(ask.read(out)))
        return 0
    if not args.run:
        n = len(questions())
        print(f"{n} questions, in {len(WAYS)} ways, {args.times} times: {n * len(WAYS) * args.times - len(ask.read(out))} answers to go. "
              "Nothing was asked; --run does.")
        return 0
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="termloom-bench-") as tmp:
        asks = {}
        for way in WAYS:
            (Path(tmp) / way).mkdir()
            make_project(Path(tmp) / way / "project", way)
            asks[way] = ClaudeCode(args.model, args.effort, args.most / 100, Path(tmp) / way)
        why = ask.run(PerWay(asks), out, args.times, args.jobs, questions(), WAYS)
    print(report(ask.read(out)))
    if why:
        print(f"\nIt stopped: {why}. Start it again to go on.")
    return 1 if why else 0


if __name__ == "__main__":
    raise SystemExit(main())
