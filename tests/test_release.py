import json
import subprocess

import pytest
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import OWL

from termloom.apps.cli import main
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.publishing import release


def git(root, *args):
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.org", *args], cwd=root, check=True,
                   capture_output=True)


@pytest.fixture
def repo(project_dir):
    git(project_dir, "init", "-q", "-b", "main")
    git(project_dir, "add", "-A")
    git(project_dir, "commit", "-q", "-m", "start")
    return project_dir


def test_first_release_then_notes_in_sentences(repo, capsys):
    assert main(["-C", str(repo), "release", "prepare", "1.0.0"]) == 0
    out = capsys.readouterr().out
    assert "The first release: 4 terms, in the modules *Fleet*." in out
    cfg = load_config(repo)
    assert cfg.version == "1.0.0"
    assert "# The version of the last release" in (repo / "ontology.yaml").read_text()
    assert release.section(cfg, "1.0.0").startswith("The first release")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "Release 1.0.0")
    git(repo, "tag", "v1.0.0")

    van = repo / "vocab/fleet/van.ttl"
    van.write_text(van.read_text().replace("A small motor vehicle for transporting goods.",
                                           "A small motor vehicle for goods and tools.")
                   .replace("admsstatus:UnderDevelopment", "admsstatus:Completed"))
    (repo / "vocab/fleet/driver.ttl").unlink()
    truck = repo / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text().replace('"lorry"@en', '"lorry"@en, "HGV"@en'))
    done = release.prepare(load_config(repo), "1.1")
    assert done.previous == "1.0.0" and done.tag == "v1.1"
    text = done.notes
    assert text.startswith("3 changes since 1.0.0: 0 new, 2 changed, 1 removed.")
    assert ("**Van** (`t:van`): the definition changed from \"A small motor vehicle for transporting goods.\" (en) to "
            "\"A small motor vehicle for goods and tools.\" (en); is now approved (was draft).") in text
    assert "**Truck** (`t:truck`): added the other name \"HGV\" (en)." in text
    assert "- The term **Driver** (`t:driver`) was removed." in text
    changelog = (repo / "CHANGELOG.md").read_text()
    assert changelog.index("## 1.1 (") < changelog.index("## 1.0.0 (")  # newest first
    assert release.section(load_config(repo), "1.0.0").startswith("The first release")


def test_versions_are_checked(repo):
    cfg = load_config(repo)
    with pytest.raises(release.ReleaseError, match="isn't a version number"):
        release.prepare(cfg, "next")
    release.prepare(cfg, "2.0.0")
    with pytest.raises(release.ReleaseError, match="lower than the current version"):
        release.prepare(load_config(repo), "1.5.0")
    with pytest.raises(release.ReleaseError, match="has no tag v2.0.0"):  # never compared with the wrong base
        release.prepare(load_config(repo), "2.1.0")


def test_release_files_carry_the_version(repo, tmp_path):
    release.prepare(load_config(repo), "1.0.0")
    assert main(["-C", str(repo), "release", "files", "--out", str(tmp_path / "rel")]) == 0
    names = sorted(p.name for p in (tmp_path / "rel").iterdir())
    assert names == ["t-1.0.0-digest.json", "t-1.0.0-shapes.ttl", "t-1.0.0.csv", "t-1.0.0.jsonld", "t-1.0.0.ttl"]
    assert json.loads((tmp_path / "rel/t-1.0.0-digest.json").read_text())["ontology"]["version"] == "1.0.0"
    g = Graph().parse(tmp_path / "rel/t-1.0.0.ttl")
    assert (URIRef("https://example.org/test/fleet"), OWL.versionInfo, Literal("1.0.0")) in g
    assert (tmp_path / "release-notes.md").read_text().startswith("The first release")


def test_the_ontology_header_has_the_version(config):
    from termloom.model.ontology import header

    config.version = "2.1.0"
    g = header(config)
    onto = URIRef(config.ontology_iri)
    assert (onto, OWL.versionInfo, Literal("2.1.0")) in g
    assert (onto, OWL.versionIRI, URIRef(config.ontology_iri + "/2.1.0")) in g


def test_publish_creates_the_release_once(repo, tmp_path):
    from termloom.adapters.github_api import GitHubAPI

    release.prepare(load_config(repo), "1.0.0")
    cfg = load_config(repo)
    files = release.write_files(load_project(cfg), tmp_path / "rel")
    calls = []

    def transport(method, url, headers, body):
        calls.append((method, url, headers.get("Content-Type"), body))
        if method == "GET":
            return (200, b'{"id": 1}') if len(calls) > 4 else (404, b'{"message": "Not Found"}')
        if url.endswith("/releases"):
            return 201, b'{"html_url": "https://github.com/acme/test-vocab/releases/tag/v1.0.0", ' \
                        b'"upload_url": "https://uploads.github.com/repos/acme/test-vocab/releases/1/assets{?name,label}"}'
        return 201, b"{}"

    api = GitHubAPI("https://api.github.com", "token", "acme/test-vocab", transport)
    made = release.publish(cfg, api, files, "The first release.", "abc123")
    assert made["html_url"].endswith("/v1.0.0")
    import json

    created = json.loads(calls[1][3])
    assert created == {"tag_name": "v1.0.0", "name": "Test Vocabulary 1.0.0", "body": "The first release.",
                       "target_commitish": "abc123"}
    uploads = [(u, t) for m, u, t, _ in calls[2:]]
    assert ("https://uploads.github.com/repos/acme/test-vocab/releases/1/assets?name=t-1.0.0.ttl", "text/turtle") in uploads
    assert ("https://uploads.github.com/repos/acme/test-vocab/releases/1/assets?name=t-1.0.0-digest.json", "application/json") in uploads
    assert len(uploads) == len(files) == 5
    assert release.publish(cfg, api, files, "", "") is None  # released already: nothing to do


def test_package_version_is_the_same_everywhere():
    import tomllib
    from pathlib import Path

    import termloom

    root = Path(__file__).parent.parent
    assert tomllib.loads((root / "pyproject.toml").read_text())["project"]["version"] == termloom.__version__
