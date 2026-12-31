"""The website's home page: the search in the page, and the subjects with the terms to know first (publishing/key_words.py)."""

import re
import subprocess
from types import SimpleNamespace

from test_feed import commit

from termloom.changes.authoring import add_module_to_config, import_csv
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.publishing.key_words import in_turn, key_words, named_in_definitions
from termloom.publishing.site import SiteBuilder


def term(label, definition="", status="approved", **links):
    return SimpleNamespace(iri=label, label=label, definition=definition, status=status, **{"broader": [], "narrower": [], "related": [], **links})


def home(root, out) -> str:
    SiteBuilder(load_project(load_config(root)), out).build()
    return (out / "index.html").read_text(encoding="utf-8")


def main(page: str) -> str:
    return page[page.index("<main"):page.index("</main>")]


def links(text: str) -> list[str]:
    return re.findall(r'<a [^>]*href="(c/[^"]+)"', text)


def test_the_words_are_those_that_other_definitions_name():
    terms = [term("Shipment", "Goods on their way: one shipment, or more shipments."),  # its own definition doesn't count
             term("Shipping unit", "A part of a shipment."), term("Delivery", "Shipments, and shipments again, that arrived."),
             term("Company", "Who sends."), term("Sender", "One of the companies with a shipping unit."), term("Unit", "A measure.")]
    named = named_in_definitions(terms)
    # Once per definition, in the plural too; inside a longer name as well ("shipping unit" names Unit).
    assert named == {"Shipment": 2, "Company": 1, "Shipping unit": 1, "Unit": 1}
    assert [v.label for v in key_words(terms, named)] == ["Shipment", "Company", "Shipping unit", "Unit"]


def test_links_decide_between_equals_and_old_terms_stay_out():
    terms = [term("Alpha"), term("Beta", related=[1, 2]), term("Gamma", broader=[1]), term("Delta", "See omega.", "deprecated", narrower=[1, 2, 3])]
    assert [v.label for v in key_words(terms, named_in_definitions(terms))] == ["Beta", "Gamma", "Alpha"]
    assert not named_in_definitions([]) and key_words([], named_in_definitions([])) == []


def test_words_from_every_subject_in_turn():
    assert in_turn([["a", "b", "c"], ["d"], [], ["e", "f"]]) == ["a", "d", "e", "b", "f"]
    assert in_turn([]) == []


def test_one_module_has_its_words_under_the_search(config, tmp_path):
    page = home(config.root, tmp_path / "site")
    assert page.count('id="q"') == 1 and 'id="q"' in main(page)  # one search on the page, not in the top bar
    assert '<label for="q" class="js-only">Look up a word</label>' in page
    assert "Subjects</h2>" not in page and "For example:" in page
    assert links(main(page))[0] == "c/vehicle.html" and '<a href="m/fleet.html">all 4 terms</a>' in page
    other = (tmp_path / "site" / "terms.html").read_text(encoding="utf-8")
    assert 'id="q"' in other[:other.index("<main")]


def test_each_subject_has_its_words_and_no_counts(config, tmp_path):
    add_module_to_config(config, "people", "People", "vocabulary", "@someone")
    csv = tmp_path / "people.csv"
    csv.write_text("id,module,label,definition,status\n" + "".join(f"p{i},people,Person {i},Someone who drives.,draft\n" for i in range(6)))
    import_csv(load_config(config.root), csv)
    page = main(home(config.root, tmp_path / "site"))
    subjects = page[page.index('id="modules"'):page.index("Something missing")]
    assert re.findall(r'<h3><a href="([^"]+)"', subjects) == ["m/fleet.html", "m/people.html"]
    assert len(links(subjects)) == 8 and links(subjects)[0] == "c/vehicle.html"
    assert '<a class="muted" href="m/people.html">all 6 terms</a>' in subjects and "all 4 terms" not in subjects
    assert "For example:" not in page and "steward" not in page and "draft" not in page
    assert re.search(r"<p>10 terms · languages: en, nl", page) and '<a href="progress.html">How far it is</a>' in page


def test_many_subjects_are_a_list_with_words_to_try(config, tmp_path):
    for i in range(9):
        add_module_to_config(load_config(config.root), f"area{i}", f"Area {i}", "vocabulary", "@someone")
    page = main(home(config.root, tmp_path / "site"))
    subjects = page[page.index('id="modules"'):page.index("Something missing")]
    assert 'class="subjects-list many"' in subjects and not links(subjects) and subjects.count("<h3>") == 10
    assert "Filter the 10 subjects" in subjects and links(page) == [f"c/{x}.html" for x in ("vehicle", "truck", "driver", "van")]


def test_the_newest_articles_and_changes(project_dir, tmp_path):
    subprocess.run(["git", "init", "-q"], cwd=project_dir, check=True)
    (project_dir / "articles").mkdir(exist_ok=True)
    for i, name in enumerate(["Old", "Newer", "Newest", "Middle"]):
        (project_dir / f"articles/{name.lower()}.md").write_text(f"---\nabout: truck\nsummary: About {name}.\n---\n# {name}\n\nText.\n", encoding="utf-8")
        commit(project_dir, f"Add {name}", f"2026-11-0{[1, 3, 4, 2][i]}")
    page = main(home(project_dir, tmp_path / "site"))
    assert re.findall(r'<li><a href="a/[^"]+">([^<]+)</a><br><span class="muted small">([^<]+)<', page) == [
        ("Newest", "About Newest."), ("Newer", "About Newer."), ("Middle", "About Middle.")]
    assert '<a href="a/index.html">All 4 articles</a>' in page
    assert "Changed lately" not in page  # every term came with the first commit: that is the start, not a change

    van = project_dir / "vocab/fleet/van.ttl"
    van.write_text(van.read_text(encoding="utf-8").replace("A small motor vehicle", "A light motor vehicle"), encoding="utf-8")
    commit(project_dir, "Say it better", "2026-11-05")
    page = main(home(project_dir, tmp_path / "site2"))
    lately = page[page.index("Changed lately"):page.index("All changes")]
    assert re.findall(r'<a href="([^"]+)">([^<]+)</a> <span class="muted small">([^<]+)<', lately) == [
        ("c/van.html", "Van", "5 November 2026"), ("c/driver.html", "Driver", "1 November 2026"), ("c/truck.html", "Truck", "1 November 2026")]


def test_no_articles_and_no_history_leave_no_empty_headings(config, tmp_path):
    page = main(home(config.root, tmp_path / "site"))
    assert "Articles</h2>" not in page and "Changed lately" not in page and "Something missing or wrong?</h2>" in page
