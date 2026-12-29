"""`termloom source collect` (changes/collect_sources.py, editor/sourcecollect.js): shows first, writes with --write."""

import pytest
from rdflib import Graph, URIRef
from rdflib.namespace import DCTERMS

from termloom.apps.cli import main
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.files.source_files import read_sources
from termloom.services.validate import validate

T, RULES = "https://example.org/test/", "https://trucks.example/rules"


@pytest.fixture
def repeated(config):
    root = config.root
    for name in ("truck", "van"):
        path = root / f"vocab/fleet/{name}.ttl"
        path.write_text(path.read_text() + f"\n<{T}{name}> <{DCTERMS.source}> <{RULES}> .\n")
    (root / "articles").mkdir()
    (root / "articles/late.md").write_text(
        f"---\nabout: truck\nchecked: 2026-12-01\n---\n# Late\n\nLate[^1].\n\n[^1]: The Office: [rules: for trucks]({RULES}), 3 May 2026, rule 3.\n", encoding="utf-8")
    return root


def texts(root):
    return {p.relative_to(root).as_posix(): p.read_text(encoding="utf-8") for p in root.rglob("*") if p.is_file() and p.suffix in (".md", ".ttl")}


def test_it_shows_first_and_then_writes(repeated, capsys):
    before = texts(repeated)
    assert main(["-C", str(repeated), "source", "collect", "--dry-run"]) == 0
    out = capsys.readouterr().out
    assert "rules-for-trucks: Rules: for trucks (webpage, a guess)" in out and "used by Truck, Van" in out and "in the article Late" in out
    assert "Would make 1 source file and change 3 files that use them." in out and "--dry-run" in out
    assert "Somebody checked" not in out  # how it names its sources isn't its text
    assert texts(repeated) == before

    assert main(["-C", str(repeated), "source", "collect", "rules-for-trucks=rules"]) == 0
    assert "Made 1 source file and changed 3 files that use them." in capsys.readouterr().out
    [source] = read_sources(repeated)
    assert source["key"] == "rules" and source["data"] == {"type": "webpage", "title": "Rules: for trucks", "publisher": "The Office", "date": "2026-05-03", "url": RULES}
    assert "Late[^1].\n\n[^1]: [@rules], rule 3.\n" in texts(repeated)["articles/late.md"]
    g = Graph().parse(repeated / "vocab/fleet/van.ttl")
    assert list(g.objects(URIRef(T + "van"), DCTERMS.source)) == [URIRef(T + "sources/rules")]
    assert [i.message for i in validate(load_project(load_config(repeated))) if i.rule.startswith(("source", "article"))] == []

    assert main(["-C", str(repeated), "source", "collect"]) == 0
    assert "Nothing to change." in capsys.readouterr().out


def test_a_wrong_name_changes_nothing(repeated, capsys):
    before = texts(repeated)
    assert main(["-C", str(repeated), "source", "collect", "nothing"]) == 2
    assert "There is no 'nothing' in the list" in capsys.readouterr().err
    assert main(["-C", str(repeated), "source", "collect", "rules-for-trucks=../up"]) == 2
    assert texts(repeated) == before


def test_a_project_without_sources(config, capsys):
    assert main(["-C", str(config.root), "source", "collect"]) == 0
    assert capsys.readouterr().out == "Nothing to change.\n"
