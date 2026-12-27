"""Turn an accepted suggestion into a pull request.

A maintainer adds the label `accepted` to a feedback issue (a suggested change, or a proposed new
term); the accept-suggestion workflow then runs `termloom suggestion apply`, which:

1. reads the suggestion from the issue (the layout of the website's forms and the issue forms),
2. makes the change in the term files, as the editor does (editor/edits.js; or explains why it can't be done automatically),
3. commits it on the branch `suggestion/issue-N` (GitHub signs the commit; the person who made the
   suggestion is credited as co-author), and opens a pull request that closes the issue,
4. starts the checks and the preview on it (GitHub doesn't run workflows for pull requests that a
   workflow opened).

If the repository doesn't let workflows open pull requests, the issue gets a link that opens the
pull request with one click instead.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, urlencode

from rdflib import URIRef

from ..adapters.github_api import may_write
from ..files.config import Config
from ..files.project import LoadedProject
from .reviews import parse_sections
from .triage import WEBSITE_MARKER, triage

ACCEPT_LABEL = "accepted"
MARKER = "suggestion"  # the sticky comment on the issue
WORKFLOWS_TO_START = ("ontology-checks.yml", "pr-preview.yml")
APPLICABLE = {"definition": "Definition", "name": "Name", "synonyms": "Other names",
              "broader": "Broader term (place in the hierarchy)", "related": "Related terms", "usage": "Usage rule",
              "several": "Several changes (listed)",  # from the website's Suggest mode (editor/suggest.js)
              "article": "Text of an article",  # from an article's page (editor/improve.js)
              "checked": "An article still holds"}  # from the website's cards (check-articles.html)


class SuggestionError(Exception):
    """The suggestion can't be applied automatically; the message is shown on the issue.
    `editable`: whether editing the suggestion in the issue could make it work."""

    def __init__(self, message: str, editable: bool = True):
        super().__init__(message)
        self.editable = editable


def branch_name(issue: int | str) -> str:
    return f"suggestion/issue-{issue}"


@dataclass
class Suggestion:
    issue: int
    kind: str  # "change" or "new-term"
    term: URIRef | None  # the term to change; for a new term, its broader term (if any)
    what: str = ""  # change: one of APPLICABLE's keys, or the form's text
    text: str = ""
    current: str = ""  # change: the definition the sender saw (a term may have more than one)
    why: str = ""
    label: str = ""  # new term
    definition: str = ""
    synonyms: str | list[str] = ""  # as written in an issue, or a list
    example: str = ""
    source: str = ""  # a source of the term, "@en-13698-1, clause 3" (proposal_source.py)
    author: str = ""  # GitHub login, "" when sent from the website
    author_id: int = 0
    website_name: str = ""
    ai: str = ""  # the model, when an AI drafted it (termloom suggest --issues)
    article: str = ""  # the article, its path: what is then "article" (a changed text) or "checked" (it still holds)
    by: str = ""  # checked: who read it, "@login" or a name
    when: str = ""  # checked: when they answered, ISO
    seen: str = ""  # checked: the code of what they read (model/articles.py seen_code)
    ai_task: str = ""  # what it was asked to draft (ai.py Draft.kind)
    ai_prompt: str = ""
    ai_edited: bool = False  # a person changed the draft in the issue before it was accepted


@dataclass
class Plan:
    files: dict[Path, str]  # absolute path -> new content
    title: str  # commit headline and pull request title
    details: list[str]  # markdown lines for the pull request


KNOWN = "How do you know this?"


def _clean(text: str) -> str:
    """Undo the feedback bot's protection against mentions, and drop wrapping quotes."""
    s = (text or "").replace("@\u200b", "@").strip()
    pairs = {'"': '"', "'": "'", "“": "”", "‘": "’", "„": "“"}
    if len(s) > 1 and s[0] in pairs and s[-1] == pairs[s[0]] and s[0] not in s[1:-1]:
        s = s[1:-1].strip()
    return s


def _one_line(text: str) -> str:
    return re.sub(r"\s+", " ", _clean(text))


def quote_user_text(text: str) -> str:
    """Text from an issue, shown in a pull request: as a quote, and without notifying anyone."""
    s = re.sub(r"@(?=[A-Za-z0-9])", "@\u200b", (text or "").strip())
    return "\n".join("> " + line for line in s.splitlines()) or "> (empty)"


def _field_key(text: str) -> str:
    t = text.strip().lower()
    for key, title in APPLICABLE.items():
        if t.startswith((key, key.rstrip("s"), title.lower())):
            return key
    return t


def parse_suggestion(project: LoadedProject, issue: dict) -> Suggestion:
    labels = {lab["name"] if isinstance(lab, dict) else lab for lab in issue.get("labels", [])}
    body, title = issue.get("body") or "", issue.get("title") or ""
    sections = parse_sections(body)
    user = issue.get("user") or {}
    from_website = WEBSITE_MARKER in body
    from ..model.provenance import ai_marker, digest

    marker = ai_marker(body)
    s = Suggestion(issue=int(issue["number"]), kind="", term=None, ai=marker.get("model", ""),
                   ai_task=marker.get("task", ""), ai_prompt=marker.get("prompt", ""))
    if marker.get("sha"):  # what the issue says now, against what the AI drafted
        now = (sections.get("Name of the new term", "") + "\n" + sections.get("What does it mean?", "")
               if "new-term" in labels else sections.get("Your suggestion", ""))
        s.ai_edited = digest(now) != marker["sha"]
    if not from_website and not str(user.get("login", "")).endswith("[bot]") and not s.ai:
        s.author, s.author_id = user.get("login", ""), int(user.get("id") or 0)
    m = re.search(r"_Sent from the website by (.+?), without a GitHub account", body)
    s.website_name = _one_line(m.group(1)) if m else ""

    if "new-term" in labels:
        s.kind = "new-term"
        s.label = _one_line(sections.get("Name of the new term", ""))
        s.definition = _one_line(sections.get("What does it mean?", ""))
        s.synonyms = sections.get("Other names people use", "")
        s.example = _clean(sections.get("Example or source", ""))
        parent = sections.get("Broader term", "").strip()
        if parent:
            s.term = find_term(project, parent)
        if not s.label:
            raise SuggestionError("The name of the new term is missing.")
        if not s.definition:
            raise SuggestionError("The definition of the new term is missing.")
    elif "change" in labels:
        s.kind = "change"
        if about := article_meant(project.config, sections.get("Term", "")):
            s.article, s.label = about
            s.what, s.why = "article", _reason(sections)
            if _field_key(sections.get("What should change?", "")) == "checked":
                return _still_holds(s, sections.get("Your suggestion", ""), issue)
            before, after = unfenced(sections.get("Current definition", "")), unfenced(sections.get("Your suggestion", ""))
            if not before or after is None:
                raise SuggestionError("It describes a change to an article in words.", editable=False)
            s.current, s.text = before, after
            return s
        result = triage(project, body, title)
        if not result.found:
            raise SuggestionError("I can't tell which term this suggestion is about. Put the term's name or "
                                  "address in the *Term* field of the issue.")
        s.term = URIRef(result.concept)
        s.what = _field_key(sections.get("What should change?", ""))
        s.text = sections.get("Your suggestion", "")
        s.current = sections.get("Current definition", "")
        s.why = _reason(sections)
        if not _clean(s.text):
            raise SuggestionError("The suggestion itself (*Your suggestion*) is empty.")
    else:
        raise SuggestionError("Only suggested changes and proposed new terms can be turned into a pull request.",
                              editable=False)
    return s


def _reason(sections: dict[str, str]) -> str:
    """Why, and how the sender knows it: the feedback bot has both in one answer already."""
    known = sections.get(KNOWN, "")
    return "\n\n".join(x for x in (sections.get("Why?", ""), f"{KNOWN} {known}" if _clean(known) else "") if x)


def _still_holds(s: Suggestion, text: str, issue: dict) -> Suggestion:
    """An expert's answer that an article still holds (check-articles.html)."""
    s.what = "checked"
    # A name typed on the website is no GitHub account, so it doesn't get to look like one.
    s.by = f"@{s.author}" if s.author else s.website_name.lstrip("@ ")
    if s.ai or not s.by:
        raise SuggestionError("It doesn't say who read the article, and only a person who read it can say that it holds.", editable=False)
    code = re.search(r"\bseen: ([0-9a-f]{12})\b", text)
    if not code:
        raise SuggestionError("It doesn't say which version of the article was read.", editable=False)
    s.seen, s.when = code.group(1), issue.get("created_at") or ""
    return s


def article_meant(config: Config, term: str) -> tuple[str, str] | None:
    """The article that a form's *Term* names, "Article: Pallets (articles/shipping/pallets.md)": (its path, its title). Only
    a file that is there: the text comes from the website's visitors."""
    from ..model.articles import find

    text = _one_line(term)
    if not text.startswith("Article: "):
        return None
    for path in sorted(find(config).texts, key=len, reverse=True):
        at = text.find(f"({path})")
        if at > 0:
            return path, text[len("Article: "):at].strip()
        if text.startswith(f"Article: {path}"):
            return path, path
    return None


def unfenced(text: str) -> str | None:
    """The text between the fences that editor/improve.js puts around it, or None without them."""
    m = re.match(r"^(`{3,})[^\n`]*\n(.*?)\n?\1\s*$", (text or "").replace("\r\n", "\n").replace("@\u200b", "@").strip(), re.DOTALL)
    return m.group(2).rstrip() if m else None


def plan_article(project: LoadedProject, s: Suggestion) -> Plan:
    """The article with one part of its text replaced: the same lines as the reader saw, or nothing changes."""
    path = project.config.root / s.article
    raw = path.read_bytes().decode("utf-8")
    new = ask_engine(project, "articlePart", {"text": raw, "before": s.current, "after": s.text})["text"]
    details = [f"- Article: `{s.article}`", "", "**Before**", "", quote_user_text(s.current), "", "**After**", "",
               quote_user_text(s.text) if s.text else "_(taken out)_"]
    return Plan({path: new}, f'Change the text of the article "{s.label}"', details)


def plan_checked(project: LoadedProject, s: Suggestion) -> Plan:
    """The article with who checked it and when, unless it or its terms changed since they read it."""
    from ..model.articles import check, seen_code

    articles = check(project)["articles"]
    article = next(a for a in articles if a["path"] == s.article)
    if seen_code(project, article, articles) != s.seen:
        raise SuggestionError("The article or a term that it explains changed after this answer, so somebody has to read it again.", editable=False)
    path = project.config.root / s.article
    new = ask_engine(project, "articleChecked", {"text": path.read_bytes().decode("utf-8"), "by": s.by, "when": s.when})["text"]
    return Plan({path: new}, f'Check the article "{s.label}"',
                [f"- Article: `{s.article}`", f"- `{s.by.replace('`', '')}` says that it still holds. Its text doesn't change."])


def find_term(project: LoadedProject, ref: str) -> URIRef:
    """A term named in an issue: its address, id, or name in any language (also 'Name (address)')."""
    return URIRef(ask_engine(project, "termMeant", ref)["iri"])


# -- making the change ------------------------------------------------------------------------------

def ask_engine(project: LoadedProject, fn: str, arg) -> dict:
    """What editor/edits.js answers about the project. Raises SuggestionError when it can't be done."""
    from ..model import engine

    out = engine.ask(project, fn, arg)
    if "problem" in out:
        raise SuggestionError(out["problem"], out["editable"])
    return out


def plan_change(project: LoadedProject, s: Suggestion) -> Plan:
    """What accepting the suggestion does. The edits are made as the editor makes them, in editor/edits.js."""
    if s.article:
        return plan_checked(project, s) if s.what == "checked" else plan_article(project, s)
    plan = ask_engine(project, "suggestionPlan", {
        "kind": s.kind, "term": str(s.term or ""), "what": s.what, "text": s.text, "current": s.current,
        "label": s.label, "definition": s.definition, "synonyms": s.synonyms, "example": s.example, "source": s.source})
    return Plan({project.config.root / c["path"]: c["text"] for c in plan["changes"]}, plan["title"], plan["details"])


def with_provenance(project: LoadedProject, plan: Plan, s: Suggestion, by: str = "") -> Plan:
    """The plan with the records of the AI text it brings in (provenance.py)."""
    from ..model.provenance import files_for, prompt_of, records_for_plan, today

    task = s.ai_task or ("new-term" if s.kind == "new-term" else s.what)
    meta = {"task": task, "model": s.ai, "prompt": s.ai_prompt or prompt_of(task), "source": f"issue #{s.issue}",
            "accepted_by": by, "date": today(), "edited": s.ai_edited}
    records = records_for_plan(project, plan.files, **meta)
    return Plan({**plan.files, **files_for(project.config, records, texts=plan.files)}, plan.title, plan.details)


# -- on GitHub --------------------------------------------------------------------------------------

def _repo_path(config: Config, path: Path) -> str:
    rel = path.resolve().relative_to(config.root.resolve()).as_posix()
    prefix = config.github.path.strip("/")
    return f"{prefix}/{rel}" if prefix else rel


def _credit(s: Suggestion) -> str:
    if s.ai:
        return f"AI ({s.ai})"
    if s.author:
        return f"@{s.author}"
    return f"{s.website_name} (through the website)" if s.website_name else "someone through the website"


def _commit_message(s: Suggestion, plan: Plan) -> str:
    msg = f"{plan.title} (#{s.issue})\n\nSuggested in #{s.issue}"
    if s.ai:
        from ..model.provenance import TRAILER

        edited = ", changed by a person" if s.ai_edited else ""
        return msg + f" by AI ({s.ai}){edited}, and accepted by a person.\n\n{TRAILER}"
    msg += f" by {s.website_name}, through the website." if s.website_name and not s.author else "."
    if s.author and s.author_id:
        msg += f"\n\nCo-authored-by: {s.author} <{s.author_id}+{s.author}@users.noreply.github.com>"
    return msg


def _pr_body(s: Suggestion, plan: Plan, by: str) -> str:
    lines = [f"<!-- termloom:suggestion {s.issue} -->",
             f"Made from the suggestion in #{s.issue} by {_credit(s)}"
             + (f", accepted by @{by}." if by else "."), "", *plan.details]
    if s.ai:
        lines += ["", "**Drafted by AI.** Check the facts and the wording before merging; change them on this "
                  "branch or in the editor if needed."]
    if s.why.strip():
        lines += ["", "**Why** (from the suggestion)", "", quote_user_text(s.why)]
    lines += ["", "Review it like any other change: the checks and the preview follow below. To adjust it, "
              "push to this branch or use the editor. Merging publishes it and closes the suggestion.",
              "", f"Closes #{s.issue}"]
    return "\n".join(lines)




def _remove_label(api, issue: int) -> None:
    from ..adapters.github_api import GitHubError

    try:
        api.request("DELETE", f"issues/{issue}/labels/{ACCEPT_LABEL}")
    except GitHubError:
        pass


def _editor_link(config: Config, s: Suggestion) -> str:
    from ..files.config import public_url

    site = public_url(config)
    if site and s.article:
        from ..model.articles import article_id

        return f"{site}edit/#article={quote(article_id(config, s.article))}"
    if not site or s.term is None:
        return ""
    cid = str(s.term)[len(config.base_iri):]
    return f"{site}edit/#term={cid}" if s.kind == "change" else f"{site}edit/#new={cid}"


def apply_suggestion(api, config: Config, project: LoadedProject, number: int, by: str = "",
                     dry_run: bool = False) -> list[str]:
    """Do everything for one accepted issue. Returns a log; problems are explained on the issue."""
    from ..adapters.github_api import GitHubError, upsert_comment

    log = []
    issue = api.request("GET", f"issues/{number}")
    if issue.get("state") != "open":
        return ["The issue is closed; nothing to do."]
    if by and not may_write(api, by):
        if not dry_run:
            _remove_label(api, number)
            upsert_comment(api, number, MARKER, f"Only people who may change this repository can accept a "
                           f"suggestion, so the label *{ACCEPT_LABEL}* was removed.")
        return [f"{by} may not accept suggestions."]
    s = None
    try:
        s = parse_suggestion(project, issue)
        plan = plan_change(project, s)
    except SuggestionError as e:
        link = _editor_link(config, s) if s else ""
        where = f" in the [editor]({link})" if link else " (termloom edit)"
        text = f"**This suggestion can't be turned into a pull request automatically.** {e}\n\n" + (
            f"Edit the suggestion in this issue and add the label *{ACCEPT_LABEL}* again, or make the change yourself{where}."
            if e.editable else f"Please make the change yourself{where}.")
        if not dry_run:
            _remove_label(api, number)
            upsert_comment(api, number, MARKER, text)
        return [f"Not applied: {e}"]
    if s.ai:  # where the text came from, in the same commit (provenance.py)
        plan = with_provenance(project, plan, s, by)
    log.append(plan.title)
    for path, text in plan.files.items():
        log.append(f"{_repo_path(config, path)}:\n{text}")
    if dry_run:
        return log

    repo = api.request("GET", "")
    base = config.github.branch or repo["default_branch"]
    head = api.request("GET", f"git/ref/heads/{quote(base)}")["object"]["sha"]
    tree = api.request("GET", f"git/commits/{head}")["tree"]["sha"]
    entries = [{"path": _repo_path(config, p), "mode": "100644", "type": "blob", "content": t}
               for p, t in plan.files.items()]
    new_tree = api.request("POST", "git/trees", {"base_tree": tree, "tree": entries})["sha"]
    # No author: GitHub signs commits made with the workflow's token.
    commit = api.request("POST", "git/commits", {"message": _commit_message(s, plan), "tree": new_tree,
                                                 "parents": [head]})["sha"]
    branch = branch_name(number)
    try:
        api.request("GET", f"git/ref/heads/{branch}")
        api.request("PATCH", f"git/refs/heads/{branch}", {"sha": commit, "force": True})
        log.append(f"updated branch {branch}")
    except GitHubError as e:
        if e.status != 404:
            raise
        api.request("POST", "git/refs", {"ref": f"refs/heads/{branch}", "sha": commit})
        log.append(f"created branch {branch}")

    title = f"{plan.title} (suggestion #{number})"
    body = _pr_body(s, plan, by)
    owner = api.repo.split("/")[0]
    open_prs = api.request("GET", f"pulls?state=open&head={quote(owner + ':' + branch)}")
    try:
        if open_prs:
            pr = api.request("PATCH", f"pulls/{open_prs[0]['number']}", {"title": title, "body": body})
        else:
            pr = api.request("POST", "pulls", {"title": title, "body": body, "head": branch, "base": base})
    except GitHubError as e:
        if e.status not in (403, 422):
            raise
        # The repository (or organisation) doesn't let workflows open pull requests.
        web = config.github.web_url.rstrip("/")
        short = body if len(body) < 3000 else body[:3000] + "\n\n…"
        url = (f"{web}/{api.repo}/compare/{quote(base)}...{quote(branch)}?"
               + urlencode({"quick_pull": "1", "title": title, "body": short}))
        upsert_comment(api, number, MARKER,
                       f"**Accepted.** The change is ready on the branch `{branch}`: **[open the pull request]({url})** "
                       f"to have it checked and reviewed.\n\n_(This repository doesn't let workflows open pull requests "
                       f"themselves: {str(e).rstrip('.')}.)_")
        log.append(f"could not open the pull request ({e}); posted a link instead")
        return log
    log.append(f"pull request #{pr['number']}: {pr['html_url']}")

    # Workflows don't start for pull requests opened with the workflow's own token, so start them.
    for workflow in WORKFLOWS_TO_START:
        try:
            api.request("POST", f"actions/workflows/{workflow}/dispatches",
                        {"ref": branch, "inputs": {"pr": str(pr["number"]), "base": base}})
            log.append(f"started {workflow}")
        except GitHubError as e:
            log.append(f"could not start {workflow}: {e}")

    upsert_comment(api, number, MARKER,
                   f"**Accepted.** Pull request #{pr['number']} makes this change: {plan.title.lower()}. "
                   "It is published on the website once it has been reviewed and merged; this issue is then closed.")
    return log


def suggestion_issue(api, number: int) -> dict:
    """An issue with its comments and the open pull requests made from it, for its page in the local editor."""
    head = quote(f"{api.repo.split('/')[0]}:{branch_name(number)}")
    return {"issue": api.request("GET", f"issues/{number}"), "comments": api.paginate(f"issues/{number}/comments"),
            "pulls": api.request("GET", f"pulls?state=open&head={head}")}


def decide(api, number: int, seen: str, accept: bool, body: str | None = None, reason: str = "") -> bool:
    """Accept or decline a suggestion from the local editor, as backends.js does on GitHub: accepted with the label from
    which the workflow makes a pull request, after the issue's text got other words (`body`); declined with the reason as a
    comment. False when the issue isn't as the person saw it any more, and nothing is done then."""
    issue = api.request("GET", f"issues/{number}")
    if issue.get("state") != "open" or (issue.get("body") or "") != seen:
        return False
    if not {lab["name"] for lab in issue.get("labels", [])} & {"change", "new-term"}:
        raise SuggestionError("Only suggested changes and proposed new terms can be accepted or declined here.", editable=False)
    if accept:
        if body is not None and body != seen:
            api.request("PATCH", f"issues/{number}", {"body": body})
        api.request("POST", f"issues/{number}/labels", {"labels": [ACCEPT_LABEL]})
    else:
        api.request("POST", f"issues/{number}/comments", {"body": f"**Not taken over.** {reason}"})
        api.request("PATCH", f"issues/{number}", {"state": "closed", "state_reason": "not_planned"})
    return True


def accept_hint(project: LoadedProject, body: str, title: str) -> str:
    """For the acknowledgement on a new feedback issue: how maintainers turn it into a pull request."""
    t = title.lower()
    if t.startswith("[new term]"):
        kind = "new-term"
    elif t.startswith("[change]"):
        kind = "change"
        sections = parse_sections(body)
        key = _field_key(sections.get("What should change?", ""))
        if article_meant(project.config, sections.get("Term", "")):  # its texts can be put in it; words can't
            key = "checked" if key == "checked" else "article" if unfenced(sections.get("Your suggestion", "")) is not None else "other"
        if key not in APPLICABLE:
            return ("_Maintainers: make this change in the editor; this kind of suggestion can't be applied "
                    "automatically._")
    else:
        return ""
    return (f"_Maintainers: add the label **{ACCEPT_LABEL}** to turn this {'proposal' if kind == 'new-term' else 'suggestion'} "
            "into a pull request. You can edit it in this issue first._")
