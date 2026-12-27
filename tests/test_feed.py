"""The feeds of changes (publishing/feed.py), as a feed reader reads them."""

import subprocess
from xml.etree import ElementTree as ET

import yaml

from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.publishing.preview import Preview
from termloom.publishing.site import SiteBuilder

A = "{http://www.w3.org/2005/Atom}"
SITE = "https://example.org/words/"


def commit(root, message: str, day: str) -> None:
    import os

    env = {**os.environ, "GIT_AUTHOR_DATE": f"{day}T10:00:00+02:00", "GIT_COMMITTER_DATE": f"{day}T10:00:00+02:00"}
    subprocess.run(["git", "add", "-A"], cwd=root, check=True)
    subprocess.run(["git", "-c", "user.name=Ann", "-c", "user.email=ann@example.org", "commit", "-qm", message], cwd=root, check=True, env=env)


def settings(root, url: str) -> None:
    file = root / "ontology.yaml"
    data = yaml.safe_load(file.read_text(encoding="utf-8"))
    data["site"] = {**(data.get("site") or {}), "url": url}
    file.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")


def build(root, out, preview=None, cache=None):
    SiteBuilder(load_project(load_config(root)), out, preview, cache).build()
    return out


def entries(file) -> list[ET.Element]:
    return ET.parse(file).getroot().findall(A + "entry")


def test_a_reader_sees_each_change_once_with_what_it_changed(project_dir, tmp_path):
    root = project_dir
    settings(root, SITE)
    subprocess.run(["git", "init", "-q"], cwd=root, check=True)
    commit(root, "The start", "2026-11-01")
    (root / "articles").mkdir(exist_ok=True)
    article = root / "articles" / "about-trucks.md"
    article.write_text("---\nabout: truck\n---\n# Trucks & vans\n\nA [[truck]] drives.\n", encoding="utf-8")
    commit(root, "Explain <trucks>", "2026-11-02")
    out = build(root, tmp_path / "site", cache=tmp_path / "cache")
    feed = ET.parse(out / "feed.xml").getroot()
    assert feed.findtext(A + "id") == SITE + "feed.xml" and feed.findtext(A + "updated") == "2026-11-02T08:00:00+00:00"
    new, start = feed.findall(A + "entry")
    assert new.findtext(A + "title") == "Explain <trucks>"
    assert new.find(A + "link").get("href") == SITE + "a/about-trucks.html"
    assert new.findtext(A + "content") == f'<ul><li><a href="{SITE}a/about-trucks.html">Trucks &amp; vans</a> (article)</li></ul>'
    assert start.find(A + "link").get("href") == SITE + "recent.html" and "(term)" in start.findtext(A + "content")
    before = {e.findtext(A + "id"): ET.tostring(e) for e in (new, start)}

    article.write_text(article.read_text(encoding="utf-8") + "\nAnd it stops.\n", encoding="utf-8")
    commit(root, "Trucks stop too", "2026-11-03")
    build(root, out, cache=tmp_path / "cache")  # on the last build
    after = {e.findtext(A + "id"): ET.tostring(e) for e in entries(out / "feed.xml")}
    assert len(after) == 3 and {k: after[k].strip() for k in before} == {k: v.strip() for k, v in before.items()}  # what a reader has, stays

    assert len(entries(out / "m" / "fleet.xml")) == 3
    page = (out / "m" / "fleet.html").read_text(encoding="utf-8")
    assert 'href="../feed.xml"' in page and 'href="fleet.xml"' in page
    assert '<a href="feed.xml">everything</a>' in (out / "recent.html").read_text(encoding="utf-8")


def test_without_an_address_or_in_a_preview_there_is_no_feed(project_dir, tmp_path):
    settings(project_dir, SITE)
    out = build(project_dir, tmp_path / "site", cache=tmp_path / "cache")
    assert (out / "feed.xml").is_file() and entries(out / "feed.xml") == []  # no history
    settings(project_dir, "")
    build(project_dir, out, cache=tmp_path / "cache")
    assert not (out / "feed.xml").exists() and not (out / "m" / "fleet.xml").exists()
    assert "feed.xml" not in (out / "recent.html").read_text(encoding="utf-8")
    settings(project_dir, SITE)
    out = build(project_dir, tmp_path / "preview", Preview("7", []))
    assert not (out / "feed.xml").exists() and "feed.xml" not in (out / "index.html").read_text(encoding="utf-8")
