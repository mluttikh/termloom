"""Tell senders of website feedback about replies: the notify-senders workflow passes each new comment and
the closing of a feedback issue to the feedback bot, which emails the sender if they asked for it. The
email address is only in the bot; this side never sees it."""

from __future__ import annotations

import json
import re
import urllib.request

from ..files.config import Config

WEBSITE_FORM = "<!-- termloom:website-form -->"
HIDDEN = re.compile(r"<!--.*?-->", re.DOTALL)


def notification(event: dict, event_name: str) -> dict | None:
    """What to send to the bot for a GitHub event, or None when there is nothing to tell."""
    issue = event.get("issue") or {}
    if "pull_request" in issue or WEBSITE_FORM not in (issue.get("body") or ""):
        return None  # only feedback that came from the website without a GitHub account
    if event_name == "issue_comment":
        comment = event.get("comment") or {}
        user = comment.get("user") or {}
        if user.get("type") == "Bot" or event.get("action") != "created":
            return None
        text = HIDDEN.sub("", comment.get("body") or "").strip()
        if not text:
            return None
        return {"issue": issue["number"], "event": "comment", "text": text, "url": comment.get("html_url", "")}
    if event_name == "issues" and event.get("action") == "closed":
        return {"issue": issue["number"], "event": "closed", "reason": issue.get("state_reason") or "",
                "url": issue.get("html_url", "")}
    return None


def send(config: Config, payload: dict, secret: str, opener=urllib.request.urlopen) -> dict:
    url = config.feedback.endpoint.rstrip("/") + "/notify"
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), method="POST", headers={
        "Content-Type": "application/json", "Authorization": f"Bearer {secret}", "User-Agent": "termloom"})
    with opener(req, timeout=30) as r:
        return json.loads(r.read() or b"{}")
