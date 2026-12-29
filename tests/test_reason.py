"""termloom check --only reasoner: ROBOT's explanations in sentences. tests/reasoner/*.md are real ROBOT 1.9 output."""

import os
import re
import shutil
import stat
import sys
from pathlib import Path

import pytest

from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.services.reason import ReasonError, parse_explanations, reason, reasoner_input, robot_command, sentence

HERE = Path(__file__).parent
DEMO = HERE.parent / "examples" / "acme-logistics"


def said(name: str) -> list[list[str]]:
    return [[sentence(a) for a in e.axioms] for e in parse_explanations((HERE / "reasoner" / name).read_text())]


def test_explanations_of_classes_without_members_in_sentences():
    found = parse_explanations((HERE / "reasoner" / "unsatisfiable.md").read_text())
    assert [e.subject.rsplit("/", 1)[1] for e in found] == ["RoboDriver", "Lorry"]  # not the "Axiom Impact" part
    assert said("unsatisfiable.md") == [
        ["every Robot driver is a Truck", "every Truck is a Vehicle", "every Robot driver is a Person",
         "nothing is both a Person and a Vehicle"],
        ["every Lorry has a rule, has driver: at least one Truck", "the values of has driver are always a Person",
         "every Truck is a Vehicle", "nothing is both a Person and a Vehicle"]]


def test_counts_only_and_not_in_sentences():
    assert said("counts.md") == [
        ["every Big truck is a Truck", "every Truck has a rule, has wheel: at most 2 Vehicle",
         "every Big truck has a rule, has wheel: at least 4 Vehicle"],
        ["every Self-driving truck is a Truck", "every Truck has a rule, has driver: only Person",
         "every Self-driving truck has a rule, has driver: at least one Vehicle", "nothing is both a Person and a Vehicle"],
        ["Duo is exactly Vehicle and not Truck", "every Duo is a Truck"]]


def test_limits_on_values_in_sentences():
    names = {"http://www.w3.org/2001/XMLSchema#integer": "whole number"}
    found = parse_explanations((HERE / "reasoner" / "limits.md").read_text())
    assert [sentence(a, names) for a in found[0].axioms] == [
        "every Odd load has a rule, pallet count: at least one whole number (at least 50)",
        "the values of pallet count are always a whole number (at least 0, at most 40)"]


def test_a_contradiction_in_sentences():
    assert said("inconsistent.md") == [[
        "nothing is both a Person and a Vehicle", "Truck 12 drives Truck 7", "Truck 12 is a Truck",
        "whatever has drives is a Person", "every Truck is a Vehicle"]]


def test_other_axioms_in_sentences():
    x = lambda n: f"[{n}](https://example.org/{n.replace(' ', '')})"  # noqa: E731
    assert sentence(f"{x('Transport')} DisjointUnionOf {x('Road')}, {x('Air')}") == "every Transport is either a Road or an Air, never both"
    assert sentence(f"{x('Transport')} DisjointUnionOf {x('Road')}, {x('Sea')}, {x('Air')}") == "every Transport is exactly one of Road, Sea or Air"
    assert sentence(f"{x('a')} SameAs {x('b')}") == "a and b are the same thing"
    assert sentence(f" DifferentIndividuals: {x('a')}, {x('b')}, {x('c')}") == "a, b and c are all different things"
    assert sentence(f" InverseFunctional: {x('plate')}") == "no two things have the same value for plate"
    assert sentence(f"{x('p')} o {x('q')} SubPropertyOf: {x('r')}") == "whatever has p, and then q also has r"
    assert sentence(f"{x('p')} SubPropertyOf: {x('r')}") == "whatever has p also has r"
    assert sentence(f"{x('Truck')} HasKey {x('plate')}") == "two members of Truck with the same plate are the same thing"
    assert sentence(f"{x('a')} Type not ({x('Truck')})") == "a isn't a Truck"
    assert sentence(f"{x('Mode')} EquivalentTo {{{x('road')} , {x('rail')}}}") == "Mode is exactly one of road, rail"
    assert sentence(f"{x('p')} DisjointWith {x('q')}") == "nothing is both a p and a q"
    assert sentence(f"{x('p')} DisjointWith {x('q')}", None, {"https://example.org/p"}) == "p and q never link the same two things"
    nothing = "[Thing](http://www.w3.org/2002/07/owl#Thing)"
    assert sentence(f"{x('Bus')} SubClassOf {x('has type')} max 0 {nothing}") == "every Bus has a rule, has type: none"
    assert sentence(f"{x('Bus')} SubClassOf {x('has type')} max 0 {x('Train')}") == "every Bus has a rule, has type: no Train"
    assert sentence(f"{x('Bus')} SubClassOf {x('has type')} some {nothing}") == "every Bus has a rule, has type: at least 1"
    assert sentence(f"{x('weight')} {x('Item')}") != ""  # never fails on an unknown shape
    assert sentence(f"Functional: {x('max load')}") == "max load has at most one value"
    assert sentence(f"{x('Truck 12')} {x('max load')} \"40\"^^xsd:decimal") == "Truck 12 max load 40"
    assert sentence(f"{x('carries')} InverseOf {x('carried by')}") == "carries is the other direction of carried by"
    assert sentence(f"DisjointClasses: {x('Air')}, {x('Road')}, {x('Sea')}") == "no two of Air, Road and Sea have a member in common"
    assert sentence(f"{x('Box')} SubClassOf {x('Thing')}", {"https://example.org/Box": "Crate"}) == "every Crate is a Thing"


def test_dates_are_plain_text_for_the_reasoner(tmp_path):
    shutil.copytree(DEMO, tmp_path / "demo", ignore=shutil.ignore_patterns("_site", "dist"))
    text = reasoner_input(load_project(load_config(tmp_path / "demo")))
    assert not re.search(r"xsd:date\b", text)  # HermiT refuses datatypes outside OWL 2's
    assert "acmeo:shippedOn" in text and "rdfs:range rdfs:Literal" in text
    assert "owl:Ontology" in text


def test_limits_on_dates_become_any_value_for_the_reasoner(tmp_path):
    shutil.copytree(DEMO, tmp_path / "demo", ignore=shutil.ignore_patterns("_site", "dist"))
    path = tmp_path / "demo/vocab/shipping/_ontology/shippedOn.ttl"
    path.write_text(path.read_text().replace("rdfs:range xsd:date", 'rdfs:range [ a rdfs:Datatype ; owl:onDatatype xsd:date ; '
                                             'owl:withRestrictions ( [ xsd:minInclusive "2020-01-01"^^xsd:date ] ) ]'))
    text = reasoner_input(load_project(load_config(tmp_path / "demo")))
    assert not re.search(r"xsd:date\b", text) and "withRestrictions" not in text and "minInclusive" not in text
    assert "rdfs:range rdfs:Literal" in text


def fake_robot(tmp_path: Path, reason_log: str, explanation: str) -> str:
    """A stand-in for the robot script: `reason` prints the log and fails if there is one; `explain` writes
    the given explanation file."""
    script = tmp_path / "robot"
    script.write_text(f"""#!{sys.executable}
import shutil, sys
args = sys.argv[1:]
if args[0] == "reason":
    print({reason_log!r}, file=sys.stderr)
    sys.exit(1 if {reason_log!r} else 0)
shutil.copy({explanation!r}, args[args.index("--explanation") + 1])
""")
    script.chmod(script.stat().st_mode | stat.S_IEXEC)
    return str(script)


def test_reason_runs_robot_and_puts_its_findings_in_sentences(tmp_path):
    shutil.copytree(DEMO, tmp_path / "demo", ignore=shutil.ignore_patterns("_site", "dist"))
    project = load_project(load_config(tmp_path / "demo"))
    assert reason(project, robot=fake_robot(tmp_path, "", "")) == []
    log = "ERROR org.obolibrary.robot.ReasonerHelper - There are 2 unsatisfiable classes in the ontology."
    findings = reason(project, "elk", fake_robot(tmp_path, log, str(HERE / "reasoner" / "unsatisfiable.md")))
    assert [f.kind for f in findings] == ["unsatisfiable", "unsatisfiable"]
    assert findings[0].message.startswith("Robot driver: can never have members (ELK), because: every Robot driver is a Truck;")
    log = "ERROR org.obolibrary.robot.ReasonerHelper - The ontology is inconsistent."
    [f] = reason(project, robot=fake_robot(tmp_path, log, str(HERE / "reasoner" / "inconsistent.md")))
    assert f.kind == "inconsistent" and f.message.startswith("The ontology contradicts itself (HermiT), because: nothing is both")
    with pytest.raises(ReasonError, match="Unknown reasoner"):
        reason(project, "pellet", robot=fake_robot(tmp_path, "", ""))


def test_without_robot_it_says_where_to_get_it(monkeypatch, tmp_path):
    monkeypatch.delenv("ROBOT_JAR", raising=False)
    monkeypatch.setenv("PATH", str(tmp_path))
    with pytest.raises(ReasonError, match="github.com/ontodev/robot/releases"):
        robot_command()
    with pytest.raises(ReasonError, match="There is no file"):
        robot_command(str(tmp_path / "robot.jar"))


@pytest.mark.skipif(not os.environ.get("ROBOT_JAR"), reason="needs ROBOT: set ROBOT_JAR (and JAVA_HOME)")
def test_a_real_reasoner_finds_and_explains(tmp_path, capsys):
    from termloom.apps.cli import main

    demo = tmp_path / "demo"
    shutil.copytree(DEMO, demo, ignore=shutil.ignore_patterns("_site", "dist"))

    def run(*args):
        code = main(["-C", str(demo), *args])
        return code, capsys.readouterr().out

    assert run("check", "--only", "reasoner")[0] == 0
    shipper = demo / "vocab/shipping/_ontology/Shipper.ttl"
    shipper.write_text(shipper.read_text().replace("    a owl:Class ;\n", "    a owl:Class ;\n    owl:disjointWith acmeo:Party ;\n", 1))
    code, out = run("check", "--only", "reasoner", "--reasoner", "elk")
    assert code == 1
    assert "Shipper (acmeo:Shipper): can never have members (ELK), because: every Shipper is a Party; nothing is both a Party and a Shipper." in out
    assert run("add", "individual", "--module", "shipping", "Acme Shipping", "--type", "Shipper")[0] == 0
    code, out = run("check", "--only", "reasoner")
    assert code == 1
    assert "The ontology contradicts itself (HermiT), because: Acme Shipping is a Shipper;" in out


def test_a_rule_that_robot_breaks_off_is_said_whole():
    x = lambda n: f"[{n}](https://example.org/{n.replace(' ', '')})"  # noqa: E731
    found = parse_explanations(f"## {x('Bus')} SubClassOf [Nothing](http://www.w3.org/2002/07/owl#Nothing) ##\n\n"
                               f"  - {x('Bus')} EquivalentTo {x('Trip')} and ({x('has type')} some \n(({x('uses')} value {x('coach')}) "
                               f"or ({x('uses')} value {x('taxi')})))\n  - {x('Trip')} SubClassOf {x('Thing')}\n")
    assert [sentence(a) for a in found[0].axioms] == [
        "Bus is exactly Trip and (has type: at least one (uses: coach or uses: taxi))", "every Trip is a Thing"]


def test_java_is_found_where_homebrew_puts_it(monkeypatch, tmp_path):
    """On a Mac without Java, /usr/bin/java is a placeholder that only says so."""
    from termloom.services import reason as module

    monkeypatch.delenv("JAVA_HOME", raising=False)
    monkeypatch.setattr(module.sys, "platform", "darwin")
    monkeypatch.setattr(module.shutil, "which", lambda name: "/usr/bin/java")
    monkeypatch.setattr(module, "_mac_has_java", lambda: False)
    monkeypatch.setattr(module, "HOMEBREW", (str(tmp_path),))
    with pytest.raises(module.ReasonError, match="brew install openjdk"):
        module.find_java()
    for name in ("openjdk", "openjdk@17"):
        (tmp_path / name / "bin").mkdir(parents=True)
        (tmp_path / name / "bin" / "java").write_text("")
    assert module.find_java() == str(tmp_path / "openjdk" / "bin" / "java")
    monkeypatch.setenv("JAVA_HOME", str(tmp_path / "gone"))
    with pytest.raises(module.ReasonError, match="no Java in JAVA_HOME"):
        module.find_java()


def test_why_the_reasoner_stopped_is_said_without_javas_warnings():
    from termloom.services.reason import stopped

    noise = ("Use the -vvv option to show the stack trace.\nUse the --help option to see usage information.\n"
             "WARNING: A terminally deprecated method in sun.misc.Unsafe has been called\n")
    said = stopped("Non-simple property '<https://example.org/o/shippedBy>' or its inverse appears in the cardinality "
                   "restriction 'ObjectMaxCardinality(1 <https://example.org/o/shippedBy>)'.\n" + noise)
    assert said.startswith("a rule counts the values of shippedBy") and "property-steps" in said
    assert stopped("The file is empty\n" + noise) == "The file is empty"
    assert stopped(noise) == "it gave no reason."
