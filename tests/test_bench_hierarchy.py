"""bench/hierarchy.py, without asking any model: the questions and their answers, and what each way tells."""

import importlib.util
import json
import re
from pathlib import Path

import pytest

from termloom.apps import mcp
from termloom.files.config import load_config

BENCH = Path(__file__).parents[1] / "bench"
spec = importlib.util.spec_from_file_location("bench_hierarchy", BENCH / "hierarchy.py")
assert spec and spec.loader
bench = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bench)
QUESTIONS = {q["id"]: q for q in bench.questions()}
GIVEN = bench.read("vocabulary.yaml")
TERMS = {t["id"]: t for t in GIVEN["terms"]}


def above(name: str) -> list[str]:
    """The term and what is broader, up to the top."""
    return [name, *(above(TERMS[name]["under"]) if "under" in TERMS[name] else [])]


def test_the_questions_are_of_the_kind_they_say():
    assert [sum(q["kind"] == k for q in QUESTIONS.values()) for k in bench.KINDS] == [8, 8, 8, 6]
    known = {x["id"] for x in (*GIVEN["terms"], *GIVEN["classes"], *GIVEN["properties"])}
    for q in QUESTIONS.values():
        assert set(q["uses"]) <= known, q["id"]
        if q["kind"] in ("named", "unnamed"):
            steps = [(TERMS[x]["definition"], TERMS[TERMS[x]["under"]]["name"]) for x in q["uses"]]
            named = [broader.lower() in definition.lower() for definition, broader in steps]
            assert all(named) == (q["kind"] == "named"), (q["id"], steps)


@pytest.mark.parametrize(("name", "broader", "counts"), [
    ("access-platforms", "access-platform", True), ("compactors", "compactor", True), ("rental-charges", "rental-charge", True),
    ("powered", "powered-machine", True), ("wear", "wear", True), ("trade-customers", "trade-customer", True),
    ("earthmovers", "earthmover", True), ("site-supplies", "site-supply", True), ("powered-and-not", "powered-machine", True),
    ("service-charges", "service-charge", True), ("revenue", "penalty", False), ("customer-damage", "customer-damage", True),
    ("deposits", "public-customer", False)])
def test_the_answer_follows_from_the_hierarchy(name, broader, counts):
    by_name = {t["name"].lower(): t["id"] for t in GIVEN["terms"]}
    listed = [(by_name[n.strip()], int(x)) for n, x in re.findall(r"([a-z ]+) (\d+)[,.]", QUESTIONS[name]["question"].split(": ", 1)[1])]
    assert len(listed) >= 5 and sum(x for t, x in listed if (broader in above(t)) == counts) == QUESTIONS[name]["right"]


def test_the_inspections_follow_from_the_rule_of_the_broadest_machine():
    each = {t: 4 if "powered-machine" in above(t) else 1 for t in ("roller", "road-plate", "wheel-loader", "generator")}
    assert 14 * each["roller"] + 10 * each["road-plate"] == QUESTIONS["roller-inspections"]["right"]
    assert 5 * each["wheel-loader"] + 12 * each["generator"] == QUESTIONS["loader-inspections"]["right"]


@pytest.mark.parametrize("way", bench.WAYS)
def test_each_way_tells_what_it_says_and_no_more(tmp_path, way):
    s = mcp.Server(load_config(bench.make_project(tmp_path / "project", way)))
    try:
        roller, boom = s.tool_get_term(term="Roller"), s.tool_get_term(term=bench.BASE + "boom-lift")
        packs = "".join(s.tool_get_context_pack(module=m)["text"] for m in GIVEN["modules"])
        assert roller["definitions"]["en"] == TERMS["roller"]["definition"]
        assert bool(roller["broader"]) == ("Compactor" in json.dumps(roller["where"])) == ("A kind of:" in packs) == (way != "words")
        assert bool(boom["classes"]) == ("## Classes" in packs) == (way == "classes")
        assert all(t["definition"] in packs and t.get("rule", "") in packs for t in GIVEN["terms"])
        if way == "classes":
            lift = json.dumps(s.tool_get_term(term=bench.BASE + "ontology/BoomLift")["summary"])
            assert "exactly 4 Anchor point" in lift
    finally:
        s.close()


def test_the_report_counts_by_kind():
    rows = [{"id": "wear", "kind": "named", "way": w, "how": h, "answer": a, "calls": [], "dollars": 0.0}
            for w, h, a in (("words", "no answer", None), ("terms", "right", 35), ("classes", "wrong", 46))]
    text = bench.report(rows)
    assert "| named | 0 of 1" in text and "| Said it didn't know | 1 | 0 | 0 |" in text
    assert "- wear (named): words 0/1 ['None'], terms 1/1, classes 0/1 ['46']" in text
