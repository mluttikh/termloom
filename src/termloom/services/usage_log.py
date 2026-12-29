"""What AI assistants asked termloom ai serve, kept on this computer when its user switches it on, for `termloom ai gaps`.

Off unless the server is started with --usage-log: then each tool call is a line of .termloom/usage.jsonl
(ignored by Git, like the cache): which tool, what was asked, what was found, and whether nothing was. With
--usage-log counts, what was asked isn't kept, only what was found and how often nothing was. E-mail addresses,
keys, tokens and passwords are removed before a line is written (sensitive.py). Lines older than the days kept
(30 by default) are dropped when the server starts and when gaps reads the log. Nothing is sent anywhere.
"""

from __future__ import annotations

import json
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path

from ..model.sensitive import mask

FILE = ".termloom/usage.jsonl"
KEEP_DAYS = 30
MODES = ("text", "counts")
MAX_TEXT = 300  # characters of what was asked
# The argument that says what was asked, per tool.
ASKED = {"search_terms": "query", "get_term": "term", "traverse": "term", "get_context_pack": "module",
         "search_articles": "query", "get_article": "article", "search_sources": "query", "get_source": "source", "list_tables": "source", "get_table": "table",
         "validate_sparql": "query", "propose_change": "name"}
LOOKUPS = {"search_terms", "get_term", "traverse", "search_articles", "get_article", "search_sources", "get_source", "get_table"}


def now() -> datetime:
    return datetime.now(UTC)


def path_of(root: Path) -> Path:
    return Path(root) / FILE


def read(root: Path, keep_days: int = KEEP_DAYS) -> list[dict]:
    """The log's entries of the last `keep_days` days, oldest first."""
    p = path_of(root)
    if not p.exists():
        return []
    since = (now() - timedelta(days=keep_days)).isoformat(timespec="seconds")
    out = []
    for line in p.read_text(encoding="utf-8").splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if isinstance(entry, dict) and str(entry.get("at", "")) >= since:
            out.append(entry)
    return out


def prune(root: Path, keep_days: int = KEEP_DAYS) -> None:
    """Drop the lines older than `keep_days` days."""
    p = path_of(root)
    if not p.exists():
        return
    kept = read(root, keep_days)
    text = "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in kept)
    if text != p.read_text(encoding="utf-8"):
        p.write_text(text, encoding="utf-8")


def _found(result: dict | None) -> list[dict]:
    """What a tool's answer found: [{iri, status}], at most five."""
    if not isinstance(result, dict):
        return []
    if isinstance(result.get("results"), list):
        items = result["results"]
    elif result.get("iri") or result.get("id"):  # an entity, or an article
        items = [result]
    elif result.get("name") and result.get("columns") is not None:  # a table
        items = [{"iri": result["name"]}]
    else:
        items = []
    return [{"iri": str(x.get("iri") or x.get("id")), **({"status": x["status"]} if x.get("status") else {})}
            for x in items[:5] if isinstance(x, dict) and (x.get("iri") or x.get("id"))]


class UsageLog:
    """The log of one server. `mode`: "text" (what was asked is kept) or "counts" (it isn't)."""

    def __init__(self, root: Path, mode: str = "text", keep_days: int = KEEP_DAYS, client: str = ""):
        if mode not in MODES:
            raise ValueError(f"--usage-log is text or counts, not {mode}.")
        self.root, self.mode, self.keep_days, self.client = Path(root), mode, keep_days, client
        self.lock = threading.Lock()
        folder = path_of(self.root).parent
        folder.mkdir(parents=True, exist_ok=True)
        ignore = folder / ".gitignore"  # the folder ignores itself: never committed
        if not ignore.exists():
            ignore.write_text("*\n", encoding="utf-8")
        prune(self.root, keep_days)

    def announce(self) -> str:
        what = "what is asked" if self.mode == "text" else "how often a search finds nothing (not what is asked)"
        return (f"termloom ai serve: keeping a usage log in {FILE}: {what}, for {self.keep_days} days, with e-mail "
                "addresses and keys removed. termloom ai gaps reads it; nothing is sent.")

    def _write(self, entry: dict) -> None:
        line = json.dumps(entry, ensure_ascii=False) + "\n"
        with self.lock, path_of(self.root).open("a", encoding="utf-8") as f:
            f.write(line)

    def _text(self, value) -> str:
        return mask(str(value or "").strip())[:MAX_TEXT] if self.mode == "text" else ""

    def call(self, tool: str, args: dict, result: dict | None = None, error: str = "") -> None:
        """A tool call, and its answer or the error it gave."""
        if tool == "report_feedback":
            return
        found = _found(result)
        missed = tool in LOOKUPS and (bool(error) or not found)
        entry = {"at": now().isoformat(timespec="seconds"), "tool": tool}
        asked = self._text(args.get(ASKED.get(tool, ""), "") or args.get("about", "") or args.get("term", ""))
        if asked:
            entry["asked"] = asked
        if found:
            entry["found"] = found
        if missed:
            entry["missed"] = True
        if error and self.mode == "text":
            entry["error"] = mask(error)[:MAX_TEXT]
        if self.client:
            entry["client"] = self.client
        self._write(entry)

    def feedback(self, kind: str, about: str, text: str) -> None:
        """What an assistant reported the vocabulary lacked (report_feedback). `about`: the entity's IRI, or ""."""
        entry = {"at": now().isoformat(timespec="seconds"), "tool": "report_feedback", "kind": kind}
        if about:
            entry["about"] = about
        if self._text(text):
            entry["text"] = self._text(text)
        if self.client:
            entry["client"] = self.client
        self._write(entry)
