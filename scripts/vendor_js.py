"""The JavaScript libraries termloom ships, written into src/termloom/editor/ as modules the engine can run.

    python scripts/vendor_js.py            # download the pinned versions and write the modules
    python scripts/vendor_js.py --check    # the modules are what this script writes (no download)

termloom has no build step and loads nothing from a CDN: the editor's modules run as they are in the browser
and, joined by engine.bundle, in V8. A library is downloaded from the npm registry at the version pinned below,
its file is checked against the pinned SHA-256 hash, and it is wrapped as an ES module with named exports (the
only form engine.bundle accepts), with its licence on top. To update one, change its version and hash here,
run the script, and review the difference.
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import sys
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EDITOR = ROOT / "src" / "termloom" / "editor"

LIBRARIES = {
    # Markdown for articles (articles.js): CommonMark, with termloom's own rules for wikilinks and math.
    "markdownit": {
        "package": "markdown-it", "version": "15.0.3", "file": "dist/browser/markdown-it.umd.min.js",
        "sha256": "391f2aa638e75e6c7859d0a5c5650ef0956722a45998f17e05b83bc655778e1e",
        "url": "https://github.com/markdown-it/markdown-it", "export": "markdownit",
    },
    # Footnotes in articles ([^1]), a plugin of markdown-it.
    "mdfootnote": {
        "package": "markdown-it-footnote", "version": "4.0.0", "file": "dist/markdown-it-footnote.min.js",
        "sha256": "d6fee58a3b56c5742fa18f3e01f1d317cc99975683ebd39c9195cb2aff0c2e42",
        "url": "https://github.com/markdown-it/markdown-it-footnote", "export": "mdfootnote",
    },
    # Formulas in articles, rendered to HTML when the site is built (no DOM needed) and in the editor's preview.
    "katex": {
        "package": "katex", "version": "0.19.1", "file": "dist/katex.min.js",
        "sha256": "fa140498b8cfc8302cbe5e7cb1bdbc1f952bc38b3fa258ede09e73edbf9a74bc",
        "url": "https://katex.org", "export": "katex",
    },
}

HEADER = re.compile(r"^// (\S+) (\S+) from npm \(sha256 ([0-9a-f]{64})\)", re.MULTILINE)


def module_text(name: str, lib: dict, source: str, licence: str) -> str:
    """The library as one of the editor's modules: it runs in a function that gives it a CommonJS `module`
    (so its UMD wrapper exports there, not to a global), and exports what it made by name."""
    digest = hashlib.sha256(source.encode("utf-8")).hexdigest()
    notice = "\n".join(("// " + line).rstrip() for line in licence.strip().splitlines())
    return (
        f"// {lib['package']} {lib['version']} from npm (sha256 {digest}), {lib['url']}\n"
        f"// Written by scripts/vendor_js.py: don't edit. Its licence:\n//\n{notice}\n\n"
        f"const {lib['export']} = (() => {{\n"
        "  const module = { exports: {} };\n"
        "  const exports = module.exports;\n"
        "  const define = undefined;\n"
        f"{source.strip()}\n"
        "  return module.exports;\n"
        "})();\n\n"
        f"export {{ {lib['export']} }};\n"
    )


def download(lib: dict) -> tuple[str, str]:
    """(the library's file, its licence) from the npm registry, checked against the pinned hash."""
    with urllib.request.urlopen(f"https://registry.npmjs.org/{lib['package']}/{lib['version']}") as r:
        tarball = json.load(r)["dist"]["tarball"]
    with urllib.request.urlopen(tarball) as r:
        data = r.read()
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        def read(name: str) -> bytes:
            member = tar.getmember(f"package/{name}")
            if not member.isfile():
                raise SystemExit(f"{lib['package']}: {name} isn't a file")
            return tar.extractfile(member).read()

        source = read(lib["file"])
        licence = read("LICENSE").decode("utf-8")
    digest = hashlib.sha256(source).hexdigest()
    if digest != lib["sha256"]:
        raise SystemExit(f"{lib['package']} {lib['version']}: {lib['file']} has sha256 {digest}, not the pinned "
                         f"{lib['sha256']}. Check the release before changing the hash.")
    return source.decode("utf-8"), licence


def check() -> list[str]:
    """What is wrong with the vendored modules, without downloading: each names its version and source hash."""
    problems = []
    for name, lib in LIBRARIES.items():
        path = EDITOR / f"{name}.js"
        if not path.is_file():
            problems.append(f"{path.name} is missing: run scripts/vendor_js.py")
            continue
        m = HEADER.search(path.read_text(encoding="utf-8"))
        if not m or (m.group(1), m.group(2), m.group(3)) != (lib["package"], lib["version"], lib["sha256"]):
            problems.append(f"{path.name} isn't {lib['package']} {lib['version']}: run scripts/vendor_js.py")
    return problems


def main(argv: list[str]) -> int:
    if "--check" in argv:
        problems = check()
        for p in problems:
            print(p, file=sys.stderr)
        return 1 if problems else 0
    for name, lib in LIBRARIES.items():
        source, licence = download(lib)
        (EDITOR / f"{name}.js").write_text(module_text(name, lib, source, licence), encoding="utf-8")
        print(f"editor/{name}.js: {lib['package']} {lib['version']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
