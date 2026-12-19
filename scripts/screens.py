"""The docs' screenshots, and a check that no text runs out of its box.

    uv run --group screens python scripts/screens.py                 # screenshots, then the check
    uv run --group screens python scripts/screens.py --shots         # only the screenshots
    uv run --group screens python scripts/screens.py --check         # only the check
    uv run --group screens python scripts/screens.py --only term-page,quick-add

Screenshots: the demo project (examples/acme-logistics) is copied to a temporary folder and given one
commit on a fixed date, so the pages show the same dates each run. Its website is built and served,
`termloom edit` runs on it, and each screen in SHOTS is opened, marked with numbered circles (its
callouts) and saved as docs/assets/screens/<name>.png. A callout whose element is gone stops the run,
so a changed screen can't leave a picture pointing at nothing. The numbers are explained in the docs
page under each picture; the run prints them.

The check: the same pages, and the same pages for a copy with a module of 5,000 terms, are looked
over for text wider than its box (a count that runs into the words beside it) and for pages wider
than the window. It fails when it finds any.

Uses Google Chrome when it is installed, otherwise Playwright's own Chromium (install it once with
`uv run --group screens playwright install chromium`). Run it before a release; the pictures are
committed with the docs.
"""

from __future__ import annotations

import argparse
import functools
import http.server
import os
import random
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "examples" / "acme-logistics"
OUT = ROOT / "docs" / "assets" / "screens"
WINDOW = {"width": 1280, "height": 800}
SCALE = 2  # sharp on high-resolution screens; the docs show them at most 800 pixels wide


@dataclass
class Shot:
    name: str
    where: str  # "site" or "editor" (`termloom edit`); "site-editor": the website's editor, signed out
    path: str  # after the address: "c/pallet.html", or "#workspace" for the editor
    ready: str  # shown when this selector is there
    alt: str  # the picture's alt text
    # (selector, what the number shows[, side]): the number goes beside the element, on its left unless
    # "right" or "below" is given (or there is no room on the left), so it covers nothing; "corner": on
    # the outline's top right corner, where there is no room beside it
    callouts: list[tuple] = field(default_factory=list)
    clip: str | None = None  # only this element (with `margin` around it); otherwise the window
    margin: int = 40
    before: Callable | None = None  # what to do first, with the page


def _type_name(page):
    page.click("#ed-new")
    page.wait_for_selector("dialog.ed-panel[open]")
    page.fill("dialog.ed-panel input.ed-input", "Pallet collar")
    page.wait_for_timeout(600)


SHOTS = [
    Shot("term-page", "site", "c/pallet.html", ".card-top",
         "A term's page on the website: a card with the name and definition, then how to use the term, "
         "and the feedback panel on the right.",
         [(".card-top", "The card: the name, how settled it is, who looks after it, the definition, other "
                        "names, and a few sentences in plain words."),
          (".part-use .part-head", "Using this term: what it covers, examples and the terms next to it."),
          ("aside.feedback", "Ask a question, comment, or suggest a change; and, when the term is under "
                             "review, Looks good or Needs a change."),
          ("header .search", "Search names, other names and definitions.")]),
    Shot("feedback-panel", "site", "c/pallet.html", "aside.feedback",
         "The feedback panel on a term's page.",
         [(".rv-banner", "Under review: one click to say whether it looks good."),
          (".fb-buttons .btn.primary", "Ask or comment: something is unclear, wrong or missing."),
          (".fb-buttons .btn:not(.primary)", "Suggest a change: your own wording, in a short form.")],
         clip="aside.feedback"),
    Shot("review-page", "site", "r/warehousing-2027.html", ".rv-list",
         "A review page: the terms to look at, each with Looks good and Needs a change.",
         [(".rv-intro", "What is asked, and by when."),
          (".rv-item .rv-buttons", "One click per term; add a sentence when something needs a change.")]),
    Shot("editor-form", "editor", "#term=pallet&edit", ".ed-form",
         "The editor's form for a term: the essentials open, the other sections folded to one line.",
         [(".ed-form .ed-section > h2", "A section. The essentials are open; further down, the others are folded to one line that says what they hold."),
          (".ed-help", "How this works: the part of the guide that explains the section.", "right"),
          ("#ed-palette-btn", "Find a term, a class or an action (⌘K or /).", "below"),
          ("#ed-module", "Pick a module; the tree below has its terms, from general to specific.", "right")]),
    Shot("quick-add", "editor", "#module=shipping", "#ed-new",
         "Adding a term: a short panel with name, definition and broader term.",
         [("dialog.ed-panel input.ed-input", "The name; the panel says when a term with a close name exists.", "corner"),
          ("dialog.ed-panel .ed-live", "In short: how the term will read, as you type.", "corner"),
          ("dialog.ed-panel .ed-actions", "Add it, or add it and fill in more details.", "corner")],
         clip="dialog.ed-panel", margin=0, before=_type_name),
    Shot("workspace", "editor", "#workspace", ".ed-queues:not([aria-busy])",
         "The Workspace: what needs doing, what waits for a decision, and the saved views.",
         [(".ed-queues", "To do: each card opens the terms it counts."),
          (".ed-content h1 .ed-help", "How this works.", "below")]),
    Shot("board", "editor", "#board=shipping", ".ed-board",
         "The board: the module's terms by status.",
         [(".ed-col h2", "A column per status, with how many terms it has."),
          (".ed-card .ed-card-move", "Drag a card to another column, or choose its status here.", "right")]),
    Shot("article-editor", "editor", "#article=shipping/euro-pallet", ".ed-article-preview h1",
         "Writing an article in the editor: what it is about, the text with a toolbar, and the preview as on the website.",
         [(".ed-art-about .ed-chips", "What it is about: the first term is its main subject, whose page shows the article.", "below"),
          (".ed-art-toolbar", "Insert Markdown: links to terms ([[), pictures, formulas, diagrams, callouts and tables.", "below"),
          (".ed-art-modes", "Write, Preview or Both side by side.", "below"),
          (".ed-article-preview", "The preview, drawn as the website draws it, with the problems the checks find under it.", "corner")]),
    Shot("sign-in", "site-editor", "edit/#signin", ".ed-steps",
         "Signing in to the editor on the website with an access token, in three steps.",
         [(".ed-steps > li:nth-child(1)", "Create a token on GitHub opens GitHub's form with the name and permissions filled in.", "right"),
          (".ed-steps > li:nth-child(2) ul", "What each permission lets the editor do.", "right"),
          (".ed-steps > li:nth-child(3)", "Paste the token; it is checked before it is kept.", "right")],
         clip=".ed-signin"),
]

# Pages the check opens; {module} and {term} are filled in.
CHECK_SITE = ["index.html", "m/{module}.html", "m/{module}/progress.html", "c/{term}.html", "progress.html",
              "reviews.html", "map.html", "feedback.html"]
CHECK_EDITOR = ["#workspace", "#module={module}", "#table={module}", "#board={module}", "#term={term}&edit",
                "#term={term}&read", "#map={module}", "#articles={module}", "#articletodo"]

CALLOUTS_JS = """(items) => {
  document.querySelectorAll('.tl-callout').forEach((e) => e.remove());
  const missing = [];
  items.forEach(([sel, n, side]) => {
    const el = document.querySelector(sel);
    const r = el && el.getBoundingClientRect();
    if (!r || !r.width || !r.height) { missing.push(sel); return; }  // not there, or hidden
    // Inside an open dialog (drawn above the page, placed against the window) the marks go in the dialog.
    const host = el.closest('dialog[open]');
    const o = host ? host.getBoundingClientRect() : { left: -scrollX, top: -scrollY };
    const dx = host ? host.scrollLeft - o.left : -o.left, dy = host ? host.scrollTop - o.top : -o.top;
    const box = document.createElement('div');
    const dot = document.createElement('div');
    box.className = dot.className = 'tl-callout';
    Object.assign(box.style, { position: 'absolute', left: `${r.left + dx - 4}px`, top: `${r.top + dy - 4}px`,
      width: `${r.width + 8}px`, height: `${r.height + 8}px`, border: '2.5px solid #d9480f', borderRadius: '8px',
      zIndex: 2147483646, pointerEvents: 'none', boxSizing: 'border-box' });
    // Beside the box: left (or right when there is no room on the left), level with its first line.
    const edge = host ? o.left : 0;
    const where = side || (r.left - edge < 36 ? 'right' : 'left');
    const mid = r.top + Math.min(r.height / 2, 16) - 12;
    const at = where === 'below' ? [r.left + r.width / 2 - 12, r.bottom + 8]
      : where === 'corner' ? [r.right - 16, r.top - 14]
      : where === 'right' ? [r.right + 10, mid] : [r.left - 34, mid];
    dot.textContent = n;
    Object.assign(dot.style, { position: 'absolute', left: `${at[0] + dx}px`, top: `${at[1] + dy}px`,
      width: '24px', height: '24px', borderRadius: '50%', background: '#d9480f', color: '#fff',
      font: '700 14px/24px system-ui, sans-serif', textAlign: 'center', zIndex: 2147483647, pointerEvents: 'none',
      boxShadow: '0 0 0 2px #fff' });
    (host || document.body).append(box, dot);
  });
  return missing;
}"""

# Text wider than its box, and a page wider than the window. Inputs, code and anything inside a box
# that scrolls or cuts off its content are left out: there, wider content is meant.
OVERFLOW_JS = """() => {
  const found = [];
  const clipped = (el) => { for (let a = el; a && a !== document.body; a = a.parentElement) {
    const s = getComputedStyle(a); if (s.overflowX !== 'visible' || s.textOverflow === 'ellipsis') return true; } return false; };
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('pre, code, svg, .tl-callout, input, textarea, select, [hidden], dialog:not([open])')) continue;
    const s = getComputedStyle(el);
    if (s.display === 'inline' || s.display === 'none' || el.clientWidth === 0) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (el.scrollWidth > el.clientWidth + 1 && !clipped(el.parentElement || el))
      found.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : ''}: "${el.textContent.trim().slice(0, 40)}" needs ${el.scrollWidth}px, has ${el.clientWidth}px`);
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) found.push(`the page is ${document.documentElement.scrollWidth}px wide in a ${innerWidth}px window`);
  return found.slice(0, 10);
}"""


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def run(cmd: list[str], cwd: Path, **kw) -> None:
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, **kw)
    if r.returncode:
        sys.exit(f"{' '.join(cmd)} failed:\n{r.stdout}\n{r.stderr}")


def termloom() -> list[str]:
    return [sys.executable, "-c", "import sys; from termloom.cli import main; sys.exit(main())"]


def project_copy(where: Path, big: int = 0) -> Path:
    """The demo project in `where`, with one commit on a fixed date; with `big`, a module of that many terms."""
    dst = where / "project"
    shutil.copytree(DEMO, dst, ignore=shutil.ignore_patterns(".git", "_site", "site", "__pycache__", ".cache"))
    if big:
        add_big_module(dst, big)
    env = {**os.environ, "GIT_AUTHOR_NAME": "Example Steward", "GIT_AUTHOR_EMAIL": "steward@example.org",
           "GIT_COMMITTER_NAME": "Example Steward", "GIT_COMMITTER_EMAIL": "steward@example.org",
           "GIT_AUTHOR_DATE": "2026-12-01T10:00:00+01:00", "GIT_COMMITTER_DATE": "2026-12-01T10:00:00+01:00"}
    run(["git", "init", "-q", "-b", "main"], dst)
    run(["git", "add", "-A"], dst)
    run(["git", "commit", "-q", "--no-gpg-sign", "-m", "The Acme Logistics vocabulary"], dst, env=env)
    return dst


def add_big_module(project: Path, n: int) -> None:
    """A module 'big' of n made-up terms, 20 at the top and the rest below them, a third of them drafts."""
    rnd = random.Random(7)
    syl = ["ka", "lo", "mi", "ren", "to", "sa", "vel", "dor", "pi", "nu", "ber", "gan", "lis", "mo", "tra", "zen"]
    word = lambda k: "".join(rnd.choice(syl) for _ in range(k))  # noqa: E731
    names: set[str] = set()
    while len(names) < n:
        names.add(word(rnd.randint(2, 3)).capitalize() + ("" if rnd.random() < 0.5 else " " + word(2)))
    folder = project / "vocab" / "big"
    folder.mkdir(parents=True)
    head = ("@prefix acme: <https://example.org/acme/def/> .\n@prefix adms: <http://www.w3.org/ns/adms#> .\n"
            "@prefix admsstatus: <http://purl.org/adms/status/> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n\n")
    (folder / "_scheme.ttl").write_text(head + 'acme:big a skos:ConceptScheme ; skos:prefLabel "Big"@en .\n')
    ids: list[str] = []
    for i, name in enumerate(sorted(names)):
        tid = "b-" + name.lower().replace(" ", "-")
        place = "skos:topConceptOf acme:big" if i < 20 else f"skos:broader acme:{ids[rnd.randrange(max(20, i // 8))]}"
        ids.append(tid)
        status = "UnderDevelopment" if i % 3 == 0 else "Completed"
        (folder / f"{tid}.ttl").write_text(
            head + f'acme:{tid} a skos:Concept ;\n    skos:prefLabel "{name}"@en ;\n'
            f'    skos:definition "A {name.lower()} is a made-up thing, to see how a big module looks."@en ;\n'
            f"    {place} ;\n    skos:inScheme acme:big ;\n    adms:status admsstatus:{status} .\n")
    cfg = project / "ontology.yaml"
    text = cfg.read_text()
    cfg.write_text(text.replace("modules:\n", 'modules:\n  - id: big\n    title: Big\n    path: vocab/big\n'
                                              '    stage: thesaurus\n    steward: "@mluttikh"\n', 1))


class Servers:
    """The project's website (built and served) and `termloom edit` on it."""

    def __init__(self, project: Path, where: Path):
        self.site_dir = where / "site"
        t0 = time.time()
        run([*termloom(), "build", "--out", str(self.site_dir)], project)
        print(f"  built the website in {time.time() - t0:.0f} s")
        handler = functools.partial(_Quiet, directory=str(self.site_dir))
        from termloom.editing import Server  # many files at once: see there

        self.http = Server(("127.0.0.1", 0), handler)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.site = f"http://127.0.0.1:{self.http.server_address[1]}/"
        port = free_port()
        self.edit = subprocess.Popen([*termloom(), "edit", "--port", str(port), "--no-browser"], cwd=project,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.editor = f"http://localhost:{port}/edit/"
        for _ in range(150):
            try:
                urllib.request.urlopen(self.editor, timeout=1)
                break
            except OSError:
                time.sleep(0.2)
        else:
            sys.exit("termloom edit did not start")

    def url(self, where: str, path: str) -> str:
        return self.editor + path if where == "editor" else self.site + path

    def close(self):
        self.http.shutdown()
        self.edit.terminate()
        self.edit.wait(10)


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def browser(p):
    try:
        return p.chromium.launch(channel="chrome")
    except Exception:  # no Google Chrome: Playwright's own
        return p.chromium.launch()


def settle(page) -> None:
    """Wait until what the page works out in the background is shown (aria-busy gone), at most 20 s."""
    page.wait_for_load_state("networkidle")
    try:
        page.wait_for_function("() => !document.querySelector('[aria-busy=true]')", timeout=20000)
    except Exception:
        pass
    page.wait_for_timeout(300)


def take(ctx, servers: Servers, shot: Shot) -> None:
    page = ctx.new_page()
    page.goto(servers.url("site" if shot.where == "site-editor" else shot.where, shot.path))
    page.wait_for_selector(shot.ready, timeout=30000)
    settle(page)
    if shot.before:
        shot.before(page)
    page.add_style_tag(content="*, *::before, *::after { caret-color: transparent !important; transition: none !important; animation: none !important; }")
    missing = page.evaluate(CALLOUTS_JS, [[c[0], str(i + 1), c[2] if len(c) > 2 else None]
                                          for i, c in enumerate(shot.callouts)])
    if missing:
        sys.exit(f"{shot.name}: no element for callout {', '.join(missing)}; update SHOTS in scripts/screens.py")
    target = OUT / f"{shot.name}.png"
    if shot.clip:
        box = page.locator(shot.clip).first.bounding_box()
        scroll = page.evaluate("() => [scrollX, scrollY]")
        m = shot.margin
        clip = {"x": max(0, box["x"] + scroll[0] - m), "y": max(0, box["y"] + scroll[1] - m),
                "width": box["width"] + 2 * m, "height": box["height"] + 2 * m}
        page.screenshot(path=str(target), clip=clip, full_page=True)
    else:
        page.screenshot(path=str(target))
    page.close()
    print(f"  {target.relative_to(ROOT)} ({target.stat().st_size // 1024} KB)")
    print(f"    alt: {shot.alt}")
    for i, c in enumerate(shot.callouts):
        print(f"    {i + 1}. {c[1]}")


def check(ctx, servers: Servers, module: str, term: str, width: int) -> list[str]:
    """What overflows on the check's pages, in a window `width` wide (below 600: the website only, as on a
    phone; the editor is made for bigger screens)."""
    problems = []
    pages = [("site", p.format(module=module, term=term)) for p in CHECK_SITE]
    if width >= 600:
        pages += [("editor", p.format(module=module, term=term)) for p in CHECK_EDITOR]
    page = ctx.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e).splitlines()[0][:160]))
    pending: set[str] = set()  # requests not answered yet: what a page that never shows waits for
    page.on("request", lambda r: pending.add(r.url))
    page.on("requestfinished", lambda r: pending.discard(r.url))
    page.on("requestfailed", lambda r: pending.discard(r.url))
    for where, path in pages:
        errors.clear()
        t0 = time.time()
        page.goto(servers.url(where, path))
        if where == "editor":
            try:
                page.wait_for_selector("#ed-content > *:not(.muted)", timeout=60000)
            except Exception:
                shown = page.evaluate("() => document.querySelector('#ed-content')?.innerText.slice(0, 80)")
                problems.append(f"{where} {path} ({width}px): not shown after 60 s; it says {shown!r}"
                                + (f"; errors: {'; '.join(errors)}" if errors else "")
                                + (f"; still waiting for {', '.join(sorted(u.split('/edit/')[-1] for u in pending))}" if pending else ""))
                continue
        settle(page)
        if time.time() - t0 > 10:
            print(f"  {where} {path}: {time.time() - t0:.0f} s")
        for p in page.evaluate(OVERFLOW_JS):
            problems.append(f"{where} {path} ({width}px): {p}")
    page.close()
    return problems


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--shots", action="store_true", help="only the screenshots")
    ap.add_argument("--check", action="store_true", help="only the check")
    ap.add_argument("--only", help="screenshots with these names, separated by commas")
    ap.add_argument("--big", type=int, default=5000, help="terms in the big module of the check (default 5000)")
    args = ap.parse_args()
    from playwright.sync_api import sync_playwright

    shots = [s for s in SHOTS if not args.only or s.name in args.only.split(",")]
    problems: list[str] = []
    with sync_playwright() as p, tempfile.TemporaryDirectory(prefix="termloom-screens-") as tmp:
        b = browser(p)
        if not args.check:
            print("Screenshots")
            where = Path(tmp) / "demo"
            where.mkdir()
            servers = Servers(project_copy(where), where)
            try:
                ctx = b.new_context(viewport=WINDOW, device_scale_factor=SCALE, color_scheme="light",
                                    reduced_motion="reduce", locale="en-GB")
                OUT.mkdir(parents=True, exist_ok=True)
                for shot in shots:
                    take(ctx, servers, shot)
                ctx.close()
            finally:
                servers.close()
        if not args.shots:
            for label, big, module, term in [("the demo", 0, "shipping", "pallet"),
                                             (f"a module of {args.big:,} terms", args.big, "big", None)]:
                print(f"Checking {label}")
                where = Path(tmp) / f"check-{big}"
                where.mkdir()
                project = project_copy(where, big)
                if term is None:
                    term = sorted(f.stem for f in (project / "vocab" / module).glob("b-*.ttl"))[0]
                servers = Servers(project, where)
                try:
                    for width in (WINDOW["width"], 390):  # a laptop, and a phone (the website only)
                        ctx = b.new_context(viewport={"width": width, "height": 800}, color_scheme="light")
                        problems += check(ctx, servers, module, term, width)
                        ctx.close()
                finally:
                    servers.close()
        b.close()
    if problems:
        print(f"\n{len(problems)} problem{'s' if len(problems) != 1 else ''}:")
        for line in problems:
            print("  " + line)
        return 1
    if not args.shots:
        print("No text runs out of its box.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
