"""An identifier under the website's own address opens the page about it (publishing/addresses.py)."""

import re
import shutil
from pathlib import Path

import pytest

from termloom.files.config import CACHE_DIR, load_config
from termloom.files.project import load_project
from termloom.publishing.addresses import place
from termloom.publishing.preview import Preview
from termloom.publishing.site import SiteBuilder

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


def settings(root: Path, **changes: str) -> None:
    path = root / "ontology.yaml"
    text = path.read_text(encoding="utf-8")
    for key, value in changes.items():
        text, n = re.subn(rf"(?m)^(\s*{key}:).*$", rf"\1 {value}", text, count=1)
        assert n, key
    path.write_text(text, encoding="utf-8")


def build(root: Path, preview: Preview | None = None) -> Path:
    out = root / "dist" / ("preview" if preview else "site")
    cfg = load_config(root)
    SiteBuilder(load_project(cfg), out, preview=preview, cache=None if preview else root / CACHE_DIR).build()
    return out


def leads_to(page: Path) -> Path:
    """Where a browser goes from this page. It has to be there."""
    found = re.search(r'http-equiv="refresh" content="0; url=([^"]+)"', page.read_text(encoding="utf-8"))
    assert found, page
    target = (page.parent / found[1]).resolve()
    assert target.is_file(), target
    return target


@pytest.fixture
def acme(tmp_path):
    root = tmp_path / "acme"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    settings(root, url="https://example.org/acme/")
    return root


def test_every_identifier_opens_its_page(acme):
    site = build(acme).resolve()
    cfg = load_config(acme)
    builder = SiteBuilder(load_project(cfg), acme / "unused")
    views = [builder.view(c) for c in builder.concepts]
    views += [builder.onto_view(s) for s in builder.classes + builder.properties + builder.individuals]
    views += [builder.group_view(x) for x in builder.groups]
    assert {v.kind for v in views} >= {"term", "class", "group"}
    for v in views:
        if str(v.iri).startswith("https://example.org/acme/"):
            assert leads_to(site / str(v.iri).removeprefix("https://example.org/acme/") / "index.html") == site / v.url
    assert leads_to(site / "def" / "shipping" / "index.html") == site / "m" / "shipping.html"
    assert leads_to(site / "def" / "index.html") == site / "index.html"
    # A program finds the data, and a search engine the real page.
    pallet = (site / "def" / "pallet" / "index.html").read_text(encoding="utf-8")
    assert '<link rel="canonical" href="../../c/pallet.html">' in pallet and ">Pallet</a>" in pallet
    for kind, ext in (("text/turtle", "ttl"), ("application/ld+json", "jsonld"), ("application/json", "json")):
        assert f'<link rel="alternate" type="{kind}" href="../../c/pallet.{ext}">' in pallet
        assert (site / "c" / f"pallet.{ext}").is_file()


def test_the_next_build_adds_and_removes_them(acme):
    site = build(acme)
    first = {p.relative_to(site) for p in site.rglob("*")}
    term = acme / "vocab" / "shipping" / "crane.ttl"
    text = (acme / "vocab" / "shipping" / "euro-pallet.ttl").read_text(encoding="utf-8")
    term.write_text(text.replace("euro-pallet", "crane"), encoding="utf-8")
    build(acme)
    assert leads_to(site / "def" / "crane" / "index.html").name == "crane.html"
    assert (site / "def" / "pallet" / "index.html").is_file()
    term.unlink()
    build(acme)
    assert not (site / "def" / "crane").exists()
    assert {p.relative_to(site) for p in site.rglob("*")} == first


def test_not_in_a_preview(acme):
    assert not (build(acme, Preview("7", [])) / "def").exists()


def test_not_for_identifiers_elsewhere(acme):
    settings(acme, url="https://example.org/other/")
    assert not (build(acme) / "def").exists()


def test_names_after_a_hash_share_one_page(config):
    settings(config.root, base_iri="https://example.org/test/terms#", url="http://example.org/test")
    for f in config.root.rglob("*.ttl"):
        f.write_text(f.read_text(encoding="utf-8").replace("https://example.org/test/", "https://example.org/test/terms#"),
                     encoding="utf-8")
    page = build(config.root) / "terms" / "index.html"
    text = page.read_text(encoding="utf-8")
    assert '"truck": "../c/truck.html"' in text and '"fleet": "../m/fleet.html"' in text
    assert leads_to(page).name == "index.html"


def test_the_websites_own_pages_stay(config):
    """A term called "c" or "search", with identifiers right under the website's address."""
    settings(config.root, base_iri="https://example.org/test/", url="https://example.org/test/")
    vocab = config.root / "vocab" / "fleet"
    text = (vocab / "truck.ttl").read_text(encoding="utf-8")
    for name in ("c", "search", "llms.txt"):
        (vocab / f"{name}.ttl").write_text(text.replace("t:truck", f"<https://example.org/test/{name}>"), encoding="utf-8")
    site = build(config.root)
    assert (site / "llms.txt").is_file() and "A to Z" not in (site / "index.html").read_text(encoding="utf-8")[:100]
    assert (site / "search" / "manifest.js").is_file() and (site / "c" / "truck.html").is_file()
    assert "refresh" not in (site / "index.html").read_text(encoding="utf-8")
    assert leads_to(site / "c" / "index.html").parent.name == "c"
    assert leads_to(site / "truck" / "index.html").name == "truck.html"


@pytest.mark.parametrize(("iri", "expected"), [
    ("https://example.org/voc/def/pallet", ("def/pallet/index.html", "")),
    ("http://example.org/voc/def/pallet/", ("def/pallet/index.html", "")),
    ("https://example.org/voc/def#laad%C3%A9enheid", ("def/index.html", "laadéenheid")),
    ("https://example.org/vocabulary/pallet", None),
    ("https://example.org/voc/../secret", None),
    ("https://example.org/voc/%2e%2e/secret", None),
    ("https://example.org/voc/a%2Fb", None),
    ("https://example.org/voc/acme:pallet", None),
    ("https://example.org/voc/", None),
    ("urn:example:pallet", None),
])
def test_where_an_identifier_goes(iri, expected):
    assert place("https://example.org/voc/", iri) == expected
    assert place("", iri) is None
