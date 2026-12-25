"""What the words and rules mean, from one source (words.js, rules.json): `termloom explain`, the MCP server's explain, and
the question marks on the website."""

import json
import re

import pytest

from termloom.apps.cli import main
from termloom.apps.mcp import Server, ToolError
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.publishing.site import SiteBuilder
from termloom.services.validate import RULES
from termloom.services.words import explain, words


@pytest.mark.parametrize(("asked", "names"), [
    ("domain", ["Domain"]), ("Broader", ["Broader term"]), ("rdfs:subClassOf", ["Subclass of"]), ("only", ["At least one and only"]),
    ("key", ["Keys"]), ("individuals", ["Individual"]), ("match", ["Links to other vocabularies"]), ("class", ["Class"]),
    ("restates-definition", ["restates-definition"]), ("restates definition", ["restates-definition"]),
])
def test_a_word_is_found_by_its_name_its_formal_name_or_a_part_of_it(asked, names):
    assert [x.name for x in explain(asked)[0]] == names


def test_what_is_not_there_gets_the_names_that_look_like_it():
    assert explain("domian") == ([], ["Domain"])
    assert explain("  ") == ([], [])


def test_every_rule_is_explained_without_addresses_that_lead_nowhere():
    for rid in RULES:
        [found], _ = explain(rid)
        assert found.text and found.fix and "](" not in found.text + found.fix, rid


def test_the_command(capsys):
    assert main(["explain", "broader", "term"]) == 0
    said = capsys.readouterr().out
    assert said.startswith("Broader term (skos:broader)\n\nA more general term")
    assert said.endswith("Read more: https://mluttikh.github.io/termloom/concepts/building-blocks/#broader-term\n")
    assert main(["explain", "restates-definition"]) == 0
    said = capsys.readouterr().out
    assert "To repair it: " in said and "/reference/validation-rules/#restates-definition" in said
    assert main(["explain", "domian"]) == 1
    assert "Did you mean: Domain?" in capsys.readouterr().err
    assert main(["explain"]) == 0
    listed = capsys.readouterr().out
    assert all(name in listed for name in words())


def test_an_assistant_gets_the_same_text_and_the_address(config):
    server = Server(load_config(config.root))
    try:
        [found] = server.tool_explain("rdfs:domain")["explanations"]
        assert found == {"name": "Domain", "formal_names": ["rdfs:domain"], "explanation": words()["Domain"].text,
                         "read_more": "https://mluttikh.github.io/termloom/concepts/building-blocks/#domain"}
        assert len(server.tool_explain()["words"]) == len(words())
        with pytest.raises(ToolError, match="Did you mean: Domain"):
            server.tool_explain("domian")
    finally:
        server.close()


def test_the_website_has_the_text_of_every_word_its_pages_mark(config, tmp_path):
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(config.root)), out).build()
    script = (out / "assets" / "words.js").read_text(encoding="utf-8")
    said = json.loads(script.removeprefix("window.TERMLOOM_WORDS = ").rstrip(";\n"))
    assert said["Domain"] == [words()["Domain"].text, ["rdfs:domain"]]
    marks = {tuple(m) for page in out.glob("*/*.html") for m in
             re.findall(r'<a class="explain" data-word="([^"]+)" href="([^"]+)"', page.read_text(encoding="utf-8"))}
    assert marks  # each leads to the same place as `termloom explain`
    assert all(words()[name].page == href for name, href in marks)
