"""Reading a web page to fill in a source (adapters/web_page.py): never one within the company's network."""

import socket
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import ClassVar

import pytest

from termloom.adapters import web_page
from termloom.adapters.web_page import PageError, about, address, public, read_page
from termloom.apps.editing import EditError, LocalEditor

PAGE = """<!doctype html><html lang="en"><head><meta charset="iso-8859-1"><title> Caf\u00e9 &amp;
 trucks </title><meta property="og:site_name" content="X"><meta name="citation_author" content="A"><meta name="citation_author" content="B">
<meta name="viewport" content="no"><script type="application/ld+json">{"a": "</p>"}</script><script>var title = "no";</script></head><body><title>no</title></body></html>"""


class Pages(BaseHTTPRequestHandler):
    asked: ClassVar[list] = []

    def log_message(self, format, *args):
        pass

    def do_GET(self):
        self.asked.append((self.path, dict(self.headers)))
        status, kind, extra = {"/pdf": (200, "application/pdf", {}), "/secret": (403, "text/html", {}), "/away": (302, "text/html", {"Location": "http://intranet.example/x"}),
                               "/file": (302, "text/html", {"Location": "file:///etc/hosts"}), "/on": (301, "text/html", {"Location": "/"})}.get(self.path, (200, "text/html", {}))
        body = PAGE.encode("iso-8859-1")
        self.send_response(status)
        for k, v in {"Content-Type": kind, "Content-Length": str(len(body)), **extra}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)


@pytest.fixture
def site(monkeypatch):
    """A website at www.example:<port>, which this test calls public; intranet.example is within the company."""
    server = HTTPServer(("127.0.0.1", 0), Pages)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    Pages.asked = []
    real = socket.getaddrinfo
    ips = {"www.example": "127.0.0.1", "intranet.example": "10.1.2.3"}
    monkeypatch.setattr(socket, "getaddrinfo", lambda host, port, *a, **k: real(ips.get(host, host), port, *a, **k))
    monkeypatch.setattr(web_page, "public", lambda ip: ip == "127.0.0.1" or public(ip))
    yield f"http://www.example:{server.server_port}"
    server.shutdown()
    server.server_close()


def test_what_a_page_says(site):
    page = read_page(site + "/on")
    assert page == {"title": "Caf\u00e9 & trucks", "lang": "en", "meta": {"og:site_name": ["X"], "citation_author": ["A", "B"]}, "data": ['{"a": "</p>"}']}
    path, headers = Pages.asked[-1]
    assert path == "/" and headers["User-Agent"] == "termloom" and not {"Cookie", "Referer", "Authorization"} & set(headers)


def test_what_cant_be_read_says_why(site):
    for path, why in {"/pdf": "PDF", "/secret": "doesn't let programs", "/away": "within your own network", "/file": "error 302|didn't answer"}.items():
        with pytest.raises(PageError, match=why):
            read_page(site + path)
    for url in ("ftp://x.example/", "file:///etc/hosts", "x", "http://", "https://x.example/a b", "http://x.example:port/"):
        with pytest.raises(PageError, match="isn't a web address"):
            read_page(url)
    with pytest.raises(PageError, match="password"):
        read_page("https://ann:secret@x.example/")


def test_only_the_public_internet():
    for ip in ("127.0.0.1", "10.0.0.1", "192.168.1.1", "172.16.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fe80::1%en0", "fd00::1", "::ffff:10.0.0.1"):
        assert not public(ip), ip
    assert public("93.184.215.14") and public("2606:2800:21f:cb07:6820:80da:af6b:8b2c")
    for url in ("http://localhost/", "http://127.1/", "http://[::1]/", "http://2130706433/"):
        with pytest.raises(PageError, match="own network"):
            read_page(url)


def test_addresses_as_they_are_sent():
    assert address("https://m\u00fcnchen.example/stra\u00dfe?a=\u00fc&b=%20#top") == "https://xn--mnchen-3ya.example/stra%C3%9Fe?a=%C3%BC&b=%20"
    assert address("http://x.example:8080") == "http://x.example:8080/"
    assert about("<title>a<b")["title"].startswith("a")


def test_the_editor_reads_a_page_only_when_the_project_allows_it(config, monkeypatch):
    editor = LocalEditor(config)
    monkeypatch.setattr(web_page, "read_page", lambda url: {"title": url})
    with pytest.raises(EditError, match="lookups.sources"):
        editor.page({"url": "https://x.example/"})
    config.lookups.sources = True
    assert editor.page({"url": "https://x.example/"}) == {"title": "https://x.example/"}


# -- termloom sources --check --------------------------------------------------------------------------------------------------

LONG = "<p>" + "Pallets wait at the dock. " * 30 + "</p>"
VISITS = {
    "/": (200, "text/html", {}, LONG), "/ok": (200, "text/html", {}, LONG + "<p>A <b>Euro</b>\n pallet is 1200\u00a0\u00d7 800 \u2013 \u201cEPAL\u201d&nbsp;size, in wood.<script>var hidden = 'secret words'</script>"),
    "/gone": (404, "text/html", {}, ""), "/gone2": (410, "text/html", {}, ""), "/no": (403, "text/html", {}, ""), "/broken": (500, "text/html", {}, ""),
    "/moved": (301, "text/html", {"Location": "/moved2"}, ""), "/moved2": (308, "text/html", {"Location": "/ok"}, ""), "/today": (302, "text/html", {"Location": "/ok"}, ""),
    "/half": (301, "text/html", {"Location": "/today"}, ""), "/slash": (301, "text/html", {"Location": "/slash/"}, ""), "/home": (302, "text/html", {"Location": "/"}, ""),
    "/movedgone": (301, "text/html", {"Location": "/gone"}, ""), "/inside": (301, "text/html", {"Location": "http://intranet.example/x"}, ""), "/round": (302, "text/html", {"Location": "/round"}, ""),
    "/pdf": (200, "application/pdf", {}, "%PDF"), "/app": (200, "text/html", {}, "<div id=app></div><script>" + "x" * 900 + "</script>"),
}


@pytest.fixture
def visits(site, monkeypatch):
    def get(self):
        self.asked.append((self.path, dict(self.headers)))
        status, kind, extra, text = VISITS.get(self.path, (200, "text/html", {}, LONG))
        self.send_response(status)
        for k, v in {"Content-Type": kind + "; charset=utf-8", "Content-Length": str(len(text.encode())), **extra}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(text.encode())

    monkeypatch.setattr(Pages, "do_GET", get)
    return site


def test_whether_a_page_is_still_there(visits, monkeypatch):
    said = {}
    for path in ("ok", "gone", "gone2", "no", "broken", "moved", "today", "half", "slash", "home", "movedgone", "round", "pdf", "app"):
        v = web_page.visit(f"{visits}/{path}")
        said[path] = (v["state"], v["to"].replace(visits, ""))
    assert said == {"ok": ("here", ""), "gone": ("gone", ""), "gone2": ("gone", ""), "no": ("unsure", ""), "broken": ("unsure", ""), "moved": ("moved", "/ok"), "today": ("here", ""),
                    "half": ("moved", "/today"), "slash": ("here", ""), "home": ("unsure", ""), "movedgone": ("gone", ""), "round": ("unsure", ""), "pdf": ("here", ""), "app": ("here", "")}
    assert web_page.visit(visits + "/home")["home"] and web_page.visit(visits + "/")["state"] == "here"
    with pytest.raises(PageError, match="own network"):
        web_page.visit(visits + "/inside")
    with pytest.raises(PageError, match="no website"):
        web_page.visit("http://nowhere.invalid/")
    monkeypatch.setitem(VISITS, "/", (301, "text/html", {"Location": "/en/"}, ""))  # the first page, in your language
    assert web_page.visit(visits + "/")["state"] == web_page.visit(visits)["state"] == "here"
    # the address of a DOI only leads on: that is enough
    Pages.asked = []
    assert [web_page.visit(f"{visits}/{p}", follow=False)["state"] for p in ("today", "gone", "broken")] == ["here", "gone", "unsure"]
    assert [p for p, _ in Pages.asked] == ["/today", "/gone", "/broken"]


def test_whether_the_quote_is_still_there(visits):
    def said(path, quote):
        return web_page.visit(visits + path, quote)["state"]

    for quote in ("A Euro pallet is 1200 \u00d7 800 - \"EPAL\" size", "\u201ca euro pallet ... in wood.\u201d", "Euro pallet is\u2026in wood"):
        assert said("/ok", quote) == "here", quote
    assert [said("/ok", q) for q in ("A Euro pallet is 1000", "in wood ... Euro", "secret words")] == ["words"] * 3
    assert said("/moved", "Euro pallet") == "moved" and web_page.visit(visits + "/moved", "steel")["state"] == "words"
    assert said("/pdf", "Euro") == "unsure" and said("/app", "Euro") == "unsure"  # it is there, but nobody can say
    assert not any("Euro" in path or "Euro" in str(headers) for path, headers in Pages.asked)
