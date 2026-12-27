"""Review campaigns: a steward asks experts to review a set of terms by a deadline.

A campaign is a file reviews/<id>.yaml:

    title: Review of the warehousing terms
    description: Please check the draft terms before we mark them approved.
    deadline: 2027-01-31
    reviewers: ["@alice", "@bob"]      # optional; mentioned in the tracking issue
    terms:
      module: warehousing              # any of: module, status, ids
      status: draft
      ids: [picking, packing]
    closed: false                      # true ends the campaign early
    cards: true                        # ask yes/no questions about each term (review cards), see below

Each verdict ("Looks good" / "Needs a change") becomes a small issue labelled review:<id>, from the
GitHub issue form or the feedback bot. A tracking issue (labels review-campaign and review:<id>)
shows the progress per term and is updated by the feedback-triage workflow.

With `cards: true`, the review page asks about each term in yes/no questions (editor/reviewcards.js): the
classes its class is a kind of only through rules (termloom's reasoner), first; its broader terms; what it
never overlaps with; its definition. An answer that agrees with the vocabulary counts as *Looks good*, one
that doesn't as *Needs a change*; the question goes along with it, so a reviewer's verdicts on one term are
one per question.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

from rdflib import URIRef

from ..files.project import LoadedProject
from ..model.campaigns import Campaign, load_campaigns

VERDICTS = ["Looks good", "Needs a change", "Not sure"]
CAMPAIGN_LABEL = "review-campaign"
VERDICT_LABEL = "review"


# -- reading verdict issues -------------------------------------------------------------------

def parse_sections(body: str) -> dict[str, str]:
    """The answers of an issue created from an issue form (or by the bot): heading -> text. What stands between fences
    (```) is text, also when it has a heading or a line: a suggested text of an article (editor/improve.js)."""
    sections, current = {}, None
    all_lines = (body or "").splitlines()
    fence_end = -1
    for i, line in enumerate(all_lines):
        opened = re.match(r"^(`{3,})[^`]*$", line) if i > fence_end else None
        if opened:  # one that is never closed is only a line
            fence_end = next((j for j in range(i + 1, len(all_lines)) if all_lines[j].rstrip() == opened.group(1)), fence_end)
        fenced = i <= fence_end
        if line == "---" and not fenced and current is not None:  # what follows is the bot's own
            current = None
            continue
        m = None if fenced else re.match(r"^###\s+(.+?)\s*$", line)
        if m:
            current = m.group(1)
            sections[current] = []
        elif current is not None:
            sections[current].append(line)
    out = {}
    for k, lines in sections.items():
        text = "\n".join(lines).strip()
        out[k] = "" if text == "_No response_" else text
    return out


@dataclass
class Verdict:
    campaign: str
    term: str  # IRI
    verdict: str
    comment: str
    reviewer: str = ""
    issue: int = 0
    url: str = ""
    question: str = ""  # the review card it answers, if any


def parse_verdict(body: str, base_iri: str) -> Verdict | None:
    s = parse_sections(body)
    campaign = s.get("Review", "").strip()
    m = re.search(re.escape(base_iri) + r"[A-Za-z0-9_\-.]+", s.get("Term", ""))
    verdict = s.get("Verdict", "").strip()
    if not campaign or not m:
        return None
    for v in VERDICTS:
        if verdict.lower().startswith(v.lower()):
            verdict = v
            break
    return Verdict(campaign, m.group(0).rstrip("."), verdict, s.get("Comment", ""), question=s.get("Question", "").strip())


def website_sender(body: str) -> str:
    m = re.search(r"_Sent from the website(?: by (.+?))?, without a GitHub account", body or "")
    return (m.group(1) or "someone without a GitHub account") if m else ""


# -- progress ---------------------------------------------------------------------------------

def progress_markdown(project: LoadedProject, campaign: Campaign, verdicts: list[Verdict], site_url: str = "") -> str:
    by_term: dict[str, list[Verdict]] = {}
    for v in verdicts:
        by_term.setdefault(v.term, []).append(v)
    reviewed = sum(1 for t in campaign.terms if by_term.get(str(t)))
    lines = [
        f"**{reviewed} of {len(campaign.terms)} terms reviewed**, {len(verdicts)} verdict(s).",
        "",
        "| Term | Looks good | Needs a change | Not sure |",
        "| --- | :-: | :-: | :-: |",
    ]
    for t in campaign.terms:
        vs = by_term.get(str(t), [])
        name = project.label(t)
        if site_url:
            slug = str(t)[len(project.config.base_iri):]
            name = f"[{name}]({site_url}c/{slug}.html)"

        def cell(kind, vs=vs):
            hits = [v for v in vs if v.verdict == kind]
            return " ".join(f"[{i + 1}]({v.url})" if v.url else "✓" for i, v in enumerate(hits)) or "·"

        lines.append(f"| {name} | {cell('Looks good')} | {cell('Needs a change')} | {cell('Not sure')} |")
    return "\n".join(lines)


def tracking_body(project: LoadedProject, campaign: Campaign, verdicts: list[Verdict], site_url: str = "") -> str:
    parts = [f"<!-- termloom:review {campaign.id} -->"]
    if campaign.description:
        parts += [campaign.description, ""]
    facts = []
    if campaign.deadline:
        facts.append(f"**Please respond by {campaign.deadline:%d %B %Y}.**")
    if site_url:
        facts.append(f"**[Start reviewing]({site_url}{campaign.page})**: every term with a *Looks good* and a "
                     "*Needs a change* button.")
    if campaign.reviewers:
        facts.append("Reviewers: " + ", ".join(campaign.reviewers))
    parts += [*facts, "", "### Progress", "", progress_markdown(project, campaign, verdicts, site_url), "", "_This table is updated automatically when a verdict comes in._"]
    return "\n".join(parts)


# -- GitHub: verdicts, tracking issue, triage ------------------------------------------------

def collect_verdicts(api, project: LoadedProject, campaign: Campaign) -> list[Verdict]:
    """All verdicts for a campaign, from its issues (open and closed). A GitHub user's latest verdict
    on a term replaces their earlier ones; website verdicts can't be told apart and all count."""
    terms = {str(t) for t in campaign.terms}
    latest: dict[tuple[str, str, str], Verdict] = {}
    anonymous: list[Verdict] = []
    for issue in api.paginate(f"issues?state=all&labels={campaign.label}&sort=created&direction=asc"):
        names = {label["name"] for label in issue.get("labels", [])}
        if "pull_request" in issue or CAMPAIGN_LABEL in names:
            continue
        v = parse_verdict(issue.get("body") or "", project.config.base_iri)
        if v is None or v.campaign != campaign.id or v.term not in terms or v.verdict not in VERDICTS:
            continue
        if issue.get("state_reason") == "not_planned" and v.verdict != "Looks good":
            continue  # closed as spam or a mistake
        v.issue, v.url = issue["number"], issue.get("html_url", "")
        sender = website_sender(issue.get("body") or "")
        if sender:
            v.reviewer = sender
            anonymous.append(v)
        else:
            v.reviewer = "@" + (issue.get("user") or {}).get("login", "")
            latest[(v.reviewer, v.term, v.question)] = v
    return sorted([*latest.values(), *anonymous], key=lambda v: v.issue)


def find_tracking_issue(api, campaign: Campaign) -> dict | None:
    marker = f"<!-- termloom:review {campaign.id} -->"
    for issue in api.paginate(f"issues?state=all&labels={CAMPAIGN_LABEL}"):
        if (issue.get("body") or "").startswith(marker):
            return issue
    return None


def ensure_review_labels(api, campaign: Campaign) -> None:
    from ..adapters.github_api import ensure_label

    ensure_label(api, VERDICT_LABEL, "5319E7", "A reviewer's verdict on a term, in a review campaign")
    ensure_label(api, CAMPAIGN_LABEL, "5319E7", "Tracks a review campaign")
    ensure_label(api, campaign.label, "D4C5F9", f"Review: {campaign.title}"[:100])


def sync_campaign(api, project: LoadedProject, campaign: Campaign, site_url: str = "",
                  today: date | None = None) -> str:
    """Open, update or close the campaign's tracking issue. Returns what was done."""
    issue = find_tracking_issue(api, campaign)
    active = campaign.active(today)
    if issue is None and not active:
        return "ended (no tracking issue)"
    ensure_review_labels(api, campaign)
    verdicts = collect_verdicts(api, project, campaign)
    body = tracking_body(project, campaign, verdicts, site_url)
    title = f"Review: {campaign.title}"
    if issue is None:
        created = api.request("POST", "issues", {"title": title, "body": body,
                                                 "labels": [CAMPAIGN_LABEL, campaign.label]})
        return f"started: {created.get('html_url', '#' + str(created.get('number')))}"
    number, done = issue["number"], []
    update = {}
    if issue.get("body") != body:
        update["body"] = body
    if issue.get("title") != title:
        update["title"] = title
    if active and issue.get("state") == "closed":
        update["state"] = "open"
        done.append("reopened")
    if update:
        api.request("PATCH", f"issues/{number}", update)
        done.append("updated")
    if not active and issue.get("state") == "open":
        reviewed = len({v.term for v in verdicts})
        why = "was closed" if campaign.closed else "reached its deadline"
        api.request("POST", f"issues/{number}/comments", {"body": (
            f"This review {why}: {reviewed} of {len(campaign.terms)} terms reviewed, {len(verdicts)} verdict(s). "
            "Thanks to everyone who took part! Verdicts that need a change stay open as their own issues.")})
        api.request("PATCH", f"issues/{number}", {"state": "closed", "state_reason": "completed"})
        done.append("closed")
    return ", ".join(done) or "up to date"


def apply_verdict(api, project: LoadedProject, number: int | str, body: str, site_url: str = "",
                  today: date | None = None) -> list[str] | None:
    """Triage for a verdict issue. Returns None if the issue is not a verdict on a known campaign."""
    from ..adapters.github_api import GitHubError, ensure_label
    from .triage import EMAILED, WEBSITE_MARKER, triage

    v = parse_verdict(body, project.config.base_iri)
    if v is None:
        return None
    campaign = next((c for c in load_campaigns(project)[0] if c.id == v.campaign), None)
    if campaign is None:
        return None
    result = triage(project, body)
    term = URIRef(v.term)
    label = project.label(term)
    done = []
    ensure_review_labels(api, campaign)
    labels = [campaign.label]
    if result.module:
        ensure_label(api, f"module:{result.module}", description="Feedback about this module")
        labels.append(f"module:{result.module}")
    api.request("POST", f"issues/{number}/labels", {"labels": labels})
    done.append("labelled " + ", ".join(labels))
    tracking = find_tracking_issue(api, campaign)
    where = f" in [{campaign.title}]({tracking['html_url']})" if tracking and tracking.get("html_url") else ""
    in_scope = term in set(campaign.terms)
    if v.verdict == "Looks good" and not v.comment.strip() and in_scope:
        api.request("POST", f"issues/{number}/comments", {"body":
                    f"Thanks for reviewing! Your verdict *Looks good* on **{label}** is counted{where}."})
        api.request("PATCH", f"issues/{number}", {"state": "closed", "state_reason": "completed"})
        done.append("recorded and closed")
    else:
        parts = [f"Thanks for reviewing **{label}**" + (f" ({v.verdict.lower()})." if v.verdict else ".")]
        if v.question:
            parts.append(f"You were asked: *{v.question}*" + (" Your answer means it needs a change." if v.verdict ==
                         "Needs a change" else ""))
        if not in_scope:
            parts.append(f"This term isn't part of *{campaign.title}*, so it isn't counted there.")
        elif v.verdict:
            parts.append(f"Your verdict is counted{where}.")
        if not campaign.active(today):
            parts.append("The review has ended, but the maintainers will still read this.")
        if result.steward:
            parts.append(f"{result.steward} will follow up here.")
        if WEBSITE_MARKER in body and EMAILED in body:
            parts.append("You'll get an email when someone replies.")
        else:
            parts.append("Bookmark this page to see replies; you won't get a notification." if WEBSITE_MARKER in body
                         else "You'll be notified of replies.")
        if result.assignee:
            try:
                api.request("POST", f"issues/{number}/assignees", {"assignees": [result.assignee]})
                done.append(f"assigned {result.assignee}")
            except GitHubError as e:
                done.append(f"could not assign {result.assignee}: {e}")
        api.request("POST", f"issues/{number}/comments", {"body": " ".join(parts)})
        done.append("acknowledged")
    done.append("tracking issue: " + sync_campaign(api, project, campaign, site_url, today))
    return done
