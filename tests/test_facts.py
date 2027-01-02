"""The facts about the vocabulary as a whole (model/facts.py): in the downloads, in how to cite it, and the address of a version."""

import re
import shutil
from pathlib import Path

import pytest
from rdflib import RDF, SKOS, Literal, URIRef
from rdflib.namespace import DC, DCTERMS, OWL, RDFS, VANN, XSD
from test_credits import DEMO, say

from termloom.changes.bundle import split
from termloom.files.changelog import releases
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project
from termloom.model.facts import cite
from termloom.publishing.site import SiteBuilder
from termloom.publishing.site_files import download, published_graph
from termloom.publishing.site_views import SiteViews

ACME = "https://freight.example.com/"
WHO = f"""
creators:
  - {{name: Example Freight Institute, url: "{ACME}"}}
  - name: Jane Doe
contributors: [{{name: John Doe, url: "https://orcid.org/0000-0000-0000-0000"}}]
publisher: {{name: Example Freight Institute, url: "{ACME}"}}
created: 2019-03-01
"""
CHANGELOG = "# Changelog\n\n## 1.1.0 (2026-12-30)\n\n### New\n\n## Plans\n\n## 1.0.0 (2026-12-01)\n\nThe first release.\n"


@pytest.fixture
def project(tmp_path):
    root = tmp_path / "acme"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns(".termloom", "_site"))
    file = root / "ontology.yaml"
    file.write_text(re.sub(r"(?m)^(version|created):.*\n", "", file.read_text(encoding="utf-8")), encoding="utf-8")
    return root


def released(root: Path):
    say(root, WHO + "version: 1.1.0\n")
    (root / "CHANGELOG.md").write_text(CHANGELOG, encoding="utf-8")


def words_only(root: Path, modules: int):
    """The demo without classes, and with its first modules only."""
    for folder in [*root.glob("vocab/**/_ontology"), *root.glob("vocab/**/_individuals")]:
        shutil.rmtree(folder)
    for file in root.glob("vocab/**/_ontology.ttl"):
        file.unlink()
    for folder in sorted(x.parent for x in root.glob("vocab/*/_scheme.ttl"))[modules:]:
        shutil.rmtree(folder)


def test_the_header_has_every_fact(project):
    released(project)
    views = SiteViews(load_project(load_config(project)))
    cfg, g = views.cfg, published_graph(views)
    [header] = g.subjects(RDF.type, OWL.Ontology)
    facts = {
        DCTERMS.creator: URIRef(ACME), DC.creator: Literal("Jane Doe"), DCTERMS.contributor: URIRef("https://orcid.org/0000-0000-0000-0000"),
        DCTERMS.publisher: URIRef(ACME), DCTERMS.created: Literal("2019-03-01", datatype=XSD.date),
        DCTERMS.modified: Literal("2026-12-30", datatype=XSD.date), OWL.versionInfo: Literal("1.1.0"),
        OWL.versionIRI: URIRef(f"{cfg.ontology_iri}/1.1.0"), OWL.priorVersion: URIRef(f"{cfg.ontology_iri}/1.0.0"),
        VANN.preferredNamespacePrefix: Literal(cfg.ontology_prefix), VANN.preferredNamespaceUri: Literal(cfg.ontology_ns),
        DCTERMS.bibliographicCitation: Literal(cite(cfg)),
    }
    for p, o in facts.items():
        assert list(g.objects(header, p)) == [o], p
    assert g.value(URIRef(ACME), RDFS.label) == Literal("Example Freight Institute")
    text = download(views, "turtle")
    assert "@prefix vann:" in text and "@prefix dc:" in text
    module = URIRef(cfg.scheme_iri("shipping"))
    assert g.value(module, VANN.preferredNamespaceUri) == Literal(cfg.base_iri) and g.value(module, DCTERMS.creator) == URIRef(ACME)
    # A module may be younger than the whole, and only an ontology has the address of a version.
    assert g.value(module, DCTERMS.created) is None and g.value(module, OWL.versionIRI) is None


@pytest.mark.parametrize(("modules", "dated"), [(1, True), (2, False)])
def test_a_vocabulary_of_words_has_the_facts_on_its_modules(project, modules, dated):
    released(project)
    words_only(project, modules)
    g = published_graph(SiteViews(load_project(load_config(project))))
    assert not list(g.subjects(RDF.type, OWL.Ontology))
    schemes = list(g.subjects(RDF.type, SKOS.ConceptScheme))
    assert len(schemes) == modules
    for s in schemes:
        assert g.value(s, DCTERMS.creator) == URIRef(ACME) and g.value(s, DCTERMS.bibliographicCitation) is not None
        assert (g.value(s, DCTERMS.created) is not None) == dated == (g.value(s, DCTERMS.modified) is not None)


def test_a_download_that_comes_back_leaves_the_facts_out(project):
    """ontology.yaml says them: in a module's file they would be a second copy, that nobody changes."""
    released(project)
    scheme = project / "vocab/warehousing/_scheme.ttl"
    own = f"a skos:ConceptScheme ;\n    <{DCTERMS.publisher}> <{ACME}> ;"  # a module that says the same itself keeps it
    scheme.write_text(scheme.read_text(encoding="utf-8").replace("a skos:ConceptScheme ;", own), encoding="utf-8")
    config = load_config(project)
    text = download(SiteViews(load_project(config)), "turtle")
    file = project / "ontology.yaml"
    file.write_text(file.read_text(encoding="utf-8").replace("1.1.0", "1.2.0"), encoding="utf-8")
    result = split(load_config(project), text, dry_run=True)  # also one of an earlier version
    assert not result.problems and not [x for x in result.left_out if "freight" in x]
    assert not [p for p in [*result.changed, *result.added] if p.name == "_scheme.ttl"]


@pytest.mark.parametrize(("settings", "said"), [
    ("", ""),
    ("version: 1.1.0", "T (version 1.1.0). 2026. A"),
    ("creators: [{name: A. Doe}]", "A. Doe. T. A"),
    ("version: 1.1.0\ncreators: [{name: X}, {name: Y}, {name: Z}]\npublisher: {name: Y}", "X, Y and Z (2026). T (version 1.1.0). A"),
    ("version: 1.1.0\ncreators: [{name: X}]\npublisher: {name: Acme Inc.}", "X (2026). T (version 1.1.0). Acme Inc. A"),
    ("version: 1.1.0\npublisher: {name: Acme}", "Acme (2026). T (version 1.1.0). A"),
    ("creators: [{name: 'X, Acme'}, {name: 'Y, Acme'}, {name: Z}]", "X, Acme; Y, Acme and Z. T. A"),
    ("creators: [" + ", ".join(f"{{name: P{i}}}" for i in range(7)) + "]", "P0 and others. T. A"),
    ("version: 9.0.0", "T (version 9.0.0). A"),
])
def test_how_to_cite_it(project, settings, said):
    say(project, f"\n{settings}\n")
    (project / "CHANGELOG.md").write_text(CHANGELOG, encoding="utf-8")
    cfg = load_config(project)
    assert cite(cfg) == (said.replace("T", cfg.title, 1).removesuffix("A") + (cfg.site_url or cfg.base_iri) if said else "")


def test_the_address_of_a_version_leads_to_its_release(project, tmp_path):
    released(project)
    file = project / "ontology.yaml"
    text = re.sub(r"(?m)^base_iri:.*", "base_iri: https://acme.example.com/def/", file.read_text(encoding="utf-8"))
    for ttl in project.rglob("*.ttl"):
        old = load_config(project).base_iri
        ttl.write_text(ttl.read_text(encoding="utf-8").replace(old, "https://acme.example.com/def/"), encoding="utf-8")
    text = re.sub(r"(?m)^  repo:.*", "  repo: acme/words", re.sub(r"(?m)^  url:.*", "  url: https://acme.example.com/", text, count=1))
    file.write_text(text, encoding="utf-8")
    cfg, out = load_config(project), tmp_path / "site"
    SiteBuilder(load_project(cfg), out).build()
    for version in ("1.0.0", "1.1.0"):
        page = (out / f"def/ontology/{version}/index.html").read_text(encoding="utf-8")
        assert f'url=https://github.com/acme/words/releases/tag/v{version}"' in page
        assert f'type="text/turtle" href="https://github.com/acme/words/releases/download/v{version}/{cfg.prefix}-{version}.ttl"' in page
    home = (out / "index.html").read_text(encoding="utf-8")
    assert f'<span class="cite">{cite(cfg)}</span>' in home and cite(cfg) in (out / "llms.txt").read_text(encoding="utf-8")


def test_without_github_the_last_version_leads_to_the_website(project, tmp_path):
    from termloom.publishing.addresses import versions

    released(project)
    site = SiteBuilder(load_project(load_config(project)), tmp_path / "site")
    site.cfg.github.repo = ""
    assert versions(site) == {f"{site.cfg.ontology_iri}/1.1.0": ("index.html", f"{site.cfg.title} 1.1.0")}


@pytest.mark.parametrize(("text", "why"), [
    ("creators: Jane Doe", "creators is a list"),
    ("creators: [Jane Doe]", "every entry of 'creators' needs a 'name'"),
    ("publisher: Acme", "publisher needs a 'name', and a 'url' if it has one, as in {name:"),
    ("contributors: [{name: X, url: orcid.org/1}]", "whole web address"),
    ("created: last year", "created is a day, a month or a year"),
    ("created: 2019-02-30", "a date that doesn't exist"),
    ("created: 2019-3", "created is a day"),
])
def test_what_is_wrong_is_said(project, text, why):
    say(project, f"\n{text}\n")
    with pytest.raises(ConfigError, match=re.escape(why)):
        load_config(project)


@pytest.mark.parametrize("value", ["2019", "2019-03", "2019-03-01", '"2019-03-01"'])
def test_created_may_be_a_day_a_month_or_a_year(project, value):
    say(project, f"\ncreated: {value}\n")
    assert load_config(project).created == value.strip('"')


def test_the_releases_of_a_changelog(tmp_path):
    assert releases(tmp_path) == []
    (tmp_path / "CHANGELOG.md").write_text(CHANGELOG + "\n## 0.9.0-rc.1\n", encoding="utf-8")
    assert releases(tmp_path) == [("1.1.0", "2026-12-30"), ("1.0.0", "2026-12-01"), ("0.9.0-rc.1", "")]


def test_a_new_project_has_its_day(tmp_path):
    from datetime import date

    from termloom.apps.scaffold import init_project

    init_project(tmp_path, "Acme", "https://acme.example.com/", "acme")
    assert load_config(tmp_path).created == date.today().isoformat()


def test_an_unchanged_download_changes_nothing(project):
    released(project)
    config = load_config(project)
    result = split(config, download(SiteViews(load_project(config)), "turtle"), dry_run=True)
    assert not result.changed and not result.added and not result.problems and not result.left_out
