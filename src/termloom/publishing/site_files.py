"""The website's files next to its pages: the map, the network, the saved pictures, the search, the term picker, the
downloads, and what programs and language models read (api/, packs/, llms.txt). Each function takes the site, or only its
views when that is enough."""

from __future__ import annotations

import csv
import io
import json
import re
import shutil
from pathlib import Path
from typing import TYPE_CHECKING
from urllib.parse import quote

from markupsafe import Markup
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, OWL, RDF, RDFS, SKOS

from .. import PACKAGE
from ..files.foundation import foundation_title
from ..files.project import is_tombstone, status_of
from ..files.turtle import serialize, to_jsonld
from ..model.codes import codes_of
from ..services.packs import essentials
from .site_html import badge

if TYPE_CHECKING:
    from .site import SiteBuilder
    from .site_views import SiteViews

# Content negotiation on Apache: a page's address without .html gives what the client asks for in Accept.
HTACCESS = """# Made by termloom build. On Apache (with mod_rewrite), a page's address without .html gives the
# page or its data, as the client asks: c/pallet with "Accept: text/turtle" is c/pallet.ttl.
AddType text/turtle .ttl
AddType application/ld+json .jsonld
AddType application/x-bibtex .bib
AddType application/json .json
AddType text/markdown .md
<IfModule mod_rewrite.c>
RewriteEngine On
RewriteCond %{HTTP_ACCEPT} text/turtle
RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.ttl [L]
RewriteCond %{HTTP_ACCEPT} application/ld\\+json
RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.jsonld [L]
RewriteCond %{HTTP_ACCEPT} application/json
RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.json [L]
RewriteCond %{HTTP_ACCEPT} text/markdown
RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.md [L]
RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.html [L]
</IfModule>
# The term picker on other sites reads the data (api/): let it.
<IfModule mod_headers.c>
<FilesMatch "\\.json$">
Header set Access-Control-Allow-Origin "*"
</FilesMatch>
</IfModule>
"""
# Made by termloom build, for Cloudflare Pages and Netlify: the term picker on other sites may read api/.
HEADERS = """/api/*
  Access-Control-Allow-Origin: *
"""


def write_trees(site: SiteBuilder, views: dict, onto: dict) -> None:
    """m/<module>.tree.js: each module's terms and its classes as trees, [[name, page, [parents]]], and the
    status of one that is deprecated or withdrawn, for the tree beside an entity's page (app.js). A script, not JSON, so that it loads when the site is opened from
    disk too."""
    for m in site.cfg.modules:
        data = {}
        for kind, items, parent in (
                ("terms", {c: v for c, v in views.items() if v.module and v.module.id == m.id}, SKOS.broader),
                ("classes", {s: o for s, o in onto.items() if o.is_class and o.module and o.module.id == m.id}, RDFS.subClassOf)):
            keys = sorted((k for k in items if not is_tombstone(site.g, k)), key=lambda k: (items[k].label.casefold(), str(k)))
            index = {k: i for i, k in enumerate(keys)}
            data[kind] = [[items[k].label, items[k].url, sorted({index[p] for p in site.g.objects(k, parent) if p in index and p != k}),
                           *([items[k].status] if items[k].status in ("deprecated", "withdrawn") else [])]
                          for k in keys]
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        path = site.out / "m" / f"{m.id}.tree.js"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(f"(window.termloomTrees = window.termloomTrees || {{}})[{json.dumps(m.id)}] = {text};\n", encoding="utf-8")


def write_packs(site: SiteBuilder, items: dict, packdata: dict, articles: dict | None = None) -> list:
    """packs/<module>.md and .json (packs.py), from the entities' JSON pages as this build wrote them (what
    `packdata` doesn't have yet is read from the page's JSON file, and kept there)."""
    from ..services.packs import project_packs, write

    entities = {}
    for key, v in items.items():
        k = str(key)
        if k not in packdata:
            path = site.out / (v.url[: -len(".html")] + ".json")
            if not path.is_file():
                continue
            packdata[k] = essentials(json.loads(path.read_text(encoding="utf-8")))
        entities[k] = packdata[k]
    names = {str(k): v.label for k, v in items.items()}
    packs = project_packs(site.cfg, entities, names, site.p.prefixes, guidance=site.guidance(), articles=articles)
    write(site.out, packs)
    return packs


def write_ai_readiness(site: SiteBuilder, ai: dict) -> None:
    """api/readiness.json (the engine's findings, as termloom guide --ai --format json gives them) and
    badges/ai-ready.svg, the project's score as a badge for a README."""
    (site.out / "api").mkdir(parents=True, exist_ok=True)
    low = ai.get("minimum")
    data = {**{k: v for k, v in ai.items() if k not in ("entities", "assessed", "branches")},
            "met": None if low is None else (ai["score"] or 0) * 100 >= low,
            "entities": {k: ai["entities"].get(k, []) for k in sorted(ai["assessed"])}, "branches": ai["branches"]}
    (site.out / "api" / "readiness.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n",
                                                     encoding="utf-8")
    (site.out / "badges").mkdir(exist_ok=True)
    (site.out / "badges" / "ai-ready.svg").write_text(badge("ready for AI", ai["score"], low), encoding="utf-8")


def write_map_data(site: SiteBuilder, pages, items: dict) -> None:
    """The Map's data (editor/map.js, through sitepages.js): map/terms.js and map/classes.js, each a script
    that hands its tree to the page, so the map also works on a site opened from disk."""
    dates = {}
    for key, v in items.items():
        changes = site.history.get(v.file) if v.file else None
        if changes:
            dates[str(key)] = changes[0].date[:10]
    shutil.rmtree(site.out / "map", ignore_errors=True)
    for path, text in pages.call("mapFiles", {"dates": dates}).items():
        target = site.out / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")


def write_network_data(site: SiteBuilder, pages, items: dict) -> None:
    """The Network's data (editor/network.js: its dots, links and layout): network/data.js."""
    dates = {}
    for key, v in items.items():
        changes = site.history.get(v.file) if v.file else None
        if changes:
            dates[str(key)] = changes[0].date[:10]
    shutil.rmtree(site.out / "network", ignore_errors=True)
    for path, text in pages.call("networkFiles", {"dates": dates}).items():
        target = site.out / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")


def write_network_page(site: SiteBuilder) -> None:
    """network.html and assets/network.js (editor/networkview.js and the page's loader)."""
    from ..model import engine

    loader = (PACKAGE / "templates" / "site" / "network" / "loader.js").read_text(encoding="utf-8")
    (site.out / "assets" / "network.js").write_text(
        f"(function () {{\n{engine.bundle('networkview')}\n{loader}}})();\n", encoding="utf-8")
    site.render("network.html", "network.html")


def write_picture_views(site: SiteBuilder, pages, items: dict) -> None:
    """A page for each saved picture of connections (views/<name>.html), with the picture as an SVG file
    of its own and as Mermaid text."""
    shutil.rmtree(site.out / "views", ignore_errors=True)
    drawn = [v for v in site.pictures if "connections" in v]
    if not drawn:
        return
    made = pages.call("pictureFiles", {"views": [{"name": v["name"], "title": v["title"],
                                                  "connections": v["connections"]} for v in drawn]})
    for v in drawn:
        f = made.get(v["name"])
        focus = items.get(URIRef(v["connections"]["focus"]))
        site.render("view.html", f"views/{v['name']}.html", view=v, made=f,
                    figure=Markup(f["figure"]) if f else None, focus_url=focus.url if focus else "")
        if f:
            (site.out / "views" / f"{v['name']}.svg").write_text(f["svg"], encoding="utf-8")


def picture_href(site: SiteBuilder, view: dict, items: dict) -> str:
    """Where a saved view is on the website, from the site's root: its page, or the map as it was saved."""
    if "connections" in view:
        return f"views/{view['name']}.html"
    m = view["map"]
    parts = [m["of"]]
    at = m.get("at", "")
    if at in {x.id for x in site.cfg.modules}:
        parts.append(f"m={quote(at)}")
    elif at and URIRef(at) in items:
        parts.append(f"at={quote(items[URIRef(at)].url)}")
    if m.get("colour"):
        parts.append(f"colour={m['colour']}")
    return "map.html#" + "&".join(parts)


def write_suggest_script(site: SiteBuilder) -> None:
    """assets/suggest.js: Suggest mode on term pages (editor/suggestview.js and suggest.js)."""
    from ..model import engine

    (site.out / "assets" / "suggest.js").write_text(f"(function () {{\n{engine.bundle('suggestview')}}})();\n",
                                                   encoding="utf-8")


def write_improve_script(site: SiteBuilder) -> None:
    """assets/improve.js: "Improve this article" (editor/improveview.js and improve.js), loaded at the first click."""
    from ..model import engine

    (site.out / "assets" / "improve.js").write_text(f"(function () {{\n{engine.bundle('improveview')}}})();\n", encoding="utf-8")


def write_words(site: SiteBuilder) -> None:
    """assets/words.js: what the words of the pages mean, for the question marks beside them (page.js, app.js). A script,
    not JSON, so that it loads when the site is opened from disk too."""
    from ..services.words import words

    data = {w.name: [w.text, list(w.formal)] for w in words().values()}
    (site.out / "assets" / "words.js").write_text(f"window.TERMLOOM_WORDS = {json.dumps(data, ensure_ascii=False)};\n",
                                                 encoding="utf-8")


def write_sources(site: SiteBuilder, pages) -> None:
    """sources.html: each source the vocabulary names, once, with what names it (editor/sources.js, through `pages`, the page
    engine with the project loaded). And a page for each source with a file of its own: sources/<key>.html, with its data."""
    found = pages.call("sources", {"credits": [x.to_dict() for x in site.cfg.sources]})
    for s in found["sources"]:
        address = re.match(r"https?://(?:www\.)?([^\s/?#]+)(.*)", s["url"], re.IGNORECASE)
        s["link"] = bool(address)
        # where it is, unless the title is the address already
        s["host"] = address[1] if address and not s["title"].startswith(address[1]) else ""
        s["href"] = source_page(s["key"]) if s["key"] and s["data"].get("access") != "restricted" else ""
    for name in SOURCE_LISTS:
        (site.out / name).unlink(missing_ok=True)
    lists = _source_lists(site) if any(s["href"] for s in found["sources"]) else {"csl": []}
    site.render("sources.html", "sources.html", **found, listed=len(lists["csl"]))
    shutil.rmtree(site.out / "sources", ignore_errors=True)  # a source that is gone, or isn't shown any more
    if not any(s["href"] for s in found["sources"]):
        return
    csl, bibtex = {x["id"]: x for x in lists["csl"]}, {x["key"]: x["text"] for x in lists["bibtex"]}
    from ..model.source_graph import Outward, outward_prefixes

    names, prefixes = Outward(site.cfg), outward_prefixes(site.p.prefixes)
    pages_of = {s["key"]: s for s in found["sources"] if s["href"]}
    for s in pages_of.values():
        rows = [(name, _source_values(field, s["data"][field], s["read"])) for field, name in SOURCE_ROWS.items()
                if s["data"].get(field) and not (field == "owner" and (s["data"].get("access") == "internal" or not s["read"]))]  # said above them
        if s["next"]:
            s["next"]["href"] = source_page(s["next"]["key"]) if s["next"]["key"] in pages_of else ""
        site.render("source.html", s["href"], s=s, rows=rows, repo=site.articles.repo(f"sources/{s['key']}.md"))
        g, node = names.about([s["key"]]), names.names[s["key"]].iri
        stem = (site.out / s["href"]).with_suffix("")
        stem.with_suffix(".csl.json").write_text(_csl([csl[s["key"]]]), encoding="utf-8")
        stem.with_suffix(".bib").write_text(bibtex[s["key"]], encoding="utf-8")
        stem.with_suffix(".ttl").write_text(serialize(g, prefixes, site.cfg.languages), encoding="utf-8")
        stem.with_suffix(".jsonld").write_text(json.dumps(to_jsonld(g, prefixes), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        stem.with_suffix(".json").write_text(json.dumps({"iri": str(node), "key": s["key"], **s["data"]}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


SOURCE_LISTS = ("sources.csl.json", "sources.bib")


def _csl(items: list[dict]) -> str:
    return json.dumps(items, ensure_ascii=False, indent=1) + "\n"


def _source_lists(site: SiteBuilder) -> dict:
    """sources.csl.json and sources.bib: the sources with a file, for Zotero, LaTeX and other tools (editor/sourcelists.js).
    Returns {csl: [items], bibtex: [{key, text}]}."""
    from ..model import engine

    lists = engine.module("sourcelists").call("lists", site.sources)
    (site.out / SOURCE_LISTS[0]).write_text(_csl(lists["csl"]), encoding="utf-8")
    (site.out / SOURCE_LISTS[1]).write_text("\n".join(x["text"] for x in lists["bibtex"]), encoding="utf-8")
    return lists


# What a source's page shows of its fields, beside the line that names it.
SOURCE_ROWS = {"authors": "Authors", "editors": "Editors", "in": "In", "publisher": "Publisher", "number": "Number", "version": "Version", "date": "Date",
               "volume": "Volume", "issue": "Issue", "pages": "Pages", "place": "Place", "language": "Language", "doi": "DOI", "isbn": "ISBN", "issn": "ISSN",
               "url": "Address", "archived": "Archived copy", "accessed": "Read on", "quote": "Quote", "owner": "Whom to ask"}


def source_keys(sources: list[dict]) -> list[str]:
    """Those that have a page: not the restricted ones."""
    return [s["key"] for s in sources if s["data"].get("access") != "restricted"]


def source_page(key: str) -> str:
    return f"sources/{key}.html"


def _source_values(field: str, value, read: str) -> list[dict]:
    """The field's texts, each with where it links to (only a web address; that of the source at its quote: `read`)."""
    out = []
    for x in value if isinstance(value, list) else [value]:
        text = x.removeprefix("{").removesuffix("}") if field in ("authors", "editors") else x
        out.append({"text": text, "href": (read if field == "url" and read.startswith(x) else x) if field in ("url", "archived") and re.match(r"https?://[^\s/]", x, re.IGNORECASE) else ""})
    return out


def write_picker(site: SiteBuilder, views: dict) -> dict:
    """The term picker, for other web pages (forms in data-entry tools): assets/picker.js (editor/pickerview.js)
    and api/picker/<module>.json, each module's terms with what the picker shows and finds them by. Returns
    {module id: path}, for api/index.json."""
    from ..model import engine

    DCT_REPLACED = URIRef("http://purl.org/dc/terms/isReplacedBy")
    (site.out / "assets" / "picker.js").write_text(f"(function () {{\n{engine.bundle('pickerview')}}})();\n",
                                                  encoding="utf-8")
    folder = site.out / "api" / "picker"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True, exist_ok=True)
    paths = {}
    for m in site.cfg.modules:
        terms = []
        for c, v in sorted(views.items(), key=lambda kv: (kv[1].label.lower(), kv[1].url)):
            if not v.module or v.module.id != m.id:
                continue
            definition = {}
            for lit in site.g.objects(c, SKOS.definition):
                if isinstance(lit, Literal) and str(lit).strip():
                    definition.setdefault(lit.language or "", " ".join(str(lit).split()))
            t = {"iri": v.iri, "id": v.slug, "name": v.labels or {"": v.label}}
            if v.synonyms:
                t["other"] = v.synonyms
            if v.search_names:
                t["searchOnly"] = v.search_names
            if definition:
                t["definition"] = definition
            up = [str(b) for b in site.g.objects(c, SKOS.broader) if isinstance(b, URIRef)]
            if up:
                t["up"] = sorted(up)
            if v.status:
                t["status"] = v.status
            replaced = sorted(str(o) for o in site.g.objects(c, DCT_REPLACED) if isinstance(o, URIRef))
            if replaced:  # the first, as the page's replacedBy (a term split in two names both on its page)
                t["replacedBy"] = replaced[0]
            t["page"] = v.url
            terms.append(t)
        data = {"module": m.id, "title": m.title, "languages": list(site.cfg.languages),
                "default": site.cfg.default_language, "terms": terms}
        path = f"api/picker/{m.id}.json"
        (site.out / path).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8")
        paths[m.id] = path
    # Pages on other sites read these: let them (Cloudflare Pages and Netlify read _headers; GitHub Pages
    # allows it already; .htaccess for Apache).
    (site.out / "_headers").write_text(HEADERS, encoding="utf-8")
    return paths


def write_map_page(site: SiteBuilder) -> None:
    """map.html and assets/map.js (editor/mapview.js and the page's loader)."""
    from ..model import engine

    loader = (PACKAGE / "templates" / "site" / "map" / "loader.js").read_text(encoding="utf-8")
    (site.out / "assets" / "map.js").write_text(f"(function () {{\n{engine.bundle('mapview')}\n{loader}}})();\n",
                                               encoding="utf-8")
    site.render("map.html", "map.html", has_classes=(site.out / "map" / "classes.js").exists())


def write_machine_files(site: SiteBuilder, modules: list[dict], views: dict, onto: dict, downloads: list[dict],
                        picker: dict | None = None, questions: dict | None = None, packs: list | None = None,
                        groups: dict | None = None) -> None:
    """For programs and language models: api/index.json and api/m/<module>.json (every module, with each
    term's page and data), llms.txt (llmstxt.org) and .htaccess (content negotiation on Apache)."""
    address = site.cfg.site_url.rstrip("/") + "/" if site.cfg.site_url else ""

    def entry(v) -> dict:
        stem = v.url[:-len(".html")]
        return {"iri": str(v.iri), "id": v.slug, "name": v.label, "kind": v.kind, "status": v.status or None,
                "page": v.url, "json": f"{stem}.json", "ttl": f"{stem}.ttl", "jsonld": f"{stem}.jsonld", "md": f"{stem}.md"}

    api = site.out / "api" / "m"
    shutil.rmtree(api, ignore_errors=True)  # a module that is gone: its file too
    api.mkdir(parents=True, exist_ok=True)
    records = [site.group_record(x) for x in site.groups]  # every group, its members in order: for systems
    (site.out / "api" / "groups.json").write_text(json.dumps({"groups": records}, ensure_ascii=False, indent=1) + "\n",
                                                 encoding="utf-8")
    index = {"title": site.cfg.title, "description": site.cfg.description or None, "version": site.cfg.version or None,
             "license": site.cfg.license.to_dict() if site.cfg.license else None,
             "sources": [x.to_dict() for x in site.cfg.sources], "site": address or None, "modules": [], "groups": "api/groups.json",
             "downloads": [f"downloads/{d['name']}" for d in downloads],
             "llms": "llms.txt", "digest": "api/digest.json", "readiness": "api/readiness.json",
             "packs": [f"packs/{p.name}.json" for p in packs or []]}
    if picker:
        index["picker"] = {"script": "assets/picker.js", "page": "picker.html", "modules": picker}
    everything = sorted([*views.values(), *onto.values(), *(groups or {}).values()], key=lambda v: (v.label.lower(), v.url))
    for item in modules:
        m = item["module"]

        def mine(kinds: set[str], module_id: str = m.id) -> list[dict]:
            return [entry(v) for v in everything if v.kind in kinds and v.module and v.module.id == module_id]

        data = {"id": m.id, "title": m.title, "page": f"m/{m.id}.html", "terms": mine({"term"}), "classes": mine({"class"}),
                "properties": mine({"object", "datatype", "annotation"}), "individuals": mine({"individual"}),
                "groups": mine({"group"}),
                # The competency questions, as people ask them (the first for newcomers marked), and
                # whether the module answers each: for assistants that pick a question to start from.
                "questions": [{"question": r.question, "phrasings": r.phrasings, "onboarding": r.onboarding,
                               "answered": r.status == "pass"} for r in (questions or {}).get(m.id, [])]}
        (api / f"{m.id}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        index["modules"].append({"id": m.id, "title": m.title, "page": f"m/{m.id}.html", "json": f"api/m/{m.id}.json",
                                 **{k: len(data[k]) for k in ("terms", "classes", "properties", "individuals", "groups")}})
    if site.datasite:
        index["data"] = "api/data.json"
        (site.out / "api" / "data.json").write_text(json.dumps(site.datasite.api(), ensure_ascii=False, indent=1) + "\n",
                                                   encoding="utf-8")
    else:
        (site.out / "api" / "data.json").unlink(missing_ok=True)
    (site.out / "api" / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    lines = [f"# {site.cfg.title}", ""]
    n_onto = sum(1 for o in onto.values() if o.kind != "individual")
    lines += [f"> {site.cfg.description}" if site.cfg.description else
              f"> A shared vocabulary: {len(views)} terms{f', {n_onto} classes and properties' if n_onto else ''}, with their definitions.", ""]
    credit = lambda c: f"[{c.title}]({c.url})" if c.url else c.title  # noqa: E731
    if site.cfg.license:
        lines += [f"License: {credit(site.cfg.license)}", ""]
    if site.cfg.sources:
        lines += [f"Made from: {', '.join(map(credit, site.cfg.sources))}", ""]
    lines += [("Every term, group of terms, class, property and individual has a page (HTML) and the same as data next to it: "
               "<page>.md (the page in words, as Markdown), <page>.json (what the page shows, with the summary in words), "
               "<page>.ttl (Turtle) and <page>.jsonld (JSON-LD). For example c/<id>.html, c/<id>.md."), "", "## Modules", ""]
    for item in modules:
        m = item["module"]
        about = f" {m.description}" if getattr(m, "description", "") else ""
        classes = f", {item['classes']} classes" if item.get("classes") else ""
        lines.append(f"- [{m.title}]({address}m/{m.id}.html): {item['count']} terms{classes}.{about}")
    lines += ["", "## Data", ""]
    lines += [f"- [{d['label']}]({address}downloads/{d['name']}): everything" for d in downloads]
    lines += [f"- [API]({address}api/index.json): every module, with each term's page and data (JSON)",
              f"- [Every term in words]({address}llms-full.txt): names, definitions and how they connect, as text", ""]
    if packs:
        lines += ["## Context packs", "",
                  "Each module's approved vocabulary, compact (at most "
                  f"{site.cfg.site_pack_size:,} bytes each): read the one for the domain at hand first.", ""]
        lines += [f"- [{p.title}]({address}packs/{p.name}.md)" + (f" (JSON: {address}packs/{p.name}.json)") for p in packs]
        lines.append("")
    lines += site.datasite.llms(address)
    lines += site.articles.llms(address)
    (site.out / "llms.txt").write_text("\n".join(lines), encoding="utf-8")
    (site.out / ".htaccess").write_text(HTACCESS, encoding="utf-8")


def published_graph(views: SiteViews) -> Graph:
    """The data plus derived inverse links, for consumers."""
    from ..model.source_graph import Outward

    sources = Outward(views.cfg)
    g = sources.translate(views.g)
    g.addN((b, SKOS.narrower, c, g) for c, b in views.g.subject_objects(SKOS.broader))
    g.addN((s, SKOS.hasTopConcept, c, g) for c, s in views.g.subject_objects(SKOS.topConceptOf))
    from ..model.groups import inferred_members

    g.addN((*t, g) for t in inferred_members(views.g))  # an ordered group's members (S36), for tools that don't infer
    from ..model.ontology import add_credits, focus, header, value_types

    g.addN((s, RDF.type, c, g) for s, c in value_types(views.g))  # the class of each value, too
    g.addN((*t, g) for t in focus(views.cfg, views.g))  # from a term to the one thing it is the word for
    for s in views.g.subjects(RDF.type, SKOS.ConceptScheme):
        if views.cfg.version:
            g.add((s, OWL.versionInfo, Literal(views.cfg.version)))
        add_credits(g, s, views.cfg)
    if views.onto_slugs:
        g += header(views.cfg)
    from ..files.namespaces import declarations

    g += declarations(g)
    from ..model.foundation_out import named

    return g + sources.about() + named(views.cfg, views.p.external, g)


def _importing(views: SiteViews, graph) -> str:
    from ..model.foundation_out import importing

    return _turtle(views, lambda: importing(views.cfg, graph()))


def _without_foundation(views: SiteViews, graph) -> str:
    from ..model.foundation_out import without

    return _turtle(views, lambda: without(views.cfg, graph()))


def _shapes(views: SiteViews, _graph) -> str:
    return serialize(views.p.shapes, views.p.prefixes, views.cfg.languages)


def _turtle(views: SiteViews, graph) -> str:
    from ..model.source_graph import outward_prefixes

    return serialize(graph(), outward_prefixes(views.p.prefixes), views.cfg.languages)


def _jsonld(views: SiteViews, graph) -> str:
    from ..model.source_graph import outward_prefixes

    g = graph()
    # Without indent: much faster (the C encoder), and smaller.
    return json.dumps(to_jsonld(g, {**dict(g.namespaces()), **outward_prefixes(views.p.prefixes)}), ensure_ascii=False, separators=(",", ":"))


def _csv(views: SiteViews, _graph) -> str:
    from ..changes.spreadsheet import safe_cell

    buf = io.StringIO()
    writer = csv.writer(buf)
    row = lambda cells: writer.writerow([safe_cell(x) for x in cells])  # noqa: E731
    langs = views.cfg.languages
    row(["id", "module", "label", "definition", "broader", "synonyms", "related", "status",
                     *[f"label@{lang}" for lang in langs[1:]], *[f"definition@{lang}" for lang in langs[1:]], "codes"])
    for c in views.concepts:
        m = views.module_of(c)
        row([
            views.slugs[c], m.id if m else "", views.p.label(c), views.text(c, SKOS.definition),
            "; ".join(sorted(views.slugs.get(b, str(b)) for b in views.g.objects(c, SKOS.broader))),
            "; ".join(sorted(str(a) for a in views.g.objects(c, SKOS.altLabel) if getattr(a, "language", None) in (None, views.lang))),
            "; ".join(sorted(views.slugs.get(r, str(r)) for r in views.g.objects(c, SKOS.related))),
            status_of(views.g, c),
            *[_label_exact(views, c, lang) for lang in langs[1:]],
            *[_text_exact(views, c, SKOS.definition, lang) for lang in langs[1:]],
            "; ".join(x.code if not x.system else f"{x.code} ({views.p.curie(URIRef(x.system))})" for x in codes_of(views.g, c)),
        ])
    return buf.getvalue()


#: The vocabulary as one text: format -> (the end of its file's name, what the website calls it, how to make it from the
#: views and the published graph). `termloom convert to` offers these too, with the digest and those of other packages (api.py).
DOWNLOADS = {
    "turtle": (".ttl", "Turtle (RDF)", _turtle),
    "jsonld": (".jsonld", "JSON-LD", _jsonld),
    "shacl": ("-shapes.ttl", "SHACL rules", _shapes),
    "csv": (".csv", "Spreadsheet (CSV)", _csv),
    # Only for a project with a foundation (foundation_out.py); without one, these two are the same as Turtle.
    "with-import": ("-with-import.ttl", "Turtle that imports the foundation, for Protégé", _importing),
    "without-foundation": ("-without-foundation.ttl", "Turtle without the foundation", _without_foundation),
}


def download(views: SiteViews, name: str) -> str:
    """The vocabulary in one of the DOWNLOADS formats."""
    return DOWNLOADS[name][2](views, lambda: published_graph(views))


def write_downloads(views: SiteViews, d: Path, name: str = "") -> list[dict]:
    """The vocabulary as files in the folder `d`: Turtle, JSON-LD, the SHACL rules and CSV. Also a release's files."""
    d.mkdir(parents=True, exist_ok=True)
    g = published_graph(views)
    files = []
    for fmt, (suffix, label, make) in DOWNLOADS.items():
        if (fmt == "shacl" and not len(views.p.shapes)) or (fmt in ("with-import", "without-foundation") and not views.cfg.foundation):
            continue
        file = f"{name or views.cfg.prefix}{suffix}"
        (d / file).write_text(make(views, lambda: g), encoding="utf-8")
        files.append({"name": file, "label": label.replace("the foundation", foundation_title(views.cfg))})
    return files


def _label_exact(views: SiteViews, c, lang):
    return _text_exact(views, c, SKOS.prefLabel, lang)


def _text_exact(views: SiteViews, c, prop, lang):
    for o in views.g.objects(c, prop):
        if isinstance(o, Literal) and o.language == lang:
            return str(o)
    return ""


TERM_AND_CLASS = "Term and class"  # what the search says a word is that has both (static/app.js shows it)


def term_and(o) -> str:
    """What the search says of a word with two views: "Term and class", or for one particular thing "Term and company"."""
    if o.is_class:
        return TERM_AND_CLASS
    word = o.types[0].label if len(o.types) == 1 else "individual"
    return f"Term and {word if word[1:2].isupper() else word[:1].lower() + word[1:]}"


def write_search_index(site: SiteBuilder, views: dict, onto: dict | None = None, groups: dict | None = None) -> None:
    """The site's search (editor/sitesearch.js): an index in small files under search/, which the search box
    loads as it needs them, and assets/search.js, which finds in them as the editor's Finder does."""
    from ..model import engine

    # A class or thing (an individual) with the name of its term is found once, at the term: the views on its page lead to the class.
    classes: dict[str, list] = {}  # term -> its classes and things with the same name
    for key, o in (onto or {}).items():
        for t in site.g.objects(key, DCTERMS.subject) if o.is_class or o.kind == "individual" else ():
            if t in views and views[t].label.casefold() == o.label.casefold():
                classes.setdefault(str(t), []).append(o)
    merged = {o.iri for os in classes.values() for o in os}
    entries = []
    for v in views.values():
        same = classes.get(v.iri, [])
        names = {**{x: None for lang, x in sorted(v.labels.items()) if lang != site.lang},
                 **{x: None for o in same for lang, x in sorted(o.labels.items()) if lang != site.lang}}
        codes = [x.code for x in codes_of(site.g, URIRef(v.iri))]  # found by its code too: "ROAD"
        entries.append({"l": v.label, "o": list(names),
                        "s": [s for lang in sorted(v.synonyms) for s in v.synonyms[lang]] + codes,
                        "h": [s for lang in sorted(v.search_names) for s in v.search_names[lang]], "d": v.definition,
                        "u": v.url, "m": term_and(same[0]) if same else v.module.title if v.module else "", "x": v.status, "g": "term",
                        "w": " › ".join(site.broader_names(URIRef(v.iri))), "md": v.module.title if v.module else ""})
    for o in (onto or {}).values():
        if o.iri in merged:
            continue
        entries.append({"l": o.label, "o": [x for lang, x in sorted(o.labels.items()) if lang != site.lang], "s": [],
                        "d": o.definition, "u": o.url, "x": o.status, "g": "ontology",
                        "md": o.module.title if o.module else "",
                        "m": (o.module.title + " · " if o.module else "") + o.kind_name.split(" (")[0].lower()})
    for x in (groups or {}).values():  # a group: found by its names, beside the terms
        entries.append({"l": x.label, "o": [n for lang, n in sorted(x.labels.items()) if lang != site.lang], "s": [],
                        "d": x.definition, "u": x.url, "x": x.status, "g": "group", "md": x.module.title if x.module else "",
                        "m": (f"{x.module.title} · " if x.module else "") + f"group of {x.count} term{'s' if x.count != 1 else ''}"})
    entries += [{**e, "g": "data"} for e in site.datasite.search_entries()]  # "where is shipment weight stored?"
    entries += [{**e, "g": "article"} for e in site.articles.search_entries()]
    shutil.rmtree(site.out / "search", ignore_errors=True)  # the last build's files: their keys may have changed
    for path, text in engine.module("sitesearch").call("indexFiles", {"entries": entries}).items():
        target = site.out / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
    loader = (PACKAGE / "templates" / "site" / "search" / "loader.js").read_text(encoding="utf-8")
    (site.out / "assets" / "search.js").write_text(
        f"(function () {{\n{engine.bundle('sitesearch')}\n{loader}}})();\n", encoding="utf-8")
