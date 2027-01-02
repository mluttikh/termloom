"""The documentation's reference pages are generated from the code; keep the sources complete."""

import re
import subprocess
import sys
from pathlib import Path

from termloom.files import config
from termloom.services import validate

ROOT = Path(__file__).parents[1]


def test_every_rule_validate_can_report_is_described():
    import json

    source = "".join((ROOT / "src/termloom" / f).read_text() for f in ("services/validate.py", "model/pipeline.py", "apps/commands/checks.py"))
    python = set(re.findall(r'(?:add\(\s*(?:"(?:error|warning|info)"|severity),\s*|Issue\([A-Z_ ]+(?:if[^,]+)?,\s*)"([a-z-]+)"', source))
    checks = (ROOT / "src/termloom/editor/checks.js").read_text()
    engine = set(re.findall(r'(?:add\((?:[^,"]+ \? )?(?:ERROR|WARNING|INFO)(?: : INFO)?, |rule: )"([a-z-]+)"', checks))
    writing = (ROOT / "src/termloom/editor/writing.js").read_text()  # writingChecks reports what these say
    engine |= set(re.findall(r'say\("([a-z-]+)", (?:ERROR|WARNING|INFO)', writing))
    relationships = (ROOT / "src/termloom/editor/relationships.js").read_text()  # joinChecks reports what these say
    engine |= set(re.findall(r'rule: "([a-z-]+)"', relationships))
    articles = (ROOT / "src/termloom/editor/articles.js").read_text()  # run by articles.py for validate
    python |= set(re.findall(r'(?:say\((?:ERROR|WARNING|INFO), |severity: (?:ERROR|WARNING|INFO), rule: )"([a-z-]+)"', articles))
    sources = (ROOT / "src/termloom/editor/sourcechecks.js").read_text()  # run by validate.py
    python |= set(re.findall(r'say\("([a-z-]+)", ', sources))
    assert python and engine, "found no rules"
    assert python | engine == set(validate.RULES), ((python | engine) ^ set(validate.RULES))
    catalogue = json.loads(validate.RULES_FILE.read_text())
    assert {k for k, v in catalogue.items() if v["where"] == "engine"} == engine
    assert {k for k, v in catalogue.items() if v["where"] == "python"} == python - engine


def test_every_setting_load_config_reads_is_described():
    import inspect

    source = inspect.getsource(config.load_config)
    scopes = {"raw": "", "m": "modules[].", "gh": "github.", "site": "site.", "fb": "feedback.", "onto": "ontology.",
              "e": "external[].", "d": "data[].", "lk": "lookups.", "ai": "ai.", "ind": "individuals.", "rv": "review.", "ed": "editor."}
    used = {scopes[v] + k for v, k in re.findall(r'\b(raw|m|gh|site|fb|onto|e|d|lk|ai|ind|rv|ed)(?:\.get\(|\[)"([a-z_]+)"', source)}
    used -= {"github", "site", "feedback", "modules", "ontology", "external", "data", "lookups", "ai", "individuals", "review", "editor",
             "readiness", "articles"}
    used |= {"readiness.ai." + k for k in re.findall(r'\braw\.get\("([a-z_]+)"', inspect.getsource(config._ai_readiness))}
    used |= {"articles." + k for k in re.findall(r'\braw\.get\("([a-z_]+)"', inspect.getsource(config._articles))}
    used -= {"license", "sources", "creators", "contributors", "publisher"}
    used |= {f"{where}.{k}" for where in ("creators[]", "contributors[]", "publisher") for k in ("name", "url")}
    used |= {"license.title", "sources[].title"}
    used |= {f"{where}.{k}" for where in ("license", "sources[]")
             for k in re.findall(r'\braw(?:\.get\(|\[)"([a-z_]+)"', inspect.getsource(config._credit))}
    documented = {k for k, _, _ in config.SETTINGS}
    assert used == documented, (used ^ documented)


def test_generated_reference_is_current():
    r = subprocess.run([sys.executable, str(ROOT / "scripts/docs.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr


def test_diff_outside_git_says_what_to_do(tmp_path, capsys):
    from termloom.apps.cli import main

    assert main(["init", str(tmp_path / "p"), "--title", "T", "--base-iri", "https://e.org/", "--prefix", "e"]) == 0
    assert main(["-C", str(tmp_path / "p"), "diff", "--base", "HEAD"]) == 2
    assert "isn't in a Git repository" in capsys.readouterr().err


def _tested_blocks(page: Path):
    """The ```bash blocks marked <!-- test --> (must succeed) or <!-- test: fails --> (must fail)."""
    text = page.read_text(encoding="utf-8")
    return [(mark == ": fails", body) for mark, body in
            re.findall(r"<!-- test(: fails)? -->\n```bash\n(.*?)```", text, flags=re.DOTALL)]


def test_tutorial_commands_work(tmp_path):
    """Parts 1 and 2, then part 5 with its files and what it says the commands print, then the guide that goes on with it."""
    from test_shared_tutorial import follow

    tutorial = ROOT / "docs/getting-started/tutorial"
    _run_pages(tmp_path, sorted(tutorial.glob("[12]-*.md")))
    assert (tmp_path / "roastery/dist/site/index.html").exists()
    follow((tutorial / "5-ontology.md").read_text(encoding="utf-8"), tmp_path / "roastery")
    _run_pages(tmp_path / "roastery", [ROOT / "docs/guides/engineers" / f for f in ("ontology.md", "ontology-rules.md")])


def _run_pages(folder: Path, pages: list[Path]) -> None:
    import os

    script = ["set -e"]
    for page in pages:
        blocks = _tested_blocks(page)
        assert blocks, f"{page.name} has no tested commands"
        for fails, body in blocks:
            if fails:
                script.append(f"if ( {body.strip()} ); then echo 'expected this to fail: {body.splitlines()[0]}'; exit 1; fi")
            else:
                script.append(body)
    env = {**os.environ, "PATH": f"{Path(sys.executable).parent}{os.pathsep}{os.environ['PATH']}"}
    r = subprocess.run(["bash", "-c", "\n".join(script)], cwd=folder, env=env, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr


def test_the_tutorial_starts_with_vardas_commands():
    """Install, init, cd, check, serve: varda's tests ask the same of its own tutorial."""
    text = (ROOT / "docs/getting-started/tutorial/1-create.md").read_text(encoding="utf-8")
    blocks = "".join(re.findall(r"```bash\n(.*?)```", text, flags=re.DOTALL)).replace("\\\n", " ")
    words = [line.replace("termloom", "TOOL").split()[:2] for line in blocks.splitlines()[:5]]
    assert [w[0] if w[0] == "cd" else " ".join(w) for w in words] == ["uv tool", "TOOL init", "cd", "TOOL check", "TOOL serve"]


def test_no_package_file_is_gitignored():
    """The package build leaves out gitignored files; a broad pattern (like site/) once dropped the templates."""
    files = [str(p.relative_to(ROOT)) for p in (ROOT / "src/termloom").rglob("*")
             if p.is_file() and "__pycache__" not in p.parts and "node_modules" not in p.parts]
    r = subprocess.run(["git", "check-ignore", "--no-index", "--stdin"], cwd=ROOT, input="\n".join(files),
                       capture_output=True, text=True)
    assert r.stdout.strip() == "", f"gitignored, so missing from the package:\n{r.stdout}"


def test_the_words_of_varda_work_too(tmp_path, capsys, monkeypatch):
    """`check` is there too, `--no-open` is `--no-browser`, and a port in use is said."""
    import socket

    from termloom.apps.cli import build_parser, main

    parser = build_parser()
    assert parser.parse_args(["edit", "--no-open"]).no_browser
    assert main(["init", str(tmp_path / "p"), "--title", "T", "--base-iri", "https://e.org/", "--prefix", "e"]) == 0
    assert main(["-C", str(tmp_path / "p"), "check"]) == 0
    with socket.create_server(("127.0.0.1", 0)) as taken:
        port = str(taken.getsockname()[1])
        monkeypatch.setattr("termloom.apps.editing.Server.allow_reuse_address", False)
        assert main(["-C", str(tmp_path / "p"), "serve", "--no-open", "--port", port]) == 2
    assert "Try --port" in capsys.readouterr().err


def test_every_guide_is_in_the_menu_and_the_overview():
    menu = (ROOT / "zensical.toml").read_text(encoding="utf-8")
    overview = (ROOT / "docs/guides/index.md").read_text(encoding="utf-8")
    for page in (ROOT / "docs/guides").rglob("*.md"):
        name = page.relative_to(ROOT / "docs/guides").as_posix()
        assert f'"guides/{name}"' in menu, f"{name} isn't in the menu of zensical.toml"
        assert name == "index.md" or f"({name}" in overview, f"{name} isn't in docs/guides/index.md"
        assert name == "index.md" or re.search(
            r"\n\n\*(For|This page is for) [^*]+\*\n\n", page.read_text(encoding="utf-8")[:600]), f"{name} doesn't say who it is for at its top"


def test_what_moved_leads_to_the_new_place():
    import tomllib
    from posixpath import normpath

    def heads(page):
        text = re.sub(r"^```[\s\S]*?^```", "", (ROOT / "docs" / page).read_text(encoding="utf-8"), flags=re.MULTILINE)
        found = re.findall(r"^#{2,4} (.+?)(?: \{ #([\w-]+) \})?$", text, re.MULTILINE)
        return {own or re.sub(r"\s+", "-", re.sub(r"[^\w\s-]", "", name.strip().lower())) for name, own in found}

    moved = tomllib.loads((ROOT / "zensical.toml").read_text(encoding="utf-8"))["project"]["plugins"]["redirects"]["redirect_maps"]
    for old, new in moved.items():
        page, _, head = old.partition("#")
        to, _, there = new.partition("#")
        assert not there or there in heads(to), f"{new}: no such heading"
        if (ROOT / "docs" / page).exists():
            assert head and head not in heads(page), f"{old} is still there, so it can't lead away"
    # Our own links go to the new place at once.
    for file in (ROOT / "docs").rglob("*.md"):
        for link in re.findall(r"\]\(([^)\s:]+\.md(?:#[\w-]+)?)\)", file.read_text(encoding="utf-8")):
            page, _, head = link.partition("#")
            full = normpath((file.relative_to(ROOT / "docs").parent / page).as_posix()) + (f"#{head}" if head else "")
            assert full not in moved, f"{file.name} links to {full}, which is now {moved.get(full)}"


# Guides that may be longer than LONGEST words, each with the reason.
LONGEST, LONGER = 1500, {}


def test_no_guide_is_too_long():
    """Nobody reads a long guide from start to end: split it by task, or move what people look up to the reference."""
    long = {}
    for page in (ROOT / "docs/guides").rglob("*.md"):
        name = page.relative_to(ROOT / "docs/guides").as_posix()
        n = len(page.read_text(encoding="utf-8").split())
        if n > LONGEST and name not in LONGER:
            long[name] = n
        assert n > LONGEST or name not in LONGER, f"{name} is short enough now: take it out of LONGER"
    assert not long, f"More than {LONGEST} words: {long}"
