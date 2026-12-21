"""Who reviews a change: minor or major, and the stewards whose approval a major change needs.

Every change is classified automatically. **Minor** changes add to what is there without changing what it
means: synonyms, examples, notes, related terms, mappings, translations (names and definitions in other
languages), a new draft term or individual, competency questions and test cards, saved views, review
campaigns. **Major** changes change meaning or structure, or what AI assistants are told: a name or
definition in the main language, a broader term or class (moving), rules and other axioms, usage rules (in
any language) and a module's guidance, a status (approving, deprecating), removing anything, a new class or
property, a module's stage (promotion), SHACL rules, settings, and files termloom doesn't know. A major change needs the approval of the steward of each module it touches
(`modules[].steward` in ontology.yaml); `termloom route --check` is the required check that says so.

`termloom codeowners` writes .github/CODEOWNERS from the same stewards, so GitHub asks them to review.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import quote

import yaml
from rdflib import Literal, URIRef
from rdflib.namespace import DCTERMS, RDF, RDFS, SKOS

from .config import Config
from .diff import SubjectChange, _entity, _field_name
from .experts import experts_of, mentions
from .namespaces import CMNS_AV, DCAT, STATUS_NAMES, STATUSES
from .project import LoadedProject

MINOR, MAJOR = "minor", "major"
MINOR_PREDICATES = {
    SKOS.altLabel: "a synonym", SKOS.hiddenLabel: "a search-only name", SKOS.example: "an example",
    SKOS.scopeNote: "a scope note", SKOS.editorialNote: "a note for editors", SKOS.changeNote: "a change note",
    SKOS.historyNote: "a history note", SKOS.note: "a note", SKOS.related: "a related term",
    RDFS.seeAlso: "a link", SKOS.exactMatch: "a mapping", SKOS.closeMatch: "a mapping", SKOS.broadMatch: "a mapping",
    SKOS.narrowMatch: "a mapping", SKOS.relatedMatch: "a mapping", DCTERMS.source: "a source",
    DCAT.contactPoint: "an expert",
}
LANGUAGE_PREDICATES = {SKOS.prefLabel: "the name", RDFS.label: "the name", SKOS.definition: "the definition",
                       RDFS.comment: "the description"}
MAJOR_STATUSES = {STATUSES["approved"], STATUSES["deprecated"], STATUSES["withdrawn"]}
MINOR_FOLDERS = ("questions/", "views/", "reviews/")
CODEOWNERS = ".github/CODEOWNERS"
LABELS = {MINOR: ("minor change", "C2E0C6", "Adds without changing meaning: one approval"),
          MAJOR: ("major change", "F9D0C4",
                  "Changes meaning, structure or what AI assistants are told: the module's steward approves")}


@dataclass
class Reason:
    level: str
    text: str
    module: str = ""  # the module's id, "" when it isn't one module's


@dataclass
class Route:
    reasons: list[Reason] = field(default_factory=list)
    experts: dict[str, list[str]] = field(default_factory=dict)  # @name -> the changed terms they know

    @property
    def level(self) -> str:
        return MAJOR if any(r.level == MAJOR for r in self.reasons) else MINOR

    def modules(self, level: str = MAJOR) -> list[str]:
        return sorted({r.module for r in self.reasons if r.level == level and r.module})

    def to_dict(self, config: Config) -> dict:
        return {"level": self.level, "reasons": [r.__dict__ for r in self.reasons],
                "stewards": {m: config.module(m).steward for m in self.modules()}, "experts": self.experts}


def _module(project: LoadedProject, s: URIRef) -> str:
    path = project.file_of(s)
    m = project.config.module_for_path(path) if path else None
    return m.id if m else ""


def classify_subject(base: LoadedProject, head: LoadedProject, ch: SubjectChange) -> list[Reason]:
    """Why one resource's change is minor or major, in words."""
    project = base if ch.kind == "removed" else head
    name, what, module = project.label(ch.subject), _entity(project, ch.subject), _module(project, ch.subject)
    lang = head.config.default_language
    if ch.kind == "removed":
        return [Reason(MAJOR, f"removes the {what} {name}", module)]
    if ch.kind == "added":
        statuses = ch.added.get(URIRef("http://www.w3.org/ns/adms#status"), set())
        if what == "group" and not (statuses & MAJOR_STATUSES):  # a group has no status of its own, usually
            return [Reason(MINOR, f"adds the group {name}", module)]
        if what in ("term", "individual") and not (statuses & MAJOR_STATUSES):
            return [Reason(MINOR, f"adds the draft {what} {name}", module)]
        return [Reason(MAJOR, f"adds the {what} {name}" + (" as approved" if statuses & MAJOR_STATUSES else ""), module)]
    out: list[Reason] = []
    for p in sorted(set(ch.added) | set(ch.removed), key=str):
        values = ch.added.get(p, set()) | ch.removed.get(p, set())
        verb = "adds" if p not in ch.removed else "removes" if p not in ch.added else "changes"
        if p == CMNS_AV.usageNote:  # usage rules steer AI assistants: in every language, a steward approves
            scheme = (ch.subject, RDF.type, SKOS.ConceptScheme) in project.data
            what_ = "the guidance of the module" if scheme else "a usage rule"
            out.append(Reason(MAJOR, f"{verb} {what_} {'to' if verb == 'adds' else 'of'} {name}, which changes what "
                              "AI assistants are told", module))
        elif p == SKOS.member and what == "group":  # a system that uses the group loses a value when one goes
            for o in sorted(ch.added.get(p, set()), key=str):
                out.append(Reason(MINOR, f"adds {project.label(o)} to the group {name}", module))
            for o in sorted(ch.removed.get(p, set()), key=str):
                out.append(Reason(MAJOR, f"takes {base.label(o)} out of the group {name}", module))
        elif p == SKOS.memberList and what == "group":
            if SKOS.member not in ch.added and SKOS.member not in ch.removed:  # else the members say it
                out.append(Reason(MINOR, f"changes the order of the group {name}", module))
        elif p in MINOR_PREDICATES:
            out.append(Reason(MINOR, f"{verb} {MINOR_PREDICATES[p]} {'to' if verb == 'adds' else 'of'} {name}", module))
        elif p in LANGUAGE_PREDICATES:
            main = [o for o in values if not isinstance(o, Literal) or (o.language or lang) == lang]
            level = MAJOR if main else MINOR
            out.append(Reason(level, f"changes {LANGUAGE_PREDICATES[p]} of {name}" if main
                              else f"translates {LANGUAGE_PREDICATES[p]} of {name}", module))
        elif str(p).endswith("#status"):
            new = ch.added.get(p, set())
            level = MAJOR if (new | ch.removed.get(p, set())) & MAJOR_STATUSES else MINOR  # approving or un-approving
            words = ", ".join(STATUS_NAMES.get(o, str(o)) for o in sorted(new, key=str)) or "none"
            out.append(Reason(level, f"sets the status of {name} to {words}", module))
        elif p in (SKOS.broader, SKOS.topConceptOf, RDFS.subClassOf, SKOS.inScheme, RDFS.isDefinedBy):
            out.append(Reason(MAJOR, f"moves {name} (its {'broader terms' if p == SKOS.broader else 'place'})", module))
        else:
            out.append(Reason(MAJOR, f"changes the {_field_name(head, p)} of {name}", module))
    return out


def _stages(text: str) -> dict[str, str]:
    try:
        data = yaml.safe_load(text) or {}
    except yaml.YAMLError:
        return {}
    return {str(m.get("id")): str(m.get("stage", "")) for m in data.get("modules") or [] if isinstance(m, dict)}


def classify_files(config: Config, paths: list[str], settings_before: str = "", settings_after: str = "") -> list[Reason]:
    """Reasons for changed files outside the modules' Turtle (whose content classify_subject reads)."""
    out: list[Reason] = []
    modules = [(m.path.rstrip("/") + "/", m.id) for m in config.modules]
    for path in sorted(paths):
        if path.endswith(".ttl") and any(path.startswith(prefix) for prefix, _ in modules):
            continue  # its statements are classified one by one
        if path == "ontology.yaml":
            before, after = _stages(settings_before), _stages(settings_after)
            for m in sorted(set(before) | set(after)):
                if before.get(m) != after.get(m) and m in before and m in after:
                    out.append(Reason(MAJOR, f"moves the module {m} to the stage {after[m] or 'none'}", m))
            if settings_before != settings_after and not any(r.text.startswith("moves the module") for r in out):
                out.append(Reason(MAJOR, "changes the settings (ontology.yaml)"))
            continue
        articles = config.articles_path + "/" if config.articles_path else ""
        if articles and path.startswith(articles):  # articles explain; they never change a term's meaning
            first = path[len(articles):].split("/")[0]
            out.append(Reason(MINOR, f"changes the article {path}" if path.lower().endswith(".md") else f"changes {path}",
                              first if "/" in path[len(articles):] and any(m.id == first for m in config.modules) else ""))
            continue
        folder = next((f for f in MINOR_FOLDERS if path.startswith(f)), "")
        if folder:
            stem = Path(path).stem
            module = stem if folder == "questions/" and any(m.id == stem for m in config.modules) else ""
            out.append(Reason(MINOR, f"changes {path}", module))
        elif path.startswith("shapes/"):
            out.append(Reason(MAJOR, f"changes the SHACL rules ({path})"))
        else:
            out.append(Reason(MAJOR, f"changes {path}, which isn't part of the vocabulary"))
    return out


def route(base: LoadedProject, head: LoadedProject, changes: list[SubjectChange], paths: list[str],
          settings_before: str = "", settings_after: str = "") -> Route:
    reasons = [r for ch in changes for r in classify_subject(base, head, ch)]
    reasons += classify_files(head.config, paths, settings_before, settings_after)
    seen, unique = set(), []
    for r in reasons:
        if (r.level, r.text) not in seen:
            seen.add((r.level, r.text))
            unique.append(r)
    # The experts of what changed (as it is now, or was, when removed), to ask: their approval isn't needed.
    stewards = {m.steward.strip().casefold() for m in head.config.modules if m.steward}
    experts: dict[str, list[str]] = {}
    for ch in changes:
        project = base if ch.kind == "removed" else head
        for who in mentions(experts_of(project.data, ch.subject, head.config.github.web_url)):
            if who.casefold() not in stewards:
                experts.setdefault(who, []).append(project.label(ch.subject))
    return Route(unique, {k: sorted(set(v), key=str.casefold) for k, v in sorted(experts.items())})


def render_route(config: Config, r: Route) -> str:
    """The section of the pull request's comment that says who reviews it."""
    majors = [x for x in r.reasons if x.level == MAJOR]
    lines = ["### Who reviews this", ""]
    if not r.reasons:
        lines.append("Nothing to review in the vocabulary.")
        return "\n".join(lines) + "\n"
    if not majors:
        lines.append("**Minor change**: it adds without changing what anything means, so one approval is enough.")
    else:
        who = []
        for m in r.modules():
            steward = config.module(m).steward
            who.append(f"{config.module(m).title} ({steward})" if steward else f"{config.module(m).title} (no steward set)")
        lines.append("**Major change**: it changes meaning or structure, so "
                     + (f"the steward of {', '.join(who)} approves it." if who else "a maintainer approves it."))
    lines.append("")
    shown = majors or r.reasons
    lines += [f"- It {x.text}." for x in shown[:12]]
    if len(shown) > 12:
        lines.append(f"- And {len(shown) - 12} more.")
    if r.experts:
        asked = "; ".join(f"{who} ({', '.join(terms[:3])}{' and more' if len(terms) > 3 else ''})"
                          for who, terms in list(r.experts.items())[:8])
        lines += ["", f"Experts on these terms, could you have a look? {asked}. Your approval isn't required."]
    return "\n".join(lines) + "\n"


# -- approval -------------------------------------------------------------------------------------------

def _approvers(api, number: int | str) -> set[str]:
    """The people whose latest review of the pull request approves it (lower-case logins)."""
    latest: dict[str, str] = {}
    for review in api.paginate(f"pulls/{number}/reviews"):
        user = (review.get("user") or {}).get("login", "").lower()
        if user and review.get("state") in ("APPROVED", "CHANGES_REQUESTED", "DISMISSED"):
            latest[user] = review["state"]
    return {u for u, s in latest.items() if s == "APPROVED"}


def _is_steward(api, steward: str, login: str) -> bool:
    name = steward.lstrip("@")
    if "/" not in name:
        return name.lower() == login
    org, team = name.split("/", 1)
    from .github_api import GitHubError

    try:
        m = api.request("GET", f"/orgs/{org}/teams/{team}/memberships/{login}")
    except GitHubError:
        return False
    return bool(m) and m.get("state") == "active"


def missing_approvals(config: Config, r: Route, api, number: int | str) -> list[str]:
    """For a major change: the modules whose steward hasn't approved the pull request (in words)."""
    if r.level != MAJOR:
        return []
    approvers = _approvers(api, number)
    missing = []
    for m in r.modules():
        module = config.module(m)
        if not module.steward:
            continue  # no steward: the repository's own rules decide
        if not any(_is_steward(api, module.steward, a) for a in approvers):
            missing.append(f"{module.title} ({module.steward})")
    return missing


def set_label(api, number: int | str, level: str) -> None:
    from .github_api import GitHubError, ensure_label

    name, color, description = LABELS[level]
    other = LABELS[MAJOR if level == MINOR else MINOR][0]
    ensure_label(api, name, color, description)
    api.request("POST", f"issues/{number}/labels", {"labels": [name]})
    try:
        api.request("DELETE", f"issues/{number}/labels/{quote(other)}")
    except GitHubError:
        pass  # it didn't have it


# -- CODEOWNERS -----------------------------------------------------------------------------------------

def codeowners(config: Config) -> str:
    """.github/CODEOWNERS: each module's folder, questions file and articles folder, owned by its steward."""
    lines = ["# Written by `termloom codeowners` from the stewards in ontology.yaml: change those, and run it again.",
             "# GitHub asks a module's steward to review a pull request that touches the module. Which changes",
             "# need the steward's approval (major ones) is the 'Steward approval' check's (termloom route).", ""]
    for m in config.modules:
        if not m.steward:
            continue
        owner = m.steward if m.steward.startswith("@") else "@" + m.steward
        lines.append(f"/{m.path.strip('/')}/ {owner}")
        lines.append(f"/questions/{m.id}.yaml {owner}")
        if config.articles_path and (config.root / config.articles_path).is_dir():  # only once there are articles
            lines.append(f"/{config.articles_path}/{m.id}/ {owner}")
    return "\n".join(lines) + "\n"
