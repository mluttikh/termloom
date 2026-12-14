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

from .config import Config

# Pictures and other files articles may show or link to. Others in the folder are ignored by the website.
ASSET_SUFFIXES = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".pdf")
SVG_READ_LIMIT = 2 * 1024 * 1024  # bytes of an SVG read for article-unsafe-svg; a bigger one is checked in part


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
    """What articles.js needs: {folder, articles: {path: {text, data | yamlError}}, assets: {path: {size, text?}}}."""
    articles = {path: {"text": text, **front_matter_yaml(text)} for path, text in found.texts.items()}
    assets = {}
    for path, size in found.assets.items():
        entry: dict = {"size": size}
        if path.lower().endswith(".svg"):
            with open(config.root / path, encoding="utf-8", errors="replace") as f:
                entry["text"] = f.read(SVG_READ_LIMIT)
        assets[path] = entry
    return {"folder": found.folder, "articles": articles, "assets": assets}


def check(project) -> dict:
    """{issues: [{severity, rule, message, focus, file}], articles: [...]} of a loaded project's articles (articles.js
    checkProjectArticles, run by the checks engine). Nothing when the project has no articles."""
    cfg = project.config
    found = find(cfg)
    if not found.texts and not found.assets:
        return {"issues": [], "articles": []}
    from . import engine
    from .editing import external_data, settings
    from .turtle import serialize

    rel = cfg.rel
    files = {rel(path): text for path, text in project.texts.items()}
    request = {"settings": settings(cfg, "github"), "files": files, "external": external_data(cfg),
               **payload(cfg, found)}
    out = engine.module("articles").call("checkProjectArticles", request)
    if out["unreadable"]:  # Turtle the editor's parser can't read: as termloom writes it (as engine.analyze)
        by_rel = {rel(path): path for path in project.texts}
        for path in out["unreadable"]:
            if path in by_rel and by_rel[path] in project.files:
                files[path] = serialize(project.files[by_rel[path]], project.prefixes, cfg.languages)
        out = engine.module("articles").call("checkProjectArticles", request)
    return out
