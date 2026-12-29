from datetime import date

import pytest
from fake_github import FakeGitHub

from termloom.adapters.github_api import GitHubAPI
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model.campaigns import load_campaigns
from termloom.publishing.site import SiteBuilder
from termloom.services.reviews import apply_verdict, collect_verdicts, find_tracking_issue, parse_verdict, sync_campaign
from termloom.services.validate import validate

BASE = "https://example.org/test/"
SITE = "https://acme.github.io/test-vocab/"
TODAY = date(2027, 1, 10)


def write_campaign(project_dir, name="fleet-check", text=None):
    folder = project_dir / "reviews"
    folder.mkdir(exist_ok=True)
    (folder / f"{name}.yaml").write_text(text or """\
title: Fleet terms check
description: Please check the fleet terms.
deadline: 2027-01-31
reviewers: ["@alice"]
terms:
  module: fleet
  status: approved
""")
    return load_project(load_config(project_dir))


def verdict_body(term, verdict, comment="", review="fleet-check", website=None):
    body = (f"### Review\n\n{review}\n\n### Term\n\nTruck ({BASE}{term})\n\n### Verdict\n\n{verdict}\n\n"
            f"### Comment\n\n{comment or '_No response_'}\n\n### Page\n\n_No response_\n\n### Version\n\nabc")
    if website is not None:
        body += f"\n\n---\n_Sent from the website{' by ' + website if website else ''}, without a GitHub account. Reply here._\n<!-- termloom:website-form -->"
    return body


def test_campaign_selects_terms(project_dir):
    project = write_campaign(project_dir)
    (c,), problems = load_campaigns(project)
    assert problems == []
    assert [project.label(t) for t in c.terms] == ["Driver", "Truck", "Vehicle"]  # "van" is a draft
    assert c.active(TODAY) and not c.active(date(2027, 2, 1))


def test_campaign_problems_are_validation_errors(project_dir):
    project = write_campaign(project_dir, "bad", "title: x\ndeadline: soon\nterms:\n  ids: [truck, nope]\n  status: wip\n")
    messages = [i.message for i in validate(project) if i.rule == "review-campaign"]
    assert any("deadline 'soon'" in m for m in messages)
    assert any("unknown term 'nope'" in m for m in messages)
    assert any("unknown status 'wip'" in m for m in messages)


def test_parse_verdicts_from_both_forms():
    v = parse_verdict(verdict_body("truck", "Needs a change", "Too vague", website="Ann"), BASE)
    assert (v.campaign, v.term, v.verdict, v.comment) == ("fleet-check", BASE + "truck", "Needs a change", "Too vague")
    assert parse_verdict("### Term\n\nTruck", BASE) is None


@pytest.fixture
def gh():
    return FakeGitHub(repo="acme/test-vocab")


def api_for(gh):
    return GitHubAPI(gh.api, "t", gh.repo, gh)


def test_sync_opens_updates_and_closes_the_tracking_issue(project_dir, gh):
    project = write_campaign(project_dir)
    (c,), _ = load_campaigns(project)
    api = api_for(gh)
    assert sync_campaign(api, project, c, SITE, TODAY).startswith("started")
    tracking = find_tracking_issue(api, c)
    assert "0 of 3 terms reviewed" in tracking["body"] and "@alice" in tracking["body"]
    assert f"[Start reviewing]({SITE}r/fleet-check.html)" in tracking["body"]
    assert {"review-campaign", "review:fleet-check"} <= gh.issue_labels[tracking["number"]]
    assert sync_campaign(api, project, c, SITE, TODAY) == "up to date"

    n = gh.open_issue(verdict_body("truck", "Looks good"), labels=["feedback", "review", "review:fleet-check"], user="bob")
    assert sync_campaign(api, project, c, SITE, TODAY) == "updated"
    body = find_tracking_issue(api, c)["body"]
    assert "1 of 3 terms reviewed" in body
    assert f"| [Truck]({SITE}c/truck.html) | [1](https://github.example/acme/test-vocab/issues/{n}) | · | · |" in body

    assert sync_campaign(api, project, c, SITE, date(2027, 2, 1)) == "closed"
    closed = find_tracking_issue(api, c)
    assert closed["state"] == "closed"
    assert "reached its deadline: 1 of 3 terms reviewed" in gh.comments[closed["number"]][-1]["body"]


def test_latest_verdict_per_reviewer_counts(project_dir, gh):
    project = write_campaign(project_dir)
    (c,), _ = load_campaigns(project)
    labels = ["review", "review:fleet-check"]
    gh.open_issue(verdict_body("truck", "Needs a change", "x"), labels=labels, user="bob")
    gh.open_issue(verdict_body("truck", "Looks good"), labels=labels, user="bob")
    gh.open_issue(verdict_body("truck", "Looks good"), labels=labels, user="carol")
    gh.open_issue(verdict_body("truck", "Needs a change", "y", website=""), labels=labels, user="bot")
    gh.open_issue(verdict_body("van", "Looks good"), labels=labels, user="dan")  # not in the campaign
    verdicts = collect_verdicts(api_for(gh), project, c)
    assert [(v.reviewer, v.verdict) for v in verdicts] == [
        ("@bob", "Looks good"), ("@carol", "Looks good"), ("someone without a GitHub account", "Needs a change")]


def test_triage_closes_a_plain_looks_good(project_dir, gh):
    project = write_campaign(project_dir)
    api = api_for(gh)
    body = verdict_body("truck", "Looks good")
    n = gh.open_issue(body, labels=["feedback", "review"], user="bob")
    done = apply_verdict(api, project, n, body, SITE, TODAY)
    assert "recorded and closed" in done
    assert gh.issues[n]["state"] == "closed"
    assert {"review:fleet-check", "module:fleet"} <= gh.issue_labels[n]
    tracking = find_tracking_issue(api, load_campaigns(project)[0][0])
    assert "1 of 3 terms reviewed" in tracking["body"]  # the tracking issue was opened on the way


def test_triage_assigns_a_needs_a_change(project_dir, gh):
    project = write_campaign(project_dir)
    body = verdict_body("truck", "Needs a change", "Too vague", website="Ann")
    n = gh.open_issue(body, labels=["feedback", "review"], user="feedback-bot[bot]")
    done = apply_verdict(api_for(gh), project, n, body, SITE, TODAY)
    assert gh.issues[n]["state"] == "open"
    assert gh.assignees[n] == {"fleet-owner"}
    reply = gh.comments[n][-1]["body"]
    assert "(needs a change)" in reply and "@fleet-owner will follow up" in reply and "Bookmark this page" in reply
    assert "acknowledged" in done


def test_triage_ignores_non_verdicts(project_dir, gh):
    project = write_campaign(project_dir)
    assert apply_verdict(api_for(gh), project, 1, f"### Term\n\nTruck ({BASE}truck)", SITE, TODAY) is None
    assert apply_verdict(api_for(gh), project, 1, verdict_body("truck", "Looks good", review="other"), SITE, TODAY) is None


def test_site_has_review_pages(project_dir, tmp_path):
    project = write_campaign(project_dir, text="title: Fleet terms check\ndeadline: 2999-01-31\nterms:\n  module: fleet\n")
    out = tmp_path / "site"
    SiteBuilder(project, out).build()
    page = (out / "r" / "fleet-check.html").read_text()
    assert "Please respond by 31 January 2999." in page
    assert page.count('data-rv-link="Looks good"') == 4  # no bot configured: GitHub issue-form links
    assert "template=review.yml" in page and "review=fleet-check" in page and "verdict=Needs+a+change" in page
    assert "Under review" in (out / "c" / "truck.html").read_text()
    assert "Reviews <span class=\"count\">1</span>" in (out / "index.html").read_text()
    assert "Fleet terms check" in (out / "reviews.html").read_text()


def test_site_review_form_with_bot(project_dir, tmp_path):
    path = project_dir / "ontology.yaml"
    path.write_text(path.read_text().replace('  endpoint: ""', '  endpoint: "https://bot.example"'))
    project = write_campaign(project_dir, text="title: T\ndeadline: 2999-01-31\nterms:\n  ids: [truck]\n")
    out = tmp_path / "site"
    SiteBuilder(project, out).build()
    page = (out / "r" / "fleet-check.html").read_text()
    assert 'id="rv-dialog"' in page and 'data-rv-open="Needs a change"' in page
    assert 'id="rv-dialog"' in (out / "c" / "truck.html").read_text()
    assert 'id="rv-dialog"' not in (out / "c" / "van.html").read_text()


def test_ended_campaign_has_no_buttons(project_dir, tmp_path):
    project = write_campaign(project_dir, text="title: Old\ndeadline: 2020-01-31\nterms:\n  ids: [truck]\n")
    out = tmp_path / "site"
    SiteBuilder(project, out).build()
    page = (out / "r" / "fleet-check.html").read_text()
    assert "This review has ended" in page and "data-rv-link" not in page
    assert "Under review" not in (out / "c" / "truck.html").read_text()
    assert "nav-review" not in (out / "index.html").read_text()


def test_new_projects_get_the_review_workflow_and_form(project_dir):
    wf = (project_dir / ".github" / "workflows" / "review-campaigns.yml").read_text()
    assert "__" not in wf and "termloom github reviews sync" in wf
    assert (project_dir / ".github" / "ISSUE_TEMPLATE" / "review.yml").exists()


def test_review_list_command(project_dir, capsys):
    from termloom.apps.cli import main

    write_campaign(project_dir, text="title: Fleet terms check\ndeadline: 2999-01-31\nterms:\n  module: fleet\n")
    assert main(["--project", str(project_dir), "github", "reviews", "list"]) == 0
    assert "fleet-check: Fleet terms check (4 terms, active, until 2999-01-31)" in capsys.readouterr().out


def card_body(term, verdict, question, comment=""):
    return verdict_body(term, verdict, comment).replace("### Comment", f"### Question\n\n{question}\n\n### Comment")


def test_review_cards_each_answer_counts_per_question(project_dir, gh):
    project = write_campaign(project_dir)
    (c,), _ = load_campaigns(project)
    labels = ["review", "review:fleet-check"]
    q1, q2 = "Is a Truck a kind of Vehicle?", "Does the definition say what you mean by Truck?"
    v = parse_verdict(card_body("truck", "Needs a change", q1), BASE)
    assert (v.verdict, v.question, v.comment) == ("Needs a change", q1, "")
    gh.open_issue(card_body("truck", "Looks good", q1), labels=labels, user="bob")
    gh.open_issue(card_body("truck", "Needs a change", q2), labels=labels, user="bob")
    gh.open_issue(card_body("truck", "Looks good", q2), labels=labels, user="bob")  # changed their mind
    verdicts = collect_verdicts(api_for(gh), project, c)
    assert [(v.question, v.verdict) for v in verdicts] == [(q1, "Looks good"), (q2, "Looks good")]


def test_triage_of_a_card_answer_says_the_question(project_dir, gh):
    project = write_campaign(project_dir)
    body = card_body("truck", "Needs a change", "Is a Truck a kind of Vehicle?")
    n = gh.open_issue(body, labels=["feedback", "review"], user="bob")
    apply_verdict(api_for(gh), project, n, body, SITE, TODAY)
    assert "You were asked: *Is a Truck a kind of Vehicle?* Your answer means it needs a change." in gh.comments[n][-1]["body"]


def test_site_asks_with_review_cards(project_dir, tmp_path):
    import re
    from urllib.parse import parse_qs, urlparse

    project = write_campaign(project_dir, text="title: Fleet in questions\ndeadline: 2999-01-31\ncards: true\n"
                                               "terms:\n  ids: [truck, driver]\n")
    out = tmp_path / "site"
    SiteBuilder(project, out).build()
    page = (out / "r" / "fleet-check.html").read_text()
    assert '<p class="rv-q">Is a Truck a kind of Vehicle?</p>' in page
    assert '<p class="rv-q">Does the definition say what you mean by Driver?</p>' in page
    assert page.count('class="rv-q"') == 3 and 'data-total="3" data-unit="questions"' in page
    found = re.findall(r'<a class="btn" href="([^"]+)" target="_blank" rel="noopener" data-rv-link="([^"]+)" data-answer="([^"]+)"', page)
    first = {answer: (verdict, parse_qs(urlparse(href.replace("&amp;", "&")).query)) for href, verdict, answer in found[:3]}
    assert first["Yes"][0] == "Looks good" and first["No"][0] == "Needs a change" and first["Not sure"][0] == "Not sure"
    assert first["No"][1]["question"] == ["Does the definition say what you mean by Driver?"]
    assert first["No"][1]["verdict"] == ["Needs a change"]
