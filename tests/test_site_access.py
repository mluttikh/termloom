"""The website for everyone: every page works without JavaScript (what needs it isn't shown, links take the
place of forms), and passes the checks of Lighthouse's accessibility audit that can be made on the HTML and
CSS alone: names for links, buttons and fields, a language and title, unique ids, headings in order, lists
that are lists, images with text, and enough contrast in light and dark mode."""

import re
from html.parser import HTMLParser
from pathlib import Path

import pytest

from termloom.config import load_config
from termloom.project import load_project
from termloom.site import SiteBuilder

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
CSS = Path(__file__).parent.parent / "src" / "termloom" / "templates" / "site" / "static" / "style.css"
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}


class Node:
    def __init__(self, tag: str, attrs: dict, parent=None):
        self.tag, self.attrs, self.parent, self.children = tag, attrs, parent, []

    def walk(self):
        yield self
        for c in self.children:
            if isinstance(c, Node):
                yield from c.walk()

    def text(self) -> str:
        out = []
        for c in self.children:
            if isinstance(c, str):
                out.append(c)
            elif c.tag == "img":
                out.append(c.attrs.get("alt") or "")
            elif c.attrs.get("aria-hidden") != "true":
                out.append(c.attrs.get("aria-label") or c.text())
        return " ".join(" ".join(out).split())

    def up(self):
        node = self.parent
        while node is not None:
            yield node
            node = node.parent

    def classes(self) -> set[str]:
        return set((self.attrs.get("class") or "").split())


class Tree(HTMLParser):
    def __init__(self, text: str):
        super().__init__(convert_charrefs=True)
        self.root = Node("#document", {})
        self.at = self.root
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        node = Node(tag, {k: v if v is not None else "" for k, v in attrs}, self.at)
        self.at.children.append(node)
        if tag not in VOID:
            self.at = node

    def handle_startendtag(self, tag, attrs):
        self.at.children.append(Node(tag, {k: v if v is not None else "" for k, v in attrs}, self.at))

    def handle_endtag(self, tag):
        node = self.at
        while node is not None and node.tag != tag:
            node = node.parent
        if node is not None and node.parent is not None:
            self.at = node.parent

    def handle_data(self, data):
        self.at.children.append(data)


def problems(page: Path) -> list[str]:
    """What Lighthouse's accessibility audit, and a browser without JavaScript, would find on the page."""
    root = Tree(page.read_text(encoding="utf-8")).root
    nodes = list(root.walk())
    out = []
    html = next(n for n in nodes if n.tag == "html")
    if not html.attrs.get("lang"):
        out.append("html-has-lang")
    if not any(n.tag == "title" and n.text() for n in nodes):
        out.append("document-title")
    if sum(n.tag == "main" for n in nodes) != 1:
        out.append("one main landmark")
    ids = [n.attrs["id"] for n in nodes if n.attrs.get("id")]
    out += [f"duplicate-id {i}" for i in sorted({i for i in ids if ids.count(i) > 1})]
    for n in nodes:
        for ref in ("for", "aria-labelledby", "aria-describedby", "aria-controls"):
            for i in (n.attrs.get(ref) or "").split():
                if i not in ids:
                    out.append(f"{ref} points nowhere: {i}")
    labelled = {n.attrs.get("for") for n in nodes if n.tag == "label"}
    level = 0
    for n in nodes:
        name = n.attrs.get("aria-label") or n.attrs.get("aria-labelledby") or n.text()
        hidden = any(x.attrs.get("aria-hidden") == "true" for x in [n, *n.up()])
        if n.tag == "a" and "href" in n.attrs and not name and not hidden:
            out.append(f"link-name: {n.attrs['href']}")
        if n.tag == "button" and not name:
            out.append(f"button-name: {n.attrs}")
        field = n.tag in ("input", "select", "textarea") and n.attrs.get("type") not in ("hidden", "submit", "button")
        if field and not (n.attrs.get("aria-label") or n.attrs.get("aria-labelledby") or n.attrs.get("id") in labelled
                          or any(x.tag == "label" for x in n.up())):
            out.append(f"label: {n.attrs}")
        if n.tag == "img" and "alt" not in n.attrs:
            out.append(f"image-alt: {n.attrs.get('src')}")
        if n.tag == "svg" and n.attrs.get("aria-hidden") != "true" and not hidden:
            titled = n.attrs.get("aria-label") or n.attrs.get("aria-labelledby") or any(c.tag == "title" for c in n.walk())
            if n.attrs.get("role") != "img" or not titled:
                out.append("svg-img-alt: an image needs role=img and a name, or aria-hidden")
        if n.tag in ("ul", "ol"):
            out += [f"list: <{c.tag}> in <{n.tag}>" for c in n.children if isinstance(c, Node) and c.tag not in ("li", "script", "template")]
        if n.tag == "li" and n.parent.tag not in ("ul", "ol", "menu") and n.parent.attrs.get("role") != "list":
            out.append("listitem: <li> outside a list")
        if n.tag == "dl":
            for c in n.children:
                if isinstance(c, Node) and c.tag not in ("dt", "dd", "div", "script", "template"):
                    out.append(f"definition-list: <{c.tag}> in <dl>")
        if re.fullmatch(r"h[1-6]", n.tag):
            h = int(n.tag[1])
            if h > level + 1 and level:
                out.append(f"heading-order: h{level} then h{h} ({n.text()[:40]})")
            level = h
            if not n.text():
                out.append(f"empty-heading: {n.tag}")
        if (n.attrs.get("tabindex") or "0").lstrip("-").isdigit() and int(n.attrs.get("tabindex") or 0) > 0:
            out.append("tabindex above 0")
        if n.tag == "summary" and not n.text():
            out.append("summary-name")
        if hidden and n.tag in ("a", "button", "input", "select", "textarea") and n.attrs.get("tabindex") != "-1":
            out.append(f"aria-hidden-focus: {n.tag}")
        # Without JavaScript: a button does nothing, unless it submits a form; such controls aren't shown then.
        in_dialog = any(x.tag == "dialog" for x in n.up())
        needs_js = n.tag == "button" or (n.tag == "input" and not any(x.tag == "form" for x in n.up()))
        if needs_js and not in_dialog and not any("js-only" in x.classes() for x in [n, *n.up()]):
            out.append(f"needs JavaScript but is shown without it: <{n.tag}> {n.text()[:40] or n.attrs}")
    return out


def build(tmp_path, endpoint: str = "") -> Path:
    cfg = load_config(DEMO)
    cfg.feedback.endpoint = endpoint
    out = tmp_path / ("bot" if endpoint else "site")
    SiteBuilder(load_project(cfg), out).build()
    return out


@pytest.fixture(scope="module")
def sites(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("sites")
    return [build(tmp), build(tmp, "https://feedback.example.org/")]  # GitHub's forms, and the feedback bot's


def pages(site: Path) -> list[Path]:
    return [p for p in sorted(site.rglob("*.html")) if p.relative_to(site).parts[0] != "edit"]  # the editor is an app


def test_every_page_passes_the_accessibility_checks_and_works_without_javascript(sites):
    found = {}
    for site in sites:
        assert len(pages(site)) > 60
        for page in pages(site):
            if p := problems(page):
                found[f"{site.name}/{page.relative_to(site)}"] = sorted(set(p))
    assert not found, "\n".join(f"{k}: {v}" for k, v in found.items())


def test_without_javascript_feedback_goes_to_github(sites):
    bot = sites[1]
    page = (bot / "c" / "pallet.html").read_text(encoding="utf-8")
    assert 'data-fb-open="comment"' in page  # the form, with JavaScript
    assert re.search(r'<div class="no-js">.*?href="https://github\.com/[^"]+/issues/new\?', page, re.DOTALL)  # and without
    assert "html:not(.js) .js-only" in CSS.read_text(encoding="utf-8")
    assert '<script>document.documentElement.classList.add("js")</script>' in page


def test_an_entity_page_is_all_there_without_javascript(sites):
    page = Tree((sites[0] / "c" / "pallet.html").read_text(encoding="utf-8")).root
    article = next(n for n in page.walk() if n.tag == "article")
    text = article.text()
    assert "Pallet" in next(n for n in article.walk() if n.tag == "h1").text()
    assert "Euro pallet" in text  # a narrower term, in the page itself
    assert any(n.tag == "a" and n.attrs.get("href") == "../c/euro-pallet.html" for n in article.walk())


# -- contrast -------------------------------------------------------------------------------------------------

def luminance(color: str) -> float:
    h = color.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    channels = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = (c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    x, y = sorted((luminance(a), luminance(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def rules(css: str, dark: bool) -> dict[str, dict[str, str]]:
    """Each selector's declarations as they apply in light or dark mode (dark-mode blocks override)."""
    dark_spans = []
    for m in re.finditer(r"@media \(prefers-color-scheme: dark\)\s*\{", css):
        i, depth = m.end(), 1
        while depth:
            depth += {"{": 1, "}": -1}.get(css[i], 0)
            i += 1
        dark_spans.append((m.start(), i))
    out: dict[str, dict[str, str]] = {}
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        in_dark = any(a <= m.start() < b for a, b in dark_spans)
        if in_dark and not dark:
            continue
        selector = m.group(1).split("{")[-1].strip()
        if selector.startswith("@"):
            continue
        decls = {k.strip(): v.strip() for k, v in re.findall(r"([\w-]+)\s*:\s*([^;]+)", m.group(2))}
        out.setdefault(selector, {}).update(decls)
    return out


@pytest.mark.parametrize("dark", [False, True], ids=["light", "dark"])
def test_text_has_enough_contrast(dark):
    css = CSS.read_text(encoding="utf-8")
    all_rules = rules(css, dark)
    variables = {k: v for k, v in all_rules.get(":root", {}).items() if k.startswith("--")}

    def color(value: str | None) -> str | None:
        if not value:
            return None
        m = re.fullmatch(r"var\((--[\w-]+)\)", value)
        value = variables.get(m.group(1)) if m else value
        return value if value and re.fullmatch(r"#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}", value) else None

    low = []
    for selector, decls in all_rules.items():
        fg = color(decls.get("color"))
        if not fg:
            continue
        bg = color(decls.get("background") or decls.get("background-color"))
        for b in [bg] if bg else [variables["--bg"], variables["--card"]]:
            if contrast(fg, b) < 4.5:
                low.append(f"{selector}: {fg} on {b} is {contrast(fg, b):.2f}:1")
    assert not low, "\n".join(low)
