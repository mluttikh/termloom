"""Turn an accepted suggestion into a pull request.

A maintainer adds the label `accepted` to a feedback issue (a suggested change, or a proposed new
term); the accept-suggestion workflow then runs `termloom suggestion apply`, which:

1. reads the suggestion from the issue (the layout of the website's forms and the issue forms),
2. makes the change in the term files (or explains why it can't be done automatically),
3. commits it on the branch `suggestion/issue-N` (GitHub signs the commit; the person who made the
   suggestion is credited as co-author), and opens a pull request that closes the issue,
4. starts the checks and the preview on it (GitHub doesn't run workflows for pull requests that a
   workflow opened).

If the repository doesn't let workflows open pull requests, the issue gets a link that opens the
pull request with one click instead.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import quote, urlencode

from rdflib import Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, SKOS
from rdflib.term import Node

from .config import Config
from .experts import handle as expert_handle
from .experts import iri_of as expert_iri
from .github_api import may_write
from .namespaces import CMNS_AV, DCAT
from .project import LoadedProject
from .reviews import parse_sections
from .triage import WEBSITE_MARKER, triage

ACCEPT_LABEL = "accepted"
MARKER = "suggestion"  # the sticky comment on the issue
WORKFLOWS_TO_START = ("ontology-checks.yml", "pr-preview.yml")
APPLICABLE = {"definition": "Definition", "name": "Name", "synonyms": "Synonyms",
              "broader": "Broader term (place in the hierarchy)", "related": "Related terms", "usage": "Usage rule",
              "several": "Several changes (listed)"}  # from the website's Suggest mode (editor/suggest.js)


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
    synonyms: list[str] = field(default_factory=list)
    example: str = ""
    author: str = ""  # GitHub login, "" when sent from the website
    author_id: int = 0
    website_name: str = ""
    ai: str = ""  # the model, when an AI drafted it (termloom suggest --issues)
    ai_task: str = ""  # what it was asked to draft (ai.py Draft.kind)
    ai_prompt: str = ""
    ai_edited: bool = False  # a person changed the draft in the issue before it was accepted


@dataclass
class Plan:
    files: dict[Path, str]  # absolute path -> new content
    title: str  # commit headline and pull request title
    details: list[str]  # markdown lines for the pull request


def _clean(text: str) -> str:
    """Undo the feedback bot's protection against mentions, and drop wrapping quotes."""
    s = (text or "").replace("@\u200b", "@").strip()
    pairs = {'"': '"', "'": "'", "“": "”", "‘": "’", "„": "“"}
    if len(s) > 1 and s[0] in pairs and s[-1] == pairs[s[0]] and s[0] not in s[1:-1]:
        s = s[1:-1].strip()
    return s


def _one_line(text: str) -> str:
    return re.sub(r"\s+", " ", _clean(text))


def _items(text: str) -> list[str]:
    """Names separated by semicolons or lines (or commas, when neither is used)."""
    s = _clean(text)
    parts = re.split(r"[;\n]", s) if re.search(r"[;\n]", s) else s.split(",")
    out = []
    for p in parts:
        p = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s+", "", p)  # list bullets
        p = _one_line(p)
        if p and p not in out:
            out.append(p)
    return out


def quote_user_text(text: str) -> str:
    """Text from an issue, shown in a pull request: as a quote, and without notifying anyone."""
    s = re.sub(r"@(?=[A-Za-z0-9])", "@\u200b", (text or "").strip())
    return "\n".join("> " + line for line in s.splitlines()) or "> (empty)"


def _field_key(text: str) -> str:
    t = text.strip().lower()
    for key in APPLICABLE:
        if t.startswith((key, key.rstrip("s"))):
            return key
    return t


def parse_suggestion(project: LoadedProject, issue: dict) -> Suggestion:
    labels = {lab["name"] if isinstance(lab, dict) else lab for lab in issue.get("labels", [])}
    body, title = issue.get("body") or "", issue.get("title") or ""
    sections = parse_sections(body)
    user = issue.get("user") or {}
    from_website = WEBSITE_MARKER in body
    from .ai import ai_marker
    from .provenance import digest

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
        s.synonyms = _items(sections.get("Other names people use", ""))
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
        result = triage(project, body, title)
        if not result.found:
            raise SuggestionError("I can't tell which term this suggestion is about. Put the term's name or "
                                  "address in the *Term* field of the issue.")
        s.term = URIRef(result.concept)
        s.what = _field_key(sections.get("What should change?", ""))
        s.text = sections.get("Your suggestion", "")
        s.current = sections.get("Current definition", "")
        s.why = sections.get("Why?", "")
        if not _clean(s.text):
            raise SuggestionError("The suggestion itself (*Your suggestion*) is empty.")
    else:
        raise SuggestionError("Only suggested changes and proposed new terms can be turned into a pull request.",
                              editable=False)
    return s


def find_term(project: LoadedProject, ref: str) -> URIRef:
    """A term named in an issue: its address, id, or name in any language (also 'Name (address)')."""
    cfg = project.config
    concepts = set(project.concepts())
    ref = _one_line(ref)
    for iri in re.findall(re.escape(cfg.base_iri) + r"[A-Za-z0-9_\-.]+", ref):
        if URIRef(iri.rstrip(".")) in concepts:
            return URIRef(iri.rstrip("."))
    name = re.sub(r"\s*\(https?://[^)]*\)\s*$", "", ref).strip()
    key = name.casefold()
    if cfg.prefix and key.startswith(cfg.prefix.casefold() + ":"):
        key = key[len(cfg.prefix) + 1:]
    by_id = [c for c in concepts if str(c)[len(cfg.base_iri):].casefold() == key]
    if len(by_id) == 1:
        return by_id[0]
    found = sorted({c for c in concepts for p in (SKOS.prefLabel, SKOS.altLabel)
                    for o in project.data.objects(c, p) if str(o).strip().casefold() == key}, key=str)
    preferred = [c for c in found if any(str(o).strip().casefold() == key for o in project.data.objects(c, SKOS.prefLabel))]
    if len(preferred) == 1:
        return preferred[0]
    if len(found) == 1:
        return found[0]
    if found:
        names = ", ".join(f"{project.label(c)} ({project.curie(c)})" for c in found)
        raise SuggestionError(f"'{name}' could mean more than one term: {names}. Write the one that is meant.")
    raise SuggestionError(f"There is no term called '{name}'.")


# -- several changes, from Suggest mode -------------------------------------------------------------

@dataclass
class Change:
    """One line of a list of changes (editor/suggest.js changeLines): set a text, or add or remove a value."""

    op: str  # set | add | remove
    field: str  # name, definition, scope note, synonym, example, usage rule, broader term, related term, expert, source
    lang: str = ""
    value: str = ""  # "" with set: remove the text in that language
    line: str = ""


SET_FIELDS = {"name": SKOS.prefLabel, "definition": SKOS.definition, "scope note": SKOS.scopeNote}
LIST_FIELDS = {"synonym": SKOS.altLabel, "example": SKOS.example, "usage rule": CMNS_AV.usageNote}
REF_FIELDS = {"broader term": SKOS.broader, "related term": SKOS.related}
_CHANGE = re.compile(r'^(?:(add|remove) )?(name|definition|scope note|synonym|example|usage rule|broader term|related term|expert|source)'
                     r'(?: \(([A-Za-z][A-Za-z0-9-]*)\))?: (.+)$', re.IGNORECASE)


def parse_changes(text: str) -> list[Change]:
    """The changes listed in a suggestion. Raises SuggestionError for a line it doesn't understand."""
    import json

    out = []
    for raw in (text or "").replace("@\u200b", "@").splitlines():
        line = re.sub(r"^\s*[-*•]\s*", "", raw).strip()
        if not line:
            continue
        m = _CHANGE.match(line)
        if not m:
            raise SuggestionError(f"I don't understand the change *{line}*. Each line should look like "
                                  '`- Definition (en): "..."` or `- Add synonym (en): "..."`.')
        op, fld, lang, value = (m.group(1) or "set").lower(), m.group(2).lower(), m.group(3) or "", m.group(4).strip()
        if (op == "set") != (fld in SET_FIELDS) or (fld not in REF_FIELDS and fld not in ("expert", "source") and not lang):
            raise SuggestionError(f"I don't understand the change *{line}*.")
        if value.lower() == "none" and op == "set":
            value = ""
        else:
            try:
                value = json.loads(value) if value.startswith('"') else value
            except ValueError:
                raise SuggestionError(f"The text in *{line}* isn't quoted properly.") from None
            value = _one_line(str(value))
            if not value:
                raise SuggestionError(f"The change *{line}* has no text.")
        out.append(Change(op, fld, lang, value, line))
    if not out:
        raise SuggestionError("The list of changes is empty.")
    return out


def _plan_several(project: LoadedProject, s: Suggestion, t: URIRef, path: Path, g: Graph) -> Plan:
    cfg = project.config
    name, default = project.label(t), cfg.default_language
    files = {path: g}
    details: list[str] = []

    def graph_of(other: URIRef) -> tuple[Path, Graph] | None:
        p = project.file_of(other)
        if p is None or p not in project.files:
            return None
        if p not in files:
            files[p] = Graph() + project.files[p]
        return p, files[p]

    for c in parse_changes(s.text):
        if c.lang and c.lang not in cfg.languages:
            raise SuggestionError(f"*{c.line}*: the vocabulary has no language '{c.lang}' "
                                  f"(it has {', '.join(cfg.languages)}).")
        if c.field in SET_FIELDS:
            p = SET_FIELDS[c.field]
            # The text the page shows is the first in sorted order; a term with more (the form warns) keeps the others.
            old = sorted(_literals(g, t, p, c.lang), key=str)
            if not c.value and c.lang == default and c.field != "scope note":
                raise SuggestionError(f"*{c.line}*: the {c.field} in the main language can't be removed, only changed.")
            if old and c.value and str(old[0]) == c.value:
                continue  # already so
            for o in old[:1]:
                g.remove((t, p, o))
            if c.value:
                g.add((t, p, Literal(c.value, lang=c.lang)))
            if c.field == "name" and c.value:
                _renamed(g, t, old[:1] if c.lang == default else [], c.value, c.lang)
            before = str(old[0]) if old else "(none)"
            details.append(f"- {c.field.capitalize()} ({c.lang}): {before} → {c.value or '(none)'}")
        elif c.field in LIST_FIELDS:
            p = LIST_FIELDS[c.field]
            have = [o for o in _literals(g, t, p, c.lang) if str(o).casefold() == c.value.casefold()]
            if c.op == "add":
                names = [str(o).casefold() for o in _literals(g, t, SKOS.prefLabel, c.lang)] if c.field == "synonym" else []
                if have or c.value.casefold() in names:
                    continue
                g.add((t, p, Literal(c.value, lang=c.lang)))
            else:
                if not have:
                    raise SuggestionError(f"*{c.line}*: {name} has no {c.field} \"{c.value}\" in '{c.lang}'.")
                for o in have:
                    g.remove((t, p, o))
            details.append(f"- {c.op.capitalize()} {c.field} ({c.lang}): {c.value}")
        elif c.field == "source":  # a web address is a link; a text has no language (a title, a standard)
            have = [o for o in g.objects(t, DCTERMS.source) if str(o).casefold() == c.value.casefold()]
            if c.op == "add":
                if have:
                    continue
                g.add((t, DCTERMS.source, URIRef(c.value) if re.fullmatch(r"https?://\S+", c.value) else Literal(c.value)))
            else:
                if not have:
                    raise SuggestionError(f"*{c.line}*: {name} has no source \"{c.value}\".")
                for o in have:
                    g.remove((t, DCTERMS.source, o))
            details.append(f"- {c.op.capitalize()} source: {c.value}")
        elif c.field == "expert":
            who = expert_iri(c.value, cfg.github.web_url)
            if not who:
                raise SuggestionError(f"*{c.line}*: '{c.value}' isn't a GitHub user or team. Write @name.")
            if c.op == "add":
                if (t, DCAT.contactPoint, URIRef(who)) in g:
                    continue
                g.add((t, DCAT.contactPoint, URIRef(who)))
            else:
                if (t, DCAT.contactPoint, URIRef(who)) not in g:
                    raise SuggestionError(f"*{c.line}*: {c.value} isn't an expert of {name}.")
                g.remove((t, DCAT.contactPoint, URIRef(who)))
            details.append(f"- {c.op.capitalize()} expert: {expert_handle(who, cfg.github.web_url)}")
        else:
            p = REF_FIELDS[c.field]
            other = find_term(project, c.value)
            label = project.label(other)
            if c.op == "add":
                if other == t or (c.field == "broader term" and other in _descendants(project, t)):
                    raise SuggestionError(f"*{c.line}*: '{label}' is {'the term itself' if other == t else 'below this term'}; "
                                          "putting the term under it would make a loop.")
                if (t, p, other) in g or (p == SKOS.related and (other, p, t) in project.data):
                    continue
                g.add((t, p, other))
                if p == SKOS.broader:
                    g.remove((t, SKOS.topConceptOf, None))
            else:
                found = (t, p, other) in g
                g.remove((t, p, other))
                if p == SKOS.related and (other, p, t) in project.data and (where := graph_of(other)):
                    where[1].remove((other, p, t))
                    found = True
                if not found:
                    raise SuggestionError(f"*{c.line}*: '{label}' isn't a {c.field} of {name}.")
                if p == SKOS.broader and not list(g.objects(t, SKOS.broader)):  # a top term of its module now
                    for scheme in g.objects(t, SKOS.inScheme):
                        g.add((t, SKOS.topConceptOf, scheme))
            details.append(f"- {c.op.capitalize()} {c.field}: {label}")
    if not details:
        raise SuggestionError("The term already looks like this: nothing changes.")
    title = f'Change "{name}"' + (f" ({len(details)} changes)" if len(details) > 1 else "")
    return Plan({p: _serialize(cfg, x) for p, x in files.items()}, title, ["**Changes**", "", *details])


# -- making the change ------------------------------------------------------------------------------

def _serialize(config: Config, g: Graph) -> str:
    from .fmt import prefixes_for
    from .turtle import serialize

    return serialize(g, prefixes_for(config, g), config.languages)


def _literals(g: Graph, s, p, lang: str) -> list[Literal]:
    return [o for o in g.objects(s, p) if isinstance(o, Literal) and (o.language or "") == lang]


def _renamed(g: Graph, t: URIRef, old: list[Literal], new: str, lang: str) -> list[str]:
    """After a rename: the new name is no longer another name, and the old ones become other names, because people
    still search for them (editor/model.js renamed does the same). Returns the names added."""
    for o in _literals(g, t, SKOS.altLabel, lang):
        if str(o).casefold() == new.casefold():
            g.remove((t, SKOS.altLabel, o))
    kept = []
    for o in map(str, old):
        names = {str(x).casefold() for p in (SKOS.prefLabel, SKOS.altLabel, SKOS.hiddenLabel) for x in _literals(g, t, p, lang)}
        if o.casefold() not in names:
            g.add((t, SKOS.altLabel, Literal(o, lang=lang)))
            kept.append(o)
    return kept


def _suggested_for(definitions: list[Literal], current: str) -> Literal | None:
    """The definition a suggestion replaces: the one its sender saw (`current`), or the first when it doesn't say."""
    if len(definitions) < 2 or not _clean(current):
        return definitions[0] if definitions else None
    for o in definitions:
        if _one_line(str(o)) == _one_line(current):
            return o
    raise SuggestionError(f"The term has {len(definitions)} definitions, and *Current definition* is none of them. "
                          "Put the definition to replace in that field: "
                          + "; ".join(f'"{_one_line(str(o))}"' for o in definitions) + ".")


def _descendants(project: LoadedProject, term: URIRef) -> set:
    out: set[Node] = set()
    todo: list[Node] = [term]
    while todo:
        for child in project.data.subjects(SKOS.broader, todo.pop()):
            if child not in out:
                out.add(child)
                todo.append(child)
    return out


def plan_change(project: LoadedProject, s: Suggestion) -> Plan:
    if s.kind == "new-term":
        return _plan_new_term(project, s)
    cfg = project.config
    lang = cfg.default_language
    t = s.term
    path = project.file_of(t) if t is not None else None
    if t is None or path is None or path not in project.files:
        raise SuggestionError("The term's file can't be found.")
    g = Graph() + project.files[path]
    name = project.label(t)
    details: list[str] = []

    if s.what == "several":
        return _plan_several(project, s, t, path, g)
    if s.what == "definition":
        new = _one_line(s.text)
        have = sorted(_literals(g, t, SKOS.definition, lang), key=str)
        old = _suggested_for(have, s.current)
        if any(str(o) == new for o in have):
            raise SuggestionError("The suggested definition is the same as the current one." if str(old) == new
                                  else "The term already has the suggested definition, beside the current one.")
        if old is not None:
            g.remove((t, SKOS.definition, old))
        g.add((t, SKOS.definition, Literal(new, lang=lang)))
        title = f'Change the definition of "{name}"'
        details += ["**Definition**", "", f"- Before: {old if old is not None else '(none)'}", f"- After: {new}",
                    *(f"- Stays as it is: {o}" for o in have if o != old)]
    elif s.what == "name":
        new = _one_line(s.text)
        if len(new) > 120:
            raise SuggestionError("The suggested name is very long; put only the new name in *Your suggestion*.")
        old = _literals(g, t, SKOS.prefLabel, lang)
        if old and str(old[0]) == new:
            raise SuggestionError("The suggested name is the same as the current one.")
        for o in old:
            g.remove((t, SKOS.prefLabel, o))
        g.add((t, SKOS.prefLabel, Literal(new, lang=lang)))
        kept = _renamed(g, t, old, new, lang)
        title = f'Rename "{name}" to "{new}"'
        details += ["**Name**", "", f"- Before: {', '.join(map(str, old)) or '(none)'}", f"- After: {new}"]
        if kept:
            details.append("- The old name stays as another name, so people still find the term under it.")
    elif s.what == "synonyms":
        existing = {str(o).casefold() for p in (SKOS.prefLabel, SKOS.altLabel) for o in _literals(g, t, p, lang)}
        added = [x for x in _items(s.text) if x.casefold() not in existing]
        if not added:
            raise SuggestionError("The suggested other names are already there.")
        for x in added:
            g.add((t, SKOS.altLabel, Literal(x, lang=lang)))
        title = f'Add {"other names" if len(added) > 1 else "another name"} to "{name}"'
        details += ["**Other names added**", "", *(f"- {x}" for x in added)]
    elif s.what == "usage":  # one rule per line
        have = {str(o).casefold() for o in _literals(g, t, CMNS_AV.usageNote, lang)}
        added = [x for x in dict.fromkeys(_one_line(line) for line in _clean(s.text).splitlines()) if x and x.casefold() not in have]
        if not added:
            raise SuggestionError("Write the usage rule in *Your suggestion*." if not _clean(s.text)
                                  else "The suggested usage rule is already there.")
        for x in added:
            g.add((t, CMNS_AV.usageNote, Literal(x, lang=lang)))
        title = f'Add {"usage rules" if len(added) > 1 else "a usage rule"} to "{name}"'
        details += ["**Usage rules added**", "", *(f"- {x}" for x in added),
                    "", "A usage rule changes what AI assistants are told: the module's steward approves it."]
    elif s.what == "broader":
        refs = _items(s.text)
        if not refs:
            raise SuggestionError("Name the broader term in *Your suggestion*.")
        parents = [find_term(project, r) for r in refs]
        below = _descendants(project, t)
        for p in parents:
            if p == t or p in below:
                raise SuggestionError(f"'{project.label(p)}' is {'the term itself' if p == t else 'below this term'}; "
                                      "putting the term under it would make a loop.")
        before = sorted(project.label(o) for o in g.objects(t, SKOS.broader))
        g.remove((t, SKOS.broader, None))
        g.remove((t, SKOS.topConceptOf, None))
        for p in parents:
            g.add((t, SKOS.broader, p))
        after = [project.label(p) for p in parents]
        title = f'Move "{name}" under "{after[0]}"' if len(after) == 1 else f'Change the broader terms of "{name}"'
        details += ["**Broader term**", "", f"- Before: {', '.join(before) or '(none: a top term)'}",
                    f"- After: {', '.join(after)}"]
    elif s.what == "related":
        others = [find_term(project, r) for r in _items(s.text)]
        new = [o for o in others if o != t and (t, SKOS.related, o) not in g and (o, SKOS.related, t) not in project.data]
        if not new:
            raise SuggestionError("These terms are already related.")
        for o in new:
            g.add((t, SKOS.related, o))
        title = f'Relate "{name}" to ' + ", ".join(f'"{project.label(o)}"' for o in new)
        details += ["**Related terms added**", "", *(f"- {project.label(o)}" for o in new)]
    else:
        kinds = ", ".join(v.split(" (")[0].lower() for v in APPLICABLE.values())
        raise SuggestionError(f"Suggestions of the kind *{s.what or 'unknown'}* can't be applied automatically "
                              f"(only {kinds}).", editable=False)
    return Plan({path: _serialize(cfg, g)}, title, details)


def _plan_new_term(project: LoadedProject, s: Suggestion) -> Plan:
    from .authoring import AuthoringError, ConceptSpec, _case_clash, _Resolver, build_concept, slugify

    cfg = project.config
    if s.term is not None:
        home = project.file_of(s.term)
        module = cfg.module_for_path(home) if home else None
    elif len(cfg.modules) == 1:
        module = cfg.modules[0]
    else:
        raise SuggestionError("Fill in the *Broader term*, so the new term gets a place (and a module).")
    if module is None:
        raise SuggestionError("The broader term's module can't be found.")
    cid = slugify(s.label)
    existing = {str(c)[len(cfg.base_iri):] for c in project.concepts()}
    if not cid:
        raise SuggestionError("The name of the new term has no letters or digits.")
    if cid in existing or _case_clash(cid, existing):
        raise SuggestionError(f"There is already a term with the identifier '{cid}'. Is it the same term?")
    same_name = [c for c in project.concepts() if any(str(o).casefold() == s.label.casefold()
                                                      for o in project.data.objects(c, SKOS.prefLabel))]
    if same_name:
        raise SuggestionError(f"There is already a term called '{s.label}' ({project.curie(same_name[0])}).")
    example, sources = s.example, []
    if re.fullmatch(r"https?://\S+", example):  # "Example or source": a web address is where it comes from
        example, sources = "", [example]
    spec = ConceptSpec(label=s.label, module=module.id, id=cid, definition=s.definition,
                       broader=[str(s.term)] if s.term is not None else [], synonyms=s.synonyms,
                       example=example, sources=sources)
    try:
        _, g = build_concept(cfg, spec, _Resolver(cfg))
    except AuthoringError as e:
        raise SuggestionError(str(e)) from e
    path = cfg.root / module.term_file(cid)
    if path.exists():
        raise SuggestionError(f"The file {module.term_file(cid)} already exists and holds other terms, so the new "
                              "term can't get its own file. Run 'termloom tidy' in the repository first, or add the "
                              "term by hand.", editable=False)
    details = [f"**New term** in the *{module.title}* module, as a draft", "",
               f"- Name: {s.label}", f"- Definition: {s.definition}"]
    if s.term is not None:
        details.append(f"- Broader term: {project.label(s.term)}")
    if s.synonyms:
        details.append(f"- Other names: {', '.join(s.synonyms)}")
    if example or sources:
        details.append(f"- {'Example' if example else 'Source'}: {example or sources[0]}")
    return Plan({path: _serialize(cfg, g)}, f'Add the term "{s.label}"', details)


def with_provenance(project: LoadedProject, plan: Plan, s: Suggestion, by: str = "") -> Plan:
    """The plan with the records of the AI text it brings in (provenance.py)."""
    from .provenance import files_for, prompt_of, records_for_plan, today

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
        from .provenance import TRAILER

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
    from .github_api import GitHubError

    try:
        api.request("DELETE", f"issues/{issue}/labels/{ACCEPT_LABEL}")
    except GitHubError:
        pass


def _editor_link(config: Config, s: Suggestion) -> str:
    from .pages import public_url

    site = public_url(config)
    if not site or s.term is None:
        return ""
    cid = str(s.term)[len(config.base_iri):]
    return f"{site}edit/#term={cid}" if s.kind == "change" else f"{site}edit/#new={cid}"


def apply_suggestion(api, config: Config, project: LoadedProject, number: int, by: str = "",
                     dry_run: bool = False) -> list[str]:
    """Do everything for one accepted issue. Returns a log; problems are explained on the issue."""
    from .github_api import GitHubError, upsert_comment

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


def accept_hint(project: LoadedProject, body: str, title: str) -> str:
    """For the acknowledgement on a new feedback issue: how maintainers turn it into a pull request."""
    t = title.lower()
    if t.startswith("[new term]"):
        kind = "new-term"
    elif t.startswith("[change]"):
        kind = "change"
        key = _field_key(parse_sections(body).get("What should change?", ""))
        if key not in APPLICABLE:
            return ("_Maintainers: make this change in the editor; this kind of suggestion can't be applied "
                    "automatically._")
    else:
        return ""
    return (f"_Maintainers: add the label **{ACCEPT_LABEL}** to turn this {'proposal' if kind == 'new-term' else 'suggestion'} "
            "into a pull request. You can edit it in this issue first._")
