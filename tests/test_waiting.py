"""What waits for a decision, and escalating it (termloom github waiting)."""

from datetime import date

import pytest
from fake_github import FakeGitHub

from termloom.adapters.github_api import GitHubAPI
from termloom.apps.cli import main
from termloom.files.config import ConfigError, load_config
from termloom.services.waiting import MARKER, due_step, escalate, waiting, working_days

MONDAY = "2026-01-05T09:00:00Z"


def test_working_days():
    mon = date(2026, 1, 5)
    assert working_days(mon, mon) == 0
    assert working_days(mon, date(2026, 1, 9)) == 4  # to Friday
    assert working_days(mon, date(2026, 1, 11)) == 4  # the weekend doesn't count
    assert working_days(mon, date(2026, 1, 12)) == 5
    assert working_days(date(2026, 1, 10), date(2026, 1, 12)) == 1  # Saturday to Monday
    assert working_days(mon, date(2026, 2, 2)) == 20


@pytest.fixture
def gh():
    return FakeGitHub(repo="acme/test-vocab")


def api(gh):
    return GitHubAPI(gh.api, "t", gh.repo, gh)


def test_what_waits_longest_first(config, gh):
    gh.open_issue("x", "[Change] Truck", ["feedback", "change", "module:fleet"], created=MONDAY)
    gh.open_issue("x", "[Comment] Van", ["feedback", "comment"], created="2026-01-09T09:00:00Z")
    gh.open_issue("x", "Accepted already", ["feedback", "accepted"], created=MONDAY)
    gh.open_issue("x", "Not feedback", ["bug"], created=MONDAY)
    gh.open_pull("Define Lorry", ["vocab/fleet/truck.ttl"], created="2026-01-06T09:00:00Z")
    gh.open_pull("Work in progress", ["vocab/fleet/van.ttl"], draft=True)
    items = waiting(config, api(gh), date(2026, 1, 13))
    assert [(w.title, w.kind, w.days, w.module) for w in items] == [
        ("[Change] Truck", "suggestion", 6, "fleet"),
        ("Define Lorry", "pull request", 5, "fleet"),
        ("[Comment] Van", "suggestion", 2, ""),
    ]


def test_escalation_goes_to_the_steward_then_the_maintainers_once_each(config, gh):
    settings = config.root / "ontology.yaml"
    settings.write_text(settings.read_text() + "review:\n  waiting_days: 3\n  escalate_to: \"@acme/maintainers\"\n")
    cfg = load_config(config.root)
    n = gh.open_issue("x", "[Change] Truck", ["feedback", "module:fleet"], created=MONDAY)
    p = gh.open_pull("Define Lorry", ["vocab/fleet/truck.ttl"], created=MONDAY)

    def run(today):
        return escalate(cfg, api(gh), waiting(cfg, api(gh), today))

    assert run(date(2026, 1, 8)) == []  # 3 working days: not yet
    assert len(run(date(2026, 1, 9))) == 2  # 4: the steward
    body = gh.comments[n][-1]["body"]
    assert MARKER.format(step="steward") in body and body.endswith(
        "@fleet-owner, this suggestion has waited 4 working days for a decision (the aim is 3). Could you decide, or say "
        "what it needs?")
    assert "waiting too long" in gh.issue_labels[n]
    assert gh.pulls[p]["requested"] == [{"reviewers": ["fleet-owner"]}]
    assert run(date(2026, 1, 12)) == []  # asked already
    assert run(date(2026, 1, 13)) == []  # 6 working days, twice the aim: still the steward's
    done = run(date(2026, 1, 14))  # 7: the maintainers
    assert done == ["#1 (7 working days): asked @acme/maintainers", "#2 (7 working days): asked @acme/maintainers"]
    assert gh.comments[n][-1]["body"].endswith("@acme/maintainers, this suggestion has waited 7 working days for a "
                                               "decision; its module's steward (@fleet-owner) has been asked. Could you "
                                               "help decide?")
    assert gh.pulls[p]["requested"][-1] == {"team_reviewers": ["maintainers"]}
    assert run(date(2026, 1, 30)) == []


def test_without_anyone_to_ask(config, gh):
    n = gh.open_issue("x", "[Comment] Van", ["feedback"], created=MONDAY)
    items = waiting(config, api(gh), date(2026, 1, 13))
    assert due_step(config, items[0]) == "escalated"
    assert escalate(config, api(gh), items) == ["#1 (6 working days): asked nobody (none set)"]
    assert "Nobody is set to be asked" in gh.comments[n][-1]["body"]


def test_the_setting(config):
    settings = config.root / "ontology.yaml"
    text = settings.read_text()
    assert load_config(config.root).review.waiting_days == 5
    settings.write_text(text + "review:\n  waiting_days: none\n")
    with pytest.raises(ConfigError, match="waiting_days"):
        load_config(config.root)


def test_the_command(config, gh, monkeypatch, capsys):
    gh.open_issue("x", "[Change] Truck", ["feedback", "module:fleet"], created=MONDAY)
    monkeypatch.setattr("termloom.adapters.github_api._urllib_transport", gh)
    monkeypatch.setenv("GITHUB_TOKEN", "t")
    monkeypatch.setenv("GITHUB_API_URL", gh.api)
    monkeypatch.setenv("GITHUB_REPOSITORY", gh.repo)
    assert main(["-C", str(config.root), "github", "waiting", "--today", "2026-01-13"]) == 0
    out = capsys.readouterr().out
    assert out.startswith("1 waiting for a decision, 1 longer than 5 working days.\n!   6  #1 suggestion: [Change] Truck [Fleet]")
