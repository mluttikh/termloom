"""The docs' screenshots, and a check that no text runs out of its box.

    uv run --group screens python scripts/screens.py                 # screenshots, then the check
    uv run --group screens python scripts/screens.py --shots         # only the screenshots
    uv run --group screens python scripts/screens.py --check         # only the check
    uv run --group screens python scripts/screens.py --only term-page,quick-add
    uv run --group screens python scripts/screens.py --out /tmp/screens   # elsewhere: as CI does

Screenshots: the demo project (examples/acme-logistics) is copied to a temporary folder and given one
commit on a fixed date, so the pages show the same dates each run. Its website is built and served,
`termloom edit` runs on it, and each screen in SHOTS is opened, marked with numbered circles (its
callouts) and saved as docs/assets/screens/<name>.png. A callout whose element is gone stops the run,
so a changed screen can't leave a picture pointing at nothing. The numbers are explained in the docs
page under each picture; the run prints them.

The check: the same pages, and the same pages for a copy with a module of 5,000 terms, are looked
over for text wider than its box (a count that runs into the words beside it), for pages wider than
the window, and for text too faint on what is behind it (WCAG 2 contrast, as the browser draws it). In the
Connections pictures: text outside its box or smaller than 11px, and on the website a picture that doesn't fit; and in the editor, that the picture's zoom
buttons go the right way and keep the selected box in view, and that the icon beside a form copies its file (as on a page of the website). In a narrow window: that the editor starts with the
page and the button with the module's name opens the sidebar at the open term. It opens them in a laptop window and a 360px phone (the website only), in the light and the dark theme,
and fails when it finds anything. CI runs it on every push.

Uses Google Chrome when it is installed, otherwise Playwright's own Chromium (install it once with
`uv run --group screens playwright install chromium`). Run the screenshots when a screen changes; the
pictures are committed with the docs.
"""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import os
import random
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "examples" / "acme-logistics"
OUT = ROOT / "docs" / "assets" / "screens"
WINDOW = {"width": 1280, "height": 800}
PHONE = 360  # the narrowest phone the check opens the website on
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
    height: int | None = None  # only the top of the window
    before: Callable | None = None  # what to do first, with the page


def _whole_side(page) -> None:
    """The column at the side of a page in full: it scrolls by itself, so the picture would miss its lower part."""
    page.add_style_tag(content=".concept-side { max-height: none !important; overflow: visible !important; }")


def _type_name(page):
    page.click("#ed-new")
    page.wait_for_selector("dialog.ed-panel[open]")
    page.fill("dialog.ed-panel input.ed-input", "Pallet collar")
    page.wait_for_timeout(600)


SHOTS = [
    Shot("website", "site", "c/pallet.html", ".card-top",
         "The page of the term Pallet on the website of a vocabulary: its definition and other names, its place among the other "
         "terms, and who looks after it. For the first page of the docs and the README, so without numbers.", height=560),
    Shot("term-page", "site", "c/pallet.html", ".card-top",
         "A term's page on the website: the module's tree, a card with the name and definition, then its "
         "connections; on the right the facts about it, the parts of the page and the feedback panel.",
         [(".card-top", "The card: the name, how settled it is, its identifier, the definition and other names. "
                        "Above it, the two views of a word that is also a class."),
          (".facts-box", "The facts: its module, who looks after it, when it changed and what it is in the standards; Use this "
                         "page copies it as Markdown, gives it as data and opens its file on GitHub."),
          (".part-use h2", "Connections: its broader, narrower and related terms, each said once."),
          ("aside.feedback", "Ask a question, comment, or suggest a change; and, when the term is under "
                             "review, Looks good or Needs a change."),
          ("header .search", "Search names, other names and definitions.")]),
    Shot("feedback-panel", "site", "c/pallet.html", "aside.feedback",
         "The feedback panel on a term's page.",
         [(".rv-banner", "Under review: one click to say whether it looks good."),
          (".fb-buttons .btn.primary", "Ask or comment: something is unclear, wrong or missing."),
          (".fb-buttons .btn:not(.primary)", "Suggest a change: your own wording, in a short form.")],
         clip="aside.feedback", before=_whole_side),
    Shot("review-page", "site", "r/warehousing-2027.html", ".rv-list",
         "A review page: the terms to look at, each with Looks good and Needs a change.",
         [(".rv-intro", "What is asked, and by when."),
          (".rv-item .rv-buttons", "One click per term; add a sentence when something needs a change.")]),
    Shot("editor-form", "editor", "#term=pallet&edit", ".ed-form",
         "The editor's form for a term: the essentials open, the other sections folded to one line.",
         [(".ed-form .ed-section > h2", "A section. The essentials are open; further down, the others are folded to one line that says what they hold."),
          (".ed-explain-all", "Explanations: of every field, also of what is filled in.", "below"),
          ("#ed-palette-btn", "Find a term, a class or an action (⌘K or /).", "below"),
          (".ed-switch", "Pick a module; the tree below has its terms, from general to specific.", "right"),
          ("#ed-inspector .ed-tabs", "The page as the website will show it, as you type; the file and the checks are beside it.", "corner")]),
    Shot("quick-add", "editor", "#module=shipping", "#ed-new",
         "Adding a term: a short panel with name, definition and broader term.",
         [("dialog.ed-panel input.ed-input", "The name; the panel says when a term with a close name exists.", "corner"),
          ("dialog.ed-panel .ed-live", "In short: how the term will read, as you type.", "corner"),
          ("dialog.ed-panel .ed-actions", "Add it, or add it and fill in more details.", "corner")],
         clip="dialog.ed-panel", margin=0, before=_type_name),
    Shot("workspace", "editor", "#workspace", ".ed-queues:not([aria-busy])",
         "The Workspace: the Inbox with what needs you, then what the checks find, and your saved views and modules.",
         [(".ed-inbox", "The Inbox: what people asked or suggested, and on GitHub the proposals that need you."),
          (".ed-ws-side h2", "Your work: what you opened last, the saved views and the modules."),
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
CHECK_SITE = ["index.html", "m/{module}.html", "m/{module}/progress.html", "c/{term}.html", "c/{broad}.html",
              "o/TransportMode.html", "o/usesTransportMode.html", "c/last-mile-delivery.html",  # long labels and a long web address
              "data/logistics-mart.html", "data/logistics-mart/mart.fct_shipment.html", "progress.html", "reviews.html", "terms-by-subject.html", "feedback.html"]
CHECK_EDITOR = ["#workspace", "#module={module}", "#table={module}", "#board={module}", "#term={term}&edit",
                "#term={term}&read", "#term={broad}&read", "#articles={module}", "#articletodo", "#settings", "#reorganise",
                "#newclass={module}", "#newproperty={module}", "#module={module} n", "#term={term}&read /"]  # then a key: n the + New term panel, / the palette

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
    if (s.display === 'inline' || s.display === 'none' || el.clientWidth <= 1) continue;  // 1px: for screen readers only
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (el.scrollWidth > el.clientWidth + 1 && !clipped(el.parentElement || el))
      found.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : ''}: "${el.textContent.trim().slice(0, 40)}" needs ${el.scrollWidth}px, has ${el.clientWidth}px`);
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) found.push(`the page is ${document.documentElement.scrollWidth}px wide in a ${innerWidth}px window`);
  return found.slice(0, 10);
}"""


# In a Connections picture (lens.js): a box's text outside the box, which is sized without a browser, and text
# smaller than its floor; on the website, a picture that doesn't fit and scrolls sideways. Zoomed by nobody yet, so what a reader sees first.
PICTURE_JS = """() => {
  const found = [];
  for (const svg of document.querySelectorAll('svg.lens')) {
    if (!svg.getClientRects().length) continue;
    const size = 12.5 * svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    if (size < 10.9) found.push(`the picture's text is ${size.toFixed(1)}px`);
    const place = svg.closest('.lens-scroll');
    if (place && place.scrollWidth > place.clientWidth + 1) found.push(`the picture is ${place.scrollWidth}px wide in a place of ${place.clientWidth}px`);
    for (const g of svg.querySelectorAll('.lens-n')) {
      const box = g.querySelector('rect').getBBox();
      for (const el of g.querySelectorAll('text, circle')) {
        const b = el.getBBox();
        if (b.x < box.x + 1 || b.x + b.width > box.x + box.width - 1)
          found.push(`"${el.textContent || 'the draft circle'}" is outside its box in the picture (${Math.round(b.width)}px in ${Math.round(box.width)}px)`);
      }
    }
  }
  return found.slice(0, 10);
}"""

# The editor's zoom buttons, from the size a picture starts at: what each press does.
ZOOM_JS = """() => {
  const pane = document.querySelector('.lens-pane'), found = [];
  const press = (name) => document.querySelector(`.lens-tools [aria-label="${name}"]`).click();
  const width = () => pane.querySelector('svg').getBoundingClientRect().width;
  const seen = () => { const b = pane.querySelector('.lens-selected rect').getBoundingClientRect(), p = pane.getBoundingClientRect();
    return b.left >= p.left - 1 && b.right <= p.right + 1 && b.top >= p.top - 1 && b.bottom <= p.bottom + 1; };
  if (!seen()) found.push('the selected box is out of view at first');
  for (const [name, way] of [...Array(4).fill(['Zoom in', 1]), ...Array(8).fill(['Zoom out', -1]), ['Zoom in', 1]]) {
    const was = width();
    press(name);
    if ((width() - was) * way < -0.5) found.push(`${name} went the other way, from ${Math.round(was)}px wide to ${Math.round(width())}px`);
    if (!seen()) found.push(`${name} put the selected box out of view`);
  }
  document.querySelector('.lens-tools [title="Show it as it was at first"]').click();
  return [...new Set(found)];
}"""


# Controls without a name people can read or hear: a button, link, select or box with no words, label,
# aria-label or title. An icon never names a control (icons are aria-hidden), so a control with only an icon
# is found here too.
NAMES_JS = """() => {
  const found = [];
  const named = (el) => {
    if ((el.getAttribute('aria-label') || '').trim() || (el.getAttribute('title') || '').trim()) return true;
    if (el.getAttribute('aria-labelledby')) return el.getAttribute('aria-labelledby').split(/\\s+/).some((id) => document.getElementById(id)?.textContent.trim());
    if (el.matches('input, select, textarea')) return !!(el.labels && [...el.labels].some((l) => l.textContent.trim())) || !!(el.placeholder || '').trim();
    const words = [...el.querySelectorAll('*')].filter((c) => c.closest('[aria-hidden=true]')).reduce((t, c) => t.replace(c.textContent, ''), el.textContent);
    return !!words.trim() || [...el.querySelectorAll('img[alt]')].some((i) => i.alt.trim());
  };
  for (const el of document.body.querySelectorAll('button, a[href], summary, select, textarea, input:not([type=hidden]), [role=button]')) {
    if (el.closest('[hidden], dialog:not([open]), [aria-hidden=true]') || !el.getClientRects().length) continue;
    if (!named(el)) found.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : ''} in ${el.parentElement?.className || el.parentElement?.tagName.toLowerCase()}`);
  }
  return [...new Set(found)].slice(0, 10);
}"""


# Krug's trunk test, on every editor screen: the vocabulary's name, the page's title, where you are (the module,
# or the path down to the term) and the way to search are in view.
TRUNK_JS = """() => {
  const seen = (el) => !!el && !!el.getClientRects().length && getComputedStyle(el).visibility === 'visible' && el.textContent.trim() !== '';
  const missing = [];
  if (!seen(document.querySelector('#ed-title'))) missing.push("the vocabulary's name");
  if (![...document.querySelectorAll('#ed-content h1, #ed-content h2')].some(seen)) missing.push("the page's title");
  if (!['#ed-module-btn', '#ed-browse'].some((s) => seen(document.querySelector(s))) && ![...document.querySelectorAll('.ed-crumbs, .crumbs')].some(seen)) missing.push('where you are');
  if (!seen(document.querySelector('#ed-palette-btn'))) missing.push('search');
  return missing;
}"""


# Text that is too faint on what is behind it, as the browser draws it: the colours the stylesheets give
# and those scripts and inline styles set (tests/test_contrast.py reads the stylesheets only). WCAG 2:
# 4.5:1, or 3:1 for large text (24px, or 18.66px bold). Text over a picture or a gradient, inside an SVG,
# in a disabled control or visually hidden is left out.
CONTRAST_JS = """() => {
  const rgba = (c) => {
    let m = c.match(/^rgba?\\(([\\d.]+),? ([\\d.]+),? ([\\d.]+)(?:,? \\/? ?([\\d.]+%?))?\\)$/);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]];
    m = c.match(/^color\\(srgb ([\\d.e-]+) ([\\d.e-]+) ([\\d.e-]+)(?: \\/ ([\\d.]+))?\\)$/);
    if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : +m[4]];
    return null;
  };
  const over = (top, under) => { const a = top[3]; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1); };
  const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  // What is behind an element: its own background and its ancestors', laid over each other; null when a
  // picture or gradient is among them, or a colour that can't be read.
  const behind = (el) => {
    const layers = [];
    for (let a = el; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.backgroundImage !== 'none') return null;
      const c = rgba(s.backgroundColor);
      if (!c) return null;
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    let base = matchMedia('(prefers-color-scheme: dark)').matches && !layers.some((l) => l[3] >= 1) ? [0, 0, 0, 1] : [255, 255, 255, 1];
    for (const l of layers.reverse()) base = over(l, base);
    return base;
  };
  const found = new Map();
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('svg, .tl-callout, [hidden], dialog:not([open]), [aria-hidden=true], :disabled, [aria-disabled=true]')) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue;
    const s = getComputedStyle(el);
    if (s.visibility !== 'visible' || s.display === 'none') continue;
    let op = 1; for (let a = el; a; a = a.parentElement) op *= +getComputedStyle(a).opacity;
    if (op === 0) continue;
    const bg = behind(el), fg0 = rgba(s.color);
    if (!bg || !fg0) continue;
    const fg = over([fg0[0], fg0[1], fg0[2], fg0[3] * op], bg);
    const [l1, l2] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const ratio = (l1 + 0.05) / (l2 + 0.05);
    const size = parseFloat(s.fontSize), bold = +s.fontWeight >= 700;
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
    if (ratio + 0.005 >= need) continue;
    const name = el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).join('.') : '');
    const key = `${name} ${hex(fg)} ${hex(bg)}`;
    if (!found.has(key)) found.set(key, `${name}: "${el.textContent.trim().slice(0, 30)}" is ${ratio.toFixed(2)}:1, needs ${need}:1 (${hex(fg)} on ${hex(bg)})`);
  }
  return [...found.values()].slice(0, 10);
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
    return [sys.executable, "-c", "import sys; from termloom.apps.cli import main; sys.exit(main())"]


def project_copy(where: Path, big: int = 0, drafts: bool = False) -> Path:
    """The demo project in `where`, with one commit on a fixed date; with `big`, a module of that many terms; with
    `drafts`, more shipping units (add_drafts)."""
    dst = where / "project"
    shutil.copytree(DEMO, dst, ignore=shutil.ignore_patterns(".git", "_site", "site", "__pycache__", ".cache"))
    keep_table_page(dst)
    if big:
        add_big_module(dst, big)
    if drafts:
        add_drafts(dst)
    env = {**os.environ, "GIT_AUTHOR_NAME": "Example Steward", "GIT_AUTHOR_EMAIL": "steward@example.org",
           "GIT_COMMITTER_NAME": "Example Steward", "GIT_COMMITTER_EMAIL": "steward@example.org",
           "GIT_AUTHOR_DATE": "2026-12-01T10:00:00+01:00", "GIT_COMMITTER_DATE": "2026-12-01T10:00:00+01:00"}
    run(["git", "init", "-q", "-b", "main"], dst)
    run(["git", "add", "-A"], dst)
    run(["git", "commit", "-q", "--no-gpg-sign", "-m", "The Acme Logistics vocabulary"], dst, env=env)
    return dst


def keep_table_page(project: Path) -> None:
    """The data mart has a website of its own, where its tables have their pages. Take the page of one away, so the
    website here has a table page to look at."""
    path = project / "data" / "logistics-mart.bindings.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    for t in manifest["tables"]:
        if t["name"] == "mart.fct_shipment":
            t.pop("page", None)
    path.write_text(json.dumps(manifest, indent=1), encoding="utf-8")


def add_drafts(project: Path) -> None:
    """More shipping units for the check: a long row under Shipping unit, with drafts that have a short name and
    narrower terms (the line under the name is then the widest), a name in capitals and one in Chinese."""
    head = ("@prefix acme: <https://example.org/acme/def/> .\n@prefix adms: <http://www.w3.org/ns/adms#> .\n"
            "@prefix admsstatus: <http://purl.org/adms/status/> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n\n")
    for tid, name, broader, status in [
            ("bag", "Bag", "shipping-unit", "UnderDevelopment"), ("mail-bag", "Mail bag", "bag", "UnderDevelopment"),
            ("bulk-bag", "Bulk bag", "bag", "UnderDevelopment"), ("air-device", "AIR CARGO UNIT LOAD DEVICE", "shipping-unit", "UnderDevelopment"),
            ("box", "集装箱运输单位的种类", "shipping-unit", "Completed"), ("bin", "Bin", "shipping-unit", "Deprecated"),
            ("small-bin", "Small bin", "bin", "UnderDevelopment"), ("crate", "Crate", "shipping-unit", "Completed"),
            ("bulk-container", "Intermediate bulk container", "shipping-unit", "UnderDevelopment")]:
        (project / "vocab" / "shipping" / f"{tid}.ttl").write_text(
            head + f'acme:{tid} a skos:Concept ;\n    skos:prefLabel "{name}"@en ;\n'
            f'    skos:definition "A made-up shipping unit, to see how a long row looks."@en ;\n'
            f"    skos:broader acme:{broader} ;\n    skos:inScheme acme:shipping ;\n    adms:status admsstatus:{status} .\n", encoding="utf-8")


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
                                              '    aim: vocabulary\n    steward: "@mluttikh"\n', 1))


class Servers:
    """The project's website (built and served) and `termloom edit` on it."""

    def __init__(self, project: Path, where: Path):
        self.site_dir = where / "site"
        t0 = time.time()
        run([*termloom(), "build", "--out", str(self.site_dir)], project)
        print(f"  built the website in {time.time() - t0:.0f} s")
        handler = functools.partial(_Quiet, directory=str(self.site_dir))
        from termloom.apps.editing import Server  # many files at once: see there

        self.http = Server(("127.0.0.1", 0), handler)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.site = f"http://127.0.0.1:{self.http.server_address[1]}/"
        self.project, self.log = project, where / "edit.log"
        self.start_editor()

    def start_editor(self):
        """`termloom edit`, with Python's fault handler on: stuck(), when it doesn't answer, shows where it is."""
        port = free_port()
        env = {**os.environ, "PYTHONFAULTHANDLER": "1"}
        self.edit = subprocess.Popen([*termloom(), "edit", "--port", str(port), "--no-browser"], cwd=self.project,
                                     stdout=subprocess.DEVNULL, stderr=self.log.open("ab"), env=env)
        self.editor = f"http://localhost:{port}/edit/"
        for _ in range(150):
            try:
                urllib.request.urlopen(self.editor, timeout=1)
                break
            except OSError:
                time.sleep(0.2)
        else:
            sys.exit("termloom edit did not start")

    def stuck(self):
        """The editor didn't answer: what its threads were doing (SIGABRT makes the fault handler print them) and
        how much memory was free, then a new one."""
        print("    (termloom edit didn't answer in time; where its threads were, then a new one:)")
        if hasattr(signal, "SIGABRT") and self.edit.poll() is None:
            self.edit.send_signal(signal.SIGABRT)
            try:
                self.edit.wait(10)
            except subprocess.TimeoutExpired:
                self.edit.kill()
                self.edit.wait()
        print("\n".join("      " + line for line in self.log.read_text(errors="replace").splitlines()[-80:]))
        meminfo = Path("/proc/meminfo")
        if meminfo.exists():
            print("      " + " · ".join(line for line in meminfo.read_text().splitlines() if line.startswith(("MemAvailable", "SwapFree"))))
        self.start_editor()

    def url(self, where: str, path: str) -> str:
        return self.editor + path if where == "editor" else self.site + path

    def close(self):
        self.http.shutdown()
        self.edit.terminate()
        try:
            self.edit.wait(10)
        except subprocess.TimeoutExpired:
            print("    (termloom edit didn't stop; killed)")
            self.edit.kill()
            self.edit.wait()


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def browser(p):
    try:
        return p.chromium.launch(channel="chrome")
    except Exception:  # no Google Chrome: Playwright's own
        return p.chromium.launch()


def settle(page) -> None:
    """Wait until what the page works out in the background is shown (aria-busy gone), at most 20 s. The network
    quiet first, at most 15 s: a request that never ends (CI's browser once kept one open) is said, not fatal."""
    try:
        page.wait_for_load_state("networkidle", timeout=15000)
    except Exception:
        busy = page.evaluate("() => performance.getEntriesByType('resource').filter((r) => !r.responseEnd).map((r) => r.name)")
        print(f"    (the network didn't go quiet in 15 s{': ' + ', '.join(busy) if busy else ''}; going on)")
    try:
        page.wait_for_function("() => !document.querySelector('[aria-busy=true]')", timeout=20000)
    except Exception:
        pass
    page.wait_for_timeout(300)


def take(ctx, servers: Servers, shot: Shot, out: Path = OUT) -> None:
    page = ctx.new_page()
    from playwright.sync_api import TimeoutError as PlaywrightTimeout

    # Not the load event, which waits for every last resource: each shot waits for what it shows (ready).
    where = "site" if shot.where == "site-editor" else shot.where
    try:
        page.goto(servers.url(where, shot.path), wait_until="domcontentloaded")
    except PlaywrightTimeout:
        if where != "editor":
            raise
        servers.stuck()  # once: a second time, it fails
        page.goto(servers.url(where, shot.path), wait_until="domcontentloaded")
    page.wait_for_selector(shot.ready, timeout=30000)
    settle(page)
    if shot.before:
        shot.before(page)
    page.add_style_tag(content="*, *::before, *::after { caret-color: transparent !important; transition: none !important; animation: none !important; }")
    missing = page.evaluate(CALLOUTS_JS, [[c[0], str(i + 1), c[2] if len(c) > 2 else None]
                                          for i, c in enumerate(shot.callouts)])
    if missing:
        sys.exit(f"{shot.name}: no element for callout {', '.join(missing)}; update SHOTS in scripts/screens.py")
    target = out / f"{shot.name}.png"
    if shot.clip:
        box = page.locator(shot.clip).first.bounding_box()
        scroll = page.evaluate("() => [scrollX, scrollY]")
        m = shot.margin
        clip = {"x": max(0, box["x"] + scroll[0] - m), "y": max(0, box["y"] + scroll[1] - m),
                "width": box["width"] + 2 * m, "height": box["height"] + 2 * m}
        page.screenshot(path=str(target), clip=clip, full_page=True)
    elif shot.height:
        page.screenshot(path=str(target), clip={"x": 0, "y": 0, "width": page.viewport_size["width"], "height": shot.height})
    else:
        page.screenshot(path=str(target))
    page.close()
    print(f"  {target.relative_to(ROOT) if target.is_relative_to(ROOT) else target} ({target.stat().st_size // 1024} KB)")
    print(f"    alt: {shot.alt}")
    for i, c in enumerate(shot.callouts):
        print(f"    {i + 1}. {c[1]}")


def browse(page) -> list[str]:
    """The editor in a narrow window (sidebar.js): the page first, and the sidebar when you ask for it."""
    problems = []
    top = page.evaluate("() => document.querySelector('#ed-content').getBoundingClientRect().top")
    if top > 200 or page.is_visible(".ed-side"):
        problems.append(f"the page starts {top:.0f}px down, below the sidebar")
        return problems
    page.click("#ed-browse")
    page.wait_for_timeout(100)
    if not page.evaluate("() => !!document.activeElement?.closest('.ed-side a.current')"):
        problems.append("the module's button didn't open the sidebar at the open term")
    problems += page.evaluate(OVERFLOW_JS)
    page.keyboard.press("Escape")
    if page.is_visible(".ed-side") or not page.evaluate("() => document.activeElement?.id === 'ed-browse'"):
        problems.append("Escape didn't close the sidebar and go back to its button")
    return problems


def sentences(page) -> list[str]:
    """On a new class's form: a rule without a property can't be closed and says why; with one, Done closes it to its sentence,
    a click opens it again, and the list of parts counts it. The same for a check."""
    problems = []
    for button, at, part in [("Rule", "rule-0", "Rules"), ("Check", "check-0", "Checks on data")]:
        page.click(f".ed-add-often button:text-is('{button}')")
        one = page.locator(f"[data-field={at}]")
        if button == "Check":  # leaving the empty check shows what it misses, which may not move the button away from the click
            page.click("button:text-is('Start from the rules')")
            page.wait_for_selector("#ed-toast:has-text('no rules or properties')", timeout=3000)
        one.locator("button:text-is('Done')").click()
        if one.locator(".ed-said").is_visible() or not one.locator(".ed-field-msg.error").count():
            problems.append(f"{button}: one without a property can be closed, or doesn't say what it misses")
        search = one.locator("input").first
        search.click()
        search.type("a")
        page.wait_for_selector(f"[data-field={at}] [role=option]", timeout=3000)
        search.press("Enter")
        one.locator("button:text-is('Done')").click()
        if not one.locator(".ed-said").is_visible() or ":" not in one.locator(".ed-said").inner_text():
            problems.append(f"{button}: Done doesn't close it to a sentence")
        if f"{part}\u00a01" not in page.locator(".ed-index-mini").inner_text():
            problems.append(f"{button}: the list of parts doesn't count it")
        one.locator(".ed-said").click()
        if not one.locator("button:text-is('Done')").is_visible():
            problems.append(f"{button}: a click on the sentence doesn't open it")
    page.click(".ed-actions button:text-is('Cancel')")  # nothing unsaved for the next page
    page.wait_for_selector(".ed-form", state="detached")
    return problems


def leave_form(page) -> list[str]:
    """From a form with its page beside it to the module: that has no page beside it, so it is as wide as the window lets it."""
    page.click("#ed-tab-terms")
    page.wait_for_selector(".ed-guide")
    free = page.evaluate("""() => { const r = (s) => document.querySelector(s).getBoundingClientRect();
      return Math.round(r('.ed-main').right - r('#ed-content').right); }""")
    return [f"after a form, the module's page leaves {free}px empty beside it"] if free > 40 else []


def copy_file(page) -> list[str]:
    """The icon in the corner of a file, beside a form or on a page of the website: it copies the whole file; when the
    browser refuses, the file is selected."""
    problems = []
    if page.query_selector("#ed-inspector"):
        page.click(".ed-inspector .ed-tabs button:text-is('File')")
        page.wait_for_selector(".ed-file .copy-box")
    else:
        page.click("details.expert > summary")
    shown = page.text_content(".copy-box pre")
    for write, got in [("async (text) => { window.copied = text; }", "() => window.copied"),
                       ("async () => { throw new Error('refused'); }", "() => getSelection().toString()")]:
        page.evaluate(f"() => {{ navigator.clipboard.writeText = {write}; }}")
        page.click(".copy-box .copy-icon")
        page.wait_for_timeout(100)
        if (page.evaluate(got) or "").strip() != shown.strip():
            problems.append("Copy didn't give the file")
        if "copied" in write and page.text_content(".copy-box .copy-said") != "Copied":
            problems.append("Copy didn't say that it is done")
    return problems + page.evaluate(OVERFLOW_JS)


def explanations(page) -> list[str]:
    """On a term's form: a filled field doesn't explain itself, an empty one does, and Explanations shows them all; an
    explanation stays as it is while somebody types."""
    name, sources = "[data-field=label] > .ed-hint", "[data-field=sources] > .ed-hint"
    seen = [page.is_visible(name), page.is_visible(sources)]
    typed = page.input_value("[data-field=label] input")
    page.fill("[data-field=label] input", "")
    seen.append(page.is_visible(name))
    page.fill("[data-field=label] input", typed)
    page.click(".ed-explain-all")
    seen += [page.is_visible(name), page.is_visible(".ed-section .ed-help")]
    page.click(".ed-explain-all")
    seen.append(page.is_visible(".ed-section .ed-help"))
    return [] if seen == [False, True, False, True, True, False] else [f"the explanations on the form aren't as they should be: {seen}"]


def find_field(page) -> list[str]:
    """On a property's form, ⌘K finds Domain and Range by the standard name and by everyday words, and goes there; also a
    field that is empty and so under Add, whose search knows the same words."""
    problems = []
    for typed, name in [("domain", "domain"), ("used for", "domain"), ("range", "range"), ("links to", "range"), ("other direction", "inverse")]:
        page.keyboard.press("ControlOrMeta+k")
        page.fill("dialog[open] input", typed)
        option = f"dialog[open] :text('Change the {name}')"
        page.wait_for_selector(option, timeout=3000)
        page.click(option)
        page.wait_for_timeout(100)
        if not page.evaluate(f"() => !!document.activeElement.closest('[data-field={name}]')"):
            problems.append(f"⌘K, {typed}: the field {name} isn't open for typing")
    page.click(".ed-add-field button:text-is('Another field…')")
    page.fill("[aria-label='Find a field']", "follows from")
    page.keyboard.press("Enter")
    if not page.evaluate("() => !!document.activeElement.closest('[data-field=chains]')"):
        problems.append("Add, follows from: the property chain isn't open for typing")
    return problems


def check(ctx, servers: Servers, module: str, term: str, width: int, theme: str = "light", broad: str = "") -> list[str]:
    """What overflows on the check's pages, and text too faint to read, in a window `width` wide (below 600:
    the website only, as on a phone; the editor is made for bigger screens), in the light or dark theme. `broad`: a
    term with many narrower ones, whose picture is wide."""
    problems = []
    names = {"module": module, "term": term, "broad": broad or term}
    pages = [("site", p.format(**names)) for p in CHECK_SITE]
    if width >= 600:
        pages += [("editor", p.format(**names)) for p in CHECK_EDITOR]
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
        path, _, key = path.partition(" ")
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
        if key:
            page.keyboard.press(key)
            page.wait_for_selector("dialog[open]", timeout=5000)
            page.wait_for_timeout(300)
            path += f" then {key}"
        if time.time() - t0 > 10:
            print(f"  {where} {path}: {time.time() - t0:.0f} s")
        at = f"{where} {path} ({width}px, {theme})"
        for p in page.evaluate(OVERFLOW_JS):
            problems.append(f"{at}: {p}")
        for p in page.evaluate(PICTURE_JS):
            problems.append(f"{at}: {p}")
        if where == "editor" and path.endswith("&read"):
            page.wait_for_selector(".lens-pane svg", timeout=20000)
            for p in page.evaluate(ZOOM_JS):
                problems.append(f"{at}: {p}")
        if where == "editor" and width <= 760 and path == f"#term={term}&read":
            problems += [f"{at}: {p}" for p in browse(page)]
        for p in page.evaluate(CONTRAST_JS):
            problems.append(f"{at}: too faint: {p}")
        for p in page.evaluate(NAMES_JS):
            problems.append(f"{at}: no name: {p}")
        if where == "editor" and not key:
            for p in page.evaluate(TRUNK_JS):
                problems.append(f"{at}: not in view: {p}")
        if (where, path) in [("editor", f"#term={term}&edit"), ("site", f"c/{term}.html")]:
            problems += [f"{at}: {p}" for p in copy_file(page)]
        if where == "editor" and width > 760 and path == f"#term={term}&edit":
            problems += [f"{at}: {p}" for p in explanations(page) + leave_form(page)]
        if path.startswith("#newclass=") and width > 760:
            problems += [f"{at}: {p}" for p in sentences(page)]
        if path.startswith("#newproperty="):
            problems += [f"{at}: {p}" for p in find_field(page)]
    page.close()
    return problems


def check_start(ctx, where: Path, width: int, theme: str) -> list[str]:
    """A project without modules: its start screens, and a list of words that goes in."""
    project = where / f"start-{width}-{theme}"
    run([*termloom(), "init", str(project), "--title", "Harbour words", "--base-iri", "https://data.example.com/def/"], where)
    servers, problems = Servers(project, project), []
    page = ctx.new_page()
    page.on("pageerror", lambda e: problems.append(str(e).splitlines()[0][:160]))
    try:
        for path, ready in (("", ".ed-starts"), ("#start=words", ".ed-start-row input"), ("#start=list", "[name=list]")):
            page.goto(servers.url("editor", path))
            page.wait_for_selector(ready, timeout=60000)
            if path == "#start=list":
                page.fill("[name=list]", "Term\tMeaning\tOwner\nPallet\tA flat platform on which goods are stacked.\tme\nQuay\t\t")
                page.wait_for_selector(".ed-start-table", timeout=20000)
            settle(page)
            for js, words in ((OVERFLOW_JS, ""), (CONTRAST_JS, "too faint: "), (NAMES_JS, "no name: ")):
                problems += [words + p for p in page.evaluate(js)]
        page.click(".ed-start [type=submit]")
        page.wait_for_selector("#ed-tree :text('Quay')", state="attached", timeout=20000)  # behind Browse on a phone
        if not (project / "vocab/harbour-words/pallet.ttl").is_file():
            problems.append("the words aren't in the files")
        # Propose, for a project that isn't on GitHub: a version in Git.
        who = ["-c", "user.name=Example Steward", "-c", "user.email=steward@example.org"]
        run(["git", "init", "-q", "-b", "main"], project)
        run(["git", "config", "user.name", "Example Steward"], project)
        run(["git", "config", "user.email", "steward@example.org"], project)
        run(["git", "add", "ontology.yaml"], project)
        run(["git", *who, "commit", "-q", "--no-gpg-sign", "-m", "Start"], project)
        page.click("#ed-changes")
        page.wait_for_selector("#ed-dialog :text('Save a version')", timeout=20000)
        settle(page)
        for js, words in ((OVERFLOW_JS, ""), (CONTRAST_JS, "too faint: "), (NAMES_JS, "no name: ")):
            problems += [words + p for p in page.evaluate(js)]
        page.click("#ed-dialog :text('Save a version')")
        page.wait_for_selector("#ed-dialog :text('Nothing changed since')", timeout=20000)
    finally:
        page.close()
        servers.close()
    return [f"the start of a new project ({width}px, {theme}): {p}" for p in problems]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--shots", action="store_true", help="only the screenshots")
    ap.add_argument("--check", action="store_true", help="only the check")
    ap.add_argument("--on", choices=["demo", "big", "start"], help="check only the demo, the big module, or the start of a new project (to run them side by side)")
    ap.add_argument("--only", help="screenshots with these names, separated by commas")
    ap.add_argument("--out", type=Path, default=OUT, help="where the screenshots go (default docs/assets/screens)")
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
                args.out.mkdir(parents=True, exist_ok=True)
                for shot in shots:
                    take(ctx, servers, shot, args.out.resolve())
                ctx.close()
            finally:
                servers.close()
        if not args.shots and args.on in (None, "start"):
            print("Checking the start of a new project")
            for width, theme in ((WINDOW["width"], "light"), (PHONE, "dark")):
                ctx = b.new_context(viewport={"width": width, "height": 800}, color_scheme=theme)
                problems += check_start(ctx, Path(tmp), width, theme)
                ctx.close()
        if not args.shots:
            for label, big, module, term in [("the demo", 0, "shipping", "pallet"),
                                             (f"a module of {args.big:,} terms", args.big, "big", None)]:
                if args.on and args.on != ("big" if big else "demo"):
                    continue
                print(f"Checking {label}")
                where = Path(tmp) / f"check-{big}"
                where.mkdir()
                project = project_copy(where, big, drafts=not big)
                if term is None:
                    term = min(f.stem for f in (project / "vocab" / module).glob("b-*.ttl"))
                servers = Servers(project, where)
                try:
                    # A laptop and a small phone (the website only), light and dark; the big module light only.
                    # And the editor in narrow windows, the demo only.
                    passes = [(w, t) for w in (WINDOW["width"], PHONE) for t in ("light", "dark") if not big or t == "light"]
                    passes += [] if big else [(700, "light"), (900, "light")]
                    for width, theme in passes:
                        ctx = b.new_context(viewport={"width": width, "height": 800}, color_scheme=theme)
                        problems += check(ctx, servers, module, term, width, theme, "" if big else "shipping-unit")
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
        print("No text runs out of its box or is too faint to read, the pictures' text is 11px or more and their zoom keeps\n"
              "the selected box in view, every control has a name, and every editor screen\n"
              "shows the vocabulary, the page's title, where you are and search.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
