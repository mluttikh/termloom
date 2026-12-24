"""Whether the vocabulary's website and the data's look like one: the same frame, in light, dark and on a phone.

    uv run --group screens python scripts/same_frame.py                  # the two example websites, as published
    uv run --group screens python scripts/same_frame.py --out DIR        # and keep the pictures, side by side
    uv run --group screens python scripts/same_frame.py --from FOLDER    # as built on this computer: a folder with
                                                                         # acme-logistics-demo/ and acme-logistics-mart-demo/

It opens a term and the table that holds it, and measures what is around them as the browser draws it: the top bar, the
switch between Vocabulary and Data, the search, the theme, where you are, the fact box, On this page and the footer. A
size, a colour or a place that differs is a problem, and so is text that runs out of its box or is too faint. It also
goes from one to the other with the switch, and looks whether the theme you chose comes along.

The two are made by two tools, termloom and varda, which share the design kit (docs/design-kit). So a difference means
that one of them has a newer kit. It is not part of CI, where a change to the frame would fail until varda has it too:
.github/workflows/same-frame.yml runs it once a week.
"""

from __future__ import annotations

import argparse
import base64
import mimetypes
import sys
from pathlib import Path
from urllib.parse import unquote, urlparse

from playwright.sync_api import sync_playwright
from screens import CONTRAST_JS, OVERFLOW_JS, browser

VOCABULARY = "https://mluttikh.github.io/acme-logistics-demo/"
DATA = "https://mluttikh.github.io/acme-logistics-mart-demo/"
VIEWS = [("light", 1280, 900), ("dark", 1280, 900), ("light", 375, 800), ("dark", 375, 800)]

# What each part looks like: its place and size (whole pixels) and the styles that show. `wide` holds only beside a
# page on a computer: on a phone the vocabulary has one row more in its top bar, and the parts are below each other.
LOOK_JS = """(phone) => {
  const box = (e) => { const r = e.getBoundingClientRect(); return {x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width),
    h: Math.round(r.height), right: Math.round(document.documentElement.clientWidth - r.right)}; };
  const PARTS = {
    page: ['body', [], ['fontFamily', 'fontSize', 'color', 'lineHeight']],
    'top bar': ['header.top', ['x', 'y', 'w', ...(phone ? [] : ['h'])], ['backgroundColor', 'borderBottomColor', 'position']],
    name: ['.brand', ['x', ...(phone ? [] : ['y'])], ['fontSize', 'fontWeight', 'color']],
    switch: ['.site-switch', ['w', 'h', ...(phone ? ['right'] : ['y'])], ['fontSize', 'borderTopColor', 'borderRadius']],
    'switch, where you are': ['.site-switch [aria-current]', ['h'], ['backgroundColor', 'color', 'fontWeight']],
    search: ['#q', ['right', 'w', 'h', ...(phone ? [] : ['y'])], ['fontSize', 'backgroundColor', 'borderTopColor', 'borderRadius']],
    'theme button': ['.theme-toggle', ['right', 'w', 'h', 'y'], ['display', 'fontSize', 'color']],
    'where you are': ['.crumbs', ['x', ...(phone ? [] : ['y'])], ['fontSize', 'color']],
    title: ['h1', [], ['fontSize', 'fontWeight', 'color']],
    card: ['.entity .card-top, .intro.sheet', ['x', 'w', ...(phone ? [] : ['y'])], ['backgroundColor', 'borderTopColor', 'borderRadius']],
    'fact box': ['.facts-box', phone ? [] : ['x', 'y', 'w'], ['fontSize', 'borderTopColor', 'borderRadius']],
    'on this page': ['.rail', phone ? [] : ['x', 'w'], ['display', 'fontSize']],
    footer: ['.foot', ['x'], ['fontSize', 'color', 'display']],
    'theme, in the footer': ['.theme-switch', ['w', 'h'], ['fontSize', 'borderTopColor']],
  };
  const out = {};
  for (const [name, [at, places, styles]] of Object.entries(PARTS)) {
    const e = document.querySelector(at);
    if (!e) { out[name] = null; continue; }
    const s = getComputedStyle(e), b = box(e);
    out[name] = Object.fromEntries([...places.map((k) => [k, b[k]]), ...styles.map((k) => [k, s[k]])]);
  }
  return out;
}"""
SIDE_BY_SIDE = """<body style="margin:0;display:flex;gap:12px;background:#888">{}</body>"""


def serve(folder: Path):
    """Answer for the two websites from the folder, at the addresses they will have."""
    def answer(route) -> None:
        file = folder / unquote(urlparse(route.request.url).path).lstrip("/")
        file = file / "index.html" if file.is_dir() else file
        if file.is_file():
            route.fulfill(body=file.read_bytes(), content_type=mimetypes.guess_type(file.name)[0] or "application/octet-stream")
        else:
            route.fulfill(status=404, body="")
    return answer


def differences(ours: dict, theirs: dict) -> list[str]:
    """Each part that isn't the same on both, and how."""
    out = []
    for part, mine in ours.items():
        other = theirs[part]
        if mine is None or other is None:
            if mine != other:
                out.append(f"{part}: only on the {'vocabulary' if mine else 'data'} website")
            continue
        out += [f"{part}: {key} is {mine[key]} for the vocabulary and {other[key]} for the data"
                for key in mine if mine[key] != other[key]
                and not (isinstance(mine[key], int) and abs(mine[key] - other[key]) <= 1)]  # a rounded pixel
    return out


def main() -> int:
    ask = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    ask.add_argument("--vocabulary", default=VOCABULARY, help="the address of the vocabulary's website")
    ask.add_argument("--data", default=DATA, help="the address of the data's website")
    ask.add_argument("--term", default="c/shipment.html", help="a term's page")
    ask.add_argument("--table", default="tables/shipment.html", help="the page of a table that holds it")
    ask.add_argument("--from", dest="folder", type=Path, help="take both websites from this folder instead")
    ask.add_argument("--out", type=Path, help="keep the pictures here")
    args = ask.parse_args()
    pages = {"vocabulary": args.vocabulary + args.term, "data": args.data + args.table}
    problems: list[str] = []
    with sync_playwright() as p:
        chrome = browser(p)
        for theme, width, height in VIEWS:
            where = f"{theme}, {'phone' if width < 600 else 'computer'}"
            ctx = chrome.new_context(viewport={"width": width, "height": height}, color_scheme=theme)
            if args.folder:
                ctx.route("**/*", serve(args.folder))
            looks, shots = {}, []
            for name, address in pages.items():
                page = ctx.new_page()
                page.on("pageerror", lambda e, name=name, where=where, to=problems: to.append(f"{name} ({where}): {e}"))
                page.goto(address)
                page.evaluate("document.fonts.ready")
                page.wait_for_timeout(200)  # the menu line fits itself to the window
                looks[name] = page.evaluate(LOOK_JS, width < 600)
                problems += [f"{name} ({where}): {x}" for x in page.evaluate(OVERFLOW_JS) + page.evaluate(CONTRAST_JS)]
                shots.append(page.screenshot())
            problems += [f"{x} ({where})" for x in differences(looks["vocabulary"], looks["data"])]
            if args.out:
                args.out.mkdir(parents=True, exist_ok=True)
                both = chrome.new_page(viewport={"width": 2 * width + 12, "height": height})
                both.set_content(SIDE_BY_SIDE.format("".join(
                    f'<img width="{width}" src="data:image/png;base64,{base64.b64encode(s).decode()}">' for s in shots)))
                both.screenshot(path=args.out / f"{where.replace(', ', '-')}.png")
                both.close()
            ctx.close()
        # There and back with the switch, in the theme chosen on the first.
        ctx = chrome.new_context(viewport={"width": 1280, "height": 900}, color_scheme="light")
        if args.folder:
            ctx.route("**/*", serve(args.folder))
        page = ctx.new_page()
        page.goto(pages["vocabulary"])
        page.locator(".theme-switch [data-theme-choice=dark]").click()
        one_address = urlparse(args.vocabulary).netloc == urlparse(args.data).netloc
        for link, address in (("Data", args.data), ("Vocabulary", args.vocabulary)):
            page.locator(".site-switch").get_by_text(link, exact=True).click()
            page.wait_for_load_state()
            if not page.url.startswith(address):
                problems.append(f"{link} in the switch goes to {page.url}, not to {address}")
            if one_address and page.evaluate("document.documentElement.dataset.theme") != "dark":
                problems.append(f"the dark theme didn't come along to {page.url}")
        chrome.close()
    print("\n".join(problems) or "The vocabulary's website and the data's have the same frame.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
