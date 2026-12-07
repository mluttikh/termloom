"""Minor or major, and the stewards' approval (termloom route, termloom codeowners)."""

import json
import subprocess

import pytest

from termloom.cli import main
from termloom.config import load_config
from termloom.diff import compute_changes
from termloom.github_api import GitHubAPI
from termloom.project import load_project, load_project_at_revision
from termloom.routing import MAJOR, MINOR, missing_approvals, route, set_label

from fake_github import FakeGitHub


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
    assert [x.text for x in r.reasons] == ["adds a synonym to Truck", "translates the name of Van"]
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


def test_route_says_who_reviews_in_the_diff(repo, capsys):
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    assert main(["-C", str(repo.root), "diff", "--base", "HEAD"]) == 0
    out = capsys.readouterr().out
    assert "### Who reviews this" in out
    assert "**Major change**: it changes meaning or structure, so the steward of Fleet (@fleet-owner) approves it." in out
    assert "- It changes the definition of Truck." in out
    settings = (repo.root / "ontology.yaml").read_text()
    (repo.root / "ontology.yaml").write_text(settings.replace("stage: taxonomy", "stage: thesaurus"))
    assert main(["-C", str(repo.root), "route", "--base", "HEAD", "--format", "json"]) == 0
    reasons = json.loads(capsys.readouterr().out)["reasons"]
    assert {"level": "major", "text": "moves the module fleet to the stage thesaurus", "module": "fleet"} in reasons


def test_a_major_change_waits_for_the_steward(repo):
    edit(repo, "truck", "A large motor vehicle", "A heavy motor vehicle")
    r = routed(repo)
    gh = FakeGitHub(repo="acme/test-vocab")
    api = GitHubAPI(gh.api, "t", gh.repo, gh)
    gh.review(7, "someone-else")
    assert missing_approvals(repo, r, api, 7) == ["Fleet (@fleet-owner)"]
    gh.review(7, "Fleet-Owner")
    assert missing_approvals(repo, r, api, 7) == []
    gh.review(7, "fleet-owner", "CHANGES_REQUESTED")  # the latest review counts
    assert missing_approvals(repo, r, api, 7) == ["Fleet (@fleet-owner)"]
    set_label(api, 7, MAJOR)
    assert gh.issue_labels[7] == {"major change"}
    set_label(api, 7, MINOR)
    assert gh.issue_labels[7] == {"minor change"}


def test_a_team_as_steward(repo):
    settings = (repo.root / "ontology.yaml").read_text()
    (repo.root / "ontology.yaml").write_text(settings.replace("@fleet-owner", "@acme/fleet-team"))
    cfg = load_config(repo.root)
    edit(cfg, "truck", "A large motor vehicle", "A heavy motor vehicle")
    r = routed(cfg)
    gh = FakeGitHub(repo="acme/test-vocab")
    api = GitHubAPI(gh.api, "t", gh.repo, gh)
    gh.teams["acme/fleet-team"] = {"ann"}
    gh.review(3, "bob")
    assert missing_approvals(cfg, r, api, 3) == ["Fleet (@acme/fleet-team)"]
    gh.review(3, "ann")
    assert missing_approvals(cfg, r, api, 3) == []


def test_codeowners_from_the_stewards(config, capsys):
    root = str(config.root)
    assert main(["-C", root, "codeowners", "--check"]) == 1
    assert main(["-C", root, "codeowners"]) == 0
    text = (config.root / ".github" / "CODEOWNERS").read_text()
    assert "/vocab/fleet/ @fleet-owner\n/questions/fleet.yaml @fleet-owner\n" in text
    assert main(["-C", root, "codeowners", "--check"]) == 0
