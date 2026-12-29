"""The Python API (`import termloom`). The examples of its page in the documentation run here, in order, on the demo."""

import contextlib
import io
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest

import termloom
from termloom.apps.cli import main
from termloom.publishing.site_files import DOWNLOADS

ROOT = Path(__file__).parents[1]
PAGE = (ROOT / "docs/reference/python-api.md").read_text(encoding="utf-8")
BLOCK = re.compile(r'^```(\w+)(?: title="([^"]+)")?\n(.*?)^```$', re.MULTILINE | re.DOTALL)


@pytest.fixture
def packages(tmp_path, monkeypatch):
    """A folder whose packages Python finds: install(name, module text, {format: function})."""
    folder = tmp_path / "packages"
    folder.mkdir()
    monkeypatch.syspath_prepend(str(folder))

    def install(name: str, module: str, text: str, formats: dict[str, str]) -> None:
        (folder / f"{module}.py").write_text(text, encoding="utf-8")
        info = folder / f"{name}-1.0.dist-info"
        info.mkdir()
        (info / "METADATA").write_text(f"Metadata-Version: 2.1\nName: {name}\nVersion: 1.0\n", encoding="utf-8")
        (info / "entry_points.txt").write_text("[termloom.exports]\n" + "".join(f"{k} = {v}\n" for k, v in formats.items()), encoding="utf-8")

    yield install
    for module in folder.glob("*.py"):
        sys.modules.pop(module.stem, None)


def test_the_examples_in_the_documentation_do_what_they_say(tmp_path, monkeypatch, packages):
    project = tmp_path / "acme"
    shutil.copytree(ROOT / "examples/acme-logistics", project, ignore=shutil.ignore_patterns("dist", ".termloom"))
    monkeypatch.chdir(project)
    names: dict = {}
    files: dict[str, str] = {}
    blocks = BLOCK.findall(PAGE)
    assert PAGE.count("```") == 2 * len(blocks), "a code block this test doesn't see"
    for i, (language, title, text) in enumerate(blocks):
        if title:
            files[title] = text
        elif language == "python":
            printed = io.StringIO()
            with contextlib.redirect_stdout(printed):
                exec(compile(text, "python-api.md", "exec"), names)
            following = blocks[i + 1] if i + 1 < len(blocks) else ("", "", "")
            assert printed.getvalue() == (following[2] if following[0] == "text" else "")
        elif language == "sh":
            about = tomllib.loads(files["pyproject.toml"])["project"]
            packages(about["name"], "acme_formats", files["acme_formats.py"], about["entry-points"]["termloom.exports"])
            assert text.startswith("termloom ") and main(text.split()[1:]) == 0
    assert "- **Half pallet**: A pallet of half the usual size.\n" in (project / "words.md").read_text(encoding="utf-8")
    assert "Half pallet" in (project / "dist/site/c/half-pallet.html").read_text(encoding="utf-8")


def test_the_page_has_every_name_edit_and_field():
    from termloom.model.engine import EDITOR

    for name in {*termloom.__all__, *(n for n in vars(termloom.Project) if not n.startswith("_"))} - {"__version__", "Issue", "Project", "root"}:
        assert name in PAGE, name
    known = re.findall(r"^//   (\w+)(?:  |$)", (EDITOR / "edits.js").read_text(encoding="utf-8"), re.MULTILINE)
    table = PAGE.split("### The edits", 1)[1].split("\n\n- ", 1)[0]
    assert set(re.findall(r"`(\w+)`", "".join(row.split("|")[1] for row in table.splitlines() if row.startswith("| `")))) == set(known)
    with pytest.raises(termloom.ProjectError) as said:  # the message lists the fields
        termloom.load(ROOT / "examples/acme-logistics").apply([{"edit": "setList", "term": "pallet", "field": "x", "to": []}])
    for field in str(said.value).split("Its fields are: ")[1].rstrip(".").split(", "):
        assert f"`{field}`" in table, field


@pytest.mark.parametrize("edit, says", [
    ({"edit": "rename", "term": "tractor", "to": "X"}, "There is no term called 'tractor'."),
    ({"edit": "rename", "term": "van", "to": " "}, "can't be removed"),
    ({"edit": "rename", "term": "van", "to": "X", "lang": "fr"}, "no language 'fr'"),
    ({"edit": "rename", "term": "van", "to": "X", "keepOldName": "no"}, "true or false"),
    ({"edit": "rename", "term": "van", "to": ["X"]}, "'to' must be a text"),
    ({"edit": "rename", "term": "van", "name": "X"}, "rename has no 'name'"),
    ({"edit": "rename", "term": "van"}, "rename needs 'to'"),
    ({"term": "van"}, "There is no edit"),
    ({"edit": "toString", "term": "van"}, "There is no edit called 'toString'"),
    ("rename", "An edit is a dictionary"),
    ({"edit": "setText", "term": "van", "field": "name", "to": "X"}, "Use rename"),
    ({"edit": "addText", "term": "van", "field": "source", "lang": "en", "text": "X"}, "has no language"),
    ({"edit": "addText", "term": "van", "field": "example", "text": ""}, "'text' is empty"),
    ({"edit": "move", "term": "van", "to": "vehicle"}, "'to' must be a list"),
    ({"edit": "move", "term": "vehicle", "to": ["van"]}, "loop"),
    ({"edit": "setList", "term": "van", "field": "link", "to": ["javascript:alert(1)"]}, "isn't a web address"),
    ({"edit": "setList", "term": "van", "field": "code", "to": ["1 (Nope)"]}, "no code system called 'Nope'"),
    ({"edit": "setList", "term": "van", "field": "related", "to": ["Van"]}, "related to itself"),
    ({"edit": "setStatus", "term": "van", "to": "done"}, "no status 'done'"),
    ({"edit": "setGroups", "term": "van", "to": ["x"]}, "no group called 'x'"),
    ({"edit": "addTerm", "module": "nope", "name": "X"}, "no module 'nope'"),
    ({"edit": "addTerm", "module": "fleet", "name": "X", "id": "../../../x"}, "may only have letters"),
    ({"edit": "addTerm", "module": "fleet", "name": "X", "id": "_scheme"}, "may only have letters"),
    ({"edit": "addTerm", "module": "fleet", "name": "Bestelbus"}, "already a term called"),
    ({"edit": "rename", "term": "van", "to": {1, 2}}, "not JSON"),
])
def test_an_edit_that_cant_be_made_changes_nothing(project_dir, edit, says):
    project = termloom.load(project_dir)
    before = project.export("turtle")
    good = {"edit": "addTerm", "module": "fleet", "name": "Tram", "broader": ["vehicle"]}
    with pytest.raises(termloom.ProjectError) as said:
        project.apply([good, edit])
    assert says.replace("not JSON", "can't be made") in str(said.value)
    assert project.export("turtle") == before and project.save() == []
    assert [e["term"] for e in project.apply([good])] == ["https://example.org/test/tram"]  # nor in the engine


def test_an_edit_sees_what_the_earlier_ones_did(project_dir):
    project = termloom.load(project_dir)
    assert project.apply([{"edit": "addTerm", "module": "fleet", "name": "Lorry train", "broader": ["truck"]},
                          {"edit": "rename", "term": "Lorry train", "to": "Road train"},
                          {"edit": "setStatus", "term": "van", "to": "draft"}])[1]["from"] == "Lorry train"
    with pytest.raises(termloom.ProjectError, match="loop"):
        project.apply([{"edit": "move", "term": "truck", "to": ["Road train"]}])
    project.apply([{"edit": "rename", "term": "van", "to": "Minivan"}])
    project.apply([{"edit": "rename", "term": "van", "to": "Van", "keepOldName": False}])
    assert [p.name for p in project.save()] == ["lorry-train.ttl"]  # the van is as it was
    assert project.save() == []


def test_save_doesnt_overwrite_what_someone_else_wrote(project_dir):
    project = termloom.load(project_dir)
    project.apply([{"edit": "rename", "term": "van", "to": "Minivan"}, {"edit": "rename", "term": "truck", "to": "Lorry"}])
    truck, van = (project_dir / f"vocab/fleet/{x}.ttl" for x in ("truck", "van"))
    theirs, before = truck.read_text() + "\n# theirs\n", van.read_text()
    truck.write_text(theirs)
    with pytest.raises(termloom.ProjectError, match=r"truck\.ttl was changed"):
        project.save()
    assert (truck.read_text(), van.read_text()) == (theirs, before)


def test_a_project_that_cant_be_read(project_dir, tmp_path_factory):
    with pytest.raises(termloom.ProjectError, match=r"ontology\.yaml"):
        termloom.load(tmp_path_factory.mktemp("empty"))
    (project_dir / "vocab/fleet/van.ttl").write_text("not Turtle")
    project = termloom.load(project_dir)
    assert "syntax" in {i.rule for i in project.check()}
    for ask in (project.graph, project.digest, lambda: project.export("csv"), lambda: project.build(project_dir / "dist")):
        with pytest.raises(termloom.ProjectError, match=r"van\.ttl"):
            ask()


def test_the_website_isnt_built_over_other_files(project_dir, tmp_path, capsys):
    """A build deletes what is in its folder, so that must be a website."""
    with pytest.raises(termloom.ProjectError, match="holds something else"):
        termloom.load(project_dir).build(project_dir)
    assert main(["-C", str(project_dir), "build", "--out", str(project_dir)]) == 2
    assert "would delete it" in capsys.readouterr().err
    assert (project_dir / "ontology.yaml").is_file()
    out = tmp_path / "site"
    out.mkdir()
    for _ in range(2):  # an empty folder, and the website itself
        assert termloom.load(project_dir).build(out) == out.resolve()
    assert (out / "c/van.html").is_file()


def test_export_writes_the_downloads(project_dir, tmp_path, capsysbinary):
    project = termloom.load(project_dir)
    site = project.build(tmp_path / "site")
    for name, (suffix, _, _) in DOWNLOADS.items():
        assert main(["-C", str(project_dir), "convert", "to", name]) == 0
        printed = capsysbinary.readouterr().out
        assert printed.decode() == project.export(name)
        if name not in ("shacl", "with-import", "without-foundation") or (site / f"downloads/t{suffix}").exists():
            assert printed == (site / f"downloads/t{suffix}").read_bytes(), name
    assert main(["-C", str(project_dir), "convert", "to"]) == 0
    assert capsysbinary.readouterr().out.decode().split() == [*termloom.export_formats(), "protege", "obsidian"]
    assert main(["-C", str(project_dir), "convert", "to", "word"]) == 2
    assert b"There is no export format 'word'. Use one of: turtle, " in capsysbinary.readouterr().err


def test_formats_of_other_packages(project_dir, packages):
    packages("one", "one_formats", "def picture(project): return b'\\x89PNG'\ndef wrong(project): return 7\n",
             {"picture": "one_formats:picture", "wrong": "one_formats:wrong", "gone": "one_formats:gone", "both": "one_formats:picture",
              "turtle": "one_formats:wrong"})
    packages("two", "two_formats", "raise RuntimeError('loaded too early')\n", {"both": "two_formats:x"})
    project = termloom.load(project_dir)
    assert termloom.export_formats() == [*DOWNLOADS, "digest", "both", "gone", "picture", "wrong"]
    assert project.export("picture") == b"\x89PNG"
    assert project.export("turtle").startswith("@prefix")  # termloom's own names can't be taken
    for name, says in (("wrong", "not int"), ("gone", "can't be loaded from one_formats:gone"), ("both", "one and two")):
        with pytest.raises(termloom.ProjectError, match=says):
            project.export(name)


def test_import_termloom_loads_little():
    """Every command imports it; the API comes when it is used."""
    code = "import sys, termloom; assert not {'rdflib', 'termloom.apps'} & set(sys.modules); termloom.load; assert 'rdflib' in sys.modules"
    subprocess.run([sys.executable, "-c", code], check=True)
    assert not hasattr(termloom, "nothing")
