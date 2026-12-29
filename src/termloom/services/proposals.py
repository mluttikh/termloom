"""A change an AI assistant proposes (termloom ai serve's propose_change), as a commit on a branch of its own.

The change is planned as a suggestion from the website is (suggestions.py: plan_change), from the files as
they are committed at HEAD, so it has the same form a steward reviews; of an article, some words are replaced
(article_plan). It is then written with Git's plumbing
only: the files into Git's object store, a tree from a temporary index, a commit whose parent is HEAD, and a
new branch `proposal/<what it does>` pointing at it. Nothing else changes: not the working tree, not the index,
not the branch that is checked out, and never the default branch or a branch that exists. Nothing is pushed:
a person reads the branch, and pushes it and opens a pull request if it is good.

A proposal may carry a request id of the assistant's own: a retry with the same id gets the branch the first
call made (found by the commit's `Termloom-Request:` trailer), not a second one. A new term whose name is nearly
that of a term the project has isn't proposed unless the assistant says `force` (the `similar` check, from
termloom ai serve). Text that looks like personal data or a secret (sensitive.py) is refused.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import quote

from ..files.config import Config
from ..model import engine
from ..model.sensitive import found as sensitive
from .suggestions import Plan, Suggestion, SuggestionError, ask_engine, find_term, plan_change, quote_user_text

BRANCH_PREFIX = "proposal/"
WHATS = ("definition", "name", "synonyms", "broader", "related")
MAX_CHANGES = 20  # of one article in one proposal
MAX_DIFF = 6000  # characters of the diff in the answer
REQUEST_TRAILER = "Termloom-Request"
REQUEST_ID = re.compile(r"^[A-Za-z0-9._:-]{1,100}$")
TEXTS = ("why", "term", "text", "name", "definition", "broader", "synonyms", "example", "article", "source", "quote")  # what a reviewer reads


class ProposalError(Exception):
    """The change can't be proposed: said to the agent, which may try again."""


class Similar(ProposalError):
    """A new term whose name is nearly that of a term the project has: `similar`, the terms, closest first."""

    def __init__(self, similar: list[dict]):
        super().__init__("The vocabulary has a term with a similar name.")
        self.similar = similar


@dataclass
class Proposal:
    branch: str
    commit: str
    base: str  # the commit it builds on (HEAD)
    title: str
    files: list[str]  # relative to the repository
    diff: str
    details: list[str] = field(default_factory=list)
    issues: list[dict] = field(default_factory=list)  # termloom's checks on the changed files
    compare: str = ""  # where to open a pull request, once the branch is pushed
    source: dict = field(default_factory=dict)  # what it rests on, and whether its quote is there (proposal_source.py)
    again: bool = False  # made by an earlier call with the same request id: nothing new was made


def _git(top: Path, *args: str, stdin: str | None = None, env: dict | None = None) -> str:
    result = subprocess.run(["git", *args], cwd=top, input=stdin, capture_output=True, text=True,
                            env={**os.environ, **(env or {})})
    if result.returncode != 0:
        raise ProposalError(f"git {args[0]} failed: {result.stderr.strip() or result.stdout.strip()}")
    return result.stdout


def _slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:60].rstrip("-") or "change"


def main_branches(config: Config, top: Path) -> set[str]:
    """The branches that hold the accepted version: the project's, the one GitHub starts with, and main and master."""
    out = {"main", "master", config.github.branch}
    remote = subprocess.run(["git", "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], cwd=top,
                            capture_output=True, text=True).stdout.strip()
    if remote:
        out.add(remote.split("/", 1)[-1])
    return out


def protected(config: Config, top: Path) -> set[str]:
    """The branches a proposal never writes: the main ones, and the one checked out."""
    current = subprocess.run(["git", "symbolic-ref", "--quiet", "--short", "HEAD"], cwd=top, capture_output=True,
                             text=True).stdout.strip()
    return main_branches(config, top) | ({current} if current else set())


def _why(args: dict) -> str:
    """The reason given, after a look at every text: a proposal is committed and read by reviewers."""
    texts = {key: args.get(key) for key in TEXTS}
    texts["changes"] = [c.get("with") for c in args.get("changes") or [] if isinstance(c, dict)]
    for key, value in texts.items():
        for text in value if isinstance(value, list) else [value]:
            kinds = sensitive(str(text or ""))
            if kinds:
                raise ProposalError(f"The {key} has {kinds[0]}. A proposal is committed and read by reviewers: leave "
                                    "personal data and secrets out, and propose it again.")
    why = str(args.get("why") or "").strip()
    if not why:
        raise ProposalError("Say why (why): the steward who reviews the change reads it.")
    return why


def article_plan(project, args: dict, top: Path, base: str) -> Plan:
    """Some words of an article replaced, in its text as it is committed at `base`. Never what stands above the text: that
    says who checked it, which only a person can."""
    from ..model.articles import article_id, front_matter_yaml

    config = project.config
    changes = args.get("changes")
    if not isinstance(changes, list) or not changes or not all(isinstance(c, dict) and isinstance(c.get("with"), str) for c in changes):
        raise ProposalError("Give the changes: a list of {replace, with}, the words as they are in the article and the new ones.")
    if len(changes) > MAX_CHANGES:
        raise ProposalError(f"At most {MAX_CHANGES} changes in one proposal, so that a person can review them.")
    wanted = str(args.get("article") or "").strip().removesuffix(".md")
    folder = config.root.resolve().relative_to(top) / config.articles_path if config.articles_path else None
    listed = _git(top, "ls-tree", "-r", "-z", "--name-only", base, "--", folder.as_posix()).split("\0") if folder else []
    root = config.root.resolve()
    rels = [(top / name).relative_to(root).as_posix() for name in listed if name.lower().endswith(".md")]
    rel = next((r for r in rels if article_id(config, r) == wanted), None)
    if rel is None:
        raise ProposalError(f"There is no article '{wanted}' in the last commit. search_articles gives the ids; an article that "
                            "isn't committed yet can't be changed with a proposal.")
    shown = (top / root.relative_to(top) / rel).relative_to(top).as_posix()
    raw = subprocess.run(["git", "cat-file", "blob", f"{base}:{shown}"], cwd=top, capture_output=True, check=True).stdout.decode("utf-8")
    try:
        new = ask_engine(project, "articleWords", {"text": raw, "changes": [{"replace": str(c.get("replace") or ""), "with": c["with"]} for c in changes]})["text"]
    except SuggestionError as exc:
        more = " Read it with get_article and source: true, and copy them from there." if "as its file has them" in str(exc) else ""
        raise ProposalError(f"{exc}{more}") from exc
    heading = re.search(r"^#[ \t]+(.+?)[ \t#]*$", raw, re.MULTILINE)
    title = str((front_matter_yaml(raw).get("data") or {}).get("title") or (heading.group(1) if heading else wanted))
    details = [f"- Article: `{rel}`"]
    for c in changes:
        details += ["", "**Before**", "", quote_user_text(str(c["replace"])), "", "**After**", "", quote_user_text(c["with"]) if c["with"].strip() else "_(taken out)_"]
    return Plan({config.root / rel: new}, f'Change the text of the article "{title}"', details)


def _sources_at(top: Path, base: str, config: Config) -> dict[str, str]:
    """{key: text} of the project's source files, as they are committed."""
    from ..files.source_files import FILE, SOURCES_DIR

    folder = config.root.resolve().relative_to(top)
    listed = _git(top, "ls-tree", "-r", "-z", "--name-only", base, "--", (folder / SOURCES_DIR).as_posix()).split("\0")
    mine = [x for x in listed if x and FILE.fullmatch(Path(x).relative_to(folder).as_posix())]
    return {Path(x).stem: _git(top, "show", f"{base}:{x}") for x in mine}


def suggestion(project, args: dict, source: str = "") -> Suggestion:
    """The proposal as the suggestion planner takes it. source: "@name, place", for the term that gets a definition."""
    kind = args.get("kind")
    why = _why(args)
    try:
        if kind == "new-term":
            name, definition = str(args.get("name") or "").strip(), str(args.get("definition") or "").strip()
            if not name or not definition:
                raise ProposalError("A new term needs a name and a definition.")
            broader = str(args.get("broader") or "").strip()
            return Suggestion(issue=0, kind="new-term", term=find_term(project, broader) if broader else None,
                              label=name, definition=definition, why=why,
                              synonyms=[str(x).strip() for x in args.get("synonyms") or [] if str(x).strip()],
                              example=str(args.get("example") or "").strip(), source=source)
        if kind == "change":
            what = args.get("what")
            if what not in WHATS:
                raise ProposalError(f"What to change (what) is one of: {', '.join(WHATS)}.")
            text = args.get("text")
            if isinstance(text, list):
                text = "; ".join(str(x) for x in text)
            if not str(text or "").strip():
                raise ProposalError("Give the new text (text): the definition, the name, or the terms to add.")
            return Suggestion(issue=0, kind="change", term=find_term(project, str(args.get("term") or "")),
                              what=what, text=str(text), why=why, source=source if what == "definition" else "")
    except SuggestionError as exc:
        raise ProposalError(str(exc)) from exc
    raise ProposalError("kind is 'change' (of a term), 'new-term' or 'article'.")


def _request(args: dict) -> tuple[str, str]:
    """The request id, and what was asked for (a digest of the other arguments), or ("", "")."""
    rid = str(args.get("request_id") or "").strip()
    if not rid:
        return "", ""
    if not REQUEST_ID.match(rid):
        raise ProposalError("A request_id is up to 100 letters, digits and . _ : -, such as a UUID.")
    asked = {k: v for k, v in args.items() if k not in ("request_id", "force")}
    return rid, hashlib.sha256(json.dumps(asked, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]


def _made_before(top: Path, rid: str, digest: str) -> Proposal | None:
    """The proposal an earlier call with this request id made, if its branch is still there."""
    out = _git(top, "for-each-ref", "--format=%(refname:short)%1f%(objectname)%1f%(contents)%1e",
               f"refs/heads/{BRANCH_PREFIX.rstrip('/')}")
    for record in out.split("\x1e"):
        parts = record.strip("\n").split("\x1f")
        if len(parts) != 3:
            continue
        branch, commit, message = parts
        m = re.search(rf"^{REQUEST_TRAILER}: (\S+) (\S+)$", message, re.MULTILINE)
        if not m or m.group(1) != rid:
            continue
        if m.group(2) != digest:
            raise ProposalError(f"The request_id {rid} was used for another proposal ({branch}). Give a new "
                                "request_id for a new proposal.")
        base = _git(top, "rev-parse", f"{commit}^").strip()
        diff = _git(top, "diff", base, commit)
        if len(diff) > MAX_DIFF:
            diff = diff[:MAX_DIFF] + f"\n… ({len(diff) - MAX_DIFF} more characters: git diff {base[:7]} {branch})\n"
        return Proposal(branch=branch, commit=commit, base=base, title=message.splitlines()[0], diff=diff,
                        files=_git(top, "diff", "--name-only", base, commit).split(), again=True)
    return None


def propose(config: Config, args: dict, by: str = "an AI assistant", model: str = "", similar=None) -> Proposal:
    """Plan the change from HEAD and commit it on a new branch. `by`: who proposed it, for the commit; `model`:
    the assistant, as it calls itself, for the record of where the text came from; `similar(names)`: the terms
    whose names are nearly these ([{iri, name, why, ...}]), asked before a new term is proposed."""
    from ..files.project import load_project_at_revision

    root = config.root.resolve()
    probe = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=root, capture_output=True, text=True)
    if probe.returncode != 0:
        raise ProposalError("Proposals are commits on a branch of their own: the project must be in a Git repository.")
    top = Path(probe.stdout.strip())
    rid, digest = _request(args)
    if rid:
        earlier = _made_before(top, rid, digest)
        if earlier:
            return earlier
    base = _git(top, "rev-parse", "--verify", "HEAD^{commit}").strip()
    from ..files.config import CACHE_DIR

    cache = config.root / CACHE_DIR / "parsed.json"  # as termloom build and mcp: unchanged files aren't parsed again
    from .proposal_source import SourceError, look_for_quote, named

    _why(args)  # every text looked at, before anything is asked of others
    try:
        source = named(config, args, _sources_at(top, base, config))
    except SourceError as exc:
        raise ProposalError(str(exc)) from exc
    project = load_project_at_revision(config, base, cache)
    try:
        if args.get("kind") == "article":
            why, plan = _why(args), article_plan(project, args, top, base)
        else:
            s = suggestion(project, args, source.words if source.key else "")
            if s.kind == "new-term" and similar and not args.get("force"):
                near = similar([s.label, *s.synonyms])
                if near:
                    raise Similar(near)
            why, plan = s.why, plan_change(project, s)
    except SuggestionError as exc:
        raise ProposalError(str(exc)) from exc
    finally:
        engine.forget()
    look_for_quote(config, source)
    plan.details.extend(source.lines())
    # Where its text came from, in the same commit: accepted when its pull request is (provenance.py).
    from ..model.provenance import files_for, prompt_of, records_for_plan, today

    records = records_for_plan(project, plan.files, task="proposal", model=model or "an AI assistant", prompt=prompt_of("proposal"),
                               source="termloom ai serve", date=today())
    texts_at_base = dict(_record_files_at(top, base, config, records).items())
    plan = type(plan)({**plan.files, **files_for(config, records, texts_at_base, plan.files)}, plan.title, plan.details)

    # The branch: proposal/<what it does>, -2, -3 ... when taken; never a protected one.
    taken = set(_git(top, "for-each-ref", "--format=%(refname:short)", "refs/heads/").split())
    stem = BRANCH_PREFIX + _slug(plan.title)
    branch = next(b for b in (stem if n == 1 else f"{stem}-{n}" for n in range(1, 1000)) if b not in taken)
    if branch in protected(config, top) or not branch.startswith(BRANCH_PREFIX):
        raise ProposalError(f"Refused to write the branch {branch}.")

    files = []
    with tempfile.TemporaryDirectory() as tmp:
        env = {"GIT_INDEX_FILE": str(Path(tmp) / "index")}  # Git's own index stays as it is
        _git(top, "read-tree", base, env=env)
        for path, text in plan.files.items():
            rel = Path(path).resolve().relative_to(top).as_posix()
            blob = _git(top, "hash-object", "-w", "--stdin", "--path", rel, stdin=text).strip()
            _git(top, "update-index", "--add", "--cacheinfo", f"100644,{blob},{rel}", env=env)
            files.append(rel)
        tree = _git(top, "write-tree", env=env).strip()
    if tree == _git(top, "rev-parse", f"{base}^{{tree}}").strip():
        raise ProposalError("The change leaves the files as they are.")
    from ..model.provenance import TRAILER

    message = "\n".join([plan.title, "", *plan.details, "", "Why:", "", *(f"> {x}" for x in why.splitlines()), "",
                         f"Proposed by {by} through termloom ai serve, for a person to review.", "", TRAILER,
                         *([f"{REQUEST_TRAILER}: {rid} {digest}"] if rid else [])])
    identity = {}
    if not subprocess.run(["git", "config", "user.email"], cwd=top, capture_output=True, text=True).stdout.strip():
        identity = {"GIT_AUTHOR_NAME": "termloom ai serve", "GIT_AUTHOR_EMAIL": "termloom-mcp@localhost",
                    "GIT_COMMITTER_NAME": "termloom ai serve", "GIT_COMMITTER_EMAIL": "termloom-mcp@localhost"}
    commit = _git(top, "commit-tree", tree, "-p", base, stdin=message + "\n", env=identity).strip()
    # Create only: the empty old value makes Git refuse a branch that exists.
    _git(top, "update-ref", "-m", "termloom ai serve: propose_change", f"refs/heads/{branch}", commit, "")

    diff = _git(top, "diff", base, commit)
    if len(diff) > MAX_DIFF:
        diff = diff[:MAX_DIFF] + f"\n… ({len(diff) - MAX_DIFF} more characters: git diff {base[:7]} {branch})\n"
    gh = config.github
    compare = (f"{gh.web_url}/{gh.repo}/compare/{quote(gh.branch)}...{quote(branch)}?expand=1"
               if gh.enabled else "")
    return Proposal(branch=branch, commit=commit, base=base, title=plan.title, files=files, diff=diff,
                    details=plan.details, issues=_checks(project, plan.files, files, top), compare=compare,
                    source=source.to_dict() if source.words else {})


def _record_files_at(top: Path, rev: str, config: Config, records: dict) -> dict[Path, str]:
    """The record files of these entity files as they are at `rev` (not as in the working tree)."""
    from ..model.provenance import record_path

    out = {}
    for ttl in records:
        path = record_path(config, ttl)
        rel = path.resolve().relative_to(top).as_posix()
        r = subprocess.run(["git", "show", f"{rev}:{rel}"], cwd=top, capture_output=True, text=True)
        out[path] = r.stdout if r.returncode == 0 else ""
    return out


def _checks(project, plan_files: dict, files: list[str], top: Path) -> list[dict]:
    """termloom's checks on the project as the proposal leaves it: the errors and warnings in its files."""
    from ..files.project import replace_files
    from .validate import validate

    config = project.config
    if articles := {Path(p): text for p, text in plan_files.items() if Path(p).suffix == ".md"}:
        from ..model.articles import check, find

        try:
            found = find(config)
            changed = {config.rel(p): text for p, text in articles.items()}
            found.texts.update(changed)
            return [i for i in check(project, found=found)["issues"] if i["severity"] in ("error", "warning") and i["file"] in changed]
        except Exception as exc:  # noqa: BLE001 - as below
            return [{"severity": "info", "rule": "checks", "message": f"The checks didn't run: {exc}"}]
    try:
        issues = validate(replace_files(project, {Path(p): text for p, text in plan_files.items()
                                                  if Path(p).suffix == ".ttl"}))
    except Exception as exc:  # noqa: BLE001 - the branch is there; the checks are a help
        return [{"severity": "info", "rule": "checks", "message": f"The checks didn't run: {exc}"}]
    root_rel = config.root.resolve().relative_to(top).as_posix()
    mine = {f[len(root_rel) + 1:] if root_rel != "." and f.startswith(root_rel + "/") else f for f in files}
    return [i.to_dict() for i in issues if i.severity in ("error", "warning") and Path(i.file).as_posix() in mine]
