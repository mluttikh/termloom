import json
import re
import subprocess

import pytest

from termloom.apps.cli import main
from termloom.apps.scaffold import init_project
from termloom.changes.authoring import ConceptSpec, add_concept
from termloom.changes.diff import compute_changes, render_markdown
from termloom.files.config import load_config
from termloom.files.fmt import format_files
from termloom.files.names import AuthoringError
from termloom.files.project import load_project, load_project_at_revision
from termloom.publishing.site import SiteBuilder
from termloom.services.triage import triage
from termloom.services.validate import validate


def rules(issues):
    return {i.rule for i in issues}


def test_scaffold_and_import_produce_a_valid_project(project_dir, config):
    assert (project_dir / ".github" / "ISSUE_TEMPLATE" / "suggest-change.yml").exists()
    assert (project_dir / "vocab" / "fleet" / "truck.ttl").exists()
    issues = validate(load_project(config))
    assert [i for i in issues if i.severity == "error"] == []
    assert all(not r.changed for r in format_files(config, check=True))


def test_import_resolves_broader_by_label_and_id(config):
    text = (config.root / "vocab" / "fleet" / "truck.ttl").read_text()
    assert "skos:broader t:vehicle" in text
    assert "skos:topConceptOf" not in text
    assert '"Vrachtwagen"@nl' in text
    van = (config.root / "vocab" / "fleet" / "van.ttl").read_text()
    assert "admsstatus:UnderDevelopment" in van


def test_add_concept_rejects_duplicates_and_unknown_broader(config):
    with pytest.raises(AuthoringError):
        add_concept(config, ConceptSpec(label="Truck", module="fleet"))
    with pytest.raises(AuthoringError):
        add_concept(config, ConceptSpec(label="Tram", module="fleet", broader=["does-not-exist"]))


def test_validation_reports_problems_in_plain_language(config):
    folder = config.root / "vocab" / "fleet"
    (folder / "bus.ttl").write_text(
        "@prefix t: <https://example.org/test/> .\n"
        "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n"
        "t:bus a skos:Concept ; skos:prefLabel \"Truck\"@en ; skos:altLabel \"Truck\"@en ;\n"
        "  skos:broader t:ghost ; skos:inScheme t:fleet .\n"
    )
    (folder / "loop-a.ttl").write_text(
        "@prefix t: <https://example.org/test/> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n"
        "t:loop-a a skos:Concept ; skos:prefLabel \"Loop A\"@en ; skos:broader t:loop-b ; skos:inScheme t:fleet .\n"
        "t:loop-b a skos:Concept ; skos:prefLabel \"Loop B\"@en ; skos:broader t:loop-a ; skos:inScheme t:fleet .\n"
    )
    (folder / "broken.ttl").write_text("this is not turtle")
    issues = validate(load_project(config))
    found = rules(issues)
    for expected in ("syntax", "shape", "duplicate-name", "synonym-equals-name", "unknown-broader", "hierarchy-loop"):
        assert expected in found, expected
    shape_msgs = [i.message for i in issues if i.rule == "shape"]
    assert any("has no definition yet" in m for m in shape_msgs)
    assert any(m.startswith("Truck (t:bus)") for m in shape_msgs)


def test_several_scope_notes_in_a_language_are_a_warning_and_all_on_the_page(config, tmp_path):
    (config.root / "vocab" / "fleet" / "bus.ttl").write_text(
        "@prefix t: <https://example.org/test/> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n"
        "@prefix dcterms: <http://purl.org/dc/terms/> .\n@prefix owl: <http://www.w3.org/2002/07/owl#> .\n"
        't:bus a skos:Concept ; skos:prefLabel "Bus"@en ; skos:definition "A large passenger vehicle."@en ;\n'
        '  skos:scopeNote "Not coaches."@en, "Includes minibuses."@en, "Geen touringcars."@nl ;\n'
        "  skos:broader t:vehicle ; skos:inScheme t:fleet ; owl:deprecated true ; dcterms:isReplacedBy t:truck, t:van .\n")
    # A new project's shapes say one scope note per language (a warning): pyshacl reports it, once.
    issues = [(i.severity, i.rule, i.message) for i in validate(load_project(config)) if "scope note" in i.message]
    assert issues == [("warning", "shape", "Bus (t:bus): has more than one scope note in a language. Join them into one.")]
    # Shapes that say nothing about scope notes (a project made before termloom 0.6.0): the built-in rule says it.
    shapes = config.root / "shapes" / "vocabulary.ttl"
    text = shapes.read_text()
    shapes.write_text(text.replace(",\n        shapes:OneScopeNotePerLanguage", ""))
    issues = [(i.severity, i.rule, i.message) for i in validate(load_project(config)) if "scope note" in i.message]
    assert issues == [("warning", "one-scope-note-per-language",
                       "Bus (t:bus): has 2 scope notes in 'en'. Join them into one in the editor, or delete the one that's wrong.")]
    shapes.write_text(text)
    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    page = (out / "c" / "bus.html").read_text()
    assert '<ul class="scope" lang="en"><li>Includes minibuses.</li><li>Not coaches.</li></ul>' in page
    assert re.search(r'This term is deprecated\. Use <a href="\.\./c/truck\.html"[^>]*>Truck</a> or <a href="\.\./c/van\.html"[^>]*>Van</a> instead\.', page)
    data = json.loads((out / "c" / "bus.json").read_text())
    assert data["allScopes"] == {"en": ["Includes minibuses.", "Not coaches."], "nl": ["Geen touringcars."]}
    assert data["replacements"] == ["https://example.org/test/truck", "https://example.org/test/van"]
    text = (out / "c" / "bus.md").read_text() if (out / "c" / "bus.md").exists() else (out / "llms-full.txt").read_text()
    assert "Includes minibuses." in text and "Not coaches." in text


def test_site_build_with_feedback_links(config, tmp_path):
    out = tmp_path / "site"
    n = SiteBuilder(load_project(config), out).build()
    assert n == 4
    page = (out / "c" / "truck.html").read_text()
    assert "Ask or comment" in page and "Suggest a change" in page and "Change the text fields" in page and "Describe it in words" in page
    assert "github.com/acme/test-vocab/issues/new?template=suggest-change.yml" in page
    assert "concept=Truck+%28https%3A%2F%2Fexample.org%2Ftest%2Ftruck%29" in page
    assert "Vehicle" in page and "Vrachtwagen" in page
    assert (out / "m" / "fleet.html").exists()
    published = (out / "downloads" / "t.ttl").read_text()
    assert "skos:narrower" in published and "skos:hasTopConcept" in published
    assert "TermloomSearch" in (out / "assets" / "search.js").read_text()
    assert (out / "search" / "manifest.js").exists() and not (out / "assets" / "search-index.js").exists()
    assert 'id="fb-dialog"' not in page  # no bot configured: GitHub forms only


def test_site_with_feedback_bot_shows_the_form(project_dir, tmp_path):
    from termloom.files.config import load_config

    cfg_path = project_dir / "ontology.yaml"
    cfg_path.write_text(cfg_path.read_text().replace('  endpoint: ""', '  endpoint: "https://bot.example.workers.dev"'))
    config = load_config(project_dir)
    assert config.feedback.enabled
    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    page = (out / "c" / "truck.html").read_text()
    assert 'id="fb-dialog"' in page and 'data-endpoint="https://bot.example.workers.dev"' in page
    assert 'data-term="https://example.org/test/truck"' in page
    assert 'data-fb-open="change"' in page
    assert "Use the GitHub form instead" in page  # fallback for people with an account
    assert "turnstile" not in page
    assert "You don't need an account" in (out / "feedback.html").read_text()


def test_scaffold_configures_the_feedback_bot(project_dir):
    assert main(["-C", str(project_dir), "upgrade", "--yes", "--add", "feedback-bot"]) == 0
    toml = (project_dir / "feedback-bot" / "wrangler.toml").read_text()
    assert 'name = "test-vocab-feedback"' in toml
    assert 'GITHUB_REPO = "acme/test-vocab"' in toml
    assert 'BASE_IRI = "https://example.org/test/"' in toml
    assert 'ALLOWED_ORIGINS = "https://acme.github.io"' in toml
    assert (project_dir / "feedback-bot" / "worker.js").exists()


def test_triage_finds_term_and_steward(config):
    body = "### Term\n\nhttps://example.org/test/truck\n\n### Your suggestion\n\nAlso called HGV."
    result = triage(load_project(config), body)
    assert result.found and result.module == "fleet" and result.assignee == "fleet-owner"
    assert "Truck" in result.message
    assert "found=true" in result.github_output()
    assert not triage(load_project(config), "nothing here").found
    via_bot = triage(load_project(config), body + "\n\n<!-- termloom:website-form -->")
    assert "won't get a notification" in via_bot.message and "you'll be notified" not in via_bot.message


def test_triage_falls_back_to_issue_title(config):
    project = load_project(config)
    empty = "### Term\n\n_No response_\n\n### Your comment\n\nUnclear."
    assert triage(project, empty, title="[comment] truck").concept == "https://example.org/test/truck"
    assert triage(project, empty, title="[new term] under Truck").found
    assert not triage(project, empty, title="[comment] Spaceship").found
    # a term with the same name in several languages is still one match
    assert triage(project, empty, title="[comment] Driver").found
    assert triage(project, empty, title="[change] Vrachtwagen").concept == "https://example.org/test/truck"


def test_diff_against_git_revision(config):
    root = config.root

    def git(*args):
        subprocess.run(["git", *args], cwd=root, check=True, capture_output=True)

    git("init", "-q")
    git("-c", "user.email=t@example.org", "-c", "user.name=t", "add", ".")
    git("-c", "user.email=t@example.org", "-c", "user.name=t", "commit", "-qm", "base")
    add_concept(config, ConceptSpec(label="Tanker", module="fleet", definition="A truck that carries liquids.",
                                    broader=["truck"]))
    truck = root / "vocab" / "fleet" / "truck.ttl"
    truck.write_text(truck.read_text().replace("A large motor vehicle", "A heavy motor vehicle"))
    base = load_project_at_revision(config, "HEAD")
    head = load_project(config)
    md = render_markdown(compute_changes(base, head))
    assert "New term **Tanker**" in md and "under *Truck*" in md
    assert "definition:" in md and "A heavy motor vehicle" in md


def test_cli_end_to_end(tmp_path, capsys):
    target = tmp_path / "vocab-repo"
    assert main(["init", str(target), "--title", "CLI Test", "--base-iri", "https://example.org/cli/",
                 "--prefix", "c"]) == 0
    assert main(["-C", str(target), "add", "module", "core", "--title", "Core"]) == 0
    assert main(["-C", str(target), "add", "term", "--module", "core", "Thing",
                 "--definition", "Anything that exists."]) == 0
    assert main(["-C", str(target), "check", "--only", "format"]) == 0
    assert main(["-C", str(target), "check"]) == 0
    assert main(["-C", str(target), "build"]) == 0
    assert (target / "dist" / "site" / "c" / "thing.html").exists()
    out = capsys.readouterr().out
    assert "Validation passed" in out


def test_preview_build_shows_what_changes(config, tmp_path_factory):
    root = config.root
    article = root / "articles/fleet/trucks.md"
    article.parent.mkdir(parents=True)
    article.write_text("---\nabout: truck\n---\n# Trucks\n\nTrucks drive <fast>\non the road.\n\nAn old remark.\n\nThe same.\n")
    for args in (["init", "-q"], ["add", "."], ["commit", "-qm", "base"]):
        subprocess.run(["git", "-c", "user.email=t@example.org", "-c", "user.name=t", *args], cwd=root, check=True,
                       capture_output=True)
    add_concept(config, ConceptSpec(label="Tanker", module="fleet", definition="A truck that carries liquids.",
                                    broader=["truck"]))
    truck = root / "vocab" / "fleet" / "truck.ttl"
    truck.write_text(truck.read_text().replace("A large motor vehicle", "A heavy motor vehicle"))
    article.write_text(article.read_text().replace("on the road", "on every road").replace("An old remark.\n\n", "") + "\nA new end.\n")
    (article.parent / "vans.md").write_text("---\nabout: truck\n---\n# Vans\n\nNew here.\n")
    out = tmp_path_factory.mktemp("preview")
    assert main(["-C", str(root), "build", "--out", str(out), "--preview-base", "HEAD", "--preview-number", "5"]) == 0

    changes = (out / "changes.html").read_text()
    assert "Preview of proposal #5" in changes and 'name="robots" content="noindex"' in changes
    assert 'href="../c/tanker.html"' not in changes and 'href="c/tanker.html"' in changes
    assert "<del>large</del><ins>heavy</ins>" in changes  # only the changed word is marked
    assert "https://github.com/acme/test-vocab/pull/5" in changes
    articles = changes[changes.index("Articles (2)"):]
    assert "Trucks drive &lt;fast&gt; on <del>the</del><ins>every</ins> road." in articles and "The same." not in articles
    assert "<del>An old remark.</del> (removed)" in articles and "<ins>A new end.</ins> (added)" in articles and "New here." not in articles

    page = (out / "c" / "truck.html").read_text()
    assert "Changed in this proposal" in page and "Discuss this proposal" in page
    assert "issues/new" not in page  # feedback goes to the proposal, not to new issues
    assert "https://acme.github.io/test-vocab/c/truck.html" in page  # link to the official version
    assert "New in this proposal" in (out / "c" / "tanker.html").read_text()
    assert "Preview of" not in (out / "index.html").read_text().split("<main")[1]  # banner sits above main
    # Diff mode: the Connections picture and the map show what the proposal does.
    assert "What this change does" in page and "lens-d-changed" in page and "lens-d-added" in page
    assert '"diff":' in (out / "map" / "terms.js").read_text() and '"added"' in (out / "map" / "terms.js").read_text()


def test_preview_needs_a_known_revision(config, tmp_path):
    assert main(["-C", str(config.root), "build", "--out", str(tmp_path / "x"), "--preview-base", "nope"]) == 2


def test_preview_with_the_feedback_bot_asks_for_verdicts_and_pages_show_history(config, tmp_path_factory):
    root = config.root
    yaml_path = root / "ontology.yaml"
    yaml_path.write_text(yaml_path.read_text() + "feedback:\n  endpoint: https://bot.example/\n  notify: true\n")
    git = ["git", "-c", "user.email=ann@example.org", "-c", "user.name=Ann"]
    for args in (["init", "-q"], ["add", "."], ["commit", "-qm", "First version"]):
        subprocess.run([*git, *args], cwd=root, check=True, capture_output=True)
    truck = root / "vocab" / "fleet" / "truck.ttl"
    truck.write_text(truck.read_text().replace("A large motor vehicle", "A heavy motor vehicle"))
    subprocess.run([*git, "commit", "-qam", "Say heavy\n\nCo-authored-by: Bea <bea@example.org>"], cwd=root, check=True,
                   capture_output=True)

    out = tmp_path_factory.mktemp("site")
    assert main(["-C", str(root), "build", "--out", str(out)]) == 0
    page = (out / "c" / "truck.html").read_text()
    assert "<h2>History</h2>" in page and "Say heavy" in page and "Contributors: Ann, Bea" in page
    assert 'type="email" name="email"' in page  # feedback.notify
    assert "data-pull" not in page

    truck.write_text(truck.read_text().replace("A heavy motor vehicle", "A big motor vehicle"))
    out = tmp_path_factory.mktemp("preview")
    assert main(["-C", str(root), "build", "--out", str(out), "--preview-base", "HEAD", "--preview-number", "5"]) == 0
    changes = (out / "changes.html").read_text()
    assert changes.count('data-pull="5"') == 4  # the proposal as a whole, and the changed term
    assert 'data-term="https://example.org/test/truck"' in changes and 'id="rv-dialog"' in changes
    page = (out / "c" / "truck.html").read_text()
    assert 'data-pull="5"' in page and 'id="rv-dialog"' in page
    assert 'data-pull' not in (out / "c" / "van.html").read_text()  # unchanged terms get no verdict buttons


def test_diff_says_what_the_change_does(config, capsys):
    """termloom diff, for a pull request's comment: test cards whose outcome changes, new test cards, and the
    consequences of each changed class, each with its steps (consequences.js proposalEffects)."""
    from termloom.model.ontology import add_class

    root = config.root

    def git(*args):
        subprocess.run(["git", "-c", "user.email=t@example.org", "-c", "user.name=t", *args], cwd=root, check=True, capture_output=True)

    add_class(config, "fleet", "Asset")
    add_class(config, "fleet", "Vehicle")
    add_class(config, "fleet", "Lorry", subclass_of=["Vehicle"])
    (root / "questions").mkdir()
    (root / "questions" / "fleet.yaml").write_text("- test: Every Lorry is an Asset\n- test: Every Lorry is a Vehicle\n")
    git("init", "-q")
    git("add", ".")
    git("commit", "-qm", "base")
    vehicle = next((root / "vocab" / "fleet" / "_ontology").glob("Vehicle.ttl"))
    vehicle.write_text(vehicle.read_text().replace("a owl:Class ;", f"a owl:Class ;\n    rdfs:subClassOf <{config.ontology_ns}Asset> ;", 1))
    (root / "questions" / "fleet.yaml").write_text("- test: Every Lorry is an Asset\n- test: Every Lorry is a Vehicle\n"
                                                    "- test: Every Wagon is a Vehicle\n")
    assert main(["-C", str(root), "diff", "--base", "HEAD"]) == 0
    out = capsys.readouterr().out
    assert "### What this change does" in out
    assert '- The test "Every Lorry is an Asset" now holds (before, it didn\'t follow yet).' in out
    assert "1. Lorry is a kind of Vehicle." in out and "2. Vehicle is a kind of Asset." in out
    assert '- ❗ New test card: "Every Wagon is a Vehicle" can\'t be checked.' in out
    assert "- Vehicle is now also a kind of Asset." in out
    assert "- 1 narrower class changes with it (now also Asset): Lorry." in out
    assert "Test cards: 2 hold, 1 can't be checked (3 in all)." in out


@pytest.mark.parametrize("text", [
    "What the words mean: trains, delays and causes.", 'The "official" list', "Beans # and more", "'t Gooi", "No", "2026",
    "- a list", "Coffee & tea, thé en koffie", "[draft] Terms", "A back\\slash: here",
])
def test_any_title_and_description_make_settings_that_can_be_read(tmp_path, text):
    init_project(tmp_path, title=text, base_iri="https://example.org/x/", prefix="no", description=text)
    config = load_config(tmp_path)
    assert (config.title, config.description, config.prefix) == (text, text, "no")
    assert (tmp_path / "README.md").read_text(encoding="utf-8").startswith(f"# {text}\n\n{text}\n")


def test_plain_texts_stay_without_quotes(tmp_path):
    init_project(tmp_path, title="Coffee terms", base_iri="https://example.org/x/", prefix="cof")
    assert "\ntitle: Coffee terms\ndescription: Shared vocabulary for Coffee terms.\n" in (tmp_path / "ontology.yaml").read_text()
