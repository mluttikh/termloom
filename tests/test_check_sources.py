"""Whether the sources are still there (services/check_sources.py, `termloom sources --check`)."""

import pytest

from termloom.adapters import web_page
from termloom.apps.cli import main
from termloom.services import check_sources as module
from termloom.services.check_sources import address_of, check_sources


@pytest.fixture
def project(config, monkeypatch):
    (config.root / "sources").mkdir()
    for key, more in {
        "here": "url: https://a.example/here", "gone": "url: https://a.example/gone\naccessed: 2025-03-14", "kept": "url: https://a.example/gone\narchived: https://copy.example/1",
        "moved": "url: https://b.example/moved", "words": "url: https://b.example/words\nquote: Eighteen minutes", "no": "url: https://c.example/no", "doi": "doi: https://doi.org/10.1000/182",
        "paper": "isbn: 1", "inside": "url: https://secret.example/x\naccess: internal", "deal": "url: https://secret.example/y\naccess: restricted", "odd": "url: https://secret.example/z\naccess: everybody",
    }.items():
        (config.root / f"sources/{key}.md").write_text(f"---\ntype: webpage\ntitle: {key}\n{more}\n---\n")
    asked = []

    def visit(url, quote="", follow=True):
        asked.append((url, quote, follow))
        name = url.rsplit("/", 1)[1]
        if name == "no":
            raise web_page.PageError("The website didn't answer.")
        return {"state": name if name in ("gone", "moved", "words") else "here", "why": "", "to": "https://b.example/new" if name == "moved" else "", "home": False}

    monkeypatch.setattr(web_page, "visit", visit)
    monkeypatch.setattr(module, "PAUSE", 0)
    config.asked = asked
    return config


def test_what_is_visited_and_what_it_says(project):
    before = {p: p.read_bytes() for p in project.root.rglob("*") if p.is_file()}
    told = []
    found = check_sources(project.root, tell=told.append)
    assert {c.key: (c.state, c.to, c.copies) for c in found["checked"]} == {
        "here": ("here", "", ""), "gone": ("gone", "", "https://web.archive.org/web/20250314/https://a.example/gone"), "kept": ("gone", "", "https://web.archive.org/web/*/https://a.example/gone"),
        "moved": ("moved", "https://b.example/new", ""), "words": ("words", "", "https://web.archive.org/web/*/https://b.example/words"), "no": ("unsure", "", ""), "doi": ("here", "", "")}
    assert (told, found["hidden"], found["without"], found["problems"]) == ([7], 3, 1, [])
    assert not any("secret" in url for url, _, _ in project.asked)
    assert ("https://doi.org/10.1000/182", "", False) in project.asked and ("https://b.example/words", "Eighteen minutes", True) in project.asked
    assert before == {p: p.read_bytes() for p in project.root.rglob("*") if p.is_file()}


def test_some_of_them(project):
    assert [c.key for c in check_sources(project.root, ["here"])["checked"]] == ["here"]
    project.asked.clear()
    assert check_sources(project.root, ["here", "nope"])["problems"] == ["There is no source 'nope': the project has no file sources/nope.md."] and not project.asked


def test_address():
    assert address_of({"url": "www.x.example", "doi": "doi:10.1/a"}) == ("https://doi.org/10.1/a", True)
    assert address_of({"url": "file:///x"}) == ("", False)


def test_the_command(project, capsys):
    command = ["-C", str(project.root), "sources", "--check"]
    assert main(command) == 1 and "lookups:\n  sources: true" in capsys.readouterr().err and not project.asked
    settings = project.root / "ontology.yaml"
    settings.write_text(settings.read_text() + "\nlookups:\n  sources: true\n")
    assert main([*command, "--write"]) == 2 and not project.asked
    capsys.readouterr()
    assert main(command) == 1
    out = capsys.readouterr().out
    for line in ("Gone:\n  gone: https://a.example/gone\n    look for a saved copy: https://web.archive.org/", "has a saved copy: https://copy.example/1", "is now at https://b.example/new",
                 "Couldn't check:\n  no: https://c.example/no\n    The website didn't answer.", "2 sources are still there.", "Not visited: 3 internal or restricted sources."):
        assert line in out, line
    assert "secret" not in out and "deal" not in out
    assert main([*command, "here", "no"]) == 0


def test_a_page_with_another_title(project, monkeypatch, capsys):
    pages = {"here": "Rules: for trucks", "doi": "A shop", "moved": "moved"}

    def visit(url, quote="", follow=True):
        name = url.rsplit("/", 1)[1]
        return {"state": "here", "why": "", "to": "", "home": name == "no", "about": {"title": pages.get(name, name), "lang": "", "meta": {}, "data": []}}

    monkeypatch.setattr(web_page, "visit", visit)
    settings, here = project.root / "ontology.yaml", project.root / "sources/here.md"
    settings.write_text(settings.read_text() + "\nlookups:\n  sources: true\n")
    here.write_text("---\n# ours\ntype: webpage  # a guess: change it if it is wrong\ntitle: here\nurl: https://a.example/here\n---\nRead it.\n")
    (project.root / "sources/norm.md").write_text("---\ntype: standard\ntitle: A norm\nurl: https://a.example/shop\n---\n")
    before = {p: p.read_bytes() for p in project.root.rglob("*") if p.is_file()}
    command = ["-C", str(project.root), "sources", "--titles"]
    assert main(command) == 2 and main([*command[:3], "--check"]) == 0
    out = capsys.readouterr().out
    assert "The page has another title:\n  here: Rules: for trucks\n" in out and "add --titles" in out
    assert before == {p: p.read_bytes() for p in project.root.rglob("*") if p.is_file()}
    assert main([*command, "--check", "here"]) == 0 and "Gave 1 source the title of the page." in capsys.readouterr().out
    assert here.read_text() == '---\n# ours\ntype: webpage  # a guess: change it if it is wrong\ntitle: "Rules: for trucks"\nurl: https://a.example/here\n---\nRead it.\n'
    assert [p.name for p, text in before.items() if p.read_bytes() != text] == ["here.md"]
