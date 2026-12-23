"""The rules for terms from the shapes: Python's reader (term_rules.py) and the editor's (termrules.js) agree, and
termloom doctor offers the rules of a new project to an older one."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from rdflib import Graph

from termloom.apps.doctor import INFO, Doctor
from termloom.files.config import load_config
from termloom.model.term_rules import term_rules

ROOT = Path(__file__).parent.parent
TEMPLATE = (ROOT / "src/termloom/templates/project/shapes/vocabulary.ttl").read_text().replace("__BASE_IRI__", "https://example.org/t/")
OLD = TEMPLATE.replace('sh:message "has no definition yet." ;\n    sh:minCount 1 .',
                       'sh:message "has no definition yet (or more than one in the same language)." ;\n    sh:minCount 1 ;\n    sh:uniqueLang true .') \
    .replace(",\n        shapes:OneDefinitionPerLanguage,\n        shapes:OneScopeNotePerLanguage", "")
OTHER = TEMPLATE.replace("shapes:OneScopeNotePerLanguage\n    sh:path skos:scopeNote ;",
                         "shapes:OneScopeNotePerLanguage\n    sh:path skos:scopeNote ;\n    sh:deactivated true ;") \
    .replace("shapes:ConceptStatus,\n", "shapes:ConceptStatus,\n        [ sh:path skos:example ; sh:minCount 2 ; sh:maxCount 3 ; sh:severity sh:Warning ],\n"
             "        [ sh:path skos:broader ; sh:maxCount 1 ; sh:severity sh:Info ],\n        [ sh:path skos:definition ; sh:minCount 1 ; sh:severity sh:Warning ],\n")
VARIANTS = {"template": TEMPLATE, "old": OLD, "other": OTHER, "none": ""}


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node.js")
def test_python_and_the_editor_read_the_same_rules():
    script = ("import { parse } from './src/termloom/editor/turtle.js';\n"
              "import { termRules } from './src/termloom/editor/termrules.js';\n"
              "const input = JSON.parse(require_input);\n"
              "console.log(JSON.stringify(Object.fromEntries(Object.entries(input).map(([k, t]) => [k, termRules(t ? { a: parse(t).triples } : {})]))));")
    script = script.replace("require_input", "(await new Promise((r) => { let s = ''; process.stdin.on('data', (d) => s += d); process.stdin.on('end', () => r(s)); }))")
    r = subprocess.run(["node", "--input-type=module", "-e", script], input=json.dumps(VARIANTS), capture_output=True, text=True,
                       check=True, cwd=ROOT)
    js = json.loads(r.stdout)
    for name, text in VARIANTS.items():
        assert term_rules(Graph().parse(data=text, format="turtle")) == js[name], name
    assert js["other"]["definitions"]["minSeverity"] == "error"  # two shapes need one: the worse one counts
    assert js["other"]["scopeNotes"]["single"] is False and js["other"]["examples"]["max"] == 3


def test_doctor_offers_the_new_rules_to_an_older_project(config):
    def said():
        return [c.message for c in Doctor(load_config(config.root), None).run() if c.message.startswith("Rules for terms")]

    assert said() == []  # a new project has them
    (config.root / "shapes" / "vocabulary.ttl").write_text(OLD)
    [message] = said()
    assert "a second definition in a language is an error" in message and "nothing about scope notes" in message
    check = next(c for c in Doctor(load_config(config.root), None).run() if c.message.startswith("Rules for terms"))
    assert check.status == INFO and "rules-for-terms" in check.fix


WRITE = """
import { parse, serialize, prefixesFor } from './src/termloom/editor/turtle.js';
import { screenRows, writeRules, termRules } from './src/termloom/editor/termrules.js';
let s = ''; for await (const d of process.stdin) s += d;
const p = parse(s);
const files = { 'shapes/vocabulary.ttl': { triples: p.triples, prefixes: p.prefixes } };
const { rows } = screenRows({ 'shapes/vocabulary.ttl': p.triples });
const wanted = rows.map((r) => ({ ...r }));
const set = (f, x) => Object.assign(wanted.find((r) => r.field === f), x);
set('scopeNotes', { many: 'any' });
set('broader', { many: 'max', max: 1, severity: 'error' });
set('examples', { many: 'max', max: 3, severity: 'warning' });
set('sources', { required: true, requiredSeverity: 'info' });
const write = (t, x) => serialize(t, prefixesFor({ sh: 'http://www.w3.org/ns/shacl#', skos: 'http://www.w3.org/2004/02/skos/core#', dcterms: 'http://purl.org/dc/terms/' }, x), ['en']);
const [c] = writeRules(files, rows, wanted, { ns: 'https://example.org/test/shapes/', write });
console.log(JSON.stringify({ text: c.text, rules: termRules({ a: parse(c.text).triples }) }));
"""


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node.js")
def test_rules_saved_by_the_editor_are_read_alike_and_checked_by_validate(config):
    from termloom.files.project import load_project
    from termloom.services.validate import validate

    shapes = config.root / "shapes" / "vocabulary.ttl"
    r = subprocess.run(["node", "--input-type=module", "-e", WRITE], input=shapes.read_text(), capture_output=True, text=True,
                       check=True, cwd=ROOT)
    out = json.loads(r.stdout)
    assert term_rules(Graph().parse(data=out["text"], format="turtle")) == out["rules"]
    shapes.write_text(out["text"])
    (config.root / "vocab" / "fleet" / "truck.ttl").write_text((config.root / "vocab" / "fleet" / "truck.ttl").read_text()
                                                              .replace("skos:broader t:vehicle", "skos:broader t:vehicle, t:driver"))
    said = [(i.severity, i.message) for i in validate(load_project(load_config(config.root))) if i.rule == "shape"]
    assert ("error", "Truck (t:truck): has more than one broader term.") in said
    assert ("info", "Truck (t:truck): has no source yet.") in said
