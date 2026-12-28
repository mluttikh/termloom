"""Human-readable change summaries ("Added *Parcel* under *Shipping unit*")."""

from __future__ import annotations

from dataclasses import dataclass, field

from rdflib import URIRef

from ..files.config import EXTERNAL_DIR
from ..files.project import LoadedProject, _named, label_of


@dataclass
class FieldChange:
    id: str  # its id in fields.js, "rule", or the property's IRI
    name: str  # "definition", "other name", ...
    many: str  # its plural
    old: list[str]  # in words
    new: list[str]
    main: bool  # whether it changes in the main language, or has no language


@dataclass
class Reason:
    level: str  # "minor" or "major"
    text: str  # "changes the definition of Truck"
    module: str = ""  # the module's id, "" when it isn't one module's


@dataclass
class SubjectChange:
    """One added, changed or removed thing, in words for people (editor/changes.js)."""

    subject: URIRef  # empty for a rule about no single thing, such as "Truck and Van never overlap"
    kind: str  # added | changed | removed
    entity: str  # term | module | group | class | property | individual | resource | rule
    label: str
    curie: str
    parents: list[str] = field(default_factory=list)  # broader terms of an added term
    definition: str = ""  # of an added term, in the default language
    fields: list[FieldChange] = field(default_factory=list)  # of a changed resource
    reasons: list[Reason] = field(default_factory=list)  # why it is minor or major, for approvals (routing.py)
    about: list[str] = field(default_factory=list)  # what a rule without a subject is about: IRIs

    @property
    def title(self) -> str:
        """Its name in Markdown: "**Truck** (`ex:truck`)"."""
        return f"**{self.label}** (`{self.curie}`)" if self.curie else self.label


def compute_changes(base: LoadedProject, head: LoadedProject) -> list[SubjectChange]:
    """What changed from `base` to `head`, thing by thing: worked out by the editor's code (editor/changes.js)."""
    from ..files.turtle import serialize
    from ..model import engine

    before, after = base.config, head.config
    was, now = {before.rel(p): p for p in base.texts}, {after.rel(p): p for p in head.texts}
    changed = [p for p in sorted(was.keys() | now.keys())
               if p not in was or p not in now or base.texts[was[p]] != head.texts[now[p]]]
    if not changed:
        return []
    old = {p: base.texts[was[p]] if p in was else None for p in changed}
    asked = {
        "old": old,
        "modulesBefore": [{"id": m.id, "title": m.title, "path": m.path.strip("/")} for m in before.modules],
        "prefixes": {**base.prefixes, **head.prefixes},
        "names": {**_external_names(base, [was[p] for p in changed if p in was]),
                  **_external_names(head, [now[p] for p in changed if p in now])},
    }
    try:
        answer = engine.ask(head, "changesSince", asked)
        if "unreadable" in answer:  # the engine's Turtle reader knows less than rdflib
            old |= {p: serialize(base.files[was[p]], base.prefixes, before.languages) for p in answer["unreadable"]}
            answer = engine.ask(head, "changesSince", asked)
    finally:
        engine.forget()
    return [SubjectChange(URIRef(c["subject"]), c["kind"], c["entity"], c["label"], c["curie"], c["parents"], c["definition"],
                          [FieldChange(**f) for f in c["fields"]], [Reason(**r) for r in c["reasons"]], c.get("about", [])) for c in answer["changes"]]


def _external_names(project: LoadedProject, paths: list) -> dict[str, str]:
    """The names of what these files use from other ontologies, for the rules in words."""
    if not len(project.external):
        return {}
    used = {x for p in paths if p in project.files for t in project.files[p] for x in t[1:] if isinstance(x, URIRef)}
    return {str(x): label_of(project.external, x, project.config.default_language) for x in used
            if not _named(project.data, x) and _named(project.external, x)}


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
    from ..model import engine
    from ..model.data import for_editor

    rel = base.config.rel
    m = engine.module("consequences")
    try:
        return m.call("proposalEffects", {
            "before": {rel(p): t for p, t in base.texts.items()}, "after": {rel(p): t for p, t in head.texts.items()},
            "testsBefore": tests_before, "testsAfter": tests_after, "subjects": sorted({x for c in changes for x in ([str(c.subject)] if c.subject else c.about)}),
            "data": for_editor(head.config), "lang": head.config.default_language,
            "external": {rel(p): t for p, t in head.external_texts.items()} if tests_before or tests_after else {},
            "externalBefore": {rel(p): t for p, t in base.external_texts.items()}
            if (tests_before or tests_after) and base.external_texts != head.external_texts else None,
        })
    finally:
        m.release()


def render_effects(effects: dict, outside: bool = False) -> str:
    """The section 'What this change does' of a pull request's comment (markdown), or "" when there is
    nothing to say. `outside`: something of another ontology that the project uses is different, which has a section of its own."""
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
    if not lines and not outside:
        lines = ["The rules, test cards and data work as before."]
    return "\n".join(["### What this change does", "", *(line for line in [*lines, ""] if lines), summary]).rstrip() + "\n"


def render_markdown(changes: list[SubjectChange], files: list[str] | None = None) -> str:
    """The changes for a pull request's comment. `files`: the paths that changed, so that it only speaks of
    formatting when a vocabulary file did."""
    sections = {"added": [], "changed": [], "removed": []}
    for item in changes:
        name = item.title
        if item.kind == "added":
            where = f" under {', '.join(f'*{p}*' for p in item.parents)}" if item.parents else ""
            text = f"- New {item.entity}{'' if item.curie else ':'} {name}{where}"
            if item.definition:
                text += f"\n  > {item.definition}"
            sections["added"].append(text)
        elif item.kind == "removed":
            sections["removed"].append(f"- Removed {item.entity}{'' if item.curie else ':'} {name}")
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
        if files is not None and not any(f.endswith(".ttl") and not f.startswith(f"{EXTERNAL_DIR}/") for f in files):
            return "### Ontology changes\n\nNone: the terms and the ontology stay as they are."
        return "### Ontology changes\n\nNo changes to the content (formatting only)."
    out = ["### Ontology changes", ""]
    titles = {"added": "Added", "changed": "Changed", "removed": "Removed"}
    for key in ("added", "changed", "removed"):
        if sections[key]:
            out.append(f"#### {titles[key]} ({len(sections[key])})")
            out.extend(sections[key])
            out.append("")
    return "\n".join(out).rstrip() + "\n"
