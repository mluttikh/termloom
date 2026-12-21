"""Groups of terms (skos:Collection, groups.py) on the website, in pull request reviews and in `termloom tidy`.
The engine's checks and the editor's pages: tests/js/groups.test.mjs."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest
from rdflib import Graph, URIRef
from rdflib.namespace import SKOS

from termloom.config import load_config
from termloom.diff import compute_changes
from termloom.groups import group_home, groups, inferred_members
from termloom.project import load_project
from termloom.routing import classify_subject
from termloom.site import SiteBuilder
from termloom.tidy import plan

DEMO = Path(__file__).resolve().parent.parent / "examples" / "acme-logistics"
ACME = "https://example.org/acme/def/"


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    out = tmp_path_factory.mktemp("site")
    SiteBuilder(load_project(load_config(DEMO)), out).build()
    return out


def test_reading_groups_ordered_and_not():
    g = Graph().parse(data=f"""@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix a: <{ACME}> .
        a:flow a skos:OrderedCollection ; skos:prefLabel "Warehouse flow"@en ; skos:memberList ( a:receiving a:picking a:receiving ) ;
          skos:member a:packing .
        a:carriers skos:member a:pallet, a:container .""", format="turtle")
    found = {str(x.iri)[len(ACME):]: x for x in groups(g, "en")}
    assert [str(m)[len(ACME):] for m in found["flow"].members] == ["receiving", "picking", "packing"]
    assert found["flow"].ordered and not found["carriers"].ordered
    assert found["flow"].label("en") == "Warehouse flow"
    assert [str(m)[len(ACME):] for m in found["carriers"].members] == ["container", "pallet"]
    assert sorted(str(t[2])[len(ACME):] for t in inferred_members(g)) == ["picking", "receiving"]
    assert group_home("vocab/shipping", "load-carriers") == Path("vocab/shipping/_groups/load-carriers.ttl")


def test_group_pages_and_where_they_are_listed(site):
    assert {p.name for p in (site / "g").iterdir()} >= {
        f"{n}.{ext}" for n in ("load-carriers", "warehouse-flow", "customer-tracking") for ext in ("html", "json", "md", "ttl", "jsonld")}
    page = (site / "g" / "warehouse-flow.html").read_text(encoding="utf-8")
    assert "<p class=\"kind\">" in page and "Group of terms</p>" in page
    assert "5 members, in this order." in page
    assert page.index("c/receiving.html") < page.index("c/put-away.html") < page.index("c/picking.html") < page.index("c/dispatch.html")
    assert 'class="side' not in page.split("<main", 1)[1].split("<article", 1)[0], "no module tree beside a group"
    data = json.loads((site / "g" / "warehouse-flow.json").read_text(encoding="utf-8"))
    assert data["kind"] == "group" and data["ordered"] is True
    assert [m["name"] for m in data["members"]] == ["Receiving", "Put-away", "Picking", "Packing", "Dispatch"]
    tracking = (site / "g" / "customer-tracking.html").read_text(encoding="utf-8")
    assert "5 members, A to Z." in tracking and "Warehousing" in tracking and "Shipping" in tracking, "members from two modules"

    term = (site / "c" / "dispatch.html").read_text(encoding="utf-8")
    assert '<a href="../g/customer-tracking.html"' in term and '<a href="../g/warehouse-flow.html"' in term
    assert "Groups of terms" in (site / "index.html").read_text(encoding="utf-8")
    module = (site / "m" / "warehousing.html").read_text(encoding="utf-8")
    assert 'href="../g/warehouse-flow.html">Warehouse flow</a> <span class="muted small">5 terms, in order' in module
    assert "customer-tracking" not in module, "a group is listed in the module whose folder holds it"

    search = "".join(p.read_text(encoding="utf-8") for p in (site / "search").rglob("*") if p.is_file())
    assert "g/load-carriers.html" in search and "group of 3 terms" in search
    api = json.loads((site / "api" / "index.json").read_text(encoding="utf-8"))
    assert sum(m.get("groups", 0) for m in api["modules"]) == 3
    assert "group of terms" in (site / "llms.txt").read_text(encoding="utf-8")


def test_downloads_say_an_ordered_groups_members(site):
    g = Graph().parse(site / "downloads" / "acme.ttl", format="turtle")
    flow = URIRef(ACME + "warehouse-flow")
    assert {str(o)[len(ACME):] for o in g.objects(flow, SKOS.member)} == {"receiving", "put-away", "picking", "packing", "dispatch"}
    assert g.value(flow, SKOS.memberList) is not None, "and its order"


def _copy(tmp_path):
    root = tmp_path / "p"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("_site", ".termloom"))
    return root


def _reasons(base_root, head_root, subject):
    base, head = load_project(load_config(base_root)), load_project(load_config(head_root))
    ch = next(c for c in compute_changes(base, head) if c.subject == URIRef(ACME + subject))
    return [(r.level, r.text) for r in classify_subject(base, head, ch)]


def test_review_levels_of_group_changes(tmp_path):
    base = _copy(tmp_path / "base")
    head = _copy(tmp_path / "head")
    flow = head / "vocab/warehousing/_groups/warehouse-flow.ttl"
    flow.write_text(flow.read_text(encoding="utf-8").replace("acme:picking acme:packing", "acme:packing acme:picking"), encoding="utf-8")
    assert _reasons(base, head, "warehouse-flow") == [("minor", "changes the order of the group Warehouse flow")]

    carriers = head / "vocab/shipping/_groups/load-carriers.ttl"
    text = carriers.read_text(encoding="utf-8")
    carriers.write_text(text.replace("acme:pallet .", "acme:parcel ."), encoding="utf-8")
    assert sorted(_reasons(base, head, "load-carriers")) == [
        ("major", "takes Pallet out of the group Load carriers"), ("minor", "adds Parcel to the group Load carriers")]

    (head / "vocab/shipping/_groups/customer-tracking.ttl").unlink()
    assert _reasons(base, head, "customer-tracking") == [("major", "removes the group Customer tracking")]
    (base / "vocab/warehousing/_groups/warehouse-flow.ttl").unlink()
    assert _reasons(base, head, "warehouse-flow") == [("minor", "adds the group Warehouse flow")]
    text = carriers.read_text(encoding="utf-8")
    carriers.write_text(text.replace('"Ladingdragers"@nl', '"Laaddragers"@nl'), encoding="utf-8")
    assert ("minor", "translates the name of Load carriers") in _reasons(base, head, "load-carriers")
    carriers.write_text(text.replace('"Load carriers"@en', '"Carriers of loads"@en'), encoding="utf-8")
    assert ("major", "changes the name of Carriers of loads") in _reasons(base, head, "load-carriers")


def test_tidy_moves_a_group_into_its_modules_groups_folder(tmp_path):
    root = _copy(tmp_path)
    (root / "vocab/shipping/_groups/load-carriers.ttl").rename(root / "vocab/shipping/load-carriers.ttl")
    moves = [(str(m.source.relative_to(root)), str(m.target.relative_to(root))) for m in plan(load_config(root)).moves]
    assert moves == [("vocab/shipping/load-carriers.ttl", "vocab/shipping/_groups/load-carriers.ttl")]


def test_systems_get_the_groups_with_their_members_in_order(site):
    """api/groups.json (listed in api/index.json) and the picker page's data-group."""
    index = json.loads((site / "api" / "index.json").read_text())
    data = json.loads((site / index["groups"]).read_text())["groups"]
    assert [g["id"] for g in data] == ["customer-tracking", "load-carriers", "warehouse-flow"]
    flow = next(g for g in data if g["id"] == "warehouse-flow")
    assert flow["ordered"] and flow["module"] == "warehousing" and flow["page"] == "g/warehouse-flow.html"
    assert [m["id"] for m in flow["members"]] == ["receiving", "put-away", "picking", "packing", "dispatch"]
    assert flow["members"][0] == {"iri": ACME + "receiving", "id": "receiving", "kind": "term", "name": "Receiving",
                                  "module": "warehousing", "status": "approved"}
    assert flow["name"] == {"en": "Warehouse flow", "nl": "Magazijnstroom"}
    assert not next(g for g in data if g["id"] == "load-carriers")["ordered"]
    page = (site / "picker.html").read_text()
    assert 'data-group="customer-tracking"' in page and 'href="api/groups.json"' in page
