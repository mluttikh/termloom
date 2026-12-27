"""Data that uses the ontology: the binding manifests of the data sources listed under `data:` in ontology.yaml.

A data team that binds its tables to the vocabulary (with varda: a table's rows are Shipments, a column is gross
weight, the code ROAD means Road transport) publishes what it bound as a binding manifest, `bindings.json`, in the
format binding-manifest/1 (schemas/binding-manifest-1.schema.json). termloom never reads the data model itself.

`termloom data pull` pins each source's manifest under data/, as varda pins the ontology's digest: checks are
offline and reproducible, and a new release of the data arrives as a diff with a summary of what changed. With the
manifests pinned, `termloom validate` warns when a change retires something data still uses, and refuses removing
it outright: the data team learns what replaces a deprecated term when they next pull the digest, but a removed one
leaves their check with nothing to say.
"""

from __future__ import annotations

import json
import re
import urllib.request
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING
from urllib.parse import urljoin

from .. import PACKAGE
from . import answers as ans

if TYPE_CHECKING:
    from collections.abc import Callable

    from ..files.config import Config, DataSource
    from ..files.project import LoadedProject

FORMAT = "binding-manifest/1"
SCHEMA = PACKAGE / "schemas" / "binding-manifest-1.schema.json"
DATA_DIR = "data"
PUBLISH = ("full", "names", "counts", "impact-only")
SHOWN = 5  # places a message names before it says how many more there are


class DataError(Exception):
    """A manifest that can't be fetched or read."""


def file_of(config: Config, source: DataSource) -> Path:
    """Where a source's pinned manifest is kept."""
    return config.root / DATA_DIR / f"{source.name}.bindings.json"


def read(text: str, where: str) -> dict:
    """A manifest, checked as far as a reader needs: the format's major version, a source name and tables."""
    try:
        manifest = json.loads(text)
    except ValueError as exc:
        raise DataError(f"{where} isn't JSON: {exc}") from exc
    if not isinstance(manifest, dict):
        raise DataError(f"{where} isn't a binding manifest")
    fmt = str(manifest.get("format", ""))
    if fmt.split(".")[0] != FORMAT:
        raise DataError(f"{where} is in the format '{fmt or 'unknown'}'; termloom reads {FORMAT}")
    source = manifest.get("source")
    if not isinstance(source, dict) or not source.get("name"):
        raise DataError(f"{where} doesn't name its source")
    if not isinstance(manifest.get("tables"), list):
        raise DataError(f"{where} has no tables")
    return manifest


def fetch(config: Config, location: str) -> str:
    """A manifest's text, from a web address or a file (relative to the project)."""
    if re.match(r"https?://", location):
        req = urllib.request.Request(location, headers={"Accept": "application/json", "User-Agent": "termloom"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read().decode("utf-8")
        except (OSError, UnicodeDecodeError) as exc:
            raise DataError(f"Could not download {location}: {exc}") from exc
    path = Path(location).expanduser()
    path = path if path.is_absolute() else config.root / path
    if not path.is_file():
        raise DataError(f"No such file: {location}")
    return path.read_text(encoding="utf-8")


def pinned(config: Config) -> list[tuple[DataSource, dict | None, str]]:
    """Each source with its pinned manifest, or None and why there is none ("" when it isn't pulled yet)."""
    out = []
    for source in config.data:
        path = file_of(config, source)
        if not path.is_file():
            out.append((source, None, ""))
            continue
        try:
            out.append((source, read(path.read_text(encoding="utf-8"), config.rel(path)), ""))
        except DataError as exc:
            out.append((source, None, str(exc)))
    return out


def label(manifest: dict) -> str:
    """'logistics-mart 2.3.0': the source and the version of it a manifest is of."""
    source = manifest["source"]
    return f"{source['name']} {source['version']}" if source.get("version") else str(source["name"])


def website(manifest: dict) -> str:
    """The address of the source's own website, ending in '/', or "" when it names none. Another project wrote
    it, and it becomes a link: so only an address on the web counts."""
    found = re.match(r"https?://[^\s/]+(/\S*)?$", str(manifest["source"].get("site") or ""))
    return found[0].rstrip("/") + "/" if found else ""


def page_of(manifest: dict, *elements: dict | None) -> str:
    """The page on that website of the first of `elements` (a column, then its table) that has one, or ""."""
    site = website(manifest)
    for element in elements if site else ():
        page = urljoin(site, str((element or {}).get("page") or ""))
        if page != site and page.startswith(site):
            return page
    return ""


def editor_of(manifest: dict) -> str:
    """How to open a table or column in the editor on that website: a URI template with {place}, or "". Only when it is
    on the website itself, as a page is."""
    site, links = website(manifest), manifest["source"].get("links")
    template = str((links if isinstance(links, dict) else {}).get("edit-form") or "")
    address = urljoin(site, template)
    return address if site and "{place}" in template and address.startswith(site) else ""


# -- where data uses an entity ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Use:
    """One place a manifest uses an entity: a table or column that is it, is about it, or holds a code for it."""

    iri: str
    table: str
    column: str = ""
    how: str = "is"  # is | about | code | codes (the term a code list's codes are kinds of)
    code: str = ""

    @property
    def place(self) -> str:
        """'mart.fct_shipment.mode (code ROAD)'."""
        where = f"{self.table}.{self.column}" if self.column else self.table
        return f"{where} (code {self.code})" if self.code else where


def uses(manifest: dict) -> list[Use]:
    """Every place a manifest uses an entity, in the manifest's order."""
    lists = {str(c.get("name")): c for c in manifest.get("code_lists") or [] if isinstance(c, dict)}
    out: list[Use] = []
    for table in manifest.get("tables") or []:
        name = str(table.get("name", ""))
        out += _bound(table, name, "")
        for column in table.get("columns") or []:
            col = str(column.get("name", ""))
            out += _bound(column, name, col)
            codes = lists.get(str(column.get("codes", "")))
            if codes is None:
                continue
            if codes.get("kinds_of"):
                out.append(Use(str(codes["kinds_of"]), name, col, "codes"))
            out += [Use(str(c["means"]), name, col, "code", str(c.get("code", "")))
                    for c in codes.get("codes") or [] if c.get("means")]
    return out


def _bound(element: dict, table: str, column: str) -> list[Use]:
    out = [Use(str(element["is"]), table, column)] if element.get("is") else []
    return out + [Use(str(a["iri"]), table, column, "about") for a in element.get("about") or [] if a.get("iri")]


def places(found: list[Use]) -> str:
    """The places, at most SHOWN of them, then how many more."""
    shown = list(dict.fromkeys(u.place for u in found))
    more = len(shown) - SHOWN
    return ", ".join(shown[:SHOWN]) + (f" and {more} more" if more > 0 else "")


def by_entity(manifest: dict) -> dict[str, list[Use]]:
    """The uses of each entity."""
    out: dict[str, list[Use]] = {}
    for u in uses(manifest):
        out.setdefault(u.iri, []).append(u)
    return out


def joins(manifest: dict) -> list[dict]:
    """The foreign keys of a manifest: each column that holds a key of another table, with what it is bound to and
    the classes of the rows of both tables (relationships.js checks them against the relationship):
    [{table, column, is, joins, on, required, from, to}]. A foreign key can be about another thing than the row, one
    whose number is in another column: then `from` is the class of that, and `by` the column."""
    classes = {str(t.get("name", "")): str(t.get("is") or "") for t in manifest.get("tables") or []}
    out = []
    for table in manifest.get("tables") or []:
        name = str(table.get("name", ""))
        for column in table.get("columns") or []:
            if not column.get("joins"):
                continue
            target = str(column["joins"])
            thing = column.get("of") or {}
            out.append({"table": name, "column": str(column.get("name", "")), "is": str(column.get("is") or ""),
                        "joins": target, "on": str(column.get("on") or ""), "required": bool(column.get("required")),
                        "from": str(thing.get("is") or classes.get(name, "")), "to": classes.get(target, ""),
                        **({"by": str(thing["column"])} if thing.get("column") else {})})
    return out


# -- the terms data asks for ---------------------------------------------------------------------------------


def wanted(manifest: dict) -> list[dict]:
    """The requests in a manifest: the tables and columns whose data team asks for a term."""
    return [w for w in manifest.get("wanted") or [] if isinstance(w, dict)]


@dataclass(frozen=True)
class Request:
    """A term a data source asks for, and the answer to it: {"term": IRI}, {"no": why}, or None while it is open."""

    source: DataSource
    manifest: dict = field(repr=False)
    id: str
    place: str  # the table or column, by its name in the database
    asked: str
    answer: dict[str, str] | None

    @property
    def name(self) -> str:
        """How a command names it: logistics-mart/InventorySnapshot.quantity_on_hand."""
        return f"{self.source.name}/{self.id}"


def requests(project: LoadedProject) -> list[Request]:
    """Every request of the pinned manifests, with its answer. A file of answers that can't be read has none: the
    checks say so (validate.py)."""
    out = []
    for source, manifest, _ in pinned(project.config):
        if manifest is None:
            continue
        given = _answers(project.config, source)
        out += [Request(source, manifest, ans.request_id(w), str(w.get("column") or w.get("table") or ""), ans.asked(w),
                        ans.answer_to(project, given, w)) for w in wanted(manifest)]
    return out


def answers_given(project: LoadedProject) -> list[tuple[DataSource, dict, str, dict[str, str]]]:
    """Every answer that holds, as (source, manifest, request, {asked, and term or no}): also one given ahead of the
    manifest that asks for it."""
    out = []
    for source, manifest, _ in pinned(project.config):
        if manifest is None:
            continue
        for key, a in _answers(project.config, source).items():
            found = ans.answer_to(project, {key: a}, {"id": key, "description": a["asked"]})
            if found:
                out.append((source, manifest, key, {"asked": a["asked"], **found}))
    return out


def _answers(config: Config, source: DataSource) -> dict[str, dict[str, str]]:
    try:
        return ans.read(config, source.name)
    except ans.AnswersError:
        return {}


def request(project: LoadedProject, name: str) -> Request:
    """The request a command names: SOURCE/ID, or its id alone when one source has it."""
    every = requests(project)
    found = [r for r in every if name in (r.name, f"{r.source.name}/{r.place}")] or [r for r in every if name in (r.id, r.place)]
    if len(found) == 1:
        return found[0]
    if found:
        raise DataError(f"More than one source asks for '{name}': {', '.join(r.name for r in found)}.")
    raise DataError(f"No data source asks for '{name}'. 'termloom data requests' lists what they ask for.")


def answer(config: Config, r: Request, *, term: str = "", no: str = "") -> Path:
    """Keep the answer to a request: a term's IRI, or why there is none; with neither, it is open again."""
    try:
        given = ans.read(config, r.source.name)
    except ans.AnswersError as exc:
        raise DataError(str(exc)) from exc
    given.pop(r.id, None)
    if term or no:
        given[r.id] = {"asked": r.asked, **({"term": term} if term else {"no": no})}
    return ans.write(config, r.source.name, given)


def table_slug(name: str) -> str:
    """A table's name as a file name: 'mart.fct_shipment' stays as it is; anything else becomes '-'."""
    return re.sub(r"[^A-Za-z0-9._-]", "-", name) or "-"


def for_articles(config: Config) -> list[dict]:
    """The tables that an article can link to as [[data:shipment]] (articleindex.js): [{source, title, hidden, tables: [{name,
    title, href, card, columns: [{name, title, type, text (its description, when the source publishes that), is, href}]}]}]. href: the page on the source's own website, or else on this
    one, from its root. A source of which the website shows no names has no tables here (`hidden`)."""
    out = []
    for source, manifest, _ in pinned(config):
        if manifest is None:
            continue
        shown = source.publish in ("full", "names")
        tables = []
        for t in (manifest.get("tables") or []) if shown else []:
            name = str(t.get("name", ""))
            here = f"data/{source.name}/{table_slug(name)}"
            columns = [{"name": str(c.get("name", "")), "title": str(c.get("title") or ""), "type": str(c.get("type") or ""),
                        "text": str(c.get("description") or "") if source.publish == "full" else "", "is": str(c.get("is") or ""),
                        "href": page_of(manifest, c, t) or f"{here}.html#{c.get('name')}"} for c in t.get("columns") or []]
            tables.append({"name": name, "title": str(t.get("title") or ""), "href": page_of(manifest, t) or f"{here}.html",
                           "card": f"{here}.json", "columns": columns})
        out.append({"source": source.name, "title": source.title or source.name, "hidden": not shown, "tables": tables})
    return out


def for_editor(config: Config, published: bool = False) -> list[dict]:
    """The pinned manifests as the editor and the engine read them (editor/datause.js, relationships.js): per source,
    where it uses each entity, the terms it asks for with the answers, and its foreign keys. In the editor published with the website (`published`), a source that
    shows no names there (publish counts or impact-only) only says how many places use each entity."""
    out = []
    for source, manifest, _ in pinned(config):
        if manifest is None:
            continue
        entry: dict = {"name": source.name, "label": label(manifest)}
        found = by_entity(manifest)
        if published and source.publish not in ("full", "names"):
            entry["counts"] = {iri: len({(u.table, u.column) for u in us}) for iri, us in found.items()}
        else:
            entry["uses"] = {iri: [{"table": u.table, "column": u.column, "how": u.how, "code": u.code} for u in us]
                             for iri, us in found.items()}
            entry["wanted"] = wanted(manifest)
            entry["answers"] = _answers(config, source)
            entry["joins"] = joins(manifest)
            if at := editor_of(manifest):
                entry["open"] = at
        out.append(entry)
    return out


# -- pulling a new release of a source -----------------------------------------------------------------------


@dataclass
class Pulled:
    source: DataSource
    path: Path
    old: str | None = None  # the version of the manifest it replaced; None when there was none
    new: str = ""
    unchanged: bool = False
    changes: list[str] = field(default_factory=list)
    answers: list[str] = field(default_factory=list)  # what became of the answers to its requests
    notes: list[str] = field(default_factory=list)  # of a dbt project: what in its meta couldn't be read

    @property
    def behind(self) -> str:
        """'2.2.0 is pinned, and 2.3.0 is there now': what is newer than the file that is pinned, or ""."""
        if self.unchanged:
            return ""
        if self.old is None:
            return f"not pulled yet, and {self.new} is there"
        return f"{self.old} is pinned, and " + ("it has changed since" if self.old == self.new else f"{self.new} is there now")


def pull(config: Config, name: str = "", name_of: Callable[[str], str] = str, vocabulary=None, *,
         write: bool = True) -> list[Pulled]:
    """Fetch each source's manifest (or the one named) and pin it under data/; say what changed. A dbt
    project's manifest.json is read as a binding manifest first (dbt.py), with `vocabulary` (dbt.Vocabulary).
    Without `write` the files stay as they are, and it only says what a pull would change."""
    sources = [s for s in config.data if not name or s.name == name]
    if not sources:
        known = ", ".join(s.name for s in config.data)
        raise DataError(f"There is no data source '{name}'. Known: {known}." if known else
                        "No data sources: list them under 'data' in ontology.yaml.")
    out = []
    for source in sources:
        notes: list[str] = []
        if source.dbt:
            from .dbt import Vocabulary, catalog_beside, convert

            try:  # with every column and its type, when `dbt docs generate` wrote one
                catalog = fetch(config, catalog_beside(source.dbt))
            except DataError:
                catalog = None
            manifest, notes = convert(fetch(config, source.dbt), source,
                                      vocabulary or Vocabulary(config.all_prefixes()), catalog=catalog)
        else:
            manifest = read(fetch(config, source.manifest), source.manifest)
        path = file_of(config, source)
        old = None
        if path.is_file():
            try:
                old = read(path.read_text(encoding="utf-8"), config.rel(path))
            except DataError:
                old = None
        text = json.dumps(manifest, ensure_ascii=False, indent=1) + "\n"
        unchanged = path.is_file() and path.read_text(encoding="utf-8") == text
        if write and not unchanged:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        given = _answers(config, source)
        kept, settled = ans.settle(given, wanted(manifest), wanted(old) if old else [], name_of)
        if write and settled:
            ans.write(config, source.name, kept)
        out.append(Pulled(source, path, _version(old) if old else None, _version(manifest), unchanged,
                          changes(old, manifest, name_of) if old else [], settled, notes))
    return out


def _version(manifest: dict) -> str:
    return str(manifest["source"].get("version") or "no version")


def _columns(manifest: dict) -> set[str]:
    return {f"{t.get('name')}.{c.get('name')}" for t in manifest.get("tables") or [] for c in t.get("columns") or []}


def _counted(n: int, one: str, many: str = "") -> str:
    return f"{n} {one if n == 1 else (many or one + 's')}"


def changes(old: dict, new: dict, name_of: Callable[[str], str] = str) -> list[str]:
    """What changed between two manifests of a source, in words: tables and columns, and which entities more or
    fewer places use."""
    out = []
    before = {str(t.get("name")) for t in old.get("tables") or []}
    after = {str(t.get("name")) for t in new.get("tables") or []}
    if after - before:
        out.append(f"{_counted(len(after - before), 'new table')}: {', '.join(sorted(after - before))}")
    if before - after:
        out.append(f"{_counted(len(before - after), 'table')} removed: {', '.join(sorted(before - after))}")
    added, removed = _columns(new) - _columns(old), _columns(old) - _columns(new)
    added = {c for c in added if c.rsplit(".", 1)[0] in before}  # columns of new tables are counted with them
    removed = {c for c in removed if c.rsplit(".", 1)[0] in after}
    if added:
        out.append(f"{_counted(len(added), 'new column')}: {', '.join(sorted(added)[:SHOWN])}"
                   + (f" and {len(added) - SHOWN} more" if len(added) > SHOWN else ""))
    if removed:
        out.append(f"{_counted(len(removed), 'column')} removed: {', '.join(sorted(removed)[:SHOWN])}"
                   + (f" and {len(removed) - SHOWN} more" if len(removed) > SHOWN else ""))

    def count(manifest: dict) -> Counter:
        return Counter({iri: len({u.place for u in found}) for iri, found in by_entity(manifest).items()})

    was, now = count(old), count(new)
    for iri in sorted(set(was) | set(now), key=lambda i: (-(now[i] - was[i]), i)):
        diff = now[iri] - was[iri]
        if diff > 0 and not was[iri]:
            out.append(f"now used: {name_of(iri)}, by {_counted(now[iri], 'place')}")
        elif diff > 0:
            out.append(f"{_counted(diff, 'more place')} {'uses' if diff == 1 else 'use'} {name_of(iri)}")
        elif diff < 0 and not now[iri]:
            out.append(f"no longer used: {name_of(iri)}")
        elif diff < 0:
            out.append(f"{_counted(-diff, 'fewer place')} {'uses' if diff == -1 else 'use'} {name_of(iri)}")
    place = lambda w: str(w.get("column") or w.get("table"))  # noqa: E731
    wanted_before = {(place(w), ans.asked(w)) for w in wanted(old)}
    asked = [w for w in wanted(new) if (place(w), ans.asked(w)) not in wanted_before]
    if asked:
        out.append(f"{_counted(len(asked), 'new request')} for a term: "
                   + ", ".join(place(w) for w in asked[:SHOWN]))
    return out
