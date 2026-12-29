"""The project's foundation (files/foundation.py): a top-level ontology to build on, as a choice."""

import pytest
import yaml
from rdflib import OWL, RDF, RDFS, SKOS, BNode, Graph, URIRef

from termloom.apps.cli import main
from termloom.files.config import ConfigError, load_config
from termloom.files.foundation import CHOICES, FOLDER, PARTS, choose
from termloom.files.project import load_project
from termloom.model.project_data import external_data
from termloom.services.validate import validate


def run(config, *args):
    return main(["-C", str(config.root), *args])


@pytest.mark.parametrize("part", PARTS)
def test_the_copies_are_complete(part):
    text = (FOLDER / f"{part}.ttl").read_text(encoding="utf-8")
    assert text.startswith(f"# {PARTS[part].title} {PARTS[part].version}, by ") and f"# License: {PARTS[part].license}" in text
    g = Graph().parse(data=text)
    own = {s for s in g.subjects(RDF.type, OWL.Class) if str(s).startswith(PARTS[part].namespace)}
    assert len(own) == {"bfo": 36, "cco": 1400, "iof": 92}[part]
    assert all(list(g.objects(c, RDFS.label)) for c in own)
    assert len([c for c in own if list(g.objects(c, SKOS.definition))]) > 0.95 * len(own)
    assert list(g.subject_objects(SKOS.example)) and list(g.subject_objects(SKOS.scopeNote))
    if part == "cco":  # its license asks for the whole text
        assert "Copyright (c) 2017, CUBRC, INC" in text and "THIS SOFTWARE IS PROVIDED" in text


@pytest.mark.parametrize("name", CHOICES)
def test_every_class_has_its_way_up(name):
    """No class of a foundation refers to one that none of its copies has."""
    g = Graph()
    for part in CHOICES[name].parts:
        g.parse(FOLDER / f"{part}.ttl")
    for child, parent in g.subject_objects(RDFS.subClassOf):
        assert (parent, RDFS.label, None) in g, f"{child} is a kind of {parent}"


def test_choosing_a_foundation_and_taking_it_away(config, capsys):
    before = (config.root / "ontology.yaml").read_text()
    assert run(config, "external", "foundation") == 0
    assert "has no foundation" in capsys.readouterr().out and (config.root / "ontology.yaml").read_text() == before
    assert run(config, "external", "foundation", "cco") == 0
    cfg = load_config(config.root)
    assert cfg.foundation == "cco" and [(e.prefix, e.version) for e in cfg.external] == [("bfo", "2020"), ("cco", "2.2")]
    assert (config.root / "external/cco.ttl").read_bytes() == (FOLDER / "cco.ttl").read_bytes()
    assert not [i for i in validate(load_project(cfg)) if i.rule in ("foundation", "syntax")]
    names = {x["l"] for x in external_data(cfg)["items"]}
    assert {"Material Artifact", "Planned Act", "process", "role"} <= names
    # Again: nothing changes.
    text = (config.root / "ontology.yaml").read_text()
    assert run(config, "external", "foundation", "cco") == 0 and (config.root / "ontology.yaml").read_text() == text
    # Another one keeps what both have.
    assert run(config, "external", "foundation", "iof") == 0
    assert [e.prefix for e in load_config(config.root).external] == ["bfo", "iof"] and not (config.root / "external/cco.ttl").exists()
    assert run(config, "external", "foundation", "none") == 0
    cfg = load_config(config.root)
    assert not cfg.foundation and not cfg.external and "foundation" not in (config.root / "ontology.yaml").read_text()


def test_a_foundation_in_use_stays(config, capsys):
    run(config, "external", "foundation", "cco")
    assert run(config, "add", "class", "--module", "fleet", "Pallet", "--subclass-of", "cco:ont00000995") == 0
    text = (config.root / "ontology.yaml").read_text()
    for name in ("none", "iof", "bfo"):
        capsys.readouterr()
        assert run(config, "external", "foundation", name) == 2
        assert "Common Core Ontologies is in use, in vocab/fleet/_ontology/Pallet.ttl" in capsys.readouterr().err
    assert run(config, "external", "remove", "bfo") == 2  # nor a part of it by itself
    assert (config.root / "ontology.yaml").read_text() == text and (config.root / "external/bfo.ttl").is_file()


def test_a_contradiction_with_the_foundation_is_found(config):
    run(config, "external", "foundation", "cco")
    run(config, "add", "class", "--module", "fleet", "Load", "--subclass-of", "cco:ont00000995", "--subclass-of", "cco:ont00000228")
    found = [i.message for i in validate(load_project(load_config(config.root))) if i.rule == "unsatisfiable-class"]
    assert len(found) == 1 and "Load" in found[0]


def test_only_the_setting_is_not_enough(config):
    path = config.root / "ontology.yaml"
    path.write_text(path.read_text() + "\nfoundation: iof\n")
    [issue] = [i for i in validate(load_project(load_config(config.root))) if i.rule == "foundation"]
    assert issue.severity == "warning" and "Run 'termloom external foundation iof'." in issue.message
    assert run(config, "external", "foundation", "iof") == 0
    assert path.read_text().count("foundation: iof") == 1
    assert not [i for i in validate(load_project(load_config(config.root))) if i.rule == "foundation"]
    path.write_text(path.read_text().replace("foundation: iof", "foundation: dolce"))
    with pytest.raises(ConfigError, match="foundation must be bfo, cco, iof or none"):
        load_config(config.root)


def test_a_copy_that_was_there_stays_and_a_taken_prefix_is_refused(config, tmp_path):
    src = tmp_path.parent / "own-bfo.ttl"
    src.write_text('<http://purl.obolibrary.org/obo/BFO_0000015> a <http://www.w3.org/2002/07/owl#Class> ; '
                   '<http://www.w3.org/2000/01/rdf-schema#label> "process"@en .')
    assert run(config, "external", "add", str(src), "--prefix", "upper", "--namespace", PARTS["bfo"].namespace) == 0
    mine = (config.root / "external/upper.ttl").read_text()
    choose(load_config(config.root), "bfo")
    cfg = load_config(config.root)
    assert [e.prefix for e in cfg.external] == ["upper"] and (config.root / "external/upper.ttl").read_text() == mine
    path = config.root / "ontology.yaml"
    path.write_text(path.read_text() + "\nprefixes:\n  iof: https://other.example/\n" if "\nprefixes:" not in path.read_text()
                    else path.read_text().replace("\nprefixes:", "\nprefixes:\n  iof: https://other.example/", 1))
    before = path.read_text()
    with pytest.raises(ConfigError, match="The prefix 'iof' already means"):
        choose(load_config(config.root), "iof")
    assert path.read_text() == before


def test_a_new_project_with_a_foundation(tmp_path):
    assert main(["init", str(tmp_path / "new"), "--title", "New", "--base-iri", "https://x.example/def/", "--prefix", "x",
                 "--foundation", "bfo"]) == 0
    assert load_config(tmp_path / "new").foundation == "bfo" and (tmp_path / "new/external/bfo.ttl").is_file()


def test_a_copy_keeps_examples_notes_and_regional_languages(config, tmp_path):
    src = tmp_path.parent / "regional.ttl"
    src.write_text("""@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix av: <https://spec.industrialontologies.org/ontology/annotation/> .
@prefix p: <https://partner.example/def/> .
p:A a owl:Class ; rdfs:label "Colour"@en, "Color"@en-US ; skos:example "Red"@en ; skos:scopeNote "Not the paint."@en .
p:B a owl:Class ; rdfs:label "Truck"@en-US, "Laster"@de-AT ; av:naturalLanguageDefinition "A big car."@en-US ; av:synonym "Lorry"@en-US .
""")
    assert run(config, "external", "add", str(src), "--prefix", "p", "--namespace", "https://partner.example/def/") == 0
    g = Graph().parse(config.root / "external/p.ttl")
    a, b = URIRef("https://partner.example/def/A"), URIRef("https://partner.example/def/B")
    assert [str(x) for x in g.objects(a, RDFS.label)] == ["Colour"]  # its own English comes before the American
    assert str(g.value(a, SKOS.example)) == "Red" and str(g.value(a, SKOS.scopeNote)) == "Not the paint."
    assert [x.n3() for x in g.objects(b, RDFS.label)] == ['"Truck"@en']
    assert str(g.value(b, SKOS.definition)) == "A big car." and str(g.value(b, SKOS.altLabel)) == "Lorry"


def test_the_starting_points_are_in_the_copies():
    given = yaml.safe_load((FOLDER / "starting-points.yaml").read_text(encoding="utf-8"))
    assert tuple(given["starts"]) == tuple(CHOICES)

    def full(curie):
        prefix, local = curie.split(":")
        return URIRef(PARTS[prefix].namespace + local)

    graphs = {p: Graph().parse(FOLDER / f"{p}.ttl") for p in PARTS}
    for name, groups in given["starts"].items():
        points = [c for group in groups.values() for c in group]
        assert 12 <= len(points) <= 22 and len(set(points)) == len(points)
        assert {c.split(":")[0] for c in points} <= set(CHOICES[name].parts)
        assert all(c in given["plain"] for c in points)
    for curie in [*given["plain"], *given["words"]]:
        assert (full(curie), RDF.type, OWL.Class) in graphs[curie.split(":")[0]], curie
    assert all(isinstance(w, str) and w == w.lower() for ws in given["words"].values() for w in ws)


def test_the_editor_gets_the_starting_points_that_the_copy_has(config):
    assert "start" not in external_data(config)
    run(config, "external", "foundation", "cco")
    data = external_data(load_config(config.root))
    assert data["start"][0][0] == "Things and people" and sum(len(x) for _, x in data["start"]) == 20
    assert "company" in data["words"][PARTS["cco"].namespace + "ont00000443"]
    assert "contract" not in data["words"].get(PARTS["bfo"].namespace + "0000031", [])  # a class below it has the word
    assert "person" not in data["words"].get(PARTS["bfo"].namespace + "0000030", [])  # there is a class Person
    assert not [i for i in data["plain"] if "industrialontologies" in i]
    # An older or newer copy without one of the classes: it isn't offered.
    path = config.root / "external/cco.ttl"
    path.write_text(path.read_text().replace("cco:ont00000995\n", "cco:gone\n", 1))
    data = external_data(load_config(config.root))
    assert sum(len(x) for _, x in data["start"]) == 19 and PARTS["cco"].namespace + "ont00000995" not in data["plain"]


def test_a_class_of_the_foundation_by_its_name(config, capsys):
    run(config, "external", "foundation", "cco")
    assert run(config, "add", "class", "--module", "fleet", "Pallet", "--subclass-of", "material artifact") == 0
    assert "rdfs:subClassOf cco:ont00000995" in (config.root / "vocab/fleet/_ontology/Pallet.ttl").read_text()
    assert run(config, "add", "class", "--module", "fleet", "Box", "--subclass-of", "Nothing such") == 2
    assert "Cannot find a class called 'Nothing such'" in capsys.readouterr().err


CCO = PARTS["cco"].namespace


@pytest.fixture
def built(config):
    run(config, "external", "foundation", "cco")
    add = lambda *a: run(config, *a, "--module", "fleet")  # noqa: E731
    assert not any([add("add", "class", "Pallet", "--subclass-of", "Material Artifact"),
                    add("add", "class", "Euro pallet", "--subclass-of", "Pallet"),
                    add("add", "property", "carried by", "--kind", "object", "--domain", "Pallet", "--range", f"{CCO}ont00000713"),
                    add("add", "class", "Stacked pallet", "--subclass-of", "Pallet",
                        "--rule", f"carriedBy some (Pallet or <{CCO}ont00000713>)", "--rule", "carriedBy some Pallet")])
    return load_config(config.root)


def _exported(config, name):
    from termloom.apps.api import load

    return Graph().parse(data=load(config.root).export(name), format="turtle")


def test_downloads_name_what_they_use_of_the_foundation(built):
    g = _exported(built, "turtle")
    artifact = URIRef(CCO + "ont00000995")
    assert str(g.value(artifact, RDFS.label)) == "Material Artifact"
    up = {str(g.value(x, RDFS.label)) for x in g.transitive_objects(URIRef(built.class_iri("EuroPallet")), RDFS.subClassOf) if isinstance(x, URIRef)}
    assert {"Pallet", "Material Artifact", "material entity", "entity"} <= up
    assert str(g.value(g.value(artifact, RDFS.isDefinedBy), OWL.versionInfo)) == "2.2"
    assert len(list(g.subjects(RDF.type, OWL.Ontology))) == 1  # two of them confuse ontology tools
    assert (URIRef(CCO + "ont00001262"), None, None) not in g  # Person: not used


def test_a_download_with_the_import_and_one_without_the_foundation(built):
    g = _exported(built, "with-import")
    assert list(g.objects(None, OWL.imports)) == [URIRef(PARTS["cco"].source)]
    assert (URIRef(CCO + "ont00000995"), None, None) not in g
    assert (URIRef(built.class_iri("Pallet")), RDFS.subClassOf, URIRef(CCO + "ont00000995")) in g

    g = _exported(built, "without-foundation")
    spaces = tuple(PARTS[p].namespace for p in ("bfo", "cco"))
    assert not [t for t in g if any(str(x).startswith(spaces) for x in t)]
    stacked = list(g.objects(URIRef(built.class_iri("StackedPallet")), RDFS.subClassOf))
    assert len(stacked) == 2  # Pallet, and the rule that is wholly the project's own
    reached = {x for s in set(g.subjects()) if isinstance(s, URIRef) for x in g.transitive_objects(s, None)}
    assert {s for s in g.subjects() if isinstance(s, BNode)} <= reached  # no half rules left behind
    assert (URIRef(built.class_iri("carriedBy")), RDFS.range, None) not in g


def test_without_a_foundation_the_downloads_are_as_they_were(config, tmp_path):
    from termloom.apps.api import load

    project = load(config.root)
    assert project.export("with-import") == project.export("without-foundation") == project.export("turtle")
    site = project.build(tmp_path / "site")
    assert not [p.name for p in (site / "downloads").iterdir() if "foundation" in p.name or "import" in p.name]


def test_split_and_tidy_leave_the_names_of_the_foundation_out(built):
    from termloom.changes.bundle import merge, split
    from termloom.changes.tidy import plan

    text = merge(built)
    assert '"Material Artifact"' in text
    same = split(built, text, dry_run=True)
    assert not (same.changed or same.added or same.removed or same.left_out or same.problems)
    said = split(built, text + f'\n<{CCO}ont00000995> <http://www.w3.org/2004/02/skos/core#note> "Ours" .\n', dry_run=True)
    assert said.left_out == ["cco:ont00000995 (skos:note)"]  # what somebody else said of it is reported
    (built.root / "vocab/fleet/again.ttl").write_text(text)
    assert not [x for left in plan(built).left.values() for x in left if "ont0" in x or "BFO_" in x]


def test_the_pages_show_the_way_up(built, tmp_path):
    from termloom.apps.api import load

    site = load(built.root).build(tmp_path / "site")
    page = (site / "o/EuroPallet.html").read_text()
    assert "All the way up" in page and "Common Core Ontologies 2.2" in page and ">material entity</a>" in page
    assert "Pallet → Material Artifact → material entity" in (site / "o/EuroPallet.md").read_text()
    assert '"Material Artifact"@en' in (site / "o/Pallet.ttl").read_text()
    assert "Turtle without Common Core Ontologies" in (site / "index.html").read_text()


@pytest.mark.parametrize("name", CHOICES)
def test_the_questions_lead_to_a_class_in_four_steps(config, name):
    run(config, "external", "foundation", name)
    data = external_data(load_config(config.root))
    given, items, ends = data["questions"], {x["i"]: x for x in data["items"]}, set()

    def follow(key, depth):
        assert depth <= 4
        q = given["questions"][key]
        assert len(q["answers"]) > 1 and q["ask"]
        if q["unsure"]:
            ends.add(q["unsure"])
        for a in q["answers"]:
            assert isinstance(a["say"], str) and isinstance(a["example"], str)  # YAML reads a bare Yes as true
            if "leave" in a:
                assert "empty" in a["leave"]
            elif "then" in a:
                follow(a["then"], depth + 1)
            else:
                ends.add(a["is"])

    follow(given["first"], 1)
    assert ends <= set(items) and ends <= set(data["plain"]) and ends <= set(given["follows"])
    assert {"role", "quality", "process"} <= {items[x]["l"] for x in ends}


def test_every_class_that_the_questions_name_is_in_the_copies():
    given = yaml.safe_load((FOLDER / "questions.yaml").read_text(encoding="utf-8"))
    graphs = {p: Graph().parse(FOLDER / f"{p}.ttl") for p in PARTS}
    named = [c for q in given["questions"].values() for x in [q.get("unsure") or [], *(a.get("is", []) for a in q["answers"])]
             for c in ([x] if isinstance(x, str) else x)] + list(given["follows"])
    points = yaml.safe_load((FOLDER / "starting-points.yaml").read_text(encoding="utf-8"))
    named += [*points["meaning"], *points["begin"]]
    for curie in named:
        prefix, local = curie.split(":")
        assert (URIRef(PARTS[prefix].namespace + local), RDF.type, OWL.Class) in graphs[prefix], curie


def test_a_contradiction_in_words_that_people_know(config):
    """One class for two different things, such as "the company or the name on the truck"."""
    run(config, "external", "foundation", "cco")
    run(config, "add", "class", "--module", "fleet", "Haulier", "--subclass-of", "Organization")
    run(config, "add", "class", "--module", "fleet", "Trade name", "--subclass-of", "Haulier", "--subclass-of", "Designative Name")
    found = [i.message for i in validate(load_project(load_config(config.root))) if i.rule == "unsatisfiable-class"]
    assert len(found) == 1 and "(what is said or written)" in found[0] and "(what is there by itself)" in found[0]
    assert "a kind of Designative Name and of Haulier, and nothing can be both" in found[0] or "a kind of Haulier and of Designative Name, and nothing can be both" in found[0]


def _property(config, *more):
    return run(config, "add", "property", "--module", "fleet", "--kind", "object", *more)


def test_relations_of_the_foundation_by_their_name(config, capsys):
    run(config, "external", "foundation", "cco")
    run(config, "add", "class", "--module", "fleet", "Loading", "--subclass-of", "Planned Act")
    assert _property(config, "loads", "--domain", "Loading", "--subproperty-of", "has participant") == 0
    assert "rdfs:subPropertyOf bfo:0000057" in (config.root / "vocab/fleet/_ontology/loads.ttl").read_text()
    assert run(config, "add", "class", "--module", "fleet", "Loaded thing", "--rule", "'participates in' some Loading") == 0
    assert "bfo:0000056" in (config.root / "vocab/fleet/_ontology/LoadedThing.ttl").read_text()
    assert _property(config, "other", "--subproperty-of", "nothing such") == 2
    assert "Cannot find a property called 'nothing such'" in capsys.readouterr().err


def test_a_relation_that_its_broader_one_makes_impossible(config):
    """Also when only the inverse of the broader relation says what it links from."""
    run(config, "external", "foundation", "cco")
    run(config, "add", "class", "--module", "fleet", "Report", "--subclass-of", "Descriptive Information Content Entity")
    assert _property(config, "reports on", "--domain", "Report", "--subproperty-of", "has participant") == 0
    assert _property(config, "made in", "--domain", "Report", "--range", "Report", "--subproperty-of", "participates in") == 0
    assert _property(config, "tells about", "--domain", "Report", "--subproperty-of", "describes") == 0
    found = {i.message.split(" (")[0]: i.message for i in validate(load_project(load_config(config.root))) if i.rule == "broader-property"}
    assert set(found) == {"reports on", "made in"}
    assert 'a kind of "has participant", which only links from a process' in found["reports on"] and "links to" in found["made in"]


def test_a_site_may_be_the_buildings(config):
    run(config, "external", "foundation", "cco")
    words = external_data(load_config(config.root))["words"]
    assert "site" in words[CCO + "ont00000192"] and "facility" not in str(words)


def test_their_class_beside_your_own_with_the_same_name(config, capsys):
    """Spacecraft is your own once you have one; cco:Spacecraft stays theirs, also in a rule and for a relation."""
    run(config, "external", "foundation", "cco")
    folder = config.root / "vocab/fleet/_ontology"
    assert run(config, "add", "class", "--module", "fleet", "Vehicle", "--subclass-of", "Vehicle") == 0
    assert run(config, "add", "class", "--module", "fleet", "Lorry", "--subclass-of", "Vehicle", "--subclass-of", "cco:Ground Vehicle",
               "--rule", "'bfo:participates in' some 'cco:Planned Act'") == 0
    text = (folder / "Lorry.ttl").read_text()
    assert ":Vehicle" in text and "cco:ont00000618" in text and "bfo:0000056" in text and "cco:ont00000228" in text and "cco:Ground" not in text
    assert run(config, "add", "class", "--module", "fleet", "Van", "--subclass-of", "cco:Vehicle") == 0
    assert "cco:ont00000713" in (folder / "Van.ttl").read_text()


def test_a_class_that_never_overlaps_with_another(config, capsys):
    run(config, "add", "class", "--module", "fleet", "Lorry")
    assert run(config, "add", "class", "--module", "fleet", "Invoice", "--disjoint-with", "Lorry") == 0
    run(config, "add", "class", "--module", "fleet", "Paid lorry", "--subclass-of", "Lorry", "--subclass-of", "Invoice")
    assert "unsatisfiable-class" in {i.rule for i in validate(load_project(load_config(config.root)))}
    assert run(config, "add", "class", "--module", "fleet", "Ferry", "--disjoint-with", "Ferry") == 2


def test_the_digest_has_the_way_up_to_the_top(config, tmp_path):
    """A data model sees that a Loading, which is a Planned Act, is an occurrent too, and may have its date."""
    from termloom.publishing.digest import make
    from termloom.publishing.site import SiteBuilder

    run(config, "external", "foundation", "cco")
    run(config, "add", "class", "--module", "fleet", "Loading", "--subclass-of", "cco:ont00000228")
    found = {e["iri"]: e for e in make(SiteBuilder(load_project(load_config(config.root)), tmp_path))["entities"]}
    at, seen = ["https://www.commoncoreontologies.org/ont00000228"], set()
    while at:
        iri = at.pop()
        assert iri in found, iri
        if iri not in seen:
            seen.add(iri)
            at += found[iri].get("superclasses", [])
    assert "http://purl.obolibrary.org/obo/BFO_0000003" in seen


def test_the_foundation_that_comes_with_termloom_when_it_is_newer(config, capsys):
    run(config, "external", "foundation", "cco")
    path = config.root / "ontology.yaml"
    path.write_text(path.read_text().replace('version: "2.2"', 'version: "2.1"'))
    capsys.readouterr()
    run(config, "external", "foundation", "cco")
    assert "termloom external update cco --dry-run" in capsys.readouterr().out
    assert run(config, "external", "update", "cco", "--yes") == 0
    assert 'version: "2.2"' in path.read_text() and "2.1 → 2.2" in capsys.readouterr().out
    path.write_text(path.read_text().replace('version: "2.2"', 'version: "3.0"'))  # never back unasked
    assert run(config, "external", "update", "cco", "--yes") == 0
    assert 'version: "3.0"' in path.read_text() and "nothing newer" in capsys.readouterr().out
