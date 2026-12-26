"""Building on the last build: files that didn't change aren't parsed again (the parse cache), and only the
pages a change may affect are made again; the site is the same as a full build's."""

import shutil
from pathlib import Path

import pytest
from rdflib import Graph
from rdflib.compare import isomorphic

from termloom.files.config import CACHE_DIR, load_config
from termloom.files.project import iter_ttl_files, load_project
from termloom.publishing.site import SiteBuilder

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


@pytest.fixture
def project(tmp_path):
    root = tmp_path / "acme"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    return root


def build(root: Path, out: Path, full: bool = False) -> SiteBuilder:
    cfg = load_config(root)
    cache = None if full else cfg.root / CACHE_DIR
    project = load_project(cfg, cache=cache / "parsed.json" if cache else None)
    builder = SiteBuilder(project, out, cache=cache)
    builder.build(full=full)
    return builder


def files_of(folder: Path) -> dict[str, bytes]:
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in sorted(folder.rglob("*")) if p.is_file()}


def assert_same_site(a: Path, b: Path) -> None:
    fa, fb = files_of(a), files_of(b)
    assert sorted(fa) == sorted(fb), set(fa) ^ set(fb)
    differ = [k for k in fa if fa[k] != fb[k]]
    # The whole vocabulary as JSON-LD names its blank nodes as rdflib read them: the same graph.
    for k in [k for k in differ if k.startswith("downloads/") and k.endswith(".jsonld")]:
        assert isomorphic(Graph().parse(data=fa[k], format="json-ld"), Graph().parse(data=fb[k], format="json-ld")), k
        differ.remove(k)
    assert not differ, differ


def edit(path: Path, old: str, new: str) -> None:
    text = path.read_text(encoding="utf-8")
    assert old in text
    path.write_text(text.replace(old, new), encoding="utf-8")


def test_the_parse_cache_gives_the_same_graphs(project):
    cfg = load_config(project)
    cache = project / CACHE_DIR / "parsed.json"
    fresh = load_project(cfg)
    load_project(cfg, cache=cache)
    cached = load_project(cfg, cache=cache)  # every file from the cache
    assert cached.files.keys() == fresh.files.keys()
    for path, g in fresh.files.items():
        assert isomorphic(g, cached.files[path]), path
        assert dict(g.namespaces()) == dict(cached.files[path].namespaces()), path
    assert isomorphic(fresh.data, cached.data)
    assert (project / CACHE_DIR / ".gitignore").read_text() == "*\n"  # the cache ignores itself in Git
    # A changed file is parsed again; a cache that can't be read is left alone.
    edit(project / "vocab/shipping/euro-pallet.ttl", "EPAL standard", "EPAL norm")
    again = load_project(cfg, cache=cache)
    assert "EPAL norm" in str(again.data.serialize(format="nt"))
    cache.write_text("{not json", encoding="utf-8")
    assert isomorphic(load_project(cfg, cache=cache).data, again.data)


def test_a_rebuild_makes_only_what_changed_and_the_same_site(project, tmp_path):
    out, full = tmp_path / "site", tmp_path / "full"
    first = build(project, out)
    total = first.rendered
    assert total > 50

    def check(at_most: int) -> int:
        b = build(project, out)
        assert 0 < b.rendered <= at_most, b.rendered
        build(project, full, full=True)
        assert_same_site(out, full)
        return b.rendered

    assert build(project, out).rendered == 0  # nothing changed

    # A term's definition: its page, and those that show it (its broader term lists it).
    edit(project / "vocab/shipping/euro-pallet.ttl", "EPAL standard", "EPAL norm")
    check(10)
    # A new term under it, and then gone again.
    (project / "vocab/shipping/block-pallet.ttl").write_text("""@prefix acme: <https://example.org/acme/def/> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

acme:block-pallet
    a skos:Concept ;
    skos:prefLabel "Block pallet"@en ;
    skos:definition "A pallet with blocks between its decks."@en ;
    skos:broader acme:euro-pallet ;
    skos:inScheme acme:shipping .
""", encoding="utf-8")
    check(10)
    (project / "vocab/shipping/block-pallet.ttl").unlink()
    check(10)
    assert not (out / "c" / "block-pallet.html").exists()
    # A class: its subclasses show what they inherit from it.
    edit(project / "vocab/shipping/_ontology/Party.ttl", "skos:definition \"", "skos:definition \"Changed: ")
    check(total // 2)
    # A property moves to another class: both classes list it, and their subclasses show it.
    edit(project / "vocab/shipping/_ontology/hasShipper.ttl", "rdfs:domain acmeo:Shipment", "rdfs:domain acmeo:Party")
    check(total // 2)
    # What a class is because of the rules, by a rule in the file of a property that the class's page doesn't show.
    ontology = project / "vocab/shipping/_ontology"
    head = (ontology / "Party.ttl").read_text(encoding="utf-8").split("\nacmeo:Party")[0]
    (ontology / "handledBy.ttl").write_text(head + "\nacmeo:handledBy a owl:ObjectProperty ;\n    rdfs:label \"handled by\"@en ;\n"
                                            "    skos:definition \"Who handles it.\"@en ;\n    rdfs:isDefinedBy acme:shipping .\n", encoding="utf-8")
    (ontology / "Load.ttl").write_text(
        head + "\nacmeo:Load a owl:Class ;\n    rdfs:label \"Load\"@en ;\n    skos:definition \"What is handled.\"@en ;\n"
        "    rdfs:subClassOf [ a owl:Restriction ; owl:onProperty acmeo:handledBy ; owl:someValuesFrom owl:Thing ] ;\n"
        "    rdfs:isDefinedBy acme:shipping .\n", encoding="utf-8")
    check(total)
    assert "It follows from the rules" not in (out / "o/Load.html").read_text(encoding="utf-8")
    edit(ontology / "handledBy.ttl", "rdfs:isDefinedBy", "rdfs:domain acmeo:Shipment ;\n    rdfs:isDefinedBy")
    check(total // 2)
    assert "It follows from the rules" in (out / "o/Load.html").read_text(encoding="utf-8")


def test_what_every_page_shows_builds_everything(project, tmp_path):
    out = tmp_path / "site"
    total = build(project, out).rendered
    edit(project / "ontology.yaml", "title:", "title: New")
    assert build(project, out).rendered == total
    assert build(project, out, full=True).rendered == total  # and --full, always


def test_a_built_site_in_the_project_is_not_read_as_vocabulary(project):
    before = iter_ttl_files(project)
    build(project, project / "site")  # pages with .ttl files next to them
    assert iter_ttl_files(project) == before
