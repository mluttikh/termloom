"""Who reviews a change: minor or major, and the stewards whose approval a major change needs.

Every change is classified automatically. **Minor** changes add to what is there without changing what it
means: synonyms, examples, notes, related terms, mappings, translations (names and definitions in other
languages), a new draft term or individual, competency questions and test cards, saved views, review
campaigns. **Major** changes change meaning or structure, or what AI assistants are told: a name or
definition in the main language, a broader term or class (moving), rules and other axioms, usage rules (in
any language) and a module's guidance, a status (approving, deprecating), removing anything, a new class or
property, a module's stage (promotion), SHACL rules, settings, and files termloom doesn't know. A major change needs the approval of the steward of each module it touches
(`modules[].steward` in ontology.yaml); `termloom route --check` is the required check that says so.

Who approves is read from the settings at the base revision, never from the proposal, which could name its own
steward. What no steward can approve goes to `review.escalate_to`: a steward's own change, and what belongs to no
module (settings, SHACL rules, workflows). An approval counts for what was approved: when the proposal changes
after it, it has to be approved again.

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
class Need:
    """An approval a major change needs: one of `who` (@users and @org/teams), or, when nobody named can give it,
    anyone but the author who may write to the repository."""

    what: str  # "the steward of Fleet", "a maintainer"
    who: list[str] = field(default_factory=list)
    why: str = ""  # when it isn't simply the steward: "@ann, its author, is the steward of Fleet"

    @property
    def names(self) -> str:
        return " or ".join(self.who) or "someone else who may change the repository"


@dataclass
class Route:
    reasons: list[Reason] = field(default_factory=list)
    experts: dict[str, list[str]] = field(default_factory=dict)  # @name -> the changed terms they know

    @property
    def level(self) -> str:
        return MAJOR if any(r.level == MAJOR for r in self.reasons) else MINOR

    def modules(self, level: str = MAJOR) -> list[str]:
        return sorted({r.module for r in self.reasons if r.level == level and r.module})

    @property
    def general(self) -> bool:
        """Whether something major belongs to no module: settings, SHACL rules, workflows and other files."""
        return any(r.level == MAJOR and not r.module for r in self.reasons)

    def to_dict(self, config: Config) -> dict:
        return {"level": self.level, "reasons": [r.__dict__ for r in self.reasons],
                "stewards": {m: _steward(config, m) for m in self.modules()}, "experts": self.experts}


def _steward(config: Config, module_id: str) -> str:
    """The module's steward as "@name", or "": it has none, or `config` doesn't have the module (yet)."""
    return next((_at(m.steward) for m in config.modules if m.id == module_id), "")


def _at(name: str) -> str:
    name = name.strip().lstrip("@")
    return "@" + name if name else ""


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
    was = _module(base, ch.subject)
    if was and was != module:  # the steward who loses it approves too
        out.append(Reason(MAJOR, f"moves {name} out of {base.config.module(was).title}", was))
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


def _settings(text: str) -> tuple[dict[str, dict], dict]:
    """ontology.yaml's text: each module's stage and steward, and all the rest."""
    try:
        data = yaml.safe_load(text) or {}
    except yaml.YAMLError:
        return {}, {"unreadable": text}
    if not isinstance(data, dict):
        return {}, {"unreadable": text}
    modules = [dict(m) for m in data.get("modules") or [] if isinstance(m, dict)]
    own = {str(m.get("id")): {k: str(m.pop(k, "") or "") for k in ("stage", "steward")} for m in modules}
    return own, {**data, "modules": modules}


def _settings_reasons(before: str, after: str) -> list[Reason]:
    (was, rest_was), (now, rest) = _settings(before), _settings(after)
    out = []
    for m in sorted(set(was) & set(now)):
        if was[m]["stage"] != now[m]["stage"]:
            out.append(Reason(MAJOR, f"moves the module {m} to the stage {now[m]['stage'] or 'none'}", m))
        if was[m]["steward"] != now[m]["steward"]:
            out.append(Reason(MAJOR, f"changes the steward of the module {m} from {was[m]['steward'] or 'nobody'} to "
                              f"{now[m]['steward'] or 'nobody'}"))
    if rest_was != rest or (before != after and not out):
        out.append(Reason(MAJOR, "changes the settings (ontology.yaml)"))
    return out


def classify_files(config: Config, paths: list[str], settings_before: str = "", settings_after: str = "") -> list[Reason]:
    """Reasons for changed files outside the modules' Turtle (whose content classify_subject reads)."""
    out: list[Reason] = []
    modules = [(m.path.rstrip("/") + "/", m.id) for m in config.modules]
    for path in sorted(paths):
        if path.endswith(".ttl") and any(path.startswith(prefix) for prefix, _ in modules):
            continue  # its statements are classified one by one
        if path == "ontology.yaml":
            out += _settings_reasons(settings_before, settings_after)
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
    """Why the change from `base` to `head` is minor or major. Each project has the settings of its own revision."""
    reasons = [r for ch in changes for r in classify_subject(base, head, ch)]
    reasons += classify_files(head.config, paths, settings_before, settings_after)
    seen, unique = set(), []
    for r in reasons:
        if (r.level, r.text) not in seen:
            seen.add((r.level, r.text))
            unique.append(r)
    # The experts of what changed (as it is now, or was, when removed), to ask: their approval isn't needed.
    stewards = {m.steward.strip().casefold() for m in base.config.modules if m.steward}
    experts: dict[str, list[str]] = {}
    for ch in changes:
        project = base if ch.kind == "removed" else head
        for who in mentions(experts_of(project.data, ch.subject, head.config.github.web_url)):
            if who.casefold() not in stewards:
                experts.setdefault(who, []).append(project.label(ch.subject))
    return Route(unique, {k: sorted(set(v), key=str.casefold) for k, v in sorted(experts.items())})


def needs(config: Config, r: Route, author: str = "", in_team=lambda team, login: False) -> list[Need]:
    """The approvals a major change by `author` needs, with the base revision's settings in `config`: the steward of
    each module it touches, and a maintainer for what belongs to no module. The author can't approve their own
    change, so review.escalate_to stands in for them, or else anyone who may write. Without a steward (and, for
    what belongs to no module, without anyone named at all) nothing is needed: the repository's own rules decide."""
    if r.level != MAJOR:
        return []
    author, maintainer = _at(author), _at(config.review.escalate_to)

    def others(names: list[str]) -> list[str]:  # each once, without the author; a team stays: another member can
        return [n for n in dict.fromkeys(names) if n and n.casefold() != author.casefold()]

    out = []
    for m in r.modules():
        steward = _steward(config, m)
        if not steward:
            continue
        what = f"the steward of {config.module(m).title}"
        own = bool(author) and (in_team(steward, author.lstrip("@")) if "/" in steward else
                                steward.casefold() == author.casefold())
        if own:
            out.append(Need(what, others([steward, maintainer]), f"{author}, its author, is {what}"))
        else:
            out.append(Need(what, [steward]))
    if r.general:
        named = [maintainer] if maintainer else [_at(m.steward) for m in config.modules if m.steward]
        if named:
            who = others(named) or others([_at(m.steward) for m in config.modules])
            out.append(Need("a maintainer", who, "" if others(named) else f"{author}, its author, is the maintainer"))
    return out


def _who_approves(found: list[Need]) -> str:
    """The end of "it changes meaning or structure", and a sentence for each part its author can't approve."""
    usual, own = [n for n in found if not n.why], [n for n in found if n.why]
    stewards = [f"{n.what.removeprefix('the steward of ')} ({n.names})" for n in usual if n.what != "a maintainer"]
    parts = [f"the steward of {', '.join(stewards)}"] if stewards else []
    parts += [f"a maintainer ({n.names})" for n in usual if n.what == "a maintainer"]
    said = f", so {' and '.join(parts)} {'approve' if len(parts) > 1 else 'approves'} it." if parts else "."
    return said + "".join(f" {n.why}, so {n.names} approves instead." for n in own)


def render_route(config: Config, r: Route, author: str = "") -> str:
    """The section of the pull request's comment that says who reviews it. `config`: the base revision's."""
    majors = [x for x in r.reasons if x.level == MAJOR]
    lines = ["### Who reviews this", ""]
    if not r.reasons:
        lines.append("Nothing to review in the vocabulary.")
        return "\n".join(lines) + "\n"
    if not majors:
        lines.append("**Minor change**: it adds without changing what anything means, so one approval is enough.")
    else:
        found = needs(config, r, author)
        lines.append("**Major change**: it changes meaning or structure"
                     + (_who_approves(found) if found else ", so a maintainer approves it."))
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

def _approvers(api, number: int | str) -> dict[str, str]:
    """The people whose latest review of the pull request approves it (lower-case logins), and the commit they saw."""
    latest: dict[str, tuple[str, str]] = {}
    for review in api.paginate(f"pulls/{number}/reviews"):
        user = (review.get("user") or {}).get("login", "").lower()
        if user and review.get("state") in ("APPROVED", "CHANGES_REQUESTED", "DISMISSED"):
            latest[user] = (review["state"], review.get("commit_id") or "")
    return {u: commit for u, (s, commit) in latest.items() if s == "APPROVED"}


def _in_team(api, team: str, login: str) -> bool:
    org, name = team.lstrip("@").split("/", 1)
    from .github_api import GitHubError

    try:
        m = api.request("GET", f"/orgs/{org}/teams/{name}/memberships/{login}")
    except GitHubError:
        return False
    return bool(m) and m.get("state") == "active"


def _is_one(api, who: str, login: str) -> bool:
    """Whether the person `login` is `who`: @name, or a member of @org/team."""
    return _in_team(api, who, login) if "/" in who else who.lstrip("@").lower() == login.lower()


@dataclass
class Approval:
    """Where a pull request's approvals stand."""

    needed: list[Need] = field(default_factory=list)
    missing: list[Need] = field(default_factory=list)
    outdated: set[str] = field(default_factory=set)  # who approved an earlier version of it


def approval(config: Config, r: Route, api, number: int | str, base: str) -> Approval:
    """The approvals the pull request needs, by the settings (`config`) at `base`, the revision it is compared with,
    and those it lacks."""
    from .github_api import may_write
    from .project import same_proposal

    if r.level != MAJOR:
        return Approval()
    pull = api.request("GET", f"pulls/{number}")
    author, head = (pull.get("user") or {}).get("login", ""), pull["head"]["sha"]
    found = needs(config, r, author, lambda team, login: _in_team(api, team, login))
    if not found:
        return Approval()
    approved = {u: commit for u, commit in _approvers(api, number).items() if u != author.lower()}
    current = {u for u, commit in approved.items() if commit and same_proposal(config, base, commit, head)}
    missing = [n for n in found if not any(any(_is_one(api, w, a) for w in n.who) if n.who else may_write(api, a)
                                           for a in current)]
    return Approval(found, missing, set(approved) - current if missing else set())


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
    """.github/CODEOWNERS: each module's folder, questions file and articles folder, owned by its steward; the
    settings, SHACL rules and .github, by the maintainers (review.escalate_to), or else by every steward."""
    lines = ["# Written by `termloom codeowners` from the stewards in ontology.yaml: change those, and run it again.",
             "# GitHub asks a module's steward to review a pull request that touches the module. Which changes",
             "# need the steward's approval (major ones) is the 'Steward approval' check's (termloom route).", ""]
    stewards = list(dict.fromkeys(_at(m.steward) for m in config.modules if m.steward))
    maintainers = " ".join([_at(config.review.escalate_to)] if config.review.escalate_to else stewards)
    if maintainers:
        lines += [f"/{path} {maintainers}" for path in
                  ("ontology.yaml", ".github/", *(f"{d.strip('/')}/" for d in config.shapes))] + [""]
    for m in config.modules:
        if not m.steward:
            continue
        owner = _at(m.steward)
        lines.append(f"/{m.path.strip('/')}/ {owner}")
        lines.append(f"/questions/{m.id}.yaml {owner}")
        if config.articles_path and (config.root / config.articles_path).is_dir():  # only once there are articles
            lines.append(f"/{config.articles_path}/{m.id}/ {owner}")
    return "\n".join(lines) + "\n"
