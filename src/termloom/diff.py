"""Human-readable change summaries ("Added *Parcel* under *Shipping unit*")."""

from __future__ import annotations

from dataclasses import dataclass, field

from rdflib import BNode, Literal, URIRef
from rdflib.namespace import DCTERMS, OWL, RDF, RDFS, SKOS

from .namespaces import CMNS_AV, DCAT, STATUS_NAMES
from .project import LoadedProject

FIELD_NAMES = {
    SKOS.prefLabel: "name",
    SKOS.altLabel: "synonym",
    SKOS.hiddenLabel: "search-only name",
    SKOS.definition: "definition",
    SKOS.scopeNote: "scope note",
    SKOS.example: "example",
    SKOS.note: "note",
    SKOS.historyNote: "history note",
    SKOS.editorialNote: "note for editors",
    SKOS.changeNote: "change note",
    CMNS_AV.usageNote: "usage rule",
    DCAT.contactPoint: "expert",
    DCTERMS.source: "source",
    SKOS.notation: "code",
    SKOS.broader: "broader term",
    SKOS.related: "related term",
    SKOS.inScheme: "module",
    SKOS.topConceptOf: "top term of",
    SKOS.exactMatch: "exact match",
    SKOS.closeMatch: "close match",
    RDFS.label: "name",
    RDFS.comment: "comment",
    RDFS.subClassOf: "superclass",
    OWL.equivalentClass: "same as",
    OWL.disjointWith: "disjoint with",
    RDFS.domain: "domain",
    RDFS.range: "range",
    RDFS.subPropertyOf: "superproperty",
    OWL.inverseOf: "inverse",
    RDFS.isDefinedBy: "module",
    DCTERMS.subject: "models the term",
    RDF.type: "type",
    SKOS.member: "member",
    SKOS.memberList: "order",
}


class Expression(str):
    """A class expression (an OWL restriction, a union, ...) in words, standing in for its blank node."""


@dataclass
class SubjectChange:
    subject: URIRef
    kind: str  # added | removed | changed
    added: dict = field(default_factory=dict)  # predicate -> set(objects)
    removed: dict = field(default_factory=dict)


def _snapshot(project: LoadedProject) -> dict[URIRef, dict]:
    """Every named resource's statements. Blank nodes (restrictions) are compared as words."""
    from .ontology import describe

    from .groups import listed

    snap: dict[URIRef, dict] = {}
    lang = project.config.default_language
    for s, p, o in project.data:
        if not isinstance(s, URIRef):
            continue
        if p == SKOS.memberList:  # an ordered group: its order in words; each item is a member too (S36)
            items = listed(project.data, s)
            o = Expression(", ".join(project.label(x) for x in items))
            snap.setdefault(s, {}).setdefault(SKOS.member, set()).update(x for x in items if not isinstance(x, BNode))
        elif isinstance(o, BNode):
            o = Expression(describe(project.data, o, lang, name=project.label))
        snap.setdefault(s, {}).setdefault(p, set()).add(o)
    return snap


def compute_changes(base: LoadedProject, head: LoadedProject) -> list[SubjectChange]:
    a, b = _snapshot(base), _snapshot(head)
    changes = []
    for s in sorted(set(a) | set(b), key=str):
        if s not in a:
            changes.append(SubjectChange(s, "added", added=b[s]))
        elif s not in b:
            changes.append(SubjectChange(s, "removed", removed=a[s]))
        else:
            added, removed = {}, {}
            for p in set(a[s]) | set(b[s]):
                plus = b[s].get(p, set()) - a[s].get(p, set())
                minus = a[s].get(p, set()) - b[s].get(p, set())
                if plus:
                    added[p] = plus
                if minus:
                    removed[p] = minus
            if added or removed:
                changes.append(SubjectChange(s, "changed", added, removed))
    return changes


@dataclass
class FieldChange:
    name: str  # "definition", "synonym", ...
    old: list[str]
    new: list[str]


@dataclass
class ChangeItem:
    """One added, changed or removed resource, described in words for people."""

    kind: str  # added | changed | removed
    entity: str  # term | module | resource
    subject: URIRef
    label: str
    curie: str
    parents: list[str] = field(default_factory=list)  # broader terms of an added term
    definition: str = ""  # of an added term, in the default language
    fields: list[FieldChange] = field(default_factory=list)  # of a changed resource


def _show(project: LoadedProject, o) -> str:
    if isinstance(o, Expression):
        return str(o)
    if isinstance(o, Literal):
        return f"\"{o}\"" + (f" ({o.language})" if o.language else "")
    if o in STATUS_NAMES:
        return STATUS_NAMES[o]
    if (o, None, None) in project.data:
        return project.label(o)
    return project.curie(o)


def _field_name(project: LoadedProject, p) -> str:
    return FIELD_NAMES.get(p) or ("status" if str(p).endswith("#status") else project.curie(p))


def _entity(project: LoadedProject, s) -> str:
    from .ontology import is_class, is_individual, property_kind

    types = set(project.data.objects(s, RDF.type))
    if SKOS.ConceptScheme in types:
        return "module"
    if SKOS.Concept in types:
        return "term"
    from .groups import is_group

    if is_group(project.data, s):
        return "group"
    if is_class(project.data, s):
        return "class"
    if property_kind(project.data, s):
        return "property"
    if is_individual(project.config, project.data, s):
        return "individual"
    return "resource"


def describe_changes(base: LoadedProject, head: LoadedProject, changes: list[SubjectChange]) -> list[ChangeItem]:
    items = []
    for ch in changes:
        project = base if ch.kind == "removed" else head
        item = ChangeItem(ch.kind, _entity(project, ch.subject), ch.subject,
                          project.label(ch.subject), project.curie(ch.subject))
        if ch.kind == "added":
            parents = ch.added.get(SKOS.broader, set()) | {o for o in ch.added.get(RDFS.subClassOf, set())
                                                           if isinstance(o, URIRef)}
            item.parents = sorted(_show(head, o) for o in parents)
            defs = [o for p in (SKOS.definition, RDFS.comment) for o in ch.added.get(p, set())
                    if isinstance(o, Literal) and o.language in (None, head.config.default_language)]
            item.definition = str(defs[0]) if defs else ""
        elif ch.kind == "changed":
            fields: dict[str, tuple[list, list]] = {}
            for p in set(ch.added) | set(ch.removed):
                for is_rule in (False, True):  # restrictions are rules, not superclasses
                    old = [o for o in ch.removed.get(p, set()) if isinstance(o, Expression) == is_rule]
                    new = [o for o in ch.added.get(p, set()) if isinstance(o, Expression) == is_rule]
                    if old or new:
                        name = "rule" if is_rule and p == RDFS.subClassOf else _field_name(head, p)
                        fields[name] = (sorted(_show(base, o) for o in old), sorted(_show(head, o) for o in new))
            for name in sorted(fields):
                item.fields.append(FieldChange(name, *fields[name]))
        items.append(item)
    return items


OUTCOME_WORDS = {"holds": "holds", "absent": "doesn't follow yet", "contradicts": "contradicts the ontology",
                 "cannot-run": "can't be checked"}
WAS = {"holds": "it held", "absent": "it didn't follow yet", "contradicts": "it contradicted the ontology",
       "cannot-run": "it couldn't be checked"}
MANY = {"holds": "hold", "absent": "don't follow yet", "contradicts": "contradict the ontology", "cannot-run": "can't be checked"}


def proposal_effects(base: LoadedProject, head: LoadedProject, changes: list[SubjectChange],
                     tests_before: list[dict], tests_after: list[dict]) -> dict:
    """What a proposal does beyond the statements it changes, from the engine (consequences.js
    proposalEffects): test cards whose outcome changes, what it does to the data that uses what it changes
    (the pinned manifests, data.py), and the consequences of each changed class and individual."""
    from . import engine
    from .data import for_editor

    rel = base.config.rel
    m = engine.module("consequences")
    try:
        return m.call("proposalEffects", {
            "before": {rel(p): t for p, t in base.texts.items()}, "after": {rel(p): t for p, t in head.texts.items()},
            "testsBefore": tests_before, "testsAfter": tests_after, "subjects": [str(c.subject) for c in changes],
            "data": for_editor(head.config), "lang": head.config.default_language,
        })
    finally:
        m.release()


def render_effects(effects: dict) -> str:
    """The section 'What this change does' of a pull request's comment (markdown), or "" when there is
    nothing to say."""
    def why(steps: list[dict]) -> list[str]:
        if not steps:
            return []
        return ["  <details><summary>Why</summary>", "", *[f"  {i}. {s['text']}" for i, s in enumerate(steps, 1)], "", "  </details>"]

    lines: list[str] = []
    for t in effects["tests"]:
        now = OUTCOME_WORDS[t["outcome"]]
        mark = "❗ " if t["outcome"] in ("contradicts", "cannot-run") else ""
        if t["before"] is None:
            lines.append(f"- {mark}New test card: \"{t['text']}\" {now}.")
        elif t["outcome"] == "absent":
            lines.append(f"- {mark}The test \"{t['text']}\" doesn't follow any more (before, {WAS[t['before']]}).")
        else:
            lines.append(f"- {mark}The test \"{t['text']}\" now {now} (before, {WAS[t['before']]}).")
        if t["outcome"] == "cannot-run":
            lines.append(f"  {t['words']}")
        lines += why(t["why"])
    for d in effects.get("data", []):
        lines.append(f"- {'❗ ' if d['sign'] == '!' else ''}{d['text']}")
    for x in effects.get("lost", []):  # "not to be confused with" links the change loses
        lines.append(f"- {x['text']}")
    shown = effects["effects"][:30]
    for e in shown:
        lines.append(f"- {e['text']}")
        lines += why(e["why"])
    if len(effects["effects"]) > len(shown):
        lines.append(f"- And {len(effects['effects']) - len(shown)} more.")
    counts = effects["counts"]
    total = sum(counts.values())
    summary = ""
    if total:
        parts = [f"{counts[k]} {MANY[k] if counts[k] > 1 else OUTCOME_WORDS[k]}" for k in OUTCOME_WORDS if counts.get(k)]
        summary = f"Test cards: {', '.join(parts)} ({total} in all)."
    if not lines and not summary:
        return ""
    return "\n".join(["### What this change does", "", *(lines or ["Nothing beyond the changes above."]), "", summary]).rstrip() + "\n"


def render_markdown(base: LoadedProject, head: LoadedProject, changes: list[SubjectChange]) -> str:
    sections = {"added": [], "changed": [], "removed": []}
    for item in describe_changes(base, head, changes):
        name = f"**{item.label}** (`{item.curie}`)"
        if item.kind == "added":
            where = f" under {', '.join(f'*{p}*' for p in item.parents)}" if item.parents else ""
            text = f"- New {item.entity} {name}{where}"
            if item.definition:
                text += f"\n  > {item.definition}"
            sections["added"].append(text)
        elif item.kind == "removed":
            sections["removed"].append(f"- Removed {item.entity} {name}")
        else:
            lines = [f"- {name}"]
            for f in item.fields:
                old, new = ", ".join(f.old), ", ".join(f.new)
                if f.old and f.new:
                    lines.append(f"  - {f.name}: {old} → {new}")
                elif f.new:
                    lines.append(f"  - added {f.name}: {new}")
                else:
                    lines.append(f"  - removed {f.name}: {old}")
            sections["changed"].append("\n".join(lines))

    if not any(sections.values()):
        return "### Ontology changes\n\nNo changes to the content (formatting only)."
    out = ["### Ontology changes", ""]
    titles = {"added": "Added", "changed": "Changed", "removed": "Removed"}
    for key in ("added", "changed", "removed"):
        if sections[key]:
            out.append(f"#### {titles[key]} ({len(sections[key])})")
            out.extend(sections[key])
            out.append("")
    return "\n".join(out).rstrip() + "\n"
