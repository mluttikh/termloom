"""An in-memory stand-in for the parts of the GitHub REST API that termloom uses."""

import hashlib
import json
import re
from pathlib import PurePosixPath
from urllib.parse import urlparse


def _sha(*parts) -> str:
    return hashlib.sha1(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()


class FakeGitHub:
    def __init__(self, repo="acme/vocab", api="https://api.example"):
        self.repo, self.api = repo, api
        self.blobs: dict[str, bytes] = {}
        self.trees: dict[str, dict[str, str]] = {}  # tree sha -> {path: blob sha} (flattened)
        self.commits: dict[str, dict] = {}
        self.refs: dict[str, str] = {}
        self.comments: dict[int, list[dict]] = {}
        self.labels: set[str] = set()
        self.issue_labels: dict[int, set] = {}
        self.assignees: dict[int, set] = {}
        self.calls: list[tuple[str, str]] = []
        self.longest_list = 100_000  # entries of a tree in one answer; more are cut off
        self.block_ref_updates = False  # simulate a ruleset that forbids updating the branch
        self.before_ref_update = None  # hook to simulate a concurrent publish
        self._next_id = 1
        self.issues: dict[int, dict] = {}
        self._next_issue = 1
        self.pulls: dict[int, dict] = {}
        self.permissions: dict[str, str] = {}  # login -> admin/write/read
        self.dispatches: list[tuple[str, dict]] = []
        self.block_pull_requests = False  # "Allow GitHub Actions to create ... pull requests" is off
        self.reviews: dict[int, list[dict]] = {}  # pull request -> its reviews, oldest first
        self.teams: dict[str, set[str]] = {}  # "org/team" -> logins

    def open_pull(self, title, files=(), created="2026-01-05T09:00:00Z", draft=False, labels=()) -> int:
        """A pull request that is also an issue (its number), as on GitHub."""
        n = self.open_issue("", title, labels, created=created)
        self.issues[n]["pull_request"] = {"url": ""}
        self.pulls[n] = {"number": n, "title": title, "body": "", "state": "open", "draft": draft, "created_at": created,
                         "head": {"ref": f"pr-{n}"}, "base": {"ref": "main"}, "files": list(files),
                         "html_url": f"https://github.example/{self.repo}/pull/{n}"}
        return n

    def review(self, pr: int, login: str, state: str = "APPROVED", commit: str = "") -> None:
        """A review of the pull request as it is now, or as it was at `commit`."""
        head = self.pulls.get(pr, {}).get("head", {}).get("sha", "")
        self.reviews.setdefault(pr, []).append({"user": {"login": login}, "state": state, "commit_id": commit or head})

    def open_issue(self, body, title="", labels=(), user="someone", user_id=0, created="2026-01-05T09:00:00Z") -> int:
        n = self._next_issue
        self._next_issue += 1
        self.issues[n] = {"number": n, "title": title, "body": body, "state": "open", "state_reason": None,
                          "created_at": created,
                          "user": {"login": user, "id": user_id},
                          "html_url": f"https://github.example/{self.repo}/issues/{n}"}
        self.issue_labels[n] = set(labels)
        return n

    def issue(self, n) -> dict:
        return {**self.issues[n], "labels": [{"name": x} for x in sorted(self.issue_labels.get(n, ()))]}

    # transport(method, url, headers, body) -> (status, bytes)
    def __call__(self, method, url, headers, body):
        assert headers["Authorization"].startswith("Bearer ")
        u = urlparse(url)
        path = u.path[len(urlparse(self.api).path):]
        m = re.fullmatch(r"/orgs/([^/]+)/teams/([^/]+)/memberships/([^/]+)", path)
        if m:
            self.calls.append((method, path))
            if m.group(3) in self.teams.get(f"{m.group(1)}/{m.group(2)}", ()):
                return 200, json.dumps({"state": "active", "role": "member"}).encode()
            return 404, b'{"message": "Not Found"}'
        prefix = f"/repos/{self.repo}"
        assert path == prefix or path.startswith(prefix + "/"), path
        route = path[len(prefix) + 1:]
        data = json.loads(body) if body else None
        self.calls.append((method, route))
        status, payload = self.route(method, route, data, u.query)
        return status, json.dumps(payload).encode() if payload is not None else b""

    def blob_sha(self, data: bytes) -> str:
        return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()

    def seed(self, files: dict[str, str], branch="main") -> str:
        """A branch whose last commit holds these files."""
        tree = {}
        for p, text in files.items():
            raw = text.encode()
            tree[p] = self.blob_sha(raw)
            self.blobs[tree[p]] = raw
        tree_sha = _sha(sorted(tree.items()))
        self.trees[tree_sha] = tree
        commit = _sha("seed", tree_sha, len(self.commits))
        self.commits[commit] = {"tree": tree_sha, "parents": [], "message": "start"}
        self.refs[f"heads/{branch}"] = commit
        return commit

    def files(self, branch="gh-pages") -> dict[str, bytes]:
        tree = self.trees[self.commits[self.refs[f"heads/{branch}"]]["tree"]]
        return {p: self.blobs[s] for p, s in tree.items()}

    def route(self, method, route, data, query):
        m = re.fullmatch(r"git/ref/(heads/.+)", route)
        if method == "GET" and m:
            sha = self.refs.get(m.group(1))
            return (200, {"object": {"sha": sha}}) if sha else (404, {"message": "Not Found"})
        m = re.fullmatch(r"git/commits/(\w+)", route)
        if method == "GET" and m:
            return 200, {"sha": m.group(1), "tree": {"sha": self.commits[m.group(1)]["tree"]}}
        m = re.fullmatch(r"git/trees/(\w+)", route)
        if method == "GET" and m:
            files, deep = self.trees[m.group(1)], "recursive=1" in (query or "")
            entries = [{"path": p, "type": "blob", "sha": s, "mode": "100644"} for p, s in files.items() if deep or "/" not in p]
            for d in sorted({d.as_posix() for p in files for d in PurePosixPath(p).parents if d.name and (deep or "/" not in d.as_posix())}):
                inside = {p[len(d) + 1:]: s for p, s in files.items() if p.startswith(d + "/")}
                self.trees[_sha(sorted(inside.items()))] = inside
                entries.append({"path": d, "type": "tree", "sha": _sha(sorted(inside.items())), "mode": "040000"})
            if len(entries) > self.longest_list:
                return 200, {"sha": m.group(1), "tree": entries[:self.longest_list], "truncated": True}
            return 200, {"sha": m.group(1), "tree": entries, "truncated": False}
        if method == "POST" and route == "git/blobs":
            import base64

            raw = base64.b64decode(data["content"])
            sha = self.blob_sha(raw)
            self.blobs[sha] = raw
            return 201, {"sha": sha}
        if method == "POST" and route == "git/trees":
            files = dict(self.trees[data["base_tree"]]) if data.get("base_tree") else {}
            if not data["tree"]:
                return 422, {"message": "Invalid tree info"}
            for e in data["tree"]:
                if "content" in e:
                    raw = e["content"].encode()
                    files[e["path"]] = self.blob_sha(raw)
                    self.blobs[files[e["path"]]] = raw
                elif e["sha"] is None:
                    if e["path"] not in files:
                        return 422, {"message": "path not in tree"}
                    del files[e["path"]]
                elif e["type"] == "tree":
                    files = {p: s for p, s in files.items() if not p.startswith(e["path"] + "/")}
                    files.update({f"{e['path']}/{p}": s for p, s in self.trees[e["sha"]].items()})
                else:
                    if e["sha"] not in self.blobs:
                        return 422, {"message": "tree.sha is not a valid blob"}
                    files[e["path"]] = e["sha"]
            sha = _sha(sorted(files.items()))
            self.trees[sha] = files
            return 201, {"sha": sha}
        if method == "POST" and route == "git/commits":
            assert "author" not in data and "committer" not in data  # so that GitHub signs it
            sha = _sha(data["tree"], data["parents"], data["message"], len(self.commits))
            self.commits[sha] = {"tree": data["tree"], "parents": data["parents"], "message": data["message"]}
            return 201, {"sha": sha}
        m = re.fullmatch(r"git/refs/(heads/.+)", route)
        if method == "PATCH" and m:
            if self.before_ref_update:
                hook, self.before_ref_update = self.before_ref_update, None
                hook()
            if self.block_ref_updates:
                return 422, {"message": "Repository rule violations found"}
            current = self.refs.get(m.group(1))
            if not data.get("force") and current not in self.commits[data["sha"]]["parents"]:
                return 422, {"message": "Update is not a fast forward"}
            self.refs[m.group(1)] = data["sha"]
            return 200, {"object": {"sha": data["sha"]}}
        if method == "POST" and route == "git/refs":
            name = data["ref"][len("refs/"):]
            if name in self.refs:
                return 422, {"message": "Reference already exists"}
            self.refs[name] = data["sha"]
            return 201, {}
        if route == "issues":
            if method == "POST":
                n = self.open_issue(data["body"], data["title"], data.get("labels", ()), user="github-actions[bot]")
                return 201, self.issue(n)
            q = dict(p.split("=", 1) for p in query.split("&")) if query else {}
            want = set(filter(None, q.get("labels", "").split(",")))
            page = int(q.get("page", 1))
            found = [self.issue(n) for n in sorted(self.issues)
                     if want <= self.issue_labels.get(n, set()) and (q.get("state") == "all" or self.issues[n]["state"] == "open")]
            return 200, found[(page - 1) * 100: page * 100]
        m = re.fullmatch(r"issues/(\d+)", route)
        if m and method == "PATCH":
            self.issues[int(m.group(1))].update(data)
            return 200, self.issue(int(m.group(1)))
        m = re.fullmatch(r"issues/(\d+)/comments", route)
        if m:
            n = int(m.group(1))
            if method == "GET":
                page = int(dict(p.split("=") for p in query.split("&")).get("page", 1)) if query else 1
                return 200, self.comments.get(n, [])[(page - 1) * 100: page * 100]
            c = {"id": self._next_id, "body": data["body"]}
            self._next_id += 1
            self.comments.setdefault(n, []).append(c)
            return 201, c
        m = re.fullmatch(r"issues/comments/(\d+)", route)
        if method == "PATCH" and m:
            for cs in self.comments.values():
                for c in cs:
                    if c["id"] == int(m.group(1)):
                        c["body"] = data["body"]
                        return 200, c
            return 404, {"message": "Not Found"}
        if method == "POST" and route == "labels":
            if data["name"] in self.labels:
                return 422, {"message": "Validation Failed"}
            self.labels.add(data["name"])
            return 201, {}
        m = re.fullmatch(r"issues/(\d+)/(labels|assignees)", route)
        if method == "POST" and m:
            n, kind = int(m.group(1)), m.group(2)
            store = self.issue_labels if kind == "labels" else self.assignees
            store.setdefault(n, set()).update(data[kind])
            return 200 if kind == "labels" else 201, {}
        if method == "GET" and route == "":
            return 200, {"full_name": self.repo, "default_branch": "main"}
        m = re.fullmatch(r"issues/(\d+)", route)
        if method == "GET" and m:
            return (200, self.issue(int(m.group(1)))) if int(m.group(1)) in self.issues else (404, {"message": "Not Found"})
        m = re.fullmatch(r"issues/(\d+)/labels/(.+)", route)
        if method == "DELETE" and m:
            from urllib.parse import unquote

            labels, name = self.issue_labels.get(int(m.group(1)), set()), unquote(m.group(2))
            if name not in labels:
                return 404, {"message": "Label does not exist"}
            labels.discard(name)
            return 200, []
        m = re.fullmatch(r"collaborators/([^/]+)/permission", route)
        if method == "GET" and m:
            perm = self.permissions.get(m.group(1), "none")
            return 200, {"permission": perm, "role_name": perm}
        if route == "pulls" and method == "GET":
            from urllib.parse import parse_qs

            q = {k: v[0] for k, v in parse_qs(query).items()}
            owner = self.repo.split("/")[0]
            found = [{**p, "labels": [{"name": x} for x in sorted(self.issue_labels.get(p["number"], ()))]}
                     for p in self.pulls.values() if p["state"] == q.get("state", "open")
                     and (not q.get("head") or q["head"] == f"{owner}:{p['head']['ref']}")]
            return 200, found if int(q.get("page", 1)) == 1 else []
        m = re.fullmatch(r"pulls/(\d+)/files", route)
        if method == "GET" and m:
            page = int(dict(p.split("=") for p in query.split("&")).get("page", 1)) if query else 1
            return 200, [{"filename": f} for f in self.pulls[int(m.group(1))].get("files", [])] if page == 1 else []
        m = re.fullmatch(r"pulls/(\d+)/requested_reviewers", route)
        if method == "POST" and m:
            self.pulls[int(m.group(1))].setdefault("requested", []).append(data)
            return 201, {}
        if route == "pulls" and method == "POST":
            if self.block_pull_requests:
                return 403, {"message": "GitHub Actions is not permitted to create or approve pull requests."}
            if f"heads/{data['head']}" not in self.refs:
                return 422, {"message": "Validation Failed"}
            n = self._next_issue
            self._next_issue += 1
            self.pulls[n] = {"number": n, "title": data["title"], "body": data["body"], "state": "open",
                             "head": {"ref": data["head"]}, "base": {"ref": data["base"]},
                             "html_url": f"https://github.example/{self.repo}/pull/{n}"}
            return 201, self.pulls[n]
        m = re.fullmatch(r"pulls/(\d+)/reviews", route)
        if method == "GET" and m:
            page = int(dict(p.split("=") for p in query.split("&")).get("page", 1)) if query else 1
            return 200, self.reviews.get(int(m.group(1)), []) if page == 1 else []
        m = re.fullmatch(r"pulls/(\d+)", route)
        if method == "GET" and m:
            return 200, self.pulls[int(m.group(1))]
        if method == "PATCH" and m:
            self.pulls[int(m.group(1))].update(data)
            return 200, self.pulls[int(m.group(1))]
        m = re.fullmatch(r"actions/workflows/([^/]+)/dispatches", route)
        if method == "POST" and m:
            self.dispatches.append((m.group(1), data))
            return 204, None
        raise AssertionError(f"unexpected call {method} {route}")
