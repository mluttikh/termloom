"""Where a term's text came from, when AI drafted it: records kept next to the vocabulary, under provenance/.

When a person accepts text an AI drafted (an AI suggestion's issue turned into a pull request, a draft used in
the editor, a change an assistant proposed through termloom ai serve), termloom writes a record of it: which term,
which field (name, definition, synonym, broader term, usage rule) and language, the exact text, the model, the task and
prompt, where it came from, who accepted it and when. The records of the terms in vocab/shipping/pallet.ttl are
in provenance/vocab/shipping/pallet.yaml: a change to a term and its record are in the same commit, and two
changes to different terms never touch the same record file.

A record **holds** while the term still has exactly that text in that field. A person who edits the text makes
it theirs: the record no longer holds, and the website stops marking it as drafted by AI, without anyone having
to remember to remove it. Records that no longer hold stay, for the yield of AI suggestions, until `prune`.

Commits that bring in AI text say so with the trailer `Updated-using: AI`; `termloom ai record check` (in the
pull request's checks) fails when such a commit brought in text that is still there and has no record.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import re
from collections.abc import Mapping
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import yaml
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import SKOS

from ..files.config import Config
from ..files.namespaces import CMNS_AV

PROV_DIR = "provenance"
TRAILER = "Updated-using: AI"
#: The fields a record can be about, and their predicates (terms are SKOS concepts).
FIELDS = {"name": SKOS.prefLabel, "definition": SKOS.definition, "synonym": SKOS.altLabel, "broader": SKOS.broader,
          "usage": CMNS_AV.usageNote}
BY_PREDICATE = {p: f for f, p in FIELDS.items()}
AI_LABEL = "ai-suggestion"
AI_MARKER = "termloom:ai"  # <!-- termloom:ai model=... --> in an issue body
#: The kinds of AI suggestion (ai.py Draft.kind), and proposals through termloom ai serve.
TASKS = ("definition", "synonyms", "translation", "broader", "usage", "duplicate", "new-term", "question", "proposal")
HEADER = ("# Text in this term's file that AI drafted and a person accepted (termloom). A record holds while the "
          "text is\n# exactly as it was: edit the text and it is yours. Written by termloom; see `termloom "
          "provenance`.\n")


@dataclass
class Record:
    entity: str  # the term's IRI
    field: str  # name | definition | synonym | broader | usage
    text: str  # the text as accepted; for broader, the broader term's IRI
    task: str  # one of TASKS
    model: str  # the model, or the assistant that proposed it
    lang: str = ""
    prompt: str = ""  # the prompt: termloom's version and the task, e.g. "termloom 0.1.0 definition"
    source: str = ""  # "issue #12", "termloom edit", "termloom ai serve"
    accepted_by: str = ""  # who accepted it ("" for a proposal: its pull request's review accepts it)
    date: str = ""  # when it was accepted (YYYY-MM-DD)
    edited: bool = False  # a person changed the draft before accepting it: theirs, not marked as AI's

    def triple(self) -> tuple:
        o = URIRef(self.text) if self.field == "broader" else Literal(self.text, lang=self.lang or None)
        return URIRef(self.entity), FIELDS[self.field], o

    def holds(self, graph: Graph) -> bool:
        return self.field in FIELDS and self.triple() in graph

    def key(self) -> tuple:
        return self.entity, self.field, self.lang, self.text

    def to_dict(self) -> dict:
        d = asdict(self)
        return {k: v for k, v in d.items() if v not in ("", False) or k in ("entity", "field", "text")}


def today() -> str:
    return dt.date.today().isoformat()


def prompt_of(task: str) -> str:
    from .. import __version__

    return f"termloom {__version__} {task}"


def digest(text: str) -> str:
    """A short hash of a draft's text (whitespace aside): to tell later whether a person changed it."""
    return hashlib.sha1(re.sub(r"\s+", " ", text or "").strip().encode("utf-8")).hexdigest()[:12]


# -- reading and writing ----------------------------------------------------------------------------------------


def record_path(config: Config, entity_file: Path) -> Path:
    """The record file of the entities in `entity_file` (a .ttl file of the project)."""
    rel = Path(entity_file).resolve().relative_to(config.root.resolve())
    return config.root / PROV_DIR / rel.with_suffix(".yaml")


def read(path: Path) -> list[Record]:
    try:
        return _parse(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError):
        return []


def load(config: Config) -> list[Record]:
    """Every record of the project."""
    folder = config.root / PROV_DIR
    if not folder.is_dir():
        return []
    return [r for p in sorted(folder.rglob("*.yaml")) for r in read(p)]


def text_of(records: list[Record]) -> str:
    return HEADER + yaml.safe_dump([r.to_dict() for r in records], allow_unicode=True, sort_keys=False, width=100)


def merged(old: list[Record], new: list[Record], now: Graph | None = None) -> list[Record]:
    """`old` with `new` added: a new record replaces one about the same text, and, for a name or definition,
    one about the same field and language (the text it replaced), unless the term still has that text in `now`
    (its file after the change: a term may have several definitions)."""
    out = list(old)
    for r in new:
        out = [o for o in out if o.key() != r.key() and not (
            r.field in ("name", "definition") and (o.entity, o.field, o.lang) == (r.entity, r.field, r.lang)
            and not (now is not None and o.holds(now)))]
        out.append(r)
    return out


def files_for(config: Config, records_by_file: dict[Path, list[Record]], current: dict[Path, str] | None = None,
              texts: Mapping[Path, str] | None = None) -> dict[Path, str]:
    """The record files to write, {path: text}, for new records of the entities in each .ttl file.
    `current`: record files' texts as they are where the change is made (by default, read from disk).
    `texts`: the .ttl files after the change, to keep the records of what stays."""
    from ..files.turtle import parse_turtle

    out = {}
    for ttl, records in records_by_file.items():
        if not records:
            continue
        path = record_path(config, ttl)
        if current is not None and path in current:
            old = _parse(current[path])
        else:
            old = read(path) if path.is_file() else []
        out[path] = text_of(merged(old, records, parse_turtle(texts[ttl], str(ttl)) if texts and ttl in texts else None))
    return out


def _parse(text: str) -> list[Record]:
    data = yaml.safe_load(text) or []
    names = set(Record.__dataclass_fields__)

    def record(d: dict) -> Record:
        values: dict[str, Any] = {k: (bool(v) if k == "edited" else str(v)) for k, v in d.items() if k in names}
        return Record(**values)

    return [record(d) for d in (data if isinstance(data, list) else []) if isinstance(d, dict) and {"entity", "field", "text"} <= set(d)]


# -- what a change brings in ------------------------------------------------------------------------------------


def added_texts(before: Graph, after: Graph, subjects=None) -> list[tuple]:
    """(subject, field, lang, text) that `after` has and `before` hasn't, in the fields records are about. A text
    the subject already had in another of these fields isn't new (a rename keeps the old name as a synonym)."""
    out = []
    for s in sorted({s for s in after.subjects() if isinstance(s, URIRef)} if subjects is None else subjects, key=str):
        had = {str(o) for p in FIELDS.values() for o in before.objects(s, p)}
        for f, p in FIELDS.items():
            for o in sorted(after.objects(s, p), key=str):
                if (s, p, o) in before or str(o) in had:
                    continue
                out.append((s, f, getattr(o, "language", None) or "", str(o)))
    return out


def records_for_plan(project, files: dict[Path, str], **meta) -> dict[Path, list[Record]]:
    """Records for everything a planned change (suggestions.py Plan.files) brings in, by the .ttl file it is in.
    meta: task, model, prompt, source, accepted_by, date, edited."""
    from ..files.turtle import parse_turtle

    out = {}
    for path, text in files.items():
        if Path(path).suffix != ".ttl":
            continue
        after = parse_turtle(text, str(path))
        before = project.files.get(Path(path), Graph())
        subjects = {s for s in after.subjects() if isinstance(s, URIRef)}
        recs = [Record(entity=str(s), field=f, lang=lang, text=t, **meta)
                for s, f, lang, t in added_texts(before, after, subjects)]
        if recs:
            out[Path(path)] = recs
    return out


# -- the check of a pull request ----------------------------------------------------------------------------------


def _git(top: Path, *args: str) -> str:
    import subprocess

    r = subprocess.run(["git", *args], cwd=top, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"git {args[0]} failed: {r.stderr.strip()}")
    return r.stdout


def ai_commits(config: Config, base: str, head: str = "HEAD") -> list[str]:
    """The commits after `base` up to `head` whose message has the trailer Updated-using: AI, oldest first."""
    top = Path(_git(config.root, "rev-parse", "--show-toplevel").strip())
    out = []
    for line in _git(top, "log", "--reverse", "--format=%H%x00%B%x01", f"{base}..{head}").split("\x01"):
        sha, _, message = line.strip("\n").partition("\x00")
        if sha and re.search(rf"^{re.escape(TRAILER)}\b", message, re.MULTILINE):
            out.append(sha.strip())
    return out


@dataclass
class Missing:
    commit: str
    entity: str
    field: str
    lang: str
    text: str
    label: str = ""

    def sentence(self) -> str:
        what = f"the {self.field}" + (f" ({self.lang})" if self.lang else "")
        return f'{self.label or self.entity}: {what} "{self.text}", from commit {self.commit[:7]}'


@dataclass
class CheckResult:
    commits: list[str] = field(default_factory=list)
    missing: list[Missing] = field(default_factory=list)
    recorded: int = 0  # AI texts brought in and still there, with a record


def check(config: Config, base: str, head: str | None = None) -> CheckResult:
    """Every text an AI commit after `base` brought in that is still there (in `head`, by default the files as
    they are) must have a record that holds."""
    from ..files.config import CACHE_DIR
    from ..files.project import load_project, load_project_at_revision

    cache = config.root / CACHE_DIR / "parsed.json"
    result = CheckResult(commits=ai_commits(config, base, head or "HEAD"))
    if not result.commits:
        return result
    now = load_project_at_revision(config, head, cache) if head else load_project(config, cache=cache)
    records = load_at(config, head) if head else load(config)
    holding = {r.key() for r in records if r.holds(now.data)}
    seen = set()
    for sha in result.commits:
        before = load_project_at_revision(config, f"{sha}^", cache)
        after = load_project_at_revision(config, sha, cache)
        for s, f, lang, text in added_texts(before.data, after.data):
            key = (str(s), f, lang, text)
            if key in seen or (s, FIELDS[f], URIRef(text) if f == "broader" else Literal(text, lang=lang or None)) \
                    not in now.data:
                continue  # counted already, or a person has changed it since
            seen.add(key)
            if key in holding:
                result.recorded += 1
            else:
                result.missing.append(Missing(sha, str(s), f, lang, text, now.label(s)))
    return result


def load_at(config: Config, rev: str) -> list[Record]:
    """The records as they were at a Git revision."""
    top = Path(_git(config.root, "rev-parse", "--show-toplevel").strip())
    where = (config.root.resolve() / PROV_DIR).relative_to(top).as_posix()
    out = []
    for name in _git(top, "ls-tree", "-r", "--name-only", rev, "--", where + "/").splitlines():
        if name.endswith(".yaml"):
            out += _parse(_git(top, "show", f"{rev}:{name}"))
    return out


# -- for the website ------------------------------------------------------------------------------------------------


def holding(config: Config, graph: Graph, records: list[Record] | None = None) -> dict[str, list[dict]]:
    """The records that hold and weren't edited, by entity: what the website marks as drafted by AI."""
    out: dict[str, list[dict]] = {}
    for r in load(config) if records is None else records:
        if not r.edited and r.holds(graph):
            out.setdefault(r.entity, []).append(r.to_dict())
    return out


def prune(config: Config, graph: Graph) -> list[Path]:
    """Remove the records that no longer hold; returns the files changed (an empty file is removed)."""
    changed = []
    folder = config.root / PROV_DIR
    for path in sorted(folder.rglob("*.yaml")) if folder.is_dir() else []:
        old = read(path)
        keep = [r for r in old if r.holds(graph)]
        if len(keep) != len(old):
            if keep:
                path.write_text(text_of(keep), encoding="utf-8")
            else:
                path.unlink()
            changed.append(path)
    return changed


# -- the yield of AI suggestions ------------------------------------------------------------------------------------

#: The eight kinds of AI suggestion (ai.py), in the order people meet them.
KINDS = {"definition": "Definitions", "synonyms": "Other names", "translation": "Translations",
         "broader": "Broader terms", "usage": "Usage rules", "duplicate": "Possible duplicates", "new-term": "New terms",
         "question": "Competency questions"}


# -- AI drafts a person discarded in the editor ----------------------------------------------------------------

#: Why a person discarded an AI draft in termloom edit: the reasons they choose from.
REASONS = {"meaning": "Wrong meaning", "vague": "Too vague", "long": "Too long", "style": "Not our style",
           "there": "Already there", "other": "Another reason"}
DISCARDS_FILE = "_discarded.yaml"  # in PROV_DIR: counts, not records (read() skips it: it isn't a list)


def discards(config: Config) -> dict[str, dict[str, int]]:
    """How many drafts of each kind people discarded in the editor, per reason ({kind: {reason: n}})."""
    path = config.root / PROV_DIR / DISCARDS_FILE
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) if path.is_file() else {}
    except (OSError, yaml.YAMLError):
        return {}
    out: dict[str, dict[str, int]] = {}
    for kind, reasons in (data if isinstance(data, dict) else {}).items():
        if kind in KINDS and isinstance(reasons, dict):
            out[kind] = {r: int(n) for r, n in reasons.items() if r in REASONS and str(n).isdigit()}
    return out


def record_discards(config: Config, items: list) -> None:
    """Counts the drafts discarded in the editor ([{task, reason}]): no text, no names, just how many and why."""
    counts = discards(config)
    added = False
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict) or it.get("task") not in KINDS:
            continue
        reason = it.get("reason") if it.get("reason") in REASONS else "other"
        kind = counts.setdefault(it["task"], {})
        kind[reason] = kind.get(reason, 0) + 1
        added = True
    if not added:
        return
    path = config.root / PROV_DIR / DISCARDS_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    body = {k: dict(sorted(v.items())) for k, v in sorted(counts.items())}
    path.write_text("# AI drafts people discarded in termloom edit, per kind and reason: how many, nothing else "
                    "(the yield of AI suggestions).\n" + yaml.safe_dump(body, sort_keys=False), encoding="utf-8")


@dataclass
class Yield:
    """How one kind of AI suggestion fares. First pass: of what the service answered, how much passed termloom's
    own checks (the rest never reaches a person). Then, of what was offered for review (issues; questions in
    the questions files): accepted, accepted after a person changed it, declined, still waiting. Used in the
    editor: drafts saved as drafted in termloom edit. Still as accepted: of the texts accepted, those nobody has
    changed since."""

    kind: str
    answered: int = 0
    kept: int = 0
    offered: int = 0
    accepted: int = 0
    edited: int = 0
    declined: int = 0
    waiting: int = 0
    in_editor: int = 0
    discarded: int = 0  # in the editor, with the reasons in `reasons`
    reasons: dict = field(default_factory=dict)
    recorded: int = 0
    holding: int = 0

    @staticmethod
    def share(part: int, whole: int) -> float | None:
        return round(part / whole, 3) if whole else None

    def to_dict(self) -> dict:
        return {**asdict(self), "name": KINDS.get(self.kind, "Proposals through termloom ai serve"),
                "first_pass": self.share(self.kept, self.answered),
                "acceptance": self.share(self.accepted, self.accepted + self.declined),
                "still_as_accepted": self.share(self.holding, self.recorded)}


def _issue_kind(issue: dict, marker: dict) -> str:
    """The kind of draft an AI issue is: from its marker, or (older issues) from its title."""
    if marker.get("task") in KINDS:
        return marker["task"]
    title = str(issue.get("title") or "").lower()
    if title.startswith("[new term]"):
        return "new-term"
    if title.startswith("[duplicate"):
        return "duplicate"
    for word, kind in (("translation", "translation"), ("synonym", "synonyms"), ("broader", "broader"),
                       ("definition", "definition")):
        if word in title:
            return kind
    return ""


def yield_of(config: Config, graph: Graph, issues: list[dict] | None = None) -> list[Yield]:
    """The yield of each kind of AI suggestion (KINDS), and a last row for proposals through termloom ai serve.
    `issues`: the repository's issues labelled ai-suggestion (all states), as GitHub gives them; None when
    GitHub can't be asked, and then what depends on them stays 0."""

    rows = {k: Yield(k) for k in [*KINDS, "proposal"]}
    runs: set = set()

    def counted(run: str, kind: str, answered, kept) -> None:
        if run and (run, kind) not in runs and str(answered).isdigit() and str(kept).isdigit():
            runs.add((run, kind))
            rows[kind].answered += int(answered)
            rows[kind].kept += int(kept)

    for issue in issues or []:
        labels = {x["name"] if isinstance(x, dict) else x for x in issue.get("labels") or []}
        if "pull_request" in issue or AI_LABEL not in labels:
            continue
        marker = ai_marker(issue.get("body") or "")
        kind = _issue_kind(issue, marker)
        if kind not in rows:
            continue
        row = rows[kind]
        row.offered += 1
        counted(marker.get("run", ""), kind, marker.get("answered"), marker.get("kept"))
        closed = issue.get("state") == "closed"
        if "accepted" in labels or (kind == "duplicate" and closed and issue.get("state_reason") == "completed"):
            row.accepted += 1
        elif closed:
            row.declined += 1
        else:
            row.waiting += 1

    # Competency questions are drafted into the questions files: kept once someone gives them a query.
    from ..files.questions import QUESTIONS_DIR

    folder = config.root / QUESTIONS_DIR
    for path in sorted(folder.glob("*.yaml")) if folder.is_dir() else []:
        text = path.read_text(encoding="utf-8")
        for run, kept, answered in re.findall(r"\[run (\S+): (\d+) of (\d+) answered", text):
            counted(run, "question", answered, kept)
        try:
            items = yaml.safe_load(text) or []
        except yaml.YAMLError:
            continue
        for item in items if isinstance(items, list) else []:
            if isinstance(item, dict) and item.get("ai") and item.get("question"):
                rows["question"].offered += 1
                if str(item.get("query") or "").strip():
                    rows["question"].accepted += 1
                else:
                    rows["question"].waiting += 1

    for kind, reasons in discards(config).items():
        rows[kind].discarded += sum(reasons.values())
        rows[kind].reasons = reasons
    edited_issues: set = set()
    for r in load(config):
        kind = r.task if r.task in rows else ""
        if not kind:
            continue
        row = rows[kind]
        row.recorded += 1
        if r.holds(graph) and not r.edited:
            row.holding += 1
        if r.source == "termloom edit":
            row.in_editor += 1
        if r.edited and r.source.startswith("issue #") and (kind, r.source) not in edited_issues:
            edited_issues.add((kind, r.source))
            row.edited += 1
    return list(rows.values())


def discarded_words(y: Yield) -> str:
    """"5 (3 too vague, 2 wrong meaning)": how many drafts of a kind were discarded in the editor, and why."""
    if not y.discarded:
        return "0"
    why = sorted(y.reasons.items(), key=lambda x: (-x[1], x[0]))
    return f"{y.discarded} ({', '.join(f'{n} {REASONS[r].lower()}' for r, n in why)})"


def render_yield(rows: list[Yield], fmt: str = "text", github: bool = True) -> str:
    """The yield as a table: Markdown (for a workflow's summary) or plain text."""
    def pct(x: float | None) -> str:
        return "–" if x is None else f"{round(x * 100)}%"

    head = ["Suggestion", "First pass", "Offered", "Accepted", "Changed first", "Declined", "Waiting",
            "Acceptance", "Used in the editor", "Discarded in the editor", "Still as accepted"]
    body = []
    for y in rows:
        d = y.to_dict()
        if y.kind == "proposal" and not y.recorded:
            continue
        issues = github or y.kind == "question"
        body.append([d["name"], f"{pct(d['first_pass'])} of {y.answered}" if y.answered else "–",
                     str(y.offered) if issues else "?", str(y.accepted) if issues else "?",
                     str(y.edited), str(y.declined) if issues else "?", str(y.waiting) if issues else "?",
                     pct(d["acceptance"]) if issues else "?", str(y.in_editor), discarded_words(y),
                     f"{pct(d['still_as_accepted'])} of {y.recorded}" if y.recorded else "–"])
    notes = ["First pass: of what the AI answered, the share that passed termloom's own checks (the rest never "
             "reaches a person). Acceptance: accepted of accepted and declined. Still as accepted: of the AI text "
             "accepted, the share nobody has changed since."]
    if not github:
        notes.append("GitHub wasn't asked (no token, or --no-github), so what was offered, accepted and declined "
                     "as issues is unknown (?).")
    if fmt == "markdown":
        lines = ["## Yield of AI suggestions", "", "| " + " | ".join(head) + " |",
                 "|" + "---|" + "---:|" * (len(head) - 1)]
        lines += ["| " + " | ".join(row) + " |" for row in body]
        return "\n".join([*lines, "", *notes]) + "\n"
    widths = [max(len(r[i]) for r in [head, *body]) for i in range(len(head))]
    lines = ["  ".join(c.ljust(w) if i == 0 else c.rjust(w) for i, (c, w) in enumerate(zip(row, widths, strict=True)))
             for row in [head, *body]]
    return "\n".join([*lines, "", *notes]) + "\n"


def ai_marker(body: str) -> dict:
    """What an AI suggestion's issue body says about it: {model, task, prompt, sha}, or {}."""
    m = re.search(rf"<!-- {AI_MARKER} ((?:[a-z]+=[^\s>]+\s*)+)-->", body or "")
    if not m:
        return {}
    out = dict(x.split("=", 1) for x in m.group(1).split())
    if "prompt" in out:
        out["prompt"] = out["prompt"].replace("/", " ")
    return out
