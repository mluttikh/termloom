"""The documentation website has the last release at its normal address and the newest below /next/ (scripts/docs_site.py)."""

import importlib.util
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import docs_site  # noqa: E402

CONFIG = '''[project]
site_name = "t"
site_url = "https://e.org/t/"
docs_dir = "docs"
'''


def test_the_newest_release_is_chosen_by_number():
    assert docs_site.newest(["v0.9.0", "v0.26.0", "v0.100.0rc1", "v0.25.1", "vault"]) == "v0.26.0"
    assert docs_site.newest(["nightly"]) is None


@pytest.fixture
def repo(tmp_path):
    def git(*args):
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@e.org", "-c", "commit.gpgsign=false", *args],
                       cwd=tmp_path, check=True, capture_output=True)

    def write(name, text):
        (tmp_path / "docs" / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / "docs" / name).write_text(text, encoding="utf-8")

    git("init", "-b", "main")
    (tmp_path / "zensical.toml").write_text(CONFIG, encoding="utf-8")
    (tmp_path / ".gitignore").write_text("site/\nsite-next/\n.cache/\n", encoding="utf-8")
    write("index.md", "# Home\n\nThe pallet of old.\n")
    write("guide.md", "# Guide\n\nHow it was.\n")
    git("add", "-A")
    git("commit", "-m", "one")
    return tmp_path, git, write


needs_zensical = pytest.mark.skipif(importlib.util.find_spec("zensical") is None, reason="needs `uv sync --group docs`")


@needs_zensical
def test_the_release_is_at_the_normal_address_and_the_newest_below_next(repo, capsys):
    root, git, write = repo
    git("tag", "v0.26.0")
    write("index.md", "# Home\n\nThe crate of tomorrow.\n")
    write("new.md", "# New\n\nOnly in the next version.\n")
    assert docs_site.main([], root) == 0

    def page(name):
        return (root / "site" / name).read_text(encoding="utf-8")

    assert "pallet of old" in page("index.html") and "next version of termloom" not in page("index.html")
    assert not (root / "site/new").exists()
    later = page("next/index.html")
    assert "crate of tomorrow" in later and 'content="noindex"' in later and "https://e.org/t/next/" in later
    assert '<a href="../">The same page for termloom 0.26.0</a>' in later
    assert '<a href="../../guide/">The same page for termloom 0.26.0</a>' in page("next/guide/index.html")
    assert '<a href="../../">The documentation of termloom 0.26.0</a>' in page("next/new/index.html")
    assert "0.26.0" in capsys.readouterr().out
    assert not (root / "zensical-next.toml").exists() and not (root / "site-next").exists()
    assert len(subprocess.run(["git", "worktree", "list"], cwd=root, capture_output=True, text=True).stdout.splitlines()) == 1

    # A correction of the release, on a branch of its own.
    git("stash", "-u")
    git("switch", "-c", "docs-0.26.0", "v0.26.0")
    write("index.md", "# Home\n\nThe pallet, corrected.\n")
    git("commit", "-am", "two")
    git("switch", "main")
    assert docs_site.main(["--release", "v0.26.0"], root) == 0
    assert "pallet, corrected" in page("index.html")


@needs_zensical
def test_until_the_first_release_with_it_the_newest_stays_at_the_normal_address(repo):
    root, git, write = repo
    git("tag", "v0.25.1")
    write("index.md", "# Home\n\nThe crate of tomorrow.\n")
    assert docs_site.main([], root) == 0
    assert "crate of tomorrow" in (root / "site/index.html").read_text(encoding="utf-8")
    assert not (root / "site/next").exists()
