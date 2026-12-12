"""Experts (R9.1): the people to ask about a term, as dcat:contactPoint <https://github.com/name>. On the page with
the module's steward, in the page's JSON and termloom mcp, in spreadsheets and Suggest mode, mentioned on
feedback issues and pull requests (their approval isn't needed), checked, and an optional readiness check."""

import subprocess

import pytest
import yaml
from rdflib import URIRef

from termloom import mcp
from termloom.config import load_config
from termloom.diff import compute_changes
from termloom.experts import handle, iri_of, parse
from termloom.namespaces import DCAT
from termloom.pipeline import ai_readiness
from termloom.project import load_project, load_project_at_revision
from termloom.routing import MINOR, render_route, route
from termloom.site import SiteBuilder
from termloom.spreadsheet import VERSION, apply_import, export, plan_import
from termloom.suggestions import parse_changes
from termloom.triage import triage
from termloom.validate import validate

T = "https://example.org/test/"
ANA = "https://github.com/ana-ops"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


def experts(config, name: str, *who: str) -> None:
    """Gives a term of the test project (vocab/fleet/<name>.ttl) these experts (IRIs)."""
    path = config.root / "vocab" / "fleet" / f"{name}.ttl"
    text = path.read_text(encoding="utf-8")
    if "@prefix dcat:" not in text:
        text = "@prefix dcat: <http://www.w3.org/ns/dcat#> .\n" + text
    objects = ", ".join(f"<{w}>" if w.startswith(("http", "mailto")) else f'"{w}"' for w in who)
    path.write_text(text.replace("a skos:Concept ;\n", f"a skos:Concept ;\n    dcat:contactPoint {objects} ;\n", 1),
                    encoding="utf-8")


def git(root, *args):
    subprocess.run(["git", "-c", "user.email=t@example.org", "-c", "user.name=t", *args], cwd=root, check=True,
                   capture_output=True)


def table(sheet):
    return [list(sheet.columns), *[list(r) for r in sheet.rows]]


def test_how_experts_are_written_and_shown():
    assert handle(ANA) == "@ana-ops" and iri_of("@ana-ops") == ANA and iri_of("ana-ops") == ANA
    assert handle("https://github.com/orgs/acme/teams/fleet") == "@acme/fleet"
    assert iri_of("@acme/fleet") == "https://github.com/orgs/acme/teams/fleet"
    assert iri_of("ana@example.org") == "mailto:ana@example.org" and handle("mailto:ana@example.org") == "ana@example.org"
    assert iri_of("Ana from operations") == "" and parse("@a; @b,\n@c") == ["@a", "@b", "@c"]
    ghes = "https://github.acme.example"  # GitHub Enterprise Server: its own users
    assert iri_of("@ana", ghes) == ghes + "/ana" and handle(ghes + "/ana", ghes) == "@ana"
    assert handle(ANA, ghes) == ANA


def test_the_page_says_whom_to_ask_and_the_json_has_experts_and_stewards(config, tmp_path):
    experts(config, "truck", ANA)
    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    page = (out / "c" / "truck.html").read_text(encoding="utf-8")
    assert ('<p class="ask" id="ask"><span class="label">Ask about this term</span> <a href="https://github.com/ana-ops" '
            'rel="noopener">@ana-ops</a> (expert) · <a href="https://github.com/fleet-owner" rel="noopener">@fleet-owner</a> '
            "(steward of Fleet)</p>") in page
    van = (out / "c" / "van.html").read_text(encoding="utf-8")
    assert '<p class="ask muted small" id="ask">' in van and "@ana-ops" not in van  # not taken over by narrower terms
    server = mcp.Server(load_config(config.root))
    try:
        term = mcp.handle(server, {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {
            "name": "get_term", "arguments": {"term": T + "truck"}}})["result"]["structuredContent"]
        assert term["experts"] == ["@ana-ops"] and term["stewards"] == ["@fleet-owner"]
    finally:
        server.close()


def test_more_than_three_experts_or_one_that_is_text_is_warned_about(config):
    experts(config, "truck", *(f"https://github.com/p{i}" for i in range(4)))
    experts(config, "van", "Ana from operations")
    found = {i.rule: i for i in validate(load_project(config)) if i.rule in ("many-experts", "expert-not-a-link")}
    assert "has 4 experts (@p0, @p1, @p2, @p3)" in found["many-experts"].message
    assert "is text, not a link" in found["expert-not-a-link"].message


def test_the_spreadsheet_has_an_experts_column(config):
    project = load_project(config)
    tbl = table(export(project, ["fleet"]))
    col = tbl[0].index("experts")
    row = next(r for r in tbl[1:] if r[0] == "truck")
    before = row[tbl[0].index(VERSION)]
    row[col] = "@ana-ops; @acme/fleet"
    plan = plan_import(project, tbl, "fleet")
    assert [c.sentence() for c in plan.changes] == ["Truck: experts changed"]
    apply_import(plan)
    g = load_project(load_config(config.root)).data
    assert set(g.objects(URIRef(T + "truck"), DCAT.contactPoint)) == {URIRef(ANA), URIRef("https://github.com/orgs/acme/teams/fleet")}
    again = table(export(load_project(config), ["fleet"]))
    truck = next(r for r in again[1:] if r[0] == "truck")
    assert truck[col] == "@acme/fleet; @ana-ops" and truck[again[0].index(VERSION)] != before
    truck[col] = "Ana from operations"
    assert "not a GitHub user or team" in plan_import(load_project(config), again, "fleet").problems[0]


def test_suggest_mode_adds_and_removes_experts():
    [add, remove] = parse_changes('- Add expert: "@ana-ops"\n- Remove expert: "@bo"')
    assert (add.op, add.field, add.value, remove.op) == ("add", "expert", "@ana-ops", "remove")


def test_feedback_mentions_the_experts_and_still_assigns_the_steward(config):
    experts(config, "truck", ANA, "https://github.com/fleet-owner")
    result = triage(load_project(config), "### Term\n\nhttps://example.org/test/truck")
    assert result.assignee == "fleet-owner" and result.experts == ["@ana-ops"]
    assert "@ana-ops, who knows this term well: could you have a look?" in result.message


def test_the_pull_request_asks_the_experts_without_needing_their_approval(config):
    experts(config, "truck", ANA)
    git(config.root, "init", "-q")
    git(config.root, "add", ".")
    git(config.root, "commit", "-qm", "base")
    path = config.root / "vocab" / "fleet" / "truck.ttl"
    path.write_text(path.read_text(encoding="utf-8").replace("a skos:Concept ;\n", 'a skos:Concept ;\n    skos:altLabel "HGV"@en ;\n', 1),
                    encoding="utf-8")
    base, head = load_project_at_revision(config, "HEAD"), load_project(config)
    r = route(base, head, compute_changes(base, head), [])
    assert r.level == MINOR and r.experts == {"@ana-ops": ["Truck"]}
    assert "Experts on these terms, could you have a look? @ana-ops (Truck). Your approval isn't required." in render_route(config, r)


def test_the_expert_check_counts_only_when_named(config):
    assert "expert" not in [c["key"] for c in ai_readiness(load_project(config))["checks"]]
    raw = yaml.safe_load((config.root / "ontology.yaml").read_text())
    raw["readiness"] = {"ai": {"checks": ["definition", "expert"]}}
    (config.root / "ontology.yaml").write_text(yaml.safe_dump(raw, sort_keys=False))
    experts(config, "truck", ANA)
    r = ai_readiness(load_project(load_config(config.root)))
    assert [c["key"] for c in r["checks"]] == ["definition", "expert"]
    assert sorted(r["modules"]["fleet"]["items"]["expert"]) == ["Driver (t:driver)", "Van (t:van)", "Vehicle (t:vehicle)"]
