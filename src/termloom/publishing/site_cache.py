"""Building on the last build: a record of what the website was made from, in the cache folder, and which pages may differ
when some of it changed."""

from __future__ import annotations

import hashlib
import json
from typing import TYPE_CHECKING

from rdflib import URIRef
from rdflib.namespace import RDFS

from ..files.config import CONFIG_FILE
from .site_html import code_version

if TYPE_CHECKING:
    from .site import SiteBuilder

RECORD = "build.json"  # in the cache folder: what the last build made, to build on it


def fingerprint(site: SiteBuilder) -> str:
    """What every page depends on: termloom and its templates, the settings, the site's address, the
    external ontologies and the review campaigns (and which are open). When it changes, every page does."""
    h = hashlib.sha1(code_version().encode())
    config_file = site.cfg.root / CONFIG_FILE
    h.update(config_file.read_bytes() if config_file.is_file() else b"")
    h.update(site.cfg.site_url.encode())
    from ..files.external import files as external_files
    from ..model.campaigns import REVIEW_DIR

    reviews = site.cfg.root / REVIEW_DIR
    for f in [*external_files(site.cfg), *(sorted(reviews.rglob("*")) if reviews.is_dir() else [])]:
        if f.is_file():
            h.update(f.name.encode() + b"\0" + f.read_bytes())
    h.update(",".join(sorted(c.id for c in site.campaigns if c.active())).encode())
    h.update(b"sources" if site.has_sources else b"")  # the menu
    h.update(json.dumps(site.sources).encode())  # terms and articles name them by their titles
    h.update(site.datasite.fingerprint())  # every entity page says where data uses it
    h.update(json.dumps(site.provenance(), sort_keys=True).encode())  # and what AI drafted (provenance.py)
    from ..files.views import read_views

    for path, text in read_views(site.cfg).items():  # saved views: the pictures' pages and the nav
        h.update(path.encode() + b"\0" + text.encode("utf-8"))
    return h.hexdigest()


def build_state(site: SiteBuilder, items: dict) -> dict:
    """What the site is built from, file by file: the content and last commit of each file (`files`), the
    entities it is about (`subjects`) and those it mentions (`mentions`), and each entity's page (`urls`)."""
    files, subjects, mentions = site.articles.state()
    for path, text in site.p.texts.items():
        rel = site.cfg.rel(path)
        changes = site.history.get(rel)
        files[rel] = hashlib.sha1(text.encode("utf-8")).hexdigest() + ":" + (changes[0].sha if changes else "")
        g = site.p.files.get(path)
        if g is None:
            continue
        subjects[rel] = sorted({str(x) for x in g.subjects() if isinstance(x, URIRef)})
        mentions[rel] = sorted({str(x) for t in g for x in t if isinstance(x, URIRef)})
    from ..model.engine import analyze

    return {"follows": analyze(site.p)["follows"], "fingerprint": fingerprint(site), "out": str(site.out), "files": files, "subjects": subjects,
            "mentions": mentions, "urls": {str(k): v.url for k, v in items.items()}}


def load_record(site: SiteBuilder) -> dict | None:
    """The record of the last build into this `out`, if building on it is safe."""
    if not site.cache or not (site.cache / RECORD).is_file() or not (site.out / "index.html").is_file():
        return None
    try:
        record = json.loads((site.cache / RECORD).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if record.get("out") != str(site.out) or record.get("fingerprint") != fingerprint(site):
        return None
    return record


def save_record(site: SiteBuilder, record: dict) -> None:
    if not site.cache:
        return
    site.cache.mkdir(parents=True, exist_ok=True)
    tmp = site.cache / (RECORD + ".tmp")
    tmp.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    tmp.replace(site.cache / RECORD)


def affected(site: SiteBuilder, record: dict, state: dict, items: dict) -> set:
    """The entities whose page may differ from the last build: those of the files that changed, those
    those files mention (and their broader classes), and the pages that showed any of those. A class is
    followed further than a term: its subclasses show its rules and the properties of its domain."""
    old, new = record, state
    changed = {f for f in old["files"].keys() | new["files"].keys() if old["files"].get(f) != new["files"].get(f)}
    pages = new["urls"].keys() | old["urls"].keys()
    own, mentioned = set(), set()
    for f in changed:
        for side in (old, new):
            own.update(side["subjects"].get(f, ()))
            mentioned.update(side["mentions"].get(f, ()))
    own |= {k for k in pages if old["urls"].get(k) != new["urls"].get(k)}  # new, gone or moved
    own &= pages
    mentioned &= pages
    classes = {str(c) for c in site.classes}
    for k in [k for k in own | mentioned if k in classes]:
        mentioned |= {str(a) for a in site.g.transitive_objects(URIRef(k), RDFS.subClassOf) if str(a) in classes}
    # What a class is because of the rules can change by a rule far away. Of a proposal only the new version is
    # known: then, if it changes the ontology, every class with such a line may differ.
    now, was = new["follows"], old.get("follows")
    if was is not None:
        own |= {k for k in now.keys() | was.keys() if now.get(k) != was.get(k)} & pages
    elif any("/_ontology" in f for f in changed):
        own |= now.keys() & pages
    showed: dict[str, set] = {}
    for page, keys in old.get("deps", {}).items():
        for k in keys:
            showed.setdefault(k, set()).add(page)
    out = own | mentioned
    # A term a changed file mentions may have gained or lost a narrower term: the pictures that show it
    # say how many it has (lens.js `below`).
    for k in own | mentioned:
        out |= showed.get(k, set())
    return {k for k in items if str(k) in out}


def remove_pages(site: SiteBuilder, record: dict, state: dict) -> None:
    """Delete the pages (and their data) of entities that are gone or got another address."""
    for k, url in record["urls"].items():
        if state["urls"].get(k) != url:
            stem = site.out / url[:-len(".html")]
            for ext in (".html", ".json", ".ttl", ".jsonld", ".md"):
                stem.with_suffix(ext).unlink(missing_ok=True)
