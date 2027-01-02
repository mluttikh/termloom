"""Your changes, proposed from the editor on your own computer (the Propose button of `termloom edit`), for people who
don't use Git: a branch, one commit with the vocabulary's files, and a pull request, made with the sign-in for GitHub that
is on the computer. For a project that isn't on GitHub, only the commit: a version in Git.

look() says what would happen, and changes nothing; propose() and save() do it, when nothing changed since the person looked
(`seen`). On GitHub, the main branch never gets a commit: from there, the changes go to a new branch, `edit/<login>-<time>`,
named as the editor on the website names its drafts. That branch stays checked out, so what is saved later can be added to
the proposal; after it was accepted, go_on() returns to the main branch, as GitHub has it. Nothing is ever overwritten: no push
with force, and Git itself refuses to change a file that has changes. Other files that were changed are left alone.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import quote

from ..adapters.github_api import GitHubAPI, GitHubError
from ..changes.routing import CODEOWNERS
from ..files.config import CONFIG_FILE, Config
from ..files.project import address_before, modules_before
from ..model.provenance import PROV_DIR
from .proposals import main_branches

BRANCH_PREFIX = "edit/"  # as the editor on the website (editor/github.js)
SHOWN = 5  # names of other files, or of earlier versions, in the answer
TIMEOUT = 180  # seconds for one step of Git, such as sending the files


class VersionError(Exception):
    """It wasn't done, or not all of it: why, in words for the person."""


class Moved(VersionError):
    """The files or the branch changed since the person looked."""


class Unreachable(VersionError):
    """GitHub couldn't be reached, or didn't let us in."""

    offline = True  # for a command's exit code


class GitError(VersionError):
    pass


@dataclass
class Look:
    """What proposing would do now. Sent to the editor as it is."""

    kind: str = "none"  # "propose" (a pull request), "version" (only a commit), or "none"
    why: str = ""  # why it can't be done now
    help: str = ""  # a command that helps
    repo: str = ""
    login: str = ""
    branch: str = ""  # the one checked out
    fresh: bool = False  # the changes would go to a new branch
    also: list[str] = field(default_factory=list)  # files that go along, besides those the editor lists
    others: list[str] = field(default_factory=list)  # changed files that stay out (the first few)
    other_count: int = 0
    earlier: list[str] = field(default_factory=list)  # commits GitHub doesn't have, which go along
    earlier_count: int = 0
    title: str = ""  # of the last of those, for a proposal that didn't get through the first time
    body: str = ""
    pull: dict | None = None  # {number, url, title, state: "open", "merged" or "closed"}
    seen: str = ""

    def to_dict(self) -> dict:
        return dict(self.__dict__)


# -- Git ------------------------------------------------------------------------------------------------


def _run(root: Path, *args: str, stdin: str = "", env: dict | None = None) -> subprocess.CompletedProcess:
    """Git, which can't stop to ask for a password: without a terminal it fails, and says so."""
    try:
        return subprocess.run(["git", *args], cwd=root, input=stdin, capture_output=True, text=True, encoding="utf-8", errors="replace",
                              env={**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_LITERAL_PATHSPECS": "1", **(env or {})},
                              start_new_session=True, timeout=TIMEOUT)
    except FileNotFoundError as e:
        raise GitError("Git isn't installed on this computer.") from e
    except subprocess.TimeoutExpired as e:
        raise GitError(f"Git took longer than {TIMEOUT // 60} minutes ({args[0]}), so it was stopped.") from e


def _git(root: Path, *args: str, stdin: str = "", env: dict | None = None) -> str:
    r = _run(root, *args, stdin=stdin, env=env)
    if r.returncode != 0:
        raise GitError(said(r))
    return r.stdout.strip()


def said(r: subprocess.CompletedProcess) -> str:
    """The last lines of what Git said, without a password that a remote's address may have in it."""
    text = (r.stderr.strip() or r.stdout.strip() or "Git gave no reason.")
    return re.sub(r"(://)[^/@\s]+@", r"\1", "\n".join(text.splitlines()[-8:]))[:1500]


def _ok(root: Path, *args: str) -> str:
    """Git's answer, "" when it has none."""
    r = _run(root, *args)
    return r.stdout.strip() if r.returncode == 0 else ""


def _status(root: Path, *args: str) -> list[str]:
    """The files that differ from the last commit, relative to the repository."""
    r = _run(root, "status", "--porcelain", "-z", "--no-renames", *args)
    if r.returncode != 0:
        raise GitError(said(r))
    return [line[3:] for line in r.stdout.split("\0") if line]


def _count(root: Path, span: str) -> int:
    out = _ok(root, "rev-list", "--count", span)
    return int(out) if out.isdigit() else 0


def _busy(root: Path) -> bool:
    """Whether Git is halfway a merge or something like it."""
    marks = ("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply")
    return any((root / _ok(root, "rev-parse", "--git-path", m)).exists() for m in marks)


@dataclass
class _Remotes:
    send: str = ""  # where the branch goes
    base: str = ""  # the one with the main branch: the same, or for a fork the original
    owner: str = ""  # whose repository `send` is
    url: str = ""


def _remotes(root: Path, config: Config) -> _Remotes:
    names = _ok(root, "remote").split()
    if not names:
        return _Remotes()
    repos = {}
    for n in names:
        m = re.search(r"([^/:\\]+)/([^/\\]+?)(?:\.git)?/?$", _ok(root, "remote", "get-url", "--push", n))
        repos[n] = f"{m[1]}/{m[2]}" if m else ""
    ours = [n for n in names if repos[n].casefold() == config.github.repo.casefold()]
    send = "origin" if "origin" in names else (ours or names)[0]
    return _Remotes(send, send if send in ours or not ours else ours[0], repos[send].split("/")[0], _ok(root, "remote", "get-url", "--push", send))


def _signed_in(config: Config, api: GitHubAPI, url: str) -> dict:
    """The environment in which Git uses the same sign-in as the pull request, for this server only. The token isn't in the
    command, where other programs could read it."""
    if not re.match(rf"https://(?:[^/@]+@)?{re.escape(config.github.hostname)}/", url, re.IGNORECASE):
        return {}  # over SSH: with the person's own key
    n = int(os.environ.get("GIT_CONFIG_COUNT") or 0)
    key = f"credential.{config.github.web_url}.helper"
    helper = '!f() { test "$1" = get && echo username=x-access-token && echo "password=$TERMLOOM_GIT_TOKEN"; }; f'
    return {"GIT_CONFIG_COUNT": str(n + 2), f"GIT_CONFIG_KEY_{n}": key, f"GIT_CONFIG_VALUE_{n}": "",  # "": not the ones set before
            f"GIT_CONFIG_KEY_{n + 1}": key, f"GIT_CONFIG_VALUE_{n + 1}": helper, "TERMLOOM_GIT_TOKEN": api.token}


# -- looking ----------------------------------------------------------------------------------------------


def look(config: Config, files: list[str], api: GitHubAPI | None) -> Look:
    """What proposing would do now. `files`: the vocabulary's changed files, relative to the project."""
    root = config.root.resolve()
    now = Look(repo=config.github.repo if config.github.enabled else "")
    if not _ok(root, "rev-parse", "--show-toplevel"):
        now.why = "This project isn't kept in Git yet, so there are no versions of it."
        return now
    top = Path(_ok(root, "rev-parse", "--show-toplevel")).resolve()
    head = _ok(root, "rev-parse", "--verify", "HEAD^{commit}")
    if not head:
        now.why = "Git has no first version of this project yet."
        return now
    if _busy(root):
        now.why = "Git is halfway a merge or a rebase in this project. Finish that first."
        return now
    now.branch = _ok(root, "symbolic-ref", "--quiet", "--short", "HEAD")

    # What the editor writes besides: a new module is in the settings, and the record of an AI draft in a folder of its own.
    inside = root.relative_to(top)
    mine = {(inside / f).as_posix() for f in files}
    # Another web address, or a module that was renamed or joined, is in many files, and half of it would be worse than none.
    along = ["."] if address_before(config) or modules_before(config) else [p for p in (PROV_DIR, CONFIG_FILE, CODEOWNERS) if (root / p).exists() or _ok(root, "ls-files", "--", p)]
    also = [f for f in _status(root, "--untracked-files=all", "--", *along) if f not in mine] if along else []
    others = [f for f in _status(root) if f not in mine and f not in also and not any(a.startswith(f) for a in (*mine, *also))]
    now.also = [Path(os.path.relpath(top / f, root)).as_posix() for f in also]
    now.others, now.other_count = others[:SHOWN], len(others)

    remotes = _remotes(root, config)
    if not now.repo or not remotes.send:
        now.kind = "version"
        if not now.branch:
            now.why = "Git isn't on a branch now, so a version would get lost. Go to a branch first."
        now.seen = _seen(root, top, now, head, [*mine, *also])
        return now

    now.kind = "propose"
    sign_in = "gh auth login" + ("" if config.github.hostname == "github.com" else f" --hostname {config.github.hostname}")
    if api is None:
        now.why, now.help = "There is no sign-in for GitHub on this computer yet. Sign in once, with GitHub's own tool (gh).", sign_in
        return now
    mains = main_branches(config, top)
    now.fresh = not now.branch or now.branch in mains
    base = f"refs/remotes/{remotes.base}/{config.github.branch}"
    try:
        now.login = str((api.request("GET", "/user") or {}).get("login") or "")
        if not now.fresh:
            now.pull = _pull(api, remotes.owner, now.branch, config.github.branch)
        if not _ok(root, "rev-parse", "--verify", "--quiet", base):
            try:
                api.request("GET", f"git/ref/heads/{quote(config.github.branch)}")
            except GitHubError as e:
                if e.status not in (404, 409):
                    raise
                now.why, now.help = f"The branch {config.github.branch} of this project isn't on GitHub yet.", f"git push -u {remotes.send} {config.github.branch}"
                return now
    except GitHubError as e:
        now.why = ("GitHub doesn't accept the sign-in of this computer any more." if e.status == 401
                   else f"This sign-in can't see {now.repo} on GitHub." if e.status == 404 else str(e))
        now.help = sign_in if e.status in (401, 404) else ""
        return now
    except OSError:
        now.why = "GitHub can't be reached. Check your connection, and open this again."
        return now

    there = f"refs/remotes/{remotes.send}/{now.branch}"
    if now.pull and now.pull["state"] == "merged":
        sent = _run(root, "merge-base", "--is-ancestor", head, now.pull["sha"]).returncode == 0 or (
            bool(_ok(root, "rev-parse", "--verify", "--quiet", there)) and not _count(root, f"{there}..{head}"))
        now.fresh = sent  # all of it was accepted: what changed since is a new proposal
        now.pull = now.pull if sent else None
    if not (now.pull and now.pull["state"] == "merged"):
        known = there if now.pull and _ok(root, "rev-parse", "--verify", "--quiet", there) else base
        span = f"{known}..{head}" if _ok(root, "rev-parse", "--verify", "--quiet", known) else ""
        if span:
            now.earlier_count = _count(root, span)
            now.earlier = _ok(root, "log", f"--max-count={SHOWN}", "--format=%s", span).splitlines()
        if now.earlier_count:
            now.title, now.body = _ok(root, "log", "-1", "--format=%s", head), _ok(root, "log", "-1", "--format=%b", head)
    now.seen = _seen(root, top, now, head, [*mine, *also])
    return now


def _pull(api: GitHubAPI, owner: str, branch: str, base: str) -> dict | None:
    """The newest pull request from this branch."""
    found = api.request("GET", f"pulls?state=all&head={quote(f'{owner}:{branch}', safe='')}&base={quote(base, safe='')}&sort=created&direction=desc&per_page=20")
    found = [p for p in found or [] if (p.get("head") or {}).get("ref") == branch]
    if not found:
        return None
    p = next((p for p in found if p["state"] == "open"), found[0])
    return {"number": p["number"], "url": p["html_url"], "title": p["title"], "sha": (p.get("head") or {}).get("sha") or "",
            "state": "open" if p["state"] == "open" else "merged" if p.get("merged_at") else "closed"}


def _seen(root: Path, top: Path, now: Look, head: str, files: list[str]) -> str:
    """A digest of what the person sees: the branch, the proposal and each file's bytes."""
    said = {**now.to_dict(), "seen": "", "head": head, "files": {}}
    for f in sorted(files):
        path = top / f
        said["files"][f] = hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None
    return hashlib.sha256(json.dumps(said, sort_keys=True).encode()).hexdigest()


# -- doing ------------------------------------------------------------------------------------------------


def _ready(now: Look, seen: str, kind: str) -> None:
    if now.kind != kind or now.why:
        raise VersionError(now.why or "This project can't do that.")
    if now.seen != seen:
        raise Moved("Something changed since you looked: these are the changes as they are now. Look once more, then try again.")


def _commit(root: Path, files: list[str], title: str, body: str, env: dict) -> None:
    """One commit with these files only; what else is staged stays staged. The project's own hooks run."""
    names = "\0".join(files)
    _git(root, "add", "--pathspec-from-file=-", "--pathspec-file-nul", stdin=names)
    message = f"{title}\n\n{body}".strip()
    r = _run(root, "commit", "--quiet", "--only", "-m", message, "--pathspec-from-file=-", "--pathspec-file-nul", stdin=names, env=env)
    if r.returncode != 0:
        raise GitError(f"Git didn't save the version:\n{said(r)}")


def _titled(title: str) -> str:
    title = " ".join(str(title or "").split())
    if not title:
        raise VersionError("Give it a title: what did you change?")
    return title[:200]


def _named(root: Path) -> bool:
    return bool(os.environ.get("GIT_AUTHOR_EMAIL") or os.environ.get("EMAIL") or _ok(root, "config", "user.email"))


def save(config: Config, files: list[str], seen: str, title: str, body: str = "") -> dict:
    """Save the changes as a version in Git, on the branch that is checked out."""
    root, title = config.root.resolve(), _titled(title)
    now = look(config, files, None)
    _ready(now, seen, "version")
    if not files and not now.also:
        raise VersionError("There is nothing to save: Git has these files already.")
    if not _named(root):
        raise VersionError('Git doesn\'t know your name yet. Give it once, in a terminal: git config --global user.name "Your Name" '
                           "and git config --global user.email you@example.org")
    _commit(root, [*files, *now.also], title, body.strip(), {})
    return {"version": _ok(root, "rev-parse", "--short", "HEAD"), "branch": now.branch}


def propose(config: Config, files: list[str], api: GitHubAPI | None, seen: str, title: str, body: str = "", text: str = "") -> dict:
    """Send the changes to GitHub: added to the open proposal of this branch, or as a new one. `body`: why, for the commit;
    `text`: the pull request's text. Gives {pull, refreshed: whether files on this computer changed}."""
    root, title = config.root.resolve(), _titled(title)
    now = look(config, files, api)
    _ready(now, seen, "propose")
    assert api is not None  # without it, look() says why
    if not files and not now.also and not now.earlier_count:
        raise VersionError("There is nothing to propose: GitHub has these files already.")
    remotes = _remotes(root, config)
    signed = _signed_in(config, api, remotes.url)
    start = _ok(root, "rev-parse", "HEAD")
    pull = now.pull
    if pull and pull["state"] == "merged":
        _back(root, config, remotes, signed)
        pull = None
    refreshed = _ok(root, "rev-parse", "HEAD") != start
    branch, before = now.branch, _ok(root, "symbolic-ref", "--quiet", "--short", "HEAD") or _ok(root, "rev-parse", "HEAD")
    if now.fresh:
        stem = f"{BRANCH_PREFIX}{now.login or 'me'}-{datetime.now(UTC):%Y%m%d%H%M%S}"
        taken = set(_ok(root, "for-each-ref", "--format=%(refname:short)", "refs/heads/").split())
        branch = next(b for b in (stem if n == 1 else f"{stem}-{n}" for n in range(1, 1000)) if b not in taken)  # two within a second
        _git(root, "switch", "--quiet", "--no-track", "-c", branch)
    else:
        refreshed = _catch_up(root, remotes, branch, signed) or refreshed
    if files or now.also:
        try:
            _commit(root, [*files, *now.also], title, body.strip(), _identity(root, config, api))
        except GitError:
            if now.fresh:  # as it was: the new branch has nothing
                _run(root, "switch", "--quiet", *([] if _ok(root, "rev-parse", "--verify", "--quiet", f"refs/heads/{before}") else ["--detach"]), before)
                _run(root, "branch", "--quiet", "-D", branch)
            raise
    kept = "Your changes are saved as a version on this computer, but they are not all on GitHub yet. Try again, now or later."
    try:
        _git(root, "push", "--quiet", "--no-follow-tags", "--set-upstream", remotes.send, f"refs/heads/{branch}:refs/heads/{branch}", env=signed)
        if not pull or pull["state"] != "open":
            made = api.request("POST", "pulls", {"title": title, "body": text or body, "head": f"{remotes.owner}:{branch}", "base": config.github.branch})
            pull = {"number": made["number"], "url": made["html_url"], "title": made["title"], "state": "open"}
    except GitError as e:
        raise Unreachable(f"{kept}\nGit said: {e}") from e
    except (GitHubError, OSError) as e:
        raise Unreachable(f"{kept}\n{e}") from e
    return {"pull": {k: pull[k] for k in ("number", "url", "title", "state")}, "refreshed": refreshed}


def go_on(config: Config, files: list[str], api: GitHubAPI | None, seen: str) -> dict:
    """After a proposal was accepted (or closed): the main branch again, as GitHub has it. Changes that weren't proposed yet
    stay, or Git refuses."""
    now = look(config, files, api)
    _ready(now, seen, "propose")
    assert api is not None
    if not now.pull or now.pull["state"] == "open":
        raise VersionError("There is no finished proposal to go on from.")
    remotes = _remotes(config.root.resolve(), config)
    _back(config.root.resolve(), config, remotes, _signed_in(config, api, remotes.url))
    return {"refreshed": True}


def _back(root: Path, config: Config, remotes: _Remotes, signed: dict) -> None:
    """The main branch as GitHub has it, in one step, so that the files are never older ones in between."""
    main, there = config.github.branch, f"refs/remotes/{remotes.base}/{config.github.branch}"
    _fetch(root, remotes.base, main, signed)
    if _ok(root, "rev-parse", "--verify", "--quiet", f"refs/heads/{main}") and _count(root, f"{there}..refs/heads/{main}"):
        raise VersionError(f"Your branch {main} has versions that GitHub doesn't have, so termloom leaves it alone. Sort that out with Git first.")
    r = _run(root, "switch", "--quiet", "--no-track", "-C", main, there)
    if r.returncode != 0:
        raise VersionError("The accepted version can't be put in place, because a file that you changed since is different there too. "
                           f"Nothing was changed.\nGit said: {said(r)}")
    _run(root, "branch", "--quiet", f"--set-upstream-to={remotes.base}/{main}", main)


def _fetch(root: Path, remote: str, branch: str, signed: dict) -> None:
    r = _run(root, "fetch", "--quiet", "--no-tags", remote, f"+refs/heads/{branch}:refs/remotes/{remote}/{branch}", env=signed)
    if r.returncode != 0:
        raise Unreachable(f"Git couldn't get the latest version from GitHub. Nothing was changed.\nGit said: {said(r)}")


def _catch_up(root: Path, remotes: _Remotes, branch: str, signed: dict) -> bool:
    """Get what others added to this branch on GitHub, such as a reviewer. Whether files changed."""
    r = _run(root, "ls-remote", "--exit-code", "--heads", remotes.send, f"refs/heads/{branch}", env=signed)
    if r.returncode == 2:  # it isn't there yet, or not any more
        return False
    if r.returncode != 0:
        raise Unreachable(f"Git couldn't ask GitHub for your proposal. Nothing was changed.\nGit said: {said(r)}")
    _fetch(root, remotes.send, branch, signed)
    there = f"refs/remotes/{remotes.send}/{branch}"
    if not _count(root, f"HEAD..{there}"):
        return False
    r = _run(root, "merge", "--quiet", "--ff-only", there)
    if r.returncode != 0:
        raise VersionError("Somebody changed this proposal on GitHub too, and Git can't put the two together by itself. Nothing was changed. "
                           f"In a terminal: save your changes with git commit, then git pull.\nGit said: {said(r)}")
    return True


def _identity(root: Path, config: Config, api: GitHubAPI) -> dict:
    """Who made the commit, for somebody who never told Git: their account, with the address GitHub gives that hides theirs."""
    if _named(root):
        return {}
    try:
        me = api.request("GET", "/user")
    except (GitHubError, OSError) as e:
        raise Unreachable(f"GitHub didn't say who you are. Nothing was changed.\n{e}") from e
    host = "github.com" if config.github.hostname == "github.com" else config.github.hostname
    name, email = me.get("name") or me["login"], f"{me['id']}+{me['login']}@users.noreply.{host}"
    return {"GIT_AUTHOR_NAME": name, "GIT_AUTHOR_EMAIL": email, "GIT_COMMITTER_NAME": name, "GIT_COMMITTER_EMAIL": email}
