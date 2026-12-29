"""Minor or major, and the stewards' approval (termloom ci route, termloom github owners)."""

import json
import subprocess

import pytest
from fake_github import FakeGitHub

from termloom.adapters.github_api import GitHubAPI
from termloom.apps.cli import main
from termloom.changes.diff import compute_changes
from termloom.changes.routing import MAJOR, MINOR, needs, render_route, route, set_label
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project, load_project_at_revision


@pytest.fixture
def repo(config):
    def git(*args):
        subprocess.run(["git", "-c", "user.email=t@example.org", "-c", "user.name=t", *args], cwd=config.root,
                       check=True, capture_output=True)

    git("init", "-q")
    git("add", ".")
    git("commit", "-qm", "base")
    return config


def routed(config, paths=()):
    base, head = load_project_at_revision(config, "HEAD"), load_project(config)
    return route(base, head, compute_changes(base, head), list(paths))


def edit(config, name, old, new):
    path = config.root / "vocab" / "fleet" / f"{name}.ttl"
    text = path.read_text()
    assert old in text, text
    path.write_text(text.replace(old, new, 1))


def test_a_synonym_or_a_translation_is_minor(repo):
    edit(repo, "truck", '"lorry"@en', '"lorry"@en, "big rig"@en')
    edit(repo, "van", '"Bestelbus"@nl', '"Bestelwagen"@nl')
    r = routed(repo)
    assert r.level == MINOR
    assert [x.text for x in r.reasons] == ["adds another name to Truck", "translates the name of Van"]
    assert r.modules(MINOR) == ["fleet"] and r.modules() == []


def test_a_definition_a_move_or_approving_is_major_for_the_modules_steward(repo):
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    edit(repo, "van", "UnderDevelopment", "Completed")
    r = routed(repo)
    assert r.level == MAJOR
    texts = [x.text for x in r.reasons]
    assert "changes the definition of Truck" in texts and "sets the status of Van to approved" in texts
    assert r.to_dict(repo)["stewards"] == {"fleet": "@fleet-owner"}


def test_removing_and_files_outside_the_vocabulary(repo):
    (repo.root / "vocab" / "fleet" / "driver.ttl").unlink()
    r = routed(repo, ["questions/fleet.yaml", "shapes/extra.ttl", "README.md"])
    texts = {x.text: x.level for x in r.reasons}
    assert texts["removes the term Driver"] == MAJOR
    assert texts["changes questions/fleet.yaml"] == MINOR
    assert texts["changes the SHACL rules (shapes/extra.ttl)"] == MAJOR
    assert texts["changes README.md, which isn't part of the vocabulary"] == MAJOR


def test_a_rule_about_no_single_class_waits_for_the_steward(repo, capsys):
    """Two classes that never overlap: no class of its own says it, so it was called formatting."""
    rules = repo.root / "vocab" / "fleet" / "_ontology.ttl"
    rules.write_text("@prefix owl: <http://www.w3.org/2002/07/owl#> .\n[] a owl:AllDisjointClasses ; owl:members ( <https://e.org/A> <https://e.org/B> ) .\n")
    r = routed(repo)
    assert [(x.level, x.module, x.text) for x in r.reasons] == [(MAJOR, "fleet", "adds the rule that A and B never overlap")]
    assert main(["-C", str(repo.root), "diff", "--base", "HEAD"]) == 0
    out = capsys.readouterr().out
    assert "- New rule: A and B never overlap" in out and "so the steward of Fleet (@fleet-owner) approves it" in out


def test_removing_a_rule_about_several_classes_says_what_it_does(repo, capsys):
    prefixes = "@prefix owl: <http://www.w3.org/2002/07/owl#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n@prefix e: <https://e.org/> .\n"
    classes = "".join(f'e:{x} a owl:Class ; rdfs:label "{x}"@en .\n' for x in ("Bus", "Tram"))
    rules = repo.root / "vocab" / "fleet" / "_ontology.ttl"
    rules.write_text(prefixes + classes + "[] a owl:AllDisjointClasses ; owl:members ( e:Bus e:Tram ) .\n")
    subprocess.run(["git", "add", "."], cwd=repo.root, check=True)
    subprocess.run(["git", "-c", "user.email=t@example.org", "-c", "user.name=t", "commit", "-qm", "rules"], cwd=repo.root, check=True)
    rules.write_text(prefixes + classes)
    assert main(["-C", str(repo.root), "diff", "--base", "HEAD"]) == 0
    out = capsys.readouterr().out
    assert "Bus and Tram may overlap now." in out and "Tram and Bus may overlap" not in out  # once for the two


def test_moving_only_the_file_to_another_module_needs_both_stewards(repo):
    """Its folder decides who approves later changes, so this can't pass as formatting."""
    settings = repo.root / "ontology.yaml"
    settings.write_text(settings.read_text().replace("modules:\n", "modules:\n  - id: yard\n    title: Yard\n    path: vocab/yard\n", 1))
    subprocess.run(["git", "-c", "user.email=t@example.org", "-c", "user.name=t", "commit", "-qam", "yard"], cwd=repo.root, check=True)
    (repo.root / "vocab" / "yard").mkdir()
    (repo.root / "vocab" / "fleet" / "truck.ttl").rename(repo.root / "vocab" / "yard" / "truck.ttl")
    assert [(x.level, x.module, x.text) for x in routed(load_config(repo.root)).reasons] == [
        (MAJOR, "fleet", "moves Truck out of Fleet"), (MAJOR, "yard", "moves Truck (its place)")]


def test_route_says_who_reviews_in_the_diff(repo, capsys):
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    assert main(["-C", str(repo.root), "diff", "--base", "HEAD"]) == 0
    out = capsys.readouterr().out
    assert "### Who reviews this" in out
    assert "**Major change**: it changes meaning or structure, so the steward of Fleet (@fleet-owner) approves it." in out
    assert "- It changes the definition of Truck." in out
    settings = (repo.root / "ontology.yaml").read_text()
    (repo.root / "ontology.yaml").write_text(settings.replace("aim: vocabulary", "aim: ontology"))
    assert main(["-C", str(repo.root), "ci", "route", "--base", "HEAD", "--format", "json"]) == 0
    reasons = json.loads(capsys.readouterr().out)["reasons"]
    assert {"level": "major", "text": "changes the aim of the module fleet from vocabulary to ontology", "module": "fleet"} in reasons


class Pull:
    """Pull request 7, by `author`, against the project's last commit, on a GitHub in memory."""

    def __init__(self, config, monkeypatch, author="carol", settings=""):
        self.config = config
        if settings:
            path = config.root / "ontology.yaml"
            path.write_text(path.read_text() + settings)
            self.git("commit", "-qam", "settings")
        self.git("branch", "-f", "base")
        self.gh = FakeGitHub(repo="acme/test-vocab")
        self.gh.pulls[7] = {"number": 7, "user": {"login": author}, "head": {"ref": "pr", "sha": ""}, "base": {"ref": "main"}}
        self.api = GitHubAPI(self.gh.api, "t", self.gh.repo, self.gh)
        monkeypatch.setattr(GitHubAPI, "from_env", lambda *a, **k: self.api)
        event = config.root.parent / "event.json"
        event.write_text(json.dumps({"pull_request": {"user": {"login": author}}}))
        monkeypatch.setenv("GITHUB_EVENT_PATH", str(event))

    def git(self, *args) -> str:
        return subprocess.run(["git", "-c", "user.email=t@example.org", "-c", "user.name=t", *args], cwd=self.config.root,
                              check=True, capture_output=True, text=True).stdout.strip()

    def commit(self) -> str:
        self.git("add", "-A")
        self.git("commit", "-qm", "change")
        self.gh.pulls[7]["head"]["sha"] = self.git("rev-parse", "HEAD")
        return self.gh.pulls[7]["head"]["sha"]

    def settings(self, old, new):
        path = self.config.root / "ontology.yaml"
        assert old in path.read_text()
        path.write_text(path.read_text().replace(old, new))

    def check(self) -> int:
        return main(["-C", str(self.config.root), "ci", "route", "--base", "base", "--head", "HEAD", "--pr", "7", "--check"])


def test_a_major_change_waits_for_the_steward(repo, monkeypatch, capsys):
    pr = Pull(repo, monkeypatch)
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.commit()
    pr.gh.review(7, "someone-else")
    assert pr.check() == 1
    assert "Waiting for the approval of the steward of Fleet (@fleet-owner)" in capsys.readouterr().err
    pr.gh.review(7, "Fleet-Owner")
    assert pr.check() == 0
    assert "Approved by everyone it needs: the steward of Fleet." in capsys.readouterr().out
    pr.gh.review(7, "fleet-owner", "CHANGES_REQUESTED")  # the latest review counts
    assert pr.check() == 1
    set_label(pr.api, 7, MAJOR)
    assert pr.gh.issue_labels[7] == {"major change"}
    set_label(pr.api, 7, MINOR)
    assert pr.gh.issue_labels[7] == {"minor change"}


def test_a_team_as_steward(repo, monkeypatch):
    pr = Pull(repo, monkeypatch)
    pr.settings("@fleet-owner", "@acme/fleet-team")
    pr.git("commit", "-qam", "a team")
    pr.git("branch", "-f", "base")
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.commit()
    pr.gh.teams["acme/fleet-team"] = {"ann", "carol"}
    pr.gh.review(7, "bob")
    assert pr.check() == 1
    pr.gh.review(7, "carol")  # its author, though in the team
    assert pr.check() == 1
    pr.gh.review(7, "ann")
    assert pr.check() == 0


@pytest.mark.parametrize("new", ["@mallory", ""])
def test_a_proposal_cannot_choose_who_approves_it(repo, monkeypatch, capsys, new):
    pr = Pull(repo, monkeypatch, author="eve")
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.settings('"@fleet-owner"' if '"@fleet-owner"' in (repo.root / "ontology.yaml").read_text() else "@fleet-owner", f'"{new}"')
    pr.commit()
    pr.gh.review(7, "mallory")
    assert pr.check() == 1
    said = capsys.readouterr()
    assert f"changes the steward of the module fleet from @fleet-owner to {new or 'nobody'}" in said.out
    assert "the steward of Fleet (@fleet-owner)" in said.err and "approved it" not in said.out
    pr.gh.review(7, "fleet-owner")
    assert pr.check() == 0


def test_settings_rules_and_workflows_wait_for_a_maintainer(repo, monkeypatch, capsys):
    pr = Pull(repo, monkeypatch, settings='review:\n  escalate_to: "@boss"\n')
    (repo.root / "shapes").mkdir(exist_ok=True)
    (repo.root / "shapes" / "extra.ttl").write_text("# a rule\n")
    (repo.root / ".github" / "workflows").mkdir(parents=True, exist_ok=True)
    (repo.root / ".github" / "workflows" / "steward-approval.yml").write_text("name: nothing\n")
    pr.settings("@boss", "@eve")
    pr.commit()
    pr.gh.review(7, "fleet-owner")
    pr.gh.review(7, "eve")
    assert pr.check() == 1
    assert "Waiting for the approval of a maintainer (@boss)" in capsys.readouterr().err
    pr.gh.review(7, "boss")
    assert pr.check() == 0


def test_an_approval_counts_for_what_was_approved(repo, monkeypatch, capsys):
    pr = Pull(repo, monkeypatch)
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.commit()
    pr.gh.review(7, "fleet-owner")
    assert pr.check() == 0
    # main moves on elsewhere, and is merged into the branch: what it proposes is the same
    pr.git("checkout", "-q", "-b", "work")
    pr.git("checkout", "-q", "base")
    (repo.root / "README.md").write_text("Hello\n")
    pr.git("add", "-A")
    pr.git("commit", "-qm", "main moves on")
    pr.git("checkout", "-q", "work")
    pr.git("merge", "-q", "--no-edit", "base")
    pr.gh.pulls[7]["head"]["sha"] = pr.git("rev-parse", "HEAD")
    assert pr.check() == 0
    # another change after the approval: it has to be looked at again
    edit(repo, "truck", "A heavy motor vehicle", "Any motor vehicle")
    pr.commit()
    capsys.readouterr()
    assert pr.check() == 1
    assert "It changed after @fleet-owner approved it" in capsys.readouterr().err
    pr.gh.review(7, "fleet-owner", commit="0" * 40)  # a commit that is gone (a forced push)
    assert pr.check() == 1
    pr.gh.review(7, "fleet-owner")
    assert pr.check() == 0


def test_the_maintainers_stand_in_for_a_steward_who_is_the_author(repo, monkeypatch, capsys):
    pr = Pull(repo, monkeypatch, author="Fleet-Owner", settings='review:\n  escalate_to: "@ann"\n')
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.commit()
    pr.gh.permissions["bob"] = "write"
    pr.gh.review(7, "Fleet-Owner")
    pr.gh.review(7, "bob")
    assert pr.check() == 1
    said = capsys.readouterr()
    assert "@Fleet-Owner, its author, is the steward of Fleet, so @ann approves instead." in said.out
    assert "can't approve their own change" in said.err
    pr.gh.review(7, "ann")
    assert pr.check() == 0


def test_without_a_maintainer_anyone_else_who_may_write_stands_in(repo, monkeypatch, capsys):
    pr = Pull(repo, monkeypatch, author="fleet-owner")
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.settings("aim: vocabulary", "aim: ontology")
    pr.commit()
    pr.gh.permissions.update(reader="read", bob="write")
    pr.gh.review(7, "reader")
    assert pr.check() == 1
    assert "someone else who may change the repository" in capsys.readouterr().out
    pr.gh.review(7, "bob")
    assert pr.check() == 0


def test_another_modules_steward_still_approves_their_part(repo, monkeypatch):
    settings = (repo.root / "ontology.yaml").read_text()
    config = load_config(repo.root, settings.replace("modules:\n", 'modules:\n  - id: depot\n    steward: "dora"\n', 1)
                         + 'review:\n  escalate_to: "@ann"\n')
    from termloom.changes.routing import Reason, Route

    r = Route([Reason(MAJOR, "changes a", "fleet"), Reason(MAJOR, "changes b", "depot"), Reason(MAJOR, "changes c")])
    assert [n.who for n in needs(config, r, "dora")] == [["@ann"], ["@fleet-owner"], ["@ann"]]
    assert [n.who for n in needs(config, r, "ann")] == [["@dora"], ["@fleet-owner"], ["@dora", "@fleet-owner"]]
    assert "so the steward of depot (@dora), Fleet (@fleet-owner) and a maintainer (@ann) approve it." in render_route(config, r)


OTHERS = "review:\n  steward_approval: others\n"


def test_a_stewards_own_change_can_pass(repo, monkeypatch, capsys):
    pr = Pull(repo, monkeypatch, author="Fleet-Owner", settings=OTHERS)
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.settings("aim: vocabulary", "aim: ontology")
    (repo.root / "notes.txt").write_text("belongs to no module\n")
    pr.commit()
    assert pr.check() == 0
    said = capsys.readouterr().out
    assert "@Fleet-Owner, its author, is the steward of Fleet, so nobody else has to approve that." in said
    assert "@Fleet-Owner, its author, is a maintainer: nobody else has to approve that" in said
    assert "No module it touches has a steward" not in said


def test_only_the_stewards_own_part_passes(repo, monkeypatch, capsys):
    pr = Pull(repo, monkeypatch, settings=OTHERS)  # by carol, who is no steward
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.commit()
    assert pr.check() == 1
    assert "Waiting for the approval of the steward of Fleet (@fleet-owner)" in capsys.readouterr().err
    pr.gh.review(7, "fleet-owner")
    assert pr.check() == 0
    # a steward who isn't the maintainer still needs them for the settings
    named = Pull(repo, monkeypatch, author="fleet-owner")
    named.settings(OTHERS, OTHERS + '  escalate_to: "@ann"\n')
    named.git("commit", "-qam", "a maintainer")
    named.git("branch", "-f", "base")
    edit(repo, "truck", "A heavy motor vehicle", "Any motor vehicle")
    named.settings("@ann", "@fleet-owner")
    named.commit()
    capsys.readouterr()
    assert named.check() == 1
    said = capsys.readouterr()
    assert "Waiting for the approval of a maintainer (@ann)" in said.err and "steward of Fleet (" not in said.err


def test_a_member_of_the_stewards_team_can_pass(repo, monkeypatch, capsys):
    pr = Pull(repo, monkeypatch, settings=OTHERS)
    pr.settings("@fleet-owner", "@acme/fleet-team")
    pr.git("commit", "-qam", "a team")
    pr.git("branch", "-f", "base")
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.commit()
    assert pr.check() == 1
    assert "When its author is in that team, nobody else has to." in capsys.readouterr().out
    pr.gh.teams["acme/fleet-team"] = {"carol"}
    assert pr.check() == 0


def test_advice_never_fails(repo, monkeypatch, capsys):
    pr = Pull(repo, monkeypatch, settings="review:\n  steward_approval: advisory\n")
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.commit()
    assert pr.check() == 0
    said = capsys.readouterr()
    assert "(@fleet-owner) approves it. That is advice in this project" in said.out
    assert "Waiting for the approval of the steward of Fleet" in said.err and "passes all the same" in said.out


@pytest.mark.parametrize("new", ["others", "advisory"])
def test_a_proposal_cannot_relax_its_own_check(repo, monkeypatch, new):
    pr = Pull(repo, monkeypatch, author="fleet-owner", settings="review:\n  steward_approval: required\n")
    pr.settings("steward_approval: required", f"steward_approval: {new}")
    pr.commit()
    assert pr.check() == 1


def test_an_unknown_strictness_is_an_error(repo):
    text = (repo.root / "ontology.yaml").read_text()
    with pytest.raises(ConfigError, match="steward_approval must be"):
        load_config(repo.root, text + "review:\n  steward_approval: sometimes\n")


def test_no_steward_leaves_it_to_the_repository(repo, monkeypatch, capsys):
    pr = Pull(repo, monkeypatch)
    pr.settings("@fleet-owner", "")
    pr.git("commit", "-qam", "nobody")
    pr.git("branch", "-f", "base")
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    pr.commit()
    assert pr.check() == 0
    assert "No module it touches has a steward" in capsys.readouterr().out


def test_codeowners_from_the_stewards(config, capsys):
    root = str(config.root)
    assert main(["-C", root, "github", "owners", "--check"]) == 1
    assert main(["-C", root, "github", "owners"]) == 0
    text = (config.root / ".github" / "CODEOWNERS").read_text()
    assert "/vocab/fleet/ @fleet-owner\n/questions/fleet.yaml @fleet-owner\n" in text
    assert "/ontology.yaml @fleet-owner\n/.github/ @fleet-owner\n/shapes/ @fleet-owner\n" in text
    assert main(["-C", root, "github", "owners", "--check"]) == 0
    with (config.root / "ontology.yaml").open("a") as f:
        f.write('review:\n  escalate_to: "@acme/maintainers"\n')
    assert main(["-C", root, "github", "owners"]) == 0
    assert "/.github/ @acme/maintainers\n" in (config.root / ".github" / "CODEOWNERS").read_text()


def test_codeowners_keeps_what_another_tool_marks_as_its_own(config, capsys):
    root, path = str(config.root), config.root / ".github" / "CODEOWNERS"
    varda = "# varda:begin data/mart\n# Written by `varda codeowners`\n/data/mart/tables/ @dana\n# varda:end data/mart\n"
    other = varda.replace("data/mart", "data/stock")
    assert main(["-C", root, "github", "owners"]) == 0
    own = path.read_text()
    path.write_text(f"{own}\n{varda}\n{other}")  # as varda adds them
    assert main(["-C", root, "github", "owners", "--check"]) == 0
    path.write_text(f"{varda}\n/old/ @bob\n\n{other}")
    assert main(["-C", root, "github", "owners", "--check"]) == 1
    assert main(["-C", root, "github", "owners"]) == 0
    assert path.read_text() == f"{own}\n{varda}\n{other}"
    path.write_text(own + "\n# varda:begin data/mart\n/lost/ @bob\n# varda:end data/other\n")  # not a pair
    assert main(["-C", root, "github", "owners"]) == 0 and path.read_text() == own


def test_add_module_writes_the_owners_unless_somebody_wrote_them_by_hand(config, capsys):
    """A new project's first check on GitHub fails without .github/CODEOWNERS."""
    root, path = str(config.root), config.root / ".github" / "CODEOWNERS"
    path.unlink(missing_ok=True)
    assert main(["-C", root, "add", "module", "customs", "--steward", "@ann"]) == 0
    assert "Wrote .github/CODEOWNERS" in capsys.readouterr().out
    assert "/vocab/customs/ @ann" in path.read_text() and main(["-C", root, "github", "owners", "--check"]) == 0
    # With only another tool's lines in it, those stay.
    varda = "# varda:begin data/mart\n/data/mart/tables/ @dana\n# varda:end data/mart\n"
    path.write_text(varda)
    assert main(["-C", root, "add", "module", "claims", "--steward", "@bob"]) == 0
    assert "/vocab/claims/ @bob" in path.read_text() and varda in path.read_text()
    path.write_text("/vocab/ @the-boss\n")
    capsys.readouterr()
    assert main(["-C", root, "add", "module", "rates", "--steward", "@cas"]) == 0
    assert "'termloom github owners' replaces it" in capsys.readouterr().out and path.read_text() == "/vocab/ @the-boss\n"


def test_without_stewards_the_owners_are_somebody_elses(config, capsys):
    settings, path = config.root / "ontology.yaml", config.root / ".github" / "CODEOWNERS"
    settings.write_text("".join(line for line in settings.read_text().splitlines(True) if "steward:" not in line))
    path.parent.mkdir(exist_ok=True)
    path.write_text("# varda:begin data/mart\n/data/mart/tables/ @dana\n# varda:end data/mart\n")
    assert main(["-C", str(config.root), "github", "owners", "--check"]) == 0
