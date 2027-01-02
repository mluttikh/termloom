"""Move terms and classes to another module (`termloom refactor move`).

The files change as the editor's "Move to another module…" changes them (editor/bulk.js movePlan, run in the engine): each
keeps its identifier, so nothing that refers to it changes. What the ontology has for a term goes along with it, and so do the
answers to the guide's questions about them.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..files.config import Config


@dataclass
class Moved:
    terms: list[dict] = field(default_factory=list)  # [{iri, name}]
    items: list[dict] = field(default_factory=list)  # the classes, properties and individuals
    changes: dict[str, str | None] = field(default_factory=dict)  # path -> new text, or None: the file goes
    problems: list[str] = field(default_factory=list)


def move(cfg: Config, names: list[str], to: str, narrower: bool = False, classes: bool = True) -> Moved:
    """What moving `names` (each a name, identifier, prefix:name or IRI) to the module `to` changes. Nothing is written."""
    from ..model import engine
    from ..model.guidefile import read_guide_files
    from ..model.project_data import project_settings, snapshot

    plan = engine.module("move").call("moveFiles", {
        "settings": project_settings(cfg), "files": snapshot(cfg)["files"], "names": names, "to": to,
        "narrower": narrower, "classes": classes, "guide": read_guide_files(cfg)})
    return Moved(plan["terms"], plan["items"], {c["path"]: c["text"] for c in plan["changes"]}, plan["problems"])
