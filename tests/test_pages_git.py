"""Publishing through GitHub's API, with a real Git repository behind the API: what is on the branch is listed with
Git or through the API, and the branch gets exactly the files it should."""

import base64
import json
import os
import subprocess

import pytest

from termloom.adapters.github_api import GitHubAPI
from termloom.publishing import pages
from termloom.publishing.pages import update_pages, update_pages_api


class GitHub:
    """The part of GitHub's API that publishing uses, on a bare repository; the listing is cut off after `longest`."""

    def __init__(self, folder):
        self.repo, self.longest, self.calls = folder, 100_000, []
        subprocess.run(["git", "init", "-q", "--bare", str(folder)], check=True)
        self.git("config", "uploadpack.allowFilter", "true")
        self.git("config", "core.quotePath", "false")

    def git(self, *args, data=None, index=None):
        env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.org", "GIT_COMMITTER_NAME": "t",
               "GIT_COMMITTER_EMAIL": "t@example.org", "GIT_WORK_TREE": str(self.repo), **({"GIT_INDEX_FILE": str(index)} if index else {})}
        r = subprocess.run(["git", *args], cwd=self.repo, input=data, capture_output=True, env=env)
        assert r.returncode == 0, r.stderr.decode()
        return r.stdout.decode().strip()

    def files(self):
        lines = self.git("ls-tree", "-r", "gh-pages").splitlines()
        return {x.split("\t")[1]: self.git("cat-file", "blob", x.split()[2]) for x in lines}

    def __call__(self, method, url, headers, body):
        route = url.split("/repos/acme/vocab/")[1]
        data = json.loads(body) if body else {}
        self.calls.append((method, route))
        if method == "GET" and route.startswith("git/ref/"):
            sha = self.git("for-each-ref", "--format=%(objectname)", "refs/heads/gh-pages")
            return (200, json.dumps({"object": {"sha": sha}}).encode()) if sha else (404, b"{}")
        if method == "GET" and route.startswith("git/commits/"):
            return 200, json.dumps({"tree": {"sha": self.git("rev-parse", route.split("/")[-1] + "^{tree}")}}).encode()
        if method == "GET":
            sha, _, deep = route.split("/")[-1].partition("?")
            rows = [x.split(None, 3) for x in self.git("ls-tree", *(["-r", "-t"] if deep else []), sha).splitlines()]
            tree = [{"mode": a, "type": b, "sha": c, "path": d} for a, b, c, d in rows]
            return 200, json.dumps({"tree": tree[:self.longest], "truncated": len(tree) > self.longest}).encode()
        if route == "git/blobs":
            return 201, json.dumps({"sha": self.git("hash-object", "-w", "--stdin", data=base64.b64decode(data["content"]))}).encode()
        if route == "git/trees":
            index = self.repo / "scratch-index"
            index.unlink(missing_ok=True)
            self.git("read-tree", *([data["base_tree"]] if data.get("base_tree") else ["--empty"]), index=index)
            lines = []
            for e in data["tree"]:
                if e["type"] == "tree":
                    self.git("rm", "-r", "-q", "--cached", "--ignore-unmatch", e["path"], index=index) if data.get("base_tree") else None
                    self.git("read-tree", f"--prefix={e['path']}/", e["sha"], index=index)
                    continue
                sha = self.git("hash-object", "-w", "--stdin", data=e["content"].encode()) if "content" in e else e["sha"]
                lines.append(f"{e['mode'] if sha else 0} {sha or '0' * 40}\t{e['path']}\0")
            self.git("update-index", "-z", "--index-info", data="".join(lines).encode(), index=index)
            return 201, json.dumps({"sha": self.git("write-tree", index=index)}).encode()
        if route == "git/commits":
            return 201, json.dumps({"sha": self.git("commit-tree", data["tree"], "-m", data["message"], *(x for p in data["parents"] for x in ("-p", p)))}).encode()
        self.git("update-ref", "refs/heads/gh-pages", data["sha"])
        return 200, b"{}"


@pytest.fixture
def github(tmp_path):
    return GitHub(tmp_path / "remote.git")


def site(tmp_path, name, files):
    for rel, text in files.items():
        f = tmp_path / name / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(text if isinstance(text, bytes) else text.encode())
    return tmp_path / name


@pytest.mark.parametrize("how", ["git", "api", "a git that fails"])
def test_the_branch_gets_exactly_the_files(github, tmp_path, how, capsys):
    url = {"git": f"file://{github.repo}", "api": "", "a git that fails": f"file://{tmp_path}/nowhere.git"}[how]
    api = GitHubAPI("https://api.example", "secret-token", "acme/vocab", github, retry_delays=())
    if how == "git":
        github.longest = 1  # what the API would list isn't used

    def publish(name, files, path=""):
        return update_pages_api(api, site(tmp_path, name, files) if files else None, path, git_url=url)

    terms = {f"c/{x}.html": x for x in ("pallet", "Überblick", "parcel")}
    assert publish("a", {"index.html": "A", "old/x.html": "x", **terms})
    assert publish("p1", {"index.html": "P", "c/pallet.html": "pallet", "img.txt": "new"}, "preview/pr-1")
    assert publish("p2", {"index.html": "P2"}, "preview/pr-2")
    assert publish("b", {"index.html": "B", **terms, "c/crate.html": "crate"})
    want = {".nojekyll": "", "index.html": "B", **terms, "c/crate.html": "crate", "preview/pr-1/index.html": "P",
            "preview/pr-1/c/pallet.html": "pallet", "preview/pr-1/img.txt": "new", "preview/pr-2/index.html": "P2"}
    assert github.files() == want
    assert not publish("b", {"index.html": "B"})  # nothing changed
    assert publish("p1b", {"index.html": "P"}, "preview/pr-1")  # fewer files than before
    assert publish("", None, "preview/pr-2")
    assert [p for p in github.files() if "preview" in p] == ["preview/pr-1/index.html"]
    assert publish("", None, "preview/pr-1") and not publish("", None, "preview/pr-1")
    assert not [p for p in github.files() if "preview" in p]
    listed = [r for m, r in github.calls if m == "GET" and r.startswith("git/trees/")]
    said = capsys.readouterr().err
    assert (listed == []) == (how == "git") and ("couldn't list" in said) == (how == "a git that fails")
    assert "secret-token" not in said


def test_both_ways_of_publishing_give_the_same_branch(github, tmp_path):
    api = GitHubAPI("https://api.example", "t", "acme/vocab", github, retry_delays=())
    other = tmp_path / "other.git"
    subprocess.run(["git", "init", "-q", "--bare", str(other)], check=True)
    work = tmp_path / "work"
    subprocess.run(["git", "init", "-q", str(work)], check=True)
    for name, files, path in (("a", {"index.html": "A", "x.bin": b"\xff\x00"}, ""), ("p", {"index.html": "P"}, "preview/pr-1"),
                              ("b", {"index.html": "B", "c/t.html": "t"}, "")):
        folder = site(tmp_path, name, files)
        update_pages_api(api, folder, path, git_url=f"file://{github.repo}")
        update_pages(work, folder, path, remote=str(other))
    tree = lambda repo: subprocess.run(["git", "rev-parse", "gh-pages^{tree}"], cwd=repo, capture_output=True, text=True, check=True).stdout  # noqa: E731
    assert tree(github.repo) == tree(other)
    assert pages.BATCH_KNOWN > pages.BATCH_FILES
