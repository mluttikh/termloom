"""The rules for terms: how many of each field a term may have, and which it needs, from the vocabulary's own
SHACL shapes. The same reader as the editor's (editor/termrules.js; a test keeps them the same), for what runs
in Python, such as spreadsheets: a field that may have several texts in a language has them one per line.

Per field: sh:uniqueLang true or sh:maxCount 1 makes it one per language ("single"); sh:minCount, required;
sh:maxCount, the most; sh:severity, how bad a broken rule is (none: an error). sh:deactivated true turns a shape
off. Where the shapes say nothing about how many: one name, definition and scope note per language."""

from __future__ import annotations

from rdflib import Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, SH, SKOS

from ..files.namespaces import CMNS_AV

FIELD_PATHS = {
    "labels": SKOS.prefLabel, "synonyms": SKOS.altLabel, "searchNames": SKOS.hiddenLabel, "definitions": SKOS.definition,
    "scopeNotes": SKOS.scopeNote, "examples": SKOS.example, "usage": CMNS_AV.usageNote, "notes": SKOS.note,
    "history": SKOS.historyNote, "editorial": SKOS.editorialNote, "sources": DCTERMS.source, "broader": SKOS.broader,
    "related": SKOS.related, "replacedBy": DCTERMS.isReplacedBy,
}
DEFAULTS = {"labels": "error", "definitions": "warning", "scopeNotes": "warning"}
SEVERITY = {SH.Violation: "error", SH.Warning: "warning", SH.Info: "info"}
RANK = {"info": 0, "warning": 1, "error": 2}


def _yes(g: Graph, node, p) -> bool:
    return any(isinstance(o, Literal) and str(o).lower() in ("true", "1") for o in g.objects(node, p))


def _count(g: Graph, node, p) -> int | None:
    o = g.value(node, p)
    try:
        return int(o) if o is not None else None
    except ValueError:
        return None


def concept_shapes(g: Graph) -> list[dict]:
    """The property shapes of the node shapes for terms (sh:targetClass skos:Concept) whose path is one property."""
    out = []
    for s in set(g.subjects(SH.targetClass, SKOS.Concept)):
        for ps in g.objects(s, SH.property):
            path = g.value(ps, SH.path)
            if not isinstance(path, URIRef):
                continue
            out.append({"id": str(ps) if isinstance(ps, URIRef) else "", "path": str(path), "unique": _yes(g, ps, SH.uniqueLang),
                        "min": _count(g, ps, SH.minCount), "max": _count(g, ps, SH.maxCount),
                        "severity": SEVERITY.get(g.value(ps, SH.severity), "error"),
                        "off": _yes(g, s, SH.deactivated) or _yes(g, ps, SH.deactivated)})
    return out


def term_rules(g: Graph) -> dict[str, dict]:
    """{field: {single, severity, max, min, minSeverity, declared, shapes}}, for every field of FIELD_PATHS."""
    def worse(a: str, b: str) -> str:
        return a if RANK[a] >= RANK[b] else b

    field_of = {str(v): k for k, v in FIELD_PATHS.items()}
    rules: dict[str, dict] = {k: {"single": k in DEFAULTS, "severity": DEFAULTS.get(k, "error"), "max": None, "min": 0, "minSeverity": "error",
                              "declared": False, "shapes": []} for k in FIELD_PATHS}
    decided = set()
    for ps in concept_shapes(g):
        field = field_of.get(ps["path"])
        if not field:
            continue
        r = rules[field]
        if ps["unique"] or ps["max"] is not None:
            if field not in decided:
                decided.add(field)
                r.update(single=False, severity="info", declared=True)
            if ps["id"]:
                r["shapes"].append(ps["id"])
            if not ps["off"]:
                if ps["unique"] or ps["max"] == 1:
                    r["single"] = True
                if ps["max"] is not None:
                    r["max"] = ps["max"] if r["max"] is None else min(r["max"], ps["max"])
                r["severity"] = worse(r["severity"], ps["severity"])
        if ps["min"] and not ps["off"]:
            if ps["min"] > r["min"]:
                r.update(min=ps["min"], minSeverity=ps["severity"])
            elif ps["min"] == r["min"]:
                r["minSeverity"] = worse(r["minSeverity"], ps["severity"])
            if ps["id"] and ps["id"] not in r["shapes"]:
                r["shapes"].append(ps["id"])
    rules["labels"].update(single=True, severity="error")  # one name per language: SKOS (S14), whatever the shapes say
    for r in rules.values():
        if not r["single"] and r["max"] is None:
            r["severity"] = "error"
        r["shapes"] = sorted(set(r["shapes"]))
    return rules
