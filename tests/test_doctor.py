import json

from termloom.adapters.github_api import GitHubAPI
from termloom.apps.doctor import FAIL, INFO, OK, SKIP, WARN, Doctor, render
from termloom.files.config import load_config

REPO = "acme/test-vocab"


class StaticGitHub:
    """Answers GET requests from a table of route -> (status, payload); unknown routes are 404."""

    def __init__(self, routes):
        self.routes = routes

    def __call__(self, method, url, headers, body):
        assert method == "GET"
        route = url.split(f"/repos/{REPO}", 1)[1].lstrip("/")
        status, payload = self.routes.get(route, self.routes.get(route.split("?")[0], (404, {"message": "Not Found"})))
        return status, json.dumps(payload).encode()


def healthy(**changes):
    routes = {
        "": (200, {"full_name": REPO, "visibility": "internal", "has_issues": True, "default_branch": "main",
                   "permissions": {"admin": True}}),
        "labels": (200, [{"name": n} for n in ("feedback", "comment", "change", "new-term", "accepted", "review")]),
        "pages": (200, {"build_type": "legacy", "source": {"branch": "gh-pages", "path": "/"},
                        "html_url": "https://acme.github.io/test-vocab/", "public": True}),
        "branches/gh-pages": (200, {"name": "gh-pages"}),
        "branches/gh-pages/protection": (404, {"message": "Branch not protected"}),
        "rules/branches/gh-pages": (200, [{"type": "non_fast_forward", "ruleset_source_type": "Organization", "ruleset_id": 7},
                                          {"type": "required_signatures", "ruleset_source_type": "Organization", "ruleset_id": 7}]),
        "rulesets/7": (200, {"name": "All branches"}),
        "rules/branches/main": (200, [{"type": "required_status_checks", "parameters": {"required_status_checks": [
            {"context": "Steward approval"}]}}]),
        "rules/branches/edit%2Fprobe": (200, [{"type": "non_fast_forward", "ruleset_source_type": "Organization", "ruleset_id": 7}]),
        "actions/permissions": (200, {"enabled": True, "allowed_actions": "selected"}),
        "actions/permissions/selected-actions": (200, {"github_owned_allowed": True}),
        "actions/permissions/workflow": (200, {"default_workflow_permissions": "read", "can_approve_pull_request_reviews": True}),
        "actions/variables": (200, {"variables": []}),
        "actions/organization-variables": (200, {"variables": []}),
        "actions/runs": (200, {"workflow_runs": [{"name": "Publish website", "status": "completed", "conclusion": "success"}]}),
    }
    routes.update(changes)
    return routes


def http_ok(method, url, headers):
    if method == "OPTIONS":
        return 204, {"Access-Control-Allow-Origin": headers["Origin"]}, b""
    return 200, {}, b"<html>"


def run(config, routes, http=http_ok):
    api = GitHubAPI("https://api.example", "t", REPO, StaticGitHub(routes))
    return Doctor(config, api, http).run()


def by_status(checks, status):
    return [c.message for c in checks if c.status == status]


def test_healthy_repository(config):
    checks = run(config, healthy())
    assert by_status(checks, FAIL) == [], render(config, checks)
    assert any("organisation ruleset 'All branches' requires signed commits: fine" in m for m in by_status(checks, OK))
    assert any("Nothing stops the workflows" in m for m in by_status(checks, OK))
    assert any("editor can save" in m for m in by_status(checks, OK))
    assert any("is online" in m for m in by_status(checks, OK))
    assert any("Major changes need the steward's approval" in m for m in by_status(checks, OK))


def test_steward_approval_not_required(config):
    checks = run(config, healthy(**{"rules/branches/main": (200, [])}))
    assert any("without the steward's approval" in m for m in by_status(checks, WARN)), render(config, checks)


def test_steward_approval_with_one_person(config):
    alone = {"collaborators": (200, [{"login": "ann", "type": "User"}, {"login": "helper", "type": "Bot"}])}
    checks = run(config, healthy(**alone, **{"rules/branches/main": (200, [])}))
    assert any("Only @ann can change this repository, so requiring" in m for m in by_status(checks, INFO))
    assert not any("without the steward's approval" in m for m in by_status(checks, WARN))
    assert any("nobody can approve their major changes" in m for m in by_status(run(config, healthy(**alone)), WARN))


def test_steward_approval_can_be_milder(config):
    alone = {"collaborators": (200, [{"login": "ann", "type": "User"}])}
    config.review.steward_approval = "others"
    assert any("nobody can approve" in m for m in by_status(run(config, healthy(**alone)), WARN))  # ann is no steward
    for m in config.modules:
        m.steward = "@Ann"
    checks = run(config, healthy(**alone))
    assert not any("nobody can approve" in m for m in by_status(checks, WARN)), render(config, checks)
    assert any("Major changes need the steward's approval" in m for m in by_status(checks, OK))
    config.review.steward_approval = "advisory"
    assert any("never fails" in m for m in by_status(run(config, healthy(**alone)), INFO))


def test_locked_down_company_repository(config):
    routes = healthy(**{
        "": (200, {"full_name": REPO, "visibility": "internal", "has_issues": True, "default_branch": "main",
                   "permissions": {"admin": False}}),
        "labels": (200, [{"name": "feedback"}]),
        "pages": (200, {"build_type": "workflow", "html_url": "https://zx81.pages.github.io/", "public": False}),
        "rules/branches/gh-pages": (200, [{"type": "pull_request", "ruleset_source_type": "Organization", "ruleset_id": 9}]),
        "rules/branches/edit%2Fprobe": (200, [{"type": "pull_request", "ruleset_source_type": "Organization", "ruleset_id": 9}]),
        "rulesets/9": (404, {"message": "Not Found"}),  # organisation rulesets aren't readable from the repository
        "branches/gh-pages/protection": (403, {"message": "Must have admin rights"}),
        "actions/permissions": (403, {"message": "Must have admin rights"}),
        "actions/permissions/workflow": (200, {"default_workflow_permissions": "read", "can_approve_pull_request_reviews": False}),
        "actions/organization-variables": (200, {"variables": [{"name": "TERMLOOM_RUNS_ON", "value": "self-hosted"}]}),
        "actions/runs": (200, {"workflow_runs": [{"name": "Publish website", "status": "completed", "conclusion": "failure",
                                                  "html_url": "https://github.com/run/1"}]}),
    })
    checks = run(config, routes, http=lambda m, u, h: (302, {"Location": "https://github.com/login"}, b""))
    report = render(config, checks)
    fails = by_status(checks, FAIL)
    assert any("Missing labels: comment, change, new-term, accepted, review" in m for m in fails)
    assert any("not published from the gh-pages branch" in m for m in fails)
    assert any("organisation ruleset 9 requires a pull request" in m for m in fails)
    assert any("TERMLOOM_RUNS_ON is not valid JSON" in m for m in fails)
    assert any("Workflows may not open pull requests" in m for m in by_status(checks, WARN))
    assert any("editor's branches (edit/...), a ruleset requires a pull request" in m for m in by_status(checks, WARN))
    assert any("'Publish website' last ended with 'failure'" in m for m in fails)
    assert any("published privately" in m for m in by_status(checks, INFO))
    assert any("asks visitors to sign in" in m for m in by_status(checks, INFO))
    assert any("Actions policy" in m for m in by_status(checks, SKIP))
    assert any("site is at https://zx81.pages.github.io/" in m for m in by_status(checks, WARN))
    assert "Ask your GitHub administrators: Ask for gh-pages to be excluded" in report
    assert "need your GitHub administrators" in report


def test_only_local_actions_allowed(config):
    checks = run(config, healthy(**{"actions/permissions": (200, {"enabled": True, "allowed_actions": "local_only"})}))
    assert any("Only actions from inside the organisation" in m for m in by_status(checks, FAIL))


def test_no_access_stops_early(config):
    checks = run(config, {"": (404, {"message": "Not Found"})})
    assert any("Can't open acme/test-vocab" in m for m in by_status(checks, FAIL))
    assert not [c for c in checks if c.area == "Labels"]


def test_feedback_bot_must_accept_the_website(project_dir):
    path = project_dir / "ontology.yaml"
    path.write_text(path.read_text().replace('  endpoint: ""', '  endpoint: "https://bot.example"'))
    config = load_config(project_dir)
    refuse = lambda m, u, h: (403, {}, b"") if m == "OPTIONS" else (200, {}, b"")  # noqa: E731
    checks = run(config, healthy(), http=refuse)
    assert any("doesn't accept feedback from https://acme.github.io" in m for m in by_status(checks, FAIL))
    assert any("accepts feedback from https://acme.github.io" in m for m in by_status(run(config, healthy()), OK))


def test_without_login_only_local_checks(config):
    checks = Doctor(config, None).run()
    assert any("no GitHub login" in m for m in by_status(checks, SKIP))
