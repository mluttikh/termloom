"""Readiness for data and AI (R9.2): the checklist per term, class and property (editor/aiready.js), its
rubric in ontology.yaml, and termloom guide --ai."""

import json

import pytest
import yaml

from termloom.apps.cli import main
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project
from termloom.model import provenance as prov
from termloom.model.pipeline import ai_readiness, render_ai_readiness

T = "https://example.org/test/"


def ready(config):
    return ai_readiness(load_project(load_config(config.root)))


def edit(config, name, old, new):
    path = config.root / "vocab" / "fleet" / f"{name}.ttl"
    text = path.read_text()
    assert old in text, text
    path.write_text(text.replace(old, new))


def rubric(config, **ai):
    path = config.root / "ontology.yaml"
    raw = yaml.safe_load(path.read_text())
    raw["readiness"] = {"ai": ai}
    path.write_text(yaml.safe_dump(raw, sort_keys=False))


def test_every_term_gets_a_checklist(config):
    r = ready(config)
    assert [c["key"] for c in r["checks"]] == ["definition", "names", "synonyms", "datatype", "owner", "approved",
                                               "ai-checked", "disambiguated", "clean-text", "guidance"]
    assert set(r["assessed"]) == {T + x for x in ("vehicle", "truck", "van", "driver")}
    assert r["entities"] == {T + "van": ["approved"]}  # a draft
    fleet = r["modules"]["fleet"]
    # Four terms, eight checks each (the datatype check is for values only), and the module's guidance: Van isn't
    # approved, and the module has no guidance. A module check doesn't make a term not ready.
    assert (fleet["passed"], fleet["applicable"], fleet["ready"], fleet["total"]) == (31, 33, 3, 4)
    assert fleet["score"] == r["score"] == 0.939 and not fleet["complete"]
    assert fleet["gaps"]["guidance"] == 1 and fleet["items"]["guidance"] == ["no guidance yet"]
    assert fleet["gaps"]["approved"] == 1 and fleet["items"]["approved"] == ["Van (t:van)"]
    assert r["branches"] == {T + "vehicle": 1}  # the roll-up: a term below Vehicle isn't ready
    assert r["project"] == [{"key": "prefixes", "text": "One prefix for each namespace", "ok": True, "items": [],
                             "count": 0}]


def test_names_with_abbreviations_unless_the_vocabulary_names_them(config):
    edit(config, "driver", '"Driver"@en', '"HGV driver"@en')
    edit(config, "van", '"Van"@en', '"Van qty."@en')
    r = ready(config)
    assert "names" in r["entities"][T + "driver"] and "names" in r["entities"][T + "van"]
    # Once the vocabulary says what HGV means (another term's other name), the name is fine.
    edit(config, "truck", '"lorry"@en', '"lorry"@en, "HGV"@en')
    assert "names" not in ready(config)["entities"].get(T + "driver", [])
    # A name that is only an acronym: spell it out, and keep the acronym as an other name.
    edit(config, "driver", '"HGV driver"@en', '"HGVD"@en')
    assert "names" in ready(config)["entities"][T + "driver"]
    rubric(config, allow=["HGVD"])  # unless the project allows it
    assert "names" not in ready(config)["entities"].get(T + "driver", [])


def test_other_names_belong_to_one_term(config):
    edit(config, "van", 'skos:definition', 'skos:altLabel "lorry"@en ;\n    skos:definition')
    r = ready(config)
    assert "synonyms" in r["entities"][T + "van"] and "synonyms" in r["entities"][T + "truck"]
    assert r["modules"]["fleet"]["gaps"]["synonyms"] == 2


def test_owner_definition_and_prefixes(config):
    raw = yaml.safe_load((config.root / "ontology.yaml").read_text())
    raw["modules"][0]["steward"] = ""
    (config.root / "ontology.yaml").write_text(yaml.safe_dump(raw, sort_keys=False))
    edit(config, "van", 'skos:definition "A small motor vehicle for transporting goods."@en ;\n', "")
    edit(config, "truck", "@prefix skos:", "@prefix sk: <http://www.w3.org/2004/02/skos/core#> .\n@prefix skos:")
    r = ready(config)
    assert r["modules"]["fleet"]["gaps"]["owner"] == 4
    assert "definition" in r["entities"][T + "van"]
    [p] = r["project"]
    assert not p["ok"] and p["items"] == ["sk, skos for http://www.w3.org/2004/02/skos/core#"]


def test_ai_text_nobody_checked_until_the_term_is_approved(config):
    from rdflib import URIRef
    from rdflib.namespace import SKOS

    project = load_project(config)

    text = str(project.data.value(URIRef(T + "van"), SKOS.definition))
    ttl = config.root / "vocab" / "fleet" / "van.ttl"
    proposal = prov.Record(entity=T + "van", field="definition", text=text, task="proposal", model="m",
                           lang="en", source="termloom ai serve", date="2026-12-11")
    for path, body in prov.files_for(config, {ttl: [proposal]}).items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body)
    assert ready(config)["entities"][T + "van"] == ["approved", "ai-checked"]
    edit(config, "van", "admsstatus:UnderDevelopment", "admsstatus:Completed")
    assert T + "van" not in ready(config)["entities"]
    # Accepted by a person (an issue, the editor): checked, whatever the status.
    edit(config, "van", "admsstatus:Completed", "admsstatus:UnderDevelopment")
    accepted = prov.Record(**{**proposal.__dict__, "accepted_by": "Pat", "source": "issue #3"})
    for path, body in prov.files_for(config, {ttl: [accepted]}).items():
        path.write_text(body)
    assert ready(config)["entities"][T + "van"] == ["approved"]


def test_retired_terms_are_left_out(config):
    edit(config, "van", "admsstatus:UnderDevelopment", "admsstatus:Deprecated")
    r = ready(config)
    assert T + "van" not in r["assessed"] and r["score"] == 0.96 and r["modules"]["fleet"]["complete"]


def test_the_rubric(config):
    rubric(config, checks=["definition", "approved"], minimum=90)
    r = ready(config)
    assert [c["key"] for c in r["checks"]] == ["definition", "approved"] and r["project"] == []
    assert r["minimum"] == 90 and r["score"] == 0.875
    for bad, message in [({"checks": ["nonsense"]}, "no check 'nonsense'"), ({"minimum": 120}, "percentage"),
                         ({"allow": "SKU"}, "list of abbreviations")]:
        rubric(config, **bad)
        with pytest.raises(ConfigError, match=message):
            load_config(config.root)


def test_the_command(config, capsys):
    root = str(config.root)
    assert main(["-C", root, "guide", "--ai"]) == 0
    out = capsys.readouterr().out
    assert "Ready for data and AI: 94% of the checks pass; 3 of 4" in out and "✗ Is approved: 1 not approved" in out
    assert "✗ The module has guidance, within its budget: no guidance yet" in out
    assert "Van (t:van)" in out
    # Below the minimum, the exit code says so (for CI).
    assert main(["-C", root, "guide", "--ai", "--minimum", "99"]) == 1
    assert "The minimum is 99%: not met." in capsys.readouterr().out
    rubric(config, minimum=90)
    assert main(["-C", root, "guide", "--ai", "fleet", "--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert data["met"] is True and data["entities"][T + "van"] == ["approved"] and data["entities"][T + "truck"] == []
    assert main(["-C", root, "guide", "--ai", "--format", "markdown"]) == 0
    md = capsys.readouterr().out
    assert md.startswith("## Ready for data and AI") and "| Fleet | 94% | 3 of 4 | ✓ | ✓ | ✓ | ✓ | ✓ | 1 | ✓ | ✓ | ✓ | ✗ |" in md
    assert main(["-C", root, "guide", "--ai", "--format", "markdown"]) == 0  # --ai is the only checklist, so it may be left out
    assert capsys.readouterr().out == md


def test_render_without_modules():
    empty = {"checks": [], "project": [], "minimum": None, "score": None, "passed": 0, "applicable": 0, "ready": 0,
             "total": 0, "modules": {}, "entities": {}, "assessed": {}, "branches": {}}
    assert "–" in render_ai_readiness(empty, {})


# -- the website ----------------------------------------------------------------------------------------------


def test_the_website_shows_it(config, tmp_path):
    from urllib.parse import unquote

    from termloom.publishing.site import SiteBuilder
    from termloom.publishing.site_html import badge

    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    page = (out / "m" / "fleet" / "progress.html").read_text()
    assert "Ready for data and AI: <strong>94%</strong> · 3 of 4" in page
    assert "The module has guidance, within its budget <span class=\"muted small\">· no guidance yet</span>" in page
    # A gap count opens the editor's Find and filter (the site has the editor: the project is on GitHub).
    link = next(x for x in page.split('href="')[1:] if x.startswith("../../edit/#facets="))
    state = json.loads(unquote(link[len("../../edit/#facets="):link.index('"')]))
    assert state == {"title": "Fleet: not approved", "filters": {"module": ["fleet"], "ready": ["approved"]}}
    # Branches: Vehicle's has a term that isn't ready (Van); Driver's is ready.
    branches = page[page.index("<h2>Branches"):]
    assert "Vehicle</a> <span class=\"muted small\">1 not ready" in branches.replace("\n", "")
    home = (out / "index.html").read_text()  # for readers: a link, no score
    assert '<a href="progress.html">How far it is</a>' in home and "94%" not in home
    overview = (out / "progress.html").read_text()
    assert 'href="m/fleet/progress.html">Fleet</a>' in overview and "94%" in overview
    assert 'href="fleet/progress.html"' in (out / "m" / "fleet.html").read_text()
    data = json.loads((out / "api" / "readiness.json").read_text())
    assert data["score"] == 0.939 and data["entities"][T + "van"] == ["approved"] and data["met"] is None
    assert json.loads((out / "api" / "index.json").read_text())["readiness"] == "api/readiness.json"
    assert "ready for AI: 94%" in (out / "badges" / "ai-ready.svg").read_text()
    assert 'fill="#4c1"' in badge("x", 0.95) and 'fill="#dfb317"' in badge("x", 0.75)
    assert 'fill="#e05d44"' in badge("x", 0.95, minimum=98) and "–" in badge("x", None)
