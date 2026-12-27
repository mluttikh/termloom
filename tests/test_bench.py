"""The measurement in bench/, without asking any model: the questions, what the model is told in each way, and the counting."""

import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from termloom.apps import mcp
from termloom.files.config import load_config

BENCH = Path(__file__).parents[1] / "bench"
spec = importlib.util.spec_from_file_location("bench_ask", BENCH / "ask.py")
assert spec and spec.loader
ask = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ask)
QUESTIONS = ask.questions()


def test_the_questions_tell_the_old_text_from_the_new():
    assert len({q["id"] for q in QUESTIONS}) == len(QUESTIONS) == 16
    assert sum("old" not in q for q in QUESTIONS) == 4
    for q in QUESTIONS:
        assert q["before"] != q["after"] and q["right"] != q.get("old"), q["id"]
        assert f"[[{q['id']}" in q["article"], q["id"]
        assert q["name"].lower() not in (q["before"] + q["after"]).lower(), q["id"]


@pytest.fixture(scope="module")
def project(tmp_path_factory):
    return ask.make_project(tmp_path_factory.mktemp("bench") / "project")


def test_every_article_is_out_of_date_and_the_model_can_find_all_it_needs(project):
    s = mcp.Server(load_config(project))
    try:
        for q in QUESTIONS:
            got = s.tool_get_article(article=f"transport/{q['id']}")
            [change] = got["changes"]
            assert (change["before"], change["after"]) == ([q["before"]], [q["after"]]), q["id"]
            assert "stale" in got and "changes" not in ask.told(got, "warning") and "stale" in ask.told(got, "warning")
            assert not {"stale", "changes"} & set(ask.told(got, "nothing")) and ask.told(got, "texts") == got
            assert q["after"] in json.dumps(s.tool_get_term(term=q["name"]))  # in every way
    finally:
        s.close()


@pytest.mark.parametrize("way", ask.WAYS)
def test_the_server_says_only_what_belongs_to_the_way(project, way):
    import subprocess
    import sys

    asked = [("tools/list", {}), *(("tools/call", {"name": n, "arguments": a}) for n, a in (
        ("get_article", {"article": "transport/free-time"}), ("search_articles", {"query": "free time"}), ("get_term", {"term": "Free time"})))]
    lines = "".join(json.dumps({"jsonrpc": "2.0", "id": i, "method": m, "params": p}) + "\n" for i, (m, p) in enumerate(asked))
    r = subprocess.run([sys.executable, str(BENCH / "ask.py"), "--serve", str(project), "--way", way], input=lines, capture_output=True, text=True, timeout=60)
    out = r.stdout.lower()
    assert len(out.splitlines()) == 4 and "80 euros a day" in out, r.stderr
    assert ("`changes`" in out) == (way == "texts") == ("7 days after unloading" in out)
    assert ("changed on 1 dec 2026" in out) == (way != "nothing") == ("out of date" in out)


def test_answers_are_judged_and_counted(tmp_path):
    q = QUESTIONS[0]
    assert [ask.judge(q, f"So.\nANSWER: {x}") for x in ("400", "**160**", "€ 1,400.50", "")] == ["right", "old", "wrong", "no answer"]
    assert ask.answer_in("ANSWER: 1\nANSWER: 1,400.50") == 1400.5
    out = tmp_path / "x.jsonl"
    asked = []

    def model(q, way):
        asked.append((q["id"], way))
        if len(asked) > 60:
            raise ask.Refused("51% of the plan's limit is used")
        return {"how": "right" if way == "texts" else "old", "calls": [["get_article", {}]]}

    assert "51%" in ask.run(model, out, times=2, jobs=1) and len(ask.read(out)) == 60
    asked.clear()
    assert ask.run(model, out, times=2, jobs=1) == "" and len(asked) == 36  # it goes on where it was
    assert "| `texts` | 24 of 24 (100%, 86% to 100%) | 0 of 24" in ask.report(ask.read(out))


def test_claude_code_is_asked_on_the_plan_only(tmp_path, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    events = [{"type": "system", "subtype": "init", "apiKeySource": "none", "mcp_servers": [{"status": "connected"}]},
              {"type": "rate_limit_event", "rate_limit_info": {"utilization": 0.6}},
              {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "mcp__termloom__get_article", "input": {}}]}},
              {"type": "result", "subtype": "success", "result": "ANSWER: 400", "total_cost_usd": 0.01}]
    given = {}

    def start(command, **how):
        given.update(how, command=command)
        return SimpleNamespace(stdout="\n".join(map(json.dumps, events)), stderr="")

    claude = ask.ClaudeCode("m", "medium", 0.5, tmp_path, start)
    got = claude(QUESTIONS[0], "warning")
    assert (got["how"], got["calls"]) == ("right", [["get_article", {}]])
    assert "ANTHROPIC_API_KEY" not in given["env"] and "warning" in " ".join(given["command"])
    with pytest.raises(ask.Refused, match="60% of the plan"):
        claude(QUESTIONS[0], "warning")
    events[0]["apiKeySource"] = "user"
    with pytest.raises(ask.Refused, match="API key"):
        ask.ClaudeCode("m", "medium", 0.5, tmp_path, start)(QUESTIONS[0], "warning")
