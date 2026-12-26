"""Articles: Markdown pages about the terms, in one folder (`articles.path`, default `articles/`). An article's front
matter says what it is `about`; [[wikilinks]] in its text link terms. Reading, rendering and checking them is the
editor's articles.js, run by the checks engine, so `termloom validate`, the website and the editor agree; this module
finds the files, reads their front matter as YAML (which articles.js compares with its own subset reader) and turns
the engine's problems into Issues. See reports/Articles design.html."""

from __future__ import annotations

import datetime as dt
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
    import re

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


def check(project, history: dict | None = None) -> dict:
    """{issues: [{severity, rule, message, focus, file}], articles: [...], former: {...}} of a loaded project's articles
    (articles.js checkProjectArticles, run by the checks engine). Nothing when the project has no articles. A link by a
    name that names nothing gets "did you mean" when Git knows an entity that was called that (former_names, from
    `history`, or the project's history read when there is such a link)."""
    cfg = project.config
    found = find(cfg)
    if not found.texts and not found.assets:
        return {"issues": [], "articles": []}
    from . import engine
    from .project_data import external_data

    given = {"external": external_data(cfg), **payload(cfg, found)}

    def checked(**more) -> dict:
        return engine.with_files(project, lambda x: engine.module("articles").call("checkProjectArticles", x), **given, **more)

    out = checked()
    # Links that name nothing (articles.js names, link: true): perhaps by a name a term had before.
    dead = {n["name"].strip().lower() for a in out["articles"] for n in a.get("names", []) if n.get("link")}
    out["former"] = {}
    if dead:
        if history is None:
            from ..files.history import project_history
            history = project_history(cfg.root, [m.path.strip("/") for m in cfg.modules])
        former = former_names(project, history, dead)
        if former:
            out = checked(former=former)
            out["former"] = former
    return out


NAMES_IN_HISTORY = 30  # the versions of each file read for names it had: the most recent


def former_names(project, history: dict, wanted: set[str]) -> dict[str, dict]:
    """Of the names in `wanted` (lower case), those that were a name or other name of an entity that is still in the
    vocabulary: {name: {key, until}}, `until` the day the name went (in the commit after the last version that had it;
    "" when that change isn't committed yet). From Git, most recent first; empty without history."""
    from rdflib import Graph, Literal, URIRef
    from rdflib.namespace import RDFS, SKOS

    from ..files.history import _git

    cfg = project.config
    prefix = (_git(cfg.root, "rev-parse", "--show-prefix") or "").strip()
    found: dict[str, dict] = {}
    for path in project.texts:
        rel = cfg.rel(path)
        newer = None  # the commit after the version being read: the one that changed it
        for change in history.get(rel, [])[:NAMES_IN_HISTORY]:
            left = wanted - found.keys()
            if not left:
                return found
            text = _git(cfg.root, "show", f"{change.sha}:{prefix}{rel}")
            low = (text or "").lower()
            if text is not None and any(name in low for name in left):
                g = Graph()
                try:
                    g.parse(data=text, format="turtle")
                except Exception:  # noqa: BLE001 (a version that couldn't be read)
                    g = Graph()
                for p in (SKOS.prefLabel, RDFS.label, SKOS.altLabel):
                    for node, name in g.subject_objects(p):
                        key = str(name).strip().lower()
                        if (isinstance(name, Literal) and isinstance(node, URIRef) and key in left and key not in found
                                and (node, None, None) in project.data):
                            when = _when(newer.date) if newer else None
                            found[key] = {"key": str(node), "until": _day(when) if when else ""}
            newer = change
    return found


# -- addresses (as articles.js makes them) -------------------------------------------------------------------------

def article_id(config: Config, path: str) -> str:
    """An article's id: its path in the folder, without .md."""
    return path[len(config.articles_path) + 1:][:-3]


def _slug_part(text: str) -> str:
    import re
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


def _checked(text: str):
    try:
        d = dt.date.fromisoformat(str(text)[:10])
    except ValueError:
        return None
    return dt.datetime(d.year, d.month, d.day, 23, 59, 59, tzinfo=dt.UTC)


def _day(when) -> str:
    return f"{when.day} {when.strftime('%b')} {when.year}"


def _meaning(g, node, lang: str) -> dict:
    """The fields of an entity that carry its meaning, to compare two versions: its name (in the main language),
    definitions, usage rules and scope notes (in any language), broader ones, and whether it is retired."""
    from rdflib import Literal
    from rdflib.namespace import OWL, RDFS, SKOS

    from ..files.namespaces import CMNS_AV
    from ..files.project import status_of

    def texts(p) -> set:
        return {(o.language or "", str(o)) for o in g.objects(node, p) if isinstance(o, Literal)}

    names = {t for t in texts(SKOS.prefLabel) | texts(RDFS.label) if t[0] in (lang, "")}
    return {"name": names, "definition": texts(SKOS.definition), "usage rule": texts(CMNS_AV.usageNote),
            "scope note": texts(SKOS.scopeNote),
            "broader": {str(o) for p in (SKOS.broader, RDFS.subClassOf) for o in g.objects(node, p)},
            "status": status_of(g, node) in ("deprecated", "withdrawn") or (node, OWL.deprecated, Literal(True)) in g}


def _body(text: str) -> str:
    """An article's text without its front matter."""
    lines = text.replace("\r\n", "\n").split("\n")
    if lines[0].strip() != "---":
        return text.strip()
    end = next((i for i, line in enumerate(lines[1:], 1) if line.rstrip() in ("---", "...")), 0)
    return "\n".join(lines[end + 1:]).strip()


def out_of_date(project, articles: list[dict], history: dict) -> dict[str, str]:
    """For each article that may be out of date, why: a term (or class) it is about had its name, definition, usage
    rule, scope note or broader one changed, or was deprecated, after the article last changed or was checked (its
    `checked` date). {id: "the definition of Pallet changed on 20 Dec 2026"}. From Git: without history (a shallow
    clone), or for an article that isn't committed yet, nothing is out of date. A translation may also be out of date
    because the text of the article it translates changed since."""
    from rdflib import Graph, URIRef

    from ..files.history import _git

    cfg = project.config
    prefix = (_git(cfg.root, "rev-parse", "--show-prefix") or "").strip()
    out: dict[str, str] = {}
    old_graphs: dict[tuple[str, str], Graph | None] = {}
    by_id = {a["id"]: a for a in articles}
    for a in articles:
        own = history.get(a["path"])
        if not own:
            continue
        ref = max(filter(None, [_when(own[0].date), _checked(a.get("checked", ""))]))
        reasons = []
        if original := by_id.get(a.get("translationOf") or ""):
            rel = original["path"]
            changes = history.get(rel, [])
            base = next((c for c in changes if (_when(c.date) or ref) <= ref), None)
            if base is not None and base is not changes[0]:
                was, now = (_git(cfg.root, "show", f"{c.sha}:{prefix}{rel}") for c in (base, changes[0]))
                if was is not None and now is not None and _body(was) != _body(now):
                    reasons.append(f"the article it translates, {original['title']}, changed on {_day(_when(changes[0].date))}")
        for key in a["about"]:
            node = URIRef(key)
            file = project.file_of(node)
            if file is None:
                continue
            rel = cfg.rel(file)
            changes = history.get(rel, [])
            newer = [c for c in changes if (_when(c.date) or ref) > ref]
            base = next((c for c in changes if (_when(c.date) or ref) <= ref), None)
            if not newer or base is None:
                continue
            if (base.sha, rel) not in old_graphs:
                text = _git(cfg.root, "show", f"{base.sha}:{prefix}{rel}")
                g = None
                if text is not None:
                    try:
                        g = Graph().parse(data=text, format="turtle")
                    except Exception:  # noqa: BLE001 (a file that couldn't be read then: no comparison)
                        g = None
                old_graphs[(base.sha, rel)] = g
            old = old_graphs[(base.sha, rel)]
            if old is None:
                continue
            was, now = _meaning(old, node, cfg.default_language), _meaning(project.data, node, cfg.default_language)
            fields = [f for f in was if was[f] != now[f]]
            if not fields:
                continue
            name = project.label(node)
            if fields == ["status"]:
                reasons.append(f"{name} was deprecated on {_day(_when(newer[0].date))}" if now["status"] else
                               f"{name} changed status on {_day(_when(newer[0].date))}")
                continue
            words = [f for f in fields if f != "status"]
            said = words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]
            reasons.append(f"the {said} of {name} changed on {_day(_when(newer[0].date))}")
        if reasons:
            out[a["id"]] = "; ".join(reasons)
    return out


# -- in a pull request's comment (termloom diff) ---------------------------------------------------------------------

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


def pr_section(project, changes: list, paths: list[str], base: str = "") -> str:
    """The section 'Articles' of a pull request's comment (markdown), or "": the articles it adds, changes or
    deletes, and the articles about what it changes the meaning of (name, definition, usage rule, scope note,
    broader one, status), to check before it is merged: the earliest moment they can go out of date. `base`: the
    revision it is compared with, which says which articles are new."""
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
        lines.append(f"- {done} the article {'*' + a['title'] + '* ' if a else ''}(`{path}`{was})")
    meaning = {"name", "definition", "usageRule", "scopeNote", "broader", "superclass", "rule", "status", "deprecated"}
    touched = set(paths)
    check_lines = []
    for ch in changes:
        if ch.kind != "changed":
            continue
        # A translation of a name doesn't change the meaning.
        if not any(f.id in meaning and (f.main or f.id != "name") for f in ch.fields):
            continue
        about = [a for a in index if str(ch.subject) in a["about"] and a["path"] not in touched]
        if about:
            names = ", ".join(f"*{a['title']}* (`{a['path']}`)" for a in about)
            n = len(about)
            check_lines.append(f"- {n} article{'s' if n > 1 else ''} explain{'' if n > 1 else 's'} "
                               f"**{project.label(ch.subject)}**: {names}. Check whether {'they' if n > 1 else 'it'} still hold"
                               f"{'' if n > 1 else 's'}, and set `checked` to today's date in {'each' if n > 1 else 'it'}.")
    if not lines and not check_lines:
        return ""
    out = ["### Articles", ""]
    if lines:
        out += [*lines, ""]
    if check_lines:
        out += ["This changes the meaning of terms that articles explain:", "", *check_lines, ""]
    return "\n".join(out).rstrip() + "\n"


# -- termloom rename ----------------------------------------------------------------------------------------------

def rename_in(text: str, forms: dict[str, str]) -> str:
    """An article with the names in `forms` ({old: new}: an IRI, prefix:id or id) changed where they name an entity:
    in `about` in the front matter and as the target of [[wikilinks]]. Other text is left as it is."""
    import re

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


def rename_forms(config: Config, old: str, new: str) -> dict[str, str]:
    """The ways an article may name the entity `old` (an IRI), with what they become when it is `new`."""
    forms = {old: new}
    for prefix, ns in config.all_prefixes().items():
        if prefix and old.startswith(ns) and new.startswith(ns):
            forms[f"{prefix}:{old[len(ns):]}"] = f"{prefix}:{new[len(ns):]}"
    for ns in (config.base_iri, config.ontology_ns, config.individuals_ns):
        if old.startswith(ns) and new.startswith(ns):
            forms[old[len(ns):]] = new[len(ns):]
            break
    return forms
