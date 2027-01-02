"""Articles: Markdown pages about the terms, in one folder (`articles.path`, default `articles/`). An article's front
matter says what it is `about`; [[wikilinks]] in its text link terms. Reading, rendering and checking them is the
editor's articles.js, run by the checks engine, so `termloom check`, the website and the editor agree; this module
finds the files, reads their front matter as YAML (which articles.js compares with its own subset reader) and turns
the engine's problems into Issues. See reports/Articles design.html."""

from __future__ import annotations

import datetime as dt
import difflib
import re
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from ..files.config import Config

# Pictures and other files articles may show or link to. Others in the folder are ignored by the website.
ASSET_SUFFIXES = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".pdf")
SVG_READ_LIMIT = 2 * 1024 * 1024  # bytes of an SVG read for article-unsafe-svg; a bigger one is checked in part
# Mermaid draws diagrams in the reader's browser. At 5.7 MB it isn't in termloom's package: by default it comes
# from jsDelivr at this pinned version, and the browser checks it against this hash (Subresource Integrity), so a
# changed file is refused. articles.mermaid: "off" shows the diagrams' text; a .js file of the project is served
# from the website instead.
MERMAID_VERSION = "12.4.1"
MERMAID_CDN = f"https://cdn.jsdelivr.net/npm/mermaid@{MERMAID_VERSION}/dist/mermaid.min.js"
MERMAID_SRI = "sha384-z0cuOi4jvuyyFKlaE/uufTDT1IuX+FasUgwIYWcQpTQbzihEruzZs4waB7YMxREO"


def _reserved(rel: Path) -> bool:
    """Names that start with _ or . are not articles: _terms/ (Obsidian's cards of the terms), .obsidian/, .trash/."""
    return any(part.startswith(("_", ".")) for part in rel.parts)


@dataclass
class ArticleFiles:
    """The articles' files: {path: text} of each .md file and {path: size} of each picture or document, paths
    relative to the project's root, with /."""

    folder: str
    texts: dict[str, str] = field(default_factory=dict)
    assets: dict[str, int] = field(default_factory=dict)


def find(config: Config) -> ArticleFiles:
    """The article files and assets in the project's articles folder (none when there is no folder)."""
    out = ArticleFiles(config.articles_path)
    if not config.articles_path:
        return out
    base = config.root / config.articles_path
    if not base.is_dir():
        return out
    for path in sorted(base.rglob("*")):
        rel = path.relative_to(base)
        if not path.is_file() or _reserved(rel):
            continue
        key = f"{config.articles_path}/{rel.as_posix()}"
        if path.suffix.lower() == ".md":
            out.texts[key] = path.read_text(encoding="utf-8", errors="replace")
        elif path.suffix.lower() in ASSET_SUFFIXES:
            out.assets[key] = path.stat().st_size
    return out


# Pictures the editor may save next to an article, and how big (articles.js PICTURE_LIMIT).
PICTURE_SUFFIXES = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg")
PICTURE_LIMIT = 5 * 1024 * 1024
_MAGIC = {".png": (b"\x89PNG\r\n\x1a\n",), ".jpg": (b"\xff\xd8\xff",), ".jpeg": (b"\xff\xd8\xff",),
          ".gif": (b"GIF87a", b"GIF89a")}


def svg_problem(text: str) -> str:
    """What makes an SVG unsafe to publish, or "" (as articles.js svgProblem): a picture may draw, never run a
    script or load something from elsewhere."""

    def char(m) -> str:  # &#106; as the letter it stands for
        n = int(m[1][1:], 16) if m[1][0] in "xX" else int(m[1])
        return chr(n) if n < 0x110000 else ""

    text = re.sub(r"&#(x[0-9a-f]+|[0-9]+);?", char, text, flags=re.IGNORECASE)
    checks = [(r"<(?:[\w.-]+:)?script\b", "it has a script"), (r"\son[a-z]+\s*=", "it has an event handler (on...)"),
              (r"<(?:[\w.-]+:)?foreignObject\b", "it has a foreignObject"),
              (r"""(?:href|src)\s*=\s*["']?\s*(?:javascript|data|https?|//)""", "it refers to something outside it"),
              (r"""url\(\s*["']?\s*(?:javascript|data|https?|//)""", "it refers to something outside it"),
              (r"""=\s*(?:"[^"]*|'[^']*)javascript:""", "it refers to something outside it"),
              (r"<!ENTITY", "it declares entities"), (r"@import", "its style imports something")]
    return next((why for pattern, why in checks if re.search(pattern, text, re.IGNORECASE)), "")


def picture_problem(path: str, data: bytes) -> str:
    """Why `data` can't be saved as the picture `path`, or "": its kind matches its name, it isn't too big, and an
    SVG passes svg_problem."""
    suffix = Path(path).suffix.lower()
    if suffix not in PICTURE_SUFFIXES:
        return "only PNG, JPEG, GIF, WebP and SVG pictures can be added"
    if len(data) > PICTURE_LIMIT:
        return f"it is {len(data) / 1048576:.1f} MB; pictures can be at most 5 MB"
    if suffix == ".webp":
        ok = data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    elif suffix == ".svg":
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            return "it isn't an SVG"
        if "<svg" not in text:
            return "it isn't an SVG"
        why = svg_problem(text)
        return f"{why}; save it again without that (or as a PNG)" if why else ""
    else:
        ok = data.startswith(_MAGIC[suffix])
    return "" if ok else f"it isn't a {suffix[1:].upper()} picture"


def front_matter_yaml(text: str) -> dict:
    """The front matter as YAML reads it, as texts and lists of texts (as articles.js reads its subset): {data} or
    {yamlError}. {} without front matter."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").lstrip("﻿")
    if not text.startswith("---"):
        return {}
    lines = text.split("\n")
    if lines[0].strip() != "---":
        return {}
    end = next((i for i, line in enumerate(lines[1:], 1) if line.rstrip() in ("---", "...")), None)
    if end is None:
        return {}
    try:
        data = yaml.safe_load("\n".join(lines[1:end]))
    except yaml.YAMLError as e:
        problem = getattr(e, "problem", None) or str(e).splitlines()[0]
        mark = getattr(e, "problem_mark", None)
        return {"yamlError": f"{problem} (line {mark.line + 2})" if mark else str(problem)}
    if data is None:
        return {"data": {}}
    if not isinstance(data, dict):
        return {"yamlError": "it isn't a list of settings (key: value)"}
    return {"data": {str(k): _plain(v) for k, v in data.items()}}


def _plain(value):
    """A YAML value as articles.js reads its subset: a text, a list of texts, or None (for what it doesn't read,
    such as a nested mapping, kept as it was)."""
    if value is None:
        return None
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, dt.datetime):
        return value.isoformat()
    if isinstance(value, dt.date):
        return value.isoformat()
    if isinstance(value, (int, float, str)):
        return str(value)
    if isinstance(value, list):
        items = [_plain(v) for v in value]
        return items if all(isinstance(i, str) for i in items) else None
    return None


def payload(config: Config, found: ArticleFiles) -> dict:
    """What articles.js needs: {folder, articles: {path: {text, data | yamlError}}, assets: {path: {size, text?}}, tables:
    the data's tables they can link to}."""
    from .data import for_articles

    articles = {path: {"text": text, **front_matter_yaml(text)} for path, text in found.texts.items()}
    assets = {}
    for path, size in found.assets.items():
        entry: dict = {"size": size}
        if path.lower().endswith(".svg"):
            with open(config.root / path, encoding="utf-8", errors="replace") as f:
                entry["text"] = f.read(SVG_READ_LIMIT)
        assets[path] = entry
    return {"folder": found.folder, "articles": articles, "assets": assets, "tables": for_articles(config)}


def check(project, history: dict | None = None, found: ArticleFiles | None = None) -> dict:
    """{issues: [{severity, rule, message, focus, file}], articles: [...], former: {...}} of a loaded project's articles
    (articles.js checkProjectArticles, run by the checks engine). Nothing when the project has no articles. A link by a
    name that names nothing gets "did you mean" when Git knows an entity that was called that (former_names, from
    `history`, or the project's history read when there is such a link). `found`: the articles, if not as they are on disk."""
    cfg = project.config
    found = found or find(cfg)
    if not found.texts and not found.assets:
        return {"issues": [], "articles": []}
    from . import engine
    from .project_data import external_data

    given = {"external": external_data(cfg), **payload(cfg, found)}

    def checked(**more) -> dict:
        return engine.with_files(project, lambda x: engine.module("articles").call("checkProjectArticles", x), **given, **more)

    out = checked()
    # Names that name nothing (articles.js ask), in links, diagrams and queries: perhaps something had them before.
    wanted = {name for a in out["articles"] for name in a.pop("ask", [])}
    out["former"] = {}
    if wanted:
        if history is None:
            from ..files.history import project_history
            history = project_history(cfg.root, [*(m.path.strip("/") for m in cfg.modules), cfg.articles_path])
        data = {name for name in wanted if name.startswith(DATA)}
        former = former_names(project, history, wanted - data)
        former = {**former_titles(cfg, history, wanted - data - former.keys()), **former, **former_columns(cfg, data)}
        if former:
            out = checked(former=former)
            for a in out["articles"]:
                a.pop("ask", None)
            out["former"] = former
    return out


NAMES_IN_HISTORY = 30  # the versions of each file read for names it had: the most recent
DATA = "data:"  # before the name of a table or column, in `ask` and `former`


def _versions(config: Config, history: dict, places: dict[str, list[str]]) -> dict[str, list[tuple]]:
    """{file: [(change, the path it had, its text)]}, the most recent first; `places`: {file: the paths it has or had}."""
    from ..files.history import _git, read_versions

    prefix = (_git(config.root, "rev-parse", "--show-prefix") or "").strip()
    texts = read_versions(config.root, [(c.sha, prefix + p) for rel, paths in places.items()
                                        for c in history.get(rel, [])[:NAMES_IN_HISTORY] for p in paths])
    return {rel: [(c, p, texts[(c.sha, prefix + p)]) for c in history.get(rel, [])[:NAMES_IN_HISTORY]
                  for p in paths if (c.sha, prefix + p) in texts] for rel, paths in places.items()}


def _until(newer) -> str:
    """The day a name went: that of the commit after the last version that had it, "" when that isn't committed yet."""
    when = _when(newer.date) if newer else None
    return _day(when) if when else ""


def former_names(project, history: dict, wanted: set[str]) -> dict[str, dict]:
    """Of the names in `wanted` (lower case), those that were a name or other name of an entity that is still in the
    vocabulary: {name: {key, until}}, `until` the day the name went (_until). From Git, most recent first; empty without
    history."""
    from rdflib import Literal, URIRef
    from rdflib.namespace import RDFS, SKOS

    found: dict[str, dict] = {}
    if not wanted:
        return found
    cfg = project.config
    for versions in _versions(cfg, history, {rel: [rel] for rel in map(cfg.rel, project.texts)}).values():
        newer = None  # the commit after the version being read: the one that changed it
        for change, _, text in versions:
            left = wanted - found.keys()
            low = text.lower()
            if any(name in low for name in left) and (g := _parsed(text)) is not None:
                for p in (SKOS.prefLabel, RDFS.label, SKOS.altLabel):
                    for node, name in g.subject_objects(p):
                        key = str(name).strip().lower()
                        if (isinstance(name, Literal) and isinstance(node, URIRef) and key in left and key not in found
                                and (node, None, None) in project.data):
                            found[key] = {"key": str(node), "until": _until(newer)}
            newer = change
    return found


def former_titles(config: Config, history: dict, wanted: set[str]) -> dict[str, dict]:
    """Of the names in `wanted` (lower case), those that were the title, another name or the file of an article that is
    still there: {name: {article: its id, until}}."""
    from ..files.history import renames

    if not wanted:
        return {}
    places = {path: [path] for path in find(config).texts}
    for old, new in renames(config.root, config.articles_path).items():
        if new in places:
            places[new].append(old)
    found: dict[str, dict] = {}
    for path, versions in _versions(config, history, places).items():
        newer = None
        for change, was, text in versions:
            data = front_matter_yaml(text).get("data") or {}
            heading = re.search(r"^#[ \t]+(.+?)[ \t]*#*$", _body(text), re.MULTILINE)
            aliases = data.get("aliases") or []
            for name in (data.get("title") or (heading.group(1) if heading else ""), *([aliases] if isinstance(aliases, str) else aliases),
                         article_id(config, was), Path(was).stem):
                key = str(name).strip().lower()
                if key in wanted and key not in found:
                    found[key] = {"article": article_id(config, path), "until": _until(newer)}
            newer = change
    return found


def former_columns(config: Config, wanted: set[str]) -> dict[str, dict]:
    """Of the tables and columns in `wanted` ("data:cause_key", lower case), those that the data had before, from the
    earlier versions of its pinned manifests: {name: {where: the column's table, table: whether it is a table, until}}. Not
    those of a source whose names the website doesn't show."""
    import json

    from ..files.history import project_history
    from .data import file_of

    found: dict[str, dict] = {}
    files = [config.rel(file_of(config, s)) for s in config.data if s.publish in ("full", "names")] if wanted else []
    if not files:
        return found
    for versions in _versions(config, project_history(config.root, files), {f: [f] for f in files}).values():
        newer = None
        for change, _, text in versions:
            try:
                tables = json.loads(text).get("tables") or []
            except (ValueError, AttributeError):
                tables = []
            for t in tables:
                table = str(t.get("name", ""))
                had = {table.lower(): "", table.lower().split(".")[-1]: ""}
                had.update({str(c.get("name", "")).lower(): table for c in t.get("columns") or []})
                for name, where in had.items():
                    if DATA + name in wanted:
                        found.setdefault(DATA + name, {"where": where, "table": not where, "until": _until(newer)})
            newer = change
    return found


# -- addresses (as articles.js makes them) -------------------------------------------------------------------------

def article_id(config: Config, path: str) -> str:
    """An article's id: its path in the folder, without .md."""
    return path[len(config.articles_path) + 1:][:-3]


def _slug_part(text: str) -> str:
    import unicodedata

    s = re.sub("[̀-ͯ]", "", unicodedata.normalize("NFKD", text))
    s = re.sub(r"[^\x00-\x7f]", "", s)
    return re.sub(r"[^A-Za-z0-9]+", "-", s).strip("-").lower()


def slug_of(article: str) -> str:
    """The slug of an article's address (a/<slug>.html), as articles.js slugOf."""
    return "/".join(_slug_part(p) or "article" for p in article.split("/"))


def page_of(config: Config, path: str) -> str:
    """The website address of an article (a/<slug>.html) or of a picture or file next to it (its folders as slugs,
    its name as it is), relative to the website's root."""
    rel = path[len(config.articles_path) + 1:]
    if rel.lower().endswith(".md"):
        return f"a/{slug_of(rel[:-3])}.html"
    folders, _, name = rel.rpartition("/")
    return f"a/{slug_of(folders) + '/' if folders else ''}{name}"


# -- "May be out of date" (D11) ------------------------------------------------------------------------------------

def _when(iso: str):
    try:
        d = dt.datetime.fromisoformat(iso)
    except (TypeError, ValueError):
        return None
    return d if d.tzinfo else d.replace(tzinfo=dt.UTC)


def _day(when) -> str:
    return f"{when.day} {when.strftime('%b')} {when.year}"


def _meaning(g, node, lang: str, ns: str) -> dict:
    """The fields of an entity that carry its meaning, to compare two versions: its name (in the main language),
    definitions, usage rules and scope notes (in any language), broader ones, a relation's domain and range, what an
    individual is linked to by the vocabulary's own relations (`ns`), and whether it is retired."""
    from rdflib import Literal, URIRef
    from rdflib.namespace import OWL, RDFS, SKOS

    from ..files.namespaces import CMNS_AV
    from ..files.project import status_of

    def texts(p) -> set:
        return {(o.language or "", str(o)) for o in g.objects(node, p) if isinstance(o, Literal)}

    def things(*preds) -> set:
        return {str(o) for p in preds for o in g.objects(node, p) if isinstance(o, URIRef)}

    names = {t for t in texts(SKOS.prefLabel) | texts(RDFS.label) if t[0] in (lang, "")}
    return {"name": names, "definition": texts(SKOS.definition), "usage rule": texts(CMNS_AV.usageNote),
            "scope note": texts(SKOS.scopeNote),
            "broader": things(SKOS.broader, RDFS.subClassOf, RDFS.subPropertyOf), "domain": things(RDFS.domain), "range": things(RDFS.range),
            "facts": {(str(p), str(o)) for p, o in g.predicate_objects(node) if str(p).startswith(ns)},
            "status": status_of(g, node) in ("deprecated", "withdrawn") or (node, OWL.deprecated, Literal(True)) in g}


def _body(text: str) -> str:
    """An article's text without its front matter."""
    lines = text.replace("\r\n", "\n").split("\n")
    if lines[0].strip() != "---":
        return text.strip()
    end = next((i for i, line in enumerate(lines[1:], 1) if line.rstrip() in ("---", "...")), 0)
    return "\n".join(lines[end + 1:]).strip()


# What names a source: [^1] and [@en-13698-1, clause 3] in the text, and a note below it, with its first sentence that has the link.
_NOTE = re.compile(r"^\[\^[^\]\s]+\]:[ \t]*((?:.*)(?:\n(?!\[\^)[ \t]*\S.*)*)", re.MULTILINE)
_MARK = re.compile(r"\s*(?:\[\^[^\]\s]+\](?!:)|\[@[A-Za-z0-9][^\[\]]*\](?!\())")
_NAMED = re.compile(r"^.*?(?:\]\(\s*<?https?://[^)\s]*\)|<?https?://\S+|\[@[A-Za-z0-9][^\[\]]*\]).*?(?:\.(?=\s+[^\Wa-z\d_])|$)", re.DOTALL)


def _said(text: str) -> str:
    """What an article says, to compare two versions of it: without its front matter, how it names its sources, and where its
    lines end. So giving a source a file of its own (termloom source collect) isn't a change of the text."""
    body = _NOTE.sub(lambda m: _NAMED.sub("", m[1], count=1), _body(text))
    return " ".join(_MARK.sub("", body).split())


@dataclass
class Passage:
    """A paragraph before and after a change, as diff.FieldChange has a field: for site_html.change_html."""
    old: list[str]
    new: list[str]


def paragraphs_changed(before: str, after: str) -> list[Passage]:
    """The paragraphs of an article's Markdown that differ, without its front matter."""
    was, now = ([" ".join(p.split()) for p in re.split(r"\n[ \t]*\n", _body(t)) if p.strip()] for t in (before, after))
    out = []
    for kind, a, b, c, d in difflib.SequenceMatcher(None, was, now, autojunk=False).get_opcodes():
        if kind != "equal":
            pairs = min(b - a, d - c)
            out += [Passage([was[a + i]], [now[c + i]]) for i in range(pairs)]
            out += [Passage([x], []) for x in was[a + pairs:b]] + [Passage([], [x]) for x in now[c + pairs:d]]
    return out


VERSIONS_FOR_DATE = 30  # how many versions of a term are read to say when its meaning changed: the most recent
UNCOMMITTED = "changed, and that isn't committed yet"


def _parsed(text: str | None):
    from rdflib import Graph

    if text is None:
        return None
    try:
        return Graph().parse(data=text, format="turtle")
    except Exception:  # noqa: BLE001 (a file that couldn't be read then: no comparison)
        return None


def _confirmed(config: Config, articles: list[dict], history: dict) -> dict[str, str]:
    """{path: the commit in which somebody last said that the article holds}: the one that last changed its `checked`,
    else the one that added it. Any other change of the text doesn't say so. An article whose `checked` changed and
    isn't committed yet was confirmed just now: it is left out, as is one that isn't in Git."""
    from ..files.history import _git, line_changes, read_versions

    root = config.root
    with_date = [a for a in articles if a.get("checked") and history.get(a["path"])]
    at = {a["path"]: history[a["path"]][-1].sha for a in articles if history.get(a["path"])}
    if not with_date:
        return at
    at.update({path: sha for path, sha in line_changes(root, config.articles_path, "^checked[ \t]*:").items()
               if any(a["path"] == path for a in with_date)})
    prefix = (_git(root, "rev-parse", "--show-prefix") or "").strip()
    changed = _uncommitted(root)
    last = read_versions(root, [("HEAD", prefix + a["path"]) for a in with_date if a["path"] in changed])
    for a in with_date:
        if a["path"] in changed:
            was = front_matter_yaml(last.get(("HEAD", prefix + a["path"]), "")).get("data") or {}
            if str(was.get("checked") or "") != a["checked"]:
                del at[a["path"]]
    return at


def _uncommitted(root: Path) -> set[str]:
    """The files that aren't as in the last commit, relative to `root`."""
    from ..files.history import _git

    return set((_git(root, "-c", "core.quotepath=off", "diff", "--name-only", "--relative", "HEAD") or "").splitlines())


def out_of_date(project, articles: list[dict], history: dict) -> dict[str, dict]:
    """The articles that may be out of date: {id: {why, changes, since: the first day of those changes, or ""}}. A term (or class) it is about had its name,
    definition, usage rule, scope note or broader one changed, or was deprecated, since somebody last said that the
    article holds (_confirmed): `why` is "the definition of Pallet changed on 20 Dec 2026", and `changes` has the texts
    before and after, [{key, name, field, was: [...], now: [...]}]. A translation may also be out of date because the text
    of the article it translates changed since.

    What counts is the vocabulary in that commit, not the days: so a branch that is merged later counts too, and so
    does a second change on the same day. From Git: without history (a shallow clone), or for an article that isn't
    committed yet, nothing is out of date."""
    from rdflib import URIRef
    from rdflib.namespace import DCTERMS

    from ..files.history import _git, read_versions, renames
    from ..files.project import is_tombstone

    cfg = project.config
    confirmed = _confirmed(cfg, articles, history)
    if not confirmed:
        return {}
    prefix = (_git(cfg.root, "rev-parse", "--show-prefix") or "").strip()
    texts = {cfg.rel(path): text for path, text in project.texts.items()}
    by_id = {a["id"]: a for a in articles}
    # The identifiers that `termloom rename` left behind: a term is still the term it was under its old one.
    renamed = {old: new for old in project.data.subjects(DCTERMS.isReplacedBy, None) if is_tombstone(project.data, old)
               for new in project.data.objects(old, DCTERMS.isReplacedBy)}
    moved: dict[str, list[str]] = {}  # a file -> the paths it had
    described: dict[str, list] = {}  # a file -> what it describes
    for node, files in project.subject_files.items():
        for f in files:
            described.setdefault(cfg.rel(f), []).append(node)
    for module in cfg.modules:
        for old, new in renames(cfg.root, module.path.strip("/")).items():
            moved.setdefault(new, []).append(old)
            # Before the first release a rename leaves nothing behind: the names of the files say what the identifiers were.
            was, now = Path(old).stem, Path(new).stem
            for node in described.get(new, []) if was != now else []:
                if str(node).endswith(("/" + now, "#" + now)) and (then := URIRef(str(node)[:-len(now)] + was)) not in project.subject_files:
                    renamed[then] = node
    before: dict = {}
    for old, new in renamed.items():
        before.setdefault(new, []).append(old)

    def places(node) -> list[tuple]:
        """Where the entity may have been then: [(identifier, path)], the likeliest first."""
        out = []
        for n in (node, *before.get(node, [])):
            file = project.file_of(n) or project.file_of(node)
            if file is not None:
                out += [(n, rel) for rel in (cfg.rel(file), *moved.get(cfg.rel(file), []))]
        return out

    wanted = {}
    for a in articles:
        if a["path"] in confirmed:
            wanted[a["id"]] = [(URIRef(key), places(URIRef(key))) for key in a["about"]]
    uncommitted = _uncommitted(cfg.root)
    asked = [(confirmed[by_id[i]["path"]], prefix + rel) for i, about in wanted.items() for _, ps in about for _, rel in ps]
    for a in articles:
        if a["path"] in confirmed and (original := by_id.get(a.get("translationOf") or "")):
            asked.append((confirmed[a["path"]], prefix + original["path"]))
    versions = read_versions(cfg.root, asked)
    graphs: dict = {}
    days: list[str] = []  # when what one article explains changed

    def now_called(iri: str) -> str:
        return str(renamed.get(URIRef(iri), iri))

    def meaning_then(node, places: list[tuple], sha: str) -> dict | None:
        """What the entity meant in a commit, or None when it wasn't there or can't be read."""
        for n, rel in places:
            text = versions.get((sha, prefix + rel))
            if text is None:
                continue
            if n == node and text == texts.get(rel):
                return _meaning(project.data, node, cfg.default_language, cfg.ontology_ns)  # the same file: nothing changed
            if (sha, rel) not in graphs:
                graphs[(sha, rel)] = _parsed(text)
            g = graphs[(sha, rel)]
            if g is not None and (n, None, None) in g:
                was = _meaning(g, n, cfg.default_language, cfg.ontology_ns)
                return {**was, **{f: {now_called(x) for x in was[f]} for f in ("broader", "domain", "range")},
                        "facts": {(now_called(p), now_called(o)) for p, o in was["facts"]}}
        return None

    def changed_when(node, places: list[tuple], now: dict) -> str:
        """"changed on 20 Dec 2026": the commit since which the entity means what it does now."""
        commits = list({c.sha: c for _, rel in places for c in history.get(rel, [])}.values())[:VERSIONS_FOR_DATE]
        versions.update(read_versions(cfg.root, [(c.sha, prefix + rel) for c in commits for _, rel in places]))
        since = None
        for c in commits:  # newest first
            if meaning_then(node, places, c.sha) not in (None, now):
                break
            since = c
        when = _when(since.date) if since else None
        if when:
            days.append(when.isoformat()[:10])
        return f"changed on {_day(when)}" if when else UNCOMMITTED

    def shown(field: str, values: set) -> list[str]:
        if field == "facts":
            return sorted(f"{project.label(URIRef(p))} {project.label(URIRef(o))}" for p, o in values)
        return sorted(project.label(URIRef(v)) if field in ("broader", "domain", "range") else v[1] for v in values)

    out: dict[str, dict] = {}
    for a in articles:
        sha = confirmed.get(a["path"])
        if not sha:
            continue
        reasons, details, translation = [], [], False
        days.clear()
        if original := by_id.get(a.get("translationOf") or ""):
            was = versions.get((sha, prefix + original["path"]))
            now = _original_text(cfg, original)
            if was is not None and _said(was) != _said(now):
                last = None if original["path"] in uncommitted else _when(history[original["path"]][0].date)
                translation = True
                if last:
                    days.append(last.isoformat()[:10])
                reasons.append(f"the article it translates, {original['title']}, {f'changed on {_day(last)}' if last else UNCOMMITTED}")
        for node, there in wanted[a["id"]]:
            was = meaning_then(node, there, sha)
            if was is None:
                continue
            now = _meaning(project.data, node, cfg.default_language, cfg.ontology_ns)
            fields = [f for f in was if was[f] != now[f]]
            if not fields:
                continue
            name, when = project.label(node), changed_when(node, there, now)
            if fields == ["status"]:
                reasons.append(f"{name} was deprecated{when[len('changed'):]}" if now["status"] else f"{name} changed status{when[len('changed'):]}")
                continue
            words = [f for f in fields if f != "status"]
            said = words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]
            reasons.append(f"the {said} of {name} {when}")
            details += [{"key": str(node), "name": name, "field": f, "was": shown(f, was[f] - now[f]), "now": shown(f, now[f] - was[f])} for f in words]
        if reasons:
            out[a["id"]] = {"why": "; ".join(reasons), "changes": details, "translation": translation, "since": min(days, default="")}
    return out


def seen_code(project, article: dict, articles: list[dict]) -> str:
    """A short code of what somebody sees who reads the article now: its text and what the terms it is about mean (for a
    translation also the original's text). It says whether an answer from the website is still about the same."""
    import hashlib

    from rdflib import URIRef

    cfg = project.config
    original = next((a for a in articles if a["id"] == article.get("translationOf")), None)
    parts = [_body(_original_text(cfg, article)), _body(_original_text(cfg, original)) if original else ""]
    for key in article["about"]:
        meaning = _meaning(project.data, URIRef(key), cfg.default_language, cfg.ontology_ns)
        parts.append(repr([key, *((f, sorted(v) if isinstance(v, set) else v) for f, v in meaning.items())]))
    return hashlib.sha1("\0".join(parts).encode("utf-8")).hexdigest()[:12]


def _original_text(config: Config, original: dict) -> str:
    try:
        return (config.root / original["path"]).read_text(encoding="utf-8")
    except OSError:
        return ""


# -- in a pull request's comment (termloom diff) ---------------------------------------------------------------------

def text_changed(config: Config, articles: list[dict], history: dict) -> dict[str, str]:
    """The checked articles whose text changed since somebody checked them: {id: "changed on 20 Dec 2026"}. Whoever checked
    it hasn't read the new text. Front matter isn't text, nor is how it names its sources."""
    from ..files.history import _git, read_versions, renames

    checked = [a for a in articles if a.get("checked")]
    confirmed = _confirmed(config, checked, history) if checked else {}
    if not confirmed:
        return {}
    prefix = (_git(config.root, "rev-parse", "--show-prefix") or "").strip()
    places: dict[str, list[str]] = {a["path"]: [a["path"]] for a in checked}
    for old, new in renames(config.root, config.articles_path).items():
        if new in places:
            places[new].append(old)
    versions = read_versions(config.root, [(confirmed[path], prefix + p) for path in confirmed for p in places[path]])

    def then(path: str, sha: str) -> str | None:
        text = next((versions[k] for p in places[path] if (k := (sha, prefix + p)) in versions), None)
        return None if text is None else _said(text)

    out = {}
    for a in checked:
        path = a["path"]
        if path not in confirmed:
            continue
        now, was = _said((config.root / path).read_text(encoding="utf-8")), then(path, confirmed[path])
        if was is None or was == now:
            continue
        commits = history.get(path, [])[:VERSIONS_FOR_DATE]
        versions.update(read_versions(config.root, [(c.sha, prefix + p) for c in commits for p in places[path]]))
        since = None
        for c in commits:  # newest first: the first commit since which the text is as it is now
            if then(path, c.sha) != now:
                break
            since = c
        when = _when(since.date) if since else None
        out[a["id"]] = f"changed on {_day(when)}" if when else UNCOMMITTED
    return out


def _new_or_moved(config: Config, base: str) -> tuple[set[str], dict[str, str]]:
    """The articles that aren't in the Git revision `base`, and of those the ones that were elsewhere: {new: old}."""
    from ..files.history import _git

    there = set((_git(config.root, "-c", "core.quotepath=off", "ls-tree", "-r", "--name-only", base, "--", config.articles_path) or "").splitlines())
    new = {p for p in find(config).texts if p not in there}
    moved = {}
    for line in (_git(config.root, "-c", "core.quotepath=off", "diff", "--name-status", "-M", "--diff-filter=R", "--relative", base, "--", config.articles_path) or "").splitlines():
        parts = line.split("\t")
        if len(parts) == 3:
            moved[parts[2]] = parts[1]
    return new, moved


def _name(who: str) -> str:
    """A name between backticks, so that nobody is notified."""
    return " ".join(who.replace("`", "").split())[:80]


LOOK_LINES = 10  # how many changes the articles that only link to them are named for


def _checked_by(config: Config, path: str, base: str) -> str:
    """Who an article newly says checked it, compared with the Git revision `base`: "" when that is as it was."""
    from ..files.history import _git

    def said(text: str | None) -> tuple:
        data = front_matter_yaml(text or "").get("data") or {}
        return data.get("checked"), data.get("checked_by")

    file = config.root / path
    now = said(file.read_text(encoding="utf-8") if file.is_file() else "")
    return str(now[1]).strip() if now[1] and now != said(_git(config.root, "show", f"{base}:./{path}")) else ""


def pr_section(project, changes: list, paths: list[str], base: str = "", author: str = "") -> str:
    """The section 'Articles' of a pull request's comment (markdown), or "": the articles it adds, changes or
    deletes, and the articles about what it changes the meaning of (name, definition, usage rule, scope note,
    broader one, status), to check before it is merged: the earliest moment they can go out of date. Then those that only
    link to it, or to what a new term was put under: they aren't marked later, so this is where somebody sees it.
    `base`: the revision it is compared with, which says which articles are new. `author`: who made the pull request, to say
    when an article got the name of somebody else as the one who checked it."""
    from rdflib import URIRef
    from rdflib.namespace import DCTERMS

    from ..files.project import is_tombstone

    cfg = project.config
    if not cfg.articles_path:
        return ""
    folder = cfg.articles_path + "/"
    index = check(project)["articles"] if find(cfg).texts else []
    by_path = {a["path"]: a for a in index}
    new, moved = _new_or_moved(cfg, base) if base else (set(), {})
    lines = []
    for path in paths:
        if not path.startswith(folder) or not path.lower().endswith(".md") or _reserved(Path(path[len(folder):])):
            continue
        a = by_path.get(path)
        done = "Deletes" if not a else "Moves" if path in moved else "Adds" if path in new else "Changes"
        was = f", which was `{moved[path]}`" if a and path in moved else ""
        by = _checked_by(cfg, path, base) if a and base else ""
        lines.append(f"- {done} the article {'*' + a['title'] + '* ' if a else ''}(`{path}`{was})" + (f", checked by `{_name(by)}`" if by else ""))
        if by and author and by.lstrip("@").lower() != author.lstrip("@").lower():
            lines.append(f"    - **Look at this:** the article says that `{_name(by)}` checked it, but `{_name(author)}` made this pull request. "
                         "Only somebody who read the article should be named.")
    meaning = {"name", "definition", "usageRule", "scopeNote", "broader", "superclass", "rule", "status", "deprecated",
               "domain", "range", "superproperty"}
    touched = set(paths)
    check_lines, look_lines = [], []

    def linking(*nodes) -> list[dict]:
        keys = {str(n) for n in nodes if n is not None}
        return [a for a in index if keys & {*a["about"], *a["links"]} and a["path"] not in touched]

    def titles(articles: list[dict]) -> str:
        return ", ".join(f"*{a['title']}* (`{a['path']}`)" for a in articles)

    def renamed(node) -> bool:
        return any(is_tombstone(project.data, old) for old in project.data.subjects(DCTERMS.isReplacedBy, node))

    def field_name(f) -> str:
        return project.label(URIRef(f.id)) if f.id.startswith(cfg.ontology_ns) else f.name

    for ch in changes:
        parents = _above(project, ch.subject) if ch.kind == "added" and ch.entity in ("term", "class") and not renamed(ch.subject) else []
        for parent, names in parents:
            if articles := linking(parent, *names):
                look_lines.append(f"- **{project.label(ch.subject)}** is new below **{project.label(parent)}**: {titles(articles)}")
        if ch.kind != "changed":
            continue
        # A translation of a name doesn't change the meaning. A fact is a property of the vocabulary's own.
        said = [f for f in ch.fields if (f.id in meaning or f.id.startswith(cfg.ontology_ns)) and (f.main or f.id != "name")]
        if not said:
            continue
        models = project.data.value(ch.subject, DCTERMS.subject)
        if articles := [a for a in linking(ch.subject, models) if str(ch.subject) not in a["about"]]:
            look_lines.append(f"- **{project.label(ch.subject)}** ({', '.join(dict.fromkeys(field_name(f) for f in said if f.id != 'deprecated')) or 'status'}): {titles(articles)}")
        about = [a for a in index if str(ch.subject) in a["about"] and a["path"] not in touched]
        if about:
            names = titles(about)
            n = len(about)
            check_lines.append(f"- {n} article{'s' if n > 1 else ''} explain{'' if n > 1 else 's'} "
                               f"**{project.label(ch.subject)}**: {names}. Check whether {'they' if n > 1 else 'it'} still hold"
                               f"{'' if n > 1 else 's'}, and click *I checked this* in the editor.")
    if not lines and not check_lines and not look_lines:
        return ""
    out = ["### Articles", ""]
    if lines:
        out += [*lines, ""]
    if check_lines:
        out += ["This changes the meaning of terms that articles explain:", "", *check_lines, ""]
    if look_lines:
        rest = len(look_lines) - LOOK_LINES
        out += ["These articles only link to what changes. Look whether they say something about it that no longer holds:", "",
                *look_lines[:LOOK_LINES], *([f"- and {rest} more"] if rest > 0 else []), ""]
    return "\n".join(out).rstrip() + "\n"


def _above(project, node) -> list[tuple]:
    """What a new term or class was put under: [(the broader term, class or module, [the term it models])]."""
    from rdflib import URIRef
    from rdflib.namespace import DCTERMS, RDFS, SKOS

    g = project.data
    return [(o, [t for t in g.objects(o, DCTERMS.subject) if isinstance(t, URIRef)])
            for p in (SKOS.broader, RDFS.subClassOf, SKOS.topConceptOf) for o in g.objects(node, p) if isinstance(o, URIRef)]


# -- termloom rename ----------------------------------------------------------------------------------------------

def rename_in(text: str, forms: dict[str, str]) -> str:
    """An article with the names in `forms` ({old: new}: an IRI, prefix:id or id) changed where they name an entity:
    in `about` in the front matter and as the target of [[wikilinks]]. Other text is left as it is."""

    def wikilink(m) -> str:
        target, rest = m.group(2), m.group(3) or ""
        head, sep, heading = target.partition("#")
        new = forms.get(head.strip())
        return f"{m.group(1)}{new}{sep}{heading}{rest}]]" if new else m.group(0)

    lines = text.split("\n")
    in_fm = bool(lines) and lines[0].strip() == "---"
    in_about = False
    out = []
    for i, line in enumerate(lines):
        if in_fm and i > 0 and line.rstrip() in ("---", "..."):
            in_fm = False
            out.append(line)
            continue
        if in_fm and i > 0:
            key = re.match(r"^([A-Za-z_][\w-]*)\s*:", line)
            if key:
                in_about = key.group(1) == "about"
            if in_about:
                for old, new in forms.items():
                    line = re.sub(r"(?<=[\s\[,'\"])" + re.escape(old) + r"(?=['\"]?\s*(?:[,\]#]|$))", new, line)
            out.append(line)
            continue
        out.append(re.sub(r"(!?\[\[)([^\[\]\n|]+?)(\\?\|[^\[\]\n]*)?\]\]", wikilink, line))
    return "\n".join(out)


def rename_forms(config: Config, old: str, new: str, taken: set[str] | frozenset[str] = frozenset()) -> dict[str, str]:
    """The ways an article may name the entity `old` (an IRI), with what they become when it is `new`. `taken`: names
    (lower case) that mean something else, so that [[Pallet]], the term, stays when the class Pallet is renamed."""
    forms = {old: new}
    for prefix, ns in config.all_prefixes().items():
        if prefix and old.startswith(ns) and new.startswith(ns):
            forms[f"{prefix}:{old[len(ns):]}"] = f"{prefix}:{new[len(ns):]}"
    # By its id alone. The addresses may lie under each other (def/ and def/ontology/): the longest that fits is the one.
    ns = max((n for n in (config.base_iri, config.ontology_ns, config.individuals_ns) if old.startswith(n)), key=len, default="")
    if ns and new.startswith(ns) and old[len(ns):].lower() not in taken:
        forms[old[len(ns):]] = new[len(ns):]
    return forms
