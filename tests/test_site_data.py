"""The website for programs and language models: next to every page its data (.json, .ttl, .jsonld), the
API index, llms.txt and llms-full.txt, the search index, and content negotiation."""

import json
from pathlib import Path

import pytest
from rdflib import Graph
from rdflib.compare import isomorphic

from termloom.config import load_config
from termloom.project import load_project
from termloom.site import SiteBuilder

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")  # rdflib's JSON-LD parser


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    out = tmp_path_factory.mktemp("site")
    SiteBuilder(load_project(load_config(DEMO)), out).build()
    return out


def test_every_page_has_its_data_next_to_it(site):
    pages = [p for d in ("c", "o", "i") for p in (site / d).glob("*.html")]
    assert len(pages) > 50
    for p in pages:
        for ext in (".json", ".ttl", ".jsonld"):
            assert p.with_suffix(ext).exists(), p.with_suffix(ext)
        html = p.read_text()
        assert f'<link rel="alternate" type="text/turtle" href="{p.stem}.ttl">' in html


def test_the_json_ld_is_the_same_data_as_the_turtle(site):
    for ttl in [*sorted((site / "c").glob("*.ttl")), *sorted((site / "o").glob("*.ttl")), *sorted((site / "i").glob("*.ttl"))]:
        a = Graph().parse(data=ttl.read_text(), format="turtle")
        b = Graph().parse(data=ttl.with_suffix(".jsonld").read_text(), format="json-ld")
        assert len(a) and isomorphic(a, b), ttl.name


def test_the_json_is_what_the_page_shows(site):
    pallet = json.loads((site / "c" / "pallet.json").read_text())
    assert pallet["iri"] == "https://example.org/acme/def/pallet"
    assert pallet["name"] == "Pallet" and pallet["page"] == "c/pallet.html"
    assert pallet["module"] == {"id": "shipping", "title": "Shipping"}
    assert pallet["synonyms"]["en"] == ["skid"]
    assert {"aspect": "is", "text": "Pallet is a kind of Shipping unit."} in pallet["summary"]
    assert "https://example.org/acme/def/shipping-unit" in pallet["broader"]


def test_the_api_lists_every_module_and_its_terms(site):
    index = json.loads((site / "api" / "index.json").read_text())
    assert [m["id"] for m in index["modules"]] == ["shipping", "warehousing"]
    shipping = json.loads((site / index["modules"][0]["json"]).read_text())
    pallet = next(t for t in shipping["terms"] if t["id"] == "pallet")
    assert pallet["page"] == "c/pallet.html" and (site / pallet["json"]).exists()
    assert any(c["name"] == "Pallet" for c in shipping["classes"])
    assert all((site / d).exists() for d in index["downloads"])


def test_llms_txt(site):
    text = (site / "llms.txt").read_text()
    assert text.startswith("# Acme Logistics Vocabulary\n\n> ")
    assert "/m/shipping.html): 24 terms" in text and "api/index.json" in text and "llms-full.txt" in text
    full = (site / "llms-full.txt").read_text()
    assert "## Pallet\n" in full and "- Pallet is a kind of Shipping unit.\n" in full and "- Also called: skid.\n" in full


def test_search_and_content_negotiation_files(site):
    assert (site / "search" / "manifest.js").read_text().startswith('TermloomShard("manifest",')
    assert "__m_sitesearch" in (site / "assets" / "search.js").read_text()
    htaccess = (site / ".htaccess").read_text()
    assert "RewriteRule ^([coi])/([^/.]+)$ $1/$2.ttl [L]" in htaccess


def test_the_map(site):
    """map.html, assets/map.js and the map's data: every term (and class) once, linked to its page."""
    assert "assets/map.js" in (site / "map.html").read_text()
    assert "__m_mapview" in (site / "assets" / "map.js").read_text()
    for what, folder in (("terms", "c"), ("classes", "o")):
        text = (site / "map" / f"{what}.js").read_text()
        assert text.startswith("TermloomMap(") and text.rstrip().endswith(");")
        data = json.loads(text[len("TermloomMap("):text.rstrip().rindex(")")])
        assert data["what"] == what and data["kind"][0] == "p" and data["parent"][0] == -1
        assert all(p < i for i, p in enumerate(data["parent"]))
        entities = [i for i, k in enumerate(data["kind"]) if k not in ("p", "m")]
        pages = {p.name for p in (site / folder).glob("*.html")}
        if what == "terms":
            assert len(entities) == len(pages)
        assert all(data["urls"][i].startswith(folder + "/") and data["urls"][i][len(folder) + 1:] in pages for i in entities)
        assert set(data["modules"]) <= {m.id for m in load_config(DEMO).modules}
    # Linked from the menu and from each module page.
    assert 'href="../map.html"' in (site / "c" / "pallet.html").read_text()
    assert "map.html#terms&amp;m=shipping" in (site / "m" / "shipping.html").read_text()


def test_the_network(site):
    """With site.network (the demo has it on): network.html, assets/network.js and network/data.js."""
    assert "assets/network.js" in (site / "network.html").read_text()
    bundle = (site / "assets" / "network.js").read_text()
    assert "__m_networkview" in bundle and len(bundle) < 80_000  # the view only, not the editor's model
    text = (site / "network" / "data.js").read_text()
    assert text.startswith("TermloomNetwork(")
    data = json.loads(text[len("TermloomNetwork("):text.rstrip().rindex(")")])
    n = len(data["names"])
    assert len(data["xy"]) == 2 * n and len(data["urls"]) == n and all(u.startswith(("c/", "o/")) for u in data["urls"])
    assert all(0 <= v < n for v in data["edges"]) and len(data["edges"]) % 2 == 0
    assert {m["id"] for m in data["modules"]} == {m.id for m in load_config(DEMO).modules}
    assert 'href="../network.html"' in (site / "c" / "pallet.html").read_text()


def test_the_network_is_opt_in(config, tmp_path):
    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    assert not (out / "network.html").exists() and not (out / "network").exists()
    assert "network.html" not in (out / "index.html").read_text()
