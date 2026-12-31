"""Builds the documentation website: the last release at its normal address, and the newest below /next/.

    uv run --group docs python scripts/docs_site.py                      # into site/, with the newest version tag as the release
    uv run --group docs python scripts/docs_site.py --release v0.26.0    # as the Docs workflow does: the last release on GitHub

People install the last release, so that is what the normal address is about. Its pages come from the version's tag, or from the
branch docs-0.26.0 if there is one: for a correction that can't wait for the next release. The pages below /next/ come from the files
as they are now. They say so at their top, link to the same page of the release, and ask search engines to leave them out.

Until 0.26.0 is released (FIRST), the files as they are now stay at the normal address: older versions have no pages to go back to.
"""

from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIRST = (0, 26, 0)
SLOT = '<div data-md-component="announce">'  # where the theme has room for a message, on every page


def git(root: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, text=True).stdout.strip()


def number(tag: str) -> tuple[int, ...] | None:
    """v0.26.0 as (0, 26, 0); None for a tag that is no release, such as v0.26.0rc1."""
    m = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)", tag)
    return tuple(int(x) for x in m.groups()) if m else None


def newest(tags: list[str]) -> str | None:
    released = [t for t in tags if number(t)]
    return max(released, key=lambda t: number(t) or ()) if released else None


def source(root: Path, release: str) -> str:
    """The branch with corrections of this release if there is one, otherwise its tag."""
    branch = f"docs-{release[1:]}"
    for ref in (f"refs/remotes/origin/{branch}", f"refs/heads/{branch}"):
        if subprocess.run(["git", "rev-parse", "--verify", "--quiet", ref], cwd=root, capture_output=True).returncode == 0:
            return ref
    return f"refs/tags/{release}"


def build(folder: Path, config: str = "zensical.toml") -> None:
    """Zensical, in the folder itself: pages take in files (--8<--) from where it runs."""
    r = subprocess.run([sys.executable, "-m", "zensical", "build", "--clean", "--strict", "-f", config], cwd=folder)
    if r.returncode:
        sys.exit(r.returncode)


def build_next(root: Path) -> Path:
    """The files as they are now, with /next/ in their address. Gives the folder of the website."""
    text = (root / "zensical.toml").read_text(encoding="utf-8")
    there, n = re.subn(r'^site_url = "(.+?)/?"$', r'site_url = "\1/next/"\nsite_dir = "site-next"', text, flags=re.MULTILINE)
    if n != 1:
        sys.exit("zensical.toml has no line with site_url.")
    config = root / "zensical-next.toml"
    config.write_text(there, encoding="utf-8")
    try:
        build(root, config.name)
    finally:
        config.unlink()
    return root / "site-next"


def mark(pages: Path, released: Path, version: str) -> int:
    """Says on every page of /next/ which version it is about, with a link to that page of the release (or its first page)."""
    done = 0
    for file in pages.rglob("*.html"):
        text = file.read_text(encoding="utf-8")
        if SLOT not in text:  # a page that only forwards to another
            continue
        where = file.relative_to(pages)
        same = (released / where).is_file() and where.name == "index.html"
        up = "../" * len(where.parts)
        to = up + (where.parent.as_posix() + "/" if same and where.parent != Path(".") else "")
        words = f"The same page for termloom {version}" if same else f"The documentation of termloom {version}"
        note = (f'<aside class="md-banner"><div class="md-banner__inner md-grid md-typeset">This is about the next version of termloom, '
                f'which isn\'t released yet. <a href="{to}">{words}</a></div></aside>')
        text = text.replace(SLOT, SLOT + note, 1).replace("</head>", '<meta name="robots" content="noindex"></head>', 1)
        file.write_text(text, encoding="utf-8")
        done += 1
    return done


def main(argv: list[str] | None = None, root: Path = ROOT) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    ap.add_argument("--release", help="the last release, such as v0.26.0 (default: the newest version tag)")
    release = ap.parse_args(argv).release or newest(git(root, "tag", "--list", "v*").splitlines())
    if not release or (number(release) or (0,)) < FIRST:
        build(root)
        print(f"site/ is about the files as they are now: {release or 'no release'} is older than {'.'.join(map(str, FIRST))}.")
        return 0
    ref = source(root, release)
    with tempfile.TemporaryDirectory() as tmp:
        tree = Path(tmp) / "release"
        git(root, "worktree", "add", "--detach", str(tree), ref)
        try:
            build(tree)
            site = root / "site"
            shutil.rmtree(site, ignore_errors=True)
            shutil.copytree(tree / "site", site)
        finally:
            git(root, "worktree", "remove", "--force", str(tree))
    pages = build_next(root)
    n = mark(pages, site, release[1:])
    if not n:
        sys.exit(f"The pages have no {SLOT} for the message that they are about the next version: did the theme change?")
    shutil.move(str(pages), site / "next")
    print(f"site/ is about termloom {release[1:]} ({ref}), and site/next/ about the files as they are now ({n} pages).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
