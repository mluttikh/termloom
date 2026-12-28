import re

import pytest
from rdflib import URIRef
from rdflib.namespace import SKOS

from termloom.apps.cli import main
from termloom.changes.authoring import ConceptSpec, add_concept
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model.ontology import add_class, add_property
from termloom.model.pipeline import guide, run_questions
from termloom.services.validate import validate


def set_aim(project_dir, aim):
    """The aim of the project's modules; "" takes the line out."""
    p = project_dir / "ontology.yaml"
    p.write_text(re.sub(r" +aim: [a-z]+\n", f"    aim: {aim}\n" if aim else "", p.read_text()))
    return load_config(project_dir)


def rules(cfg):
    return {(i.rule, i.focus.rsplit("/", 1)[-1]) for i in validate(load_project(cfg))}


def test_term_checks(config):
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


def test_a_missing_translation_is_a_warning_once_a_term_is_approved(config):
    found = {i.focus.rsplit("/", 1)[-1]: i.severity for i in validate(load_project(config)) if i.rule == "missing-translation"}
    assert found["vehicle"] == "warning"  # names in nl, but no Dutch definitions
    truck = config.root / "vocab/fleet/truck.ttl"
    truck.write_text(re.sub(r"adms:status <[^>]+>|adms:status [\w-]+:\w+", "adms:status <http://purl.org/adms/status/UnderDevelopment>", truck.read_text()))
    found = {i.focus.rsplit("/", 1)[-1]: i.severity for i in validate(load_project(config)) if i.rule == "missing-translation"}
    assert (found["truck"], found["vehicle"]) == ("info", "warning")


def test_many_top_terms_are_only_worth_a_note_in_a_tree(project_dir):
    cfg = load_config(project_dir)
    for i in range(14):
        add_concept(cfg, ConceptSpec(label=f"Thing {i}", module="fleet", definition="One of them."))
    assert ("many-top-terms", "fleet") in rules(cfg)
    for f in ("truck", "van"):
        p = project_dir / f"vocab/fleet/{f}.ttl"
        p.write_text(re.sub(r"skos:broader [^;.]+", "skos:topConceptOf <https://example.org/test/fleet> ", p.read_text()))
    assert not any((c, SKOS.broader, None) in load_project(cfg).data for c in load_project(cfg).data.subjects())
    assert "many-top-terms" not in {r for r, _ in rules(cfg)}  # a flat list has no tree to tidy


def test_properties_need_domain_and_range(project_dir):
    cfg = load_config(project_dir)
    add_property(cfg, "fleet", "has driver")
    assert ("property-domain-range", "hasDriver") in rules(cfg)


def test_the_aim_is_worked_out_and_a_written_one_that_is_behind_is_said(project_dir):
    from termloom.apps.mcp import Vocabulary

    def behind(cfg):
        return [i.message for i in validate(load_project(cfg)) if i.rule == "aim-behind"]

    def aims(cfg):
        return guide(load_project(cfg))["fleet"]["aim"], Vocabulary.load(cfg).modules[0]["aim"]

    cfg = set_aim(project_dir, "vocabulary")
    assert behind(cfg) == [] and aims(cfg) == ("vocabulary", "vocabulary")
    add_class(cfg, "fleet", "Vehicle", term="vehicle", definition="A vehicle in our fleet.")
    [said] = behind(cfg)
    assert "has the aim 'vocabulary' (shared words), but it has 1 class." in said and "aim: ontology" in said
    cfg = set_aim(project_dir, "")
    assert behind(cfg) == [] and aims(cfg) == ("ontology", "ontology")


def test_an_unknown_aim_is_refused_and_an_old_stage_does_nothing(project_dir):
    from termloom.files.config import ConfigError

    p = project_dir / "ontology.yaml"
    text = p.read_text()
    p.write_text(text.replace("aim: vocabulary", "aim: thesaurus"))
    with pytest.raises(ConfigError, match="unknown aim 'thesaurus'"):
        load_config(project_dir)
    p.write_text(text.replace("aim: vocabulary", "stage: knowledge-graph"))  # as before 0.18
    cfg = load_config(project_dir)
    assert cfg.module("fleet").aim == "" and guide(load_project(cfg))["fleet"]["aim"] == "vocabulary"


def test_competency_questions_are_run_against_the_data_and_examples(project_dir):
    cfg = set_aim(project_dir, "ontology")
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
    steps = {s["key"]: s["detail"] for s in guide(load_project(cfg))["fleet"]["steps"]}
    assert steps["purpose"].endswith("6 questions") and steps["try"] == "3 of 6 questions answered"


def test_question_files_are_checked(project_dir):
    (project_dir / "questions").mkdir()
    (project_dir / "questions" / "nope.yaml").write_text("- question: x\n")
    (project_dir / "questions" / "fleet.yaml").write_text("- query: SELECT * {}\n- question: y\n  data: missing.ttl\n")
    messages = [i.message for i in validate(load_project(load_config(project_dir))) if i.rule == "competency-question"]
    assert any("there is no module 'nope'" in m for m in messages)
    assert any("question 1: needs 'question'" in m for m in messages)
    assert any("missing.ttl doesn't exist" in m for m in messages)


def test_module_page_and_editor_show_the_aim_and_what_comes_next(project_dir, tmp_path_factory):
    import json

    from termloom.apps.cli import main

    cfg = set_aim(project_dir, "ontology")
    (project_dir / "questions").mkdir()
    (project_dir / "questions" / "fleet.yaml").write_text(
        "- question: Which kinds of vehicle are there?\n  query: SELECT ?k WHERE { ?k skos:broader t:vehicle }\n"
        "- question: Who maintains a vehicle?\n")
    out = tmp_path_factory.mktemp("site")
    assert main(["-C", str(cfg.root), "build", "--out", str(out)]) == 0
    page = (out / "m" / "fleet" / "progress.html").read_text()  # how far it is: a page of its own
    assert "Its aim: <strong>an ontology</strong>" in page and "What to do next" in page and "Choose the first classes" in page
    assert "<h2 id=\"questions\">Competency questions</h2>" in page and "no query yet" in page
    settings = json.loads((out / "edit" / "settings.json").read_text())
    fleet = settings["modules"][0]
    assert fleet["aim"] == "ontology" and settings["aims"] == {"vocabulary": "Shared words", "ontology": "An ontology"}
    assert "readiness" not in fleet and len(fleet["questions"]) == 2


def test_guide_command(project_dir, capsys):
    import json

    from termloom.apps.cli import main

    assert main(["-C", str(project_dir), "guide", "fleet"]) == 0
    out = capsys.readouterr().out
    assert out.startswith("Fleet: shared words\n-------------------\n") and "1. Purpose" in out and "What to do next" in out
    assert "terms approved" in out and "5. Try it" not in out  # shared words need three steps
    set_aim(project_dir, "")
    questions = project_dir / "questions" / "fleet.yaml"
    questions.parent.mkdir(exist_ok=True)
    questions.write_text("- question: Which kinds of vehicle are there?\n", encoding="utf-8")
    assert main(["-C", str(project_dir), "guide", "fleet", "--format", "json"]) == 0
    g = json.loads(capsys.readouterr().out)["fleet"]
    assert g["aim"] == "ontology" and [s["key"] for s in g["steps"]][-1] == "try"
    assert next(t for t in g["tasks"] if t["key"] == "choose-classes")["names"] == ["Vehicle"]
    assert [q["status"] for q in g["questions"]] == ["open"] or g["questions"][0]["question"].startswith("Which kinds")
    assert main(["-C", str(project_dir), "guide", "fleet"]) == 0
    assert "The questions\n" in capsys.readouterr().out
    assert main(["-C", str(project_dir), "guide", "nope"]) == 1


def test_readiness_is_for_data_and_ai(project_dir, capsys):
    assert main(["-C", str(project_dir), "readiness"]) == 2
    assert "termloom guide" in capsys.readouterr().err
    assert main(["-C", str(project_dir), "readiness", "--ai"]) == 0
    assert main(["-C", str(project_dir), "readiness", "--ai", "nope"]) == 1


def test_a_module_without_a_steward_is_asked_for_one(project_dir):
    p = project_dir / "ontology.yaml"
    assert "steward" not in {t["key"] for t in guide(load_project(load_config(project_dir)))["fleet"]["tasks"]}
    p.write_text(re.sub(r" +steward: .*\n", "", p.read_text()))
    assert "steward" in {t["key"] for t in guide(load_project(load_config(project_dir)))["fleet"]["tasks"]}


def test_test_cards(project_dir, tmp_path_factory):
    """Test cards (editor/testcards.js): sentences in the questions files, checked by the engine, in validate,
    the guide, the module page and the editor."""
    import json

    from termloom.apps.cli import main
    from termloom.files.questions import load_questions, load_tests

    cfg = set_aim(project_dir, "ontology")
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
    g = guide(load_project(cfg))["fleet"]
    assert g["steps"][-1]["detail"].endswith("1 of 3 test cards true")
    assert next(x for x in g["tasks"] if x["key"] == "test-cards")["items"] == ["Every Vehicle is a Driver", "Every Wagon is a Vehicle"]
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
    cfg = set_aim(project_dir, "ontology")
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
    assert guide(load_project(cfg))["fleet"]["steps"][-1]["detail"] == "2 of 5 questions answered"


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
                                     "a related link between them helps only when people mix them up (then say so in the scope note of one of them)."),
    ]
