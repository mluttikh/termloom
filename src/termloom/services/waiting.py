"""What waits for a decision, and for how long: open suggestions (feedback issues) and pull requests.

Each may wait `review.waiting_days` working days (default 5). After that it is escalated, once per step,
in the order of who owns it: first the steward of its module is asked, then, when it has waited twice as
long or the module has no steward, `review.escalate_to` (the maintainers). Escalating comments on the
issue or pull request, mentioning them (for a pull request, also asking them to review), and labels it
"waiting too long". `termloom github waiting --escalate` does it; the Waiting workflow runs it every working day.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from ..files.config import Config

LABEL = ("waiting too long", "D93F0B", "Waited longer than review.waiting_days for a decision")
MARKER = "<!-- termloom:waiting {step} -->"
STEPS = ("steward", "escalated")
DECIDED_LABELS = {"accepted", "wontfix", "duplicate", "invalid"}  # a decision was made: it waits on others now


def working_days(start: date, end: date) -> int:
    """Working days (Monday to Friday) after `start`, up to and including `end`."""
    if end <= start:
        return 0
    days = (end - start).days
    weeks, rest = divmod(days, 7)
    count = weeks * 5
    for i in range(1, rest + 1):
        if (start + timedelta(days=i)).weekday() < 5:
            count += 1
    return count


def _day(stamp: str) -> date:
    return datetime.fromisoformat(stamp).date()


@dataclass
class Waiting:
    number: int
    kind: str  # suggestion | pull request
    title: str
    url: str
    created: date
    days: int  # working days it has waited
    module: str = ""  # its module's id, "" when unknown or several
    labels: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {**self.__dict__, "created": self.created.isoformat()}


def _labels(item: dict) -> list[str]:
    return [lb if isinstance(lb, str) else lb.get("name", "") for lb in item.get("labels") or []]


def _module_of_labels(config: Config, labels: list[str]) -> str:
    ids = {m.id for m in config.modules}
    found = [lb.split(":", 1)[1] for lb in labels if lb.startswith("module:") and lb.split(":", 1)[1] in ids]
    return found[0] if len(found) == 1 else ""


def _module_of_files(config: Config, files: list[str]) -> str:
    prefix = (config.github.path.strip("/") + "/") if config.github.path else ""
    found = set()
    for f in files:
        f = f[len(prefix):] if prefix and f.startswith(prefix) else f
        for m in config.modules:
            if f.startswith(m.path.strip("/") + "/") or f == f"questions/{m.id}.yaml":
                found.add(m.id)
    return found.pop() if len(found) == 1 else ""


def waiting(config: Config, api, today: date | None = None) -> list[Waiting]:
    """Every open suggestion and (ready) pull request, longest waiting first."""
    today = today or date.today()
    out = []
    for issue in api.paginate("issues?state=open&labels=feedback"):
        labels = _labels(issue)
        if "pull_request" in issue or DECIDED_LABELS & set(labels):
            continue
        created = _day(issue["created_at"])
        out.append(Waiting(issue["number"], "suggestion", issue.get("title", ""), issue.get("html_url", ""), created,
                           working_days(created, today), _module_of_labels(config, labels), labels))
    for pr in api.paginate("pulls?state=open"):
        if pr.get("draft"):
            continue
        created = _day(pr["created_at"])
        labels = _labels(pr)
        module = _module_of_labels(config, labels)
        if not module and config.modules:
            files = [f.get("filename", "") for f in api.paginate(f"pulls/{pr['number']}/files")]
            module = _module_of_files(config, files)
        out.append(Waiting(pr["number"], "pull request", pr.get("title", ""), pr.get("html_url", ""), created,
                           working_days(created, today), module, labels))
    return sorted(out, key=lambda w: (-w.days, w.number))


def due_step(config: Config, w: Waiting) -> str:
    """Which escalation step is due: "" (none yet), steward or escalated."""
    limit = config.review.waiting_days
    if w.days <= limit:
        return ""
    steward = config.module(w.module).steward if w.module else ""
    if steward and w.days <= 2 * limit:
        return "steward"
    return "escalated" if config.review.escalate_to or not steward else "steward"


def _who(config: Config, w: Waiting, step: str) -> str:
    steward = config.module(w.module).steward if w.module else ""
    return steward if step == "steward" else (config.review.escalate_to or steward)


def _mention(who: str) -> str:
    return who if who.startswith("@") else "@" + who


def escalate(config: Config, api, items: list[Waiting]) -> list[str]:
    """Escalate what waited too long, each step once. Returns what was done, in words."""
    from ..adapters.github_api import GitHubError, ensure_label

    done, labelled = [], False
    for w in items:
        step = due_step(config, w)
        if not step:
            continue
        comments = "\n".join(c.get("body", "") for c in api.paginate(f"issues/{w.number}/comments"))
        if MARKER.format(step=step) in comments:
            continue  # asked already
        who, steward = _who(config, w, step), _who(config, w, "steward")
        if not labelled:
            ensure_label(api, *LABEL)
            labelled = True
        if LABEL[0] not in w.labels:
            api.request("POST", f"issues/{w.number}/labels", {"labels": [LABEL[0]]})
        limit = config.review.waiting_days
        what = "suggestion" if w.kind == "suggestion" else "pull request"
        asked = step == "escalated" and steward and MARKER.format(step="steward") in comments
        if not who:
            ask = (f"This {what} has waited {w.days} working days for a decision (the aim is {limit}). Nobody is "
                   "set to be asked: give its module a steward, or set review.escalate_to in ontology.yaml.")
        elif step == "steward":
            ask = (f"{_mention(who)}, this {what} has waited {w.days} working days for a decision (the aim is "
                   f"{limit}). Could you decide, or say what it needs?")
        else:
            ask = (f"{_mention(who)}, this {what} has waited {w.days} working days for a decision"
                   + (f"; its module's steward ({_mention(steward)}) has been asked" if asked else "")
                   + ". Could you help decide?")
        api.request("POST", f"issues/{w.number}/comments", {"body": f"{MARKER.format(step=step)}\n{ask}"})
        if w.kind == "pull request" and who:
            name = who.lstrip("@")
            reviewers = {"team_reviewers": [name.split("/", 1)[1]]} if "/" in name else {"reviewers": [name]}
            try:
                api.request("POST", f"pulls/{w.number}/requested_reviewers", reviewers)
            except GitHubError:
                pass  # the author themselves, or no access: the mention still asks
        done.append(f"#{w.number} ({w.days} working days): asked {who or 'nobody (none set)'}")
    return done


def render(config: Config, items: list[Waiting], fmt: str = "text") -> str:
    limit = config.review.waiting_days
    if not items:
        return "Nothing waits for a decision."
    over = [w for w in items if w.days > limit]
    lines = [f"{len(items)} waiting for a decision, {len(over)} longer than {limit} working days."]
    for w in items:
        module = f" [{config.module(w.module).title}]" if w.module else ""
        flag = "!" if w.days > limit else " "
        if fmt == "markdown":
            lines.append(f"- {'**' if w.days > limit else ''}{w.days} working days{'**' if w.days > limit else ''}: "
                         f"[{w.title}]({w.url}) ({w.kind}){module}")
        else:
            lines.append(f"{flag} {w.days:>3}  #{w.number} {w.kind}: {w.title}{module}")
    return "\n".join(lines)
