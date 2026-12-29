"""``termloom github setup``: one-time repository setup using the GitHub CLI (gh)."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess

from ..adapters import github_api
from ..files.config import Config

LABELS = {
    "feedback": ("0E8A16", "Feedback from the website"),
    "comment": ("C5DEF5", "Comment or question about a term"),
    "change": ("FBCA04", "Suggested change to a term"),
    "new-term": ("1D76DB", "Proposed new term"),
    "accepted": ("2EA44F", "A maintainer accepted this suggestion; a pull request makes the change"),
    "ai-suggestion": ("8250DF", "Drafted by AI (termloom ai suggest); a person decides"),
    "review": ("5319E7", "A reviewer's verdict on a term, in a review campaign"),
    "review-campaign": ("5319E7", "Tracks a review campaign"),
}


_HOST = {"GH_HOST": "github.com"}


def _gh(*args: str, data: dict | None = None) -> subprocess.CompletedProcess:
    if github_api.rehearsal is not None and ("-X" in args or args[:2] == ("label", "create")):
        github_api.rehearsal.append("gh " + " ".join(args[:3] if args[0] == "label" else args[:4]))
        return subprocess.CompletedProcess(args, 0, "", "")
    if data is not None:
        args = (*args, "--input", "-")
    return subprocess.run(["gh", *args], capture_output=True, text=True, env={**os.environ, **_HOST},
                          input=json.dumps(data) if data is not None else None)


PAGES_SOURCE = {"build_type": "legacy", "source": {"branch": "gh-pages", "path": "/"}}


def _setup_pages(repo: str, publishing: str) -> str:
    """Branch mode: serve the gh-pages branch (official site plus pull-request previews).
    Actions mode: GitHub's own Pages deployment (official site only)."""
    if publishing == "branch" and _gh("api", f"repos/{repo}/branches/gh-pages").returncode != 0:
        tree = _gh("api", "-X", "POST", f"repos/{repo}/git/trees", "--jq", ".sha",
                   data={"tree": [{"path": ".nojekyll", "mode": "100644", "type": "blob", "content": ""}]})
        commit = _gh("api", "-X", "POST", f"repos/{repo}/git/commits", "--jq", ".sha",
                     data={"message": "Start the gh-pages branch", "tree": tree.stdout.strip(), "parents": []})
        ref = _gh("api", "-X", "POST", f"repos/{repo}/git/refs",
                  data={"ref": "refs/heads/gh-pages", "sha": commit.stdout.strip()})
        if ref.returncode != 0:
            return f"could not create the gh-pages branch ({(ref.stderr or tree.stderr or commit.stderr).strip()})"
    source = PAGES_SOURCE if publishing == "branch" else {"build_type": "workflow"}
    exists = _gh("api", f"repos/{repo}/pages").returncode == 0
    r = _gh("api", "-X", "PUT" if exists else "POST", f"repos/{repo}/pages", data=source)
    if r.returncode != 0:
        return f"could not configure ({(r.stderr or r.stdout).strip()})"
    if publishing == "branch":
        return "serving the gh-pages branch (the official site, plus previews under /preview/)"
    return "published by the workflow (official site only, no previews)"


def pages_url(repo: str) -> str:
    r = _gh("api", f"repos/{repo}/pages", "--jq", ".html_url")
    return r.stdout.strip() if r.returncode == 0 else ""


def set_site_url(config: Config, url: str) -> bool:
    """Write site.url into ontology.yaml, keeping the file's comments and layout."""
    path = config.root / "ontology.yaml"
    text = path.read_text(encoding="utf-8")
    new, n = re.subn(r'(?m)^(site:\s*\n(?:[ \t]+#.*\n|[ \t]*\n)*[ \t]+url:[ \t]*)("[^"\n]*"|\'[^\'\n]*\'|[^#\n]*?)([ \t]*(?:#.*)?)$',
                     lambda m: f'{m.group(1)}"{url}"{m.group(3)}', text, count=1)
    if n and new != text:
        path.write_text(new, encoding="utf-8")
        return True
    return False


def setup_github(config: Config, pages: bool = True) -> list[str]:
    """Create feedback labels (and module labels) and enable GitHub Pages. Returns a log."""
    if not shutil.which("gh"):
        raise RuntimeError("The GitHub CLI 'gh' is not installed. See https://cli.github.com/ "
                           "(for your own server or ghe.com, log in with: gh auth login --hostname HOST)")
    repo = config.github.repo
    _HOST["GH_HOST"] = config.github.hostname  # github.com, <company>.ghe.com or your server
    if not config.github.enabled:
        raise RuntimeError("Set github.repo (owner/name) in ontology.yaml first.")
    log = []
    labels = dict(LABELS)
    for m in config.modules:
        labels[f"module:{m.id}"] = ("BFD4F2", f"Feedback about the {m.title} module")
    for name, (color, description) in labels.items():
        r = _gh("label", "create", name, "--repo", repo, "--color", color, "--description", description, "--force")
        log.append(f"label {name}: {'ok' if r.returncode == 0 else r.stderr.strip()}")
    if pages:
        log.append(f"GitHub Pages: {_setup_pages(repo, config.site_publishing)}")
        url = pages_url(repo)
        if url and url.rstrip("/") != config.site_url.rstrip("/"):
            url = url.rstrip("/") + "/"
            if set_site_url(config, url):
                log.append(f"site.url set to {url} in ontology.yaml; commit this change.")
            else:
                log.append(f"The site's address is {url}; put it in ontology.yaml under site.url.")
    return log
