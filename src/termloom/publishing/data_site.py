"""The website's view of the data that uses the vocabulary (data.py): a Data section with a page per source and
per table, an "In the data" section on every entity page, api/data.json (where data uses each entity), tables and
columns in search, and a section of llms.txt.

How much is shown is each source's `publish`: `full` shows tables, columns and their descriptions; `names` the
same without descriptions; `counts` only how many places use each entity, with no names; `impact-only` nothing,
so only the checks and the editor know.

Beside a table's page is the same for its card (data/<source>/<table>.json): what the website shows when someone points
at a link to the table or to one of its columns (app.js).

A source may have a website of its own, with a page per table (`site` and `page` in its manifest; varda writes
both). That page is then the table's only one: everything here links to it, and the address the table has here sends
readers on.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from functools import cached_property
from html import escape
from typing import TYPE_CHECKING

from rdflib import Literal, URIRef
from rdflib.namespace import SKOS

from ..model.data import Use, label, page_of, pinned, requests, uses, website
from ..model.ontology import CONCEPT_LINK
from .site_html import sends_on

if TYPE_CHECKING:
    from ..files.config import DataSource
    from .site import SiteBuilder

NAMED = ("full", "names")  # the publish levels that show tables and columns by name
HOW = {"is": "is", "about": "is about", "code": "code", "codes": "codes are kinds of"}
MATCH = {"exact": "the same as", "close": "close to", "related": "related to", "narrow": "narrower than",
         "broad": "broader than", "unspecified": "about"}
ROLES = {"fact": "Fact table", "dimension": "Dimension", "bridge": "Bridge table"}


@dataclass
class Source:
    """A published data source: its settings, its manifest, and the address of its page."""

    source: DataSource
    manifest: dict
    tables: list[dict] = field(default_factory=list)

    @property
    def named(self) -> bool:
        return self.source.publish in NAMED

    @property
    def full(self) -> bool:
        return self.source.publish == "full"

    @property
    def title(self) -> str:
        return self.source.title or self.source.name

    @property
    def version(self) -> str:
        return str(self.manifest["source"].get("version") or "")

    @property
    def page(self) -> str:
        return f"data/{self.source.name}.html"

    @property
    def site(self) -> str:
        """The address of its own website, or ""."""
        return website(self.manifest)

    def table_page(self, name: str) -> str:
        return f"data/{self.source.name}/{slug(name)}.html"

    @cached_property
    def elements(self) -> dict[tuple[str, str], dict]:
        """Each table, by its name and "", and each column, by its table's name and its own."""
        out = {}
        for t in self.manifest.get("tables") or []:
            name = str(t.get("name", ""))
            out[name, ""] = t
            out.update({(name, str(c.get("name", ""))): c for c in t.get("columns") or []})
        return out

    def page_of(self, table: str, column: str = "") -> str:
        """The page of a table or column on the source's own website, or ""."""
        return page_of(self.manifest, self.elements.get((table, column)), self.elements.get((table, "")))

    def card(self, table: str, root: str = "") -> str:
        """What a link to the table shows of it when someone points at it (data-card, app.js)."""
        return root + self.table_page(table).removesuffix(".html") + ".json"

    def href(self, table: str, column: str = "", root: str = "") -> str:
        """Where a table or column is described: on the source's own website, or else on its page here."""
        return self.page_of(table, column) or root + self.table_page(table) + (f"#{column}" if column else "")

    @property
    def columns(self) -> int:
        return sum(len(t.get("columns") or []) for t in self.manifest.get("tables") or [])


def slug(name: str) -> str:
    """A table's name as a file name: 'mart.fct_shipment' stays as it is; anything else becomes '-'."""
    return re.sub(r"[^A-Za-z0-9._-]", "-", name) or "-"


def sources(sb: SiteBuilder) -> list[Source]:
    """The data sources the website may show something of, in the order ontology.yaml lists them."""
    return [Source(s, m) for s, m, _ in pinned(sb.cfg) if m is not None and s.publish != "impact-only"]


class DataSite:
    """Everything the website says about data, for one build."""

    def __init__(self, sb: SiteBuilder):
        self.sb = sb
        self.relationships: dict[str, dict] = {}  # property IRI -> how many each side has (page.js), set by the build
        self.sources = sources(sb)
        self.requests = requests(sb.p) if self.sources else []
        # entity IRI -> [(source, [uses])], direct uses only
        self.direct: dict[str, list[tuple[Source, list[Use]]]] = {}
        for src in self.sources:
            mine: dict[str, list[Use]] = {}
            for u in uses(src.manifest):
                mine.setdefault(u.iri, []).append(u)
            for iri, found in mine.items():
                self.direct.setdefault(iri, []).append((src, found))

    def __bool__(self) -> bool:
        return bool(self.sources)

    def fingerprint(self) -> bytes:
        """The pinned manifests, how much of each is shown and the answers to their requests: every entity page may
        say where data uses it."""
        return b"".join(json.dumps([s.source.name, s.source.title, s.source.publish, s.manifest], sort_keys=True).encode()
                        for s in self.sources) + json.dumps([[r.name, r.answer] for r in self.requests]).encode()

    def switch(self, root: str) -> dict:
        """Where "Data" in the top bar goes: the data's own website when there is one source and it has one,
        else the page that lists the sources."""
        away = self.sources[0].site if len(self.sources) == 1 else ""
        return {"href": away or f"{root}data/index.html", "away": bool(away),
                "title": self.sources[0].title if away else "The data that uses this vocabulary"}

    # -- on an entity's page -----------------------------------------------------------------------------------
    def related(self, iri: str) -> list[tuple[str, str]]:
        """The entities whose uses an entity's page shows too, with how they relate: a term's classes (the classes
        that model it), and a class's or property's terms."""
        g, node = self.sb.g, URIRef(iri)
        out = [(str(c), "class") for c in sorted(g.subjects(CONCEPT_LINK, node), key=str)]
        return out + [(str(t), "term") for t in sorted(g.objects(node, CONCEPT_LINK), key=str)]

    def for_entity(self, iri: str, root: str) -> list[dict]:
        """What its page says: per source, the places that use the entity (or how many), each with how."""
        rows: dict[str, dict] = {}
        for other, why in [(iri, ""), *self.related(iri)]:
            for src, found in self.direct.get(other, []):
                entry = rows.setdefault(src.source.name, {"source": src, "href": root + src.page if src.named else "",
                                                          "places": [], "count": 0})
                through = self.sb.ref(URIRef(other), root) if why else None
                for u in found:
                    entry["count"] += 1
                    if src.named:
                        entry["places"].append(self._place(src, u, root, through))
        return list(rows.values())

    def _place(self, src: Source, u: Use, root: str, through) -> dict:
        how = HOW[u.how]
        if u.how == "about":
            element = src.elements.get((u.table, u.column))
            match = next((a.get("match") for a in (element or {}).get("about") or [] if a.get("iri") == u.iri), "")
            how = MATCH.get(match or "unspecified", "about")
        table = src.elements.get((u.table, "")) or {}
        return {"table": u.table, "column": u.column, "code": u.code, "how": how, "through": through,
                "title": table.get("title") or "", "owner": (table.get("owner") or "") if src.full else "",
                "href": src.href(u.table, u.column, root), "card": src.card(u.table, root)}

    # -- the pages ---------------------------------------------------------------------------------------------
    def link(self, iri: str | None, root: str) -> dict | None:
        """An entity as a link: its name and page, or the IRI shortened when the vocabulary doesn't have it."""
        if not iri:
            return None
        ref = self.sb.ref(URIRef(iri), root)
        known = not ref.url.startswith(("http://", "https://", "urn:"))
        return {"label": ref.label if known else self.sb.p.curie(URIRef(iri)), "url": ref.url, "known": known,
                "status": ref.status, "iri": iri}

    def write(self) -> None:
        """The Data section: an overview, a page per source and, for those that show names, per table: what it holds,
        or where its page is, when the source's own website has one."""
        sb = self.sb
        if not self.sources:
            return
        sb.render("data.html", "data/index.html", sources=self.sources)
        for src in self.sources:
            lists = {c.get("name"): c for c in src.manifest.get("code_lists") or []}
            tables = []
            for t in src.manifest.get("tables") or []:
                tables.append({"t": t, "href": src.href(str(t.get("name")), root="../"),
                               "card": src.card(str(t.get("name")), "../"), "role": ROLES.get(t.get("role"), ""),
                               "is": self.link(t.get("is"), "../"),
                               "about": [(MATCH.get(a.get("match"), "about"), self.link(a.get("iri"), "../"))
                                         for a in t.get("about") or []]})
            sb.render("data-source.html", src.page, src=src, tables=tables, label=label(src.manifest),
                      owned=src.full and any(t.get("owner") for t in src.manifest.get("tables") or []),
                      wanted=[{"place": r.place, "asked": r.asked, "no": (r.answer or {}).get("no"),
                               "term": self.link((r.answer or {}).get("term"), "../")}
                              for r in self.requests if r.source.name == src.source.name])
            if not src.named:
                continue
            for t in src.manifest.get("tables") or []:
                root = "../../"
                path = sb.out / src.card(str(t.get("name")))
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(json.dumps(self._card(src, t), ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8")
                if src.page_of(str(t.get("name"))):
                    self._send_on(src, t)
                    continue
                columns = []
                for c in t.get("columns") or []:
                    codes = lists.get(c.get("codes"))
                    columns.append({
                        "c": c, "is": self.link(c.get("is"), root),
                        "about": [(MATCH.get(a.get("match"), "about"), self.link(a.get("iri"), root))
                                  for a in c.get("about") or []],
                        "of": self.link(c["of"].get("is"), root) if c.get("of") else None,
                        "joins": src.href(c["joins"], root=root) if (c.get("joins"), "") in src.elements else "",
                        "card": src.card(c["joins"], root) if c.get("joins") else "",
                        "relationship": self.relationships.get(str(c.get("is"))) if c.get("joins") else None,
                        "codes": codes and {"kinds_of": self.link(codes.get("kinds_of"), root),
                                            "codes": [(x.get("code"), self.link(x.get("means"), root), x.get("title"))
                                                      for x in codes.get("codes") or []]},
                    })
                sb.render("data-table.html", src.table_page(str(t.get("name"))), src=src, t=t, columns=columns,
                          role=ROLES.get(t.get("role"), ""), is_=self.link(t.get("is"), root),
                          about=[(MATCH.get(a.get("match"), "about"), self.link(a.get("iri"), root))
                                 for a in t.get("about") or []])

    def _card(self, src: Source, t: dict) -> dict:
        """What the card of a table says, and of each of its columns: no more than the source publishes."""
        def said(x: dict, *keys: str) -> dict:
            return {k: x[k] for k in keys if x.get(k)}

        words = ("description", "owner", "grain_statement") if src.full else ()
        return {**said(t, "name", "title", "grain", *words), "kind": ROLES.get(str(t.get("role")), "Table"), "source": src.title,
                "columns": {str(c.get("name")): said(c, "title", "type", "unit", *(("description",) if src.full else ()))
                            for c in t.get("columns") or []}}

    def _send_on(self, src: Source, t: dict) -> None:
        """At a table's address here: on to its page on the source's own website, and to the column asked for."""
        name = str(t.get("name"))
        there = src.page_of(name)
        columns = [str(c.get("name")) for c in t.get("columns") or []]
        places = {c: src.page_of(name, c) for c in columns if src.page_of(name, c) != there}
        target = self.sb.out / src.table_page(name)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(sends_on(
            self.sb.cfg.default_language, there, f'<a href="{escape(there)}">{escape(str(t.get("title") or name))}</a> '
            f"({escape(name)}) is on the website of {escape(src.title)}.", title=name, places=places), encoding="utf-8")

    def api(self) -> dict:
        """api/data.json: the sources, and for each entity where data uses it (or how often, for `counts`)."""
        entities: dict[str, list[dict]] = {}
        for iri, found in sorted(self.direct.items()):
            for src, us in found:
                if src.named:
                    for u in us:
                        page = src.page_of(u.table, u.column)
                        entities.setdefault(iri, []).append(
                            {"source": src.source.name, "table": u.table, **({"column": u.column} if u.column else {}),
                             "how": u.how, **({"code": u.code} if u.code else {}), **({"page": page} if page else {})})
                else:
                    entities.setdefault(iri, []).append({"source": src.source.name, "count": len(us)})
        return {"sources": [{"name": s.source.name, "title": s.title, "version": s.version or None,
                             "publish": s.source.publish, "page": s.page, **({"site": s.site} if s.site else {}),
                             "tables": len(s.manifest.get("tables") or []), "columns": s.columns}
                            for s in self.sources],
                "entities": entities}

    def meanings(self, entry: dict) -> list[str]:
        """The names of what a table or column means and is about."""
        links = [self.link(i, "") for i in [entry.get("is"), *[a.get("iri") for a in entry.get("about") or []]]]
        return [x["label"] for x in links if x]

    def other_names(self, entry: dict, prop: URIRef = SKOS.altLabel) -> list[str]:
        """The other names of what a table or column means and is about, and of the terms those model: a table of
        shipments is found as "consignment" too. `prop`: skos:hiddenLabel for the names only a search knows."""
        g = self.sb.g
        meant = [URIRef(i) for i in [entry.get("is"), *[a.get("iri") for a in entry.get("about") or []]] if i]
        terms = dict.fromkeys(x for m in meant for x in [m, *sorted(g.objects(m, CONCEPT_LINK), key=str)])
        return list(dict.fromkeys(str(o) for x in terms for o in sorted(g.objects(x, prop), key=str) if isinstance(o, Literal)))

    def search_entries(self) -> list[dict]:
        """Tables and columns, for the site's search: found by name, title and all the names of what they mean."""
        out = []
        for src in (s for s in self.sources if s.named):
            for t in src.manifest.get("tables") or []:
                name = str(t.get("name"))
                title = str(t.get("title") or "")
                out.append({"l": title or name, "o": [], "h": self.other_names(t, SKOS.hiddenLabel),
                            "s": [x for x in [name if title else "", *self.meanings(t), *self.other_names(t)] if x],
                            "d": str(t.get("description") or "") if src.full else "", "u": src.href(name), "x": "",
                            "m": f"{src.title} · table{' ' + name if title else ''}"})
                for c in t.get("columns") or []:
                    out.append({"l": f"{t.get('name')}.{c.get('name')}", "o": [],
                                "h": self.other_names(c, SKOS.hiddenLabel),
                                "s": [x for x in [c.get("name"), c.get("title"), *self.meanings(c), *self.other_names(c)] if x],
                                "d": str(c.get("description") or "") if src.full else "",
                                "u": src.href(name, str(c.get("name"))), "x": "", "m": f"{src.title} · column"})
        return out

    def llms(self, site: str) -> list[str]:
        """The section of llms.txt."""
        if not self.sources:
            return []
        lines = ["## Data that uses the vocabulary", ""]
        for s in self.sources:
            what = f"{len(s.manifest.get('tables') or [])} tables, {s.columns} columns"
            lines.append(f"- [{s.title}]({site}{s.page}): {label(s.manifest)}, {what}" if s.named else
                         f"- [{s.title}]({site}{s.page}): {label(s.manifest)}, how often it uses each entity")
        lines += [f"- [Where data uses each entity]({site}api/data.json): for each IRI, the tables, columns and "
                  "codes that use it (JSON)", ""]
        return lines
