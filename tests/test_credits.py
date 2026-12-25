"""The license of a vocabulary and what it was made from (license and sources in ontology.yaml): on the website, in the
downloads and in the digest."""

import json
import re
import shutil
from pathlib import Path

import pytest
from rdflib import RDF, SKOS, Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, OWL
from test_exchange_rdf import as_rdf

from termloom.files.config import CONFIG_FILE, ConfigError, Credit, load_config
from termloom.files.project import load_project
from termloom.model.data import pinned
from termloom.publishing.digest import dumps, make
from termloom.publishing.site import SiteBuilder
from termloom.publishing.site_files import published_graph
from termloom.publishing.site_views import SiteViews

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
BY = "https://creativecommons.org/licenses/by/4.0/"
LOCODE = "https://unece.org/trade/uncefact/unlocode"
SAID = f"""
license: {{title: CC BY 4.0, url: "{BY}"}}
sources:
  - {{title: UN/LOCODE <codes>, url: "{LOCODE}"}}
  - title: Our own handbook
"""


@pytest.fixture
def project(tmp_path):
    root = tmp_path / "acme"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns(".termloom", "_site"))
    return root


def say(root, text):
    file = root / CONFIG_FILE
    file.write_text(file.read_text(encoding="utf-8") + text, encoding="utf-8")


def test_the_website_gives_the_credit(project, tmp_path):
    say(project, SAID)
    data = project / "data/logistics-mart.bindings.json"
    manifest = json.loads(data.read_text(encoding="utf-8"))
    manifest["source"] |= {"license": {"title": "Open <data>", "url": "javascript:alert(1)"}, "sources": [{"title": "TMS", "url": LOCODE}]}
    data.write_text(json.dumps(manifest), encoding="utf-8")
    loaded = load_project(load_config(project))
    out = tmp_path / "site"
    SiteBuilder(loaded, out).build()
    foot = (f'<br>License: <a href="{BY}" rel="license">CC BY 4.0</a> · Made from '
            f'<a href="{LOCODE}">UN/LOCODE &lt;codes&gt;</a>, Our own handbook</span>')
    for page in ("index.html", "terms.html", "c/pallet.html", "data/index.html"):
        assert foot in (out / page).read_text(encoding="utf-8"), page
    assert f'under <a href="{BY}" rel="license">CC BY 4.0</a>.' in (out / "index.html").read_text(encoding="utf-8")
    index = json.loads((out / "api/index.json").read_text(encoding="utf-8"))
    assert index["license"] == {"title": "CC BY 4.0", "url": BY} and index["sources"][1] == {"title": "Our own handbook"}
    assert f"License: [CC BY 4.0]({BY})" in (out / "llms.txt").read_text(encoding="utf-8")
    [source] = [s for s, _, _ in pinned(loaded.config) if s.name == "logistics-mart"]
    page = (out / "data" / source.name / "index.html")
    text = page.read_text(encoding="utf-8") if page.is_file() else next(
        t for f in (out / "data").rglob("*.html") if "Open &lt;data&gt;" in (t := f.read_text(encoding="utf-8")))
    assert f'License: Open &lt;data&gt; · Made from <a href="{LOCODE}">TMS</a>' in text and "javascript:alert" not in text


def test_the_downloads_and_the_digest_have_them(project):
    say(project, SAID)
    scheme = project / "vocab/warehousing/_scheme.ttl"
    text = scheme.read_text(encoding="utf-8")
    own = "https://example.org/licenses/own"
    scheme.write_text(text.replace("a skos:ConceptScheme ;", f"a skos:ConceptScheme ;\n    <{DCTERMS.license}> <{own}> ;"), encoding="utf-8")
    views = SiteViews(load_project(load_config(project)))
    g = published_graph(views)
    acme = views.cfg.base_iri
    [header] = g.subjects(RDF.type, OWL.Ontology)
    made_from = {URIRef(LOCODE), Literal("Our own handbook")}
    for node in (header, URIRef(acme + "shipping")):
        assert set(g.objects(node, DCTERMS.license)) == {URIRef(BY)}
        assert set(g.objects(node, DCTERMS.source)) == made_from
    assert set(g.objects(URIRef(acme + "warehousing"), DCTERMS.license)) == {URIRef(own)}  # its own goes first
    said = make(views)["ontology"]
    assert said["license"] == {"title": "CC BY 4.0", "url": BY}
    rdf = as_rdf(dumps(make(views)))
    [license] = rdf.objects(None, DCTERMS.license)
    assert license == URIRef(BY) and rdf.value(license, DCTERMS.title) == Literal("CC BY 4.0")
    assert {str(rdf.value(s, DCTERMS.title)) for s in rdf.objects(None, DCTERMS.source)} >= {"UN/LOCODE <codes>", "Our own handbook"}


def test_a_license_without_an_address_is_a_text(project):
    say(project, "\nlicense: {title: For use inside Acme only}\n")
    g: Graph = published_graph(SiteViews(load_project(load_config(project))))
    for node in g.subjects(RDF.type, SKOS.ConceptScheme):
        assert (node, DCTERMS.rights, Literal("For use inside Acme only")) in g and not list(g.objects(node, DCTERMS.license))


def test_without_them_nothing_changes(project):
    views = SiteViews(load_project(load_config(project)))
    assert views.cfg.license is None and views.cfg.sources == []
    assert not {"license", "sources"} & set(make(views)["ontology"])
    assert not list(published_graph(views).subject_objects(DCTERMS.license))


@pytest.mark.parametrize(("text", "why"), [
    ("license: CC-BY-4.0", "license needs a 'title'"),
    ("license: {url: https://example.org/}", "license needs a 'title'"),
    ("license: {title: X, url: creativecommons.org}", "whole web address"),
    ("sources: UN/LOCODE", "sources is a list"),
    ("sources: [UN/LOCODE]", "every entry of 'sources' needs a 'title'"),
])
def test_what_is_wrong_with_a_setting_is_said(project, text, why):
    say(project, f"\n{text}\n")
    with pytest.raises(ConfigError, match=re.escape(why)):
        load_config(project)


def test_a_name_on_two_lines_is_one(project):
    say(project, "\nlicense:\n  title: |\n    CC BY\n    4.0\n")
    assert load_config(project).license == Credit("CC BY 4.0")
