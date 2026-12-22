"""Publish the website to the gh-pages branch: the official site at the root and previews of
pull requests under preview/pr-<number>/, without the two overwriting each other.

Every publish replaces the branch with a single fresh commit (no history, so the branch stays
small) and pushes with --force-with-lease, so a concurrent publish is never lost: the push that
loses the race fetches the new state and tries again.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from .config import Config

BRANCH = "gh-pages"
PREVIEW_DIR = "preview"
BOT = ["-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com"]


SITE_LIMIT = 1_000_000_000  # bytes: GitHub Pages publishes no more, the website and its previews together
NEAR = 0.6  # of the limit: time to say so


def size_note(site: Path) -> str:
    """What to say about the size of a built website, when it gets near what GitHub Pages publishes ("": nothing)."""
    sizes = [f.stat().st_size for f in site.rglob("*") if f.is_file()]
    if sum(sizes) < NEAR * SITE_LIMIT:
        return ""
    return (f"The website has {len(sizes):,} files and {sum(sizes) / 1e6:,.0f} MB. GitHub Pages publishes at most "
            f"{SITE_LIMIT / 1e6:,.0f} MB, with the previews of pull requests.")


class PagesError(RuntimeError):
    pass


def public_url(config: Config) -> str:
    """Address of the published site: site.url or, on github.com, the usual GitHub Pages address.

    Elsewhere (Enterprise Server, ghe.com, or privately published sites, which get a random
    address) the address can't be guessed: `termloom setup-github` stores it in site.url."""
    if config.site_url:
        return config.site_url.rstrip("/") + "/"
    if config.github.enabled and config.github.hostname == "github.com":
        owner, name = config.github.repo.split("/", 1)
        host = f"{owner.lower()}.github.io"
        return f"https://{host}/" if name.lower() == host else f"https://{host}/{name}/"
    return ""


def preview_path(number: str | int) -> str:
    return f"{PREVIEW_DIR}/pr-{number}"


def _git(cwd: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess:
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)
    if check and r.returncode != 0:
        raise PagesError(f"git {' '.join(args)} failed: {r.stderr.strip()}")
    return r


def _remote_head(repo: Path, remote: str) -> str:
    """Current commit of the remote gh-pages branch, or "" if it doesn't exist yet."""
    r = _git(repo, "ls-remote", "--heads", remote, BRANCH)
    return r.stdout.split()[0] if r.stdout.strip() else ""


def _apply(tree: Path, site: Path | None, path: str) -> None:
    if path:
        target = tree / path
        if target.exists():
            shutil.rmtree(target)
        if site is not None:
            shutil.copytree(site, target)
    elif site is not None:  # update_pages refuses to remove the whole website
        # Replace the official site, keep the previews.
        for child in tree.iterdir():
            if child.name in (".git", PREVIEW_DIR):
                continue
            shutil.rmtree(child) if child.is_dir() else child.unlink()
        for child in site.iterdir():
            dest = tree / child.name
            shutil.copytree(child, dest) if child.is_dir() else shutil.copy2(child, dest)
    (tree / ".nojekyll").touch()  # serve files as they are, without Jekyll


def update_pages(repo: Path, site: Path | None, path: str = "", message: str = "Publish website",
                 remote: str = "origin", attempts: int = 5) -> bool:
    """Put `site` at `path` on the gh-pages branch (path "" = the official site at the root; site
    None = remove `path`). Returns False if nothing changed. The repository's own working tree,
    index and branches are not touched."""
    path = path.strip("/")
    if site is None and path in ("", PREVIEW_DIR):
        raise PagesError("Refusing to remove the whole website.")
    for attempt in range(1, attempts + 1):
        head = _remote_head(repo, remote)
        with tempfile.TemporaryDirectory(prefix="termloom-pages-") as tmp:
            tree = Path(tmp) / "tree"
            tree.mkdir()
            env = {**os.environ, "GIT_INDEX_FILE": str(Path(tmp) / "index"), "GIT_WORK_TREE": str(tree)}

            def git(*args: str, env=env) -> str:
                r = subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True, env=env)
                if r.returncode != 0:
                    raise PagesError(f"git {' '.join(args)} failed: {r.stderr.strip()}")
                return r.stdout.strip()

            if head:
                _git(repo, "fetch", "--quiet", "--depth", "1", remote, f"+refs/heads/{BRANCH}:refs/termloom/pages")
                git("read-tree", "refs/termloom/pages")
                git("checkout-index", "--all", "--force")
            _apply(tree, site, path)
            git("add", "--all", "--force", ".")
            new_tree = git("write-tree")
            if head and new_tree == git("rev-parse", "refs/termloom/pages^{tree}"):
                return False
            commit = git(*BOT, "commit-tree", new_tree, "-m", message)
            pushed = _git(repo, "push", "--quiet", f"--force-with-lease=refs/heads/{BRANCH}:{head}", remote,
                          f"{commit}:refs/heads/{BRANCH}", check=False)
            if pushed.returncode == 0:
                return True
            if attempt == attempts:
                raise PagesError(f"Could not push to {BRANCH}: {pushed.stderr.strip()}")
    return False


# -- publishing through the GitHub API ----------------------------------------------------------
# Commits created through the API with the workflow's token are signed by GitHub, and the branch
# only moves forward (no force push). This satisfies the rulesets companies commonly apply to all
# branches: "block force pushes", "require signed commits" and "require linear history".

BATCH_FILES = 300  # files sent with their text in one request
BATCH_KNOWN = 1000  # files GitHub already has, named by their SHA
BATCH_BYTES = 4_000_000
TREE, BLOB = "040000", "100644"
Entry = tuple[str, str]  # (mode, SHA) of a file or a folder


def _blob_sha(data: bytes) -> str:
    import hashlib

    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def _local_files(site: Path) -> dict[str, bytes]:
    return {f.relative_to(site).as_posix(): f.read_bytes() for f in sorted(site.rglob("*")) if f.is_file()}


class _GitListing:
    """What is on the branch, read with Git: its folders and names without the files' contents, in one go however
    many there are. In a repository of its own, so nothing changes in the project's."""

    def __init__(self, url: str, token: str, folder: str):
        import base64

        login = base64.b64encode(f"x-access-token:{token}".encode()).decode()
        self.folder = folder  # the token goes through the environment: a command's arguments can be seen by others
        self.env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_COUNT": "1",
                    "GIT_CONFIG_KEY_0": f"http.{url}.extraHeader", "GIT_CONFIG_VALUE_0": f"Authorization: Basic {login}"}
        self._run("init", "--quiet", "--bare", ".")
        self._run("fetch", "--quiet", "--depth", "1", "--filter=blob:none", url, f"refs/heads/{BRANCH}")
        self.head = self._run("rev-parse", "FETCH_HEAD").strip()
        self.root = self._run("rev-parse", "FETCH_HEAD^{tree}").strip()
        self.known = {sha for _, sha in self._ls(self.root, "-r").values()}

    def _run(self, *args: str) -> str:
        r = subprocess.run(["git", *args], cwd=self.folder, capture_output=True, env=self.env, timeout=600)
        if r.returncode != 0:
            raise OSError(r.stderr.decode(errors="replace").strip())
        return os.fsdecode(r.stdout)

    def _ls(self, sha: str, *args: str) -> dict[str, Entry]:
        out = {}
        for line in filter(None, self._run("ls-tree", "-z", *args, sha).split("\0")):
            meta, path = line.split("\t", 1)
            mode, _, found = meta.split()
            out[path] = (mode, found)
        return out

    def entries(self, sha: str) -> dict[str, Entry]:
        return self._ls(sha)

    def files(self, sha: str) -> dict[str, str]:
        return {path: found for path, (_, found) in self._ls(sha, "-r").items()}


class _ApiListing:
    """The same through the API, where Git can't be used. GitHub cuts off a long list, so then folder by folder."""

    def __init__(self, api, head: str):
        self.api, self.head = api, head
        self.root = api.request("GET", f"git/commits/{head}")["tree"]["sha"]
        self.known: set[str] = set()

    def entries(self, sha: str) -> dict[str, Entry]:
        tree = self.api.request("GET", f"git/trees/{sha}")
        if tree.get("truncated"):
            raise PagesError(f"A folder on the {BRANCH} branch has too many files to list through GitHub's API, and "
                             "listing it with Git didn't work.")
        return {e["path"]: (e["mode"], e["sha"]) for e in tree["tree"]}

    def files(self, sha: str) -> dict[str, str]:
        tree = self.api.request("GET", f"git/trees/{sha}?recursive=1")
        if not tree.get("truncated"):
            return {e["path"]: e["sha"] for e in tree["tree"] if e["type"] == "blob"}
        return _all_files(self, self.entries(sha))


def _all_files(listing, entries: dict[str, Entry]) -> dict[str, str]:
    """The files (path -> SHA) of a folder's `entries`, those in its folders too."""
    out = {}
    for name, (mode, sha) in entries.items():
        if mode == TREE:
            out.update({f"{name}/{p}": s for p, s in listing.files(sha).items()})
        else:
            out[name] = sha
    return out


def _listing(api, head: str, git_url: str, folder: str):
    if git_url:
        try:
            return _GitListing(git_url, api.token, folder)
        except (OSError, subprocess.SubprocessError) as e:  # no Git, a proxy that stops it, ...
            print(f"Note: couldn't list the {BRANCH} branch with Git ({e}); using GitHub's API.", file=sys.stderr)
    return _ApiListing(api, head)


def _send(api, entries: list[dict], base: str | None) -> str | None:
    """A tree of `entries` on top of the tree `base`, in as many requests as it takes; its SHA."""
    from .github_api import GitHubError

    def post(batch: list[dict], base: str | None) -> str:
        try:
            return api.request("POST", "git/trees", {"tree": batch, **({"base_tree": base} if base else {})})["sha"]
        except (GitHubError, OSError) as e:  # too much for GitHub in one go: in halves
            if len(batch) < 50 or getattr(e, "status", 502) not in (413, 500, 502, 503, 504):
                raise
            half = len(batch) // 2
            return post(batch[half:], post(batch[:half], base))

    batch, full, size = [], 0.0, 0
    for i, entry in enumerate(entries):
        batch.append(entry)
        full += 1 / BATCH_FILES if "content" in entry else 1 / BATCH_KNOWN
        size += len(entry.get("content") or "")
        if full >= 1 - 1e-9 or size >= BATCH_BYTES or i == len(entries) - 1:
            base = post(batch, base)
            batch, full, size = [], 0.0, 0
    return base


def _put(api, new: dict[str, bytes], current: dict[str, str], known: set[str], base: str | None,
         keep: dict[str, Entry]) -> str | None:
    """The tree of the files `new`, where `current` are there now (in the tree `base`); None when they are the same.
    `known`: SHAs of contents GitHub has already. `keep`: the folders in `base` that stay as they are."""
    shas = {p: _blob_sha(data) for p, data in new.items()}
    changed = [p for p in new if current.get(p) != shas[p]]
    removed = [p for p in current if p not in new]
    if not changed and not removed:
        return None
    afresh = base is None or len(new) < len(changed) + len(removed)  # less to say than what goes
    entries = [{"path": p, "mode": BLOB, "type": "blob", "sha": None} for p in removed] if not afresh else [
        {"path": p, "mode": mode, "type": "tree", "sha": sha} for p, (mode, sha) in keep.items()]
    known = known | set(current.values())
    for p in new if afresh else changed:
        entry = {"path": p, "mode": BLOB, "type": "blob"}
        if shas[p] in known:
            entry["sha"] = shas[p]
        else:
            try:
                entry["content"] = new[p].decode("utf-8")
            except UnicodeDecodeError:  # binary file: upload it as a blob first
                import base64

                entry["sha"] = api.request("POST", "git/blobs", {"content": base64.b64encode(new[p]).decode(),
                                                                 "encoding": "base64"})["sha"]
        entries.append(entry)
    return _send(api, entries, None if afresh else base)


def _new_root(api, there, new: dict[str, bytes], path: str) -> str | None:
    """The branch's new tree, with the files `new` in the folder `path` ("": the website, which leaves the previews
    alone); None when nothing changes. `there`: what is on the branch now, if anything."""
    levels = [there.entries(there.root) if there else {}]  # the folders from the root to the one `path` is in
    known = there.known if there else set()
    if not path:
        keep = {n: e for n, e in levels[0].items() if n == PREVIEW_DIR}
        current = _all_files(there, {n: e for n, e in levels[0].items() if n not in keep})
        return _put(api, new, current, known, there.root if there else None, keep)
    *parents, name = path.split("/")
    for folder in parents:
        found = levels[-1].get(folder)
        levels.append(there.entries(found[1]) if found else {})
    old = levels[-1].get(name)
    sha = None
    if new:
        sha = _put(api, new, there.files(old[1]) if old else {}, known, old[1] if old else None, {})
    if sha is None and (new or not old):
        return None
    # Each folder above it again, up to the root, with the new one in it or without the removed one.
    for i in range(len(levels) - 1, -1, -1):
        entries = {n: e for n, e in levels[i].items() if n != name}
        if sha:
            entries[name] = (TREE, sha)
        said = [{"path": n, "mode": mode, "type": "tree" if mode == TREE else "blob", "sha": s} for n, (mode, s) in entries.items()]
        if i == 0 and ".nojekyll" not in entries:
            said.append({"path": ".nojekyll", "mode": BLOB, "type": "blob", "content": ""})
        sha = _send(api, said, None) if said else None
        name = parents[i - 1] if i else ""
    return sha


def update_pages_api(api, site: Path | None, path: str = "", message: str = "Publish website",
                     attempts: int = 5, git_url: str = "") -> bool:
    """Same as update_pages, but through the GitHub REST API (see above). `git_url`: the repository's address for
    Git, to list what is on the branch (GitHub's API cuts off a list of more than 7 MB, some 30,000 files)."""
    from .github_api import GitHubError

    path = path.strip("/")
    if site is None and path in ("", PREVIEW_DIR):
        raise PagesError("Refusing to remove the whole website.")
    ref = f"heads/{BRANCH}"
    new = _local_files(site) if site is not None else {}
    if not path:
        new.setdefault(".nojekyll", b"")  # serve files as they are, without Jekyll
    for attempt in range(1, attempts + 1):
        try:
            head = api.request("GET", f"git/ref/{ref}")["object"]["sha"]
        except GitHubError as e:
            if e.status != 404:
                raise
            head = ""
        with tempfile.TemporaryDirectory(prefix="termloom-pages-") as tmp:
            there = _listing(api, head, git_url, tmp) if head else None
            if there:
                head = there.head
            tree = _new_root(api, there, new, path)
        if tree is None:
            return False
        commit = api.request("POST", "git/commits",
                             {"message": message, "tree": tree, "parents": [head] if head else []})["sha"]
        try:
            if head:
                api.request("PATCH", f"git/refs/{ref}", {"sha": commit, "force": False})
            else:
                api.request("POST", "git/refs", {"ref": f"refs/{ref}", "sha": commit})
            return True
        except GitHubError as e:
            # 422: someone else updated the branch meanwhile (not a fast-forward); try again.
            # Anything else, e.g. a ruleset that blocks the update, is reported.
            if e.status != 422 or attempt == attempts:
                raise PagesError(f"Could not update {BRANCH}: {e}. If a ruleset protects all branches, "
                                 f"exclude {BRANCH} from it or set site.publishing to 'actions'.") from e
    return False
