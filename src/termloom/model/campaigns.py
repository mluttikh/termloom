"""The review campaigns of a project: reading reviews/<id>.yaml. reviews.py has what they look like, and runs them."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date

import yaml
from rdflib import URIRef
from rdflib.namespace import SKOS

from ..files.namespaces import STATUSES
from ..files.project import LoadedProject, status_of

REVIEW_DIR = "reviews"
ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")


@dataclass
class Campaign:
    id: str
    title: str
    description: str = ""
    deadline: date | None = None
    reviewers: list[str] = field(default_factory=list)
    module: str = ""
    status: str = ""
    ids: list[str] = field(default_factory=list)
    closed: bool = False
    cards: bool = False  # ask with review cards (yes/no questions) instead of one verdict per term
    terms: list[URIRef] = field(default_factory=list)  # resolved
    file: str = ""

    @property
    def label(self) -> str:
        return f"review:{self.id}"

    def active(self, today: date | None = None) -> bool:
        today = today or date.today()
        return not self.closed and (self.deadline is None or today <= self.deadline)

    @property
    def page(self) -> str:
        return f"r/{self.id}.html"


@dataclass
class CampaignProblem:
    file: str
    message: str


def load_campaigns(project: LoadedProject) -> tuple[list[Campaign], list[CampaignProblem]]:
    cfg = project.config
    folder = cfg.root / REVIEW_DIR
    campaigns, problems = [], []
    if not folder.is_dir():
        return campaigns, problems
    concepts = set(project.concepts())
    for path in sorted(folder.glob("*.yaml")):
        rel = f"{REVIEW_DIR}/{path.name}"
        cid = path.stem
        try:
            raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        except yaml.YAMLError as e:
            problems.append(CampaignProblem(rel, f"could not be read: {e}"))
            continue
        if not ID_PATTERN.match(cid):
            problems.append(CampaignProblem(rel, "the file name must be lowercase letters, digits and dashes (max 41)."))
            continue
        if not raw.get("title"):
            problems.append(CampaignProblem(rel, "has no title."))
        deadline = raw.get("deadline")
        if deadline is not None and not isinstance(deadline, date):
            try:
                deadline = date.fromisoformat(str(deadline))
            except ValueError:
                problems.append(CampaignProblem(rel, f"deadline '{deadline}' is not a date like 2027-01-31."))
                deadline = None
        sel = raw.get("terms") or {}
        c = Campaign(
            id=cid, title=str(raw.get("title") or cid), description=str(raw.get("description") or ""),
            deadline=deadline, reviewers=[str(r) for r in raw.get("reviewers") or []],
            module=str(sel.get("module") or ""), status=str(sel.get("status") or ""),
            ids=[str(i) for i in sel.get("ids") or []], closed=bool(raw.get("closed")), cards=raw.get("cards") is True,
            file=rel,
        )
        if c.module:
            try:
                cfg.module(c.module)
            except Exception:  # noqa: BLE001 (any reason: there is no such module)
                problems.append(CampaignProblem(rel, f"unknown module '{c.module}'."))
        if c.status and c.status not in STATUSES:
            problems.append(CampaignProblem(rel, f"unknown status '{c.status}' (use {', '.join(STATUSES)})."))
        chosen = []
        if c.ids:
            for i in c.ids:
                iri = URIRef(i if "://" in i else cfg.concept_iri(i))
                if iri in concepts:
                    chosen.append(iri)
                else:
                    problems.append(CampaignProblem(rel, f"unknown term '{i}'."))
        else:
            chosen = sorted(concepts, key=str)
        if c.module:
            scheme = URIRef(cfg.scheme_iri(c.module))
            chosen = [t for t in chosen if (t, None, None) in project.data and
                      scheme in set(project.data.objects(t, SKOS.inScheme))]
        if c.status:
            chosen = [t for t in chosen if status_of(project.data, t) == c.status]
        if not (c.module or c.status or c.ids):
            problems.append(CampaignProblem(rel, "selects no terms: give terms.module, terms.status or terms.ids."))
            chosen = []
        elif not chosen:
            problems.append(CampaignProblem(rel, "selects no terms."))
        c.terms = sorted(chosen, key=lambda t: project.label(t).lower())
        campaigns.append(c)
    return campaigns, problems
