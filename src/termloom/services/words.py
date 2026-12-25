"""What the words and the rules of termloom mean, in short, and where the documentation explains them in full: for
``termloom explain``, the MCP server and the website. The texts are the editor's own (editor/words.js, rules.json)."""

from __future__ import annotations

import functools
import json
import re
from dataclasses import dataclass
from difflib import get_close_matches

from .. import PACKAGE
from .validate import RULES, rule_page

DOCS = "https://mluttikh.github.io/termloom/"
WORDS_FILE = PACKAGE / "editor" / "words.js"


@dataclass(frozen=True)
class Explanation:
    """One word or rule, explained."""

    name: str
    text: str
    page: str
    formal: tuple[str, ...] = ()  # its names in SKOS, RDF Schema or OWL
    severity: str = ""  # of a rule
    fix: str = ""  # of a rule: how to repair what it finds

    def to_dict(self) -> dict:
        found = {"name": self.name, "formal_names": list(self.formal), "severity": self.severity, "explanation": self.text,
                 "fix": self.fix, "read_more": self.page}
        return {k: v for k, v in found.items() if v}


def _anchor(name: str) -> str:
    return name.lower().replace(",", "").replace(" ", "-")


@functools.cache
def words() -> dict[str, Explanation]:
    """The words of the forms, by name, in the order of the documentation."""
    text = WORDS_FILE.read_text(encoding="utf-8")
    start = text.index("\nexport const WORDS = ") + len("\nexport const WORDS = ")
    found = json.loads(text[start:text.index("\n];", start) + 2])
    return {w["name"]: Explanation(w["name"], w["say"], f"{DOCS}concepts/building-blocks/#{_anchor(w['name'])}",
                                   tuple(w["formal"].split(", "))) for w in found}


def _plain(text: str) -> str:
    """The catalogue's Markdown as text: links to other pages of the documentation without their address."""
    return re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text).replace("`", "")


def rule(rid: str) -> Explanation:
    severity, what, fix = RULES[rid]
    return Explanation(rid, _plain(what), rule_page(rid), severity=severity, fix=_plain(fix))


def _parts(text: str) -> list[str]:
    """A name in words: "rdfs:subClassOf" and "Subclass of" both have "subclassof" in one piece as well."""
    return re.findall(r"[a-z0-9]+", text.lower())


def explain(asked: str) -> tuple[list[Explanation], list[str]]:
    """What was asked for: the word or the rule of that name, or the words whose name has it in it. When there is
    none, names that look like it."""
    asked = asked.strip()
    if asked in RULES:
        return [rule(asked)], []
    squeezed = "".join(_parts(asked))
    if not squeezed:
        return [], []
    exact, partly = [], []
    for w in words().values():
        names = {"".join(_parts(x)) for x in (w.name, *w.formal, *(f.partition(":")[2] for f in w.formal))}
        if squeezed in names or squeezed.removesuffix("s") in names or f"{squeezed}s" in names:
            exact.append(w)
        elif set(_parts(asked)) <= {p for x in (w.name, *w.formal) for p in _parts(x)} or (
                len(squeezed) > 3 and any(squeezed in x for x in names)):
            partly.append(w)
    if exact or partly:
        return exact or partly, []
    if squeezed in {r.replace("-", "") for r in RULES}:
        return [rule(next(r for r in RULES if r.replace("-", "") == squeezed))], []
    names = {x.lower(): x for x in (*words(), *RULES)}
    near = [names[x] for x in get_close_matches(asked.lower(), names, n=5, cutoff=0.6)]
    inside = [r for r in RULES if set(_parts(asked)) <= set(_parts(r))]
    return [], list(dict.fromkeys([*inside, *near]))[:8]
