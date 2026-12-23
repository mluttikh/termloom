"""Keep the texts that released versions gave the files of a new project, for `termloom upgrade` to recognise them.

    python scripts/template_history.py           # (re)write src/termloom/templates/history.json
    python scripts/template_history.py --check   # fail if it lacks a released text (CI)

It reads the Git tags (v0.1.0, ...), so it needs them: `git fetch --tags`. Run it after changing a file in
src/termloom/templates/project. A text is there only when it differs from the template as it is now.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from termloom.apps.scaffold import TEMPLATE_DIR, target_name, templates  # noqa: E402
from termloom.apps.upgrade import HISTORY, YOURS  # noqa: E402


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True).stdout


def history() -> dict:
    """{file: {since: the first version with it, older: [{from, to: versions, text}]}}, oldest first."""
    tags = [t for t in git("tag", "--list", "v*").split() if re.fullmatch(r"v\d+\.\d+\.\d+", t)]
    tags.sort(key=lambda t: [int(x) for x in t[1:].split(".")])
    if not tags:
        sys.exit("There are no version tags here: run git fetch --tags.")
    folder, now, out = TEMPLATE_DIR.relative_to(ROOT).as_posix(), templates(), {}
    for tag in tags:
        for path in git("ls-tree", "-r", "--name-only", tag, folder + "/").splitlines():
            name = target_name(Path(path[len(folder) + 1:])).as_posix()
            if name in YOURS or name not in now:
                continue
            text = git("show", f"{tag}:{path}")
            it = out.setdefault(name, {"since": tag[1:], "older": []})
            if text == now[name]:
                continue
            if it["older"] and it["older"][-1]["text"] == text:
                it["older"][-1]["to"] = tag[1:]
            else:
                it["older"].append({"from": tag[1:], "to": tag[1:], "text": text})
    return dict(sorted(out.items()))


def main() -> int:
    text = json.dumps(history(), indent=1, ensure_ascii=False) + "\n"
    if "--check" in sys.argv:
        if not HISTORY.is_file() or HISTORY.read_text(encoding="utf-8") != text:
            print("templates/history.json lacks a released text: run python scripts/template_history.py", file=sys.stderr)
            return 1
        print("templates/history.json is up to date.")
        return 0
    HISTORY.write_text(text, encoding="utf-8")
    print(f"Wrote {HISTORY.relative_to(ROOT)} ({len(text) / 1024:.0f} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
