"""Saved views: a filter of the editor's table (which kinds, modules, statuses, problems, ...), saved as a
small JSON file in the project's ``views/`` folder, so everyone working on the project has it and its
changes are reviewed like any other. The editor writes them; this module checks them.

A view file, ``views/<name>.json``::

    {
      "title": "Shipping terms without a definition",
      "filters": {"module": ["shipping"], "definition": ["missing"]},
      "query": ""
    }

``filters`` maps a facet (see FACETS) to the values to show; ``query`` is text to find. termloom writes
them with two-space indents, keys in this order, and a newline at the end.

A view can also keep a picture instead of filters: the Connections picture of an entity, with the
entities whose connections are shown too and the kinds of connection hidden (editor/lens.js)::

    {"title": "Pallets and what holds them",
     "connections": {"focus": "https://example.org/def/pallet", "open": ["https://example.org/def/rack"],
                     "hidden": ["related"]}}

or the Map (editor/map.js), of terms or classes, zoomed in at a module (its id) or an entity (its IRI),
coloured by one of COLOURS::

    {"title": "Shipping, by definition", "map": {"of": "terms", "at": "shipping", "colour": "definition"}}

The website draws them (``views/<name>.html``) and ``termloom validate`` says when what they show is gone.
"""

from __future__ import annotations

import json
import re

from .config import Config

VIEWS_DIR = "views"
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,63}\.json")
# The facets of the editor's table (facets.js FACETS); a view may only filter on these.
FACETS = ("kind", "module", "status", "severity", "rule", "definition", "source", "ready", "place", "feedback", "changed", "language")
KEYS = ("title", "description", "filters", "query", "connections", "map")
# The Lens's kinds of connection (lens.js RELATIONS) and the Map's colours (map.js MODES).
RELATIONS = ("broader", "subclass", "subproperty", "type", "related", "term", "property", "rule", "domain", "range",
             "value", "disjoint")
COLOURS = ("status", "definition", "names", "changed", "structure", "changes")


class ViewError(ValueError):
    pass


def is_view_path(rel: str) -> bool:
    parts = rel.split("/")
    return len(parts) == 2 and parts[0] == VIEWS_DIR and bool(NAME.fullmatch(parts[1]))


def canonical(view: dict) -> str:
    """A view as termloom writes it (as the editor's JSON.stringify(view, null, 2) does)."""
    return json.dumps({k: view[k] for k in KEYS if k in view}, indent=2, ensure_ascii=False) + "\n"


def check(text: str) -> dict:
    """The view in a view file, or a ViewError that says what is wrong with it."""
    try:
        view = json.loads(text)
    except json.JSONDecodeError as e:
        raise ViewError(f"not JSON: {e.msg} (line {e.lineno})") from e
    if not isinstance(view, dict):
        raise ViewError("not a view: expected an object with a title and filters")
    unknown = sorted(set(view) - set(KEYS))
    if unknown:
        raise ViewError(f"unknown key(s): {', '.join(unknown)}")
    title = view.get("title")
    if not isinstance(title, str) or not title.strip() or len(title) > 120:
        raise ViewError("needs a title (at most 120 characters)")
    for k in ("description", "query"):
        if k in view and (not isinstance(view[k], str) or len(view[k]) > 1000):
            raise ViewError(f"{k} must be text")
    if "connections" in view or "map" in view:
        _check_picture(view)
    filters = view.get("filters", {})
    if not isinstance(filters, dict):
        raise ViewError("filters must be an object of facets and their values")
    for facet, values in filters.items():
        if facet not in FACETS:
            raise ViewError(f"unknown facet '{facet}'; the facets are: {', '.join(FACETS)}")
        if not isinstance(values, list) or not all(isinstance(v, str) and len(v) <= 200 for v in values):
            raise ViewError(f"the values of '{facet}' must be a list of text")
    return view


def _texts(x, what: str) -> list:
    if not isinstance(x, list) or not all(isinstance(v, str) and 0 < len(v) <= 500 for v in x):
        raise ViewError(f"{what} must be a list of text")
    return x


def _check_picture(view: dict) -> None:
    if "connections" in view and "map" in view:
        raise ViewError("a view is either a picture of connections or a map, not both")
    if "filters" in view or "query" in view:
        raise ViewError("a picture or a map has no filters or query")
    if "connections" in view:
        c = view["connections"]
        if not isinstance(c, dict) or not isinstance(c.get("focus"), str) or not c["focus"]:
            raise ViewError("connections needs a focus: the IRI of the entity the picture is about")
        unknown = sorted(set(c) - {"focus", "open", "hidden"})
        if unknown:
            raise ViewError(f"unknown key(s) in connections: {', '.join(unknown)}")
        _texts(c.get("open", []), "connections.open")
        bad = [r for r in _texts(c.get("hidden", []), "connections.hidden") if r not in RELATIONS]
        if bad:
            raise ViewError(f"unknown kind of connection '{bad[0]}'; the kinds are: {', '.join(RELATIONS)}")
    else:
        m = view["map"]
        if not isinstance(m, dict) or m.get("of") not in ("terms", "classes"):
            raise ViewError('map needs "of": "terms" or "classes"')
        unknown = sorted(set(m) - {"of", "at", "colour"})
        if unknown:
            raise ViewError(f"unknown key(s) in map: {', '.join(unknown)}")
        if "at" in m and (not isinstance(m["at"], str) or not m["at"]):
            raise ViewError("map.at must be a module's id or an entity's IRI")
        if "colour" in m and m["colour"] not in COLOURS:
            raise ViewError(f"unknown colour '{m['colour']}'; the colours are: {', '.join(COLOURS)}")


def view_target_problems(view: dict, known, modules: set) -> list[str]:
    """What a picture or map view shows that is no longer in the project: `known(iri)` says if an entity
    is, `modules` are the module ids."""
    out = []
    if "connections" in view:
        c = view["connections"]
        if not known(c["focus"]):
            out.append(f"its picture is about {c['focus']}, which is not in the project")
        gone = [k for k in c.get("open", []) if not k.startswith("group:") and not known(k)]
        if gone:
            out.append(f"it shows the connections of {', '.join(gone)}, not in the project")
    elif "map" in view and view["map"].get("at"):
        at = view["map"]["at"]
        if at not in modules and not known(at):
            out.append(f"its map is zoomed in at {at}, which is neither a module nor in the project")
    return out


def read_views(config: Config) -> dict[str, str]:
    """The project's view files: {views/<name>.json: text}."""
    folder = config.root / VIEWS_DIR
    if not folder.is_dir():
        return {}
    return {f"{VIEWS_DIR}/{p.name}": p.read_text(encoding="utf-8") for p in sorted(folder.iterdir())
            if p.is_file() and NAME.fullmatch(p.name)}
