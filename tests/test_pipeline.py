import re

from rdflib import URIRef

from termloom.apps.cli import main
from termloom.changes.authoring import ConceptSpec, add_concept
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model.ontology import add_class, add_property
from termloom.model.pipeline import readiness, run_questions
from termloom.services.validate import validate


def set_stage(project_dir, stage):
    p = project_dir / "ontology.yaml"
    p.write_text(re.sub(r"stage: [a-z-]+", f"stage: {stage}", p.read_text()))
    return load_config(project_dir)


def rules(cfg):
    return {(i.rule, i.focus.rsplit("/", 1)[-1]) for i in validate(load_project(cfg))}


def test_term_checks_in_every_stage(config):
    add_concept(config, ConceptSpec(label="Lorry", module="fleet", definition="A lorry with a closed body.",
                                    broader=["truck"], synonyms=["van"]))
    add_concept(config, ConceptSpec(label="Cars and bikes", module="fleet", definition="Things with wheels.",
                                    broader=["vehicle"]))
    found = rules(config)
    assert ("circular-definition", "lorry") in found
    assert ("circular-definition", "truck") not in found  # "vehicle" comes later; "motor vehicle" isn't circular
    assert ("compound-name", "cars-and-bikes") in found
    assert ("synonym-is-other-term", "lorry") in found  # "van" is another term's name
    # Truck has the synonym "lorry", now also the name of a term.
    assert ("synonym-is-other-term", "truck") in found


def test_search_only_names_are_not_names_of_the_term_or_of_another(config):
    truck = config.root / "vocab/fleet/truck.ttl"
    text = truck.read_text()  # Truck: synonym lorry; Van is another term
    truck.write_text(text[:-3] + ' ;\n    skos:hiddenLabel "truk"@en, "Lorry"@en, "TRUCK"@en, "van"@en, "Vrachtwagen"@nl .\n')
    issues = [i for i in validate(load_project(config)) if i.rule.startswith("search-name")]
    said = sorted((i.rule, i.severity, i.message) for i in issues)
    assert [(r, s) for r, s, _ in said] == [("search-name-equals-name", "error")] * 3 + [("search-name-is-other-term", "warning")]
    assert "has 'Lorry' both as another name and as a search-only name" in said[0][2]
    assert "has 'TRUCK' both as its name and as a search-only name" in said[1][2]
    assert "has 'Vrachtwagen' both as its name" in said[2][2]  # in its own language
    assert "has the search-only name 'van', which is a name of another term" in said[3][2]


def test_checks_that_wait_for_a_stage(project_dir):
    cfg = set_stage(project_dir, "vocabulary")
    found = {r for r, _ in rules(cfg)}
    assert "single-narrower" not in found and "missing-translation" not in found
    cfg = set_stage(project_dir, "thesaurus")
    found = rules(cfg)
    # Only Truck is narrower than Vehicle; Van's broader term "vehicle" too, so Vehicle has two.
    assert ("single-narrower", "vehicle") not in found
    assert ("missing-translation", "vehicle") in found  # names in nl, but no Dutch definitions


def test_properties_need_domain_and_range_from_the_ontology_stage(project_dir):
    cfg = set_stage(project_dir, "taxonomy")
    add_class(cfg, "fleet", "Vehicle", term="vehicle", definition="A vehicle in our fleet.")
    add_property(cfg, "fleet", "has driver")
    assert "property-domain-range" not in {r for r, _ in rules(cfg)}
    cfg = set_stage(project_dir, "ontology")
    assert ("property-domain-range", "hasDriver") in rules(cfg)


def test_a_module_that_has_more_than_its_stage_says(project_dir, capsys):
    def behind(cfg):
        return [i.message for i in validate(load_project(cfg)) if i.rule == "stage-behind"]

    cfg = set_stage(project_dir, "vocabulary")
    assert behind(cfg) == []  # two of four terms have a broader term: too few to say
    add_concept(cfg, ConceptSpec(label="Bus", module="fleet", definition="A long one for people.", broader=["vehicle"]))
    [said] = behind(cfg)
    assert "has the stage 'vocabulary', but 3 of its 5 terms have a broader term." in said and "'taxonomy'" in said
    r = readiness(load_project(cfg))["fleet"]
    assert r.to_dict()["ahead"] == {"stage": "taxonomy", "why": "3 of its 5 terms have a broader term"}
    assert main(["-C", str(project_dir), "readiness"]) == 0
    assert "looks like a module at the stage Taxonomy already: 3 of its 5 terms" in capsys.readouterr().out
    cfg = set_stage(project_dir, "taxonomy")
    assert behind(cfg) == [] and readiness(load_project(cfg))["fleet"].ahead is None
    for a, b in (("Bike", "bus"), ("Tram", "bus")):
        add_concept(cfg, ConceptSpec(label=a, module="fleet", definition="Moves people.", related=[b]))
    assert behind(cfg) == []  # three of seven, with Truck: some related terms are no thesaurus yet
    add_concept(cfg, ConceptSpec(label="Metro", module="fleet", definition="Moves people below the street.", related=["bus"]))
    [said] = behind(cfg)
    assert "4 of its 8 terms have a related term" in said and "'thesaurus'" in said
    cfg = set_stage(project_dir, "thesaurus")
    add_class(cfg, "fleet", "Vehicle", term="vehicle", definition="A vehicle in our fleet.")
    [said] = behind(cfg)
    assert "but it has 1 class." in said and "'ontology'" in said
    assert behind(set_stage(project_dir, "ontology")) == []


def test_readiness_lists_what_the_next_stage_needs(project_dir):
    cfg = set_stage(project_dir, "taxonomy")
    r = readiness(load_project(cfg))["fleet"]
    assert r.next == "thesaurus" and not r.ready
    by_text = {c.text: c for c in r.checks}
    assert by_text["Every term has a definition"].ok
    assert by_text["The module has a steward"].ok
    assert by_text["Every term has a broader term, or is a top term"].ok
    translations = by_text["Names and definitions in every language (en, nl)"]
    assert not translations.ok and translations.detail == "0 of 4 terms" and len(translations.items) == 4
    assert by_text["Other names are recorded"].ok
    assert {c.stage for c in r.checks} == {"metadata", "taxonomy", "thesaurus"}
    assert "Competency questions are written down" not in by_text  # that's for later


def test_competency_questions_are_run_against_the_data_and_examples(project_dir):
    cfg = set_stage(project_dir, "ontology")
    (project_dir / "questions").mkdir()
    (project_dir / "examples").mkdir()
    (project_dir / "examples" / "fleet.ttl").write_text(
        "@prefix t: <https://example.org/test/> .\n<https://example.org/data/truck-1> a t:truck .\n")
    (project_dir / "questions" / "fleet.yaml").write_text("""
- question: Which kinds of vehicle are there?
  query: SELECT ?k WHERE { ?k skos:broader t:vehicle }
  expect: [truck, van]
- question: Are there vehicles without a name?
  query: SELECT ?k WHERE { ?k skos:broader t:vehicle . FILTER NOT EXISTS { ?k skos:prefLabel ?n } }
  expect: none
- question: Which trucks do we have?
  query: SELECT ?x WHERE { ?x a t:truck }
  data: examples/fleet.ttl
- question: Which drivers drive which truck?
  query: SELECT ?d WHERE { ?d t:drives ?x }
- question: Who maintains a vehicle?
- question: Broken
  query: SELECT WHERE {
""")
    project = load_project(cfg)
    assert URIRef("https://example.org/data/truck-1") not in set(project.data.subjects())  # examples stay apart
    results = run_questions(project)["fleet"]
    assert [r.status for r in results] == ["pass", "pass", "pass", "fail", "open", "error"]
    issues = [i for i in validate(load_project(cfg)) if i.rule == "competency-question"]
    assert [i.severity for i in issues] == ["error", "warning"]
    assert "Which drivers drive which truck?" in issues[1].message
    r = readiness(load_project(cfg))["fleet"]
    by_text = {c.text: c for c in r.checks}
    assert by_text["Competency questions are written down"].ok
    assert by_text["Every competency question has a query that answers it"].detail == "3 of 6 answered"
    assert by_text["Example data shows the ontology in use"].ok


def test_question_files_are_checked(project_dir):
    (project_dir / "questions").mkdir()
    (project_dir / "questions" / "nope.yaml").write_text("- question: x\n")
    (project_dir / "questions" / "fleet.yaml").write_text("- query: SELECT * {}\n- question: y\n  data: missing.ttl\n")
    messages = [i.message for i in validate(load_project(load_config(project_dir))) if i.rule == "competency-question"]
    assert any("there is no module 'nope'" in m for m in messages)
    assert any("question 1: needs 'question'" in m for m in messages)
    assert any("missing.ttl doesn't exist" in m for m in messages)


def test_module_page_and_editor_show_the_stage_and_what_is_missing(project_dir, tmp_path_factory):
    import json

    from termloom.apps.cli import main

    cfg = set_stage(project_dir, "ontology")
    (project_dir / "questions").mkdir()
    (project_dir / "questions" / "fleet.yaml").write_text(
        "- question: Which kinds of vehicle are there?\n  query: SELECT ?k WHERE { ?k skos:broader t:vehicle }\n"
        "- question: Who maintains a vehicle?\n")
    out = tmp_path_factory.mktemp("site")
    assert main(["-C", str(cfg.root), "build", "--out", str(out)]) == 0
    page = (out / "m" / "fleet" / "progress.html").read_text()  # how far it is: a page of its own
    assert "Before the next stage, <strong>Knowledge graph</strong>" in page
    assert "Competency questions are written down" in page and "The ontology has classes" in page
    assert "<h2 id=\"questions\">Competency questions</h2>" in page and "no query yet" in page
    settings = json.loads((out / "edit" / "settings.json").read_text())
    fleet = settings["modules"][0]
    assert fleet["stage"] == "ontology" and fleet["stageLabel"] == "Ontology"
    assert fleet["readiness"]["next"] == "knowledge-graph" and not fleet["readiness"]["ready"]
    assert settings["stages"]["thesaurus"] == "Thesaurus"


def test_guide_command(project_dir, capsys):
    import json

    from termloom.apps.cli import main

    assert main(["-C", str(project_dir), "guide", "fleet"]) == 0
    out = capsys.readouterr().out
    assert out.startswith("Fleet\n-----\n") and "1. Purpose" in out and "What to do next" in out
    assert "terms approved" in out and "5. Try it" not in out  # shared words need three steps
    questions = project_dir / "questions" / "fleet.yaml"
    questions.parent.mkdir(exist_ok=True)
    questions.write_text("- question: Which kinds of vehicle are there?\n", encoding="utf-8")
    assert main(["-C", str(project_dir), "guide", "fleet", "--format", "json"]) == 0
    g = json.loads(capsys.readouterr().out)["fleet"]
    assert g["aim"] == "ontology" and [s["key"] for s in g["steps"]][-1] == "try"
    assert next(t for t in g["tasks"] if t["key"] == "choose-classes")["names"] == ["Vehicle"]
    assert main(["-C", str(project_dir), "guide", "nope"]) == 1


def test_readiness_command(project_dir, capsys):
    from termloom.apps.cli import main

    assert main(["-C", str(project_dir), "readiness"]) == 0
    out = capsys.readouterr().out
    assert out.startswith("Fleet: Taxonomy, next thesaurus\n")
    assert "  Thesaurus (next stage)\n" in out and "✗ Names and definitions in every language (en, nl) (0 of 4 terms)" in out
    assert "Not yet ready for the thesaurus stage." in out
    assert main(["-C", str(project_dir), "readiness", "nope"]) == 1


def test_test_cards(project_dir, tmp_path_factory):
    """Test cards (editor/testcards.js): sentences in the questions files, checked by the engine, in validate,
    readiness, the module page and the editor."""
    import json

    from termloom.apps.cli import main
    from termloom.files.questions import load_questions, load_tests

    cfg = set_stage(project_dir, "ontology")
    add_class(cfg, "fleet", "Vehicle")
    add_class(cfg, "fleet", "Lorry", subclass_of=["Vehicle"])
    add_class(cfg, "fleet", "Driver", rules=[])
    (project_dir / "questions").mkdir()
    (project_dir / "questions" / "fleet.yaml").write_text("""
- question: Which kinds of vehicle are there?
- test: Every Lorry is a Vehicle
- test: Every Vehicle is a Driver
- test: Every Wagon is a Vehicle
- test: [not, a, sentence]
""")
    cfg = load_config(project_dir)
    assert [t["text"] for t in load_tests(cfg)] == ["Every Lorry is a Vehicle", "Every Vehicle is a Driver", "Every Wagon is a Vehicle"]
    questions, problems = load_questions(cfg)
    assert [q.question for q in questions] == ["Which kinds of vehicle are there?"]
    assert any("item 5: a test card is one sentence" in p for p in problems)
    issues = [i for i in validate(load_project(cfg)) if i.rule == "test-card"]
    assert [(i.severity, i.file) for i in issues] == [("info", "questions/fleet.yaml")]  # not there yet: a note
    assert 'nothing called "wagon"' in issues[0].message
    check = next(c for c in readiness(load_project(cfg))["fleet"].checks if c.text == "Every test card holds")
    assert not check.ok and check.detail == "1 of 3 hold"
    out = tmp_path_factory.mktemp("site")
    assert main(["-C", str(cfg.root), "build", "--out", str(out)]) == 0
    page = (out / "m" / "fleet" / "progress.html").read_text()
    assert '<h2 id="tests">Test cards</h2>' in page and "doesn&#39;t follow yet" in page
    assert "Lorry is a kind of Vehicle." in page and 'href="../../o/' in page  # the why, linked
    snapshot = json.loads((out / "edit" / "snapshot.json").read_text())
    assert next(t["text"] for t in snapshot["tests"]) == "Every Lorry is a Vehicle"


def test_questions_without_a_query_are_read_from_their_form(project_dir):
    """A question in one of the forms of editor/questions.js needs no query: termloom writes it, and says what
    the question names that doesn't exist yet."""
    cfg = set_stage(project_dir, "ontology")
    add_class(cfg, "fleet", "Vehicle")
    add_class(cfg, "fleet", "Lorry", subclass_of=["Vehicle"])
    add_class(cfg, "fleet", "Driver")
    add_property(cfg, "fleet", "has driver", domain=["Vehicle"], range="Driver")
    (project_dir / "examples").mkdir()
    (project_dir / "examples" / "fleet.ttl").write_text(
        f"<https://example.org/data/l1> a <{cfg.ontology_ns}Lorry> ; <{cfg.ontology_ns}hasDriver> <https://example.org/data/d1> .\n"
        f"<https://example.org/data/d1> a <{cfg.ontology_ns}Driver> .\n")
    (project_dir / "questions").mkdir()
    (project_dir / "questions" / "fleet.yaml").write_text("""
- question: Which kinds of vehicle are there?
- question: Which vehicles have a driver?
  data: examples/fleet.ttl
- question: Which vehicles have a driver?
- question: Which vehicles carry dangerous goods?
- question: Who drives a lorry?
""")
    results = run_questions(load_project(cfg))["fleet"]
    assert [(r.status, r.generated) for r in results] == [("pass", True), ("pass", True), ("open", True), ("open", False), ("open", False)]
    assert results[0].detail == "1 answer (termloom's query, from the question's form)"
    assert "add example data" in results[2].detail
    assert results[3].detail == 'There is no property in "carry dangerous goods" in the ontology yet.'
    assert results[4].detail == "no query yet"
    infos = [i for i in validate(load_project(cfg)) if i.rule == "competency-question"]
    assert [i.severity for i in infos] == ["info"] and "carry dangerous goods" in infos[0].message
    check = next(c for c in readiness(load_project(cfg))["fleet"].checks if c.text.startswith("Every competency question"))
    assert check.detail == "2 of 5 answered"


def test_questions_have_phrasings_and_first_questions(project_dir, tmp_path_factory):
    import json

    from termloom.apps.cli import main
    from termloom.files.questions import load_questions

    (project_dir / "questions").mkdir()
    (project_dir / "questions" / "fleet.yaml").write_text(
        "- question: Which kinds of vehicle are there?\n"
        "  phrasings:\n    - \"What vehicles do we have?\"\n    - \"Which kinds of vehicle are there?\"\n"
        "  onboarding: true\n"
        "  query: SELECT ?k WHERE { ?k skos:broader t:vehicle }\n"
        "- question: Which trucks are there?\n  phrasings: \"What trucks do we have?\"\n"
        "  query: SELECT ?k WHERE { ?k skos:broader t:truck }\n  expect: none\n"
        "- question: Who maintains a vehicle?\n")
    cfg = load_config(project_dir)
    qs, problems = load_questions(cfg)
    assert not problems
    # The question itself isn't one of its phrasings; one phrasing may be written without a list.
    assert [(q.phrasings, q.onboarding) for q in qs] == [(["What vehicles do we have?"], True),
                                                         (["What trucks do we have?"], False), ([], False)]
    assert not [i for i in validate(load_project(cfg)) if i.rule == "competency-question" and i.severity != "info"]

    out = tmp_path_factory.mktemp("site")
    assert main(["-C", str(project_dir), "build", "--out", str(out)]) == 0
    page = (out / "m" / "fleet.html").read_text()
    answers = page[page.index('id="answers"'):page.index("</ul>", page.index('id="answers"'))]
    # The answered questions only, the first for newcomers first, with how else people ask them.
    assert answers.index("Which kinds of vehicle") < answers.index("Which trucks") and "Who maintains" not in answers
    assert "start here" in answers and "Also asked as: “What vehicles do we have?”" in answers
    data = json.loads((out / "api" / "m" / "fleet.json").read_text())
    assert data["questions"][0] == {"question": "Which kinds of vehicle are there?", "onboarding": True,
                                    "phrasings": ["What vehicles do we have?"], "answered": True}
    assert data["questions"][2]["answered"] is False


def test_phrasings_are_checked(project_dir):
    (project_dir / "questions").mkdir()
    (project_dir / "questions" / "fleet.yaml").write_text(
        "- question: Which trucks are there?\n  phrasings: [1, 2]\n"
        "- question: Which vans are there?\n  onboarding: yes please\n"
        "- question: Which vehicles are there?\n  phrasings:\n    - \"Which drivers are there?\"\n"
        "- question: Which drivers are there?\n")
    issues = [i for i in validate(load_project(load_config(project_dir))) if i.rule == "competency-question"]
    errors = [i.message for i in issues if i.severity == "error"]
    assert any("question 1: 'phrasings' is a list" in m for m in errors)
    assert any("question 2: 'onboarding' is true or false" in m for m in errors)
    # One wording for two questions: an assistant couldn't tell which is meant. A warning, not an error.
    [repeated] = [i for i in issues if i.severity == "warning"]
    assert '"Which drivers are there?" is a wording of both "Which vehicles are there?" and "Which drivers' \
        in repeated.message


def test_skos_quality_checks_after_qskos(config):
    def extend(term, more):
        path = config.root / f"vocab/fleet/{term}.ttl"
        path.write_text(path.read_text()[:-3] + f" ;\n    {more} .\n")

    extend("truck", "skos:related t:van")  # siblings: both kinds of Vehicle
    extend("van", "skos:exactMatch <https://www.wikidata.org/wiki/Q193468> ; "
                  "skos:broadMatch <https://www.wikidata.org/wiki/Q193468> ; skos:closeMatch t:driver")
    extend("driver", 'skos:altLabel "  "@en, "chauf\\nfeur"@en ; skos:note "Has a licence.\\u0007"@en ; '
                     'skos:historyNote "Two lines\\nare fine in a note."@en')
    add_concept(config, ConceptSpec(label="Articulated lorry", module="fleet", definition="A truck in two parts.",
                                    broader=["truck", "vehicle"]))
    found = {(i.rule, i.severity, i.message) for i in validate(load_project(config))
             if i.rule in ("empty-text", "mapping-clash", "mapping-inside", "redundant-broader", "related-siblings")}
    said = sorted((r, s, m.split(": ", 1)[1]) for r, s, m in found)
    assert said == [
        ("empty-text", "error", "has a note (en) with an invisible control character: 'Has a licence.␣'. Retype it."),
        ("empty-text", "error", "has an empty other name (en). Remove it, or write it."),
        ("empty-text", "error", "has another name (en) with an invisible control character or a line break: 'chauf␣feur'. Retype it."),
        ("mapping-clash", "error", "has https://www.wikidata.org/wiki/Q193468 both as an exact match and as a broader match. "
                                   "It can't be the same and different; keep one."),
        ("mapping-inside", "warning", "has Driver, in the same module, as a close match. Matches link to other vocabularies; "
                                      "inside a module, use related terms."),
        ("redundant-broader", "warning", "has Vehicle as a broader term, but Vehicle is above it already, through Truck. "
                                         "Remove the direct link."),
        ("related-siblings", "info", "is related to Van, and both are kinds of Vehicle. Siblings are shown together already; "
                                     "a related link between them helps only when people mix them up (then say so in the scope note)."),
    ]
