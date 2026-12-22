"""Accepted suggestions (feedback issues) become pull requests."""

from urllib.parse import parse_qs, urlparse

import pytest
from fake_github import FakeGitHub

from termloom.fmt import format_text
from termloom.github_api import GitHubAPI
from termloom.project import load_project, load_texts
from termloom.suggestions import accept_hint, apply_suggestion
from termloom.validate import validate

REPO = "acme/test-vocab"
T = "https://example.org/test/"
WEBSITE = ("---\n_Sent from the website by Ann, without a GitHub account. Reply here; the sender is not notified, "
           "so they may check back on this page._\n<!-- termloom:website-form -->")


def body(*sections, website=False):
    parts = [f"### {h}\n\n{v or '_No response_'}" for h, v in sections]
    parts += ["### Page\n\nhttps://example.org/site/c/x.html", "### Version\n\n_No response_"]
    return "\n\n".join(parts + ([WEBSITE] if website else []))


def change(term, what, suggestion, why="", website=False):
    return body(("Term", f"{term.title()} ({T}{term})"), ("Current definition", "..."), ("What should change?", what),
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
    assert text == format_text(config, text)  # canonical, as termloom fmt writes it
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


def test_renaming_keeps_the_old_name_as_a_synonym_and_credits_the_author(gh, config):
    n, _ = accept(gh, config, change("van", "Name", "Delivery van"), "[change] Van", ["change"], user="carla", user_id=42)
    text = branch_file(gh, n, "vocab/fleet/van.ttl")
    assert 'skos:prefLabel "Delivery van"@en' in text and 'skos:altLabel "Van"@en' in text
    assert '"Bestelbus"@nl' in text  # other languages untouched
    assert "Co-authored-by: carla <42+carla@users.noreply.github.com>" in gh.commits[gh.refs[f"heads/suggestion/issue-{n}"]]["message"]
    assert "by @carla, accepted by @steward" in next(iter(gh.pulls.values()))["body"]


def test_synonyms_related_and_broader(gh, config):
    n, _ = accept(gh, config, change("truck", "Synonyms", "lorry; heavy goods vehicle\n- HGV"), "[change] Truck", ["change"])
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

    from termloom.suggestions import APPLICABLE, _field_key

    root = __import__("pathlib").Path(__file__).parents[1] / "src" / "termloom" / "templates"
    issue_form = yaml.safe_load((root / "project/_github/ISSUE_TEMPLATE/suggest-change.yml").read_text())
    issue_options = next(b for b in issue_form["body"] if b.get("id") == "field")["attributes"]["options"]
    site_options = re.findall(r"<option>([^<]+)</option>", (root / "site/feedback-form.html").read_text())
    for options in (issue_options, [o for o in site_options if o in issue_options]):
        assert {_field_key(o) for o in options} >= set(APPLICABLE)
        assert {o for o in options if _field_key(o) not in APPLICABLE} == {"Translation", "Other"}
    wf = (project_dir / ".github/workflows/accept-suggestion.yml").read_text()
    assert 'termloom suggestion apply "$ISSUE" --by "$SENDER"' in wf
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
        '- Add synonym (en): "HGV"',
        '- Remove synonym (en): "lorry"',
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
    ('- Remove synonym (en): "truckie"', 'has no synonym "truckie"'),
    ('- Add broader term: "Truck"', "the term itself"),
    ('- Remove source: "ISO 668"', 'has no source "ISO 668"'),
])
def test_several_changes_that_cant_be_made_are_explained(gh, config, lines, reason):
    n, _ = accept(gh, config, change("truck", "Several changes (listed)", lines), "[change] Truck", ["change"])
    assert reason in comment(gh, n)


def test_term_pages_offer_suggest_mode(config, tmp_path):
    from termloom.site import SiteBuilder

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
