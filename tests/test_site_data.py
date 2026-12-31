"""The website for programs and language models: next to every page its data (.json, .ttl, .jsonld), the
API index, llms.txt and llms-full.txt, the search index, and content negotiation."""

import json
import re
from pathlib import Path

import pytest
from rdflib import Graph
from rdflib.compare import isomorphic

from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.publishing.site import SiteBuilder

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
    # Each result says what it is, where it sits and its module, for the grouped results and their filters.
    rows = []
    for f in (site / "search" / "e").glob("*.js"):
        text = f.read_text()
        rows += json.loads(text[text.index(",") + 1:text.rindex(")")])
    by_url = {r[1]: r for r in rows}
    assert by_url["c/euro-pallet.html"][5:] == ["term", "Shipping unit › Pallet", "Shipping"]
    assert by_url["o/RoadShipment.html"][5] == "ontology" and by_url["o/RoadShipment.html"][7] == "Shipping"
    assert by_url["c/pallet.html"][2] == "Term and class" and "o/Pallet.html" not in by_url  # one word, one result
    assert any(r[5] == "article" for r in rows) and any(r[5] == "data" for r in rows)
    htaccess = (site / ".htaccess").read_text()
    assert "RewriteRule ^([cgoi])/([^/.]+)$ $1/$2.ttl [L]" in htaccess


def test_search_only_names_are_searched_and_never_shown(site):
    # In the search index after a null, so the search box finds Pallet by "palet" but shows it as found by it.
    assert ',"Pallet","Pallet","skid",null,"palet"]' in (site / "search" / "n" / "pa.js").read_text()
    page = (site / "c" / "pallet.html").read_text()
    shown = page.replace("skos:hiddenLabel &quot;palet&quot;@en,\n        &quot;palet&quot;@nl", "")  # the Turtle source
    # Not the list of changes: it shows commit messages, and a checkout with one commit (CI) gives every file
    # the last one, which may say anything.
    shown = re.sub(r'<ol class="history">.*?</ol>', "", shown, flags=re.DOTALL)
    assert "skid" in shown and "palet" not in shown.replace("pallet", "").replace("Pallet", "")
    shipping = json.loads((site / "api" / "picker" / "shipping.json").read_text())
    pallet = next(t for t in shipping["terms"] if t["id"] == "pallet")
    assert pallet["searchOnly"] == {"en": ["palet"], "nl": ["palet"]}
    pallet_json = json.loads((site / "c" / "pallet.json").read_text())
    assert "palet" not in json.dumps(pallet_json).replace("pallet", "").replace("Pallet", "")


def test_notes_and_history_are_shown_and_notes_for_editors_are_not(site):
    pallet = (site / "c" / "pallet.html").read_text()
    assert '<details class="ref-fold history"><summary><h2>History</h2>' in pallet
    assert '</summary><ul class="notes history-notes"><li>Called skid in the 2019' in pallet
    assert ('<dt>Member of</dt><dd><span class="chip chip-link"><a href="../g/load-carriers.html" title="The things goods are '
            'stacked on or packed in for transport, as the warehouse system lists them.">Load carriers</a></span></dd>') in pallet
    assert "Mentioned by" not in pallet
    assert ('<summary><h2>Other facts</h2> <span class="muted small">1</span></summary><dl class="more-facts">'
            '<dt title="http://purl.org/dc/terms/created">Created</dt><dd><span>4 March 2019</span></dd></dl>') in pallet
    euro = (site / "c" / "euro-pallet.html").read_text()
    assert '<summary><h2>Notes</h2> <span class="muted small">1 note</span></summary><ul class="notes"><li>Licensed makers burn the EPAL mark' in euro
    assert json.loads((site / "c" / "euro-pallet.json").read_text())["notes"]["en"][0].startswith("Licensed makers")
    assert ('<p class="sources small"><span class="label">Sources</span> <a href="../sources/en-13698-1.html" title="EN 13698-1:2003: Pallet production specification' in euro)
    assert ('>EN 13698-1:2003</a> · '
            '<a href="https://www.epal-pallets.org/" rel="noopener">epal-pallets.org</a></p>') in euro
    last_mile = (site / "c" / "last-mile-delivery.html").read_text()
    shown = last_mile.split('<details class="expert">', 1)[0]  # before the file's Turtle, under Technical details
    assert "parcel lockers" not in shown and "<h2>Notes for editors</h2>" not in last_mile  # (a commit message may say the words)
    assert "parcel lockers" not in (site / "c" / "last-mile-delivery.json").read_text()
    assert "parcel lockers" not in (site / "llms-full.txt").read_text()
    assert "- History: Called skid in the 2019" in (site / "llms-full.txt").read_text()


def test_the_old_pages_of_the_map_and_the_network_lead_on(site):
    for name in ("map.html", "network.html"):
        page = (site / name).read_text()
        assert 'url=terms-by-subject.html"' in page and 'name="robots" content="noindex"' in page
        assert '"terms&m=shipping": "m/shipping.html"' in page and '"classes&m=shipping": "m/shipping.html#classes"' in page
    assert not (site / "map").exists() and not (site / "network").exists() and not (site / "assets" / "map.js").exists()
    assert 'id="classes"' in (site / "m" / "shipping.html").read_text() and "map.html" not in (site / "m" / "shipping.html").read_text()



def test_the_term_picker_has_its_data_script_and_page(site):
    from termloom.model import engine

    index = json.loads((site / "api" / "index.json").read_text())
    assert index["picker"] == {"script": "assets/picker.js", "page": "picker.html",
                               "modules": {"shipping": "api/picker/shipping.json", "warehousing": "api/picker/warehousing.json"}}
    shipping = json.loads((site / "api" / "picker" / "shipping.json").read_text())
    assert shipping["module"] == "shipping" and shipping["languages"] == ["en", "nl"] and shipping["default"] == "en"
    pallet = next(t for t in shipping["terms"] if t["id"] == "pallet")
    assert pallet["name"]["en"] == "Pallet" and pallet["other"]["en"] == ["skid"]
    assert pallet["up"] == ["https://example.org/acme/def/shipping-unit"] and pallet["page"] == "c/pallet.html"
    package = next(t for t in shipping["terms"] if t["id"] == "package-unit")  # deprecated, replaced
    assert package["status"] == "deprecated" and package["replacedBy"].endswith("/shipping-unit")
    script = (site / "assets" / "picker.js").read_text()
    assert "data-termloom-picker" in script and "export " not in script
    assert "Access-Control-Allow-Origin: *" in (site / "_headers").read_text()
    assert "Access-Control-Allow-Origin" in (site / ".htaccess").read_text()
    page = (site / "picker.html").read_text()
    assert 'src="assets/picker.js?v=' in page and 'data-termloom-picker="shipping,warehousing"' in page
    # Found as the editor's Finder finds: by a Dutch name, with a typo; a deprecated term leads to its replacement.
    files = [json.loads((site / p).read_text()) for p in index["picker"]["modules"].values()]
    found = engine.module("picker").call("pickerSearch", {"files": files, "text": "verzendeenheit", "lang": "nl"})
    assert found[0]["name"] == "Verzendeenheid"
    found = engine.module("picker").call("pickerSearch", {"files": files, "text": "package unit"})
    assert found[0]["iri"].endswith("/shipping-unit") and found[0]["instead"] == "Package unit"
