"""How long does `termloom build` take on a big project? Makes a synthetic project (the editor's benchmark
project, tests/js/fixtures/synthetic.mjs, so it needs Node.js) and times a first build, a build with nothing
changed and a build after one term changed: the last is the one people wait for (budget: 30 s at 20,000
terms).

    python scripts/bench_build.py            # large: 20,000 terms, 8,000 classes, 3,000 properties
    python scripts/bench_build.py medium     # or small, huge
"""

import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SETTINGS = """title: Benchmark
base_iri: https://example.org/t/
prefix: t
languages: [en, nl]
modules:
  - id: m
    title: M
    path: vocab/m
    stage: ontology
"""


def make_project(folder: Path, size: str) -> None:
    script = (f"import {{ SIZES, syntheticFiles }} from {json.dumps((ROOT / 'tests/js/fixtures/synthetic.mjs').as_uri())};"
              f"process.stdout.write(JSON.stringify(syntheticFiles(...SIZES[{json.dumps(size)}])));")
    files = json.loads(subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True,
                                      check=True).stdout)
    (folder / "ontology.yaml").write_text(SETTINGS, encoding="utf-8")
    for path, text in files.items():
        (folder / path).parent.mkdir(parents=True, exist_ok=True)
        (folder / path).write_text(text, encoding="utf-8")


def build(folder: Path, *args: str) -> tuple[float, str]:
    t = time.perf_counter()
    cli = "import sys; from termloom.apps.cli import main; sys.exit(main())"
    r = subprocess.run([sys.executable, "-c", cli, "build", "--out", str(folder.parent / "site"), *args], cwd=folder,
                       capture_output=True, text=True, check=True)
    return time.perf_counter() - t, r.stdout.strip().splitlines()[-1]


def main() -> None:
    size = sys.argv[1] if len(sys.argv) > 1 else "large"
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / "project"
        folder.mkdir()
        make_project(folder, size)
        print(f"{size}: {sum(1 for _ in folder.rglob('*.ttl'))} files")
        print(f"{'first build':<22}{build(folder)[0]:6.1f} s")
        print(f"{'nothing changed':<22}{build(folder)[0]:6.1f} s")
        term = folder / "vocab" / "m" / "t42.ttl"
        term.write_text(term.read_text(encoding="utf-8").replace('skos:definition "', 'skos:definition "Changed. ', 1),
                        encoding="utf-8")
        seconds, said = build(folder)
        print(f"{'one term changed':<22}{seconds:6.1f} s   ({said.split('(')[-1].rstrip(')') if '(' in said else said})")


if __name__ == "__main__":
    main()
