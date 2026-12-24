"""The tutorial that termloom and varda share: its commands and files, as a reader would type them."""

import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from termloom import __version__

ROOT = Path(__file__).parents[1]
PAGE = ROOT / "docs/getting-started/with-data.md"
BLOCK = re.compile(r'(?:<!-- (?P<mark>[^\n]*) -->\n)?```(?P<lang>\w+)(?: title="(?P<file>[^"]+)")?[^\n]*\n(?P<body>.*?)```\n', re.DOTALL)


def follow(page: str, coffee: Path) -> str:
    """Do what the page says, in order; give what the commands said."""
    path = os.pathsep.join([str(Path(sys.executable).parent), os.environ["PATH"]])
    said = []
    for m in BLOCK.finditer(page):
        mark, body = m["mark"] or "", m["body"]
        if m["file"]:
            file = coffee / m["file"]
            file.parent.mkdir(parents=True, exist_ok=True)
            if mark.startswith("append: "):
                assert mark == f"append: {m['file']}"
                body = f"{file.read_text(encoding='utf-8').rstrip()}\n{body}"
            elif mark.startswith("replace: "):
                old = mark.removeprefix(f"replace: {m['file']}: ")
                text = file.read_text(encoding="utf-8")
                assert text.count(old) == 1, f"{old} isn't once in {m['file']}"
                body = text.replace(old, body.rstrip())
            file.write_text(body, encoding="utf-8")
        elif mark == "test":
            # The page's `mkdir coffee` and `cd coffee` are where we are already.
            script = "set -e\n" + re.sub(r"^(mkdir|cd) coffee\n", "", body, flags=re.MULTILINE)
            r = subprocess.run(["bash", "-c", script], cwd=coffee, env={**os.environ, "PATH": path}, capture_output=True,
                               text=True, encoding="utf-8")
            assert r.returncode == 0, f"{body}\n{r.stdout}{r.stderr}"
            said.append(r.stdout)
        elif m["lang"] == "text":  # what the page says the commands before it print
            for line in body.splitlines():
                if "rules (varda" not in line:  # it names a version
                    assert line in said[-1], f"The page shows {line!r}, but the command said:\n{said[-1]}"
    return "".join(said)


@pytest.mark.skipif(not shutil.which("varda"), reason="needs varda")
def test_the_shared_tutorial_works(tmp_path):
    coffee = tmp_path / "coffee"
    coffee.mkdir()
    follow(PAGE.read_text(encoding="utf-8"), coffee)
    subprocess.run(["varda", "-C", "mart", "site", "--out", "site"], cwd=coffee, check=True, capture_output=True)
    for term, table in (("roast-batch", "roast-batch"), ("roasting-machine", "machine")):
        page = (coffee / f"vocabulary/dist/site/c/{term}.html").read_text(encoding="utf-8")
        assert f'href="http://127.0.0.1:8766/tables/{table}.html' in page, f"{term} doesn't lead to its table"
        page = (coffee / f"site/tables/{table}.html").read_text(encoding="utf-8")
        assert f'href="http://127.0.0.1:8000/c/{term}.html' in page, f"{table} doesn't lead to its term"


def test_no_page_installs_from_github_after_the_release():
    """`<!-- until 0.15.0 -->` marks what a page says until that version is on PyPI."""
    def number(v: str) -> tuple[int, ...]:
        return tuple(int(x) for x in v.split(".")[:3])

    pages = [ROOT / "README.md", *(ROOT / "docs").rglob("*.md")]
    for page in pages:
        text = page.read_text(encoding="utf-8")
        for until in re.findall(r"^(?:<!-- |.*# )until (\d+\.\d+\.\d+)\b", text, flags=re.MULTILINE):
            assert number(until) > number(__version__), f"{page.name}: install termloom {until} from PyPI again"
