"""termloom upgrade: the files termloom made come to this version, and nothing a person changed is lost."""

import json
import shutil
import subprocess

import pytest

from termloom.apps import upgrade
from termloom.apps.cli import main
from termloom.apps.scaffold import PARTS, init_project, template_values, templates
from termloom.files.config import load_config

ABOUT = {"title": "Moving Goods", "base_iri": "https://example.org/goods/", "prefix": "goods", "repo": "your-org/goods"}
HISTORY = json.loads(upgrade.HISTORY.read_text(encoding="utf-8"))
SUGGEST, APPROVAL, PUBLISH = ".github/ISSUE_TEMPLATE/suggest-change.yml", ".github/workflows/steward-approval.yml", ".github/workflows/publish-site.yml"


@pytest.fixture(autouse=True)
def version(monkeypatch):
    monkeypatch.setattr(upgrade, "__version__", "0.12.1")
    monkeypatch.setattr("termloom.apps.commands.project.__version__", "0.12.1")
    monkeypatch.setattr(upgrade, "DEFAULT_SPEC", "termloom~=0.12.0")


def git(root, *args):
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.org", *args], cwd=root, check=True, capture_output=True)


def commit(root):
    git(root, "add", "-A")
    git(root, "commit", "-qm", "x", "--allow-empty")


def old(root, release="0.8.0", spec=None):
    """A project as that release made it (its own files aside)."""
    spec = spec or f"termloom~={release.rsplit('.', 1)[0]}.0"
    init_project(root, **ABOUT, tool_spec=spec, parts=PARTS)  # they had all parts then
    values = template_values(**ABOUT, tool_spec=spec)
    for name, past in HISTORY.items():
        for x in past["older"]:
            if upgrade._minor(x["from"]) <= upgrade._minor(release) <= upgrade._minor(x["to"]):
                (root / name).write_text(upgrade._fill(x["text"], values), encoding="utf-8")
    git(root, "init", "-q")
    commit(root)
    return root


def files(root):
    return {n: (root / n).read_text(encoding="utf-8") for n in templates() if n not in upgrade.YOURS and (root / n).is_file()}


def run(root, *args):
    return main(["-C", str(root), "upgrade", *args])


@pytest.mark.parametrize("release", ["0.1.0", "0.3.0", "0.8.0", "0.11.0"])
def test_an_untouched_project_becomes_like_a_new_one(tmp_path, capsys, release):
    new = tmp_path / "new"
    init_project(new, **ABOUT, tool_spec="termloom~=0.12.0", parts=PARTS)
    root = old(tmp_path / "old", release)
    mine = {n: (root / n).read_bytes() for n in upgrade.YOURS}
    assert files(root) != files(new)
    assert run(root, "--yes") == 0
    assert files(root) == files(new)
    assert {n: (root / n).read_bytes() for n in upgrade.YOURS} == mine
    out = capsys.readouterr().out
    assert f"from {release[:-2]} to 0.12.1" in out and "README.md still says to install an older termloom" in out
    assert run(root, "--yes") == 0 and "are up to date with termloom 0.12.1" in capsys.readouterr().out


def test_a_changed_file_stays_and_shows_what_is_new(tmp_path, capsys):
    root = old(tmp_path / "p")
    form, flow = root / SUGGEST, root / APPROVAL
    form.write_text(form.read_text() + "# ours\n")
    flow.write_text(flow.read_text().replace("runs-on:", "timeout-minutes: 9\n    runs-on:", 1))
    before = flow.read_text()
    commit(root)
    assert run(root, "--yes") == 0
    out = capsys.readouterr().out
    assert form.read_text().endswith("# ours\n") and "- Synonyms" in form.read_text()
    assert f"Left as it is, because it was changed here: {SUGGEST}" in out and "+         - Other names" in out and "-         - Synonyms" in out
    assert flow.read_text() == before.replace("termloom~=0.8.0", "termloom~=0.12.0").replace("termloom route", "termloom ci route")  # the version and the names
    assert "review.escalate_to approves instead" in out


def test_what_was_deleted_stays_deleted_and_what_is_new_is_added(tmp_path, capsys, monkeypatch):
    root = old(tmp_path / "p")
    (root / PUBLISH).unlink()
    (root / SUGGEST).unlink()
    commit(root)
    monkeypatch.setitem(HISTORY, SUGGEST, {"since": "0.10.0", "older": []})  # as if 0.10 brought it
    history = tmp_path / "history.json"
    history.write_text(json.dumps(HISTORY))
    monkeypatch.setattr(upgrade, "HISTORY", history)
    assert run(root, "--yes") == 0
    out = capsys.readouterr().out
    assert not (root / PUBLISH).exists() and "Not in your project, so left out:\n  " + PUBLISH in out
    assert (root / SUGGEST).read_text() == templates()[SUGGEST] and "Added:" in out


def test_a_file_that_came_in_a_fix_release_is_added_unless_it_was_deleted(tmp_path, capsys, monkeypatch):
    """0.14.3 brought the Data workflow: a project that installs ~=0.14.0 may be from before it."""
    history = tmp_path / "history.json"
    history.write_text(json.dumps({**HISTORY, SUGGEST: {"since": "0.12.1", "older": []}}))
    monkeypatch.setattr(upgrade, "HISTORY", history)
    text = templates()[SUGGEST]
    for name, had in (("never", False), ("deleted", True)):
        root = tmp_path / name
        init_project(root, **ABOUT, tool_spec="termloom~=0.12.0")
        if not had:
            (root / SUGGEST).unlink()
        subprocess.run(["git", "init", "-q"], cwd=root, check=True)
        commit(root)
        if had:
            (root / SUGGEST).unlink()
            commit(root)
        assert run(root, "--yes") == 0
        out = capsys.readouterr().out
        assert (root / SUGGEST).exists() is not had
        if had:
            assert "Not in your project, so left out:\n  " + SUGGEST in out
        else:
            assert (root / SUGGEST).read_text() == text and "Added:" in out


@pytest.mark.parametrize("before, after", [
    ("termloom==0.9.1", "termloom==0.12.1"), ("termloom==0.9.*", "termloom==0.12.*"), ("termloom~=0.12.0", "termloom~=0.12.0"),
    ("termloom~=0.9", "termloom~=0.9"), ("termloom @ git+https://example.org/x", "termloom @ git+https://example.org/x"), ("my-termloom-x==0.1.0", "my-termloom-x==0.1.0")])
def test_the_version_keeps_its_form(tmp_path, before, after):
    root = old(tmp_path / "p", "0.11.0", before)
    own = root / ".github/workflows/ours.yml"
    own.write_text(f"# termloom==0.2.0 was fine\nrun: pip install '{before}'\n")
    commit(root)
    assert run(root, "--yes") == 0
    assert own.read_text() == f"# termloom==0.2.0 was fine\nrun: pip install '{after}'\n"
    assert f"|| '{after}'" in (root / PUBLISH).read_text()
    assert 'e.g. "termloom==0.2.0"' in (root / PUBLISH).read_text()  # the comment


def test_nothing_is_changed_without_a_yes(tmp_path, capsys, monkeypatch):
    root = old(tmp_path / "p")
    before = files(root)
    assert run(root, "--dry-run") == 0 and "Nothing was changed (--dry-run)." in capsys.readouterr().out
    assert run(root) == 2 and "Run it with --yes" in capsys.readouterr().err  # nobody to ask
    monkeypatch.setattr("sys.stdin.isatty", lambda: True, raising=False)
    monkeypatch.setattr("builtins.input", lambda _: "")
    assert run(root) == 1
    assert files(root) == before
    monkeypatch.setattr("builtins.input", lambda _: "y")
    assert run(root) == 0
    assert files(root) != before


def test_it_stops_when_git_could_not_undo_it(tmp_path, capsys):
    root = old(tmp_path / "p")
    (root / "ontology.yaml").write_text((root / "ontology.yaml").read_text() + "# not in the way\n")
    git(root, "rm", "-q", "--cached", SUGGEST)  # no longer in Git
    before = files(root)
    assert run(root, "--yes") == 2
    err = capsys.readouterr().err
    assert "aren't committed" in err and SUGGEST in err and "ontology.yaml" not in err
    assert files(root) == before
    plain = tmp_path / "plain"
    init_project(plain, **ABOUT, tool_spec="termloom~=0.8.0")
    assert run(plain, "--yes") == 2 and "isn't in Git" in capsys.readouterr().err


def test_a_project_with_a_newer_termloom_is_left_alone(tmp_path, capsys):
    root = old(tmp_path / "p", "0.11.0", "termloom~=0.13.0")
    before = files(root)
    assert run(root, "--yes") == 2
    assert "newer than yours (0.12.1)" in capsys.readouterr().err and files(root) == before


def test_windows_line_ends_stay_and_a_project_in_a_folder_has_its_workflows_at_the_top(tmp_path):
    root = old(tmp_path / "p", "0.8.0")
    form = root / SUGGEST
    form.write_bytes(form.read_bytes().replace(b"\n", b"\r\n"))
    commit(root)
    assert run(root, "--yes") == 0
    raw = form.read_bytes()
    assert raw.replace(b"\r\n", b"\n").decode() == templates()[SUGGEST] and raw.count(b"\r\n") == raw.count(b"\n")

    repo = old(tmp_path / "repo", "0.8.0")
    (repo / "vocabulary").mkdir()
    for f in ("ontology.yaml", "vocab", "shapes", "AGENTS.md"):
        (repo / f).rename(repo / "vocabulary" / f)
    commit(repo)
    assert run(repo / "vocabulary", "--yes") == 0
    assert "termloom~=0.12.0" in (repo / PUBLISH).read_text() and not (repo / "vocabulary/.github").exists()


def test_codeowners_made_by_termloom_is_made_again(tmp_path):
    from termloom.changes.routing import CODEOWNERS, codeowners

    root = old(tmp_path / "p")
    settings = root / "ontology.yaml"
    settings.write_text(settings.read_text().split("modules:")[0] + 'modules:\n  - id: fleet\n    title: Fleet\n    path: vocab/fleet\n    steward: "@ann"\n')
    cfg = load_config(root)
    owners, want = root / CODEOWNERS, codeowners(cfg)
    owners.write_text(want.splitlines()[0] + "\n/old/ @bob\n")
    commit(root)
    assert run(root, "--yes") == 0 and owners.read_text() == want
    owners.write_text("* @bob\n")  # someone's own
    commit(root)
    assert run(root, "--yes") == 0 and owners.read_text() == "* @bob\n"


def test_every_kept_text_is_recognised_as_termlooms():
    values = template_values(**ABOUT)
    for name, template in templates().items():
        for text in [template, *(x["text"] for x in HISTORY.get(name, {"older": []})["older"])]:
            found = upgrade._values_in(text, upgrade._fill(text, values))
            assert found is not None and upgrade._fill(text, found) == upgrade._fill(text, values), name


def test_a_project_beside_another_projects_workflows_has_its_own(tmp_path, capsys):
    repo = tmp_path / "repo"
    root = old(repo / "examples" / "p", "0.8.0")
    shutil.rmtree(root / ".git")
    ci = repo / ".github" / "workflows" / "ci.yml"
    ci.parent.mkdir(parents=True)
    ci.write_text("on: push\n")
    git(repo, "init", "-q")
    commit(repo)
    assert run(root, "--yes") == 0
    assert "termloom~=0.12.0" in (root / PUBLISH).read_text() and "Not in your project" not in capsys.readouterr().out


def test_the_doctor_points_to_it(tmp_path):
    from termloom.apps.doctor import INFO, WARN, Doctor

    def said(root):
        d = Doctor(load_config(root), None)
        d.check_version()
        return [(c.status, c.message) for c in d.checks]

    root = old(tmp_path / "p", "0.8.0")
    [(status, message)] = said(root)
    assert status == WARN and "install termloom 0.8:" in message
    assert run(root, "--yes") == 0 and said(root) == []
    [(status, message)] = said(old(tmp_path / "git", "0.8.0", "termloom @ git+https://example.org/x"))  # new code, old workflows
    then = [n for n, past in HISTORY.items() if n not in upgrade.YOURS
            and any(upgrade._minor(x["from"]) <= (0, 8) <= upgrade._minor(x["to"]) for x in past["older"])]
    assert status == INFO and message.startswith(f"{len(then)} files that termloom made are from an older version") and SUGGEST in message


def test_the_doctor_says_when_codeowners_is_behind(tmp_path):
    """A module renamed by hand in ontology.yaml: that is no older version of termloom."""
    from termloom.apps.doctor import WARN, Doctor
    from termloom.changes.routing import CODEOWNERS

    root = tmp_path / "p"
    assert main(["init", str(root), "--title", "Test", "--base-iri", "https://example.org/", "--prefix", "ex", "--repo", "acme/test",
                 "--tool-spec", "termloom~=0.12.0"]) == 0
    assert main(["-C", str(root), "add", "module", "fleet", "--steward", "@anna"]) == 0

    def said():
        d = Doctor(load_config(root), None)
        d.check_version()
        return [(c.status, c.message) for c in d.checks]

    assert not said()
    path = root / CODEOWNERS
    path.write_text(path.read_text().replace("fleet", "trucks"))
    ((status, message),) = said()
    assert status == WARN and "doesn't match the modules and stewards" in message and "older version" not in message


def test_the_new_names_of_commands_come_with_it(tmp_path, capsys):
    root = old(tmp_path / "p")
    own = root / ".github/workflows/ours.yml"
    own.write_text("steps:\n  - run: termloom -C . validate --strict && termloom fmt --check\n  - run: |\n      termloom export turtle -o a.ttl\n"
                   "      termloom layout fleet flat\n")
    (root / "README.md").write_text("Run termloom import-csv words.csv, and then termloom check.\n")
    owners = root / ".github/CODEOWNERS"
    owners.write_text("# Written by `termloom codeowners` from the stewards in ontology.yaml: change those, and run it again.\n")
    commit(root)
    assert run(root, "--yes") == 0
    out = capsys.readouterr().out
    assert own.read_text() == ("steps:\n  - run: termloom -C . check --strict && termloom check --only format\n  - run: |\n      termloom convert to turtle -o a.ttl\n"
                               "      termloom layout fleet flat\n")
    assert ".github/workflows/ours.yml uses old names of commands: layout is now set MODULE --layout." in out
    assert "README.md uses old names of commands: import-csv is now sheet import." in out
    assert owners.read_text().startswith("# Written by `termloom github owners`")


def test_what_the_map_and_the_network_left_goes(tmp_path, capsys):
    root = old(tmp_path / "p")
    settings = root / "ontology.yaml"
    text = settings.read_text()
    before = text.replace("  publishing: branch\n", "  publishing: branch\n  # true: the Network page, every term and class as a dot\n  network: true\n")
    assert before != text
    settings.write_text(before)
    (root / "views").mkdir(exist_ok=True)
    (root / "views/a.json").write_text('{"title": "Fleet", "description": "Ours", "map": {"of": "classes", "colour": "status"}}\n')
    (root / "views/b.json").write_text('{"title": "Truck", "map": {"of": "terms", "at": "https://example.org/goods/truck"}}\n')
    commit(root)
    assert any("Network page is gone" in x for x in load_config(root).unknown)
    assert run(root, "--yes") == 0
    assert "The Map and the Network are gone, so this changes: views/a.json" in capsys.readouterr().out
    assert settings.read_text() == text and not load_config(root).unknown
    assert json.loads((root / "views/a.json").read_text()) == {"title": "Fleet", "description": "Ours", "filters": {"kind": ["class"]}, "query": ""}
    assert json.loads((root / "views/b.json").read_text()) == {"title": "Truck", "connections": {"focus": "https://example.org/goods/truck"}}
