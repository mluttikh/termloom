"""Give the sources that terms and articles already name a file of their own (`termloom source collect`): a web address or title that they
repeat becomes sources/<name>.md, and they name that. The plan is made by editor/sourcecollect.js; it reads only the project."""

from __future__ import annotations

from ..files.config import Config


def collect(cfg: Config, pick: dict[str, str] | None = None, every: bool = False) -> dict:
    """What would change (sourcecollect.js collect). `pick`: {name: another name for it, or ""}, only these; `every`: also
    sources that one term or article uses. Nothing is written."""
    from ..files.source_files import read_sources
    from ..model import engine
    from ..model.articles import find, payload
    from ..model.project_data import project_settings, snapshot

    found = find(cfg)
    given = payload(cfg, found)
    given.pop("tables")
    return engine.module("sourcecollect").call("collect", {
        "settings": project_settings(cfg), "files": snapshot(cfg)["files"], "sourceFiles": read_sources(cfg.root), **given,
        "credits": [{"title": c.title, "url": c.url} for c in cfg.sources], "pick": pick or {}, "all": every})


def write(cfg: Config, plan: dict) -> None:
    for c in plan["changes"]:
        path = cfg.root / c["path"]
        if c["path"] in plan["created"] and path.exists():
            raise FileExistsError(f"{c['path']} exists already.")
    for c in plan["changes"]:
        path = cfg.root / c["path"]
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(c["text"], encoding="utf-8")
