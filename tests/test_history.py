import subprocess

from termloom.files.history import contributors, file_history, project_history


def git(root, *args, author="Ann <ann@example.org>"):
    name, email = author.split(" <")
    env = {"GIT_AUTHOR_NAME": name, "GIT_AUTHOR_EMAIL": email.rstrip(">"), "GIT_COMMITTER_NAME": name,
           "GIT_COMMITTER_EMAIL": email.rstrip(">"), "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
           "HOME": str(root)}
    subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, env=env)


def test_history_follows_files_and_lists_people(tmp_path):
    root = tmp_path / "repo"
    (root / "project" / "vocab").mkdir(parents=True)
    git(root, "init", "-q", "-b", "main")
    (root / "project" / "vocab" / "a.ttl").write_text("a\n")
    git(root, "add", ".")
    git(root, "commit", "-qm", "Add a")
    (root / "project" / "vocab" / "a.ttl").write_text("a2\n")
    git(root, "commit", "-qam", "Change a\n\nCo-authored-by: Bea <bea@example.org>\n"
        "Co-authored-by: helper[bot] <1+helper[bot]@users.noreply.github.com>", author="Cas <cas@example.org>")
    git(root, "mv", "project/vocab/a.ttl", "project/vocab/b.ttl")
    git(root, "commit", "-qm", "Rename", author="github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>")

    project = root / "project"
    h = project_history(project, ["vocab"])
    assert list(h) == ["vocab/b.ttl"]
    assert [c.message for c in h["vocab/b.ttl"]] == ["Rename", "Change a", "Add a"]
    assert h["vocab/b.ttl"][1].co_authors == ["Bea"]
    assert h["vocab/b.ttl"][0].author == ""  # a bot
    assert contributors(h["vocab/b.ttl"]) == ["Ann", "Bea", "Cas"]
    assert [c.message for c in file_history(project, "vocab/b.ttl")] == ["Rename", "Change a", "Add a"]


def test_no_git_no_history(tmp_path):
    assert project_history(tmp_path, ["vocab"]) == {}
    assert file_history(tmp_path, "vocab/a.ttl") == []
