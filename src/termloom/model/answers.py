"""The answers to the terms that data asks for.

A data team marks a column that needs a term the vocabulary doesn't have, and its binding manifest lists it under
`wanted`. The vocabulary's stewards answer each request: with a term (a new one, or one that was there already), or with
a no and why. The answers to a source are in data/<source>.answers.json, beside its pinned manifest (data.py), so an
answer is reviewed in the same pull request as the term:

    {"InventorySnapshot.quantity_on_hand": {"asked": "The number of units of a SKU in stock at one moment",
                                            "term": "https://example.org/acme/def/quantity-on-hand"},
     "Party.fax_number": {"asked": "...", "no": "Nobody at Acme uses it any more."}}

An answer is to the words of a request (`asked`): once the data team asks something else for the column, the request is
open again. So it is when the term is gone. The digest gives the answers to the data teams (digest.py), and `termloom data
pull` takes out those whose request is no longer in the manifest. The editor writes the same file (datause.js).
"""

from __future__ import annotations

import json
import re
from typing import TYPE_CHECKING

from rdflib import Literal, URIRef
from rdflib.namespace import DCTERMS, OWL

from ..files.project import status_of

if TYPE_CHECKING:
    from collections.abc import Callable
    from pathlib import Path

    from ..files.config import Config
    from ..files.project import LoadedProject

FILE = re.compile(r"data/([A-Za-z0-9][A-Za-z0-9._-]*)\.answers\.json")
RETIRED = ("deprecated", "withdrawn")


class AnswersError(Exception):
    """An answers file that can't be read."""


def answers_file(config: Config, source: str) -> Path:
    return config.root / "data" / f"{source}.answers.json"


def request_id(wanted: dict) -> str:
    """What a request goes by: the producer's name for the table or column, or else its name in the database."""
    return str(wanted.get("id") or wanted.get("column") or wanted.get("table") or "")


def asked(wanted: dict) -> str:
    return str(wanted.get("description") or "")


def check(text: str) -> dict[str, dict[str, str]]:
    """The answers in a file, by request; AnswersError says what is wrong with it."""
    try:
        found = json.loads(text)
    except ValueError as exc:
        raise AnswersError(f"it isn't JSON: {exc}") from exc
    if not isinstance(found, dict):
        raise AnswersError("it isn't an object with an answer per request")
    for key, a in found.items():
        if not (isinstance(a, dict) and set(a) in ({"asked", "term"}, {"asked", "no"})
                and all(isinstance(x, str) for x in a.values()) and (a.get("term") or a.get("no"))):
            raise AnswersError(f"the answer to {key} needs 'asked', and 'term' (an IRI) or 'no' (why)")
        if "term" in a and not re.fullmatch(r"[A-Za-z][A-Za-z0-9+.-]*:[^\s<>\"]+", a["term"]):
            raise AnswersError(f"the answer to {key} isn't an IRI: {a['term']}")
    return found


def dumps(answers: dict[str, dict[str, str]]) -> str:
    """The file's text, as the editor writes it too (datause.js): sorted, so two answers never move a third."""
    tidy = {k: {f: answers[k][f] for f in ("asked", "term", "no") if f in answers[k]} for k in sorted(answers)}
    return json.dumps(tidy, ensure_ascii=False, indent=1) + "\n"


def read(config: Config, source: str) -> dict[str, dict[str, str]]:
    path = answers_file(config, source)
    if not path.is_file():
        return {}
    try:
        return check(path.read_text(encoding="utf-8"))
    except (AnswersError, UnicodeDecodeError) as exc:
        raise AnswersError(f"{config.rel(path)}: {exc}") from exc


def write(config: Config, source: str, answers: dict[str, dict[str, str]]) -> Path:
    """Save them; without any, there is no file."""
    path = answers_file(config, source)
    if answers:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(dumps(answers), encoding="utf-8")
    else:
        path.unlink(missing_ok=True)
    return path


def standing(project: LoadedProject, iri: str) -> str:
    """The term an answer gives now: itself, what replaced it, or "" when it is gone or retired without one
    replacement. One from outside the vocabulary stands as it is."""
    cfg, g, seen = project.config, project.data, set()
    while iri not in seen:
        seen.add(iri)
        node = URIRef(iri)
        if project.file_of(node) is None:
            return "" if iri.startswith((cfg.base_iri, cfg.ontology_ns, cfg.individuals_ns)) else iri
        if status_of(g, node) not in RETIRED and (node, OWL.deprecated, Literal(True)) not in g:
            return iri
        instead = [str(o) for o in g.objects(node, DCTERMS.isReplacedBy) if isinstance(o, URIRef)]
        if len(instead) != 1:
            return ""
        iri = instead[0]
    return ""


def answer_to(project: LoadedProject, answers: dict[str, dict[str, str]], wanted: dict) -> dict[str, str] | None:
    """The answer to a request: {"term": IRI} or {"no": why}, or None while it is open."""
    found = answers.get(request_id(wanted))
    if found is None or found["asked"] != asked(wanted):
        return None
    if "no" in found:
        return {"no": found["no"]}
    term = standing(project, found["term"])
    return {"term": term} if term else None


def settle(answers: dict[str, dict[str, str]], wanted: list[dict], before: list[dict],
           name_of: Callable[[str], str] = str) -> tuple[dict[str, dict[str, str]], list[str]]:
    """The answers to keep with a new manifest, and what became of the others, in words. One goes when its request was in
    the manifest `before` and isn't any more. One that was given ahead, from the data team's own editor (beside.py),
    waits for a manifest that asks for it."""
    now, was = ({request_id(w): asked(w) for w in some} for some in (wanted, before))
    kept, said = {}, []
    for key, a in answers.items():
        if now.get(key) == a["asked"] or was.get(key) != a["asked"]:
            kept[key] = a
        elif key in now:
            said.append(f"asked again, in other words: {key}")
        else:
            said.append(f"no longer asked for: {key}, which was answered with "
                        + (name_of(a["term"]) if "term" in a else f"a no ({a['no']})"))
    return kept, said
