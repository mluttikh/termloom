"""What does publishing a big vocabulary take? Makes a synthetic project (as bench_build.py), builds its website and a
pull request's preview, and publishes them with termloom's own code to a GitHub that only counts: files, megabytes
and requests. It fails when publishing needs more than GitHub allows (budgets below).

    python scripts/bench_publish.py          # 5,000 terms, 2,000 classes, 1,000 properties
    python scripts/bench_publish.py small    # or large, huge
"""

import base64
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

from bench_build import build as build_site
from bench_build import make_project

from termloom.adapters.github_api import GitHubError
from termloom.publishing.pages import SITE_LIMIT, _blob_sha, update_pages_api

# GitHub's limits: about 500 requests an hour that make something (docs.github.com, "Rate limits for the REST API"),
# and 1 GB for a published website. The website must fit with room for previews; a preview must stay small.
FIRST_WRITES, EDIT_WRITES, PREVIEW_WRITES = 250, 20, 40
PREVIEW_SHARE = 0.4  # of the website's bytes, at most


class Counting:
    """Keeps the branch as {path: SHA} and counts the requests; as little of GitHub as publishing needs."""

    token = ""

    def __init__(self):
        self.trees, self.head, self.next, self.writes, self.sent = {"": {}}, "", "", 0, 0

    def request(self, method, path, data: dict = {}, **_):  # noqa: B006 (only read)
        if method == "GET":
            return self.read(path)
        self.writes += 1
        if path == "git/blobs":
            raw = base64.b64decode(data["content"])
            self.sent += len(raw)
            return {"sha": _blob_sha(raw)}
        if path == "git/trees":
            files = dict(self.trees[data.get("base_tree") or ""])
            for e in data["tree"]:
                if e["type"] == "tree":
                    files = {p: s for p, s in files.items() if not p.startswith(e["path"] + "/")}
                    files.update({f"{e['path']}/{p}": s for p, s in self.trees[e["sha"]].items()})
                elif "content" in e:
                    raw = e["content"].encode()
                    self.sent += len(raw)
                    files[e["path"]] = _blob_sha(raw)
                elif e["sha"]:
                    files[e["path"]] = e["sha"]
                else:
                    del files[e["path"]]
            return self.keep(files)
        if path == "git/commits":
            self.next = data["tree"]
            return {"sha": "commit"}
        self.head = self.next
        return {}

    def keep(self, files):
        key = f"tree{len(self.trees)}"
        self.trees[key] = files
        return {"sha": key}

    def read(self, path):
        if "git/ref/" in path:
            if not self.head:
                raise GitHubError(404, "Not Found")
            return {"object": {"sha": "commit"}}
        if "git/commits/" in path:
            return {"tree": {"sha": self.head}}
        sha, _, deep = path.split("/")[-1].partition("?")
        files = self.trees[sha]
        if deep:
            return {"tree": [{"path": p, "mode": "100644", "type": "blob", "sha": s} for p, s in files.items()]}
        folders = {}
        for p, s in files.items():
            top, _, rest = p.partition("/")
            if rest:
                folders.setdefault(top, {})[rest] = s
        return {"tree": [{"path": p, "mode": "100644", "type": "blob", "sha": s} for p, s in files.items() if "/" not in p]
                + [{"path": d, "mode": "040000", "type": "tree", **self.keep(inside)} for d, inside in folders.items()]}


def size(site: Path) -> tuple[int, int]:
    sizes = [f.stat().st_size for f in site.rglob("*") if f.is_file()]
    return len(sizes), sum(sizes)


def main() -> int:
    which = sys.argv[1] if len(sys.argv) > 1 else "medium"
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / "project"
        folder.mkdir()
        make_project(folder, which)
        config = folder / "ontology.yaml"  # a repository, so that previews have a website to link to
        config.write_text(config.read_text(encoding="utf-8") + "github:\n  repo: acme/vocabulary\n", encoding="utf-8")

        def git(*args):
            subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.org", *args], cwd=folder, check=True,
                           capture_output=True)

        def edit(word):
            term = folder / "vocab" / "m" / "t42.ttl"
            term.write_text(term.read_text(encoding="utf-8").replace('skos:definition "', f'skos:definition "{word} ', 1), encoding="utf-8")

        git("init", "-q", "-b", "main")
        git("add", "-A")
        git("commit", "-qm", "start")
        github, site, preview, problems = Counting(), Path(tmp) / "site", Path(tmp) / "preview", []
        print(f"{which}: {sum(1 for _ in folder.rglob('*.ttl')):,} files with terms, classes and properties")

        def publish(what, out, path, budget):
            github.writes = github.sent = 0
            update_pages_api(github, out, path)
            files, total = size(out)
            print(f"{what:<24}{files:>8,} files {total / 1e6:>8,.1f} MB {github.writes:>6} requests that write {github.sent / 1e6:>8,.1f} MB sent")
            if github.writes > budget:
                problems.append(f"{what}: {github.writes} requests, the budget is {budget}")
            return total

        build_site(folder)
        whole = publish("the first time", site, "", FIRST_WRITES)
        edit("Changed.")
        git("commit", "-qam", "change")
        build_site(folder)
        publish("one definition changed", site, "", EDIT_WRITES)
        edit("Proposed.")
        build_site(folder, "--out", str(preview), "--preview-base", "main", "--preview-number", "1")
        part = publish("a preview of a change", preview, "preview/pr-1", PREVIEW_WRITES)
        top = Counter()
        for f in site.rglob("*"):
            if f.is_file():
                top[f.relative_to(site).parts[0]] += f.stat().st_size
        print("largest: " + ", ".join(f"{name} {n / 1e6:,.0f} MB" for name, n in top.most_common(5)))
        room = (SITE_LIMIT - whole) // part if whole < SITE_LIMIT else 0
        print(f"GitHub Pages publishes 1 GB: room for {room} previews beside the website")
        if part > PREVIEW_SHARE * whole:
            problems.append(f"a preview is {part / whole:.0%} of the website, the budget is {PREVIEW_SHARE:.0%}")
    for p in problems:
        print(f"TOO MUCH: {p}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
