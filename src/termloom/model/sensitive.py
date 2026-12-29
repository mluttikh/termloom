"""Personal data and secrets in text an AI assistant sends: e-mail addresses, keys, tokens, passwords.

termloom ai serve refuses a proposal that has one (propose_change: it is committed and read by reviewers), and the
usage log removes them before it writes a question down. The patterns are for what people paste by mistake;
they don't make text safe to publish.

    found(text)  the kinds found, in the order of KINDS: ["an e-mail address", ...]
    mask(text)   the text with each one replaced by [removed]
"""

from __future__ import annotations

import math
import re
from collections import Counter

REMOVED = "[removed]"
URL = re.compile(r"\b[a-z][a-z0-9+.-]*://\S+", re.IGNORECASE)
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.IGNORECASE)

# (kind, pattern): the kinds people recognise, most specific first.
KINDS: list[tuple[str, re.Pattern]] = [
    ("a private key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)")),
    ("an access token", re.compile(
        r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}"
        r"|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9_-]{20,}|glpat-[A-Za-z0-9_-]{20,}"
        r"|eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})")),
    ("a password", re.compile(r"\b(?:password|passwd|pwd|secret|api[_ -]?key|token)\s*[:=]\s*\S+", re.IGNORECASE)),
    ("an e-mail address", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b")),
]
LONG = re.compile(r"(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{32,}(?![A-Za-z0-9_-])")


def _random(word: str) -> bool:
    """A long run of letters and digits that reads as random, as keys do: not a slug of words, not a UUID."""
    if UUID.match(word) or not re.search(r"\d", word) or not re.search(r"[A-Za-z]", word):
        return False
    counts = Counter(word)
    bits = -sum(n / len(word) * math.log2(n / len(word)) for n in counts.values())
    return bits >= 3.5


def _spans(text: str) -> list[tuple[int, int, str]]:
    spans = [(m.start(), m.end(), kind) for kind, pattern in KINDS for m in pattern.finditer(text)]
    # A random-looking string outside a link (a link may well hold an id).
    links = [(m.start(), m.end()) for m in URL.finditer(text)]
    for m in LONG.finditer(text):
        inside = any(a <= m.start() < b for a, b in links) or any(a < m.end() and m.start() < b for a, b, _ in spans)
        if not inside and _random(m.group(0)):
            spans.append((m.start(), m.end(), "what looks like a key"))
    return sorted(spans)


def found(text: str) -> list[str]:
    """The kinds of personal data and secrets in `text`, each once."""
    kinds = {kind for _, _, kind in _spans(str(text or ""))}
    order = [k for k, _ in KINDS] + ["what looks like a key"]
    return [k for k in order if k in kinds]


def mask(text: str) -> str:
    """`text` with every e-mail address, key, token and password replaced by [removed]."""
    text = str(text or "")
    out, at = [], 0
    for start, end, _ in _spans(text):
        if start < at:  # inside one already removed
            continue
        out += [text[at:start], REMOVED]
        at = end
    return "".join(out) + text[at:]
