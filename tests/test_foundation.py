"""The project's foundation (files/foundation.py): a top-level ontology to build on, as a choice."""

import pytest
from rdflib import OWL, RDF, RDFS, SKOS, Graph, URIRef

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
    assert run(config, "foundation") == 0
    assert "has no foundation" in capsys.readouterr().out and (config.root / "ontology.yaml").read_text() == before
    assert run(config, "foundation", "cco") == 0
    cfg = load_config(config.root)
    assert cfg.foundation == "cco" and [(e.prefix, e.version) for e in cfg.external] == [("bfo", "2020"), ("cco", "2.2")]
    assert (config.root / "external/cco.ttl").read_bytes() == (FOLDER / "cco.ttl").read_bytes()
    assert not [i for i in validate(load_project(cfg)) if i.rule in ("foundation", "syntax")]
    names = {x["l"] for x in external_data(cfg)["items"]}
    assert {"Material Artifact", "Planned Act", "process", "role"} <= names
    # Again: nothing changes.
    text = (config.root / "ontology.yaml").read_text()
    assert run(config, "foundation", "cco") == 0 and (config.root / "ontology.yaml").read_text() == text
    # Another one keeps what both have.
    assert run(config, "foundation", "iof") == 0
    assert [e.prefix for e in load_config(config.root).external] == ["bfo", "iof"] and not (config.root / "external/cco.ttl").exists()
    assert run(config, "foundation", "none") == 0
    cfg = load_config(config.root)
    assert not cfg.foundation and not cfg.external and "foundation" not in (config.root / "ontology.yaml").read_text()


def test_a_foundation_in_use_stays(config, capsys):
    run(config, "foundation", "cco")
    assert run(config, "add-class", "--module", "fleet", "--label", "Pallet", "--subclass-of", "cco:ont00000995") == 0
    text = (config.root / "ontology.yaml").read_text()
    for name in ("none", "iof", "bfo"):
        capsys.readouterr()
        assert run(config, "foundation", name) == 2
        assert "Common Core Ontologies is in use, in vocab/fleet/_ontology/Pallet.ttl" in capsys.readouterr().err
    assert run(config, "external", "remove", "bfo") == 2  # nor a part of it by itself
    assert (config.root / "ontology.yaml").read_text() == text and (config.root / "external/bfo.ttl").is_file()


def test_a_contradiction_with_the_foundation_is_found(config):
    run(config, "foundation", "cco")
    run(config, "add-class", "--module", "fleet", "--label", "Load", "--subclass-of", "cco:ont00000995", "--subclass-of", "cco:ont00000228")
    found = [i.message for i in validate(load_project(load_config(config.root))) if i.rule == "unsatisfiable-class"]
    assert len(found) == 1 and "Load" in found[0]


def test_only_the_setting_is_not_enough(config):
    path = config.root / "ontology.yaml"
    path.write_text(path.read_text() + "\nfoundation: iof\n")
    [issue] = [i for i in validate(load_project(load_config(config.root))) if i.rule == "foundation"]
    assert issue.severity == "warning" and "Run 'termloom foundation iof'." in issue.message
    assert run(config, "foundation", "iof") == 0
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
