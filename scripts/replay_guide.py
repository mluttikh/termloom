"""Replay the guide (editor/guide.js) on every old version of a vocabulary, and compare what it suggests with what was
done next. Nothing shows the guide yet: this is the test that decides whether it is worth showing.

    python scripts/replay_guide.py WORKDIR REPOSITORY [REPOSITORY ...]

WORKDIR gets a copy of every version; the repositories are only read.
"""

from __future__ import annotations

import io
import json
import subprocess
import sys
import tarfile
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

from rdflib import OWL, RDF, RDFS, Graph, URIRef
from rdflib.namespace import DCTERMS, SKOS

STATUS, APPROVED = URIRef("http://www.w3.org/ns/adms#status"), URIRef("http://purl.org/adms/status/Completed")
USAGE = URIRef("https://www.omg.org/spec/Commons/AnnotationVocabulary/usageNote")  # a module's guidance says what it covers
# What the ladder's points ask for, as kinds of work.
LADDER = {"Every term has a definition": ["define-terms"], "Every term has a status": ["status"], "The module has a steward": ["steward"],
          "Every term has a broader": ["place-terms"], "Other names": ["synonyms"], "Related terms": ["related"],
          "Names and definitions in every": ["translate"], "Competency questions are": ["write-questions"],
          "The ontology has classes": ["choose-classes"], "Every class has a def": ["define-classes"],
          "Every property has": ["property-ends"], "Every competency question has": ["answer-questions"]}
STAGE_WORK = {"metadata": ["define-terms", "status", "steward"], "taxonomy": ["place-terms"], "thesaurus": ["synonyms", "related", "translate"],
              "ontology": ["write-questions", "choose-classes", "relate-classes"], "knowledge-graph": ["answer-questions"]}


def git(repo: Path, *args: str) -> bytes:
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True).stdout


def versions(repo: Path) -> list[str]:
    """The commits that changed the content, oldest first."""
    return git(repo, "log", "--reverse", "--format=%h", "--", "vocab", "questions").decode().split()


def read(job: tuple[Path, str, Path, dict[str, str], bool]) -> dict:
    """One version: per module what is in it, the guide and the ladder. `covered`: without its subclass links and relations."""
    repo, rev, where, aims, covered = job
    from termloom.files.config import load_config
    from termloom.files.project import load_project
    from termloom.model import engine, pipeline

    folder = where / f"{repo.name}-{rev}"
    if not folder.exists():
        with tarfile.open(fileobj=io.BytesIO(git(repo, "archive", rev))) as tar:
            tar.extractall(folder, filter="data")
    cfg = load_config(folder)
    project = load_project(cfg)
    settings = engine.project_settings

    def with_aims(c):
        s = settings(c)
        for m, own in zip(s["modules"], c.modules, strict=True):
            m.update(aim=aims.get(m["id"], "vocabulary"), description=own.description)
        return s

    setattr(engine, "project_settings", with_aims)  # noqa: B010 (for this process only)
    if covered:
        for path, text in list(project.texts.items()):
            g = Graph().parse(data=text, format="turtle")
            for p in set(g.subjects(RDF.type, OWL.ObjectProperty)):
                g.remove((p, None, None))
            for s, _, o in list(g.triples((None, RDFS.subClassOf, None))):
                if isinstance(o, URIRef):
                    g.remove((s, RDFS.subClassOf, o))
            project.texts[path] = g.serialize(format="turtle")
    questions = pipeline.run_questions(project)
    found = engine.analyze(project, questions)
    setattr(engine, "project_settings", settings)  # noqa: B010
    g: Any = project.data
    out = {}
    for m in cfg.modules:
        scheme = URIRef(cfg.base_iri + m.id)
        terms = set(g.subjects(SKOS.inScheme, scheme)) & set(g.subjects(RDF.type, SKOS.Concept))
        classes = {c for c in g.subjects(RDFS.isDefinedBy, scheme) if (c, RDF.type, OWL.Class) in g}
        props = {p for p in g.subjects(RDFS.isDefinedBy, scheme) if (p, RDF.type, OWL.ObjectProperty) in g}
        langs = set(cfg.languages)
        def having(p, ts=terms):
            return sorted(t for t in ts if (t, p, None) in g)
        def every(t, p, langs=langs):
            return langs <= {o.language for o in g.objects(t, p)}
        qs = questions.get(m.id, [])
        out[m.id] = {
            "terms": sorted(terms), "classes": sorted(classes), "relations": sorted(props), "stage": m.stage,
            "defined": having(SKOS.definition), "synonyms": having(SKOS.altLabel), "related": having(SKOS.related), "status": having(STATUS),
            "placed": sorted(t for t in terms if any((t, p, None) in g for p in (SKOS.broader, SKOS.related)) or any((None, p, t) in g for p in (SKOS.broader, SKOS.related))),
            "translated": sorted(t for t in terms if every(t, SKOS.prefLabel) and every(t, SKOS.definition)),
            "approved": sorted(t for t in terms if (t, STATUS, APPROVED) in g),
            "modelled": sorted({t for c in g.subjects(RDF.type, OWL.Class) for t in g.objects(c, DCTERMS.subject)} & terms),
            "definedClasses": sorted(c for c in classes if (c, SKOS.definition, None) in g or (c, RDFS.comment, None) in g),
            "ended": sorted(p for p in props if (p, RDFS.domain, None) in g and (p, RDFS.range, None) in g),
            "questions": sorted(q.question for q in qs), "answered": sorted(q.question for q in qs if q.status == "pass"),
            "described": ["yes"] if m.description or (scheme, USAGE, None) in g else [], "steward": [m.steward] if m.steward else [],
            "guide": found["guide"][m.id] if covered else {**found["guide"][m.id], "tasks": [t for t in found["guide"][m.id]["tasks"] if t["now"]]}, "ladder": found["readiness"][m.id],
        }
        out[m.id] = {k: [str(x) for x in v] if isinstance(v, list) else v for k, v in out[m.id].items()}  # no URIRef: it never equals a str
    for c, eq in list(g.subject_objects(OWL.equivalentClass)):  # "an Organization that won an Award" is an Organization
        for head in g.objects(c if isinstance(eq, URIRef) else eq, OWL.intersectionOf):
            for part in g.items(head):
                if isinstance(part, URIRef):
                    g.add((c, RDFS.subClassOf, part))
    sub = [[str(a), str(b)] for a in set(g.subjects(RDF.type, OWL.Class)) if isinstance(a, URIRef)
           for b in g.transitive_objects(a, RDFS.subClassOf) if isinstance(b, URIRef) and a != b]
    rel = []
    for p in g.subjects(RDF.type, OWL.ObjectProperty):
        rel += [[str(d), str(r)] for d in g.objects(p, RDFS.domain) for r in g.objects(p, RDFS.range)]
    names = {str(s): str(o) for p in (RDFS.label, SKOS.prefLabel) for s, o in g.subject_objects(p) if getattr(o, "language", None) in ("en", None)}
    return {"rev": rev, "modules": out, "subclass": sub, "relation": rel, "names": names}


# The list of a version that shows that a kind of work was done (in a later version it has more).
SHOWS = {"describe": "described", "write-questions": "questions", "add-terms": "terms", "define-terms": "defined", "place-terms": "placed",
         "choose-classes": "classes", "relate-classes": "relations", "define-classes": "definedClasses", "property-ends": "ended",
         "answer-questions": "answered", "translate": "translated", "ask-review": "approved", "synonyms": "synonyms", "related": "related",
         "status": "status", "steward": "steward"}
# Work on what was there already: only the terms of the old version count, not new ones that come with it.
ON_OLD_TERMS = {"define-terms", "place-terms", "translate", "synonyms", "related", "status", "ask-review"}


def done(kind: str, old: dict, new: dict, a: dict, b: dict) -> bool:
    if kind == "is-a":
        return any(p in b["subclass"] for p in open_items(old, kind))
    before, after = set(old[SHOWS[kind]]), set(new[SHOWS[kind]])
    if kind in ON_OLD_TERMS:
        after &= set(old["terms"])
    return bool(after - before)


def open_items(module: dict, kind: str) -> list:
    return next((t["items"] for t in module["guide"]["tasks"] if t["key"] == kind), [])


ITEMS = {"define-terms": "defined", "place-terms": "placed", "choose-classes": "modelled", "define-classes": "definedClasses",
         "property-ends": "ended", "answer-questions": "answered", "translate": "translated", "ask-review": "approved"}


def item_done(kind: str, item, new: dict, b: dict) -> bool:
    if kind == "is-a":
        return item in b["subclass"]
    if kind == "relate-classes":
        def up(v):
            return {v} | {y for x, y in b["subclass"] if x == v}  # a relation of what it is a kind of counts too
        x, y = map(up, item)
        return any((d in x and r in y) or (d in y and r in x) for d, r in b["relation"])
    return item in new[ITEMS[kind]]


def ladder_says(module: dict) -> tuple[str, list[str]]:
    r = module["ladder"]
    miss = next((c for c in r["checks"] if not c["ok"] and not c["advice"]), None)
    if miss:
        return miss["text"], next((k for t, k in LADDER.items() if miss["text"].startswith(t)), [])
    return (f"ready for {r['next']}", STAGE_WORK[r["next"]]) if r["next"] else ("nothing left", [])


def content(m: dict) -> dict:
    return {k: v for k, v in m.items() if k in set(SHOWS.values()) | {"modelled"}}


def main(where: Path, repos: list[Path]) -> None:
    where.mkdir(parents=True, exist_ok=True)
    total, misses, by_kind = Counter(), Counter(), {}
    with ProcessPoolExecutor(4) as pool:
        for repo in repos:
            revs = versions(repo)
            last = read((repo, revs[-1], where, {}, False))
            aims = {i: "ontology" if m["classes"] else "vocabulary" for i, m in last["modules"].items()}
            states = list(pool.map(read, [(repo, r, where, aims, False) for r in revs]))
            covered = read((repo, revs[-1], where, aims, True))
            print(f"\n{'=' * 8} {repo.name}: {len(revs)} versions, aims {aims}")
            for mod in aims:
                seen = [s for s in states if mod in s["modules"]]
                for i, a in enumerate(seen):
                    old = a["modules"][mod]
                    later = [s for s in seen[i + 1:] if content(s["modules"][mod]) != content(old)]
                    if not later or (i and content(seen[i - 1]["modules"][mod]) == content(old)):
                        continue
                    nxt, end = later[0], later[-1]
                    N, E = nxt["modules"][mod], end["modules"][mod]
                    tasks = old["guide"]["tasks"]
                    says, kinds = ladder_says(old)
                    total["moments"] += 1
                    total["ladder next"] += any(done(k, old, N, a, nxt) for k in kinds)
                    total["ladder later"] += any(done(k, old, E, a, end) for k in kinds)
                    did = [k for k in SHOWS if k != "is-a" and done(k, old, N, a, nxt)]
                    print(f"\n{a['rev']} {mod}: {len(old['terms'])} terms, {len(old['classes'])} classes, {len(old['questions'])} questions; "
                          + " ".join(f"{s['key']}={s['state']}" for s in old["guide"]["steps"]))
                    print(f"   ladder ({old['stage']}): {says}")
                    for j, t in enumerate(tasks):
                        n_, l_ = done(t["key"], old, N, a, nxt), done(t["key"], old, E, a, end)
                        hits = [item_done(t["key"], x, E, end) for x in t["items"]]
                        print(f"   {j + 1}. {t['key']:17} next={'yes' if n_ else '-':3} later={'yes' if l_ else '-':3}"
                              + (f" named {sum(hits)}/{len(hits)}" if hits else ""))
                        for key in (["first"] if j == 0 else []) + ["any"]:
                            total[f"{key} asked"] += 1
                            total[f"{key} next"] += n_
                            total[f"{key} later"] += l_
                        split = (" (questions)" if old["questions"] else " (none)") if t["key"] == "choose-classes" else ""
                        k = by_kind.setdefault(t["key"] + split, Counter())
                        k.update(asked=1, next=n_, later=l_, items=len(hits), hits=sum(hits))
                    total["silent"] += not tasks
                    for k in did:
                        misses[k] += 0 if any(t["key"] == k for t in tasks) else 1
                    print(f"   done next ({nxt['rev']}): {', '.join(did) or 'other fields'}")
            print("\n   With the answer covered:")
            truth = states[-1]
            for kind in ("is-a", "relate-classes"):
                pairs = list({tuple(sorted(p)): p for m in covered["modules"].values() for p in open_items(m, kind)}.values())
                right = [p for p in pairs if item_done(kind, p, truth["modules"][next(iter(aims))], truth)]
                total[f"{kind} asked"] += len(pairs)
                total[f"{kind} right"] += len(right)
                names = truth["names"]
                print(f"   {kind}: {len(right)} of {len(pairs)} right; not: "
                      + "; ".join(f"{names.get(x, x)} – {names.get(y, y)}" for x, y in pairs if [x, y] not in right))
    print("\n" + "=" * 8, "together")
    print(json.dumps(total, indent=1))
    for k, c in by_kind.items():
        print(f"{k:26} asked {c['asked']:3}  next {c['next']:3}  later {c['later']:3}  named {c['hits']}/{c['items']}")
    print("done next but not suggested:", dict(+misses))


if __name__ == "__main__":
    main(Path(sys.argv[1]), [Path(p).resolve() for p in sys.argv[2:]])
