"""A small GitHub REST client using only the standard library.

Works with github.com, GitHub Enterprise Cloud with data residency (ghe.com) and GitHub Enterprise
Server. Inside GitHub Actions it uses the workflow's own settings (GITHUB_API_URL,
GITHUB_REPOSITORY and the GITHUB_TOKEN passed as an environment variable), so workflows need no
GitHub CLI. Standard proxy (HTTPS_PROXY) and certificate (SSL_CERT_FILE) variables are honoured.
"""

from __future__ import annotations

import json
import os
import subprocess
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Callable
from urllib.parse import quote

from .config import Config

# transport(method, url, headers, body) -> (status, response body); replaceable in tests
Transport = Callable[[str, str, dict, bytes | None], tuple[int, bytes]]


class GitHubError(RuntimeError):
    def __init__(self, status: int, message: str):
        super().__init__(f"GitHub answered {status}: {message}")
        self.status = status


def _urllib_transport(method: str, url: str, headers: dict, body: bytes | None) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


@dataclass
class GitHubAPI:
    api_url: str
    token: str
    repo: str
    transport: Transport = _urllib_transport
    retry_delays: tuple = (1, 3, 8)  # seconds to wait before retrying a temporary server error

    @classmethod
    def from_env(cls, config: Config | None = None, transport: Transport | None = None) -> "GitHubAPI":
        api = os.environ.get("GITHUB_API_URL") or (config.github.api_url if config else "https://api.github.com")
        repo = os.environ.get("GITHUB_REPOSITORY") or (config.github.repo if config else "")
        token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or ""
        if not token:
            raise GitHubError(401, "no token: set GITHUB_TOKEN (in a workflow: env: GITHUB_TOKEN: ${{ github.token }})")
        if "/" not in repo:
            raise GitHubError(400, "unknown repository: set GITHUB_REPOSITORY or github.repo in ontology.yaml")
        return cls(api.rstrip("/"), token, repo, transport or _urllib_transport)

    def request(self, method: str, path: str, data=None, ok=(200, 201, 204), upload: tuple[bytes, str] | None = None):
        """path is relative to the repository ("issues/1") or absolute ("/user"). `upload`: (bytes, content
        type) to send as they are, such as a release file."""
        if path.startswith("http"):
            url = path
        elif path.startswith("/"):
            url = f"{self.api_url}{path}"
        else:  # relative to the repository; "" is the repository itself
            url = f"{self.api_url}/repos/{self.repo}" + (f"/{path}" if path else "")
        headers = {
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {self.token}",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "termloom",
        }
        body = None
        if data is not None:
            body = json.dumps(data).encode()
            headers["Content-Type"] = "application/json"
        elif upload is not None:
            body, headers["Content-Type"] = upload
        import time

        # Retry only what is safe to repeat: reads, updates, and Git objects (content-addressed). A POST
        # that creates an issue or comment might have succeeded despite the error.
        safe = method != "POST" or any(f"/git/{k}" in url for k in ("blobs", "trees", "commits"))
        for delay in (*(self.retry_delays if safe else ()), None):
            try:
                status, raw = self.transport(method, url, headers, body)
            except OSError:  # connection reset, timeout
                if delay is None:
                    raise
                status, raw = 0, b""
            # 502/503/504: GitHub (or a proxy in between) is briefly unavailable.
            if status not in (0, 502, 503, 504) or delay is None:
                break
            time.sleep(delay)
        try:
            payload = json.loads(raw) if raw else None
        except ValueError:  # an HTML error page from a proxy or load balancer
            payload = None
        if status not in ok:
            message = payload.get("message", "") if isinstance(payload, dict) else raw[:200].decode(errors="replace")
            raise GitHubError(status, message)
        return payload

    def paginate(self, path: str) -> list:
        items, page = [], 1
        sep = "&" if "?" in path else "?"
        while True:
            batch = self.request("GET", f"{path}{sep}per_page=100&page={page}")
            items.extend(batch)
            if len(batch) < 100:
                return items
            page += 1


def login(config: Config) -> GitHubAPI | None:
    """GitHub login from GITHUB_TOKEN/GH_TOKEN, or from the GitHub CLI for the configured host."""
    if not (os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")):
        try:
            r = subprocess.run(["gh", "auth", "token", "--hostname", config.github.hostname],
                               capture_output=True, text=True)
        except FileNotFoundError:
            return None
        if r.returncode != 0 or not r.stdout.strip():
            return None
        token = r.stdout.strip()
    else:
        token = os.environ.get("GITHUB_TOKEN") or os.environ["GH_TOKEN"]
    # The configured repository and server, also when run inside a workflow of another repository.
    return GitHubAPI(config.github.api_url, token, config.github.repo)


def upsert_comment(api: GitHubAPI, number: int | str, marker: str, body: str) -> str:
    """Create or update the comment on an issue or pull request that starts with the hidden marker
    <!-- termloom:MARKER -->, so each kind of bot comment appears once and stays current."""
    tag = f"<!-- termloom:{marker} -->"
    text = body if body.startswith(tag) else f"{tag}\n{body}"
    for c in api.paginate(f"issues/{number}/comments"):
        if (c.get("body") or "").startswith(tag):
            api.request("PATCH", f"issues/comments/{c['id']}", {"body": text})
            return "updated"
    api.request("POST", f"issues/{number}/comments", {"body": text})
    return "created"


def may_write(api: GitHubAPI, user: str) -> bool:
    """Whether this person may change the repository."""
    try:
        perm = api.request("GET", f"collaborators/{quote(user)}/permission")
    except GitHubError:
        return False
    return perm.get("permission") in ("admin", "write") or perm.get("role_name") in ("admin", "maintain", "write")


def ensure_label(api: GitHubAPI, name: str, color: str = "BFD4F2", description: str = "") -> None:
    try:
        api.request("POST", "labels", {"name": name, "color": color, "description": description})
    except GitHubError as e:
        if e.status != 422:  # 422: it already exists
            raise
