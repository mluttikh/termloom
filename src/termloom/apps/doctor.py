"""``termloom doctor``: check a repository's GitHub settings against what termloom needs, and explain
in plain words what to change or whom to ask. Works on github.com, ghe.com and Enterprise Server.

Checks that need rights the caller doesn't have are reported as skipped, with what to ask for.
"""

from __future__ import annotations

import json
import subprocess
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from rdflib.namespace import SKOS

from ..adapters.github_api import GitHubAPI, GitHubError, login  # noqa: F401  (login: used by the CLI)
from ..files.config import Config, public_url
from .scaffold import PARTS, part_of

OK, INFO, WARN, FAIL, SKIP = "ok", "info", "warn", "fail", "skip"
SYMBOLS = {OK: "✓", INFO: "i", WARN: "!", FAIL: "✗", SKIP: "–"}
FEEDBACK_LABELS = ["feedback", "comment", "change", "new-term", "accepted", "review"]
WORKFLOWS = {
    "ontology-checks.yml": "Ontology checks",
    "publish-site.yml": "Publish website",
    "pr-preview.yml": "Preview",
    "feedback-triage.yml": "Feedback triage",
    "review-campaigns.yml": "Review campaigns",
    "accept-suggestion.yml": "Accept suggestion",
    "notify-senders.yml": "Notify senders",
    "release.yml": "Release",
    "steward-approval.yml": "Steward approval",
    "waiting.yml": "Waiting",
    "data.yml": "Data",
    "ai-suggestions.yml": "AI suggestions",
    "reasoner.yml": "Reasoner",
}
# Branch rules and what they mean for publishing to gh-pages with signed, forward-only API commits.
RULES_FINE = {
    "non_fast_forward": "blocks force pushes",
    "required_signatures": "requires signed commits",
    "required_linear_history": "requires linear history",
    "deletion": "blocks deleting the branch",
}
RULES_BLOCKING = {
    "pull_request": "requires a pull request for every change",
    "update": "restricts who may update the branch",
    "required_status_checks": "requires status checks to pass first",
    "required_deployments": "requires a deployment to succeed first",
    "merge_queue": "requires a merge queue",
    "workflows": "requires other workflows to pass first",
}
RULES_MAYBE = {
    "commit_message_pattern": "restricts commit messages",
    "commit_author_email_pattern": "restricts commit author e-mail addresses",
    "committer_email_pattern": "restricts committer e-mail addresses",
    "file_path_restriction": "restricts which files may be changed",
    "file_extension_restriction": "restricts file types",
    "max_file_size": "limits file sizes",
    "max_file_path_length": "limits file path lengths",
}

# http(method, url, headers) -> (status, headers, body); replaceable in tests
Http = Callable[[str, str, dict], tuple[int, dict, bytes]]


def _http(method: str, url: str, headers: dict) -> tuple[int, dict, bytes]:
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    opener = urllib.request.build_opener(NoRedirect)
    req = urllib.request.Request(url, method=method, headers={"User-Agent": "termloom-doctor", **headers})
    try:
        with opener.open(req, timeout=20) as r:
            return r.status, dict(r.headers), r.read(2000)
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers or {}), e.read(2000) if e.fp else b""


@dataclass
class Check:
    area: str
    status: str
    message: str
    fix: str = ""
    admin: bool = False  # the fix needs the GitHub administrators


class Doctor:
    def __init__(self, config: Config, api: GitHubAPI | None, http: Http = _http):
        self.cfg, self.api, self.http = config, api, http
        self.checks: list[Check] = []
        self.variables: dict[str, str] = {}
        self.is_admin = False

    def add(self, area, status, message, fix="", admin=False):
        self.checks.append(Check(area, status, message, fix, admin))

    def get(self, path: str):
        """GET from the API; returns (status, payload). 404/403 are answers, not errors."""
        assert self.api is not None  # run() asks GitHub nothing without it
        try:
            return 200, self.api.request("GET", path)
        except GitHubError as e:
            return e.status, str(e)

    # -- the checks -------------------------------------------------------------------------
    def run(self) -> list[Check]:
        self.check_settings()
        self.check_version()
        self.check_obsidian()
        self.check_term_rules()
        self.check_data()
        if self.api is None or not self.cfg.github.enabled:
            return self.checks
        if not self.check_repository():
            return self.checks
        self.check_labels()
        self.check_pages()
        if self.cfg.site_publishing == "branch":
            self.check_branch_rules()
        self.check_editor_branches()
        self.check_steward_approval()
        self.check_actions()
        self.check_runs()
        self.check_website()
        self.check_bot()
        return self.checks

    def check_settings(self):
        cfg, area = self.cfg, "Settings"
        if not cfg.github.enabled:
            self.add(area, FAIL, "github.repo is not set in ontology.yaml.", "Set it to owner/name of the repository.")
            return
        self.add(area, OK, f"Repository {cfg.github.repo} on {cfg.github.hostname}; publishing: {cfg.site_publishing}.")
        if not public_url(cfg):
            self.add(area, WARN, "site.url is empty, so links to the website can't be made.",
                     "Run 'termloom github setup'; it stores the site's address in ontology.yaml.")
        top = _repo_top(cfg.root)
        missing: dict[str, list[str]] = {}  # by the optional part that they belong to; "": every project has them
        for w in WORKFLOWS:
            if not (top / ".github" / "workflows" / w).exists():
                missing.setdefault(part_of(f".github/workflows/{w}"), []).append(w)
        for part, names in missing.items():
            if not part:
                self.add(area, WARN, f"Workflow files missing: {', '.join(names)}.",
                         "Copy them from a new project ('termloom init') into .github/workflows/.")
            elif PARTS[part].on(cfg):
                self.add(area, WARN, f"ontology.yaml switches on {PARTS[part].about}, but the workflow for it is missing: {', '.join(names)}.",
                         f"Run 'termloom upgrade --add {part}'.")
        if self.api is None:
            self.add("GitHub", SKIP, "Not checked: no GitHub login found.",
                     f"Log in with 'gh auth login --hostname {cfg.github.hostname}', or set GITHUB_TOKEN.")

    def check_obsidian(self):
        """An Obsidian vault in the project: what Obsidian keeps for one person (open tabs, the layout) and the term
        cards (termloom convert to obsidian) stay out of Git."""
        cfg = self.cfg
        art = cfg.root / cfg.articles_path if cfg.articles_path else None
        if not any(p is not None and (p / ".obsidian").is_dir() for p in (cfg.root, art)):
            return
        from ..publishing.vault import CARDS, IGNORED

        ignore = cfg.root / ".gitignore"  # where termloom convert to obsidian writes them (its patterns start at the project)
        have = {x.strip() for x in ignore.read_text(encoding="utf-8").splitlines()} if ignore.is_file() else set()
        want = [*IGNORED, *([f"/{cfg.articles_path.strip('/')}/{CARDS}/"] if art and (art / CARDS).is_dir() else [])]
        missing = [w for w in want if w not in have]
        if missing:
            self.add("Settings", WARN, "The project is an Obsidian vault, but Git doesn't ignore " + ", ".join(missing) + ".",
                     "Run 'termloom convert to obsidian', which adds them to .gitignore, or add them yourself.")
        else:
            self.add("Settings", OK, "Obsidian: its files for one person and the term cards are left out of Git.")

    def check_term_rules(self):
        """The rules for terms in shapes/ (term_rules): a project made before termloom 0.6 has one rule for "a
        definition" and "one per language", an error, and none for scope notes. Offered once: the split."""
        from ..files.project import load_project
        from ..model.term_rules import concept_shapes, term_rules

        try:
            shapes = load_project(self.cfg).shapes
        except Exception:  # noqa: BLE001 - unreadable files are validate's to report
            return
        if len(shapes) == 0:
            return
        both = [s for s in concept_shapes(shapes) if s["path"] == str(SKOS.definition) and s["min"] and s["unique"]
                and s["severity"] == "error" and not s["off"]]
        scope = term_rules(shapes)["scopeNotes"]["declared"]
        if not both and scope:
            return
        what = []
        if both:
            what.append("a second definition in a language is an error, in the same rule as a missing one")
        if not scope:
            what.append("the shapes say nothing about scope notes, so termloom's built-in rule warns about a second one")
        self.add("Settings", INFO, "Rules for terms in shapes/: " + "; ".join(what) + ".",
                 "To make a second definition a warning, so that an import can be tidied up in the editor, and to say how "
                 "many scope notes in your own rules, use the shapes in 'Rules for terms': "
                 "https://mluttikh.github.io/termloom/guides/stewards/rules-for-terms/#the-rules-of-a-new-project. "
                 "Nothing changes until you do.")

    def check_version(self):
        """The workflows build the website and its editor, so they should install the termloom people use here:
        with an older one the site keeps its old pages and pictures. And an older `termloom check --fix` would put what it
        doesn't know (usage rules and experts, since 0.2) in another place, and back again."""
        import re

        from ..files.project import iter_ttl_files
        from . import upgrade

        try:
            plan = upgrade.plan(self.cfg)
        except upgrade.UpgradeError as exc:
            self.add("Settings", WARN, str(exc))
            return
        fix = ("Run 'termloom upgrade': it shows what it would change, and asks first. If the repository variable TERMLOOM_SPEC "
               "is set, it decides instead: change that one on GitHub.")
        behind = upgrade.behind(plan)
        uses = next((f for f in iter_ttl_files(self.cfg.root)
                     if re.search(r"cmns-av:usageNote|AnnotationVocabulary/usageNote|dcat:contactPoint",
                                  f.read_text(encoding="utf-8"))), None) if "0.1" in behind else None
        if uses:
            self.add("Settings", WARN, f"The files have usage rules or experts (such as {self.cfg.rel(uses)}), which "
                     "termloom 0.2 brought, but the workflows install termloom 0.1: its `termloom check --fix` "
                     "would move those lines, and back again with a newer termloom.", fix)
        elif behind:
            self.add("Settings", WARN, f"You use termloom {upgrade.__version__} here, but the workflows on GitHub install "
                     f"termloom {', '.join(behind)}: the website and its editor stay as they were in that version.", fix)
        elif old := [c.name for c in plan.changes if c.kind not in ("version", "added", "owners")]:
            self.add("Settings", INFO, f"{len(old)} file{'s' if len(old) > 1 else ''} that termloom made {'are' if len(old) > 1 else 'is'} "
                     f"from an older version: {', '.join(old)}.", "Run 'termloom upgrade': it shows what is new, and asks first.")
        elif new := [c.name for c in plan.changes if c.kind == "added" and not part_of(c.name)]:
            self.add("Settings", INFO, f"termloom {upgrade.__version__} has {len(new)} file{'s' if len(new) > 1 else ''} that this project "
                     f"doesn't have yet: {', '.join(new)}.", "Run 'termloom upgrade': it shows what is new, and asks first.")
        if any(c.kind == "owners" for c in plan.changes):
            self.add("Settings", WARN, ".github/CODEOWNERS doesn't match the modules and stewards in ontology.yaml, so GitHub asks the "
                     "wrong people to review, and the checks of a pull request fail.", "Run 'termloom github owners'.")

    def check_data(self):
        """A term is only known to be in use when the manifest that says so is pulled."""
        from ..model import data

        for source in self.cfg.data:
            fix = f"Run 'termloom data pull {source.name}', and commit the file."
            try:
                (found,) = data.pull(self.cfg, source.name, write=False)
            except data.DataError as exc:
                self.add("Data", WARN, f"Can't see whether {source.name} has something newer: {exc}.")
                continue
            if found.behind:
                self.add("Data", WARN, f"{source.name}: {found.behind}. The checks don't know what it uses now.", fix)
            else:
                self.add("Data", OK, f"{source.name}: {found.new} is pinned, and there is nothing newer.")

    def check_repository(self) -> bool:
        area = "Repository"
        status, repo = self.get("")
        if status != 200:
            if "IP allow list" in str(repo):
                self.add(area, FAIL, "GitHub refused the request because of the organisation's IP allow list.",
                         "Run this from a network on the allow list (e.g. the company network or VPN).", admin=True)
            else:
                self.add(area, FAIL, f"Can't open {self.cfg.github.repo} on {self.cfg.github.hostname} ({repo}).",
                         "Check github.repo and github.host, and that your login can read the repository. "
                         "With single sign-on, authorise your token for the organisation.")
            return False
        perms = repo.get("permissions") or {}
        self.is_admin = bool(perms.get("admin"))
        self.add(area, OK, f"Found {repo.get('full_name')} ({repo.get('visibility', 'private' if repo.get('private') else 'public')}).")
        from ..files.source_files import read_sources

        kept = [s["key"] for s in read_sources(self.cfg.root) if s["data"].get("access", "public") != "public"]
        if kept and repo.get("private") is False:
            self.add(area, WARN, f"The repository is public, and {len(kept)} of its sources {'is' if len(kept) == 1 else 'are'} internal or "
                     f"restricted ({', '.join(kept[:5])}{', ...' if len(kept) > 5 else ''}). The website doesn't show where they are, but "
                     "everybody can read their files in sources/.",
                     "Take addresses and other things that others may not know out of those files, or make the repository private.")
        if not repo.get("has_issues", True):
            self.add(area, FAIL, "Issues are switched off, so feedback can't be collected.",
                     "Repository Settings → General → Features → Issues.")
        if repo.get("default_branch") and repo["default_branch"] != self.cfg.github.branch:
            self.add(area, WARN, f"The default branch is '{repo['default_branch']}', but ontology.yaml says "
                     f"'{self.cfg.github.branch}'.", "Set github.branch, and the branch in the workflows, to match.")
        if not self.is_admin:
            self.add(area, INFO, "You don't have admin rights on this repository, so some settings can't be read; "
                     "those checks are marked as skipped.")
        return True

    def check_labels(self):
        area = "Labels"
        assert self.api is not None  # as in get
        try:
            names = {label["name"] for label in self.api.paginate("labels")}
        except GitHubError as e:
            self.add(area, SKIP, f"Could not read labels ({e}).")
            return
        missing = [n for n in FEEDBACK_LABELS if n not in names]
        if missing:
            self.add(area, FAIL, f"Missing labels: {', '.join(missing)}. GitHub silently drops labels that don't "
                     "exist, and triage only handles issues labelled 'feedback'.", "Run 'termloom github setup'.")
        else:
            self.add(area, OK, "The feedback labels exist.")

    def check_pages(self):
        area, cfg = "GitHub Pages", self.cfg
        status, pages = self.get("pages")
        if status == 404:
            self.add(area, FAIL, "GitHub Pages is not set up for this repository.",
                     "Run 'termloom github setup'. If that fails, Pages may not be allowed for the organisation.",
                     admin=False)
            return
        if status != 200:
            self.add(area, SKIP, f"Could not read the Pages settings ({pages}).")
            return
        want = ("legacy", "gh-pages") if cfg.site_publishing == "branch" else ("workflow", None)
        source = (pages.get("source") or {}).get("branch")
        if pages.get("build_type") != want[0] or (want[1] and source != want[1]):
            how = "the gh-pages branch" if want[1] else "GitHub Actions"
            self.add(area, FAIL, f"Pages is not published from {how}, as site.publishing: {cfg.site_publishing} needs.",
                     "Run 'termloom github setup'.")
        else:
            self.add(area, OK, f"Published from {'the gh-pages branch' if want[1] else 'GitHub Actions'}.")
        url = (pages.get("html_url") or "").rstrip("/") + "/"
        if url != "/" and url != public_url(cfg):
            self.add(area, WARN, f"The site is at {url}, but site.url says '{cfg.site_url or '(empty)'}'.",
                     "Run 'termloom github setup', or correct site.url.")
        if pages.get("public") is False:
            self.add(area, INFO, "The site is published privately: only people who can read the repository can open "
                     "it (with an internal repository: everyone in the enterprise).")
        if cfg.site_publishing == "branch":
            if self.get("branches/gh-pages")[0] == 404:
                self.add(area, INFO, "The gh-pages branch doesn't exist yet; the first publish creates it.")

    def check_branch_rules(self):
        area = "Branch rules"
        status, rules = self.get("rules/branches/gh-pages")
        if status != 200:
            self.add(area, SKIP, f"Could not read the rules for gh-pages ({rules}).")
            rules = []
        names: dict = {}

        def where(rule) -> str:
            rid = rule.get("ruleset_id")
            if rid not in names:
                s, rs = self.get(f"rulesets/{rid}")
                names[rid] = rs.get("name") if s == 200 and isinstance(rs, dict) else None
            kind = "organisation" if rule.get("ruleset_source_type") == "Organization" else "repository"
            name = names[rid]
            return f"{kind} ruleset '{name}'" if name else f"{kind} ruleset {rid}"

        exists = self.get("branches/gh-pages")[0] == 200
        blocking, unknown = False, status != 200
        for rule in rules:
            kind = rule.get("type")
            if kind in RULES_FINE:
                self.add(area, OK, f"{where(rule)} {RULES_FINE[kind]}: fine, termloom's commits are signed and "
                         "only move the branch forward.")
            elif kind == "creation":
                if exists:
                    self.add(area, OK, f"{where(rule)} blocks creating branches; gh-pages exists already.")
                else:
                    blocking = True
                    self.add(area, FAIL, f"{where(rule)} blocks creating branches, and gh-pages doesn't exist yet.",
                             "Ask for gh-pages to be created, or excluded from this ruleset.", admin=True)
            elif kind in RULES_BLOCKING:
                blocking = True
                self.add(area, FAIL, f"{where(rule)} {RULES_BLOCKING[kind]} on gh-pages, so the website can't be "
                         "published there (unless GitHub Actions may bypass it).",
                         "Ask for gh-pages to be excluded from this ruleset, or set site.publishing: actions "
                         "(no previews) and run 'termloom github setup'.", admin=True)
            elif kind in RULES_MAYBE:
                self.add(area, WARN, f"{where(rule)} {RULES_MAYBE[kind]} on gh-pages; this may refuse the website's "
                         "commits (made by GitHub Actions, with messages like 'Publish website').",
                         "If publishing fails, ask for gh-pages to be excluded from this ruleset.", admin=True)
            elif kind:
                self.add(area, INFO, f"{where(rule)} has rule '{kind}' on gh-pages.")
        if exists:
            status, protection = self.get("branches/gh-pages/protection")
            if status == 200 and (protection.get("required_pull_request_reviews") or protection.get("restrictions")
                                  or protection.get("required_status_checks")):
                blocking = True
                self.add(area, FAIL, "Classic branch protection on gh-pages requires reviews, checks or restricts "
                         "pushes, so the website can't be published there.",
                         "Remove that protection from gh-pages (Settings → Branches).", admin=not self.is_admin)
            elif status == 403:
                unknown = True
                self.add(area, SKIP, "Could not read classic branch protection (needs admin rights).")
        if not blocking and not unknown:
            self.add(area, OK, "Nothing stops the workflows from publishing to gh-pages.")

    def check_editor_branches(self):
        """The website's editor saves to branches edit/<user>-<time>; rules on all branches apply to them too."""
        area = "Editor"
        status, rules = self.get("rules/branches/edit%2Fprobe")
        if status != 200:
            self.add(area, SKIP, f"Could not read the rules for the editor's branches ({rules}).")
            return
        blocking = {"pull_request": "requires a pull request for every change", "update": "restricts who may update branches",
                    "creation": "blocks creating branches", "required_status_checks": "requires status checks first",
                    "merge_queue": "requires a merge queue"}
        found = [f"a ruleset {blocking[r.get('type')]}" for r in rules if r.get("type") in blocking]
        if found:
            self.add(area, WARN, f"On the editor's branches (edit/...), {'; '.join(sorted(set(found)))}, so saving from "
                     "the website's editor will fail.", "Ask for edit/** to be excluded from that ruleset. "
                     "'termloom edit' on a computer is not affected.", admin=True)
        else:
            self.add(area, OK, "The website's editor can save to its own branches (edit/...).")

    def check_steward_approval(self):
        """With stewards, the main branch should require the 'Steward approval' check (termloom ci route)."""
        area = "Steward approval"
        stewards = [m for m in self.cfg.modules if m.steward]
        if not stewards:
            self.add(area, INFO, "No module has a steward, so every change needs only the repository's own approvals.",
                     "Set modules[].steward in ontology.yaml to have major changes approved by a module's steward.")
            return
        strict = self.cfg.review.steward_approval
        if strict == "advisory":
            self.add(area, INFO, "The check says who should approve a major change, and never fails "
                     "(review.steward_approval: advisory).")
            return
        status, rules = self.get(f"rules/branches/{self.cfg.github.branch}")
        if status != 200:
            self.add(area, SKIP, f"Could not read the rules for {self.cfg.github.branch} ({rules}).")
            return
        required = {c.get("context") for r in rules if r.get("type") == "required_status_checks"
                    for c in (r.get("parameters") or {}).get("required_status_checks", [])}
        # Nobody can approve their own change, so with one person the check would block their major changes.
        status, people = self.get("collaborators?permission=push&per_page=100")
        alone = [p["login"] for p in people if p.get("type") != "Bot"] if status == 200 else []
        if strict == "others" and len(alone) == 1:  # unless they pass as the steward and maintainer of everything
            named = {n.strip().lstrip("@").casefold() for n in (*(m.steward for m in stewards), self.cfg.review.escalate_to)}
            if named - {""} == {alone[0].casefold()}:
                alone = []
        if len(alone) == 1 and "Steward approval" in required:
            self.add(area, WARN, f"Only @{alone[0]} can change this repository, and 'Steward approval' is required: "
                     "nobody can approve their major changes.", "Give someone else write access, or set "
                     "review.steward_approval to 'others' in ontology.yaml, with them as every module's steward: then "
                     "their own changes pass.", admin=not self.is_admin)
        elif len(alone) == 1:
            self.add(area, INFO, f"Only @{alone[0]} can change this repository, so requiring 'Steward approval' would "
                     "block their own major changes. The check still says which changes are major.",
                     "Require it once someone else has write access, or set review.steward_approval to 'others' in "
                     "ontology.yaml, with them as every module's steward: then their own changes pass.")
        elif "Steward approval" in required:
            self.add(area, OK, f"Major changes need the steward's approval before they reach {self.cfg.github.branch}.")
        else:
            self.add(area, WARN, f"Major changes can reach {self.cfg.github.branch} without the steward's approval: the "
                     "'Steward approval' check isn't required.", "Repository Settings → Rules → Rulesets: require the "
                     f"status check 'Steward approval' on {self.cfg.github.branch}.", admin=not self.is_admin)

    def check_actions(self):
        area = "GitHub Actions"
        status, perms = self.get("actions/permissions")
        if status == 200:
            if not perms.get("enabled", True):
                self.add(area, FAIL, "GitHub Actions is switched off for this repository.",
                         "Repository Settings → Actions → General.", admin=not self.is_admin)
            allowed = perms.get("allowed_actions")
            if allowed == "local_only":
                self.add(area, FAIL, "Only actions from inside the organisation may run, but the workflows use GitHub's "
                         "own actions (actions/checkout, actions/setup-python).",
                         "Ask to also allow actions created by GitHub.", admin=True)
            elif allowed == "selected":
                s, sel = self.get("actions/permissions/selected-actions")
                patterns = (sel.get("patterns_allowed") or []) if s == 200 else []
                if s == 200 and not sel.get("github_owned_allowed") and not any(p.startswith("actions/") for p in patterns):
                    self.add(area, FAIL, "The organisation's list of allowed actions doesn't include GitHub's own actions.",
                             "Ask to allow actions created by GitHub (or actions/checkout, actions/setup-python, "
                             "actions/upload-pages-artifact and actions/deploy-pages).", admin=True)
                else:
                    self.add(area, OK, "GitHub's own actions are allowed.")
            else:
                self.add(area, OK, "Actions is on and GitHub's own actions are allowed.")
        else:
            self.add(area, SKIP, "Could not read the Actions policy (needs admin rights). The workflows need GitHub's "
                     "own actions to be allowed.")

        s, wf = self.get("actions/permissions/workflow")
        if s == 200 and wf.get("can_approve_pull_request_reviews"):
            self.add(area, OK, "Workflows may open pull requests, so accepted suggestions become pull requests.")
        elif s == 200:
            self.add(area, WARN, "Workflows may not open pull requests. Accepting a suggestion (label 'accepted') then "
                     "posts a link on the issue to open the pull request by hand, instead of opening it.",
                     "Settings → Actions → General → Workflow permissions → 'Allow GitHub Actions to create and approve "
                     "pull requests' (if it is greyed out, the organisation has switched it off).",
                     admin=not self.is_admin)
        for path in ("actions/variables", "actions/organization-variables"):
            s, data = self.get(f"{path}?per_page=30")
            if s == 200:
                for v in data.get("variables", []):
                    self.variables.setdefault(v["name"], v.get("value", ""))
        mine = {k: v for k, v in self.variables.items() if k.startswith("TERMLOOM_") or k == "PIP_INDEX_URL"}
        if mine:
            self.add(area, INFO, "Variables: " + ", ".join(f"{k}={v}" for k, v in sorted(mine.items())) + ".")
        runs_on = mine.get("TERMLOOM_RUNS_ON")
        if runs_on:
            try:
                labels = json.loads(runs_on)
            except ValueError:
                self.add(area, FAIL, f"TERMLOOM_RUNS_ON is not valid JSON: {runs_on}",
                         'Write it with quotes, e.g. "ubuntu-latest" or ["self-hosted", "linux"].')
                labels = None
            if labels and "self-hosted" in (labels if isinstance(labels, list) else [labels]):
                s, runners = self.get("actions/runners")
                if s == 200 and not any(r.get("status") == "online" for r in runners.get("runners", [])):
                    self.add(area, WARN, "No online self-hosted runner is registered for this repository (organisation "
                             "runners can't be checked from here).", "Check with whoever manages the runners.")
        if self.cfg.github.hostname != "github.com" and "TERMLOOM_SPEC" not in mine:
            self.add(area, INFO, "The workflows install termloom from github.com. If your runners can't reach the "
                     "internet, set TERMLOOM_SPEC (and PIP_INDEX_URL) to install it from your internal package index.")

    def check_runs(self):
        area = "Recent runs"
        s, data = self.get("actions/runs?per_page=50")
        if s != 200:
            return
        latest: dict = {}
        for run in data.get("workflow_runs", []):
            name = run.get("name")
            if name in WORKFLOWS.values() and name not in latest and run.get("status") == "completed":
                latest[name] = run
        for name, run in sorted(latest.items()):
            if run.get("conclusion") in ("success", "skipped", "neutral"):
                self.add(area, OK, f"'{name}' last ran fine.")
            else:
                self.add(area, FAIL, f"'{name}' last ended with '{run.get('conclusion')}'.",
                         f"See {run.get('html_url')} for the error.")

    def check_website(self):
        url = public_url(self.cfg)
        if not url:
            return
        try:
            status, _headers, _ = self.http("GET", url + "index.html", {})
        except Exception as e:  # noqa: BLE001 (network errors, DNS, certificates)
            self.add("Website", WARN, f"Could not reach {url} ({e}).")
            return
        if status == 200:
            self.add("Website", OK, f"{url} is online.")
        elif status in (301, 302, 303, 307, 308):
            self.add("Website", INFO, f"{url} asks visitors to sign in (privately published).")
        else:
            self.add("Website", WARN, f"{url} answered {status}.",
                     "If the site was only just set up, wait for the 'Publish website' workflow.")

    def check_bot(self):
        endpoint, area = self.cfg.feedback.endpoint, "Feedback bot"
        if not self.cfg.feedback.enabled:
            return
        url = public_url(self.cfg)
        origin = "/".join(url.split("/")[:3]) if url else ""
        try:
            status, headers, _ = self.http("OPTIONS", endpoint, {"Origin": origin, "Access-Control-Request-Method": "POST"})
        except Exception as e:  # noqa: BLE001 (network errors, as above)
            self.add(area, FAIL, f"Could not reach the feedback bot at {endpoint} ({e}).")
            return
        allowed = {k.lower(): v for k, v in headers.items()}.get("access-control-allow-origin")
        if status in (200, 204) and allowed in (origin, "*"):
            self.add(area, OK, f"The bot accepts feedback from {origin}.")
        else:
            self.add(area, FAIL, f"The bot doesn't accept feedback from {origin or 'the website'} (answered {status}).",
                     f"Add {origin} to ALLOWED_ORIGINS in feedback-bot/wrangler.toml and deploy the bot again.")


def _repo_top(root: Path) -> Path:
    r = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=root, capture_output=True, text=True)
    return Path(r.stdout.strip()) if r.returncode == 0 else root


def render(config: Config, checks: list[Check]) -> str:
    out = [f"termloom doctor: {config.github.repo or '(no repository)'} on {config.github.hostname}", ""]
    area = None
    for c in checks:
        if c.area != area:
            area = c.area
            out.append(area)
        out.append(f"  {SYMBOLS[c.status]} {c.message}")
        if c.fix:
            out.append(f"      {'Ask your GitHub administrators: ' if c.admin else 'Fix: '}{c.fix}")
    fails = sum(c.status == FAIL for c in checks)
    warns = sum(c.status == WARN for c in checks)
    out += ["", "All good." if not fails and not warns else f"{fails} problem(s), {warns} warning(s)."]
    admin = [c for c in checks if c.admin and c.status in (FAIL, WARN)]
    if admin:
        out.append(f"{len(admin)} of them need your GitHub administrators; the checklist is at https://mluttikh.github.io/termloom/guides/admins/company-github/")
    return "\n".join(out)
