"""What every command does the same way (apps/conduct.py): examples, suggestions, --json, --dry-run and the exit codes."""

import argparse
import hashlib
import json
import shlex
import shutil
import subprocess
from pathlib import Path

import pytest

from termloom.adapters import github_api
from termloom.apps.about import ABOUT, READS, SERVES
from termloom.apps.cli import build_parser, main
from termloom.apps.completion import SCRIPTS, answers
from termloom.apps.conduct import CODES, leaves, read
from termloom.files.config import load_config

DEMO = Path(__file__).parents[1] / "examples/acme-logistics"
COMMANDS = dict(leaves(build_parser()))


@pytest.fixture
def demo(tmp_path):
    root = tmp_path / "work/demo"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    return root


def files(root: Path) -> dict:
    return {p.relative_to(root).as_posix(): hashlib.sha1(p.read_bytes()).hexdigest() for p in root.rglob("*") if p.is_file() and not {".git", ".termloom", "dist"} & set(p.parts)}


def run(root, capsys, *args) -> tuple[int, dict, str]:
    """With --json: the exit code, the result, and what was said to people."""
    capsys.readouterr()
    code = main(["-C", str(root), *args, "--json"])
    said = capsys.readouterr()
    return code, json.loads(said.out), said.err


# -- help -------------------------------------------------------------------------------------------------

def test_every_command_is_in_the_table_with_examples():
    assert set(COMMANDS) == set(ABOUT) and all(a.examples for a in ABOUT.values())


@pytest.mark.parametrize("name", ABOUT)
def test_the_examples_can_be_typed(name):
    for example in ABOUT[name].examples:
        words = shlex.split(example)
        words = words[len(words) - words[::-1].index("termloom"):]  # after the last `termloom`: `claude mcp add termloom -- termloom ...`
        assert read(build_parser(), words).called == name
    assert ABOUT[name].examples[0] in COMMANDS[name].format_help()


def test_help_as_a_word(capsys):
    for args in (["help", "add", "term"], ["add", "term", "--help"]):
        with pytest.raises(SystemExit) as done:
            main(args)
        assert done.value.code == 0 and "Euro pallet" in capsys.readouterr().out
    assert main(["sheet"]) == 2 and "export" in capsys.readouterr().out  # nothing was done
    assert main(["help", "fmt"]) == 2 and "there is no command 'fmt'" in capsys.readouterr().err


# -- typing mistakes --------------------------------------------------------------------------------------

@pytest.mark.parametrize("typed, said", [
    ("chek", "there is no command 'chek'. Did you mean check?"),
    ("sheet exprt", "there is no command 'exprt'. Did you mean export?"),
    ("add term Reefer --brooder Pallet", "there is no option --brooder. Did you mean --broader?"),
    ("add term Reefer --def x", "there is no option --def. Did you mean --definition?"),  # never guessed
    ("add term Reefer --synonym x", "there is no option --synonym. Did you mean --other-name?"),
    ("add term Reefer --colour=red", "there is no option --colour."),
    ("add term Euro pallet", "'pallet' is one word too many. Put a name of several words between quotes."),
    ("add term", "it also needs: name"),
    ("set Pallet --status aproved", "--status can't be 'aproved'. Did you mean approved?"),
    ("set Pallet --status zzz", "--status can't be 'zzz'. Choose from: draft, approved, deprecated, withdrawn."),
    ("check --format json", "--format can't be 'json'. For JSON, use --json."),
    ("check -C demo", "-C goes before the command: termloom -C FOLDER check"),
])
def test_a_typing_mistake_gets_a_suggestion(typed, said, capsys):
    assert main(typed.split()) == 2
    first, see = capsys.readouterr().err.strip().split("\n")
    assert first == f"Error: {said}" and see.endswith(" --help")


# -- --json -----------------------------------------------------------------------------------------------

def test_every_command_that_ends_has_json():
    assert {n for n, s in COMMANDS.items() if "--json" in s.format_help()} == {n for n, a in ABOUT.items() if a.does != SERVES}


READ = {"find": ["find", "pallet"], "show": ["show", "Pallet"], "guide": ["guide"], "guide --ai": ["guide", "--ai"], "explain": ["explain", "domain"],
        "external list": ["external", "list"], "ai gaps": ["ai", "gaps"], "check": ["check"], "data": ["data", "list"], "data requests": ["data", "requests"],
        "ai record": ["ai", "record", "list"], "github reviews": ["github", "reviews", "list"], "github owners": ["github", "owners", "--check"],
        "ci pages": ["ci", "pages", "url"], "convert to": ["convert", "to"], "completion": ["completion", "zsh"]}


@pytest.mark.parametrize("args", READ.values(), ids=READ)
def test_a_command_that_reads_gives_json_and_writes_nothing(demo, args, capsys):
    before = files(demo)
    code, result, said = run(demo, capsys, *args)
    assert files(demo) == before
    assert result.pop("ok") == (code == 0) and result and said
    assert main(["-C", str(demo), *args]) == code


def test_the_commands_that_read_are_all_tried():
    assert {n for n, a in ABOUT.items() if a.does == READS} - set(READ) == {"diff", "doctor"}  # below; they ask Git and GitHub


def test_the_json_of_a_change_names_the_files(demo, capsys):
    before = files(demo)
    dry = run(demo, capsys, "add", "term", "Half pallet", "--broader", "Pallet", "--dry-run")
    assert files(demo) == before
    done = run(demo, capsys, "add", "term", "Half pallet", "--broader", "Pallet")
    assert dry[0] == done[0] == 0 and dry[1].pop("dryRun") and not done[1].pop("dryRun")
    assert dry[1] == done[1] == {"ok": True, "iri": "https://example.org/acme/def/half-pallet",
                                 "files": {"added": ["vocab/shipping/half-pallet.ttl"], "changed": [], "removed": []}}
    for args in (["set", "Pallet", "--status", "draft"], ["rename", "half-pallet", "small-pallet"], ["check", "--only", "tidy", "--fix"]):
        dry, now = run(demo, capsys, *args, "--dry-run")[1], files(demo)
        done = run(demo, capsys, *args)[1]
        after = files(demo)
        assert dry["files"] == done["files"] == {"added": sorted(after.keys() - now.keys()), "changed": sorted(k for k in now.keys() & after.keys() if now[k] != after[k]),
                                                 "removed": sorted(now.keys() - after.keys())}, args


def test_the_json_of_a_mistake(demo, tmp_path, capsys):
    assert run(demo, capsys, "add", "term", "Pallet", "--module", "shipping")[1]["ok"] is False
    code, result, said = run(demo, capsys, "add", "term", "x", "--module", "nope")
    assert code == 2 and "nope" in result["error"] and result["error"] in said
    code, result, _ = run(demo, capsys, "add", "term", "x", "--brooder", "y")
    assert code == 2 and result == {"ok": False, "error": "there is no option --brooder. Did you mean --broader?"}
    code, result, _ = run(tmp_path, capsys, "check")
    assert code == 2 and "No ontology.yaml found" in result["error"]


# -- --dry-run --------------------------------------------------------------------------------------------

def test_a_dry_run_reads_what_lies_beside_the_project_and_its_history(demo, capsys):
    def git(*args):
        subprocess.run(["git", *args], cwd=demo.parent, check=True, capture_output=True)

    settings = demo / "ontology.yaml"
    settings.write_text(settings.read_text().split("\nversion:")[0] + "\nversion: \"1.0.0\"\n" if "\nversion:" in settings.read_text() else settings.read_text() + "\nversion: \"1.0.0\"\n")
    git("init", "-q")
    git("add", "-A")
    git("-c", "user.name=a", "-c", "user.email=a@example.org", "commit", "-qm", "x")
    git("tag", "v1.0.0")
    index, before = (demo.parent / ".git/index").read_bytes(), files(demo)
    code, result, _ = run(demo, capsys, "release", "prepare", "1.1.0", "--dry-run")
    assert code == 0 and result["previous"] == "1.0.0" and files(demo) == before
    pallet = demo / "vocab/shipping/pallet.ttl"
    pallet.write_text(pallet.read_text().replace("A flat", "A level"))
    assert [c["name"] for c in run(demo, capsys, "diff", "--base", "HEAD")[1]["changes"]] == ["Pallet"]
    before = files(demo)
    assert main(["-C", str(demo), "data", "pull", "--dry-run"]) in (0, 2) and files(demo) == before
    assert (demo.parent / ".git/index").read_bytes() == index


def test_a_dry_run_leaves_a_file_that_somebody_named_alone(demo, tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    before = files(demo)
    for args, said in ((["turtle", "-o", "x.ttl"], "Would write x.ttl\n"), (["protege", "-o", str(tmp_path / "p.ttl")], f"Would write {tmp_path / 'p.ttl'}\n"),
                       (["turtle", "-o", str(demo / "all.ttl")], "Would add all.ttl\n")):
        assert main(["-C", str(demo), "convert", "to", *args, "--dry-run"]) == 0
        assert capsys.readouterr().out == said + "Nothing was changed (--dry-run).\n"
        assert run(demo, capsys, "convert", "to", *args, "--dry-run")[1]["file"] == args[-1]
    assert files(demo) == before and [p.name for p in tmp_path.iterdir()] == ["work"]


def test_init_can_be_tried(tmp_path, capsys):
    args = ["init", str(tmp_path / "new"), "--title", "Trees", "--base-iri", "https://example.org/trees/"]
    assert main([*args, "--dry-run"]) == 0 and not (tmp_path / "new").exists()
    assert "Would write ontology.yaml" in capsys.readouterr().out
    assert main(args) == 0 and (tmp_path / "new/ontology.yaml").is_file()


class Asked:
    """GitHub, with one open issue; it counts what would change something."""

    def __init__(self):
        self.changes = []

    def __call__(self, method, url, headers, body):
        if method != "GET":
            self.changes.append((method, url))
        return 200, b"[]" if "?" in url or url.endswith("comments") else b"{}"


def test_a_dry_run_tells_github_nothing(demo, tmp_path, monkeypatch, capsys):
    github = Asked()
    monkeypatch.setenv("GITHUB_TOKEN", "t")
    monkeypatch.setattr(github_api.GitHubAPI.from_env.__func__, "__defaults__", (None, github))
    monkeypatch.setattr(github_api.GitHubAPI, "transport", github)
    monkeypatch.setattr(github_api.GitHubAPI.__init__, "__defaults__", (github, ()))
    (tmp_path / "body.md").write_text("Fine")
    comment = ["-C", str(demo), "ci", "comment", "12", "--marker", "checks", "--body-file", str(tmp_path / "body.md")]
    assert main([*comment, "--dry-run"]) == 0 and not github.changes
    assert "Would tell GitHub: POST issues/12/comments" in capsys.readouterr().out
    assert main(["-C", str(demo), "github", "reviews", "sync", "--dry-run"]) == 0 and not github.changes
    assert "Would tell GitHub: POST issues: Review: " in capsys.readouterr().out
    assert main(["-C", str(demo), "ci", "pages", "publish", str(tmp_path), "--method", "git", "--dry-run"]) == 0
    assert "Publish website, on the gh-pages branch" in capsys.readouterr().out
    assert github_api.rehearsal is None
    assert main(comment) == 0 and github.changes


# -- exit codes -------------------------------------------------------------------------------------------

def test_the_exit_codes(demo, tmp_path, monkeypatch, capsys):
    def code(*args):
        return main(["-C", str(demo), *args])

    assert list(CODES) == [0, 1, 2, 3]
    assert code("check") == 0 and code("find", "pallet") == 0
    # 1: it looked
    assert code("find", "zzzzqqq") == 1
    pallet = demo / "vocab/shipping/pallet.ttl"
    pallet.write_text(pallet.read_text().replace(" ;", "  ;", 1))
    assert code("check") == 1
    (tmp_path / "words.csv").write_text("label,broader\nReefer,Nothing at all\n")
    assert code("sheet", "import", str(tmp_path / "words.csv"), "--module", "shipping") == 1
    # 2: it couldn't start; the same for every command that is given a name that isn't there
    for args in (["show", "zzz"], ["set", "zzz", "--status", "draft"], ["rename", "zzz", "yyy"], ["add", "term", "x", "--broader", "zzz"], ["guide", "zzz"], ["explain", "zzz"],
                 ["sheet", "import", "nowhere.csv"], ["sheet", "fill", "zzz", "nowhere.csv"], ["external", "remove", "zzz"], ["source", "import", "nowhere.bib"],
                 ["data", "answer", "zzz", "pallet"], ["check", "--data", "nowhere.ttl"], ["diff", "--base", "zzz"]):
        assert code(*args) == 2, args
    # 3: GitHub or another website
    monkeypatch.setenv("GITHUB_REPOSITORY", "a/b")
    for name in ("GITHUB_TOKEN", "GH_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    (tmp_path / "body.md").write_text("Fine")
    assert code("ci", "comment", "12", "--marker", "x", "--body-file", str(tmp_path / "body.md")) == 3
    assert code("external", "add", "http://127.0.0.1:9/x.ttl", "--prefix", "x", "--namespace", "https://example.org/x/") == 3


# -- the Tab key ------------------------------------------------------------------------------------------

@pytest.mark.parametrize("typed, found", [
    ("che", ["check"]), ("sheet ", ["export", "fill", "import"]), ("help sheet e", ["export"]), ("add term x --bro", ["--broader"]),
    ("set Pallet --status a", ["approved"]), ("add term x --module w", ["warehousing"]), ("guide sh", ["shipping"]), ("show euro", ["euro-pallet"]),
    ("add term x --broader euro", ["euro-pallet"]), ("sheet import ", []), ("add term ", []),
])
def test_the_tab_key(typed, found, monkeypatch):
    monkeypatch.chdir(DEMO)
    assert answers(build_parser(), typed.split(" ")) == found


def test_the_shells_ask_termloom(tmp_path, capsys):
    assert main(["completion"]) == 0 and "completion" in capsys.readouterr().out
    for shell, script in SCRIPTS.items():
        assert "termloom __complete" in script
        if shutil.which(shell):
            (tmp_path / shell).write_text(script)
            subprocess.run([shell, "-n", str(tmp_path / shell)], check=True)
    if shutil.which("bash"):  # with several words: bash 3.2 has its own ideas about those
        (tmp_path / "termloom").write_text('#!/bin/sh\nprintf "%s\\n" "$#" "$4 $5"\n')
        (tmp_path / "termloom").chmod(0o755)
        lines = f'PATH="{tmp_path}:$PATH"; {SCRIPTS["bash"]}\nCOMP_WORDS=(termloom add term --broader euro); COMP_CWORD=4; _termloom; printf "%s|" "${{COMPREPLY[@]}}"'
        assert subprocess.run(["bash", "-c", lines], capture_output=True, text=True, check=True).stdout == "5|--broader euro|"
    assert main(["__complete", "expl"]) == 0 and capsys.readouterr().out == "explain\n"


def test_no_command_guesses_an_abbreviation():
    def all_of(parser):
        yield parser
        for a in parser._actions:
            if isinstance(a, argparse._SubParsersAction):
                for sub in a.choices.values():
                    yield from all_of(sub)

    assert not any(p.allow_abbrev for p in all_of(build_parser()))
    assert load_config(DEMO).modules
