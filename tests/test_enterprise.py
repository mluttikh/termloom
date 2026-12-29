"""termloom on company GitHub: Enterprise Cloud (also with data residency) and Enterprise Server."""

import re

import pytest
import yaml

from termloom.apps.cli import main
from termloom.apps.github_setup import set_site_url
from termloom.apps.scaffold import init_project
from termloom.changes.authoring import add_module_to_config, import_csv
from termloom.files.config import ConfigError, load_config, public_url
from termloom.files.project import load_project
from termloom.publishing.site import SiteBuilder

CSV = "id,module,label,definition\ntruck,fleet,Truck,A large motor vehicle for goods.\n"


@pytest.fixture(params=[("github.example.com", "https://github.example.com/api/v3"),
                        ("octocorp.ghe.com", "https://api.octocorp.ghe.com")])
def company(request, tmp_path_factory):
    host, api = request.param
    root = tmp_path_factory.mktemp("company")
    init_project(root, title="Company Vocabulary", base_iri="https://data.example.com/def/", prefix="ex",
                 repo="data-office/vocabulary", host=host, parts=["feedback-bot"])
    add_module_to_config(load_config(root), "fleet", "Fleet", "vocabulary", "@steward")
    (root / "g.csv").write_text(CSV)
    import_csv(load_config(root), root / "g.csv")
    return root, host, api


def test_every_address_uses_the_company_server(company, tmp_path):
    root, host, api = company
    cfg = load_config(root)
    assert cfg.github.hostname == host and cfg.github.api_url == api
    out = tmp_path / "site"
    SiteBuilder(load_project(cfg), out).build()
    page = (out / "c" / "truck.html").read_text()
    assert f"https://{host}/data-office/vocabulary/issues/new?template=" in page
    assert f"https://{host}/data-office/vocabulary/blob/main/vocab/fleet/truck.ttl" in page
    assert "https://github.com/" not in page
    toml = (root / "feedback-bot" / "wrangler.toml").read_text()
    assert f'GITHUB_API_URL = "{api}"' in toml
    assert 'ALLOWED_ORIGINS = ""' in toml  # unknown until the site exists


def test_site_address_is_not_guessed_off_github_com(company, capsys, monkeypatch):
    root, _, _ = company
    monkeypatch.delenv("GITHUB_TOKEN", raising=False)
    assert public_url(load_config(root)) == ""
    assert main(["-C", str(root), "ci", "pages", "url"]) == 2
    assert "termloom github setup" in capsys.readouterr().err


def test_setup_stores_the_real_site_address(company):
    root, _, _ = company
    assert set_site_url(load_config(root), "https://pages.github.example.com/data-office/vocabulary/")
    text = (root / "ontology.yaml").read_text()
    assert 'url: "https://pages.github.example.com/data-office/vocabulary/"   # address' in text  # comment kept
    cfg = load_config(root)
    assert public_url(cfg) == "https://pages.github.example.com/data-office/vocabulary/"
    assert cfg.site_publishing == "branch"


def test_publishing_mode_is_checked(company, capsys):
    root, _, _ = company
    path = root / "ontology.yaml"
    path.write_text(path.read_text().replace("publishing: branch", "publishing: actions"))
    assert main(["-C", str(root), "ci", "pages", "mode"]) == 0
    assert capsys.readouterr().out.strip() == "actions"
    path.write_text(path.read_text().replace("publishing: actions", "publishing: ftp"))
    with pytest.raises(ConfigError):
        load_config(root)


def test_workflows_suit_locked_down_runners(company):
    root, _, _ = company
    for wf in (root / ".github" / "workflows").glob("*.yml"):
        text = wf.read_text()
        data = yaml.safe_load(text)
        assert not re.search(r"(?m)^\s+(run: )?gh ", text), f"{wf.name} needs the GitHub CLI"
        assert "api.github.com" not in text
        assert data["env"]["TERMLOOM_SPEC"].startswith("${{ vars.TERMLOOM_SPEC ||")
        for job in data["jobs"].values():
            assert "vars.TERMLOOM_RUNS_ON" in job["runs-on"]
            for step in job["steps"]:
                uses = step.get("uses", "")
                assert not uses or uses.startswith("actions/"), f"{wf.name}: only GitHub's own actions"
