import subprocess
from pathlib import Path

import pytest

from termloom import PACKAGE
from termloom.files.config import public_url
from termloom.publishing import pages
from termloom.publishing.pages import PagesError, update_pages


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True).stdout


def files_on_pages(remote: Path) -> set[str]:
    return set(git(remote, "ls-tree", "-r", "--name-only", "gh-pages").split())


def site(tmp_path: Path, name: str, **files) -> Path:
    d = tmp_path / name
    for rel, text in files.items():
        f = d / rel.replace("__", "/")
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text)
    return d


@pytest.fixture
def work(tmp_path_factory) -> Path:
    """Scratch space outside the project (project_dir lives in tmp_path)."""
    return tmp_path_factory.mktemp("work")


@pytest.fixture
def repo(project_dir, work):
    remote = work / "remote.git"
    git(work, "init", "-q", "--bare", "-b", "main", str(remote))
    git(project_dir, "init", "-q", "-b", "main")
    git(project_dir, "add", "-A")
    git(project_dir, "-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-qm", "init")
    git(project_dir, "remote", "add", "origin", str(remote))
    git(project_dir, "push", "-q", "origin", "main")
    return project_dir, remote


def test_official_site_and_previews_do_not_overwrite_each_other(repo, work):
    root, remote = repo
    assert update_pages(root, site(work, "a", **{"index.html": "A", "old.html": "old"}))
    assert files_on_pages(remote) == {".nojekyll", "index.html", "old.html"}

    assert update_pages(root, site(work, "p", **{"index.html": "P", "c__x.html": "x"}), "preview/pr-3")
    assert update_pages(root, site(work, "b", **{"index.html": "B"}))
    assert files_on_pages(remote) == {".nojekyll", "index.html", "preview/pr-3/index.html", "preview/pr-3/c/x.html"}
    assert git(remote, "show", "gh-pages:index.html") == "B"
    assert not update_pages(root, site(work, "b2", **{"index.html": "B"}))  # nothing changed

    assert update_pages(root, None, "preview/pr-3")
    assert files_on_pages(remote) == {".nojekyll", "index.html"}
    assert git(remote, "rev-list", "--count", "gh-pages").strip() == "1"  # no history kept


def test_repository_itself_is_untouched(repo, work):
    root, _ = repo
    (root / "staged.txt").write_text("work in progress")
    git(root, "add", "staged.txt")
    before = git(root, "status", "--porcelain")
    update_pages(root, site(work, "a", **{"index.html": "A"}))
    assert git(root, "status", "--porcelain") == before
    assert git(root, "branch", "--show-current").strip() == "main"


def test_refuses_to_remove_everything(repo):
    root, _ = repo
    for path in ("", "preview", "/preview/"):
        with pytest.raises(PagesError):
            update_pages(root, None, path)


def test_retries_when_another_publish_won_the_race(repo, work, monkeypatch):
    root, remote = repo
    update_pages(root, site(work, "a", **{"index.html": "A"}))
    real = pages._remote_head
    calls = []

    def stale_once(repo_, remote_):
        calls.append(1)
        if len(calls) == 1:  # someone else publishes right after we looked
            update_pages(root, site(work, "other", **{"index.html": "other"}), "preview/pr-9")
            return "0" * 40  # what we saw is no longer the branch's state
        return real(repo_, remote_)

    monkeypatch.setattr(pages, "_remote_head", stale_once)
    assert update_pages(root, site(work, "p", **{"index.html": "P"}), "preview/pr-3")
    assert len(calls) >= 2
    monkeypatch.setattr(pages, "_remote_head", real)
    assert {"preview/pr-9/index.html", "preview/pr-3/index.html"} <= files_on_pages(remote)


def test_public_url(config):
    assert public_url(config) == "https://acme.github.io/test-vocab/"
    config.site_url = "https://vocab.example.com"
    assert public_url(config) == "https://vocab.example.com/"


def test_an_older_build_never_replaces_a_newer_website():
    """One run at a time, and each builds the branch as it is then: also a run that is started again."""
    import yaml

    text = (PACKAGE / "templates/project/_github/workflows/publish-site.yml").read_text()
    wf = yaml.safe_load(text)
    assert wf["concurrency"] == {"group": "publish-site"}  # the one that runs is finished; of those that wait, the newest
    checkout = wf["jobs"]["publish"]["steps"][0]
    assert checkout["uses"].startswith("actions/checkout") and checkout["with"]["ref"] == "${{ github.ref }}"
