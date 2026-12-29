"""U3: the usage log termloom ai serve keeps when its user switches it on (usage_log.py), and termloom ai gaps (gaps.py):
what AI assistants looked for and didn't find, for the stewards. Off by default; kept on this computer only."""

import json
import shutil
from datetime import timedelta
from pathlib import Path

import pytest
from test_mcp import failing, rpc, tool

from termloom.apps import mcp
from termloom.apps.cli import main
from termloom.apps.gaps import gaps, render
from termloom.files.config import load_config
from termloom.services import usage_log

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
ACME = "https://example.org/acme/def/"


@pytest.fixture
def project(tmp_path):
    root = tmp_path / "acme"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    return root


def serving(root, mode="text"):
    log = usage_log.UsageLog(root, mode) if mode else None
    s = mcp.Server(load_config(root), usage=log)
    rpc(s, "initialize", {"protocolVersion": "2025-06-18", "clientInfo": {"name": "test-agent", "version": "1"}})
    return s


def ask(s):
    """An assistant's session: two searches for a word the vocabulary hasn't, one it has, a term that isn't there,
    one with an e-mail address in it, and a report."""
    tool(s, "search_terms", query="lorry")
    tool(s, "search_terms", query="Lorry ")
    tool(s, "search_terms", query="pallet")
    failing(s, "get_term", term="Hovercraft")
    tool(s, "search_terms", query="shipments of jan.devries@acme.example")
    return tool(s, "report_feedback", kind="unclear", about="Cross-dock",
                text="Can't tell a cross-dock from a warehouse when goods stay two days.")


def test_the_log_is_off_unless_switched_on(project):
    s = serving(project, mode=None)
    try:
        tool(s, "search_terms", query="lorry")
        names = [t["name"] for t in s.tools()]
        init = rpc(s, "initialize", {"protocolVersion": "2025-06-18"})["result"]["instructions"]
    finally:
        s.close()
    assert "report_feedback" not in names and "report_feedback" not in init
    assert not (project / usage_log.FILE).exists()
    assert "Nothing in the usage log" in render(gaps(load_config(project)))


def test_what_is_asked_is_kept_on_this_computer(project):
    s = serving(project)
    try:
        assert "report_feedback" in [t["name"] for t in s.tools()]
        init = rpc(s, "initialize", {"protocolVersion": "2025-06-18", "clientInfo": {"name": "test-agent", "version": "1"}})
        assert "report_feedback" in init["result"]["instructions"]
        reported = ask(s)
    finally:
        s.close()
    assert reported["recorded"] and reported["about"] == ACME + "cross-dock"
    log = project / usage_log.FILE
    assert (log.parent / ".gitignore").read_text() == "*\n"  # never committed
    entries = [json.loads(x) for x in log.read_text().splitlines()]
    assert [e["tool"] for e in entries] == ["search_terms"] * 3 + ["get_term", "search_terms", "report_feedback"]
    assert entries[0]["asked"] == "lorry" and entries[0]["missed"] and entries[0]["client"] == "test-agent 1"
    assert entries[2]["found"][0]["iri"] == ACME + "pallet" and "missed" not in entries[2]
    assert entries[3]["missed"] and "Hovercraft" in entries[3]["error"]
    assert entries[4]["asked"] == "shipments of [removed]" and "jan.devries" not in log.read_text()


def test_gaps_says_what_was_missed_and_who_looks_at_it(project, capsys):
    s = serving(project)
    try:
        ask(s)
    finally:
        s.close()
    report = gaps(load_config(project))
    assert report["calls"] == 5
    assert [(m["asked"], m["times"]) for m in report["missed"]][:2] == [("lorry", 2), ("Hovercraft", 1)]
    [group] = report["feedback"]
    assert (group["module"], group["steward"]) == ("warehousing", load_config(project).module("warehousing").steward)
    assert group["items"][0]["name"] == "Cross-dock" and group["items"][0]["kind"] == "unclear"
    assert report["most_asked"][0]["name"] == "Pallet"
    text = render(report)
    assert "Asked for, but not found:" in text and "2× lorry" in text and "Reported by assistants:" in text
    assert "unclear: Cross-dock: Can't tell a cross-dock" in text
    assert main(["-C", str(project), "ai", "gaps", "--json"]) == 0
    assert json.loads(capsys.readouterr().out)["calls"] == 5


def test_counts_keep_no_text(project):
    s = serving(project, "counts")
    try:
        ask(s)
    finally:
        s.close()
    text = (project / usage_log.FILE).read_text()
    assert "lorry" not in text and "Hovercraft" not in text and "cross-dock from a warehouse" not in text
    report = gaps(load_config(project))
    assert report["missed"] == [] and report["missed_without_text"] == 4
    assert "4 more found nothing; what was asked isn't kept" in render(report)


def test_old_lines_are_dropped(project, monkeypatch):
    s = serving(project)
    try:
        tool(s, "search_terms", query="lorry")
    finally:
        s.close()
    later = usage_log.now() + timedelta(days=31)
    monkeypatch.setattr(usage_log, "now", lambda: later)
    import termloom.apps.gaps as g
    monkeypatch.setattr(g, "now", lambda: later)
    usage_log.UsageLog(project)  # a server starting a month later
    assert (project / usage_log.FILE).read_text() == ""
    assert gaps(load_config(project))["calls"] == 0
