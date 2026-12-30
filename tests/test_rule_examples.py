"""The examples beside the rules in the documentation: the mistake gets its rule, and the repair doesn't."""

import re
import shutil
from pathlib import Path

import pytest
import yaml
from rdflib import Graph, URIRef
from rdflib.namespace import OWL, RDF, RDFS, SKOS

from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.services.validate import rule_page, validate

ROOT = Path(__file__).parents[1]
DEMO = ROOT / "examples/acme-logistics"
EXAMPLES = yaml.safe_load((ROOT / "scripts/rule_examples.yaml").read_text(encoding="utf-8"))
ACME = "https://example.org/acme/def/"
STATUS = URIRef("http://www.w3.org/ns/adms#status"), URIRef("http://purl.org/adms/status/Completed")


@pytest.fixture(scope="module")
def prefixes():
    found = "\n".join(p.read_text(encoding="utf-8") for p in (DEMO / "vocab").rglob("*.ttl"))
    return "\n".join(sorted(set(re.findall(r"^@prefix .*$", found, re.MULTILINE))))


def put(root: Path, prefixes: str, text: str, new: list[str]) -> set[str]:
    """Write a snippet into the vocabulary; the things it is about."""
    said = Graph().parse(data=f"{prefixes}\n{text}", format="turtle")
    files = {}
    for path in (root / "vocab").rglob("*.ttl"):
        g = Graph().parse(path)
        files.update({s: (path, g) for s in g.subjects(RDF.type) if isinstance(s, URIRef)})
    for s in {s for s in said.subjects() if isinstance(s, URIRef)}:
        name = re.split(r"[/#]", s)[-1]
        assert (s in files) == (name not in new), f"{name}: is it new?"
        path, g = files.get(s) or (root / f"vocab/shipping/{name}.ttl", Graph())
        if s not in files:
            kind = SKOS.Concept if s == URIRef(ACME + name) else None if said.value(s, RDF.type) else OWL.Class
            g += [(s, *STATUS), (s, SKOS.definition, Graph().parse(data=f'<{s}> <{SKOS.definition}> "What this one is."@en .').value(s, SKOS.definition))]
            if kind:
                g.add((s, RDF.type, kind))
            g.add((s, SKOS.inScheme if kind == SKOS.Concept else RDFS.isDefinedBy, URIRef(ACME + "shipping")))
        for p in set(said.predicates(s)):
            g.remove((s, p, None))
        g += said.cbd(s)  # with its blank nodes, such as a full definition
        g.serialize(path, format="turtle")
        files[s] = path, g
    return {str(s) for s in said.subjects()}


@pytest.fixture(scope="module")
def reported(tmp_path_factory, prefixes):
    """What the checks find with every mistake in the vocabulary, and with every repair: one run each."""
    out = {}
    for which in ("before", "after"):
        root = tmp_path_factory.mktemp("rules") / which
        shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist"))
        about = {rule: put(root, prefixes, e[which], e.get("new", [])) for rule, e in EXAMPLES.items()}
        out[which] = about, validate(load_project(load_config(root)))
    out["demo"] = {i.message for i in validate(load_project(load_config(DEMO)))}
    return out


def hits(reported, which: str, rule: str) -> list[str]:
    """What a rule says of an example's things. Two terms that clash are said of their module or code system."""
    about, issues = reported[which]
    shared = {ACME + "shipping", ACME + "transport-codes"}
    return [i.message for i in issues if i.rule == rule and i.message not in reported["demo"] and i.focus in about[rule] | shared]


@pytest.mark.parametrize("rule", EXAMPLES)
def test_an_example_shows_its_rule(reported, rule):
    assert hits(reported, "before", rule), "the mistake isn't found"
    assert not hits(reported, "after", rule), "the repair has the same problem"


def test_every_problem_leads_to_its_rule():
    page = (ROOT / "docs/reference/validation-rules.md").read_text(encoding="utf-8")
    from termloom.services.validate import RULES

    for rule in RULES:
        assert f"{{ #{rule_page(rule).partition('#')[2]} }}" in page
    editor = "".join(p.read_text(encoding="utf-8") for p in (ROOT / "src/termloom/editor").glob("*.js") if p.name in ("model.js", "ontology.js"))
    named = set(re.findall(r'[`"], "([a-z]+(?:-[a-z]+)+)"\);', editor))
    assert len(named) > 15 and named <= set(RULES), named - set(RULES)
