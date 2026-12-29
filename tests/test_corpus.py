"""Files written by other tools (tests/corpus/) survive the editor: it reads them, writes them as
`termloom check --fix` does, and saving a term, class or property changes only what was changed."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from rdflib import Graph, Literal, URIRef
from rdflib.compare import isomorphic, to_isomorphic
from rdflib.namespace import SKOS

from termloom.files.fmt import format_text
from termloom.model.project_data import editor_settings

ROOT = Path(__file__).parent.parent
CORPUS = sorted((ROOT / "tests" / "corpus").glob("*.ttl"))
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="needs Node.js")


def node(script: str, payload: dict) -> dict:
    r = subprocess.run(["node", str(ROOT / "tests" / "js" / script)], input=json.dumps(payload),
                       capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


def explain(a: Graph, b: Graph) -> str:
    from rdflib.compare import graph_diff

    _, only_a, only_b = graph_diff(to_isomorphic(a), to_isomorphic(b))
    return "only before:\n" + only_a.serialize(format="nt") + "\nonly after:\n" + only_b.serialize(format="nt")


@pytest.mark.parametrize("path", CORPUS, ids=lambda p: p.stem)
def test_the_editor_formats_like_termloom_fmt(path, config):
    text = path.read_text(encoding="utf-8")
    payload = {"prefixes": config.all_prefixes(), "languages": config.languages, "files": {"f": text}, "edits": []}
    result = node("turtle_parity.mjs", payload)["files"]["f"]
    assert result.get("text") == format_text(config, text), result.get("error")


@pytest.mark.parametrize("path", CORPUS, ids=lambda p: p.stem)
def test_saving_changes_only_what_was_changed(path, config):
    text = path.read_text(encoding="utf-8")
    rel = f"vocab/fleet/{path.stem}.ttl"
    result = node("corpus_roundtrip.mjs", {"settings": editor_settings(config, "local"), "files": {rel: text}})
    assert result["errors"] == {}
    saved = result["saved"].get(rel, {})
    assert saved, "the editor found no term, class or property in the file"
    original = Graph().parse(data=text, format="turtle")
    for subject, out in saved.items():
        same = Graph().parse(data=out["same"], format="turtle")
        assert isomorphic(same, original), f"{subject} saved unchanged:\n{explain(original, same)}"
        changed = Graph().parse(data=out["changed"], format="turtle")
        expected = Graph().parse(data=text, format="turtle")
        s = URIRef(subject)
        first = sorted(o for o in expected.objects(s, SKOS.definition) if o.language == config.default_language)[:1]
        for o in first:
            expected.remove((s, SKOS.definition, o))
        expected.add((s, SKOS.definition, Literal("Changed in the editor.", lang=config.default_language)))
        assert isomorphic(changed, expected), f"{subject} with a new definition:\n{explain(expected, changed)}"
