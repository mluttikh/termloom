"""The website for everyone: every page works without JavaScript (what needs it isn't shown, links take the
place of forms), and passes the checks of Lighthouse's accessibility audit that can be made on the HTML and
CSS alone: names for links, buttons and fields, a language and title, unique ids, headings in order, lists
that are lists and images with text. Contrast, in light and dark mode, is in test_contrast.py."""

import re
from html.parser import HTMLParser
from pathlib import Path

import pytest

from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.publishing.article_site import INLINE_SCRIPT
from termloom.publishing.site import SiteBuilder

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
    assert f"<script>{INLINE_SCRIPT}</script>" in page  # adds .js


def test_an_entity_page_is_all_there_without_javascript(sites):
    page = Tree((sites[0] / "c" / "pallet.html").read_text(encoding="utf-8")).root
    article = next(n for n in page.walk() if n.tag == "article")
    text = article.text()
    assert "Pallet" in next(n for n in article.walk() if n.tag == "h1").text()
    assert "Euro pallet" in text  # a narrower term, in the page itself
    assert any(n.tag == "a" and n.attrs.get("href") == "../c/euro-pallet.html" for n in article.walk())


def test_the_theme_switch_is_in_the_footer_and_needs_javascript(sites):
    page = Tree((sites[0] / "c" / "pallet.html").read_text(encoding="utf-8")).root
    switch = next(n for n in page.walk() if "theme-switch" in n.classes())
    assert "js-only" in switch.classes() and switch.attrs.get("role") == "group"
    assert any(n.tag == "footer" for n in switch.up())
    choices = [(b.attrs["data-theme-choice"], b.text()) for b in switch.walk() if b.tag == "button"]
    assert choices == [("", "System"), ("light", "Light"), ("dark", "Dark")]
    head = (sites[0] / "c" / "pallet.html").read_text(encoding="utf-8").split("</head>")[0]
    assert head.index("assets/style.css") < head.index("<script>(function ()")  # after the stylesheet it reads


def test_the_editor_has_the_same_theme_script():
    editor = (Path(__file__).parent.parent / "src" / "termloom" / "editor" / "index.html").read_text(encoding="utf-8")
    assert f"<script>{INLINE_SCRIPT}</script>" in editor
    assert editor.index('href="editor.css"') < editor.index("<script>(function ()")
