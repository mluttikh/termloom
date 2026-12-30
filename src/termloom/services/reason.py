"""termloom check --only reasoner: a full OWL reasoner, with its findings in sentences.

`termloom check` finds the common mistakes without a reasoner (the engine, editor/checks.js). A reasoner finds every
class that can never have members, and contradictions in the individuals, however they come about. termloom
runs one through ROBOT (https://robot.obolibrary.org), a Java tool: HermiT by default, which handles all of
OWL, or ELK, which is much faster on very large ontologies but ignores some rules (only, at most, not).

ROBOT explains each finding as a list of axioms in Manchester syntax, with links:

    ## [Lorry](…/Lorry) SubClassOf [Nothing](…#Nothing) ##
      - [Lorry](…/Lorry) SubClassOf [has driver](…/hasDriver) some [Truck](…/Truck)
        - [has driver](…/hasDriver) Range [Person](…/Person)

which termloom turns into sentences: "Lorry can never have members, because: every Lorry has a rule,
has driver: at least one Truck; the values of has driver are always a Person; ...".
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Collection
from dataclasses import dataclass, field
from pathlib import Path

from rdflib import BNode, Graph, URIRef
from rdflib.namespace import OWL, RDF

from ..files.project import LoadedProject

REASONERS = {"hermit": "HermiT", "elk": "ELK"}
NOTHING = "http://www.w3.org/2002/07/owl#Nothing"
THING = "http://www.w3.org/2002/07/owl#Thing"
LINK = re.compile(r"\[([^\]]*)\]\(([^)\s]+)\)")


class ReasonError(Exception):
    pass


# Datatypes outside the OWL 2 datatype map, which HermiT refuses: in the reasoner's input they become
# rdfs:Literal (as ranges) and plain text (as values). Only reasoning about such values is lost.
NOT_OWL2 = {f"http://www.w3.org/2001/XMLSchema#{n}" for n in (
    "date", "time", "gYear", "gYearMonth", "gMonth", "gDay", "gMonthDay", "duration", "dayTimeDuration",
    "yearMonthDuration")}


def outside_rules(project: LoadedProject, own: Graph) -> Graph:
    """What the ontologies used read-only (external/) say about their classes and properties, for a reasoner: their
    kinds, names, and how they relate. Not their terms, and nothing that would make a property two kinds at once."""
    from rdflib.collection import Collection
    from rdflib.namespace import OWL, RDF, RDFS, SKOS

    from ..files.external import CHARACTERISTICS

    source, out = project.external, Graph()
    kinds = (OWL.ObjectProperty, OWL.DatatypeProperty, OWL.AnnotationProperty)
    seen: dict = {}
    for g in (own, source):
        for kind in kinds:
            for s in g.subjects(RDF.type, kind):
                seen.setdefault(s, set()).add(kind)
    classes = {s for t in (OWL.Class, RDFS.Class) for s in source.subjects(RDF.type, t) if isinstance(s, URIRef)}
    properties = {s: next(iter(ks)) for s, ks in seen.items() if len(ks) == 1 and (s, RDF.type, next(iter(ks))) in source}
    logical = {OWL.ObjectProperty: (RDFS.subPropertyOf, OWL.inverseOf, OWL.equivalentProperty, OWL.propertyDisjointWith),
               OWL.DatatypeProperty: (RDFS.subPropertyOf, OWL.equivalentProperty, OWL.propertyDisjointWith)}
    for s in classes:
        out.add((s, RDF.type, OWL.Class))
        for p in (RDFS.subClassOf, OWL.equivalentClass, OWL.disjointWith):
            for o in source.objects(s, p):
                out.add((s, p, o))
    for s, kind in properties.items():
        out.add((s, RDF.type, kind))
        for p in logical.get(kind, ()):
            for o in source.objects(s, p):
                if seen.get(o) == {kind}:
                    out.add((s, p, o))
        if kind == OWL.AnnotationProperty:
            continue
        for o in source.objects(s, RDFS.domain):
            out.add((s, RDFS.domain, o))
        for o in source.objects(s, RDFS.range):
            value = str(o).startswith("http://www.w3.org/2001/XMLSchema#") or o in (RDFS.Literal, RDF.langString)
            if value == (kind == OWL.DatatypeProperty):
                out.add((s, RDFS.range, o))
        for t in CHARACTERISTICS:
            if (s, RDF.type, t) in source and (kind == OWL.ObjectProperty or t == OWL.FunctionalProperty):
                out.add((s, RDF.type, t))
    for s in (*classes, *properties):
        for p in (RDFS.label, SKOS.prefLabel):
            for o in source.objects(s, p):
                out.add((s, RDFS.label, o))
    groups = [(x, p) for x in source.subjects(RDF.type, OWL.AllDisjointClasses) for p in (RDF.type, OWL.members)]
    groups += [(s, OWL.disjointUnionOf) for s in source.subjects(OWL.disjointUnionOf, None)]
    for s, p in groups:
        for o in source.objects(s, p):
            out.add((s, p, o))
            if isinstance(o, BNode):  # the list
                Collection(out, o, list(Collection(source, o)))
    return out


def reasoner_input(project: LoadedProject) -> str:
    """The whole project as one Turtle file (as `termloom convert to protege` makes it), with what the ontologies it uses
    read-only say about their classes and properties, ready for any OWL reasoner."""
    from rdflib import Literal
    from rdflib.namespace import RDF, RDFS

    from ..changes.bundle import merge
    from ..files.fmt import prefixes_for
    from ..files.turtle import parse_turtle, serialize

    text = merge(project.config, sources=False)  # a reasoner has no use for them
    g = parse_turtle(text)
    from ..model.ontology import value_types

    values = value_types(g)
    for s, c in values:  # a reasoner doesn't know that skos:broader gives skos:broaderTransitive
        g.add((s, RDF.type, c))
    outside = outside_rules(project, g)
    g += outside
    changes = []
    # Limits on such a kind of value (xsd:date[>= "2020-01-01"]): the whole kind of value becomes any value.
    from rdflib.namespace import OWL

    limited = [n for n, d in g.subject_objects(OWL.onDatatype) if isinstance(n, BNode) and str(d) in NOT_OWL2]
    for n in limited:
        for s_, p in list(g.subject_predicates(n)):
            changes.append(((s_, p, n), (s_, p, RDFS.Literal)))
        todo = [n]
        while todo:
            x = todo.pop()
            for t in list(g.triples((x, None, None))):
                changes.append((t, None))
                if isinstance(t[2], BNode):
                    todo.append(t[2])
    gone = {old for old, new in changes if new is None}
    for s_, p, o in g:
        if (s_, p, o) in gone:
            continue
        if isinstance(o, URIRef) and str(o) in NOT_OWL2:
            changes.append(((s_, p, o), (s_, p, RDFS.Literal)))
        elif isinstance(o, Literal) and o.datatype is not None and str(o.datatype) in NOT_OWL2:
            changes.append(((s_, p, o), (s_, p, Literal(str(o)))))
    if not changes and not len(outside) and not values:
        return text
    for old, new in changes:
        g.remove(old)
        if new is not None:
            g.add(new)
    return serialize(g, prefixes_for(project.config, g), project.config.languages)


# -- running ROBOT -----------------------------------------------------------------------------------

HOMEBREW = ("/opt/homebrew/opt", "/usr/local/opt")  # where Homebrew keeps Java on a Mac: not on the PATH


def _mac_has_java() -> bool:
    try:
        return subprocess.run(["/usr/libexec/java_home"], capture_output=True, timeout=20).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def find_java() -> str:
    """The java of JAVA_HOME, the PATH, or Homebrew. On a Mac without Java, /usr/bin/java is a placeholder of Apple's
    that only says that there is none."""
    home = os.environ.get("JAVA_HOME", "")
    java = str(Path(home) / "bin" / "java") if home else shutil.which("java")
    if java and Path(java).exists() and (java != "/usr/bin/java" or sys.platform != "darwin" or _mac_has_java()):
        return java
    if not home and sys.platform == "darwin":
        for folder in HOMEBREW:
            for found in sorted(Path(folder).glob("openjdk*/bin/java")):  # openjdk itself, the newest, comes first
                return str(found)
    raise ReasonError(f"There is no Java in JAVA_HOME ({home})." if home else
                      "ROBOT needs Java 11 or newer: install it (on a Mac: brew install openjdk), or set JAVA_HOME.")


def robot_command(robot: str = "") -> list[str]:
    """How to run ROBOT: a robot.jar (from --robot or ROBOT_JAR, run with the java of JAVA_HOME or the
    PATH), or the `robot` script on the PATH."""
    jar = robot or os.environ.get("ROBOT_JAR", "")
    if jar and not jar.endswith(".jar"):
        return [jar]  # the robot script
    if jar:
        if not Path(jar).is_file():
            raise ReasonError(f"There is no file {jar}.")
        return [find_java(), "-jar", jar]
    if shutil.which("robot"):
        return ["robot"]
    raise ReasonError("termloom check --only reasoner needs ROBOT (https://robot.obolibrary.org) and Java. Download "
                      "robot.jar from https://github.com/ontodev/robot/releases and give it with --robot "
                      "or the ROBOT_JAR environment variable.")


def _run(command: list[str], timeout: int) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(command, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise ReasonError(f"The reasoner took longer than {timeout} seconds. Try --reasoner elk, or a longer "
                          "--timeout.") from None
    except OSError as e:
        raise ReasonError(f"ROBOT could not be started: {e}") from None


# -- explanations in sentences ---------------------------------------------------------------------

def _names(text: str, names: dict[str, str]) -> str:
    """The axiom with [label](iri) replaced by the label (or the IRI's last part)."""
    def one(m: re.Match) -> str:
        label, iri = m.group(1), m.group(2)
        return names.get(iri) or label or re.split(r"[#/]", iri.rstrip("/#"))[-1]
    return LINK.sub(one, text)


_FACET_WORDS = {">=": "at least {}", ">": "more than {}", "<=": "at most {}", "<": "less than {}",
                "length": "exactly {} characters", "minLength": "at least {} characters",
                "maxLength": "at most {} characters", "pattern": "matching {}", "langRange": "in language {}"}


def _limits(m: re.Match) -> str:
    """[>= 0 , <= 40] -> (at least 0, at most 40), as describe() puts limits on a kind of value."""
    parts = []
    for item in re.split(r"\s*,\s*", m.group(1).strip()):
        symbol, _, value = item.partition(" ")
        value = re.sub(r"\^\^\S+$", "", value.strip()).strip('"')
        parts.append(_FACET_WORDS.get(symbol, symbol + " {}").format(value))
    return " (" + ", ".join(parts) + ")"


def _one_of(m: re.Match) -> str:
    return "one of " + ", ".join(re.split(r"\s*,\s*", m.group(1).strip()))


# "at least one Thing" says no more than "at least one".
_ANYTHING = re.compile(rf" (some|min \d+|max \d+|exactly \d+) \[[^\]]*\]\({re.escape(THING)}\)")
_WORDS = [  # Manchester syntax in class expressions -> termloom's words for rules
    (re.compile(r"\[([^\[\]]*)\]"), _limits),
    (re.compile(r"\{([^{}]*)\}"), _one_of),
    (re.compile(r" some "), ": at least one "),
    (re.compile(r" only "), ": only "),
    (re.compile(r" (?:max|exactly) 0(?= [\w(])(?! (?:and|or)\b)"), ": no"),
    (re.compile(r" (?:max|exactly) 0\b"), ": none"),
    (re.compile(r" min (\d+)"), r": at least \1"),
    (re.compile(r" max (\d+)"), r": at most \1"),
    (re.compile(r" exactly (\d+)"), r": exactly \1"),
    (re.compile(r" value "), ": "),
    (re.compile(r"\bnot \(([^()]*)\)"), r"not \1"),
    (re.compile(r"\b(and|or) \(([^()]*)\)"), r"\1 \2"),
    (re.compile(r"\(((?:(?! and | or )[^()])*)\)(?= (?:and|or) )"), r"\1"),  # (p: a) or p: b
]


def _expression(text: str) -> str:
    for pattern, words in _WORDS:
        text = pattern.sub(words, text)
    return text.strip()


_CHARACTERISTICS = {
    "Functional": "{} has at most one value",
    "InverseFunctional": "no two things have the same value for {}",
    "Transitive": "{} goes on: from one thing to a second and from that to a third is also from the first to the third",
    "Symmetric": "{} always holds in both directions",
    "Asymmetric": "{} never holds in both directions",
    "Reflexive": "everything has {} to itself",
    "Irreflexive": "nothing has {} to itself",
}


def _a(text: str) -> str:
    return ("an " if text[:1].lower() in "aeiou" else "a ") + text


def _list(items: list[str], last: str = "and") -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} {last} {items[-1]}"


def sentence(axiom: str, names: dict[str, str] | None = None, properties: Collection[str] = ()) -> str:
    """One axiom from a ROBOT explanation, in words. `properties`: the IRIs that are properties, as ROBOT writes
    "p DisjointWith q" for properties and for classes."""
    names = names or {}
    axiom = _ANYTHING.sub(lambda m: " min 1" if m.group(1) == "some" else f" {m.group(1)}", axiom.strip())
    axiom = re.sub(r"\) (Range|Domain): ", r") \1 ", axiom).replace(" SubPropertyOf: ", " SubPropertyOf ")  # value properties: "Range:"
    links = LINK.findall(axiom)
    plain = _names(axiom, names).strip()
    n = lambda i: _names(f"[{links[i][0]}]({links[i][1]})", names)  # noqa: E731
    # The axiom's shape, with every link as one placeholder.
    shape = LINK.sub("@", axiom).strip()
    if shape == "@ SubClassOf @":
        return f"every {n(0)} is {_a(n(1))}"
    if shape.startswith("@ SubClassOf "):
        rest = plain.split(" SubClassOf ", 1)[1]
        return f"every {n(0)} has a rule, {_expression(rest)}"
    if shape.startswith("@ EquivalentTo "):
        rest = plain.split(" EquivalentTo ", 1)[1]
        return f"{n(0)} is exactly {_expression(rest)}" if shape != "@ EquivalentTo @" else f"{n(0)} is the same as {n(1)}"
    if shape == "@ DisjointWith @" and links[0][1] in properties:
        return f"{n(0)} and {n(1)} never link the same two things"
    if shape.startswith("@ DisjointUnionOf "):
        parts = [n(i) for i in range(1, len(links))]
        if len(parts) == 2:
            return f"every {n(0)} is either {_a(parts[0])} or {_a(parts[1])}, never both"
        return f"every {n(0)} is exactly one of {_list(parts, 'or')}"
    if shape == "@ DisjointWith @":
        return f"nothing is both {_a(n(0))} and {_a(n(1))}"
    if shape.startswith("DisjointClasses: "):
        return f"no two of {_list([n(i) for i in range(len(links))])} have a member in common"
    if shape == "@ Range @":
        return f"the values of {n(0)} are always {_a(n(1))}"
    if re.fullmatch(r"@ Range @\[[^\]]*\]", shape):  # a kind of value with limits
        return f"the values of {n(0)} are always {_a(_expression(plain.split(' Range ', 1)[1]))}"
    if shape.startswith("@ Range "):
        return f"the values of {n(0)} are always {_expression(plain.split(' Range ', 1)[1])}"
    if shape == "@ Domain @":
        return f"whatever has {n(0)} is {_a(n(1))}"
    if shape == "@ Type @":
        return f"{n(0)} is {_a(n(1))}"
    if shape in ("@ Type not (@)", "@ Type not @"):
        return f"{n(0)} isn't {_a(n(1))}"
    if shape.startswith("@ Type "):
        return f"{n(0)} is {_expression(plain.split(' Type ', 1)[1])}"
    if shape == "@ SubPropertyOf @":
        return f"whatever has {n(0)} also has {n(1)}"
    if re.fullmatch(r"@( o @)+ SubPropertyOf @", shape):
        steps = [n(i) for i in range(len(links))]
        return f"whatever has {', and then '.join(steps[:-1])} also has {steps[-1]}"
    if shape == "@ SameAs @":
        return f"{n(0)} and {n(1)} are the same thing"
    if shape == "@ DifferentFrom @" or shape.startswith("DifferentIndividuals: "):
        return f"{_list([n(i) for i in range(len(links))])} are {'two' if len(links) == 2 else 'all'} different things"
    if shape.startswith("@ HasKey "):
        return f"two members of {n(0)} with the same {_list([n(i) for i in range(1, len(links))])} are the same thing"
    if (kind := shape.partition(": ")[0]) in _CHARACTERISTICS and shape.endswith(": @"):
        return _CHARACTERISTICS[kind].format(n(0))
    if shape == "@ InverseOf @":
        return f"{n(0)} is the other direction of {n(1)}"
    if shape == "@ @ @":  # an individual's relationship
        return f"{n(0)} {n(1)} {n(2)}"
    if re.fullmatch(r"@ @ .+", shape) and len(links) == 2:  # an individual's value
        value = re.sub(r"\^\^.*$", "", shape.split(" ", 2)[2]).strip('"')
        return f"{n(0)} {n(1)} {value}"
    return _expression(plain)


@dataclass
class Explanation:
    subject: str  # the class that can't have members, or owl:Thing for a contradiction
    label: str = ""  # its name, as ROBOT gives it
    axioms: list[str] = field(default_factory=list)


def parse_explanations(markdown: str) -> list[Explanation]:
    """ROBOT's explanation file: a heading per finding, then its axioms as a (nested) list."""
    out: list[Explanation] = []
    for line in markdown.splitlines():
        if line.startswith("# "):  # "# Axiom Impact": a summary of what the explanations used
            break
        if line.startswith("## "):
            links = LINK.findall(line)
            out.append(Explanation(links[0][1], links[0][0]) if links else Explanation(""))
        elif out and line.lstrip().startswith("- "):
            out[-1].axioms.append(line.lstrip()[2:].strip())
        elif out and out[-1].axioms and line.strip():  # ROBOT breaks a long rule off halfway
            out[-1].axioms[-1] += " " + line.strip()
    return out


# -- findings --------------------------------------------------------------------------------------

@dataclass
class Finding:
    kind: str  # "unsatisfiable" or "inconsistent"; "outside": in an ontology used read-only, which its makers must repair
    focus: str  # the class's IRI, or "" for a contradiction
    message: str
    file: str = ""


def _project_names(project: LoadedProject) -> dict[str, str]:
    from ..model.ontology import DATATYPE_NAMES

    names = {str(k): v for k, v in DATATYPE_NAMES.items()}  # kinds of value in words: "whole number"
    for iri in {str(s) for s in project.external.subjects() if isinstance(s, URIRef)}:
        names[iri] = project.label(URIRef(iri))
    for iri in {str(s) for s in project.data.subjects() if isinstance(s, URIRef)}:
        names[iri] = project.describe(URIRef(iri)).split(" (", 1)[0]
    return names


def explain(project: LoadedProject, kind: str, explanation: Explanation, reasoner: str) -> Finding:
    names = _project_names(project)
    properties = {str(s) for g in (project.data, project.external) for t in (OWL.ObjectProperty, OWL.DatatypeProperty)
                  for s in g.subjects(RDF.type, t)}
    because = [sentence(a, names, properties) for a in explanation.axioms]
    reasons = f", because: {'; '.join(because)}." if because else "."
    if kind == "inconsistent":
        individuals = [iri for a in explanation.axioms for _, iri in LINK.findall(a) if _is_individual(project, iri)]
        focus = individuals[0] if individuals else ""
        message = f"The ontology contradicts itself ({reasoner}){reasons}"
        return Finding(kind, focus, message, _file(project, focus))
    focus = explanation.subject
    who = project.describe(URIRef(focus)) if focus in names else explanation.label or focus
    e = project.config.external_for(focus)
    if e is not None and project.file_of(URIRef(focus)) is None:
        who = f"{project.label(URIRef(focus))} ({e.prefix}:{focus[len(e.namespace):]}), in {e.title}"
        return Finding("outside", focus, f"{who}: can never have members ({reasoner}){reasons} Its makers can repair that.", e.file)
    message = f"{who}: can never have members ({reasoner}){reasons}"
    return Finding(kind, focus, message, _file(project, focus))


def _is_individual(project: LoadedProject, iri: str) -> bool:
    from ..model.ontology import is_individual

    return is_individual(project.config, project.data, URIRef(iri))


def _file(project: LoadedProject, iri: str) -> str:
    if not iri:
        return ""
    path = project.file_of(URIRef(iri))
    if path is None:
        return ""
    try:
        return path.resolve().relative_to(project.config.root.resolve()).as_posix()
    except ValueError:
        return str(path)


def stopped(log: str) -> str:
    """Why the reasoner stopped, from what it wrote: its own message, without Java's warnings and ROBOT's hints."""
    lines = [x.strip() for x in log.splitlines()
             if x.strip() and not x.startswith("WARNING:") and not re.match(r"Use the -\S+ option", x)]
    found = next((m for x in lines if (m := re.search(r"Non-simple property '<([^>]+)>'", x))), None)
    if found:
        name = re.split(r"[#/]", found.group(1).rstrip("/#"))[-1]
        return (f"a rule counts the values of {name}, or it has a characteristic such as functional, while it or its "
                "inverse has a chain or is transitive. OWL doesn't allow that together. 'termloom check' says where "
                "(property-steps).")
    lines = [x for x in lines if "ERROR" in x or "Exception" in x] or lines[-3:]
    return " ".join(lines[:3]) or "it gave no reason."


def reason(project: LoadedProject, reasoner: str = "hermit", robot: str = "", timeout: int = 600) -> list[Finding]:
    """Run the reasoner on the whole project (vocabulary, ontology, individuals). Returns its findings, in
    sentences; [] when every class can have members and nothing contradicts."""
    if reasoner not in REASONERS:
        raise ReasonError(f"Unknown reasoner '{reasoner}': choose {' or '.join(REASONERS)}.")
    if project.errors:
        raise ReasonError("Some files can't be read; run 'termloom check' and fix them first.")
    command = robot_command(robot)
    name = REASONERS[reasoner]
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "ontology.ttl"
        source.write_text(reasoner_input(project), encoding="utf-8")
        done = _run([*command, "reason", "--reasoner", name, "--input", str(source),
                     "--output", str(Path(tmp) / "reasoned.ttl")], timeout)
        log = done.stdout + done.stderr
        if done.returncode == 0:
            return []
        if "inconsistent" in log:
            kind, mode = "inconsistent", ["-M", "inconsistency"]
        elif "unsatisfiable" in log:
            kind, mode = "unsatisfiable", ["-M", "unsatisfiability", "--unsatisfiable", "all"]
        else:
            raise ReasonError("The reasoner stopped: " + stopped(log))
        target = Path(tmp) / "explanation.md"
        done = _run([*command, "explain", "--reasoner", name,
                     "--input", str(source), *mode, "--explanation", str(target)], timeout)
        if done.returncode != 0 or not target.exists():
            raise ReasonError("The reasoner found problems but could not explain them: "
                              + " ".join((done.stdout + done.stderr).strip().splitlines()[-2:]))
        found = parse_explanations(target.read_text(encoding="utf-8"))
    if kind == "unsatisfiable":
        found = [e for e in found if e.subject and e.subject != NOTHING]
    return [explain(project, kind, e, name) for e in found]
