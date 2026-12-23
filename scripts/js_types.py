"""Types in the editor's JavaScript: TypeScript reads the plain .js files (jsconfig.json), and nothing is compiled.

    python scripts/js_types.py            # fail when there is a report that js-types.json doesn't have
    python scripts/js_types.py --list     # every report, with its line
    python scripts/js_types.py --update   # after solving some: write js-types.json

js-types.json has the reports there were when the check began, counted per file and kind, not per line, so moving
code changes nothing. Most come from a parameter's default value: TypeScript takes `{ lang = "" } = {}` to be
everything the function accepts. A comment above it says what it takes: `/** @param {{lang?: string, name?: any}} o */`.
The number only goes down: solve a new report rather than add it. Needs Node.js (npx).
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KNOWN = ROOT / "scripts" / "js-types.json"
TYPESCRIPT = "typescript@5.9.3"
EDITOR = "src/termloom/editor/"
VENDORED = {"katex.js", "markdownit.js", "mdfootnote.js"}  # others' code, read because the editor imports it
REPORT = re.compile(r"^(?P<file>[^(\s][^(]*)\((?P<line>\d+),\d+\): error (?P<code>TS\d+): (?P<text>.*)$")


def reports(output: str) -> list[tuple[str, str, str]]:
    """(file, kind, the line as TypeScript says it) of every report in our own files. The kind is the error's code and
    the property it is about; not the whole text, which has the types and changes with them."""
    out = []
    for line in output.splitlines():
        m = REPORT.match(line)
        if not m:
            if line.startswith("error TS"):  # about the settings, not a file: nothing was checked
                sys.exit(line)
            continue
        name = m["file"].removeprefix(EDITOR)
        if name not in VENDORED:
            prop = re.match(r"Property '([^']+)'", m["text"])
            out.append((name, m["code"] + (f" {prop[1]}" if prop else ""), line))
    return out


def compare(found: list[tuple[str, str, str]], known: dict[str, dict[str, int]]) -> tuple[list[str], int]:
    """(the lines of each file and kind there are more of than `known` has, how many of the known ones are gone)."""
    now = Counter((f, kind) for f, kind, _ in found)
    before = Counter({(f, kind): n for f, kinds in known.items() for kind, n in kinds.items()})
    more = now - before
    return [line for f, kind, line in found if (f, kind) in more], (before - now).total()


def grouped(found: list[tuple[str, str, str]]) -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {}
    for (f, kind), n in sorted(Counter((f, kind) for f, kind, _ in found).items()):
        out.setdefault(f, {})[kind] = n
    return out


def run() -> str:
    npx = shutil.which("npx")
    if not npx:
        sys.exit("This check needs Node.js (npx).")
    r = subprocess.run([npx, "--yes", "-p", TYPESCRIPT, "tsc", "-p", "jsconfig.json", "--pretty", "false"], cwd=ROOT, capture_output=True, text=True)
    if r.returncode and "error TS" not in r.stdout:  # npx failed: no reports is not good news
        sys.exit(f"TypeScript did not run: {r.stderr.strip() or r.stdout.strip()}")
    return r.stdout


def main() -> int:
    ap = argparse.ArgumentParser(description="Types in the editor's JavaScript.")
    ap.add_argument("--list", action="store_true", help="every report, with its line")
    ap.add_argument("--update", action="store_true", help="write js-types.json")
    args = ap.parse_args()
    found = reports(run())
    if args.list:
        print("\n".join(line for _, _, line in found))
        return 0
    if args.update:
        KNOWN.write_text(json.dumps(grouped(found), indent=1) + "\n", encoding="utf-8")
        print(f"{KNOWN.relative_to(ROOT)}: {len(found)} reports")
        return 0
    new, gone = compare(found, json.loads(KNOWN.read_text(encoding="utf-8")))
    if new:
        print("\n".join(new))
        print("\nThere are more reports of these kinds than scripts/js-types.json has: the new one is among them.")
        return 1
    if gone:
        print(f"{gone} reports are gone. Run python scripts/js_types.py --update, so that they don't come back.")
        return 1
    print(f"No new type reports ({len(found)} known ones).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
