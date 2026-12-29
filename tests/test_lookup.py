"""One term at the keyboard: termloom find, show and set; and termloom propose."""

import json

import pytest
from test_versions import VAN, git, here  # noqa: F401 (a fixture)

from termloom.apps.cli import main
from termloom.apps.commands.lookup import LISTS
from termloom.files.fields import FIELDS
from termloom.model.ontology import add_class


@pytest.fixture
def run(project_dir, capsys):
    def go(*args):
        code = main(["-C", str(project_dir), *args])
        out = capsys.readouterr()
        return code, out.out, out.err
    return go


def test_find_looks_in_names_other_names_and_definitions(run):
    code, out, _ = run("find", "lorry")
    assert code == 0 and out.startswith("Truck  (term)  t:truck\n    A large motor vehicle")
    assert "Van  (term, draft)" in run("find", "van")[1]  # a draft too: whoever writes it looks for it
    assert "Van" not in run("find", "motor", "vehicle", "--status", "approved")[1]
    code, out, err = run("find", "zzzz")
    assert (code, out) == (1, "") and "Nothing found for 'zzzz'" in err
    assert "There are more: add --limit 5" in run("find", "vehicle", "--limit", "1")[1]


def test_find_and_show_for_programs(run):
    [first, *_] = json.loads(run("find", "lorry", "--json")[1])["found"]
    assert (first["id"], first["kind"], first["file"]) == ("t:truck", "term", "vocab/fleet/truck.ttl")
    assert json.loads(run("find", "zzzz", "--json")[1])["found"] == []
    truck = json.loads(run("show", "truck", "--json")[1])
    assert truck["curie"] == "t:truck" and truck["file"] == "vocab/fleet/truck.ttl" and "Vehicle" in truck["names"].values()


@pytest.mark.parametrize("words", [["truck"], ["Truck"], ["TRUCK"], ["t:truck"], ["https://example.org/test/truck"], ["lorry"], ["Vrachtwagen"]])
def test_show_takes_every_name_of_a_term(run, words):
    code, out, _ = run("show", *words)
    assert code == 0 and out.startswith("Truck  (term, approved)\n\nA large motor vehicle for transporting goods.\n")
    for line in ("  Other names     lorry\n", "  In nl           Vrachtwagen\n", "  Broader         Vehicle\n", "  File            vocab/fleet/truck.ttl\n"):
        assert line in out
    assert "Van (draft)" in run("show", "vehicle")[1]


def test_show_says_what_looks_like_it(run):
    code, out, err = run("show", "truk")
    assert (code, out) == (2, "") and "There is no term or class called 'truk'. Did you mean Truck" in err


def test_a_term_comes_before_its_class(run, config):
    add_class(config, "fleet", "Truck", term="truck", rules=[])
    assert run("show", "Truck")[1].startswith("Truck  (term")
    out = run("show", "Truck", "--kind", "class")[1]
    assert out.startswith("Truck  (class") and "  Models          Truck\n" in out
    add_class(config, "fleet", "Depot")
    code, _, err = run("set", "Depot", "--status", "approved")
    assert code == 2 and "'Depot' is a class, and 'set' changes terms only. Use: termloom edit Depot" in err


def test_two_terms_with_one_name_are_both_named(run):
    run("add", "term", "--module", "fleet", "Lorry", "--definition", "A truck.")
    run("set", "van", "--add", "other-name", "box car")
    run("set", "truck", "--add", "other-name", "box car")
    code, _, err = run("show", "box", "car")
    assert code == 2 and "could mean 2 things" in err and "t:truck" in err and "t:van" in err


def test_set_changes_several_things_or_nothing(run, project_dir):
    van = project_dir / VAN
    before = van.read_text()
    changes = ["set", "van", "--name", "Delivery van", "--definition", "A small vehicle for parcels.", "--status", "approved",
               "--add", "other-name", "panel van", "--add", "related", "Driver", "--broader", "truck"]
    code, out, _ = run(*changes, "--dry-run")
    assert code == 0 and van.read_text() == before and "nothing written: --dry-run" in out
    for line in ("Delivery van:", "  name: Van → Delivery van", "  status: draft → approved", "  broader term: Vehicle → Truck",
                 "  added other name: panel van", "  added related term: Driver"):
        assert line in out.split("\n"), out
    code, _, err = run(*changes, "--remove", "example", "none")
    assert code == 2 and van.read_text() == before and "Edit" not in err
    code, out, _ = run(*changes)
    assert code == 0 and out.endswith("Changed vocab/fleet/van.ttl\n")
    out = run("show", "van")[1]
    assert "Delivery van  (term, approved)" in out and "panel van" in out and "Truck" in out
    assert "Van" in out  # the old name still finds it
    assert run("set", "van", "--status", "approved")[1] == "van has that already: nothing to change.\n"
    assert run("check")[0] == 0 and run("check", "--only", "format")[0] == 0


def test_set_in_another_language_and_without_the_old_name(run):
    assert "  name (nl): Bestelbus → Bestelwagen" in run("set", "van", "--lang", "nl", "--name", "Bestelwagen")[1]
    run("set", "truck", "--name", "Heavy truck", "--forget-old-name")
    assert "  Other names     lorry\n" in run("show", "truck")[1]


def test_what_set_cannot_do_is_said(run):
    assert "Say what to change" in run("set", "van")[2]
    assert "--add doesn't take 'colour'. It takes: other-name" in run("set", "van", "--add", "colour", "red")[2]
    assert "make a loop" in run("set", "vehicle", "--broader", "truck")[2]
    assert "not both" in run("set", "van", "--broader", "truck", "--no-broader")[2]
    assert run("set", "van", "--no-broader")[0] == 0 and "Broader" not in run("show", "van")[1]
    assert set(LISTS.values()) <= {f.id for f in FIELDS}


def test_propose_asks_first(here, capsys, monkeypatch):  # noqa: F811
    editor, root, hub = here
    def run(*args):
        code = main(["-C", str(root), *args])
        out = capsys.readouterr()
        return code, out.out, out.err

    assert run("propose")[1].startswith("Nothing changed")
    run("set", "van", "--definition", "A small motor vehicle for parcels.")
    (root / "notes.txt").write_text("mine")
    code, out, _ = run("propose", "--dry-run")
    assert code == 0 and "- Changed: Van (t:van) (definition)" in out and "Stays out: 1 other changed file (notes.txt)." in out
    assert "Title: Change Van\nGoes to: a pull request on acme/test-vocab, as @ann." in out
    assert hub.pulls == [] and git(root, "branch", "--format=%(refname:short)") == "main" and git(root, "log", "--format=%s") == "Start"
    code, _, err = run("propose")  # not a terminal
    assert code == 2 and "add --yes" in err and hub.pulls == []
    monkeypatch.setattr("sys.stdin.isatty", lambda: True, raising=False)
    monkeypatch.setattr("builtins.input", lambda q: "")
    assert run("propose")[0] == 1 and hub.pulls == [] and git(root, "branch", "--show-current") == "main"
    monkeypatch.setattr("builtins.input", lambda q: "y")
    code, out, _ = run("propose", "--why", "They carry parcels.")
    assert code == 0 and out.endswith("Proposed: #1  https://github.example/pull/1\n")
    assert hub.pulls[0]["title"] == "Change Van" and hub.pulls[0]["body"].startswith("They carry parcels.\n\n- Changed: **Van** (`t:van`)")

    run("set", "van", "--status", "approved")
    assert "Added to #1" in run("propose", "--yes")[1] and len(hub.pulls) == 1
    assert "no finished proposal" in run("propose", "--accepted")[2]
    hub.merge()
    assert "Accepted: Change Van (#1)" in run("propose")[1]
    assert run("propose", "--accepted")[1].endswith("You have the accepted version.\n")
    assert git(root, "branch", "--show-current") == "main" and "parcels" in (root / VAN).read_text()


def test_propose_without_github_saves_a_version(here, capsys):  # noqa: F811
    _, root, _ = here
    git(root, "remote", "remove", "origin")
    git(root, "config", "user.name", "Ann")
    git(root, "config", "user.email", "ann@example.org")
    assert main(["-C", str(root), "set", "van", "--status", "approved"]) == 0
    assert main(["-C", str(root), "propose", "--yes", "--title", "Approve Van"]) == 0
    assert "Saved as version" in capsys.readouterr().out and git(root, "log", "-1", "--format=%s") == "Approve Van"
