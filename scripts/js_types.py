"""Types in the editor's JavaScript: TypeScript reads the plain .js files (jsconfig.json), and nothing is compiled.

    python scripts/js_types.py            # fail when there is a report that js-types.json doesn't have
    python scripts/js_types.py --list     # every report, with its line
    python scripts/js_types.py --update   # after solving some: write js-types.json

js-types.json has the reports there were when the check began, counted per file and kind, not per line, so moving
code changes nothing. Most come from a parameter's default value: TypeScript takes `{ lang = "" } = {}` to be
everything the function accepts. A comment above it says what it takes: `/** @param {{lang?: string, name?: any}} o */`.
The number only goes down: solve a new report rather than add it. Needs Node.js (npx).

The types of settings.json and snapshot.json (editor/project-data.d.ts) are made from their schemas, so that TypeScript
finds a setting that doesn't exist, or that the checks read and only the editor has. --update writes them too.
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
SCHEMAS = ROOT / "src" / "termloom" / "schemas"
TYPESCRIPT = "typescript@5.9.3"
EDITOR = "src/termloom/editor/"
VENDORED = {"katex.js", "markdownit.js", "mdfootnote.js"}  # others' code, read because the editor imports it
DATA_TYPES = ROOT / EDITOR / "project-data.d.ts"
REPORT = re.compile(r"^(?P<file>[^(\s][^(]*)\((?P<line>\d+),\d+\): error (?P<code>TS\d+): (?P<text>.*)$")


def type_of(schema: dict, pad: str = "") -> str:
    """The TypeScript type of a part of a schema."""
    if "$ref" in schema:
        return schema["$ref"].rpartition("/")[2].title()
    if "const" in schema or "enum" in schema:
        return " | ".join(json.dumps(v) for v in schema.get("enum", [schema.get("const")]))
    kinds = schema.get("type", [])
    names = []
    for kind in [kinds] if isinstance(kinds, str) else kinds:
        if kind == "array":
            names.append(f"{type_of(schema['items'], pad)}[]")
        elif kind == "object" and "properties" in schema:
            names.append("{\n" + fields(schema, schema["properties"], pad + "  ") + pad + "}")
        elif kind == "object":
            names.append(f"Record<string, {type_of(schema.get('additionalProperties', {}), pad)}>")
        else:
            names.append({"integer": "number"}.get(kind, kind))
    return " | ".join(names) or "any"


def fields(schema: dict, names, pad: str = "  ", every: bool = False) -> str:
    out = ""
    for name in names:
        part = schema["properties"][name]
        optional = "" if every or name in schema.get("required", []) else "?"
        about = f"{pad}/** {part['description']} */\n" if "description" in part else ""
        out += f"{about}{pad}{name}{optional}: {type_of(part, pad)};\n"
    return out


def data_types() -> str:
    """project-data.d.ts: the settings that every part gets (the schema's required fields), those that the editor gets, and
    the snapshot."""
    settings, snapshot = (json.loads((SCHEMAS / f"project-{x}-1.schema.json").read_text(encoding="utf-8")) for x in ("settings", "snapshot"))
    shared = settings["required"]
    out = "// Made by scripts/js_types.py --update from src/termloom/schemas/project-*.schema.json. Don't edit this file.\n\n"
    for name, part in settings["$defs"].items():
        out += f"/** {part['description']} */\nexport interface {name.title()} {type_of(part)}\n\n"
    out += "/** The settings that every part gets: the checks, the edits, the pages and the editor. */\n"
    out += f"export interface ProjectSettings {{\n{fields(settings, shared)}}}\n\n/** settings.json: what the editor's screens get. */\n"
    out += f"export interface EditorSettings extends ProjectSettings {{\n{fields(settings, [n for n in settings['properties'] if n not in shared], every=True)}}}\n\n"
    return out + f"/** snapshot.json: the project's files. */\nexport interface Snapshot {type_of(snapshot)}\n"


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
    types = data_types()
    if args.update:
        DATA_TYPES.write_text(types, encoding="utf-8")
    elif not DATA_TYPES.exists() or DATA_TYPES.read_text(encoding="utf-8") != types:
        print(f"{DATA_TYPES.relative_to(ROOT)} isn't what the schemas say. Run python scripts/js_types.py --update.")
        return 1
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
