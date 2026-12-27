"""A termloom vocabulary and its articles as an Open Knowledge Format bundle: a zip file with a folder of Markdown files
that agents and other tools read (https://github.com/open-knowledge-format/open-knowledge-format, SPEC.md, version 0.3).

Every term, class, property, individual and group is a card, and every article a file with its pictures beside it, in the
folder it has in the project. Relations are ordinary links, and in the front matter also fields that say which relation it is
(x-termloom-broader): the format has no links with a meaning, and lets a tool that doesn't know a field skip it.

It uses only what termloom's Python API documents, so it goes on working with later versions.
"""

from __future__ import annotations

import io
import posixpath
import re
import sys
import zipfile
from collections.abc import Callable
from urllib.parse import quote, unquote

import yaml

VERSION = "0.3"
RESERVED = {"index", "log"}  # file names the format keeps for itself
FOLDERS = {"term": "terms", "class": "classes", "individual": "individuals", "group": "groups"}  # the others are properties
TYPES = {"term": "Term", "class": "Class", "individual": "Individual", "group": "Group of terms", "object": "Relationship",
         "datatype": "Property", "annotation": "Property", "property": "Property"}
STATUS = {"approved": "stable", "draft": "draft", "deprecated": "deprecated", "withdrawn": "deprecated"}
# The digest's fields that point to other things: how a card says them.
RELATIONS = {"broader": "Broader", "classes": "Modelled by the class", "terms": "Models the term", "superclasses": "Subclass of",
             "superproperties": "Subproperty of", "domain": "Domain", "range": "Range", "inverse": "Inverse of", "types": "Instance of",
             "members": "Members", "replacedBy": "Use instead"}
LINK = re.compile(r"(\]\(\s*)(<[^>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)")
FOOTNOTE = re.compile(r"^\[\^([^\]\s]+)\]:[ \t]*(.+(?:\n(?:[ \t]+\S.*))*)", re.MULTILINE)
ADDRESS = re.compile(r"https?://[^\s<>)\]]+[^\s<>)\].,;:]")
CREATIVE_COMMONS = re.compile(r"creativecommons\.org/(licenses|publicdomain)/([a-z-]+)/(\d\.\d)")


def bundle(project) -> bytes:
    """The export format `okf`: the bundle as a zip file."""
    digest = project.digest()
    about, lang = digest["ontology"], digest["ontology"]["defaultLanguage"]
    site = about.get("site") or ""
    # What stands outside the vocabulary (rdfs:label, schema:Organization) has no card: links to it go to its address.
    things = [e for e in [*digest["entities"], *digest.get("groups", [])] if not e.get("external")]
    articles = []
    for a in project.articles():
        if a.get("withheld"):  # termloom doesn't give it to assistants either
            print(f"Left out {a['path']}: {a['withheld']}", file=sys.stderr)
        else:
            articles.append(a)

    places: dict[str, str] = {}  # an entity's address, or an article's path in the project -> its file in the bundle
    taken: set[str] = set()

    def place(key: str, folder: str, name: str) -> None:
        name = f"{name}-page" if name.lower() in RESERVED else name
        path, n = f"{folder}/{name}.md", 2
        while path.lower() in taken:  # file names that differ only in capitals are one file on many computers
            path, n = f"{folder}/{name}-{n}.md", n + 1
        taken.add(path.lower())
        places[key] = path

    for a in articles:
        folder, _, name = a["id"].rpartition("/")
        place(a["path"], posixpath.join("articles", folder), name)
    for e in things:
        place(e["iri"], FOLDERS.get(e["kind"], "properties"), re.sub(r"[^\w.-]+", "-", re.split(r"[/#]", e["iri"].rstrip("/#"))[-1]))

    rests: dict[str, list[dict]] = {}  # an entity's address, or an article's id -> its sources
    for s in project.sources() if hasattr(project, "sources") else []:  # termloom has them since 0.21
        if s["url"] or s["iri"]:
            said = {**({"id": s["key"]} if s["key"] else {}), "resource": s["url"] or s["iri"], "title": s["line"]}
            for x in [*(e["iri"] for e in s["entities"]), *(a["id"] for a in s["articles"] if s["key"])]:
                rests.setdefault(x, []).append(said)

    files: dict[str, str | bytes] = {}
    for e in things:
        files[places[e["iri"]]] = _card(e, places, {x["iri"]: _text(x.get("name"), lang) for x in digest["entities"]}, lang, site, rests.get(e["iri"], []))
    for a in articles:
        files[places[a["path"]]] = _article(a, places, site, rests.get(a["id"], []))
        for picture in a["pictures"]:
            files[_picture(picture, a)] = (project.root / picture).read_bytes()
    _indexes(files, about, {places[e["iri"]]: (_text(e.get("name"), lang), _text(e.get("definition"), lang)) for e in things}
             | {places[a["path"]]: (a["title"], a["summary"]) for a in articles})

    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for path in sorted(files):  # the same project gives the same bytes
            data = files[path]
            z.writestr(zipfile.ZipInfo(path, (1980, 1, 1, 0, 0, 0)), data.encode("utf-8") if isinstance(data, str) else data, zipfile.ZIP_DEFLATED)
    return out.getvalue()


def _text(texts: dict | None, lang: str):
    """The text (or texts) in the vocabulary's language, else in another one."""
    texts = texts or {}
    return texts.get(lang) or next(iter(texts.values()), "")


def _file(front: dict, body: str) -> str:
    front = {k: v for k, v in front.items() if v not in (None, "", [], {})}
    return f"---\n{yaml.safe_dump(front, sort_keys=False, allow_unicode=True, width=10000)}---\n\n{body.strip()}\n"


def _line(text: str) -> str:
    return " ".join(text.split())


def _title(text: str) -> str:
    """A text to stand in a link: brackets would end it."""
    return re.sub(r"([\[\]])", r"\\\1", _line(text))


# -- cards ---------------------------------------------------------------------------------------------------------------


def _card(e: dict, places: dict, names: dict, lang: str, site: str, sources: list[dict]) -> str:
    here = posixpath.dirname(places[e["iri"]])
    name, definition, status = _text(e.get("name"), lang), _text(e.get("definition"), lang), e.get("status", "")
    relations = {k: [v] if isinstance(v, str) else list(v) for k in RELATIONS if (v := e.get(k))}

    def link(iri: str) -> str:
        to = quote(posixpath.relpath(places[iri], here)) if iri in places else iri
        return f"[{_title(names.get(iri) or iri)}]({to})"

    replaced = [places[x] for x in relations.get("replacedBy", []) if x in places]
    front = {"type": TYPES.get(e["kind"], "Property"), "title": name, "description": _line(definition), "tags": [e["module"]] if e.get("module") else [],
             "status": STATUS.get(status, "draft" if status else ""),
             "superseded_by": "/" + quote(replaced[0]) if replaced and STATUS.get(status) == "deprecated" else "",
             "sources": sources, "x-termloom-iri": e["iri"], "x-termloom-page": site + e["page"] if site and e.get("page") else "",
             **{f"x-termloom-{re.sub('([A-Z])', lambda m: '-' + m[1].lower(), k)}": ["/" + quote(places[x]) if x in places else x for x in v]
                for k, v in relations.items()}}
    more = [x for x in _text(e.get("definitions"), lang) or [] if x != definition]
    body = [f"# {name}", definition, *more]
    if e.get("why"):
        body.append(f"No longer used: {_line(e['why'])}")
    if e.get("notations"):
        body.append(f"Codes: {', '.join(str(x.get('code', '')) if isinstance(x, dict) else str(x) for x in e['notations'])}.")
    others = _text(e.get("otherNames"), lang)
    if others:
        body.append(f"Also called: {', '.join(others)}.")
    translations = [f"{v} ({k})" for k, v in e.get("name", {}).items() if k != lang and v != name]
    if translations:
        body.append(f"In other languages: {', '.join(translations)}.")
    for field, heading in (("usage", "How to use it"), ("scopes" if e.get("scopes") else "scope", "Scope"), ("examples", "Examples")):
        texts = _text(e.get(field), lang)
        if texts:
            body.append(f"## {heading}\n\n" + "\n".join(f"- {_line(t)}" for t in ([texts] if isinstance(texts, str) else texts)))
    if relations:
        body.append("## How it is connected\n\n" + "\n".join(f"- {RELATIONS[k]}: {', '.join(link(x) for x in v)}" for k, v in relations.items()))
    return _file(front, "\n\n".join(x for x in body if x))


# -- articles ------------------------------------------------------------------------------------------------------------


def _picture(path: str, article: dict) -> str:
    """A picture's place in the bundle: as in the project, from the articles' folder."""
    root = article["path"][:-len(article["id"] + ".md")]
    return "articles/" + path[len(root):]


def _outside_code(text: str, change: Callable[[str], str]) -> str:
    """The text with `change` made to what isn't in a code block."""
    out, plain, fence = [], [], ""
    for line in text.split("\n"):
        found = re.match(r"\s*(```+|~~~+)", line)
        if not found and not fence:
            plain.append(line)
            continue
        if plain:
            out.append(change("\n".join(plain)))
            plain = []
        out.append(line)
        if found:
            fence = found[1] if not fence else "" if found[1].startswith(fence) else fence
    return "\n".join([*out, change("\n".join(plain))] if plain else out)


def _article(a: dict, places: dict, site: str, named: list[dict]) -> str:
    here, was_here = posixpath.dirname(places[a["path"]]), posixpath.dirname(a["path"])
    root = a["path"][:-len(a["id"] + ".md")]

    def moved(m: re.Match) -> str:
        """A link to a term goes to its card, and one to an article or picture to its place in the bundle."""
        target = m[2].strip("<>")
        address, mark, heading = target.partition("#")
        if target in places:
            return m[1] + quote(posixpath.relpath(places[target], here))
        if not address or re.match(r"[a-z][a-z0-9+.-]*:|//", address, re.IGNORECASE):
            return m[0]
        path = unquote(address)
        path = path[1:] if path.startswith("/" + root) else posixpath.normpath(posixpath.join(root if path.startswith("/") else was_here, path.lstrip("/")))
        if path not in places and path not in a["pictures"]:
            return m[0]
        return m[1] + quote(posixpath.relpath(places.get(path) or _picture(path, a), here)) + mark + heading

    text = _outside_code(a["text"], lambda t: LINK.sub(moved, t))
    sources = []
    _outside_code(text, lambda t: sources.extend((m[1], _line(m[2])) for m in FOOTNOTE.finditer(t)) or t)
    front = {"type": "Article", "title": a["title"], "description": _line(a["summary"]), "tags": [a["module"]] if a["module"] else [],
             "status": STATUS.get(a.get("status", ""), "draft" if a.get("status") else ""),
             "sources": [{"id": key, "resource": found[0], "title": re.sub(r"\[([^\]]*)\]\([^)\s]*\)", r"\1", said)} for key, said in sources if (found := ADDRESS.search(said))] + named,
             **_trust(a),
             "x-termloom-page": site + a["page"] if site and a.get("page") else "", "x-termloom-lang": a["lang"],
             "x-termloom-about": ["/" + quote(places[k]) if k in places else k for k in a["about"]], "x-termloom-stale": a.get("stale", "")}
    return _file(front, text)


def _trust(a: dict) -> dict:
    """Who checked the article, so that a reader draws the right conclusion. Two things make a check count no longer: the text
    changed after it (`generated`, later than the check), or what a term means did (`stale_after`)."""
    out: dict = {}
    checked, by, updated = a.get("checked"), a.get("checked_by"), a.get("updated")
    changed, stale, since = a.get("text_since_check"), a.get("stale"), a.get("stale_since")
    if updated and (changed or not checked):
        out["generated"] = {"by": "process:git", "at": updated}
    # Without a name nobody can say that a person checked it, and without a date a reader wouldn't see that the check is old.
    if checked and by and not (changed and not updated) and not (stale and not since):
        out["verified"] = [{"by": "human:" + re.sub(r"\s+", "-", by.strip()), "at": checked}]
    if since:
        out["stale_after"] = since
    return out


# -- the lists -----------------------------------------------------------------------------------------------------------


def _license(about: dict) -> str:
    """As the format wants it: a name from the SPDX list, which Creative Commons' addresses tell, else an address."""
    given = about.get("license") or {}
    found = CREATIVE_COMMONS.search(given.get("url", ""))
    if found:
        return "CC0-1.0" if found[2] == "zero" else f"CC-{found[2].upper()}-{found[3]}" if found[1] == "licenses" else given["url"]
    return given.get("url", "")


def _indexes(files: dict, about: dict, entries: dict[str, tuple[str, str]]) -> None:
    """An index.md in every folder, which lists what is in it: an agent reads that first."""
    folders: dict[str, set[str]] = {"": set()}
    for path in entries:
        folder = posixpath.dirname(path)
        folders.setdefault(folder, set())
        while folder:
            up = posixpath.dirname(folder)
            folders.setdefault(up, set()).add(folder)
            folder = up
    for folder, below in folders.items():
        own = sorted((title.casefold(), path) for path, (title, _) in entries.items() if posixpath.dirname(path) == folder)
        lines = [f"# {about['title'] if not folder else posixpath.basename(folder).capitalize()}", ""]
        for x in sorted(below):
            n = sum(path.startswith(x + "/") for path in entries)
            lines.append(f"* [{posixpath.basename(x).capitalize()}]({quote(posixpath.basename(x))}/) - {n} file{'s' if n != 1 else ''}")
        for _, path in own:
            title, said = entries[path]
            lines.append(f"* [{_title(title)}]({quote(posixpath.basename(path))})" + (f" - {_line(said)}" if said else ""))
        text = "\n".join(lines)
        if not folder:
            text = _file({"okf_version": VERSION, "title": about["title"], "description": _line(about.get("description", "")), "license": _license(about),
                          "x-termloom-version": about.get("version")}, text)
        files[posixpath.join(folder, "index.md")] = text.strip() + "\n"
