"""The JavaScript libraries termloom ships, written into src/termloom/editor/ as modules the engine can run, and
KaTeX's style sheet and fonts for the website's pages with formulas (src/termloom/templates/site/katex/), and
the few Lucide icons the editor and the website use (src/termloom/editor/icons.js).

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
import shutil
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

# KaTeX's style sheet and fonts, for website pages with formulas (copied to assets/katex/ when a page has one).
# Only the WOFF2 fonts: every browser that runs the website reads them, so the sheet names no others.
KATEX_ASSETS = {
    "package": "katex", "version": "0.19.1",
    "css_sha256": "00e0b094171b07f58422075f469b4feac2b2f7bce1aeec943c08da4d697f4dcf",
    "fonts_sha256": "7db974c90fb8dc1f8f91200df97031eda244129687f187fa7b79f176092a237b",  # names and bytes, sorted
}
KATEX_DIR = ROOT / "src" / "termloom" / "templates" / "site" / "katex"

# The icons: a few of Lucide's, for recognition beside words (alone only to copy). The editor and the website's
# pages (site_html.py reads the same file) draw them inline, so they work in a page opened from a file too. To add
# one, add its name (https://lucide.dev/icons) and run the script; the package is checked as a whole.
ICONS = {
    "package": "lucide-static", "version": "1.94.0",
    "sha256": "87657154b89374c1d11842cfe2e86f128d5a0991ef28324e6442d8b1ec8fe124",  # the package's .tgz
    "names": [
        # the editor's header, sidebar and page toolbar
        "layout-dashboard", "search", "git-pull-request", "file-diff",
        "pencil", "external-link", "download", "upload",
        # copying what a box holds, and that it is done
        "copy", "check",
        # a term's status
        "circle-check", "circle-dashed", "archive", "ban",
        # what a page is about: a term, a group of terms, a class, an individual, a relationship, a value, an annotation
        "tag", "layers", "box", "circle-dot", "arrow-right-left", "type", "sticky-note",
        # the website's colour choice
        "monitor", "sun", "moon",
    ],
}
ICONS_JS = EDITOR / "icons.js"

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


def tarball(package: str, version: str) -> tarfile.TarFile:
    with urllib.request.urlopen(f"https://registry.npmjs.org/{package}/{version}") as r:
        url = json.load(r)["dist"]["tarball"]
    with urllib.request.urlopen(url) as r:
        return tarfile.open(fileobj=io.BytesIO(r.read()), mode="r:gz")


def fonts_digest(fonts: dict[str, bytes]) -> str:
    h = hashlib.sha256()
    for name in sorted(fonts):
        h.update(name.encode() + b"\0" + fonts[name])
    return h.hexdigest()


def content(tar: tarfile.TarFile, member: str | tarfile.TarInfo) -> bytes:
    f = tar.extractfile(member)
    if f is None:
        raise SystemExit(f"{member} isn't a file")
    return f.read()


def katex_assets() -> None:
    """KaTeX's style sheet (naming only the WOFF2 fonts) and the WOFF2 fonts, checked against the pinned hashes."""
    a = KATEX_ASSETS
    with tarball(a["package"], a["version"]) as tar:
        css = content(tar, "package/dist/katex.min.css")
        fonts = {m.name.rsplit("/", 1)[1]: content(tar, m) for m in tar.getmembers()
                 if m.isfile() and m.name.startswith("package/dist/fonts/") and m.name.endswith(".woff2")}
        licence = content(tar, "package/LICENSE").decode("utf-8")
    if hashlib.sha256(css).hexdigest() != a["css_sha256"] or fonts_digest(fonts) != a["fonts_sha256"]:
        raise SystemExit(f"katex {a['version']}: the style sheet or fonts aren't the pinned ones. Check the release.")
    sheet = re.sub(r',url\(fonts/[^)]+\.(?:woff|ttf)\) format\("(?:woff|truetype)"\)', "", css.decode("utf-8"))
    shutil.rmtree(KATEX_DIR, ignore_errors=True)
    (KATEX_DIR / "fonts").mkdir(parents=True)
    notice = licence.strip().replace("*/", "* /")
    (KATEX_DIR / "katex.css").write_text(
        f"/* katex {a['version']} from npm (sha256 {a['css_sha256']}, fonts {a['fonts_sha256']}), https://katex.org\n"
        f"   Written by scripts/vendor_js.py: don't edit. Only the WOFF2 fonts. Its licence:\n\n{notice}\n*/\n{sheet}\n",
        encoding="utf-8")
    for name, data in fonts.items():
        (KATEX_DIR / "fonts" / name).write_bytes(data)


def katex_problems() -> list[str]:
    a = KATEX_ASSETS
    css = KATEX_DIR / "katex.css"
    head = css.read_text(encoding="utf-8").split("\n", 1)[0] if css.is_file() else ""
    fonts = {p.name: p.read_bytes() for p in (KATEX_DIR / "fonts").glob("*")} if (KATEX_DIR / "fonts").is_dir() else {}
    if f"katex {a['version']} from npm (sha256 {a['css_sha256']}, fonts {a['fonts_sha256']})" not in head \
            or fonts_digest(fonts) != a["fonts_sha256"]:
        return [f"templates/site/katex/ isn't katex {a['version']}'s style sheet and fonts: run scripts/vendor_js.py"]
    return []


def download(lib: dict) -> tuple[str, str]:
    """(the library's file, its licence) from the npm registry, checked against the pinned hash."""
    with tarball(lib["package"], lib["version"]) as tar:
        def read(name: str) -> bytes:
            member = tar.getmember(f"package/{name}")
            if not member.isfile():
                raise SystemExit(f"{lib['package']}: {name} isn't a file")
            return content(tar, member)

        source = read(lib["file"])
        licence = read("LICENSE").decode("utf-8")
    digest = hashlib.sha256(source).hexdigest()
    if digest != lib["sha256"]:
        raise SystemExit(f"{lib['package']} {lib['version']}: {lib['file']} has sha256 {digest}, not the pinned "
                         f"{lib['sha256']}. Check the release before changing the hash.")
    return source.decode("utf-8"), licence


def icons_text(icons: dict[str, str], licence: str) -> str:
    """editor/icons.js: the icons' inner SVG by name (one line of JSON, which site_html.py reads too) and the function
    that draws one."""
    a = ICONS
    notice = "\n".join(("// " + line).rstrip() for line in licence.strip().splitlines())
    return (
        f"// {a['package']} {a['version']} from npm (sha256 {a['sha256']}), https://lucide.dev\n"
        f"// Written by scripts/vendor_js.py: don't edit. Its licence:\n//\n{notice}\n\n"
        f"export const ICONS = {json.dumps(icons, sort_keys=True, separators=(',', ':'))};\n\n"
        "/** An icon as SVG markup, the size of the text around it. It goes beside words, which name the control,\n"
        " *  so screen readers skip it. site_html.py draws the same markup for the website's templates. */\n"
        "export function iconSvg(name, cls = \"icon\") {\n"
        "  if (!(name in ICONS)) throw new Error(`No icon called ${name}: add it in scripts/vendor_js.py`);\n"
        f"  return `{ICON_SVG.replace('{cls}', '${cls}').replace('{body}', '${ICONS[name]}')}`;\n"
        "}\n"
    )


ICON_SVG = ('<svg class="{cls}" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" '
            'stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
            '{body}</svg>')


def lucide_icons() -> None:
    """The chosen icons from the pinned Lucide package: the inside of each SVG, on one line."""
    a = ICONS
    with urllib.request.urlopen(f"https://registry.npmjs.org/{a['package']}/-/{a['package']}-{a['version']}.tgz") as r:
        data = r.read()
    if hashlib.sha256(data).hexdigest() != a["sha256"]:
        raise SystemExit(f"{a['package']} {a['version']}: the package isn't the pinned one. Check the release.")
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        licence = content(tar, "package/LICENSE").decode("utf-8")
        icons = {}
        for name in a["names"]:
            svg = content(tar, f"package/icons/{name}.svg").decode("utf-8")
            body = svg[svg.index(">", svg.index("<svg")) + 1:svg.rindex("</svg>")]
            icons[name] = "".join(line.strip() for line in body.splitlines()).replace(" />", "/>")
    licence = licence.split("\n---", 1)[0]  # Lucide's own; the Feather part names icons we don't ship
    ICONS_JS.write_text(icons_text(icons, licence), encoding="utf-8")


def icons_problems() -> list[str]:
    a = ICONS
    head = ICONS_JS.read_text(encoding="utf-8").split("\n", 1)[0] if ICONS_JS.is_file() else ""
    m = re.search(r"^export const ICONS = (\{.*\});$", ICONS_JS.read_text(encoding="utf-8"), re.MULTILINE) if head else None
    if f"{a['package']} {a['version']} from npm (sha256 {a['sha256']})" not in head or not m \
            or sorted(json.loads(m.group(1))) != sorted(a["names"]):
        return ["editor/icons.js isn't the icons named in scripts/vendor_js.py: run scripts/vendor_js.py"]
    return []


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
    return problems + katex_problems() + icons_problems()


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
    katex_assets()
    print(f"templates/site/katex/: katex {KATEX_ASSETS['version']} style sheet and fonts")
    lucide_icons()
    print(f"editor/icons.js: {len(ICONS['names'])} icons of {ICONS['package']} {ICONS['version']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
