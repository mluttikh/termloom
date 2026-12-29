"""Where AI-drafted text came from (provenance.py): recorded when a person accepts it, marked on the website while
it is as accepted, and checked on pull requests."""

import json
import subprocess

import pytest
import yaml
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import SKOS
from test_suggestions import accept, branch_file, gh  # noqa: F401 - the fixture

from termloom.apps.cli import main
from termloom.apps.editing import LocalEditor, blob_sha
from termloom.files.fmt import format_text
from termloom.files.project import load_project
from termloom.model import provenance as prov
from termloom.services import ai
from termloom.services.suggestions import parse_suggestion

T = "https://example.org/test/"
VAN = URIRef(T + "van")
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


def ai_issue(config, draft, model="claude-opus-5-5"):
    made = ai.issue(ai.Context(load_project(config)), draft, model, by="steward")
    return made["body"], made["title"], [x for x in made["labels"] if x != "feedback"]


def record(**kw) -> prov.Record:
    return prov.Record(**{"entity": str(VAN), "field": "definition", "lang": "en", "text": "x", "task": "definition",
                          "model": "m", **kw})


def git(root, *args) -> str:
    return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, check=True).stdout


# -- records ------------------------------------------------------------------------------------------------------


def test_a_record_holds_while_the_text_is_as_accepted():
    g = Graph()
    g.add((VAN, SKOS.definition, Literal("A small truck.", lang="en")))
    assert record(text="A small truck.").holds(g)
    assert not record(text="A small truck").holds(g)  # a person changed it: theirs now
    assert not record(text="A small truck.", lang="nl").holds(g)
    g.add((VAN, SKOS.broader, URIRef(T + "vehicle")))
    assert record(field="broader", lang="", text=T + "vehicle").holds(g)


def test_records_are_kept_as_yaml_and_a_new_text_replaces_the_old_record(config):
    ttl = config.root / "vocab" / "fleet" / "van.ttl"
    files = prov.files_for(config, {ttl: [record(text="first", date="2026-12-01")]})
    [(path, text)] = files.items()
    assert path == config.root / "provenance" / "vocab" / "fleet" / "van.yaml"
    path.parent.mkdir(parents=True)
    path.write_text(text, encoding="utf-8")
    assert text.startswith("# Text in this term's file that AI drafted")
    assert prov.read(path) == [record(text="first", date="2026-12-01")]  # a date stays text
    again = prov.files_for(config, {ttl: [record(text="second"), record(field="synonym", text="lorry")]})[path]
    assert [(r.field, r.text) for r in prov._parse(again)] == [("definition", "second"), ("synonym", "lorry")]


def test_a_new_definition_keeps_the_record_of_a_definition_that_stays(config):
    """A term may have several definitions: only the record of the one that was replaced goes."""
    ttl = config.root / "vocab" / "fleet" / "van.ttl"
    for path, text in prov.files_for(config, {ttl: [record(text="stays")]}).items():
        path.parent.mkdir(parents=True)
        path.write_text(text, encoding="utf-8")
    van = "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n<%svan> skos:definition %s ."
    now = {ttl: van % (T, '"stays"@en, "new"@en')}
    [text] = prov.files_for(config, {ttl: [record(text="new")]}, texts=now).values()
    assert [r.text for r in prov._parse(text)] == ["stays", "new"]
    now = {ttl: van % (T, '"new"@en')}
    [text] = prov.files_for(config, {ttl: [record(text="new")]}, texts=now).values()
    assert [r.text for r in prov._parse(text)] == ["new"]


def test_a_rename_keeps_the_old_name_as_a_synonym_but_it_isnt_new_text():
    before, after = Graph(), Graph()
    before.add((VAN, SKOS.prefLabel, Literal("Van", lang="en")))
    after.add((VAN, SKOS.prefLabel, Literal("Delivery van", lang="en")))
    after.add((VAN, SKOS.altLabel, Literal("Van", lang="en")))
    assert prov.added_texts(before, after) == [(VAN, "name", "en", "Delivery van")]


# -- accepting AI text ----------------------------------------------------------------------------------------------


def test_an_accepted_ai_suggestion_carries_its_record_and_the_trailer(gh, config):  # noqa: F811
    draft = ai.Draft("definition", VAN, value="A small motor vehicle for carrying goods.", why="usage")
    n, log = accept(gh, config, *ai_issue(config, draft))
    assert any("pull request" in line for line in log), log
    [rec] = yaml.safe_load(branch_file(gh, n, "provenance/vocab/fleet/van.yaml"))
    assert rec == {"entity": str(VAN), "field": "definition", "text": "A small motor vehicle for carrying goods.",
                   "task": "definition", "model": "claude-opus-5-5", "lang": "en",
                   "prompt": rec["prompt"], "source": f"issue #{n}", "accepted_by": "steward", "date": prov.today()}
    assert rec["prompt"].startswith("termloom ") and rec["prompt"].endswith(" definition")
    head = gh.refs[f"heads/suggestion/issue-{n}"]
    assert gh.commits[head]["message"].rstrip().endswith("Updated-using: AI")


def test_an_ai_draft_a_person_changed_in_the_issue_is_theirs(gh, config):  # noqa: F811
    draft = ai.Draft("synonyms", VAN, values=["lorry", "panel truck"], why="usage")
    body, title, labels = ai_issue(config, draft)
    assert "sha=" in body
    project = load_project(config)
    assert not parse_suggestion(project, {"number": 1, "body": body, "title": title, "labels": labels}).ai_edited
    edited = body.replace("lorry; panel truck", "lorry; box truck")
    assert parse_suggestion(project, {"number": 1, "body": edited, "title": title, "labels": labels}).ai_edited
    n, _ = accept(gh, config, edited, title, labels)
    recs = yaml.safe_load(branch_file(gh, n, "provenance/vocab/fleet/van.yaml"))
    assert {r["text"] for r in recs} == {"lorry", "box truck"} and all(r["edited"] for r in recs)
    assert "changed by a person" in gh.commits[gh.refs[f"heads/suggestion/issue-{n}"]]["message"]


def test_drafts_used_in_the_editor_are_recorded_when_saved_as_they_are(config):
    path = config.root / "vocab" / "fleet" / "van.ttl"
    old = path.read_text(encoding="utf-8")
    g = Graph().parse(data=old, format="turtle")
    g.remove((VAN, SKOS.definition, None))
    g.add((VAN, SKOS.definition, Literal("A small motor vehicle for goods.", lang="en")))
    g.add((VAN, SKOS.altLabel, Literal("panel truck", lang="en")))
    text = format_text(config, g.serialize(format="turtle"))
    used = [{"entity": str(VAN), "field": "definition", "lang": "en", "text": "A small motor vehicle for goods.",
             "task": "definition", "model": "claude-opus-5-5"},
            {"entity": str(VAN), "field": "synonym", "lang": "en", "text": "lorry", "task": "synonyms",
             "model": "claude-opus-5-5"}]  # used, then changed to "panel truck" before saving: the person's
    LocalEditor(config).commit([{"path": "vocab/fleet/van.ttl", "text": text, "sha": blob_sha(old.encode())}], used)
    [rec] = prov.read(config.root / "provenance" / "vocab" / "fleet" / "van.yaml")
    assert (rec.field, rec.text, rec.source, rec.task) == ("definition", "A small motor vehicle for goods.",
                                                          "termloom edit", "definition")


# -- on the website -----------------------------------------------------------------------------------------------


def test_the_website_marks_ai_text_until_a_person_edits_it(config, tmp_path):
    project = load_project(config)
    definition = str(project.data.value(VAN, SKOS.definition))
    ttl = config.root / "vocab" / "fleet" / "van.ttl"
    for path, text in prov.files_for(config, {ttl: [
            record(text=definition, accepted_by="steward", date="2026-12-10", source="issue #4")]}).items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    site = tmp_path / "site"
    assert main(["-C", str(config.root), "build", "--out", str(site)]) == 0
    page = (site / "c" / "van.html").read_text(encoding="utf-8")
    assert "Drafted by AI (m): the definition. Accepted by steward on 2026-12-10." in page
    assert json.loads((site / "c" / "van.json").read_text())["ai"][0]["accepted_by"] == "steward"
    assert "Drafted by AI (m)" in (site / "llms-full.txt").read_text(encoding="utf-8")
    assert "Drafted by AI" not in (site / "c" / "truck.html").read_text(encoding="utf-8")

    ttl.write_text(ttl.read_text(encoding="utf-8").replace(definition, definition.rstrip(".") + ", in town."),
                   encoding="utf-8")
    assert main(["-C", str(config.root), "build", "--out", str(site)]) == 0  # only what changed
    assert "Drafted by AI" not in (site / "c" / "van.html").read_text(encoding="utf-8")
    assert json.loads((site / "c" / "van.json").read_text())["ai"] == []
    assert main(["-C", str(config.root), "ai", "record", "prune"]) == 0
    assert not (config.root / "provenance" / "vocab" / "fleet" / "van.yaml").exists()

    ttl.write_text(ttl.read_text(encoding="utf-8").replace(", in town.", "."), encoding="utf-8")
    for path, text in prov.files_for(config, {ttl: [record(text=definition, accepted_by="ann")]}).items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    assert main(["-C", str(config.root), "build", "--out", str(site)]) == 0
    assert "Accepted by ann." in (site / "c" / "van.html").read_text(encoding="utf-8")
    path.write_text(prov.text_of([record(text=definition, accepted_by="bob")]), encoding="utf-8")  # records alone
    assert main(["-C", str(config.root), "build", "--out", str(site)]) == 0
    assert "Accepted by bob." in (site / "c" / "van.html").read_text(encoding="utf-8")


# -- on pull requests ---------------------------------------------------------------------------------------------


def test_a_pull_request_with_ai_commits_must_record_their_text(config, capsys):
    root = config.root
    git(root, "init", "-q", "-b", "main")
    git(root, "config", "user.email", "s@example.org")
    git(root, "config", "user.name", "S")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "start")
    git(root, "checkout", "-qb", "change")
    ttl = root / "vocab" / "fleet" / "van.ttl"
    old = str(load_project(config).data.value(VAN, SKOS.definition))
    ttl.write_text(ttl.read_text(encoding="utf-8").replace(old, "Drafted by a model."), encoding="utf-8")
    git(root, "commit", "-qam", "A definition\n\nUpdated-using: AI")
    assert main(["-C", str(root), "ai", "record", "check", "--base", "main"]) == 1
    assert 'the definition (en) "Drafted by a model."' in capsys.readouterr().err

    for path, text in prov.files_for(config, {ttl: [record(text="Drafted by a model.")]}).items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "Its record")
    assert main(["-C", str(root), "ai", "record", "check", "--base", "main"]) == 0
    assert "1 commit brings in AI text; 1 of the texts still there has a record." in capsys.readouterr().out

    git(root, "reset", "-q", "--hard", "HEAD~1")  # without the record, but a person rewrote the text since
    ttl.write_text(ttl.read_text(encoding="utf-8").replace("Drafted by a model.", "Written by a person."),
                   encoding="utf-8")
    git(root, "commit", "-qam", "Better")
    assert main(["-C", str(root), "ai", "record", "check", "--base", "main"]) == 0
    git(root, "checkout", "-q", "main")
    assert main(["-C", str(root), "ai", "record", "check", "--base", "main"]) == 0
    assert "No commit after main" in capsys.readouterr().out


# -- the yield ----------------------------------------------------------------------------------------------------


def issue(n, kind, state="open", labels=(), body_extra="", reason=None, title=""):
    marker = f"<!-- termloom:ai model=m task={kind} prompt=termloom/0.1.0/{kind} sha=abc{body_extra} -->"
    return {"number": n, "title": title or f"[change] X: {kind} (AI)", "state": state, "state_reason": reason,
            "labels": [{"name": x} for x in ("feedback", "ai-suggestion", *labels)], "body": "...\n" + marker}


def test_the_yield_of_each_kind_of_ai_suggestion(config):
    issues = [
        issue(1, "definition", "closed", ["accepted"], " run=r1 answered=4 kept=3"),
        issue(2, "definition", "open", ["accepted"], " run=r1 answered=4 kept=3"),  # the same run: counted once
        issue(3, "definition", "closed", [], " run=r2 answered=2 kept=2"),  # declined
        issue(4, "definition", "open"),
        issue(5, "duplicate", "closed", reason="completed"),  # merged by hand: accepted
        issue(6, "duplicate", "closed", reason="not_planned"),
        {"number": 7, "title": "[new term] trailer (AI)", "state": "open", "labels": [{"name": "ai-suggestion"}],
         "body": "<!-- termloom:ai model=m -->"},  # an older issue: its kind from its title
        {"number": 8, "title": "A pull request", "pull_request": {}, "labels": [{"name": "ai-suggestion"}]},
    ]
    ttl = config.root / "vocab" / "fleet" / "van.ttl"
    project = load_project(config)
    definition = str(project.data.value(VAN, SKOS.definition))
    records = [record(text=definition, source="issue #1"),
               record(field="synonym", text="gone", task="synonyms", source="issue #9", edited=True),
               record(field="synonym", text="old", task="synonyms", source="termloom edit")]
    for path, text in prov.files_for(config, {ttl: records}).items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    questions = config.root / "questions" / "fleet.yaml"
    questions.parent.mkdir(exist_ok=True)
    questions.write_text("# Drafted by AI (m) [run q1: 2 of 3 answered passed termloom's checks]; ...\n"
                         "- question: Which trucks?\n  ai: m\n  query: SELECT * WHERE { ?s ?p ?o }\n"
                         "- question: Which vans?\n  ai: m\n- question: By hand?\n", encoding="utf-8")
    rows = {r.kind: r.to_dict() for r in prov.yield_of(config, project.data, issues)}
    d = rows["definition"]
    assert (d["answered"], d["kept"], d["first_pass"]) == (6, 5, 0.833)
    assert (d["offered"], d["accepted"], d["declined"], d["waiting"], d["acceptance"]) == (4, 2, 1, 1, 0.667)
    assert (d["recorded"], d["holding"], d["still_as_accepted"]) == (1, 1, 1.0)
    assert (rows["duplicate"]["accepted"], rows["duplicate"]["declined"]) == (1, 1)
    assert rows["new-term"]["waiting"] == 1
    s = rows["synonyms"]
    assert (s["edited"], s["in_editor"], s["recorded"], s["holding"]) == (1, 1, 2, 0)
    q = rows["question"]
    assert (q["answered"], q["kept"], q["offered"], q["accepted"], q["waiting"]) == (3, 2, 2, 1, 1)
    assert list(rows) == [*prov.KINDS, "proposal"]

    table = prov.render_yield(prov.yield_of(config, project.data, issues), "markdown")
    assert table.startswith("## Yield of AI suggestions") and "| Definitions | 83% of 6 | 4 | 2 | 0 | 1 | 1 | 67%" in table
    offline = prov.render_yield(prov.yield_of(config, project.data, None), github=False)
    assert "GitHub wasn't asked" in offline


def test_drafts_discarded_in_the_editor_are_counted_with_their_reason(config):
    """How many, of which kind and why: no text, no names. Records ignore the file; prune leaves it."""
    prov.record_discards(config, [{"task": "definition", "reason": "vague"}, {"task": "definition", "reason": "vague"},
                                  {"task": "synonyms", "reason": "meaning"}, {"task": "definition", "reason": "made-up"},
                                  {"task": "nonsense", "reason": "vague"}, "not a dict"])
    prov.record_discards(config, [{"task": "definition", "reason": "long"}])
    path = config.root / prov.PROV_DIR / prov.DISCARDS_FILE
    assert prov.discards(config) == {"definition": {"long": 1, "other": 1, "vague": 2}, "synonyms": {"meaning": 1}}
    assert "van" not in path.read_text().lower()
    project = load_project(config)
    assert prov.load(config) == [] and prov.prune(config, project.data) == [] and path.is_file()
    rows = {r.kind: r for r in prov.yield_of(config, project.data, [])}
    assert rows["definition"].discarded == 4
    assert prov.discarded_words(rows["definition"]) == "4 (2 too vague, 1 too long, 1 another reason)"
    assert "Discarded in the editor" in prov.render_yield(list(rows.values()), "markdown")


def test_a_run_of_ai_suggestions_says_how_much_passed_the_checks(config):
    from test_ai import assistant

    project = load_project(config)
    a, _ = assistant({"definitions": [{"id": "van", "definition": "A small truck.", "note": ""},
                                      {"id": "nonsense", "definition": "Not a term here.", "note": ""}]})
    [d] = ai.definitions(project, a, [VAN])
    assert a.tally == {"definition": [2, 1]}
    made = ai.issue(ai.Context(project), d, a.model, run=a.run, tally=a.tally["definition"])
    marker = ai.ai_marker(made["body"])
    assert (marker["task"], marker["run"], marker["answered"], marker["kept"]) == ("definition", a.run, "2", "1")
    issue = {**made, "number": 1, "state": "open", "labels": [{"name": x} for x in made["labels"]]}
    [row] = [r for r in prov.yield_of(config, project.data, [issue]) if r.kind == "definition"]
    assert (row.answered, row.kept, row.offered, row.waiting) == (2, 1, 1, 1)
