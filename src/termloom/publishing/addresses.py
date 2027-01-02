"""Identifiers that open. When an identifier is an address under the website's own (site.url), a small page there sends
people on to the page about it, and tells programs where its data is. Elsewhere it is for the server there to answer."""

from __future__ import annotations

import html
from pathlib import Path
from typing import TYPE_CHECKING
from urllib.parse import quote, unquote

from ..files.changelog import releases
from ..files.released import tag_name
from ..model.facts import version_iri
from .site_files import source_keys, source_page
from .site_html import sends_on

if TYPE_CHECKING:
    from ..files.config import Config
    from .site import SiteBuilder

DATA = {"text/turtle": ".ttl", "application/ld+json": ".jsonld", "application/json": ".json"}
# Windows can't have these in the name of a file, and a longer name is refused everywhere.
REFUSED, LONGEST = set('<>:"|?*\\'), 200


def place(site_url: str, iri: str) -> tuple[str, str] | None:
    """(file, anchor) for an identifier: the page of the website that a browser gets when it opens it, and its part
    after the #. None when it isn't under `site_url`, or can't be a file."""
    address, _, anchor = iri.partition("#")
    # http or https doesn't matter: a website that has both sends readers on by itself.
    base, address = (x.split("://", 1)[-1] for x in (site_url.rstrip("/") + "/", address))
    if not site_url or not address.startswith(base):
        return None
    parts = [unquote(p) for p in address[len(base):].removesuffix("/").split("/")]
    if any(p in ("", ".", "..") or "/" in p or REFUSED & set(p) or len(p.encode()) > LONGEST for p in parts):
        return None
    return "/".join([*parts, "index.html"]), unquote(anchor)


def write_addresses(site: SiteBuilder, items: dict, before: list[str]) -> list[str]:
    """Write the pages, and give their files. `before`: those of the last build into the same folder; one that is no
    longer needed is deleted. A page the website has at that address already stays."""
    cfg = site.cfg
    to = {cfg.base_iri: ("index.html", cfg.title), cfg.ontology_ns: ("index.html", cfg.title),
          cfg.ontology_iri: ("index.html", cfg.title),
          **{cfg.scheme_iri(m.id): (f"m/{m.id}.html", m.title) for m in cfg.modules},
          **{str(k): (v.url, v.label) for k, v in items.items()},
          **versions(site),
          **{f"{cfg.base_iri}sources/{key}": (source_page(key), key) for key in source_keys(site.sources)}}
    pages: dict[str, dict[str, tuple[str, str]]] = {}  # file -> anchor ("": the page itself) -> (page, name)
    for iri, target in to.items():
        if found := place(cfg.site_url, iri):
            file, anchor = found
            pages.setdefault(file, {})[anchor] = target
    written = []
    for file, anchors in sorted(pages.items()):
        path = site.out / file
        if (path.exists() and file not in before) or any((site.out / p).is_file() for p in Path(file).parents):
            continue
        up = "../" * file.count("/")
        url, name = anchors.pop("", ("index.html", cfg.title))
        outside = "://" in url  # a release, on GitHub
        to_page = url if outside else up + url
        entity = url[:2] in ("c/", "o/", "i/", "g/") or url.startswith("sources/")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(sends_on(
            cfg.default_language, to_page, f'See <a href="{html.escape(to_page)}">{html.escape(name)}</a>.', title=name,
            places={a: up + u for a, (u, _) in sorted(anchors.items())},
            data={kind: up + url.removesuffix(".html") + ext for kind, ext in DATA.items()} if entity else release_files(cfg, url) if outside else None), encoding="utf-8")
        written.append(file)
    for file in set(before) - set(written):
        remove(site.out, file)
    return written


def versions(site: SiteBuilder) -> dict[str, tuple[str, str]]:
    """The address of every version of the ontology (owl:versionIRI): the release on GitHub, which has the files of that version.
    Without GitHub the website has only the last one."""
    cfg = site.cfg
    if not cfg.version or not site.onto_slugs:  # a vocabulary of words publishes no such address
        return {}
    if not cfg.github.enabled:
        return {str(version_iri(cfg, cfg.version)): ("index.html", f"{cfg.title} {cfg.version}")}
    page = f"{cfg.github.web_url}/{cfg.github.repo}/releases/tag/"
    return {str(version_iri(cfg, v)): (page + quote(tag_name(cfg, v)), f"{cfg.title} {v}")
            for v in {cfg.version, *(v for v, _ in releases(cfg.root))}}


def release_files(cfg: Config, page: str) -> dict[str, str]:
    """Where a release has the vocabulary as data (release.py write_files)."""
    at, _, tag = page.rpartition("/releases/tag/")
    name = f"{at}/releases/download/{tag}/{cfg.prefix}-{unquote(tag).removeprefix(tag_name(cfg, ''))}"
    return {kind: name + ext for kind, ext in DATA.items() if ext != ".json"}


def remove(out: Path, file: str) -> None:
    """Delete a page, and the folders that are empty without it."""
    path = out / file
    path.unlink(missing_ok=True)
    for folder in path.relative_to(out).parents:
        if folder == Path() or not (out / folder).is_dir() or any((out / folder).iterdir()):
            break
        (out / folder).rmdir()
