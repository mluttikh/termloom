"""Accepted suggestions (feedback issues) become pull requests."""

import json
import re
import shutil
import subprocess
from urllib.parse import parse_qs, urlparse

import pytest
from fake_github import FakeGitHub
from rdflib import URIRef
from rdflib.namespace import SKOS

from termloom.adapters.github_api import GitHubAPI
from termloom.changes.spreadsheet import export, plan_import
from termloom.files.fmt import format_text
from termloom.files.project import load_project, load_texts
from termloom.model import engine
from termloom.model.engine import EDITOR
from termloom.model.project_data import editor_settings, snapshot
from termloom.services.proposals import suggestion as proposal
from termloom.services.suggestions import Plan, Suggestion, accept_hint, apply_suggestion, plan_change
from termloom.services.validate import validate

REPO = "acme/test-vocab"
T = "https://example.org/test/"
WEBSITE = ("---\n_Sent from the website by Ann, without a GitHub account. Reply here; the sender is not notified, "
           "so they may check back on this page._\n<!-- termloom:website-form -->")


def body(*sections, website=False):
    parts = [f"### {h}\n\n{v or '_No response_'}" for h, v in sections]
    parts += ["### Page\n\nhttps://example.org/site/c/x.html", "### Version\n\n_No response_"]
    return "\n\n".join(parts + ([WEBSITE] if website else []))


def change(term, what, suggestion, why="", website=False, current="..."):
    return body(("Term", f"{term.title()} ({T}{term})"), ("Current definition", current), ("What should change?", what),
                ("Your suggestion", suggestion), ("Why?", why), website=website)


def new_term(parent, label, definition, synonyms="", example=""):
    return body(("Broader term", parent), ("Name of the new term", label), ("What does it mean?", definition),
                ("Other names people use", synonyms), ("Example or source", example))


@pytest.fixture
def gh(config):
    fake = FakeGitHub(repo=REPO)
    files = {p.relative_to(config.root).as_posix(): p.read_text() for p in (config.root / "vocab").rglob("*.ttl")}
    fake.seed(files)
    fake.permissions = {"steward": "write", "reader": "read"}
    fake.labels.add("accepted")
    return fake


def accept(gh, config, issue_body, title, labels, by="steward", user="someone", user_id=0):
    n = gh.open_issue(issue_body, title, labels=[*labels, "feedback", "accepted"], user=user, user_id=user_id)
    api = GitHubAPI("https://api.example", "t", REPO, gh)
    log = apply_suggestion(api, config, load_project(config), n, by)
    return n, log


def branch_file(gh, n, path):
    tree = gh.trees[gh.commits[gh.refs[f"heads/suggestion/issue-{n}"]]["tree"]]
    return gh.blobs[tree[path]].decode()


def comment(gh, n):
    return gh.comments[n][-1]["body"]


def test_a_website_suggestion_becomes_a_pull_request(gh, config):
    n, log = accept(gh, config, change("truck", "Definition", '"A heavy motor vehicle for carrying goods by road."',
                                       why="'Large' is vague; @\u200bbob agrees.", website=True),
                    "[change] Truck", ["change"], user="termloom-bot[bot]")
    text = branch_file(gh, n, "vocab/fleet/truck.ttl")
    assert 'skos:definition "A heavy motor vehicle for carrying goods by road."@en' in text
    assert text == format_text(config, text)  # canonical, as termloom check --fix writes it
    assert "Large motor vehicle" not in gh.blobs[gh.trees[gh.commits[gh.refs["heads/main"]]["tree"]]["vocab/fleet/truck.ttl"]].decode()

    commit = gh.commits[gh.refs[f"heads/suggestion/issue-{n}"]]
    assert commit["message"].startswith(f'Change the definition of "Truck" (#{n})')
    assert "by Ann, through the website" in commit["message"] and "Co-authored-by" not in commit["message"]
    assert commit["parents"] == [gh.refs["heads/main"]]

    (pr,) = gh.pulls.values()
    assert pr["title"] == f'Change the definition of "Truck" (suggestion #{n})'
    assert pr["head"]["ref"] == f"suggestion/issue-{n}" and pr["base"]["ref"] == "main"
    assert f"suggestion in #{n} by Ann (through the website), accepted by @steward." in pr["body"]
    assert "- Before: A large motor vehicle for transporting goods." in pr["body"]
    assert "> 'Large' is vague; @\u200bbob agrees." in pr["body"]  # quoted, and nobody is notified
    assert pr["body"].endswith(f"Closes #{n}")
    assert [w for w, _ in gh.dispatches] == ["ontology-checks.yml", "pr-preview.yml"]
    assert gh.dispatches[0][1] == {"ref": f"suggestion/issue-{n}", "inputs": {"pr": str(pr["number"]), "base": "main"}}
    assert f"**Accepted.** Pull request #{pr['number']} makes this change" in comment(gh, n)
    assert "accepted" in gh.issue_labels[n]


FIRST, SECOND, NEW = "A large goods vehicle.", "A truck, in British English.", "A heavy goods vehicle."


@pytest.fixture
def two_definitions(config):
    """The project with a term that has two definitions in English, as an import can bring."""
    (config.root / "vocab/fleet/lorry.ttl").write_text(f"""@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix t: <{T}> .

t:lorry a skos:Concept ;
    skos:prefLabel "Lorry"@en ;
    skos:definition "{FIRST}"@en, "{SECOND}"@en, "Een vrachtwagen."@nl ;
    skos:inScheme t:fleet ;
    skos:broader t:vehicle .
""")
    return config


def definitions(config, text):
    g = load_texts(config, {config.root / "vocab/fleet/lorry.ttl": text}).data
    return sorted(str(o) for o in g.objects(URIRef(T + "lorry"), SKOS.definition) if o.language == "en")


@pytest.mark.parametrize("current, kept", [(FIRST, SECOND), (SECOND, FIRST), (f'"{SECOND}"', FIRST), ("", SECOND)])
def test_a_new_definition_replaces_only_the_one_it_was_written_for(two_definitions, gh, current, kept):
    n, _ = accept(gh, two_definitions, change("lorry", "Definition", NEW, current=current), "[change] Lorry", ["change"])
    text = branch_file(gh, n, "vocab/fleet/lorry.ttl")
    assert definitions(two_definitions, text) == sorted([NEW, kept])
    assert '"Een vrachtwagen."@nl' in text
    pr = next(iter(gh.pulls.values()))["body"]
    replaced = FIRST if kept == SECOND else SECOND
    assert f"- Before: {replaced}\n- After: {NEW}\n- Stays as it is: {kept}" in pr


@pytest.mark.parametrize("new, current, reason", [
    (NEW, "A definition from last year.", "The term has 2 definitions, and *Current definition* is none of them."),
    (FIRST, FIRST, "The suggested definition is the same as the current one."),
    (SECOND, FIRST, "The term already has the suggested definition, beside the current one."),
])
def test_a_new_definition_that_would_lose_or_repeat_one_changes_nothing(two_definitions, gh, new, current, reason):
    n, _ = accept(gh, two_definitions, change("lorry", "Definition", new, current=current), "[change] Lorry", ["change"])
    assert reason in comment(gh, n)
    assert not gh.pulls and f"heads/suggestion/issue-{n}" not in gh.refs


def by_suggestion(project, config):
    return plan_change(project, Suggestion(issue=1, kind="change", term=URIRef(T + "lorry"), what="definition", text=NEW))


def by_suggest_mode(project, config):
    return plan_change(project, Suggestion(issue=1, kind="change", term=URIRef(T + "lorry"), what="several",
                                           text=f'- Definition (en): "{NEW}"'))


def by_assistant(project, config):
    return plan_change(project, proposal(project, {"kind": "change", "term": "lorry", "what": "definition", "text": NEW,
                                                   "why": "Clearer."}))


def by_spreadsheet(project, config):
    sheet = export(project, ["fleet"])
    rows = [list(r) for r in sheet.rows]
    row, col = next(r for r in rows if r[0] == "lorry"), sheet.columns.index("definition")
    assert row[col] == f"{FIRST}\n{SECOND}"
    row[col] = f"{NEW}\n{SECOND}"
    plan = plan_import(project, [list(sheet.columns), *rows], "fleet")
    assert not plan.problems
    return plan


def by_editor(project, config):
    """The term's form in the browser editor: its definition typed over, and saved."""
    data = {"settings": editor_settings(config, "local"), "files": snapshot(config)["files"], "iri": T + "lorry", "new": NEW}
    script = f"""import {{ Vocabulary }} from {json.dumps((EDITOR / "model.js").as_uri())};
import fs from "node:fs";
const d = JSON.parse(fs.readFileSync(0, "utf8"));
const V = new Vocabulary(d.settings, d.files), t = V.terms.get(d.iri), file = {{ ...V.files.get(t.path), path: t.path }};
const form = V.toForm(d.iri, file.triples, t.module);
form.definitions.en = d.new;
console.log(JSON.stringify(V.fileChanges(t, file, form)));"""
    out = subprocess.run(["node", "--input-type=module", "-e", script], input=json.dumps(data), capture_output=True,
                         text=True, check=True).stdout
    return Plan({config.root / c["path"]: c["text"] for c in json.loads(out)}, "", [])


@pytest.mark.parametrize("route", [by_suggestion, by_suggest_mode, by_assistant, by_spreadsheet,
                                   pytest.param(by_editor, marks=pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js"))])
def test_every_way_to_change_a_definition_keeps_the_other_one(two_definitions, route):
    plan = route(load_project(two_definitions), two_definitions)
    assert [p.name for p in plan.files] == ["lorry.ttl"]
    assert definitions(two_definitions, next(iter(plan.files.values()))) == sorted([NEW, SECOND])


def test_renaming_keeps_the_old_name_as_a_synonym_and_credits_the_author(gh, config):
    n, _ = accept(gh, config, change("van", "Name", "Delivery van"), "[change] Van", ["change"], user="carla", user_id=42)
    text = branch_file(gh, n, "vocab/fleet/van.ttl")
    assert 'skos:prefLabel "Delivery van"@en' in text and 'skos:altLabel "Van"@en' in text
    assert '"Bestelbus"@nl' in text  # other languages untouched
    assert "Co-authored-by: carla <42+carla@users.noreply.github.com>" in gh.commits[gh.refs[f"heads/suggestion/issue-{n}"]]["message"]
    assert "by @carla, accepted by @steward" in next(iter(gh.pulls.values()))["body"]


def test_synonyms_related_and_broader(gh, config):
    n, _ = accept(gh, config, change("truck", "Other names", "lorry; heavy goods vehicle\n- HGV"), "[change] Truck", ["change"])
    text = branch_file(gh, n, "vocab/fleet/truck.ttl")
    assert '"heavy goods vehicle"@en' in text and '"HGV"@en' in text and text.count('"lorry"@en') == 1
    n, _ = accept(gh, config, change("driver", "Broader term (place in the hierarchy)", "Vehicle"), "[change] Driver", ["change"])
    text = branch_file(gh, n, "vocab/fleet/driver.ttl")
    assert "skos:broader t:vehicle" in text and "topConceptOf" not in text
    n, _ = accept(gh, config, change("van", "Related terms", "Driver"), "[change] Van", ["change"])
    assert "skos:related t:driver" in branch_file(gh, n, "vocab/fleet/van.ttl")


def test_a_usage_rule_suggested_on_the_website_becomes_a_pull_request(gh, config):
    n, _ = accept(gh, config, change("van", "Usage rule", "Use Van, not Truck, for city deliveries; it fits the "
                                     "low-emission zones."), "[change] Van", ["change"])
    text = branch_file(gh, n, "vocab/fleet/van.ttl")
    assert '@prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .' in text
    assert 'cmns-av:usageNote "Use Van, not Truck, for city deliveries; it fits the low-emission zones."@en' in text
    pr = next(iter(gh.pulls.values()))
    assert pr["title"].startswith('Add a usage rule to "Van"') and "the module's steward approves it" in pr["body"]


def test_a_proposed_term_becomes_a_new_file(gh, config):
    n, _ = accept(gh, config, new_term(f"Truck ({T}truck)", "Articulated lorry",
                                       "A truck made of a tractor unit and a semi-trailer.", "semi; artic",
                                       "https://en.wikipedia.org/wiki/Semi-trailer_truck"),
                  "[new term] under Truck", ["new-term"])
    text = branch_file(gh, n, "vocab/fleet/articulated-lorry.ttl")
    assert "skos:broader t:truck" in text and '"semi"@en' in text and "adms:status" in text
    assert "dcterms:source <https://en.wikipedia.org/wiki/Semi-trailer_truck>" in text
    files = {p: p.read_text() for p in config.root.rglob("*.ttl")}
    files[config.root / "vocab/fleet/articulated-lorry.ttl"] = text
    assert [i.message for i in validate(load_texts(config, files)) if i.severity == "error"] == []
    assert next(iter(gh.pulls.values()))["title"].startswith('Add the term "Articulated lorry"')


@pytest.mark.parametrize("issue, labels, reason", [
    (change("truck", "Broader term (place in the hierarchy)", "Truck"), ["change"], "would make a loop"),
    (change("vehicle", "Broader term (place in the hierarchy)", "Truck"), ["change"], "below this term"),
    (change("truck", "Broader term (place in the hierarchy)", "Spaceship"), ["change"], "no term called 'Spaceship'"),
    (change("truck", "Translation", "nl: Vrachtauto"), ["change"], "can't be applied automatically"),
    (change("truck", "Synonyms", "Lorry"), ["change"], "already there"),
    (new_term("Vehicle", "Van", "A small vehicle."), ["new-term"], "already a term with the identifier 'van'"),
])
def test_what_cant_be_applied_is_explained_and_the_label_removed(gh, config, issue, labels, reason):
    n, log = accept(gh, config, issue, "[x] y", labels)
    assert reason in log[0]
    assert "can't be turned into a pull request automatically" in comment(gh, n) and reason in comment(gh, n)
    assert "accepted" not in gh.issue_labels[n]
    assert not gh.pulls and not any(r.startswith("heads/suggestion/") for r in gh.refs)
    assert ("Edit the suggestion in this issue" in comment(gh, n)) == ("Translation" not in issue)


def test_only_maintainers_can_accept(gh, config):
    n, log = accept(gh, config, change("truck", "Definition", "Something else."), "[change] Truck", ["change"], by="reader")
    assert log == ["reader may not accept suggestions."]
    assert "accepted" not in gh.issue_labels[n] and not gh.pulls


def test_accepting_again_after_an_edit_updates_the_same_pull_request(gh, config):
    n, _ = accept(gh, config, change("truck", "Definition", "First try."), "[change] Truck", ["change"])
    gh.issues[n]["body"] = change("truck", "Definition", "A heavy motor vehicle for goods.")
    apply_suggestion(GitHubAPI("https://api.example", "t", REPO, gh), config, load_project(config), n, "steward")
    assert len(gh.pulls) == 1
    assert '"A heavy motor vehicle for goods."@en' in branch_file(gh, n, "vocab/fleet/truck.ttl")
    assert "First try" not in branch_file(gh, n, "vocab/fleet/truck.ttl")


def test_without_permission_to_open_pull_requests_a_link_is_posted(gh, config):
    gh.block_pull_requests = True
    n, log = accept(gh, config, change("truck", "Definition", "A heavy vehicle."), "[change] Truck", ["change"])
    assert f"heads/suggestion/issue-{n}" in gh.refs and not gh.pulls
    text = comment(gh, n)
    url = text.split("[open the pull request](", 1)[1].split(")", 1)[0]
    u = urlparse(url)
    assert u.path == f"/{REPO}/compare/main...suggestion/issue-{n}"
    q = parse_qs(u.query)
    assert q["quick_pull"] == ["1"] and q["title"][0].startswith('Change the definition of "Truck"')
    assert f"Closes #{n}" in q["body"][0]
    assert not gh.dispatches  # the pull request a person opens starts the checks itself


def test_the_acknowledgement_tells_maintainers_how_to_accept(config):
    project = load_project(config)
    assert "add the label **accepted**" in accept_hint(project, change("truck", "Definition", "x"), "[change] Truck")
    assert "add the label **accepted**" in accept_hint(project, new_term("Truck", "X", "Y"), "[new term] under Truck")
    assert "make this change in the editor" in accept_hint(project, change("truck", "Other", "x"), "[change] Truck")
    assert accept_hint(project, "### Comment\n\nhi", "[comment] Truck") == ""


def test_the_forms_choices_are_the_ones_the_workflow_understands(project_dir):
    import re

    import yaml

    from termloom.services.suggestions import APPLICABLE, _field_key

    root = __import__("pathlib").Path(__file__).parents[1] / "src" / "termloom" / "templates"
    issue_form = yaml.safe_load((root / "project/_github/ISSUE_TEMPLATE/suggest-change.yml").read_text())
    issue_options = next(b for b in issue_form["body"] if b.get("id") == "field")["attributes"]["options"]
    site_options = re.findall(r"<option>([^<]+)</option>", (root / "site/feedback-form.html").read_text())
    # The text of an article comes from the article's own page (editor/improve.js), not from a term's form.
    for options, all_of in ((issue_options, set(APPLICABLE)), ([o for o in site_options if o in issue_options], set(APPLICABLE) - {"article", "checked"})):
        assert {_field_key(o) for o in options} >= all_of
        assert {o for o in options if _field_key(o) not in APPLICABLE} == {"Translation", "Other"}
    wf = (project_dir / ".github/workflows/accept-suggestion.yml").read_text()
    assert 'termloom ci accept "$ISSUE" --by "$SENDER"' in wf
    for name in ("ontology-checks.yml", "pr-preview.yml"):
        assert "workflow_dispatch:" in (project_dir / ".github/workflows" / name).read_text()


def test_suggestions_work_on_terms_in_files_with_several_terms(config):
    """Hand-written files may hold several terms: a change keeps the others, and a new term can't take the file."""
    root = config.root / "vocab/fleet"
    texts = [(root / f"{n}.ttl").read_text() for n in ("truck", "van")]
    for n in ("truck", "van"):
        (root / f"{n}.ttl").unlink()
    (root / "vehicles.ttl").write_text("\n".join(texts))
    gh = FakeGitHub(repo=REPO)
    gh.seed({p.relative_to(config.root).as_posix(): p.read_text() for p in (config.root / "vocab").rglob("*.ttl")})
    gh.permissions = {"steward": "write"}
    gh.labels.add("accepted")

    n, _ = accept(gh, config, change("truck", "Definition", "A heavy motor vehicle for goods."), "[change] Truck",
                  ["change"])
    text = branch_file(gh, n, "vocab/fleet/vehicles.ttl")
    assert "A heavy motor vehicle for goods." in text and "t:van" in text

    n, log = accept(gh, config, new_term("Vehicle", "Vehicles", "All our vehicles."), "[new term] Vehicles",
                    ["new-term"])
    assert "vocab/fleet/vehicles.ttl already exists and holds other terms" in log[0]


def test_several_changes_from_suggest_mode_in_one_pull_request(gh, config):
    """The website's Suggest mode (editor/suggest.js) sends a list of changes: all are made, in one pull request."""
    lines = "\n".join([
        '- Definition (en): "A big motor vehicle for \\"heavy\\" goods."',
        '- Name (nl): "Vrachtauto"',
        '- Add other name (en): "HGV"',
        '- Remove synonym (en): "lorry"',  # as issues from before 0.12 have it
        '- Add example (en): "A DAF XF."',
        '- Scope note (en): "Not vans."',
        '- Add related term: "Van"',
        '- Remove related term: "Driver"',
        '- Add usage rule (en): "Count trucks, not vans, for fleet size; vans are counted apart."',
        '- Add source: "EU Directive 96/53/EC"',
        '- Add source: "https://en.wikipedia.org/wiki/Truck"',
    ])
    n, _ = accept(gh, config, change("truck", "Several changes (listed)", lines, website=True), "[change] Truck", ["change"])
    text = branch_file(gh, n, "vocab/fleet/truck.ttl")
    assert 'skos:definition "A big motor vehicle for \\"heavy\\" goods."@en' in text
    assert '"Vrachtauto"@nl' in text and '"Vrachtwagen"@nl' not in text
    assert '"HGV"@en' in text and '"lorry"@en' not in text
    assert 'skos:example "A DAF XF."@en' in text and 'skos:scopeNote "Not vans."@en' in text
    assert "skos:related t:van" in text and "t:driver" not in text
    assert 'cmns-av:usageNote "Count trucks, not vans, for fleet size; vans are counted apart."@en' in text
    assert 'dcterms:source <https://en.wikipedia.org/wiki/Truck>,\n        "EU Directive 96/53/EC" ;' in text  # a text has no language
    pr = next(iter(gh.pulls.values()))
    assert pr["title"].startswith('Change "Truck" (11 changes)')
    assert "- Name (nl): Vrachtwagen → Vrachtauto" in pr["body"]


@pytest.mark.parametrize("lines, reason", [
    ('- Colour (en): "red"', "I don't understand the change *Colour (en): \"red\"*"),
    ('- Definition (en): none', "can't be removed, only changed"),
    ('- Name (fr): "Camion"', "no language 'fr'"),
    ('- Remove other name (en): "truckie"', 'has no other name "truckie"'),
    ('- Add broader term: "Truck"', "the term itself"),
    ('- Remove source: "ISO 668"', 'has no source "ISO 668"'),
])
def test_several_changes_that_cant_be_made_are_explained(gh, config, lines, reason):
    n, _ = accept(gh, config, change("truck", "Several changes (listed)", lines), "[change] Truck", ["change"])
    assert reason in comment(gh, n)


def test_term_pages_offer_suggest_mode(config, tmp_path):
    from termloom.publishing.site import SiteBuilder

    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    page = (out / "c" / "truck.html").read_text()
    assert "data-suggest-open" in page and 'data-json="../c/truck.json"' in page and 'data-languages="en,nl"' in page
    assert "Describe it in words" in page and "field=" not in page.split("data-gh=")[1].split('"')[1]
    assert 'src="../assets/suggest.js?v=' in page
    script = (out / "assets" / "suggest.js").read_text()
    assert "changeLines" in script and "Several changes (listed)" in script


def test_a_suggested_scope_note_changes_the_one_shown_and_keeps_the_others(gh, config):
    """A term with two scope notes in English (the page shows both; the form, the first in a field): a change from
    Suggest mode replaces the first, as the editor would, and leaves the other."""
    path = config.root / "vocab" / "fleet" / "truck.ttl"
    path.write_text(path.read_text().replace(" ;\n    skos:inScheme", ' ;\n    skos:scopeNote "Not vans."@en, "Includes tractors."@en ;\n    skos:inScheme', 1))
    gh.seed({"vocab/fleet/truck.ttl": path.read_text()})
    lines = '- Scope note (en): "Includes tractor units."'
    n, _ = accept(gh, config, change("truck", "Several changes (listed)", lines, website=True), "[change] Truck", ["change"])
    text = branch_file(gh, n, "vocab/fleet/truck.ttl")
    assert '"Includes tractor units."@en' in text and '"Not vans."@en' in text and "Includes tractors." not in text


@pytest.mark.parametrize("runs_in", ["v8", pytest.param("node", marks=pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js"))])
def test_the_files_reach_the_engine_also_when_it_cant_read_one(two_definitions, monkeypatch, runs_in):
    """A file that only rdflib can read is given to the engine as termloom writes it. What `forget` gives back is loaded
    again when it is needed."""
    monkeypatch.setenv("TERMLOOM_ENGINE", runs_in)
    engine.reset()
    project, given, call = load_project(two_definitions), [], engine.Module.call

    def fake(self, fn, arg):
        out = call(self, fn, arg)
        if fn == "open":
            given.append(arg["files"]["vocab/fleet/lorry.ttl"])
        return {"unreadable": ["vocab/fleet/lorry.ttl"]} if fn == "open" and len(given) == 1 else out

    monkeypatch.setattr(engine.Module, "call", fake)
    first = by_suggestion(project, two_definitions)
    written = format_text(two_definitions, (two_definitions.root / "vocab/fleet/lorry.ttl").read_text())
    assert len(given) == 2 and given[0] != given[1] == written
    by_suggest_mode(project, two_definitions)
    assert len(given) == 2  # the project is loaded once
    engine.forget()
    assert by_suggestion(project, two_definitions).files == first.files and len(given) == 3
    engine.reset()


# -- the text of an article, from its page (editor/improve.js) ----------------------------------------------------------

ARTICLE = "---\nabout: truck\n---\n# Trucks (big ones)\n\nA truk is big.\nAsk @ann.\n\n### Loads\n\nTwice.\n\nTwice.\n"
PATH = "articles/fleet/big trucks.md"


def article_change(old, new, why="", website=True):
    fenced = lambda t: f"```markdown\n{t}\n```" if t is not None else "In my words."  # noqa: E731
    return body(("Term", f"Article: Trucks (big ones) ({PATH}) ({T}truck)"), ("Current definition", fenced(old)),
                ("What should change?", "Text of an article"), ("Your suggestion", fenced(new)), ("Why?", why), website=website)


@pytest.fixture
def article(config):
    (config.root / PATH).parent.mkdir(parents=True)
    (config.root / PATH).write_bytes(ARTICLE.encode())
    return config


def test_a_readers_change_to_an_article_becomes_a_pull_request(article, gh):
    n, _ = accept(gh, article, article_change("A truk is big.\nAsk @\u200bann.", "A truck is big.\n\n### New\n\n---\n\nAsk @\u200bann.", why="A typo."),
                  "[change] Article: Trucks (big ones)", ["change"], user="termloom-bot[bot]")
    assert branch_file(gh, n, PATH) == ARTICLE.replace("A truk is big.\n", "A truck is big.\n\n### New\n\n---\n\n")
    (pr,) = gh.pulls.values()
    assert pr["title"] == f'Change the text of the article "Trucks (big ones)" (suggestion #{n})'
    assert "> A truk is big." in pr["body"] and "> A truck is big." in pr["body"] and "> A typo." in pr["body"]
    assert "@ann" not in pr["body"]  # nobody is notified


def test_a_part_taken_out_and_windows_line_ends(article, gh):
    (article.root / PATH).write_bytes(ARTICLE.replace("\n", "\r\n").encode())
    n, _ = accept(gh, article, article_change("### Loads", ""), "[change] x", ["change"])
    assert branch_file(gh, n, PATH) == ARTICLE.replace("### Loads\n\n", "").replace("\n", "\r\n")


@pytest.mark.parametrize("old, new, reason", [
    ("A truck was here.", "x", "has changed since"), ("Twice.", "Once.", "more than once"), ("about: truck", "about: car", "has changed since"),
    ("### Loads", "### Loads", "the same as the old"), ("### Loads", None, "in words"),
])
def test_a_change_to_an_article_that_cant_be_made_changes_nothing(article, gh, old, new, reason):
    n, _ = accept(gh, article, article_change(old, new), "[change] x", ["change"])
    assert reason in comment(gh, n) and not gh.pulls and "accepted" not in gh.issue_labels[n]


def test_only_a_file_that_is_an_article_can_be_changed(article, gh):
    text = article_change("a", "b").replace(PATH, "ontology.yaml").replace(f" ({T}truck)", "")
    n, _ = accept(gh, article, text, "[change] x", ["change"])
    assert not gh.pulls


def test_feedback_on_an_article_goes_to_its_steward(article):
    from termloom.services.triage import triage

    project = load_project(article)
    text = article_change("### Loads", "### Load")
    result = triage(project, text)
    assert result.found and result.module == "fleet" and "the article **Trucks (big ones)**" in result.message
    assert "add the label **accepted**" in accept_hint(project, text, "[change] x")
    assert "make this change in the editor" in accept_hint(project, article_change("### Loads", None), "[change] x")


# -- an expert's answer that an article still holds (check-articles.html) -----------------------------------------------

def still_holds(config, name="", seen=None):
    from termloom.model.articles import check, seen_code

    project = load_project(config)
    articles = check(project)["articles"]
    code = seen_code(project, articles[0], articles) if seen is None else seen
    text = body(("Term", f"Article: Trucks (big ones) ({PATH}) ({T}truck)"), ("Current definition", "The definition of Truck changed."),
                ("What should change?", "An article still holds"), ("Your suggestion", f"I read it.\n\nseen: {code}"), website=bool(name))
    return text.replace("website by Ann", f"website by {name}")


@pytest.mark.parametrize("name, user, by", [("", "ann", '"@ann"'), ("@\u200bBea Example", "termloom-bot[bot]", "Bea Example")])
def test_an_answer_that_an_article_still_holds_says_who_checked_it(article, gh, name, user, by):
    n, _ = accept(gh, article, still_holds(article, name), "[change] x", ["change"], user=user)
    text = branch_file(gh, n, PATH)
    assert f"checked_by: {by}\n" in text and re.search(r"^checked: \d{4}-\d\d-\d\d$", text, re.MULTILINE)
    assert text.split("---\n", 2)[2] == ARTICLE.split("---\n", 2)[2]  # the text is as it was
    (pr,) = gh.pulls.values()
    assert pr["title"].startswith('Check the article "Trucks (big ones)"') and "says that it still holds" in pr["body"]


def test_an_answer_about_what_changed_since_or_from_nobody_changes_nothing(article, gh):
    def said(text, user="ann"):
        n, _ = accept(gh, article, text, "[change] x", ["change"], user=user)
        assert not gh.pulls
        return comment(gh, n)

    before = still_holds(article)
    truck = article.root / "vocab/fleet/truck.ttl"
    was = truck.read_text()
    truck.write_text(was.replace("A large motor vehicle", "A very large motor vehicle"))
    assert "changed after this answer" in said(before)
    truck.write_text(was)
    (article.root / PATH).write_text(ARTICLE.replace("Twice", "Often"))
    assert "changed after this answer" in said(before)
    assert "doesn't say who" in said(still_holds(article), user="termloom-bot[bot]")
    assert "which version" in said(still_holds(article, seen="x"))


def test_how_somebody_knows_it_goes_with_the_reason():
    from termloom.services.suggestions import _reason

    assert _reason({"Why?": "Too vague.", "How do you know this?": "EN 1"}) == "Too vague.\n\nHow do you know this? EN 1"
    assert _reason({"How do you know this?": "The dock team"}) == "How do you know this? The dock team"
    assert _reason({"Why?": "Too vague."}) == "Too vague."
