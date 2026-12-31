"""Context packs (R9.3): a module's approved vocabulary, compact, within a size; the same on the website
(packs/) and from termloom ai serve (get_context_pack)."""

import json
import shutil
from pathlib import Path

import pytest
import yaml

from termloom.apps import mcp
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project
from termloom.publishing.site import SiteBuilder
from termloom.services.packs import project_packs

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    root = tmp_path_factory.mktemp("demo") / "acme"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns(".termloom", "dist"))
    out = root / "dist" / "site"
    sb = SiteBuilder(load_project(load_config(root)), out, cache=root / ".termloom")
    sb.build()
    return root, out, sb


def entities_of(out: Path) -> dict:
    return {d["iri"]: d for d in (json.loads(p.read_text()) for folder in ("c", "o", "i")
                                  for p in sorted((out / folder).glob("*.json")))}


def test_the_website_writes_a_pack_per_module(built):
    _, out, _ = built
    assert sorted(p.name for p in (out / "packs").iterdir()) == ["shipping.json", "shipping.md", "warehousing.json",
                                                                  "warehousing.md"]
    md = (out / "packs" / "shipping.md").read_text()
    assert len(md.encode()) <= 11000 and md.startswith("# Shipping\n\n> The approved vocabulary of the module Shipping")
    data = json.loads((out / "packs" / "shipping.json").read_text())
    assert data["questions"][0] == {"question": "Which kinds of shipping unit are there?", "onboarding": True,
                                    "phrasings": ["What can goods be shipped in?", "Which shipping units do we use?"]}
    assert {"terms", "classes", "properties", "codeLists", "questions"} <= set(data)
    llms = (out / "llms.txt").read_text()
    assert "## Context packs" in llms and "packs/shipping.md" in llms
    assert json.loads((out / "api" / "index.json").read_text())["packs"] == ["packs/shipping.json",
                                                                         "packs/warehousing.json"]


def test_the_assistant_gets_the_same_pack(built):
    root, out, _ = built
    server = mcp.Server(load_config(root))
    try:
        answer = server.call("get_context_pack", {"module": "shipping"})
    finally:
        server.close()
    assert answer["text"] == (out / "packs" / "shipping.md").read_text()
    assert answer["data"] == json.loads((out / "packs" / "shipping.json").read_text())


def test_a_module_too_big_for_one_pack_is_split_by_branch(built):
    root, out, sb = built
    cfg = load_config(root)
    names = {str(k): v.label for k, v in {**{c: sb.view(c) for c in sb.concepts}}.items()}
    packs = project_packs(cfg, entities_of(out), names, sb.p.prefixes, "shipping", size=2500)
    first, *parts = packs
    assert first.name == "shipping" and first.parts == [p.name for p in parts] and len(parts) > 2
    assert "\n## Terms" not in first.markdown and "## Questions it answers" in first.markdown
    assert all(p.size <= 2500 and not p.data.get("leftOut") for p in packs)
    # Every approved term and class in exactly one part, with the ones below it.
    for kind, key in (("term", "terms"), ("class", "classes")):
        placed = [t["iri"] for p in parts for t in p.data.get(key, [])]
        approved = [d["iri"] for d in entities_of(out).values() if d["kind"] == kind
                    and (d.get("module") or {}).get("id") == "shipping" and d.get("status", "") in ("approved", "")
                    and not d.get("deprecated")]
        assert sorted(placed) == sorted(approved), kind
    shipment = next(p for p in parts if p.name == "shipping--terms--shipment")
    assert [t["name"] for t in shipment.data["terms"]] == ["Shipment", "Inbound shipment", "Outbound shipment",
                                                           "Return shipment"]
    # The same files, the same packs.
    again = project_packs(cfg, entities_of(out), names, sb.p.prefixes, "shipping", size=2500)
    assert [p.markdown for p in again] == [p.markdown for p in packs]


def test_the_size_is_a_setting(built):
    root, _, _ = built
    path = root / "ontology.yaml"
    raw = yaml.safe_load(path.read_text())
    raw.setdefault("site", {})["pack_size"] = 500
    path.write_text(yaml.safe_dump(raw, sort_keys=False))
    try:
        with pytest.raises(ConfigError, match="pack_size"):
            load_config(root)
        raw["site"]["pack_size"] = 12000
        path.write_text(yaml.safe_dump(raw, sort_keys=False))
        assert load_config(root).site_pack_size == 12000
    finally:
        shutil.copy(DEMO / "ontology.yaml", path)


def synthetic(n: int, extra: dict | None = None) -> dict:
    """A tree of n terms: t0 at the top, each with up to four narrower terms; long definitions."""
    out = {}
    for i in range(n):
        iri = f"https://example.org/t/t{i}"
        out[iri] = {"iri": iri, "id": f"t{i}", "name": f"term {i:04d}", "kind": "term", "module": {"id": "m"},
                    "status": "approved", "definitions": {"en": f"Definition number {i}. " + "Words. " * 20},
                    **({"broader": [f"https://example.org/t/t{(i - 1) // 4}"]} if i else {})}
    for iri, d in (extra or {}).items():
        out[iri] = {**out.get(iri, {}), **d}
    return out


def build(entities: dict, size: int):
    from termloom.services.packs import Builder

    b = Builder("V", "", "en", entities, {}, {"t": "https://example.org/t/"}, size)
    return b.packs({"id": "m", "title": "M", "description": ""}, [])


def test_a_branch_too_big_for_one_pack_is_split_again():
    packs = build(synthetic(400), 3000)
    names = {p.name for p in packs}
    assert len(packs) > 10 and all(p.size <= 3000 and not p.data.get("leftOut") for p in packs)
    placed = [t["iri"] for p in packs for t in p.data.get("terms", [])]
    assert sorted(placed) == sorted(synthetic(400)) and len(placed) == len(set(placed))  # each once
    assert all(set(p.parts) <= names for p in packs)  # every part a pack lists is there
    reached, todo = set(), ["m"]
    while todo:  # and every pack can be reached from the first
        name = todo.pop()
        reached.add(name)
        todo += next(p for p in packs if p.name == name).parts
    assert reached == names


def test_two_broader_terms_and_loops_put_a_term_in_one_branch():
    loop = {"https://example.org/t/x": {"iri": "https://example.org/t/x", "id": "x", "name": "x", "kind": "term",
                                        "module": {"id": "m"}, "broader": ["https://example.org/t/y"]},
            "https://example.org/t/y": {"iri": "https://example.org/t/y", "id": "y", "name": "y", "kind": "term",
                                        "module": {"id": "m"}, "broader": ["https://example.org/t/x"]},
            "https://example.org/t/t9": {"broader": ["https://example.org/t/t2", "https://example.org/t/t1"]}}
    entities = synthetic(40, loop)
    packs = build(entities, 2500)
    placed = [t["iri"] for p in packs for t in p.data.get("terms", [])]
    assert sorted(placed) == sorted(entities) and len(placed) == len(set(placed))
    assert [p.markdown for p in build(entities, 2500)] == [p.markdown for p in packs]


def test_a_build_after_a_change_gives_the_packs_a_new_build_gives(built, tmp_path):
    root, out, _ = built
    term = root / "vocab" / "shipping" / "carrier.ttl"
    before = term.read_text()
    term.write_text(before.replace("physically transports", "carries"))
    try:
        again = SiteBuilder(load_project(load_config(root)), out, cache=root / ".termloom")
        again.build()
        assert 0 < again.rendered < 20  # it built on the last build: the packs used what that one kept
        fresh = tmp_path / "site"
        SiteBuilder(load_project(load_config(root)), fresh).build()
        for name in ("shipping.md", "shipping.json"):
            assert (out / "packs" / name).read_text() == (fresh / "packs" / name).read_text()
        assert "A company that carries shipments" in (out / "packs" / "shipping.md").read_text()
    finally:
        term.write_text(before)


def test_relationships_say_how_many_each_side_has(built):
    """U1: a relationship's page, its pack and the data's table page say how many each side has (page.js)."""
    _, out, _ = built
    shipper = entities_of(out)["https://example.org/acme/def/ontology/hasShipper"]
    assert shipper["relationship"]["shape"] == "many-to-one"
    assert shipper["relationship"]["text"] == ("Each Shipment links to exactly one Shipper; each Shipper is linked "
                                               "from any number of Shipments.")
    packs = "".join(p.read_text() for p in (out / "packs").glob("*.md"))
    assert "From Shipment to exactly one Shipper (many-to-one)." in packs
    assert "From Shipment to at least one Shipping unit (many-to-many)." in packs
    page = (out / "o" / "hasShipper.html").read_text()
    assert "(many-to-one)." in page and "<dt>How many</dt>" in page
    digest = {e["iri"].rsplit("/", 1)[-1]: e for e in json.loads((out / "api" / "digest.json").read_text())["entities"]}
    assert digest["hasShipper"]["relationship"]["text"].startswith("exactly one Shipper per Shipment")
    assert digest["hasCarrier"]["relationship"]["text"].startswith("at most one Carrier per Shipment")
