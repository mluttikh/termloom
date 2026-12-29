"""A file that termloom exports must be of use to somebody who has nothing else: no website, no project, no termloom. For a source of
every kind, these tests look only in the file, as such a reader would: what is it, where in it, and where is the original?"""

import json
import re
from pathlib import Path
from urllib.parse import unquote

import pytest
import yaml
from rdflib import Graph, URIRef
from rdflib.namespace import SKOS
from test_source_files import SECRETS, about_truck, write
from test_sources import build

from termloom.apps.cli import main
from termloom.files.config import load_config

ROOT = Path(__file__).resolve().parents[1]
T = "https://example.org/test/"
EXAMPLES = {
    **yaml.safe_load((ROOT / "tests/fixtures/sources/every_kind.yaml").read_text(encoding="utf-8")),
    # the cases without an example there: a restricted one, and two versions at one address
    "secret-deal": {"type": "document", "title": SECRETS[2], "access": "restricted", "owner": SECRETS[3], "url": SECRETS[0]},
    "rules-2025": {"type": "webpage", "title": "Rules of the port", "version": "2025", "url": "https://port.example/rules"},
    "rules-2026": {"type": "webpage", "title": "Rules of the port", "version": "2026", "url": "https://port.example/rules"},
}
PLACE = "part 7, line 2"

# What the reader asks. Only words of others: Dublin Core, SKOS, schema.org and OMG's Commons.
ASK = """
PREFIX dc: <http://purl.org/dc/elements/1.1/> PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX schema: <https://schema.org/> PREFIX av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/>
SELECT ?term ?words ?source ?title ?said ?number ?url WHERE {
  ?term dc:source ?words .
  OPTIONAL { ?term dcterms:source|av:directSource ?source . ?source dcterms:bibliographicCitation ?said ; dcterms:title ?title
    FILTER(?words = ?said || STRSTARTS(STR(?words), CONCAT(STR(?said), ", ")) || STRSTARTS(STR(?words), CONCAT(STR(?said), " (")))
    OPTIONAL { ?source dcterms:identifier ?number } OPTIONAL { ?source schema:url ?url } }
}"""


def one(value) -> str:
    return ", ".join(value) if isinstance(value, list) else str(value or "")


@pytest.fixture(scope="module")
def files(tmp_path_factory):
    """Every file that leaves the project, away from it: {name: text}. Each kind of source has a term of its own, one half quoted."""
    from conftest import project_dir as make

    root = tmp_path_factory.mktemp("project")
    make.__wrapped__(root)
    terms = []
    for i, (key, data) in enumerate(EXAMPLES.items()):
        write(root, key, data.get("body", ""), **{k: v for k, v in data.items() if k != "body"})
        prop = "cmns-av:directSource" if i % 2 else "dcterms:source"
        (root / f"vocab/fleet/on-{key}.ttl").write_text(f"""
            @prefix skos: <{SKOS}> . @prefix dcterms: <http://purl.org/dc/terms/> .
            @prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .
            <{T}on-{key}> a skos:Concept ; skos:prefLabel "On {key}"@en ; skos:definition "It rests on {key}."@en ;
              skos:inScheme <{T}fleet> ; {prop} <{T}sources/{key}#part%207,%20line%202> .""", encoding="utf-8")
        terms.append(f"<{T}sources/{key}#part%207,%20line%202>")
    about_truck(root, f"\n<{T}truck> <http://purl.org/dc/terms/source> {', '.join(terms)} .\n")  # and one that rests on all of them
    assert main(["-C", str(root), "check", "--only", "format", "--fix"]) == 0
    out = tmp_path_factory.mktemp("site")
    build(root, out)
    assert main(["-C", str(root), "convert", "to", "protege", "-o", str(out / "merged.ttl")]) == 0
    assert main(["-C", str(root), "convert", "to", "digest", "-o", str(out / "digest.json")]) == 0
    names = [out / "merged.ttl", out / "digest.json", *out.glob("downloads/t.*"), *out.glob("c/truck.*"), *out.glob("c/on-*.ttl"), *out.glob("c/on-*.jsonld")]
    return load_config(root), {p.relative_to(out).as_posix(): p.read_text(encoding="utf-8") for p in names if p.suffix in (".ttl", ".jsonld", ".json")}


def graph(text: str, name: str) -> Graph:
    return Graph().parse(data=text, format="json-ld" if name.endswith(".jsonld") else "turtle")


def check(rows, key: str, name: str) -> None:
    """What the reader finds for one source, against what somebody once filled in."""
    data, access = EXAMPLES[key], EXAMPLES[key].get("access", "public")
    if access == "restricted":
        assert [(str(r.words), r.source) for r in rows] == [("A restricted source", None)], (name, key)
        return
    [r] = rows
    words = str(r.words)
    assert str(r.title) == data["title"], (name, key)
    assert data["title"] in words and f", {PLACE}" in words, (name, key, words)
    assert one(data.get("number")) in ("", str(r.number)), (name, key)
    if access == "internal":
        assert "internal" in words and r.url is None and one(data.get("owner")) in words, (name, key)
        return
    address = data.get("url") or (f"https://doi.org/{data['doi']}" if data.get("doi") else "")
    assert str(r.url or "") == address, (name, key)
    for field in ("publisher", "in", "version"):  # so that it can be found without an address
        assert one(data.get(field)) in words, (name, key, field)


def test_each_term_file_says_by_itself_what_the_term_rests_on(files):
    _, texts = files
    for key in EXAMPLES:
        for end in ("ttl", "jsonld"):
            name = f"c/on-{key}.{end}"
            check(list(graph(texts[name], name).query(ASK)), key, name)


@pytest.mark.parametrize("name", ["merged.ttl", "downloads/t.ttl", "downloads/t.jsonld"])
def test_a_file_with_the_whole_vocabulary_says_it_for_every_term(files, name):
    _, texts = files
    g = graph(texts[name], name)
    by_term: dict[str, list] = {}
    for r in g.query(ASK):
        by_term.setdefault(str(r.term), []).append(r)
    for key in EXAMPLES:
        check(by_term[f"{T}on-{key}"], key, name)
    # the term that rests on all of them: each line leads to its own source, and none is left over
    on_all, shown = by_term[f"{T}truck"], [k for k, d in EXAMPLES.items() if d.get("access") != "restricted"]
    longest: dict[str, str] = {}
    for r in on_all:
        if r.source is not None and len(str(r.said)) > len(longest.get(str(r.words), "")):
            longest[str(r.words)] = str(r.said)
    assert len(longest) == len({str(r.source) for r in on_all if r.source is not None}) == len(shown)


def test_no_name_in_a_file_needs_our_website(files):
    """A name under the vocabulary's sources/ is only a name: the same file says what it is. And a place is never only in an address."""
    _, texts = files
    for name, text in texts.items():
        if name.endswith((".ttl", ".jsonld")):
            g = graph(text, name)
            ours = {o for o in g.objects() if isinstance(o, URIRef) and str(o).startswith(f"{T}sources/")}
            assert all((o, None, None) in g and "#" not in str(o) for o in ours), name
        assert "secret-deal" not in re.sub(r"on-secret-deal|On secret-deal|rests on secret-deal", "", text), name
        assert not any(s in text for s in SECRETS), name


def test_the_json_of_a_term_names_the_original_too(files):
    _, texts = files
    said = json.loads(texts["c/truck.json"])["sources"]
    assert said.count({"title": "A restricted source"}) == 1 and all("words" not in x for x in said)
    assert {x["url"] for x in said if "url" in x} == {str(o) for o in graph(texts["c/truck.ttl"], "").objects(URIRef(f"{T}truck"), URIRef("http://purl.org/dc/terms/source"))}


def test_the_digest_says_it_in_words(files):
    _, texts = files
    entities = {e["iri"]: e for e in json.loads(texts["digest.json"])["entities"]}
    for key, data in EXAMPLES.items():
        [said] = entities[f"{T}on-{key}"]["citations"]
        if data.get("access") == "restricted":
            assert said["text"] == "A restricted source" and "url" not in said
            continue
        assert data["title"] in said["text"] and said["text"].endswith(f", {PLACE}")
        if data.get("access", "public") == "public":
            assert unquote(said.get("url", "")) == (data.get("url") or (f"https://doi.org/{data['doi']}" if data.get("doi") else ""))
