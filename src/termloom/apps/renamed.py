"""The commands that got another name in termloom 0.25, and what they are called now. For one version, the old name says the new
one; ``termloom upgrade`` puts the new names in a project's workflows. Remove it in 0.26, with what uses it."""

from __future__ import annotations

import re

#: What was typed after `termloom`, and what it is now. The longer ones first: `fmt --check` before `fmt`.
RENAMED = {
    "add-module": "add module", "add-class": "add class", "add-property": "add property", "add-individual": "add individual",
    "add-to-class": "set", "layout": "set MODULE --layout",
    "fmt --check": "check --only format", "fmt": "check --fix",
    "tidy --check": "check --only tidy", "tidy": "check --only tidy --fix",
    "validate": "check", "reason": "check --only reasoner", "readiness --ai": "guide --ai", "readiness": "guide --ai",
    "export-sheet": "sheet export", "import-sheet": "sheet import", "import-csv": "sheet import", "new-from-pattern": "sheet fill",
    "foundation": "external foundation", "sources --check": "source check", "sources --from": "source import", "sources": "source collect",
    "merge": "convert to protege", "vault": "convert to obsidian", "export": "convert to", "split": "convert from",
    "setup-github": "github setup", "codeowners": "github owners", "review": "github reviews", "waiting": "github waiting",
    "mcp": "ai serve", "suggest": "ai suggest", "gaps": "ai gaps", "provenance": "ai record",
    "route": "ci route", "pages": "ci pages", "comment": "ci comment", "notify": "ci notify", "triage": "ci triage",
    "suggestion apply": "ci accept", "suggestion": "ci accept",
}
#: Those whose arguments changed too, so that putting the new name in their place isn't enough.
BY_HAND = {"add-class", "add-property", "add-individual", "add-to-class", "layout", "sources", "import-csv"}

_OPTION = r"(?:-C|--project)(?:=|\s+)(?:\"[^\"]*\"|\S+)\s+"
_USED = re.compile(rf"\btermloom\s+(?P<options>(?:{_OPTION})*)(?P<old>{'|'.join(re.escape(k) for k in RENAMED)})(?![\w-]| =)")


def new_name(argv: list[str]) -> str:
    """What to say when the command in `argv` has another name now, or ""."""
    rest = list(argv)
    while rest and rest[0].startswith("-"):
        rest = rest[2:] if rest[0] in ("-C", "--project") else rest[1:]
    if not rest:
        return ""
    if rest[0] == "add" and len(rest) > 1 and rest[1].startswith("--") and rest[1] != "--help":
        return "`termloom add` now asks what to add: `termloom add term \"Euro pallet\" --broader Pallet`."
    old = next((k for k in RENAMED if k.split() == rest[:len(k.split())]), "")
    if not old:
        return ""
    more = " Its options changed too." if old in BY_HAND else ""
    return f"`termloom {old}` is now `termloom {RENAMED[old]}`.{more} See: termloom {RENAMED[old].split(' --')[0].replace(' MODULE', '')} --help"


def renamed(text: str) -> str:
    """A workflow's text with the new names, where they do the same with the same arguments."""
    return _USED.sub(lambda m: m[0] if m["old"] in BY_HAND else f"termloom {m['options']}{RENAMED[m['old']]}", text)


def by_hand(text: str) -> dict[str, str]:
    """The old names that `text` uses, each with the new one."""
    found = {m["old"]: RENAMED[m["old"]] for m in _USED.finditer(text)}
    if re.search(r"\btermloom\s+add\s+(?:\\\s*)?--(?!help)", text):
        found["add --label NAME"] = "add term NAME"
    return found
