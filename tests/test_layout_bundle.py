"""Sub-folders for large modules, and the merge/split round trip for single-file ontology tools."""

import subprocess

import pytest
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import OWL, RDF, RDFS, SKOS

from termloom.apps.cli import main
from termloom.changes.authoring import ConceptSpec, add_concept
from termloom.changes.bundle import BundleError, check_output, merge, split
from termloom.files.config import load_config
from termloom.files.layout import relayout
from termloom.files.project import load_project
from termloom.files.turtle import parse_turtle
from termloom.model.ontology import add_class
from termloom.services.validate import validate

T = "https://example.org/test/"
TO = T + "ontology/"


def files(root, module="fleet"):
    return sorted(p.relative_to(root / "vocab" / module).as_posix() for p in (root / "vocab" / module).rglob("*.ttl"))


def rules(config):
    return {i.rule for i in validate(load_project(config))}


# -- layout -------------------------------------------------------------------------------------

def test_by_letter_puts_files_in_sub_folders_and_back(config):
    root = config.root
    subprocess.run(["git", "init", "-q"], cwd=root)
    subprocess.run(["git", "add", "-A"], cwd=root)
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-qm", "start"], cwd=root)
    moves = relayout(config, "fleet", "by-letter")
    assert len(moves) == 4
    assert files(root) == ["_scheme.ttl", "d/driver.ttl", "t/truck.ttl", "v/van.ttl", "v/vehicle.ttl"]
    assert "    layout: by-letter" in (root / "ontology.yaml").read_text()
    # git mv keeps each term's history
    status = subprocess.run(["git", "status", "--porcelain"], cwd=root, capture_output=True, text=True).stdout
    assert "R  vocab/fleet/truck.ttl -> vocab/fleet/t/truck.ttl" in status.splitlines()

    cfg = load_config(root)
    assert cfg.module("fleet").layout == "by-letter"
    assert "file-location" not in rules(cfg) and "case-clash" not in rules(cfg)
    assert add_concept(cfg, ConceptSpec(label="Bus", module="fleet", definition="A large vehicle for passengers.",
                                         broader=["vehicle"])) == root / "vocab/fleet/b/bus.ttl"
    assert load_project(cfg).label(URIRef(T + "bus")) == "Bus"

    relayout(cfg, "fleet", "flat")
    assert files(root) == ["_scheme.ttl", "bus.ttl", "driver.ttl", "truck.ttl", "van.ttl", "vehicle.ttl"]
    assert "layout:" not in (root / "ontology.yaml").read_text()


def test_a_file_in_the_wrong_place_is_reported(config):
    (config.root / "vocab/fleet/x").mkdir()
    (config.root / "vocab/fleet/truck.ttl").rename(config.root / "vocab/fleet/x/truck.ttl")
    issues = [i for i in validate(load_project(config)) if i.rule == "file-location"]
    assert len(issues) == 1 and "belongs in vocab/fleet/truck.ttl" in issues[0].message
    assert main(["--project", str(config.root), "layout", "fleet", "flat"]) == 0
    assert (config.root / "vocab/fleet/truck.ttl").exists() and not (config.root / "vocab/fleet/x").exists()


def test_crowded_folders_warn_then_fail(config, monkeypatch):
    import termloom.files.layout as layout

    monkeypatch.setattr(layout, "WARN_AT", 3)
    issues = [i for i in validate(load_project(config)) if i.rule == "crowded-folder"]
    assert len(issues) == 1 and issues[0].severity == "warning"
    assert "termloom layout fleet by-letter" in issues[0].message
    monkeypatch.setattr(layout, "GITHUB_FOLDER_LIMIT", 4)
    issues = [i for i in validate(load_project(config)) if i.rule == "crowded-folder"]
    assert issues[0].severity == "error"


def test_unknown_layout_is_refused(project_dir):
    cfg = project_dir / "ontology.yaml"
    cfg.write_text(cfg.read_text().replace("    path: vocab/fleet", "    path: vocab/fleet\n    layout: alphabetical"))
    with pytest.raises(Exception, match="unknown layout 'alphabetical'"):
        load_config(project_dir)


def test_editor_and_python_agree_on_file_places(config):
    m = config.module("fleet")
    m.layout = "by-letter"
    assert m.term_file("Pallet") == "vocab/fleet/p/Pallet.ttl"
    assert m.term_file("9-tonner") == "vocab/fleet/9/9-tonner.ttl"
    assert m.term_file("_draft") == "vocab/fleet/_/_draft.ttl"


# -- merge / split -------------------------------------------------------------------------------

def test_merge_then_split_without_changes_changes_nothing(config, tmp_path):
    before = {p: p.read_text() for p in (config.root / "vocab").rglob("*.ttl")}
    text = merge(config)
    g = parse_turtle(text)
    assert (URIRef(T + "truck"), SKOS.broader, URIRef(T + "vehicle")) in g
    assert not list(g.triples((None, SKOS.narrower, None)))  # only what is stored, nothing derived
    r = split(config, text)
    assert (r.changed, r.added, r.removed, r.problems) == ([], [], [], [])
    assert before == {p: p.read_text() for p in (config.root / "vocab").rglob("*.ttl")}


def protege_like(text):
    """Re-save the way an ontology tool might: other prefixes and order, an ontology header,
    owl:NamedIndividual types, declarations of SKOS's terms, narrower links."""
    g = parse_turtle(text)
    g.bind("fl", T, override=True)
    onto = URIRef("http://example.org/onto")
    g.add((onto, RDF.type, OWL.Ontology))
    for c in set(g.subjects(RDF.type, SKOS.Concept)):
        g.add((c, RDF.type, OWL.NamedIndividual))
    g.add((SKOS.prefLabel, RDF.type, OWL.AnnotationProperty))
    return g


def test_split_takes_back_edits_from_a_tool(config, tmp_path):
    g = protege_like(merge(config))
    truck = URIRef(T + "truck")
    from rdflib import Literal

    g.set((truck, SKOS.definition, Literal("A heavy motor vehicle for transporting goods.", lang="en")))
    lorry = URIRef(T + "articulated-lorry")  # a new term, added as a narrower term of truck
    g.add((lorry, RDF.type, SKOS.Concept))
    g.add((lorry, SKOS.prefLabel, Literal("Articulated lorry", lang="en")))
    g.add((lorry, SKOS.definition, Literal("A truck made of a tractor unit and a trailer.", lang="en")))
    g.add((lorry, SKOS.inScheme, URIRef(T + "fleet")))
    g.add((truck, SKOS.narrower, lorry))
    r = split(config, g.serialize(format="turtle"))
    assert r.problems == []
    def rel(ps):
        return [p.relative_to(config.root).as_posix() for p in ps]

    assert rel(r.changed) == ["vocab/fleet/truck.ttl"]
    assert rel(r.added) == ["vocab/fleet/articulated-lorry.ttl"]
    assert any("owl:NamedIndividual" in x for x in r.ignored) and any("ontology header" in x for x in r.ignored)
    new = (config.root / "vocab/fleet/articulated-lorry.ttl").read_text()
    assert "skos:broader t:truck" in new and "narrower" not in (config.root / "vocab/fleet/truck.ttl").read_text()
    assert "NamedIndividual" not in new
    assert main(["--project", str(config.root), "fmt", "--check"]) == 0
    assert {"case-clash", "file-location"}.isdisjoint(rules(config))


def test_split_writes_nothing_when_something_cant_be_placed(config):
    from rdflib import Literal

    g = parse_turtle(merge(config))
    g.set((URIRef(T + "truck"), SKOS.definition, Literal("Changed.", lang="en")))
    g.add((URIRef(T + "orphan"), RDF.type, SKOS.Concept))  # no scheme
    g.add((URIRef(T + "Van"), RDF.type, SKOS.Concept))  # differs from van only in case
    g.add((URIRef(T + "Van"), SKOS.inScheme, URIRef(T + "fleet")))
    before = (config.root / "vocab/fleet/truck.ttl").read_text()
    r = split(config, g.serialize(format="turtle"))
    assert any("orphan" in p and "skos:inScheme" in p for p in r.problems)
    assert any("'Van' differs from 'van'" in p for p in r.problems)
    assert (config.root / "vocab/fleet/truck.ttl").read_text() == before


def test_removed_terms_are_kept_unless_deletion_is_allowed(config):
    g = parse_turtle(merge(config))
    g.remove((URIRef(T + "driver"), None, None))
    g.remove((None, None, URIRef(T + "driver")))
    text = g.serialize(format="turtle")
    r = split(config, text)
    assert [p.name for p in r.removed] == ["driver.ttl"] and (config.root / "vocab/fleet/driver.ttl").exists()
    split(config, text, allow_delete=True)
    assert not (config.root / "vocab/fleet/driver.ttl").exists()


def test_merge_of_one_module_only_touches_that_module(config):
    from termloom.changes.authoring import add_module_to_config

    add_module_to_config(config, "places", "Places", "vocabulary", "")
    cfg = load_config(config.root)
    add_concept(cfg, ConceptSpec(label="Depot", module="places", definition="A place where vehicles are kept."))
    text = merge(cfg, ["fleet"])
    assert "depot" not in text
    r = split(cfg, text, ["fleet"])
    assert (r.changed, r.removed, r.problems) == ([], [], [])
    assert (cfg.root / "vocab/places/depot.ttl").exists()


def test_merged_file_must_not_land_inside_the_vocabulary(config, tmp_path):
    with pytest.raises(BundleError, match="outside the project"):
        check_output(config, config.root / "all.ttl")
    check_output(config, config.root / "dist" / "edit" / "t.ttl")
    check_output(config, tmp_path.parent / "elsewhere.ttl")


def test_merge_and_split_commands(config, tmp_path_factory, capsys):
    out = tmp_path_factory.mktemp("elsewhere") / "all.ttl"
    assert main(["--project", str(config.root), "merge", "-o", str(out)]) == 0
    out.write_text(out.read_text().replace("A large motor vehicle", "A big motor vehicle"))
    assert main(["--project", str(config.root), "split", str(out), "--dry-run"]) == 0
    assert "Would change: vocab/fleet/truck.ttl" in capsys.readouterr().out
    assert "A large motor vehicle" in (config.root / "vocab/fleet/truck.ttl").read_text()
    assert main(["--project", str(config.root), "split", str(out)]) == 0
    assert "Changed: vocab/fleet/truck.ttl" in capsys.readouterr().out
    assert main(["--project", str(config.root), "merge", "-o", str(config.root / "all.ttl")]) == 2


def test_split_reads_rdf_xml_as_protege_saves_it(config, tmp_path_factory):
    from rdflib import Literal

    g = protege_like(merge(config))
    g.set((URIRef(T + "van"), SKOS.definition, Literal("A small motor vehicle for goods and tools.", lang="en")))
    out = tmp_path_factory.mktemp("protege") / "fleet.owl"
    out.write_text(g.serialize(format="xml"))
    assert main(["--project", str(config.root), "split", str(out)]) == 0
    assert "goods and tools" in (config.root / "vocab/fleet/van.ttl").read_text()
    assert main(["--project", str(config.root), "fmt", "--check"]) == 0
    owlxml = out.with_name("x.owl")
    owlxml.write_text('<?xml version="1.0"?>\n<Ontology xmlns="http://www.w3.org/2002/07/owl#"/>')
    assert main(["--project", str(config.root), "split", str(owlxml)]) == 2


def test_many_misplaced_files_give_one_warning_with_both_fixes(config):
    relayout(config, "fleet", "by-letter")
    cfg = config.root / "ontology.yaml"
    cfg.write_text(cfg.read_text().replace("    layout: by-letter\n", ""))  # setting reverted, files not
    issues = [i for i in validate(load_project(load_config(config.root))) if i.rule == "file-location"]
    assert len(issues) == 1
    assert "4 files of module 'fleet'" in issues[0].message
    assert "'termloom layout fleet by-letter' if the module should use that layout" in issues[0].message


def test_split_says_what_it_leaves_out_about_names_of_others(config, tmp_path, capsys):
    from termloom.apps.cli import main

    path = tmp_path / "edited.ttl"
    path.write_text(merge(config) + """
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix prov: <http://www.w3.org/ns/prov#> .
prov:Entity a owl:Class .
prov:Agent a owl:Class ; rdfs:comment "Somebody."@en ;
    rdfs:subClassOf [ a owl:Restriction ; owl:onProperty prov:knows ; owl:allValuesFrom [ owl:unionOf ( prov:Agent prov:Entity ) ] ] .
<http://example.org/onto> a owl:Ontology ; rdfs:seeAlso [ rdfs:label "a maker" ] .
""")
    r = split(config, parse_turtle(path.read_text()))
    # The whole rule is left out, not only its class; and a header with a blank node doesn't stop it.
    assert (r.problems, r.changed, r.added) == ([], [], [])
    assert r.left_out == ["prov:Agent (rdfs:comment, rdfs:subClassOf)"]
    assert any("the declaration of http://www.w3.org/ns/prov#Entity" in x for x in r.ignored)
    assert main(["-C", str(config.root), "split", str(path)]) == 0
    out = capsys.readouterr().out
    assert "belong to others and no file here describes them:\n  - prov:Agent (rdfs:comment, rdfs:subClassOf)" in out


def test_split_keeps_a_blank_node_that_something_of_ours_uses_too(config):
    from termloom.changes.bundle import _drop

    g = parse_turtle("""@prefix e: <http://example.org/> .
e:theirs e:says _:shared, [ e:a _:shared ; e:b _:gone ] . _:gone e:c 1 . e:ours e:says _:shared . _:shared e:d [ e:e 2 ] .""")
    _drop(g, [URIRef("http://example.org/theirs")])
    assert sorted(p.rsplit("/", 1)[1] for p in g.predicates()) == ["d", "e", "says"]


def test_no_advice_to_sort_classes_by_letter(config, monkeypatch):
    import termloom.files.layout as layout

    add_class(config, "fleet", "Vehicle")
    add_class(config, "fleet", "Truck")
    monkeypatch.setattr(layout, "WARN_AT", 2)
    said = {i.file: i.message for i in validate(load_project(config)) if i.rule == "crowded-folder"}
    assert "by-letter" in said["vocab/fleet"]
    assert "by-letter" not in said["vocab/fleet/_ontology"] and "Split the module" in said["vocab/fleet/_ontology"]


def test_a_file_that_says_the_same_is_left_alone(config):
    """Protégé writes the parts of a division in another order, and says on the other class that two never overlap."""
    from rdflib.collection import Collection

    for name in ("Road", "Rail", "Sea"):
        add_class(config, "fleet", name)
    add_class(config, "fleet", "Transport", divided_into=["Road, Rail, Sea"])
    add_class(config, "fleet", "Crew", defined_as=["Road or Rail"])
    folder = config.root / "vocab/fleet/_ontology"
    crew = folder / "Crew.ttl"
    crew.write_text(crew.read_text().replace("    rdfs:isDefinedBy", "    owl:disjointWith to:Sea ;\n    rdfs:isDefinedBy"))
    files = {p: p.read_text() for p in folder.iterdir()}

    def turned() -> Graph:
        g = parse_turtle(merge(config))
        for p in (OWL.disjointUnionOf, OWL.unionOf):
            for _, head in list(g.subject_objects(p)):
                items = list(Collection(g, head))
                c = Collection(g, head)
                for i, x in enumerate(reversed(items)):
                    c[i] = x
        g.remove((URIRef(TO + "Crew"), OWL.disjointWith, URIRef(TO + "Sea")))
        g.add((URIRef(TO + "Sea"), OWL.disjointWith, URIRef(TO + "Crew")))
        return g

    r = split(config, turned())
    assert (r.problems, r.changed, r.added) == ([], [], [])
    # A real change: only what changed is another line.
    g = turned()
    g.add((URIRef(TO + "Transport"), RDFS.comment, Literal("Every way to move goods.", lang="en")))
    r = split(config, g)
    assert [p.name for p in r.changed] == ["Transport.ttl"]
    new = (folder / "Transport.ttl").read_text().splitlines()
    assert [x for x in new if x not in files[folder / "Transport.ttl"].splitlines()] == ['    rdfs:comment "Every way to move goods."@en ;']
    # Another part in the division is a change, not another order.
    g = turned()
    head = next(g.objects(URIRef(TO + "Transport"), OWL.disjointUnionOf))
    Collection(g, head).append(URIRef(TO + "Crew"))
    assert [p.name for p in split(config, g).changed] == ["Transport.ttl"]


def test_what_the_tool_added_is_one_line(config, tmp_path, capsys):
    add_class(config, "fleet", "Vehicle")
    g = parse_turtle(merge(config))
    for x in ("Entity", "Agent"):
        g.add((URIRef("http://www.w3.org/ns/prov#" + x), RDF.type, OWL.Class))
    out = tmp_path / "edited.ttl"
    out.write_text(g.serialize(format="turtle"))
    assert main(["--project", str(config.root), "split", str(out)]) == 0
    said = capsys.readouterr().out.splitlines()
    assert said == ["Ignored what the editing tool added: the ontology header https://example.org/test/ontology "
                    "and 2 declarations of names of others.", "No changes."]
