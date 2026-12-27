"""Link a feedback issue to its term and steward (used by the feedback-triage workflow)."""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field

from rdflib import URIRef

from ..files.project import LoadedProject
from ..model.experts import experts_of, mentions

# What the feedback bot writes in issues of senders who asked to be emailed (worker.js).
EMAILED = "the sender asked to be emailed about replies"


@dataclass
class TriageResult:
    found: bool
    concept: str = ""
    label: str = ""
    module: str = ""
    steward: str = ""
    message: str = ""
    experts: list[str] = field(default_factory=list)  # the term's experts (@name), mentioned in the message

    @property
    def assignee(self) -> str:
        s = self.steward.strip()
        return s[1:] if s.startswith("@") else ""

    def github_output(self) -> str:
        delim = f"EOF_{uuid.uuid4().hex}"
        lines = [
            f"found={'true' if self.found else 'false'}",
            f"concept={self.concept}",
            f"module={self.module}",
            f"assignee={self.assignee}",
            f"message<<{delim}",
            self.message,
            delim,
        ]
        return "\n".join(lines) + "\n"


WEBSITE_MARKER = "<!-- termloom:website-form -->"  # added by the feedback bot
TITLE_PREFIX = re.compile(r"^\s*\[[^\]]*\]\s*(?:under\s+)?", re.IGNORECASE)


def _from_title(project: LoadedProject, concepts: set, title: str) -> list[URIRef]:
    """Terms whose name (in any language) equals the issue title without its "[change]" prefix."""
    name = TITLE_PREFIX.sub("", title).strip().casefold()
    if not name:
        return []
    from rdflib.namespace import SKOS

    return sorted({s for s, o in project.data.subject_objects(SKOS.prefLabel)
                   if isinstance(s, URIRef) and s in concepts and str(o).strip().casefold() == name})


def _and(xs: list[str]) -> str:
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


def _article(project: LoadedProject, body: str) -> TriageResult | None:
    """Feedback about an article: thanks its sender, and goes to the steward of the module it is in (its first folder, else
    its main subject's)."""
    from .reviews import parse_sections
    from .suggestions import article_meant

    cfg = project.config
    term = parse_sections(body).get("Term", "")
    found = article_meant(cfg, term)
    if found is None:
        return None
    path, title = found
    folders = path[len(cfg.articles_path) + 1:].split("/")[:-1]
    module = next((m for m in cfg.modules if folders and m.id == folders[0]), None)
    if module is None:
        for iri in re.findall(r"\((https?://[^\s()]+)\)", term):
            file = project.file_of(URIRef(iri))
            module = cfg.module_for_path(file) if file else next((m for m in cfg.modules if cfg.scheme_iri(m.id) == iri), None)
    steward = module.steward if module else ""
    parts = [f"Thanks for your feedback on the article **{title}**."]
    if module:
        parts.append(f"It belongs to the *{module.title}* module" + (f", maintained by {steward}." if steward else "."))
    parts.append(_replies(body))
    return TriageResult(True, "", title, module.id if module else "", steward, " ".join(parts))


def _replies(body: str) -> str:
    if WEBSITE_MARKER in body and EMAILED in body:
        return "We'll reply on this page, and you'll get an email for each reply and when it is closed."
    if WEBSITE_MARKER in body:
        return "We'll reply on this page; bookmark it to check back, as you won't get a notification."
    return "We'll follow up here; you'll be notified of replies and when a change is published."


def triage(project: LoadedProject, body: str, title: str = "") -> TriageResult:
    from ..model.ontology import classes, individuals, module_of, properties

    cfg = project.config
    if about := _article(project, body):
        return about
    concepts = set(project.concepts())
    ontology = {*classes(cfg, project.data), *properties(cfg, project.data), *individuals(cfg, project.data)}
    namespaces = "|".join(re.escape(ns) for ns in sorted(set(cfg.namespaces), key=len, reverse=True))
    candidates = [URIRef(i.rstrip(".")) for i in re.findall(f"(?:{namespaces})" + r"[A-Za-z0-9_\-.]+", body)]
    found = [n for n in candidates if n in concepts or n in ontology]
    if not found and title:
        matches = _from_title(project, concepts, title)
        found = matches if len(matches) == 1 else []
    for node in found:
        module = module_of(cfg, project.data, node) if node in ontology else None
        file = project.file_of(node)
        if module is None and file is not None:
            module = cfg.module_for_path(file)
        label = project.label(node)
        steward = module.steward if module else ""
        from .ai import is_ai

        if is_ai(body):
            who = f", maintained by {steward}" if steward else ""
            text = (f"An AI suggestion for **{label}**" + (f" in the *{module.title}* module{who}" if module else "")
                    + ". A person decides: add the label `accepted` to turn it into a pull request, or close it.")
            return TriageResult(True, str(node), label, module.id if module else "", steward, text)
        parts = [f"Thanks for your feedback on **{label}**."]
        if module:
            parts.append(f"It belongs to the *{module.title}* module" + (f", maintained by {steward}." if steward else "."))
        experts = [x for x in mentions(experts_of(project.data, node, cfg.github.web_url)) if x.casefold() != steward.strip().casefold()]
        if experts:
            parts.append(f"{_and(experts)}, who know{'s' if len(experts) == 1 else ''} this term well: could you have a look?")
        parts.append(_replies(body))
        return TriageResult(True, str(node), label, module.id if module else "", steward, " ".join(parts), experts)
    return TriageResult(False, message="No known term found in this issue.")


def apply_triage(api, issue: int | str, result: TriageResult) -> list[str]:
    """Label the issue with its module, assign the steward and post the acknowledgement."""
    from ..adapters.github_api import GitHubError, ensure_label

    done = []
    if result.module:
        label = f"module:{result.module}"
        ensure_label(api, label, description="Feedback about this module")
        api.request("POST", f"issues/{issue}/labels", {"labels": [label]})
        done.append(f"labelled {label}")
    if result.assignee:
        try:
            api.request("POST", f"issues/{issue}/assignees", {"assignees": [result.assignee]})
            done.append(f"assigned {result.assignee}")
        except GitHubError as e:  # e.g. the steward has no access to the repository
            done.append(f"could not assign {result.assignee}: {e}")
    api.request("POST", f"issues/{issue}/comments", {"body": result.message})
    done.append("acknowledged")
    return done
