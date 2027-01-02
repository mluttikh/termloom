"""Who reviews a change: minor or major, and the stewards whose approval a major change needs.

Every change is classified automatically. What happens to a term, class, property, individual, group or rule is judged by
editor/changes.js (diff.py asks it), which says what is **minor** and what is **major**. Here are the other files: competency
questions and test cards, answers to the guide, saved views, review campaigns and articles are minor; a module's aim, SHACL rules,
settings, and files termloom doesn't know are major. A major change needs the approval of the steward of each module it
touches (`modules[].steward` in ontology.yaml); `termloom ci route --check` is the required check that says so.

Who approves is read from the settings at the base revision, never from the proposal, which could name its own
steward. What no steward can approve goes to `review.escalate_to`: a steward's own change, and what belongs to no
module (settings, SHACL rules, workflows). An approval counts for what was approved: when the proposal changes
after it, it has to be approved again. `review.steward_approval` says how strict the check is: with "others", a
steward's own change needs nobody else, and with "advisory" the check never fails.

`termloom github owners` writes .github/CODEOWNERS from the same stewards, so GitHub asks them to review.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import quote

import yaml

from ..files.config import Config
from ..files.project import LoadedProject
from ..model.answers import FILE as ANSWERS
from ..model.experts import experts_of, mentions
from .diff import Reason, SubjectChange

MINOR, MAJOR = "minor", "major"
MINOR_FOLDERS = ("sources/", "questions/", "views/", "reviews/", "guide/")
CODEOWNERS = ".github/CODEOWNERS"
LABELS = {MINOR: ("minor change", "C2E0C6", "Adds without changing meaning: one approval"),
          MAJOR: ("major change", "F9D0C4",
                  "Changes meaning, structure or what AI assistants are told: the module's steward approves")}


@dataclass
class Need:
    """An approval a major change needs: one of `who` (@users and @org/teams), or, when nobody named can give it,
    anyone but the author who may write to the repository."""

    what: str  # "the steward of Fleet", "a maintainer"
    who: list[str] = field(default_factory=list)
    why: str = ""  # when it isn't simply the steward: "@ann, its author, is the steward of Fleet"
    own: bool = False  # nobody else has to approve: its author is who would (review.steward_approval: others)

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


def _settings(text: str) -> tuple[dict[str, dict], dict]:
    """ontology.yaml's text: each module's aim and steward, and all the rest."""
    try:
        data = yaml.safe_load(text) or {}
    except yaml.YAMLError:
        return {}, {"unreadable": text}
    if not isinstance(data, dict):
        return {}, {"unreadable": text}
    modules = [dict(m) for m in data.get("modules") or [] if isinstance(m, dict)]
    own = {str(m.get("id")): {k: str(m.pop(k, "") or "") for k in ("aim", "steward")} for m in modules}
    return own, {**data, "modules": modules}


def _settings_reasons(before: str, after: str) -> list[Reason]:
    (was, rest_was), (now, rest) = _settings(before), _settings(after)
    out = []
    for m in sorted(set(was) & set(now)):
        if was[m]["aim"] != now[m]["aim"]:
            out.append(Reason(MAJOR, f"changes the aim of the module {m} from {was[m]['aim'] or 'not set'} to {now[m]['aim'] or 'not set'}", m))
        if was[m]["steward"] != now[m]["steward"]:
            out.append(Reason(MAJOR, f"changes the steward of the module {m} from {was[m]['steward'] or 'nobody'} to "
                              f"{now[m]['steward'] or 'nobody'}"))
    if rest_was != rest or (before != after and not out):
        out.append(Reason(MAJOR, "changes the settings (ontology.yaml)"))
    return out


def classify_files(config: Config, paths: list[str], settings_before: str = "", settings_after: str = "") -> list[Reason]:
    """Reasons for changed files outside the modules' Turtle (whose content editor/changes.js judges)."""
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
            out.append(Reason(MINOR, f"adds or changes the article {path}" if path.lower().endswith(".md") else f"changes {path}",
                              first if "/" in path[len(articles):] and any(m.id == first for m in config.modules) else ""))
            continue
        folder = next((f for f in MINOR_FOLDERS if path.startswith(f)), "")
        if folder:
            stem = Path(path).stem
            module = stem if folder in ("questions/", "guide/") and any(m.id == stem for m in config.modules) else ""
            out.append(Reason(MINOR, f"changes {path}", module))
        elif ANSWERS.fullmatch(path):
            out.append(Reason(MINOR, f"answers what data asks for ({path})"))
        elif path.startswith("shapes/"):
            out.append(Reason(MAJOR, f"changes the SHACL rules ({path})"))
        else:
            out.append(Reason(MAJOR, f"changes {path}, which isn't part of the vocabulary"))
    return out


def route(base: LoadedProject, head: LoadedProject, changes: list[SubjectChange], paths: list[str],
          settings_before: str = "", settings_after: str = "") -> Route:
    """Why the change from `base` to `head` is minor or major. Each project has the settings of its own revision."""
    reasons = [r for ch in changes for r in ch.reasons]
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
        if not ch.subject:
            continue
        project = base if ch.kind == "removed" else head
        for who in mentions(experts_of(project.data, ch.subject, head.config.github.web_url)):
            if who.casefold() not in stewards:
                experts.setdefault(who, []).append(project.label(ch.subject))
    return Route(unique, {k: sorted(set(v), key=str.casefold) for k, v in sorted(experts.items())})


def needs(config: Config, r: Route, author: str = "", in_team=lambda team, login: False) -> list[Need]:
    """The approvals a major change by `author` needs, with the base revision's settings in `config`: the steward of
    each module it touches, and a maintainer for what belongs to no module. The author can't approve their own
    change, so review.escalate_to stands in for them, or else anyone who may write; with review.steward_approval
    "others" that part is `own`, and needs nobody. Without a steward (and, for what belongs to no module, without
    anyone named at all) nothing is needed: the repository's own rules decide."""
    if r.level != MAJOR:
        return []
    author, maintainer = _at(author), _at(config.review.escalate_to)
    trusted = config.review.steward_approval == "others"

    def is_author(name: str) -> bool:
        return bool(author) and (in_team(name, author.lstrip("@")) if "/" in name else name.casefold() == author.casefold())

    def others(names: list[str]) -> list[str]:  # each once, without the author; a team stays: another member can
        return [n for n in dict.fromkeys(names) if n and n.casefold() != author.casefold()]

    out = []
    for m in r.modules():
        steward = _steward(config, m)
        if not steward:
            continue
        what = f"the steward of {config.module(m).title}"
        if is_author(steward):
            out.append(Need(what, others([steward, maintainer]), f"{author}, its author, is {what}", own=trusted))
        else:
            out.append(Need(what, [steward]))
    if r.general:
        named = [maintainer] if maintainer else [_at(m.steward) for m in config.modules if m.steward]
        if trusted and any(is_author(n) for n in named):
            out.append(Need("a maintainer", [], f"{author}, its author, is a maintainer", own=True))
        elif named:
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
    return said + "".join(f" {n.why}, so {'nobody else has to approve that' if n.own else f'{n.names} approves instead'}."
                          for n in own)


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
        if config.review.steward_approval == "others" and any("/" in w for n in found if not n.own for w in n.who):
            lines[-1] += " When its author is in that team, nobody else has to."  # who is in a team isn't known here
        elif found and config.review.steward_approval == "advisory":
            lines[-1] += " That is advice in this project: the check doesn't wait for it."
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
    from ..adapters.github_api import GitHubError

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
    own: list[Need] = field(default_factory=list)  # what its author, a steward or maintainer, needs nobody for
    outdated: set[str] = field(default_factory=set)  # who approved an earlier version of it


def approval(config: Config, r: Route, api, number: int | str, base: str) -> Approval:
    """The approvals the pull request needs, by the settings (`config`) at `base`, the revision it is compared with,
    and those it lacks."""
    from ..adapters.github_api import may_write
    from ..files.project import same_proposal

    if r.level != MAJOR:
        return Approval()
    pull = api.request("GET", f"pulls/{number}")
    author, head = (pull.get("user") or {}).get("login", ""), pull["head"]["sha"]
    every = needs(config, r, author, lambda team, login: _in_team(api, team, login))
    found, own = [n for n in every if not n.own], [n for n in every if n.own]
    if not found:
        return Approval(own=own)
    approved = {u: commit for u, commit in _approvers(api, number).items() if u != author.lower()}
    current = {u for u, commit in approved.items() if commit and same_proposal(config, base, commit, head)}
    missing = [n for n in found if not any(any(_is_one(api, w, a) for w in n.who) if n.who else may_write(api, a)
                                           for a in current)]
    return Approval(found, missing, own, set(approved) - current if missing else set())


def set_label(api, number: int | str, level: str) -> None:
    from ..adapters.github_api import GitHubError, ensure_label

    name, color, description = LABELS[level]
    other = LABELS[MAJOR if level == MINOR else MINOR][0]
    ensure_label(api, name, color, description)
    api.request("POST", f"issues/{number}/labels", {"labels": [name]})
    try:
        api.request("DELETE", f"issues/{number}/labels/{quote(other)}")
    except GitHubError:
        pass  # it didn't have it


# -- CODEOWNERS -----------------------------------------------------------------------------------------

SIGN = "from the stewards in ontology.yaml: change those, and run it again."  # says that termloom wrote the file, whatever its version
WRITTEN = f"# Written by `termloom github owners` {SIGN}"
# Lines another tool keeps between two marks, as varda does for a data model in the same repository:
#   # varda:begin data/mart … # varda:end data/mart
OTHERS = re.compile(r"^# (\S+):begin\b(.*)\n(?:.*\n)*?# \1:end\b\2$", re.MULTILINE)


def codeowners(config: Config, current: str = "") -> str:
    """.github/CODEOWNERS: each module's folder, questions file and articles folder, owned by its steward; the
    settings, SHACL rules and .github, by the maintainers (review.escalate_to), or else by every steward. What
    another tool keeps between its marks in the `current` text stays, after these lines."""
    lines = [WRITTEN,
             "# GitHub asks a module's steward to review a pull request that touches the module. Which changes",
             "# need the steward's approval (major ones) is the 'Steward approval' check's (termloom ci route).", ""]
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
    blocks = [m[0] for m in OTHERS.finditer(current)]
    return "\n\n".join(["\n".join(lines).rstrip("\n"), *blocks]) + "\n"


def update_codeowners(config: Config) -> bool | None:
    """Make .github/CODEOWNERS follow the stewards after a module was added: the checks on GitHub fail while it
    doesn't. True when it was written; None when it should be, but somebody wrote the file by hand, so it is
    theirs to replace (`termloom github owners`). A project without a .github folder has no such checks."""
    path = config.root / CODEOWNERS
    if not path.parent.is_dir() or not any(m.steward for m in config.modules):
        return False
    current = path.read_text(encoding="utf-8") if path.is_file() else ""
    want = codeowners(config, current)
    if current == want:
        return False
    if by_hand(current):
        return None
    path.write_text(want, encoding="utf-8")
    return True


def by_hand(text: str) -> bool:
    """Whether somebody wrote this CODEOWNERS by hand: then it is theirs to change."""
    return bool(OTHERS.sub("", text).strip()) and SIGN not in text
