"""dbt projects as data sources: a dbt project's manifest.json read as a binding manifest (R10.1).

A data team that models its warehouse in dbt writes what its models and columns mean where it already
documents them, in dbt's `meta`, under the key `ontology`:

    models:
      - name: fct_shipment
        config:
          meta:
            ontology: acmeo:Shipment                 # what each row is
        columns:
          - name: tracking_number
            config: {meta: {ontology: acmeo:trackingNumber}}            # what the column holds
          - name: total_gross_weight_kg
            config: {meta: {ontology: {close: acmeo:grossWeight}}}      # what it is about, more or less
          - name: transport_mode_code
            config: {meta: {ontology: {codes: acme:transport-mode}}}    # codes of the terms below one
          - name: load_batch
            config: {meta: {ontology: {unbound: technical}}}            # why it means nothing

`termloom data pull` reads the project's `target/manifest.json` (what `dbt parse` writes) and turns it into
the same binding manifest varda writes (binding-manifest/1), which it pins under data/: the website, the
checks and the impact of a change then treat a dbt project as any other source. What dbt knows is read
from its own tests: `not_null` makes a column required, `relationships` says what it joins, and
`accepted_values` lists the codes it holds, which the vocabulary's notations (skos:notation) give a meaning.

Only the project's own models, seeds and snapshots are read, not its packages' or ephemeral ones; `include`
narrows them to the ones named. The manifest knows the columns a project documents; when `dbt docs generate`
has written `catalog.json` beside it, every column is read, in the table's order and with its type in the
database.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from fnmatch import fnmatchcase
from typing import TYPE_CHECKING, Any

from .data import FORMAT, DataError

if TYPE_CHECKING:
    from collections.abc import Callable

    from ..files.config import DataSource

KINDS = ("model", "seed", "snapshot")
MATCHES = ("exact", "close", "related", "narrow", "broad")
UNBOUND = ("technical", "pending", "external", "out_of_scope")
KEYS = frozenset({"is", *MATCHES, "codes", "unbound"})
META = "ontology"


@dataclass
class Vocabulary:
    """What the conversion needs of the vocabulary: its prefixes, and the codes of the terms below a term."""

    prefixes: dict[str, str]
    #: A term's IRI -> {code: the IRI of the term it means}, for the terms below it at any depth.
    codes_below: Callable[[str], dict[str, str]] = field(default=lambda _: {})

    def expand(self, written: str) -> str | None:
        """An IRI as written in a model's meta: a CURIE of the vocabulary's prefixes, or a full IRI."""
        written = written.strip()
        if re.match(r"[a-z][a-z0-9+.-]*://", written, re.IGNORECASE) or written.startswith("urn:"):
            return written
        prefix, sep, local = written.partition(":")
        if sep and prefix in self.prefixes:
            return self.prefixes[prefix] + local
        return None

    @classmethod
    def of(cls, project, config) -> Vocabulary:
        """The vocabulary of a loaded project."""
        from rdflib import URIRef
        from rdflib.namespace import SKOS
        from rdflib.term import Node

        from .codes import codes_of

        g = project.data

        def codes_below(term: str) -> dict[str, str]:
            out: dict[str, str] = {}
            seen: set = set()
            todo: list[Node] = [URIRef(term)]
            while todo:
                below: list[Node] = sorted(g.subjects(SKOS.broader, todo.pop()), key=str)
                for narrower in below:
                    if narrower in seen:
                        continue
                    seen.add(narrower)
                    todo.append(narrower)
                    for code in codes_of(g, narrower):
                        out.setdefault(code.code, str(narrower))
            return out

        return cls({**project.prefixes, **config.all_prefixes()}, codes_below)


class Conversion:
    """One dbt manifest, read as a binding manifest; `notes` says what in its meta couldn't be read."""

    def __init__(self, raw: dict, source: DataSource, vocabulary: Vocabulary, catalog: dict | None = None):
        self.raw, self.source, self.vocabulary = raw, source, vocabulary
        self.catalog = (catalog or {}).get("nodes") or {}
        self.notes: list[str] = []
        self.code_lists: dict[str, dict] = {}
        self.wanted: list[dict] = []
        self.project = str((raw.get("metadata") or {}).get("project_name") or "")
        self.tests = self._tests()

    # -- reading ------------------------------------------------------------------------------------------
    def nodes(self) -> list[dict]:
        """The project's own models, seeds and snapshots, enabled, not ephemeral, as `include` narrows them."""
        out = []
        for node in (self.raw.get("nodes") or {}).values():
            config = node.get("config") or {}
            if (node.get("resource_type") not in KINDS or node.get("package_name") != self.project
                    or config.get("materialized") == "ephemeral" or config.get("enabled") is False):
                continue
            if self.source.include and not any(self._included(node, p) for p in self.source.include):
                continue
            out.append(node)
        return sorted(out, key=self.relation)

    @staticmethod
    def _included(node: dict, pattern: str) -> bool:
        path = ".".join((node.get("fqn") or [])[1:])  # the folders and name, without the project
        return fnmatchcase(node.get("name", ""), pattern) or fnmatchcase(path, pattern)

    def relation(self, node: dict) -> str:
        """A table as the manifest names it: schema.name, as it is in the database."""
        name = node.get("alias") or node.get("identifier") or node.get("name") or ""
        return f"{node['schema']}.{name}" if node.get("schema") else name

    def _tests(self) -> dict[tuple[str, str], list[dict]]:
        """The generic tests on each column: (node id, column) -> [{name, kwargs, other}]."""
        out: dict[tuple[str, str], list[dict]] = {}
        for node in (self.raw.get("nodes") or {}).values():
            meta = node.get("test_metadata")
            if node.get("resource_type") != "test" or not meta or not node.get("attached_node"):
                continue
            if (node.get("config") or {}).get("enabled") is False:
                continue
            kwargs = {**(meta.get("kwargs") or {}), **(node.get("arguments") or {})}
            column = node.get("column_name") or kwargs.get("column_name")
            if not column:
                continue
            others = [n for n in (node.get("depends_on") or {}).get("nodes") or [] if n != node["attached_node"]]
            out.setdefault((node["attached_node"], str(column)), []).append(
                {"name": str(meta.get("name") or ""), "kwargs": kwargs, "other": others[0] if others else None})
        return out

    def meta(self, element: dict, where: str) -> dict:
        """The `ontology` meta of a model or column, as {key: value}; a bare IRI is {"is": it}."""
        value = {**(element.get("meta") or {}), **((element.get("config") or {}).get("meta") or {})}.get(META)
        if value is None:
            return {}
        if isinstance(value, str):
            return {"is": value}
        if not isinstance(value, dict):
            self.notes.append(f"{where}: meta.{META} is an IRI, or a mapping with is, close, codes, unbound "
                              "and the like; it is left out")
            return {}
        unknown = sorted(set(value) - KEYS)
        if unknown:
            self.notes.append(f"{where}: meta.{META} has {', '.join(unknown)}, which termloom doesn't read; "
                              f"it reads {', '.join(sorted(KEYS))}")
        return value

    def iri(self, written, where: str) -> str | None:
        found = self.vocabulary.expand(str(written)) if isinstance(written, str) else None
        if found is None:
            self.notes.append(f"{where}: {written!r} is no IRI, nor a CURIE of the vocabulary's prefixes; "
                              "it is left out")
        return found

    def bound(self, meta: dict, where: str) -> dict:
        """The is, about and unbound of an element, from its meta."""
        out: dict = {}
        if "is" in meta:
            iri = self.iri(meta["is"], where)
            if iri:
                out["is"] = iri
        about = []
        for match in MATCHES:
            values = meta.get(match)
            for written in values if isinstance(values, list) else [values] if values is not None else []:
                iri = self.iri(written, where)
                if iri:
                    about.append({"iri": iri, "match": match})
        if about:
            out["about"] = about
        if "unbound" in meta:
            reason = str(meta["unbound"]).strip().lower().replace("-", "_").replace(" ", "_")
            if reason in UNBOUND:
                out["unbound"] = reason
            else:
                self.notes.append(f"{where}: unbound is {', '.join(UNBOUND)}, not {meta['unbound']!r}")
        return out

    def columns(self, node: dict) -> list[tuple[dict, str]]:
        """A table's columns with their type in the database: as the catalog lists them, documented or not,
        in the table's order; without a catalog, the documented ones."""
        documented = {str(c.get("name") or "").lower(): c for c in (node.get("columns") or {}).values()}
        listed = sorted(((self.catalog.get(node["unique_id"]) or {}).get("columns") or {}).values(),
                        key=lambda c: (c.get("index") or 0, str(c.get("name"))))
        out = []
        for c in listed:
            name = str(c.get("name") or "")
            column = documented.pop(name.lower(), None) or {"name": name}
            out.append((column, str(c.get("type") or "").lower()))
        return out + [(c, "") for c in documented.values()]

    # -- writing ------------------------------------------------------------------------------------------
    def column(self, node: dict, column: dict, table: str, typed: str = "") -> dict:
        name = str(column.get("name") or "")
        where = f"{node.get('name')}.{name}"
        tests = self.tests.get((node["unique_id"], name), [])
        constraints = {str(c.get("type")) for c in column.get("constraints") or [] if isinstance(c, dict)}
        out: dict = {"name": name, "type": str(column.get("data_type") or typed or "unknown")}
        if "not_null" in {t["name"] for t in tests} or constraints & {"not_null", "primary_key"}:
            out["required"] = True
        if column.get("description"):
            out["description"] = str(column["description"]).strip()
        joined = next((t for t in tests if t["name"] == "relationships" and t["other"]), None)
        target = (self.raw.get("nodes") or {}).get(joined["other"]) if joined else None
        if joined and target is not None:
            out["joins"] = self.relation(target)
            if joined["kwargs"].get("field"):
                out["on"] = str(joined["kwargs"]["field"])
        meta = self.meta(column, where)
        out.update(self.bound(meta, where))
        if "codes" in meta:
            values = next((t["kwargs"].get("values") for t in tests if t["name"] == "accepted_values"), None)
            name_of = self.code_list(meta["codes"], values, where)
            if name_of:
                out["codes"] = name_of
        if out.get("unbound") == "pending":
            self.wanted.append({"id": where, "column": f"{table}.{name}", "description": out.get("description")
                                or f"{name}, a column of {table}"})
        return out

    def code_list(self, written, values, where: str) -> str | None:
        """The name of the code list of the codes below a term: those `accepted_values` lists, or else every
        code the vocabulary gives the terms below it."""
        term = self.iri(written, where)
        if term is None:
            return None
        below = self.vocabulary.codes_below(term)
        codes = [str(v) for v in values] if isinstance(values, list) and values else sorted(below)
        if not codes:
            self.notes.append(f"{where}: no accepted_values test lists its codes, and the terms below {written} "
                              "have none in the vocabulary")
            return None
        unknown = [c for c in codes if c not in below]
        if unknown:
            self.notes.append(f"{where}: {', '.join(unknown[:5])} {'is' if len(unknown) == 1 else 'are'} no code "
                              f"of a term below {written}")
        name = re.split(r"[/#:]", term.rstrip("/#"))[-1] or "codes"
        listed = {"name": name, "kinds_of": term,
                  "codes": [{"code": c, **({"means": below[c]} if c in below else {})} for c in codes]}
        known = self.code_lists.get(name)
        if known is not None and known != listed:
            name = f"{name}-{len(self.code_lists) + 1}"
            listed["name"] = name
        self.code_lists.setdefault(name, listed)
        return name

    def table(self, node: dict) -> dict:
        name = self.relation(node)
        where = str(node.get("name"))
        out: dict = {"name": name, "model": where}
        if node.get("description"):
            out["description"] = str(node["description"]).strip()
        out.update(self.bound(self.meta(node, where), where))
        out["columns"] = [self.column(node, c, name, typed) for c, typed in self.columns(node)]
        if out.get("unbound") == "pending":
            self.wanted.append({"id": where, "table": name, "description": out.get("description") or f"the table {name}"})
        return out

    def manifest(self) -> dict:
        meta = self.raw.get("metadata") or {}
        tables = [self.table(n) for n in self.nodes()]
        schemas = {t["name"].split(".")[0] for t in tables if "." in t["name"]}
        source = {"name": self.source.name, "title": self.source.title or self.project or self.source.name,
                  **({"engine": str(meta["adapter_type"])} if meta.get("adapter_type") else {}),
                  **({"schema": schemas.pop()} if len(schemas) == 1 else {}),
                  "producer": f"termloom, from dbt {meta.get('dbt_version') or ''}".strip()}
        out: dict[str, Any] = {"format": FORMAT, "source": source, "tables": tables}
        if self.code_lists:
            out["code_lists"] = [self.code_lists[k] for k in sorted(self.code_lists)]
        if self.wanted:
            out["wanted"] = self.wanted
        return out


def catalog_beside(location: str) -> str:
    """Where `dbt docs generate` writes catalog.json: beside manifest.json."""
    head, sep, _ = location.rpartition("/")
    return f"{head}{sep}catalog.json"


def convert(text: str, source: DataSource, vocabulary: Vocabulary, where: str = "",
            catalog: str | None = None) -> tuple[dict, list[str]]:
    """A dbt manifest.json as a binding manifest, and notes on what in its meta couldn't be read. `catalog`:
    the text of the catalog.json beside it, if there is one."""
    where = where or source.dbt
    try:
        raw = json.loads(text)
    except ValueError as exc:
        raise DataError(f"{where} isn't JSON: {exc}") from exc
    schema = str((raw.get("metadata") or {}).get("dbt_schema_version") or "") if isinstance(raw, dict) else ""
    if "/manifest/" not in schema or not isinstance(raw.get("nodes"), dict):
        raise DataError(f"{where} isn't a dbt manifest (target/manifest.json, which `dbt parse` writes)")
    try:
        found = json.loads(catalog) if catalog else None
    except ValueError:
        found = None
    conversion = Conversion(raw, source, vocabulary, found if isinstance(found, dict) else None)
    manifest = conversion.manifest()
    if not manifest["tables"]:
        raise DataError(f"{where} has no models of the project {conversion.project or '(unnamed)'}"
                        + (f" matching {', '.join(source.include)}" if source.include else ""))
    return manifest, conversion.notes
