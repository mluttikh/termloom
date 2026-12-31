"""The editor on GitHub, in a browser: what people do there, against a GitHub that is in memory.

    uv run --group screens python scripts/github_check.py            # CI runs it on every push
    uv run --group screens python scripts/github_check.py --shots /tmp/gh   # and keep a picture of each step

The demo's website is built and served, and every request the editor makes to GitHub is answered by the
tests' FakeGitHub. A contributor signs in, edits a term and a class, saves and submits; a steward finds the proposal in
the Inbox, reviews it and approves. In a laptop window and a narrow one. Each screen on the way is checked
as scripts/screens.py checks pages (text out of its box, text too faint, controls without a name), and a
script error, a message that something failed or a request the fake doesn't know stops the run.
"""

from __future__ import annotations

import argparse
import base64
import functools
import json
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import screens

ROOT = screens.ROOT
sys.path.insert(0, str(ROOT / "tests"))
from fake_github import FakeGitHub, _sha  # noqa: E402

REPO = "mluttikh/acme-logistics-demo"
API = "https://api.github.com"
OLD_DATE = "2026-12-01T10:00:00Z"


class BrowserGitHub(FakeGitHub):
    """FakeGitHub with what the editor in a browser asks besides: who is signed in, files, branches compared,
    history, and commits made through GraphQL. `login` is who the next requests come from."""

    def __init__(self):
        super().__init__(repo=REPO, api=API)
        self.login = "contributor"

    def answer(self, method: str, url: str, body: str | None) -> tuple[int, object]:
        u = urlparse(url)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        data: dict = json.loads(body) if body else {}
        if u.path == "/user":
            return 200, {"login": self.login, "id": 7}
        if u.path == "/graphql":
            return self.graphql(data["variables"]["input"])
        prefix = f"/repos/{self.repo}"
        assert u.path == prefix or u.path.startswith(prefix + "/"), u.path
        route = u.path[len(prefix) + 1:]
        if route == "":
            return 200, {"full_name": self.repo, "default_branch": "main", "permissions": {"push": True}}
        if route.startswith("contents/"):
            tree = self.tree_at(q["ref"])
            path = unquote(route[len("contents/"):])
            if path not in tree:
                return 404, {"message": "Not Found"}
            raw = self.blobs[tree[path]]
            return 200, {"sha": tree[path], "size": len(raw), "content": base64.b64encode(raw).decode()}
        if route.startswith("git/matching-refs/"):
            start = unquote(route[len("git/matching-refs/"):])
            return 200, [{"ref": f"refs/{r}", "object": {"sha": s}} for r, s in self.refs.items() if r.startswith(start)]
        if route.startswith("git/ref/"):
            route = "git/ref/" + unquote(route[len("git/ref/"):])
        if route.startswith("compare/"):
            base, head = unquote(route[len("compare/"):]).split("...")
            return 200, self.compare(base, head)
        if route == "commits":
            return 200, [{"sha": "0" * 40, "html_url": f"https://github.com/{self.repo}/commit/0",
                          "author": {"login": "mluttikh"},
                          "commit": {"message": "The Acme Logistics vocabulary", "author": {"date": OLD_DATE}}}]
        if route.endswith("/check-runs"):
            return 200, {"check_runs": [{"status": "completed", "conclusion": "success"}]}
        if method == "GET" and route.startswith("pulls/") and route.count("/") == 1:
            p = self.pulls[int(route.split("/")[1])]
            return 200, {**self.shown(p), "mergeable": True, "merged": False}
        if route == "pulls" and method == "GET":
            found = [self.shown(p) for p in self.pulls.values() if p["state"] == q.get("state", "open")
                     and (not q.get("head") or q["head"].split(":", 1)[1] == p["head"]["ref"])]
            return 200, found if int(q.get("page", 1)) == 1 else []
        if route == "pulls" and method == "POST":
            status, pull = self.route(method, route, data, u.query)
            pull.update(user={"login": self.login}, created_at=OLD_DATE, draft=False,
                        labels=[], requested_reviewers=[])
            return status, self.shown(pull)
        if route.startswith("pulls/") and route.endswith("/files"):
            p = self.pulls[int(route.split("/")[1])]
            return 200, self.compare("main", p["head"]["ref"])["files"] if int(q.get("page", 1)) == 1 else []
        if route.startswith("pulls/") and route.endswith("/reviews") and method == "POST":
            n = int(route.split("/")[1])
            self.reviews.setdefault(n, []).append({"user": {"login": self.login}, "body": data.get("body", ""),
                                                   "commit_id": self.shown(self.pulls[n])["head"]["sha"],
                                                   "state": {"APPROVE": "APPROVED", "REQUEST_CHANGES": "CHANGES_REQUESTED"}
                                                   .get(data["event"], "COMMENTED"), "submitted_at": OLD_DATE})
            return 200, {}
        return self.route(method, route, data, u.query)

    def shown(self, p: dict) -> dict:
        ref = p["head"]["ref"]
        repo = {"full_name": self.repo}
        return {**p, "head": {"ref": ref, "sha": self.refs[f"heads/{ref}"], "repo": repo},
                "base": {"ref": "main", "sha": self.refs["heads/main"], "repo": repo}}

    def tree_at(self, ref: str) -> dict[str, str]:
        commit = self.refs.get(f"heads/{ref}", ref)
        return self.trees[self.commits[commit]["tree"]]

    def compare(self, base: str, head: str) -> dict:
        start = self.refs.get(f"heads/{base}", base)
        was, now = self.tree_at(base), self.tree_at(head)
        files = [{"filename": p, "status": "added" if p not in was else "removed" if p not in now else "modified"}
                 for p in sorted({*was, *now}) if was.get(p) != now.get(p)]
        commits, sha = [], self.refs.get(f"heads/{head}", head)
        while sha and sha != start:
            commits.append({"sha": sha})
            sha = (self.commits[sha]["parents"] or [None])[0]
        return {"files": files, "commits": commits, "merge_base_commit": {"sha": start}}

    def graphql(self, new: dict) -> tuple[int, object]:
        branch = f"heads/{new['branch']['branchName']}"
        head = self.refs[branch]
        if head != new["expectedHeadOid"]:
            return 200, {"errors": [{"message": "expected head did not match"}]}
        tree = dict(self.trees[self.commits[head]["tree"]])
        for add in new["fileChanges"]["additions"]:
            raw = base64.b64decode(add["contents"])
            tree[add["path"]] = self.blob_sha(raw)
            self.blobs[tree[add["path"]]] = raw
        for gone in new["fileChanges"]["deletions"]:
            tree.pop(gone["path"], None)
        tree_sha = _sha(sorted(tree.items()))
        self.trees[tree_sha] = tree
        sha = _sha([tree_sha, head, new["message"], len(self.commits)])
        self.commits[sha] = {"tree": tree_sha, "parents": [head], "message": new["message"]["headline"]}
        self.refs[branch] = sha
        return 200, {"data": {"createCommitOnBranch": {"commit": {"oid": sha}}}}


# A row of tabs that cuts its last one off (it hides what doesn't fit, so the overflow check can't see it).
CUT_TABS_JS = """() => [...document.querySelectorAll('.ed-tabs')].filter((t) => t.clientWidth && t.scrollWidth > t.clientWidth + 1)
  .map((t) => `tabs cut off: "${t.textContent}" needs ${t.scrollWidth}px, has ${t.clientWidth}px`)"""


class Run:
    """One window on the website's editor, with GitHub faked; `seen` checks the screen it is on."""

    def __init__(self, browser, site: str, gh: BrowserGitHub, width: int, shots: Path | None):
        self.gh, self.width, self.shots, self.site = gh, width, shots, site
        self.problems: list[str] = []
        self.errors: list[str] = []
        self.step = 0
        self.context = browser.new_context(viewport={"width": width, "height": 800}, reduced_motion="reduce", locale="en-GB")
        self.context.route(f"{API}/**", self.fulfil)
        self.page = self.context.new_page()
        self.page.set_default_timeout(20000)
        self.page.on("pageerror", lambda e: self.errors.append(str(e).splitlines()[0][:200]))

    def fulfil(self, route, request):
        headers = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if request.method == "OPTIONS":
            route.fulfill(status=204, headers=headers)
            return
        try:
            status, payload = self.gh.answer(request.method, request.url, request.post_data)
        except Exception as err:  # a request the fake doesn't know: said at the end of the step
            self.errors.append(f"{request.method} {request.url.removeprefix(API)}: {err!r}"[:300])
            status, payload = 500, {"message": "not faked"}
        route.fulfill(status=status, headers=headers, content_type="application/json",
                      body="" if payload is None else json.dumps(payload))

    def open(self, address: str = ""):
        self.page.goto(f"{self.site}edit/{address}")
        self.page.wait_for_selector("#ed-content > *:not(.muted)")

    def sign_in(self, login: str, address: str = ""):
        self.gh.login = login
        self.page.goto(f"{self.site}edit/index.html")  # the tab that went to sign in is the one that takes the token
        self.page.evaluate("sessionStorage.setItem('termloom-editor-back', '')")
        self.page.goto("about:blank")
        self.open(f"#token={login}")
        if address:
            self.go(address)

    def go(self, address: str):
        self.page.evaluate("(h) => { location.hash = h; }", address)
        screens.settle(self.page)

    def seen(self, what: str):
        screens.settle(self.page)
        self.step += 1
        at = f"{what} ({self.width}px)"
        if self.shots:
            self.page.screenshot(path=str(self.shots / f"{self.width}-{self.step:02}-{what.replace(' ', '-')}.png"))
        for js, say in ((screens.OVERFLOW_JS, ""), (screens.CONTRAST_JS, "too faint: "), (screens.NAMES_JS, "no name: ")):
            self.problems += [f"{at}: {say}{p}" for p in self.page.evaluate(js)]
        self.problems += [f"{at}: {t}" for t in self.page.evaluate(CUT_TABS_JS)]
        self.problems += [f"{at}: {e}" for e in self.errors]
        self.problems += [f"{at}: it says: {e}" for e in self.page.locator(".ed-notice.error:visible").all_inner_texts()]
        self.errors.clear()

    def expect(self, selector: str, text: str = ""):
        target = self.page.locator(selector, has_text=text) if text else self.page.locator(selector)
        target.first.wait_for()


def propose(gh: BrowserGitHub, login: str, title: str, change) -> tuple[int, str]:
    """A pull request made outside the editor: `change` takes the files' texts and gives those that change."""
    ref = f"proposal-{len(gh.pulls) + 1}"
    gh.refs[f"heads/{ref}"] = gh.refs["heads/main"]
    files = change({path: gh.blobs[sha].decode() for path, sha in gh.tree_at("main").items()})
    adds = [{"path": p, "contents": base64.b64encode(t.encode()).decode()} for p, t in files.items()]
    gh.graphql({"branch": {"branchName": ref}, "expectedHeadOid": gh.refs[f"heads/{ref}"], "message": {"headline": title},
                "fileChanges": {"additions": adds, "deletions": []}})
    gh.login = login
    pull = gh.answer("POST", f"{API}/repos/{gh.repo}/pulls", json.dumps({"title": title, "body": "", "head": ref, "base": "main"}))[1]
    assert isinstance(pull, dict)
    return pull["number"], ref


def rules_proposal(files: dict[str, str]) -> dict[str, str]:
    """Pallet gets a rule and another name, its term is a draft again, and the classes may overlap from now on."""
    pallet, term, rules = "vocab/shipping/_ontology/Pallet.ttl", "vocab/shipping/pallet.ttl", "vocab/shipping/_ontology.ttl"
    assert "AllDisjointClasses" in files[rules] and "admsstatus:Completed" in files[term]
    rule = "[ a owl:Restriction ; owl:onProperty acmeo:containsUnit ; owl:maxCardinality 4 ]"
    return {pallet: files[pallet] + f"\nacmeo:Pallet rdfs:subClassOf {rule} .\n",
            term: files[term].replace("admsstatus:Completed", "admsstatus:UnderDevelopment") + '\nacme:pallet skos:altLabel "platform"@en .\n',
            rules: files[rules][:files[rules].index("_:b0")]}


def journey(run: Run) -> None:
    page, gh = run.page, run.gh
    gh.login = "contributor"
    run.open("#token=mallory")  # a link that somebody else made
    run.expect(".ed-signin", "not started in this tab")
    assert not page.evaluate("sessionStorage.getItem('termloom-editor-token')")
    run.go("new=&name=Yard%20slot&definition=&near=https%3A%2F%2Fexample.org%2Facme%2Fdef%2Fpallet")  # as varda's editor asks
    run.go("signin")
    page.locator("#ed-token").fill("github_pat_x")
    page.get_by_role("button", name="Check and sign in").click()
    run.expect(".ed-form [name=labels-en]")
    assert page.locator(".ed-form [name=labels-en]").input_value() == "Yard slot", "the page of before the sign-in is lost"
    run.seen("signed in on a new term")
    page.evaluate("sessionStorage.clear()")

    run.sign_in("contributor")
    run.expect("h1", "Workspace")
    run.expect(".ed-inbox-section")
    run.seen("signed in")

    run.go("term=pallet&edit")
    definition = page.locator(".ed-form textarea").first
    definition.fill("A flat frame that goods are stacked on, to move them together by forklift.")
    run.seen("editing")
    page.get_by_role("button", name="Save", exact=True).click()
    run.expect("#ed-sb-where", "Draft")
    run.seen("saved")
    branch = next(r for r in gh.refs if r.startswith("heads/edit/contributor-"))
    assert b"by forklift" in gh.blobs[gh.trees[gh.commits[gh.refs[branch]]["tree"]]["vocab/shipping/pallet.ttl"]]

    run.go("class=Party&edit")
    page.get_by_role("button", name="Another field…").click()  # an empty field is under Add
    page.get_by_role("button", name="Comment").click()
    page.locator(".ed-form textarea[name=comments-en]").fill("Someone who takes part in moving goods, such as a shipper.")
    page.get_by_role("button", name="Save", exact=True).click()
    run.expect("#ed-toast", 'Saved "Party".')
    run.seen("a class saved")
    tree = gh.trees[gh.commits[gh.refs[branch]]["tree"]]
    assert any(b"takes part in moving goods" in gh.blobs[tree[path]] for path in tree if path.endswith(".ttl"))

    run.go("term=parcel&edit")  # renamed: the old name stays as another name, unless the box is cleared
    assert not page.locator(".ed-old-name").is_visible(), "the box is there before the name is changed"
    page.locator(".ed-form [name=labels-en]").fill("Small parcel")
    run.expect(".ed-old-name", "Keep “Parcel” as another name")
    run.seen("renaming")
    page.get_by_role("button", name="Save", exact=True).click()
    run.expect("#ed-toast", 'Saved "Small parcel".')
    parcel = gh.blobs[gh.trees[gh.commits[gh.refs[branch]]["tree"]]["vocab/shipping/parcel.ttl"]]
    assert b'skos:prefLabel "Small parcel"@en' in parcel and b'"Parcel"@en' in parcel, parcel.decode()

    page.locator("#ed-changes").click()
    run.expect("dialog[open]")
    run.seen("your changes")
    page.locator("dialog[open] .ed-btn.primary").last.click()
    run.expect("#ed-sb-where", "In review")
    run.seen("submitted")
    assert gh.pulls, "no pull request was opened"
    number = max(gh.pulls)
    page.keyboard.press("Escape")

    run.go("term=pallet&read")
    run.expect(".ed-page")
    run.seen("reading the changed term")

    run.sign_in("mluttikh")  # the module's steward
    run.expect(".ed-inbox-decide .ed-inbox-item")
    run.seen("the steward's inbox")
    page.locator(".ed-inbox-decide .ed-inbox-open").first.click()
    run.expect("#ed-content h1")
    run.expect("#ed-content", "to move them together")
    run.seen("reviewing")
    page.get_by_role("button", name="Approve").first.click()
    page.wait_for_timeout(500)
    if page.locator("dialog[open]").count():
        run.seen("approving")
        page.locator("dialog[open] .ed-btn.primary").last.click()
    page.wait_for_timeout(1000)
    run.seen("approved")
    assert [r["state"] for r in gh.reviews.get(number, [])] == ["APPROVED"], gh.reviews
    run.go("workspace")
    run.expect(".ed-inbox-decide", "Nothing waits for your decision.")  # approved: no longer yours to decide
    run.seen("the inbox after approving")

    # Someone else's proposal: a rule left out is really out, and what is major says so.
    number, ref = propose(gh, "contributor", "Pallets hold at most four units", rules_proposal)
    run.sign_in("mluttikh", f"review={number}")
    run.expect(".ed-review-major", "major")
    run.expect(".ed-review-entity h3", "never overlap")
    run.expect(".ed-change", "Status: approved → draft")
    row = page.locator(".ed-change", has_text="contains unit: at most 4")
    assert row.locator(".badge.major").count() == 1, "a rule isn't marked major"
    assert not page.locator(".ed-change", has_text="platform").locator(".badge.major").count(), "another name is marked major"
    run.seen("reviewing rules")
    row.get_by_role("button", name="Leave out").click()
    row.locator(".ed-reason").fill("Some hold more")
    run.seen("leaving a rule out")
    page.get_by_role("button", name="Take them out and approve the rest").click()
    run.expect("#ed-toast", "Approved.")
    tree = gh.tree_at(ref)
    pallet = gh.blobs[tree["vocab/shipping/_ontology/Pallet.ttl"]].decode()
    assert "maxCardinality" not in pallet and "acmeo:Pallet" in pallet, pallet
    assert "platform" in gh.blobs[tree["vocab/shipping/pallet.ttl"]].decode()
    [review] = gh.reviews[number]
    assert review["state"] == "APPROVED" and "at most 4 (Some hold more)" in review["body"], review
    assert not page.locator(".ed-change", has_text="contains unit: at most 4").count(), "the rule is still in the proposal"
    run.expect(".ed-effects", "Container and Pallet may overlap now")
    run.seen("approved without the rule")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--shots", type=Path, help="keep a picture of each step in this folder")
    args = ap.parse_args()
    from playwright.sync_api import sync_playwright

    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    problems: list[str] = []
    with sync_playwright() as p, tempfile.TemporaryDirectory(prefix="termloom-github-") as tmp:
        where = Path(tmp)
        project = screens.project_copy(where)
        screens.run([*screens.termloom(), "build", "--out", str(where / "site")], project)
        names = subprocess.run(["git", "ls-files"], cwd=project, capture_output=True, text=True, check=True).stdout.split("\n")
        files = {n: (project / n).read_text(encoding="utf-8") for n in names if n.endswith((".ttl", ".yaml", ".yml", ".md"))}
        from termloom.apps.editing import Server

        server = Server(("127.0.0.1", 0), functools.partial(screens._Quiet, directory=str(where / "site")))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        site = f"http://127.0.0.1:{server.server_address[1]}/"
        browser = screens.browser(p)
        try:
            for width in (screens.WINDOW["width"], 700):
                gh = BrowserGitHub()
                gh.seed(files)
                run = Run(browser, site, gh, width, args.shots.resolve() if args.shots else None)
                print(f"On GitHub, {width}px")
                try:
                    journey(run)
                except Exception as err:
                    said = str(err).strip().splitlines()
                    problems.append(f"after step {run.step} ({width}px): {type(err).__name__}: " + " | ".join(said[:6]))
                    problems += [f"  {e}" for e in run.errors]
                    if run.shots:
                        run.page.screenshot(path=str(run.shots / f"{width}-failed.png"))
                problems += run.problems
                run.context.close()
        finally:
            browser.close()
            server.shutdown()
    if problems:
        print(f"\n{len(problems)} problem{'s' if len(problems) != 1 else ''}:")
        for line in problems:
            print("  " + line)
        return 1
    print("The editor on GitHub does what it should, and every screen on the way passes the checks.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
