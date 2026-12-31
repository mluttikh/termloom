"""The words of a subject to show first, on the website's home page: those the other terms are explained with.

The website doesn't record what people look up, so the words come from the vocabulary itself. A term that many other
definitions name is one to know before them; between two that are named as often, the one with more links to other terms.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable, Sequence

from ..model.answers import RETIRED

WORD = re.compile(r"\w+(?:[-'’]\w+)*")


def _forms(label: str) -> set[tuple[str, ...]]:
    """The label's words as a definition may have them: as it is, or its last word as a plural."""
    words = tuple(WORD.findall(label.casefold()))
    if not words:
        return set()
    *first, last = words
    ends = {last, last + "s", last + "es", last + "en"}
    if last.endswith("y"):
        ends.add(last[:-1] + "ies")
    return {(*first, x) for x in ends}


def named_in_definitions(items: Iterable) -> Counter[str]:
    """How many other definitions name each item (by its IRI). One pass over the definitions, however many terms."""
    items = list(items)
    names: dict[tuple[str, ...], set[str]] = {}
    for v in items:
        for form in _forms(v.label):
            names.setdefault(form, set()).add(v.iri)
    longest = max(map(len, names), default=0)
    found: Counter[str] = Counter()
    for v in items:
        words = tuple(WORD.findall(v.definition.casefold()))
        here: set[str] = set()
        for i in range(len(words)):
            for n in range(1, min(longest, len(words) - i) + 1):
                here |= names.get(words[i:i + n], set())
        found.update(here - {v.iri})
    return found


def key_words(members: Iterable, named: Counter[str], most: int = 4) -> list:
    """The members to show first, at most `most`; none that is no longer to be used."""
    def links(v) -> int:
        return sum(len(getattr(v, k, ())) for k in ("broader", "narrower", "related"))

    return sorted((v for v in members if v.status not in RETIRED), key=lambda v: (-named[v.iri], -links(v), v.label.casefold(), v.iri))[:most]


def in_turn(lists: Sequence[Sequence], most: int = 5) -> list:
    """The first of each list, then the second of each, and so on: words to try from every subject."""
    longest = max(map(len, lists), default=0)
    return [x[i] for i in range(longest) for x in lists if i < len(x)][:most]
