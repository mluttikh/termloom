"""Hand-written files with several terms: tools must find terms in them, and `tidy` puts them in the
standard structure (one home file per resource) when asked."""

import subprocess

import pytest
from rdflib import Graph, URIRef
from rdflib.compare import isomorphic
from rdflib.namespace import OWL, RDF, SKOS

from termloom.apps.cli import main
from termloom.changes.authoring import ConceptSpec, add_concept, import_csv
from termloom.changes.tidy import apply, plan
from termloom.files.config import load_config
from termloom.files.layout import relayout
from termloom.files.names import AuthoringError
from termloom.files.project import load_project
from termloom.services.validate import validate

T = "https://example.org/test/"
FLEET = "vocab/fleet"


def combine(root, names, into, extra=""):
    """Replace the term files `names` by one hand-written file `into`."""
    texts = []
    for n in names:
        p = root / FLEET / f"{n}.ttl"
        texts.append(p.read_text())
        p.unlink()
    (root / FLEET / into).write_text("\n".join(texts) + extra)


def files(root):
    return sorted(p.relative_to(root / FLEET).as_posix() for p in (root / FLEET).rglob("*.ttl"))


def git(root, *args):
    return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, check=True).stdout


def commit_all(root):
    git(root, "init", "-q")
    git(root, "add", "-A")
    git(root, "-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-qm", "start")


def everything(config):
    return load_project(config).data


# -- tidy -----------------------------------------------------------------------------------------

def test_a_file_with_several_terms_is_split_into_term_files(config):
    root = config.root
    before = everything(config)
    combine(root, ["truck", "van"], "vehicles.ttl")
    assert {i.rule for i in validate(load_project(config))} <= {"missing-translation"}  # free structure is valid

    p = plan(config)
    assert [x.relative_to(root).as_posix() for x in p.added] == [f"{FLEET}/truck.ttl", f"{FLEET}/van.ttl"]
    assert [x.relative_to(root).as_posix() for x in p.deleted] == [f"{FLEET}/vehicles.ttl"]
    apply(config, p)
    assert files(root) == ["_scheme.ttl", "driver.ttl", "truck.ttl", "van.ttl", "vehicle.ttl"]
    assert isomorphic(everything(config), before)  # nothing is lost or added
    assert plan(config).empty


def test_the_file_named_after_one_of_its_terms_keeps_that_term(config):
    root = config.root
    combine(root, ["truck", "van"], "truck.ttl")
    p = plan(config)
    assert [x.name for x in p.changed] == ["truck.ttl"] and [x.name for x in p.added] == ["van.ttl"]
    assert not p.deleted and not p.moves


def test_a_misnamed_single_term_file_is_moved_with_its_history(config):
    root = config.root
    (root / FLEET / "truck.ttl").rename(root / FLEET / "lorry.ttl")
    commit_all(root)
    p = plan(config)
    assert [(m.source.name, m.target.name) for m in p.moves] == [("lorry.ttl", "truck.ttl")]
    assert not p.writes and not p.deleted
    apply(config, p)
    assert f"R  {FLEET}/lorry.ttl -> {FLEET}/truck.ttl" in git(root, "status", "--porcelain").splitlines()


def test_terms_follow_the_modules_layout(config):
    combine(config.root, ["truck", "van"], "vehicles.ttl")
    relayout(config, "fleet", "by-letter")
    assert "vehicles.ttl" in files(config.root)  # layout leaves files with several terms alone
    cfg = load_config(config.root)
    apply(cfg, plan(cfg))
    assert files(cfg.root) == ["_scheme.ttl", "d/driver.ttl", "t/truck.ttl", "v/van.ttl", "v/vehicle.ttl"]


def test_narrower_links_and_a_scheme_in_a_term_file_go_where_termloom_keeps_them(config):
    root = config.root
    (root / FLEET / "extra.ttl").write_text(
        f"@prefix skos: <{SKOS}> .\n@prefix t: <{T}> .\n"
        "t:vehicle skos:narrower t:driver .\n"
        't:fleet skos:definition "Everything that moves goods."@en .\n')
    p = plan(config)
    assert any("narrower" in c for c in p.converted)
    apply(config, p)
    assert "extra.ttl" not in files(root)
    driver = Graph().parse(root / FLEET / "driver.ttl")
    assert (URIRef(T + "driver"), SKOS.broader, URIRef(T + "vehicle")) in driver
    scheme = Graph().parse(root / FLEET / "_scheme.ttl")
    assert (URIRef(T + "fleet"), SKOS.definition, None) in scheme


def test_a_term_described_in_two_files_is_brought_together(config):
    root = config.root
    (root / FLEET / "notes.ttl").write_text(
        f"@prefix skos: <{SKOS}> .\n@prefix t: <{T}> .\n"
        't:truck skos:editorialNote "Check the Dutch name."@en .\n')
    assert "split-definition" in {i.rule for i in validate(load_project(config))}
    apply(config, plan(config))
    assert "notes.ttl" not in files(root)
    assert {i.rule for i in validate(load_project(config))} <= {"missing-translation"}


def test_what_has_no_home_stays_where_it_is_and_is_reported(config):
    """A class under base_iri but outside the ontology's namespace has no home."""
    root = config.root
    combine(root, ["truck", "van"], "vehicles.ttl",
            extra=f"\n@prefix owl: <{OWL}> .\n<{T}Vehicle> a owl:Class .\n")
    p = plan(config)
    left = p.left[root / FLEET / "vehicles.ttl"]
    assert len(left) == 1 and "outside the ontology's namespace" in left[0]
    apply(config, p)
    rest = Graph().parse(root / FLEET / "vehicles.ttl")
    assert set(rest) == {(URIRef(T + "Vehicle"), RDF.type, OWL.Class)}


def test_blank_nodes_go_with_their_term(config):
    root = config.root
    combine(root, ["truck", "van"], "vehicles.ttl",
            extra=f'\n@prefix schema: <https://schema.org/> .\n<{T}truck> schema:citation [ schema:name "Fleet manual" ] .\n')
    apply(config, plan(config))
    truck = (root / FLEET / "truck.ttl").read_text()
    assert "Fleet manual" in truck and "Fleet manual" not in (root / FLEET / "van.ttl").read_text()


def test_only_the_selected_modules_are_tidied(config):
    from termloom.changes.authoring import add_module_to_config

    root = config.root
    combine(root, ["truck", "van"], "vehicles.ttl")
    add_module_to_config(config, "people", "People", "vocabulary", "")
    cfg = load_config(root)
    p = plan(cfg, ["people"])
    assert p.empty
    assert "its module wasn't selected" in p.left[root / FLEET / "vehicles.ttl"][0]
    assert [x.name for x in plan(cfg, ["fleet"]).added] == ["truck.ttl", "van.ttl"]


def test_a_term_outside_its_module_folder_is_moved_into_it(config):
    root = config.root
    (root / FLEET / "driver.ttl").rename(root / "vocab" / "misc.ttl")
    p = plan(config)
    assert [(m.source.relative_to(root).as_posix(), m.target.relative_to(root).as_posix()) for m in p.moves] == [
        ("vocab/misc.ttl", f"{FLEET}/driver.ttl")]


def test_conflicts_change_nothing(config):
    root = config.root
    (root / FLEET / "bad.ttl").write_text("this is not turtle")
    p = plan(config)
    assert p.problems and "can't be read" in p.problems[0]
    assert main(["-C", str(root), "check", "--only", "tidy", "--fix"]) == 1
    assert (root / FLEET / "bad.ttl").exists()


def test_check_fails_until_the_files_are_tidy(config, capsys):
    combine(config.root, ["truck", "van"], "vehicles.ttl")
    assert main(["-C", str(config.root), "check", "--only", "tidy"]) == 1
    assert "[vocab/fleet/vehicles.ttl]" in capsys.readouterr().out
    assert main(["-C", str(config.root), "check", "--only", "tidy", "--fix", "--dry-run"]) == 0
    assert (config.root / FLEET / "vehicles.ttl").exists()
    assert main(["-C", str(config.root), "check", "--only", "tidy", "--fix"]) == 0
    assert main(["-C", str(config.root), "check", "--only", "tidy"]) == 0


# -- tools find terms in any file -------------------------------------------------------------------

def test_add_refuses_a_term_that_is_already_in_another_file(config):
    combine(config.root, ["truck", "van"], "vehicles.ttl")
    with pytest.raises(AuthoringError, match="already exists, in vocab/fleet/vehicles.ttl"):
        add_concept(config, ConceptSpec(label="Truck", module="fleet", definition="x"))
    with pytest.raises(AuthoringError, match="already exists, in vocab/fleet/vehicles.ttl"):
        add_concept(config, ConceptSpec(label="Truck", module="fleet", definition="x"), overwrite=True)
    assert not (config.root / FLEET / "truck.ttl").exists()


def test_add_never_overwrites_a_file_with_other_terms(config):
    combine(config.root, ["truck", "van"], "vehicles.ttl")
    for overwrite in (False, True):
        with pytest.raises(AuthoringError, match="vehicles.ttl already exists and holds other terms"):
            add_concept(config, ConceptSpec(label="Vehicles", module="fleet", definition="x"), overwrite=overwrite)


def test_ids_starting_with_an_underscore_are_reserved(config):
    with pytest.raises(AuthoringError, match="reserved for module files"):
        add_concept(config, ConceptSpec(label="Scheme", id="_scheme", module="fleet", definition="x"))


def test_import_skips_terms_in_other_files_and_refuses_to_overwrite_them(config, tmp_path):
    root = config.root
    combine(root, ["truck", "van"], "vehicles.ttl")
    csv = tmp_path / "more.csv"
    csv.write_text("id,module,label,definition\ntruck,fleet,Truck,Changed.\ntrailer,fleet,Trailer,A vehicle without an engine.\n")
    written = import_csv(config, csv)
    assert [p.name for p in written] == ["trailer.ttl"]
    assert not (root / FLEET / "truck.ttl").exists()
    with pytest.raises(AuthoringError, match="Nothing was imported"):
        import_csv(config, csv, overwrite=True)


def test_a_blank_node_shared_by_two_terms_is_a_conflict(config):
    root = config.root
    combine(root, ["truck", "van"], "vehicles.ttl",
            extra=f'\n@prefix schema: <https://schema.org/> .\n<{T}truck> schema:citation _:m .\n'
                  f'<{T}van> schema:citation _:m .\n_:m schema:name "Fleet manual" .\n')
    p = plan(config)
    assert p.problems and "a blank node is shared by t:truck, t:van" in p.problems[0]


def test_two_terms_whose_files_would_differ_only_in_case_are_a_conflict(config):
    root = config.root
    (root / FLEET / "more.ttl").write_text(
        (root / FLEET / "truck.ttl").read_text().replace("t:truck", "t:Truck").replace('"Truck"@en', '"TRUCK"@en'))
    p = plan(config)
    assert p.problems and "differ only in upper/lower case" in p.problems[0]


def test_in_git_the_whole_change_is_staged(config):
    root = config.root
    combine(root, ["truck", "van"], "truck.ttl")
    commit_all(root)
    apply(config, plan(config))
    status = git(root, "status", "--porcelain").splitlines()
    assert f"M  {FLEET}/truck.ttl" in status and f"A  {FLEET}/van.ttl" in status


def test_module_level_files_and_folders_are_reserved(config):
    """_scheme.ttl now; _ontology.ttl and _ontology/ for OWL later. tidy and layout leave them alone."""
    root = config.root
    (root / FLEET / "_ontology").mkdir()
    (root / FLEET / "_ontology" / "Vehicle.ttl").write_text(
        f"@prefix owl: <{OWL}> .\n<{T}ontology/Vehicle> a owl:Class .\n")
    (root / FLEET / "_ontology.ttl").write_text(f"@prefix owl: <{OWL}> .\n<{T}ontology> a owl:Ontology .\n")
    p = plan(config)
    assert p.empty and not p.left
    assert not relayout(config, "fleet", "by-letter", dry_run=True)[-1].source.name.startswith("_")
    with pytest.raises(AuthoringError, match="may only contain letters"):
        add_concept(config, ConceptSpec(label="Pallet", id="ontology/Pallet", module="fleet", definition="x"))


def test_a_term_in_a_module_level_folder_is_moved_out(config):
    root = config.root
    (root / FLEET / "_ontology").mkdir()
    (root / FLEET / "truck.ttl").rename(root / FLEET / "_ontology" / "truck.ttl")
    assert [m.target.name for m in plan(config).moves] == ["truck.ttl"]


ONTO = f"""@prefix owl: <{OWL}> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix t: <{T}> .
@prefix to: <{T}ontology/> .
"""


def test_classes_and_properties_go_to_the_modules_ontology_folder(config):
    root = config.root
    (root / FLEET / "model.ttl").write_text(ONTO + """
to:Vehicle a owl:Class ; rdfs:label "Vehicle"@en ; rdfs:isDefinedBy t:fleet .
to:Truck a owl:Class ; rdfs:label "Truck"@en ; rdfs:isDefinedBy t:fleet ;
    rdfs:subClassOf to:Vehicle, [ a owl:Restriction ; owl:onProperty to:hasDriver ; owl:someValuesFrom to:Vehicle ] .
to:hasDriver a owl:ObjectProperty ; rdfs:label "has driver"@en ; rdfs:isDefinedBy t:fleet .
[] a owl:AllDisjointClasses ; owl:members ( to:Vehicle to:Truck ) .
to:Orphan a owl:Class ; rdfs:label "Orphan"@en .
""")
    p = plan(config)
    apply(config, p)
    assert files(root) == ["_ontology.ttl", "_ontology/Truck.ttl", "_ontology/Vehicle.ttl", "_ontology/hasDriver.ttl",
                           "_scheme.ttl", "driver.ttl", "model.ttl", "truck.ttl", "van.ttl", "vehicle.ttl"]
    assert "owl:someValuesFrom" in (root / FLEET / "_ontology/Truck.ttl").read_text()  # the restriction goes along
    assert "AllDisjointClasses" in (root / FLEET / "_ontology.ttl").read_text()
    rest = (root / FLEET / "model.ttl").read_text()
    assert "Orphan" in rest and "Truck" not in rest  # no module: stays, and is reported
    assert "no module (rdfs:isDefinedBy)" in p.left[root / FLEET / "model.ttl"][0]
    assert plan(load_config(root)).empty


def test_a_term_with_the_identifier_of_a_module(config):
    """One warning that names the cause, and not those that follow from it, such as two definitions for one thing."""
    root = config.root
    (root / FLEET / "fleet.ttl").write_text(
        "@prefix adms: <http://www.w3.org/ns/adms#> .\n"
        f"@prefix skos: <{SKOS}> .\n@prefix t: <{T}> .\n"
        't:fleet a skos:Concept ; adms:status <http://purl.org/adms/status/UnderDevelopment> ; skos:prefLabel "Fleet"@en ; skos:definition "The fleet of one carrier."@en ; skos:inScheme t:fleet .\n'
        't:fleet skos:definition "Everything that moves goods."@en .\n')
    found = [i for i in validate(load_project(config)) if "Fleet" in i.message or "fleet)" in i.message]
    assert [i.rule for i in found if i.rule in ("module-identifier", "shape", "circular-definition", "split-definition")] == ["module-identifier"]
    (message,) = [i.message for i in found if i.rule == "module-identifier"]
    assert "the same identifier as the module" in message and "vocab/fleet/fleet.ttl" in message


def test_no_term_gets_the_identifier_of_a_module(config, tmp_path):
    sheet = tmp_path / "words.csv"
    sheet.write_text("module,label,definition\nfleet,Fleet,All trucks of one carrier.\nfleet,Trailer,What a truck pulls.\n")
    with pytest.raises(AuthoringError, match="There is a module 'fleet'.*'fleet-term'"):
        import_csv(config, sheet)
    assert "trailer.ttl" not in files(config.root) and "fleet.ttl" not in files(config.root)


def test_related_siblings_that_say_the_difference_get_no_hint(config):
    """One of the two scope notes that names the other term is enough."""
    root = config.root
    for i, (cid, note) in enumerate([("wagon", ""), ("lorry", 'skos:scopeNote "Smaller ones are a wagon."@en ;')]):
        (root / FLEET / f"{cid}.ttl").write_text(
            f"@prefix skos: <{SKOS}> .\n@prefix t: <{T}> .\n"
            f't:{cid} a skos:Concept ; skos:prefLabel "{cid.title()}"@en ; skos:definition "Moves goods, number {i}."@en ; {note}\n'
            f"  skos:broader t:vehicle ; skos:related t:{['lorry', 'wagon'][i]} ; skos:inScheme t:fleet .\n")
    hint = lambda: [i for i in validate(load_project(config)) if i.rule == "related-siblings"]  # noqa: E731
    assert not hint()
    path = root / FLEET / "lorry.ttl"
    path.write_text(path.read_text().replace("are a wagon", "are something else"))
    assert len(hint()) == 1
