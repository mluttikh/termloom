"""Propose in the editor on your own computer (services/versions.py): with real Git, a repository on disk in GitHub's place, and
a stand-in for GitHub's API."""

import json
import shutil
import subprocess
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pytest

from termloom.adapters.github_api import GitHubAPI
from termloom.apps.editing import EditError, LocalEditor
from termloom.files.config import load_config
from termloom.services import versions


def git(where, *args, **kw) -> str:
    r = subprocess.run(["git", *args], cwd=where, capture_output=True, text=True, encoding="utf-8", **kw)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


class Hub:
    """GitHub's pull requests, for one person."""

    def __init__(self, remote: Path):
        self.remote, self.pulls, self.down, self.status = remote, [], False, 200

    def __call__(self, method, url, headers, body):
        if self.down:
            raise OSError("no network")
        if self.status != 200:
            return self.status, b'{"message": "Bad credentials"}'
        u = urlparse(url)
        route = u.path.removeprefix("/repos/acme/test-vocab/")
        if route == "/user":
            return 200, json.dumps({"login": "ann", "id": 7, "name": "Ann"}).encode()
        if route.startswith("git/ref/heads/"):
            return (200, b"{}") if git(self.remote, "for-each-ref", "refs/heads/" + route[14:]) else (404, b'{"message": "Not Found"}')
        if route == "pulls" and method == "GET":
            q = {k: v[0] for k, v in parse_qs(u.query).items()}
            assert q["state"] == "all" and q["base"] == "main"
            return 200, json.dumps([p for p in reversed(self.pulls) if q["head"] == "acme:" + p["head"]["ref"]]).encode()
        if route == "pulls" and method == "POST":
            data = json.loads(body)
            ref = data["head"].removeprefix("acme:")
            n = len(self.pulls) + 1
            self.pulls.append({"number": n, "title": data["title"], "body": data["body"], "state": "open", "merged_at": None,
                               "html_url": f"https://github.example/pull/{n}", "head": {"ref": ref, "sha": git(self.remote, "rev-parse", ref)}})
            return 201, json.dumps(self.pulls[-1]).encode()
        raise AssertionError((method, url))

    def merge(self, squash=True):
        """Accept the last pull request, as GitHub does."""
        p = self.pulls[-1]
        tree = git(self.remote, "rev-parse", p["head"]["ref"] + "^{tree}")
        me = ["-c", "user.name=Hub", "-c", "user.email=hub@example.org"]
        p["head"]["sha"] = git(self.remote, "rev-parse", p["head"]["ref"])
        parents = ["-p", "main", *([] if squash else ["-p", p["head"]["ref"]])]
        git(self.remote, "update-ref", "refs/heads/main", git(self.remote, *me, "commit-tree", tree, *parents, "-m", p["title"]))
        p.update(state="closed", merged_at="2026-12-29T10:00:00Z")


VAN = "vocab/fleet/van.ttl"


@pytest.fixture
def here(config, tmp_path_factory, monkeypatch):
    """The project on main, with GitHub beside it: (editor, root, hub)."""
    home = tmp_path_factory.mktemp("home")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(home / "none"))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    for name in ("EMAIL", "GIT_AUTHOR_EMAIL"):
        monkeypatch.delenv(name, raising=False)
    remote, root = home / "acme/test-vocab.git", config.root
    git(home, "init", "-q", "--bare", "-b", "main", str(remote))
    git(root, "init", "-q", "-b", "main")
    git(root, "remote", "add", "origin", str(remote))
    git(root, "add", "-A")
    git(root, "-c", "user.name=T", "-c", "user.email=t@example.org", "commit", "-q", "-m", "Start")
    git(root, "push", "-q", "-u", "origin", "main")
    hub = Hub(remote)
    monkeypatch.setattr("termloom.adapters.github_api.login", lambda cfg: GitHubAPI("https://api.example", "secret", "acme/test-vocab", hub, retry_delays=()))
    return LocalEditor(config), root, hub


def change(root, text="A small motor vehicle for parcels.", path=VAN):
    f = root / path
    before = f.read_text(encoding="utf-8")
    new = before.replace("A small motor vehicle for transporting goods.", text) if "transporting goods" in before else before.replace("parcels", text)
    assert new != before
    f.write_text(new, encoding="utf-8")


def do(editor, what="propose", **more):
    return editor.propose({"do": what, "seen": editor.version()["seen"], "title": "Vans carry parcels", **more})


def test_the_changes_become_a_pull_request_from_a_branch_of_their_own(here):
    editor, root, hub = here
    main = git(root, "rev-parse", "main")
    change(root)
    (root / "vocab/fleet/truck.ttl").unlink()
    (root / "notes.txt").write_text("mine")
    git(root, "add", "notes.txt")
    now = editor.version()
    assert (now["kind"], now["fresh"], now["login"], now["repo"], now["why"]) == ("propose", True, "ann", "acme/test-vocab", "")
    assert now["others"] == ["notes.txt"] and now["also"] == [] and now["pull"] is None and now["earlier_count"] == 0
    assert git(root, "branch", "--show-current") == "main"  # looking changes nothing

    done = do(editor, body="They always did.", text="They always did.\n\n- Changed: Van")
    assert done == {"pull": {"number": 1, "url": "https://github.example/pull/1", "title": "Vans carry parcels", "state": "open"}, "refreshed": False}
    branch = git(root, "branch", "--show-current")
    assert branch.startswith("edit/ann-") and hub.pulls[0]["head"]["ref"] == branch and hub.pulls[0]["body"].endswith("- Changed: Van")
    assert git(root, "rev-parse", "main") == main == git(hub.remote, "rev-parse", "main")  # the main branch is as it was
    assert git(hub.remote, "show", "--format=%an <%ae>%n%B", "--name-only", branch).split("\n") == [
        "Ann <7+ann@users.noreply.github.com>", "Vans carry parcels", "", "They always did.", "", "", "vocab/fleet/truck.ttl", VAN]
    assert git(root, "status", "--porcelain") == "A  notes.txt" and editor.changes() == []  # still staged, and not sent
    after = editor.version()
    assert after["pull"]["state"] == "open" and not after["fresh"] and after["earlier_count"] == 0


def test_later_changes_are_added_to_the_open_proposal(here):
    editor, root, hub = here
    change(root)
    do(editor)
    change(root, "letters and parcels")
    assert do(editor, title="Letters too")["pull"]["number"] == 1
    assert len(hub.pulls) == 1
    assert git(hub.remote, "log", "--format=%s", hub.pulls[0]["head"]["ref"]).split("\n") == ["Letters too", "Vans carry parcels", "Start"]


def test_what_a_reviewer_changed_comes_first(here, tmp_path_factory):
    editor, root, hub = here
    change(root)
    do(editor)
    other = tmp_path_factory.mktemp("other") / "c"
    git(root, "clone", "-q", "-b", hub.pulls[0]["head"]["ref"], str(hub.remote), str(other))

    def by_reviewer(path):
        git(other, "pull", "-q")
        (other / path).write_text((other / path).read_text() + "\n# reviewed\n")
        git(other, "-c", "user.name=R", "-c", "user.email=r@example.org", "commit", "-qam", "Review")
        git(other, "push", "-q")

    by_reviewer("vocab/fleet/truck.ttl")
    change(root, "letters")
    assert do(editor)["refreshed"] is True  # the files here changed: the editor loads again
    assert "# reviewed" in (root / "vocab/fleet/truck.ttl").read_text()

    # The same file on both sides: nothing is lost, and nothing is overwritten.
    by_reviewer(VAN)
    (root / VAN).write_text((root / VAN).read_text() + "\n# mine\n")
    text, head = (root / VAN).read_text(), git(root, "rev-parse", "HEAD")
    with pytest.raises(EditError, match="Somebody changed this proposal on GitHub too"):
        do(editor)
    assert (root / VAN).read_text() == text and git(root, "rev-parse", "HEAD") == head


@pytest.mark.parametrize("squash", [True, False])
def test_after_it_was_accepted_the_next_change_is_a_new_proposal(here, squash, monkeypatch):
    editor, root, hub = here
    at = datetime(2026, 12, 29, tzinfo=UTC)  # both within one second
    monkeypatch.setattr(versions, "datetime", type("Clock", (), {"now": staticmethod(lambda tz: at)}))
    change(root)
    do(editor)
    hub.merge(squash)
    now = editor.version()
    assert now["pull"]["state"] == "merged" and now["fresh"] and now["earlier_count"] == 0
    (root / "vocab/fleet/driver.ttl").write_text((root / "vocab/fleet/driver.ttl").read_text().replace("operates", "drives"))
    assert do(editor, title="Drivers drive")["pull"]["number"] == 2
    branch = hub.pulls[1]["head"]["ref"]
    assert branch == hub.pulls[0]["head"]["ref"] + "-2" == "edit/ann-20261229000000-2"
    assert git(hub.remote, "log", "--first-parent", "--format=%s", branch).split("\n") == ["Drivers drive", "Vans carry parcels", "Start"]
    assert git(hub.remote, "diff", "--name-only", "main", branch) == "vocab/fleet/driver.ttl"


def test_going_on_from_the_accepted_version(here):
    editor, root, hub = here
    change(root)
    do(editor)
    with pytest.raises(EditError, match="no finished proposal"):
        do(editor, "goon")
    hub.merge()
    (root / "notes.txt").write_text("mine")
    assert do(editor, "goon") == {"refreshed": True}
    assert git(root, "branch", "--show-current") == "main" and git(root, "rev-parse", "HEAD") == git(hub.remote, "rev-parse", "main")
    assert "parcels" in (root / VAN).read_text() and (root / "notes.txt").read_text() == "mine"


def test_a_main_branch_with_versions_of_its_own_is_left_alone(here):
    editor, root, hub = here
    change(root)
    do(editor)
    hub.merge()
    branch = git(root, "branch", "--show-current")
    git(root, "switch", "-q", "main")
    git(root, "-c", "user.name=T", "-c", "user.email=t@example.org", "commit", "-q", "--allow-empty", "-m", "Mine")
    mine = git(root, "rev-parse", "main")
    git(root, "switch", "-q", branch)
    with pytest.raises(EditError, match="has versions that GitHub doesn't have"):
        do(editor, "goon")
    assert git(root, "rev-parse", "main") == mine and git(root, "branch", "--show-current") == branch


def test_only_what_the_person_saw_is_sent(here):
    editor, root, hub = here
    change(root)
    seen = editor.version()["seen"]
    change(root, "letters")
    with pytest.raises(EditError, match="Something changed since you looked") as e:
        editor.propose({"do": "propose", "seen": seen, "title": "Vans"})
    assert e.value.status == 409 and hub.pulls == [] and git(root, "branch", "--show-current") == "main"


def test_when_github_fails_halfway_the_same_button_tries_again(here):
    editor, root, hub = here
    change(root)
    away = hub.remote.with_name("away.git")
    seen = editor.version()["seen"]
    hub.remote.rename(away)
    with pytest.raises(EditError, match="saved as a version on this computer, but they are not all on GitHub yet"):
        editor.propose({"do": "propose", "seen": seen, "title": "Vans carry parcels", "body": "Why."})
    away.rename(hub.remote)
    now = editor.version()
    assert (now["earlier"], now["title"], now["body"], now["pull"]) == (["Vans carry parcels"], "Vans carry parcels", "Why.", None)
    assert do(editor)["pull"]["number"] == 1 and editor.version()["earlier_count"] == 0


def test_a_hook_that_refuses_leaves_everything_as_it_was(here):
    editor, root, hub = here
    hook = root / ".git/hooks/pre-commit"
    hook.parent.mkdir(exist_ok=True)
    hook.write_text("#!/bin/sh\necho 'No parcels today' >&2\nexit 1\n")
    hook.chmod(0o755)
    change(root)
    with pytest.raises(EditError, match="No parcels today"):
        do(editor)
    assert git(root, "branch", "--format=%(refname:short)") == "main" and hub.pulls == []
    assert [c["path"] for c in editor.changes()] == [VAN]


def test_a_new_module_takes_its_settings_along(here):
    editor, root, hub = here
    editor.add_module({"id": "ports", "title": "Ports", "aim": "vocabulary", "steward": "@ann"})
    assert set(editor.version()["also"]) == {"ontology.yaml", ".github/CODEOWNERS"}
    do(editor)
    sent = git(hub.remote, "diff", "--name-only", "main", hub.pulls[0]["head"]["ref"]).split("\n")
    assert {"ontology.yaml", ".github/CODEOWNERS"} < set(sent) and any(f.startswith("vocab/ports/") for f in sent)
    assert git(root, "status", "--porcelain") == ""


def test_versions_that_github_does_not_have_are_named(here):
    editor, root, hub = here
    git(root, "-c", "user.name=T", "-c", "user.email=t@example.org", "commit", "-q", "--allow-empty", "-m", "Tidy up")
    change(root)
    now = editor.version()
    assert now["earlier"] == ["Tidy up"] and now["earlier_count"] == 1 and now["fresh"]


def test_why_it_cannot_be_done_now(here, monkeypatch):
    editor, root, hub = here
    change(root)
    hub.down = True
    assert "can't be reached" in editor.version()["why"]
    hub.down, hub.status = False, 401
    now = editor.version()
    assert "any more" in now["why"] and now["help"] == "gh auth login"
    hub.status = 200
    monkeypatch.setattr("termloom.adapters.github_api.login", lambda cfg: None)
    now = editor.version()
    assert "no sign-in" in now["why"] and now["help"].startswith("gh auth login")
    with pytest.raises(EditError, match="no sign-in"):
        do(editor)
    (root / ".git/MERGE_HEAD").write_text(git(root, "rev-parse", "HEAD") + "\n")
    assert "halfway a merge" in editor.version()["why"]
    assert hub.pulls == [] and git(root, "branch", "--show-current") == "main"


def test_a_project_that_is_not_on_github_saves_a_version(here):
    editor, root, hub = here
    git(root, "remote", "remove", "origin")
    change(root)
    now = editor.version()
    assert now["kind"] == "version" and now["branch"] == "main"
    with pytest.raises(EditError, match="doesn't know your name"):
        do(editor, "save")
    git(root, "config", "user.name", "Ann")
    git(root, "config", "user.email", "ann@example.org")
    with pytest.raises(EditError, match="Give it a title"):
        do(editor, "save", title=" ")
    assert do(editor, "save")["branch"] == "main"
    assert git(root, "log", "--format=%s").split("\n") == ["Vans carry parcels", "Start"] and editor.changes() == []
    with pytest.raises(EditError, match="nothing to save"):
        do(editor, "save")


def test_a_project_without_git(config):
    now = LocalEditor(config).version()
    assert now["kind"] == "none" and "isn't kept in Git yet" in now["why"]
    git(config.root, "init", "-q", "-b", "main")
    assert "no first version" in LocalEditor(config).version()["why"]


def test_git_signs_in_with_the_same_account_and_the_token_stays_out_of_sight(config):
    api = GitHubAPI("https://api.example", "secret", "acme/test-vocab")
    env = versions._signed_in(config, api, "https://github.com/acme/test-vocab.git")
    assert "secret" not in "".join(v for k, v in env.items() if k != "TERMLOOM_GIT_TOKEN")
    r = versions._run(config.root, "credential", "fill", stdin="protocol=https\nhost=github.com\n\n", env=env)
    assert "username=x-access-token\npassword=secret" in r.stdout
    for other in ("git@github.com:acme/test-vocab.git", "https://github.com.evil.example/acme/x.git", "https://gitlab.com/acme/x.git"):
        assert versions._signed_in(config, api, other) == {}
    failed = subprocess.CompletedProcess([], 1, "", "fatal: unable to access 'https://ann:hunter2@github.com/x/'")
    assert "hunter2" not in versions.said(failed)


def test_a_fork_sends_to_itself_and_starts_from_the_original(here):
    editor, root, hub = here
    both = versions._remotes(root, editor.cfg)
    assert (both.send, both.base, both.owner) == ("origin", "origin", "acme")
    git(root, "remote", "rename", "origin", "upstream")
    git(root, "remote", "add", "origin", "git@github.com:ann/test-vocab.git")
    fork = versions._remotes(root, editor.cfg)
    assert (fork.send, fork.base, fork.owner) == ("origin", "upstream", "ann")


def test_a_project_in_a_folder_of_a_repository(project_dir, tmp_path_factory):
    """The repository begins one folder higher, and has other files."""
    top = tmp_path_factory.mktemp("repository")
    config = load_config(shutil.copytree(project_dir, top / "words"))
    git(top, "init", "-q", "-b", "main")
    git(top, "config", "user.name", "Ann")
    git(top, "config", "user.email", "ann@example.org")
    git(top, "add", "-A")
    git(top, "commit", "-q", "-m", "Start")
    editor = LocalEditor(config)
    change(config.root)
    editor.add_module({"id": "ports", "title": "Ports", "aim": "vocabulary"})
    (top / "budget.txt").write_text("mine")
    now = editor.version()
    assert now["kind"] == "version" and set(now["also"]) == {"ontology.yaml", ".github/CODEOWNERS"} and now["others"] == ["budget.txt"]
    do(editor, "save")
    assert git(top, "status", "--porcelain") == "?? budget.txt"
