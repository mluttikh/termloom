"""What a web page says about itself (its title, authors, date), to fill in a source in ``termloom edit``.

Only when the project allows it (`lookups.sources`) and somebody clicks *Look it up*. A page within the company's network is
never read: every address, also one that a page leads on to, must be on the public internet, and the connection goes to the
address that was checked. The page gets no cookies and nothing about the project. What it says is untrusted text: it only fills
in fields that a person reads before saving.
"""

from __future__ import annotations

import http.client
import ipaddress
import re
import socket
import time
import urllib.error
import urllib.request
from html.parser import HTMLParser
from urllib.parse import quote, urlsplit, urlunsplit

TIMEOUT = 10  # seconds for each answer
IN_ALL = 20  # seconds for the whole page
MOST = 1_500_000  # bytes: what a page says about itself is at its start
META = re.compile(r"citation_|dc\.|dcterms\.|og:|article:|(?:author|date|publisher)$")


class PageError(RuntimeError):
    """The page can't be read; the message is for the person who asked."""


def public(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%")[0])
    ip = getattr(ip, "ipv4_mapped", None) or ip
    return ip.is_global and not ip.is_multicast


def _connect(address, timeout=TIMEOUT, source_address=None):
    """A connection to a public address only. The name is looked up once: what was checked is what is asked."""
    host, port = address
    try:
        found = [str(x[4][0]) for x in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)]
    except (OSError, UnicodeError) as e:
        raise PageError(f"There is no website {host}, or this computer can't reach it.") from e
    if not found or not all(public(x) for x in found):
        raise PageError(f"{host} is within your own network, so termloom doesn't read it.")
    error: OSError | None = None
    for ip in found:
        try:
            return socket.create_connection((ip, port), timeout, source_address)
        except OSError as e:
            error = e
    raise error or OSError("no address")


class _Http(http.client.HTTPConnection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = _connect


class _Https(http.client.HTTPSConnection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = _connect


class _HttpHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(_Http, req)


class _HttpsHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_Https, req)


def _opener() -> urllib.request.OpenerDirector:
    # not build_opener: that one also reads files and FTP, and asks a proxy, which could reach the company's network
    opener = urllib.request.OpenerDirector()
    for handler in (_HttpHandler, _HttpsHandler, urllib.request.HTTPRedirectHandler, urllib.request.HTTPDefaultErrorHandler,
                    urllib.request.HTTPErrorProcessor, urllib.request.UnknownHandler):
        opener.add_handler(handler())
    return opener


class _Head(HTMLParser):
    """The title, language, meta fields and structured data (JSON-LD) of a page."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.lang, self.meta, self.data = "", "", {}, []
        self._in = ""

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "html":
            self.lang = a.get("lang", "")[:20]
        elif tag == "title" and not self.title:
            self._in = "title"
        elif tag == "script" and a.get("type", "").strip().lower() == "application/ld+json" and len(self.data) < 10:
            self._in = "data"
            self.data.append("")
        elif tag == "meta":
            name = (a.get("property") or a.get("name") or "").strip().lower()
            if META.match(name) and a.get("content", "").strip() and len(self.meta.get(name, [])) < 50:
                self.meta.setdefault(name, []).append(a["content"].strip()[:500])

    def handle_endtag(self, tag):
        if tag in ("title", "script"):
            self._in = ""

    def handle_data(self, data):
        if self._in == "title":
            self.title = (self.title + data)[:500]
        elif self._in == "data":
            self.data[-1] = (self.data[-1] + data)[:200_000]


def about(html: str) -> dict:
    """What the page's HTML says: {title, lang, meta: {name: [texts]}, data: [JSON-LD texts]}."""
    head = _Head()
    head.feed(html)
    head.close()
    return {"title": " ".join(head.title.split()), "lang": head.lang, "meta": head.meta, "data": head.data}


def address(url: str) -> str:
    """The address as it is sent: http or https, without a name and password, only ASCII."""
    try:
        u = urlsplit(url.strip())
        host, port = (u.hostname or "").encode("idna").decode("ascii"), u.port
    except (ValueError, UnicodeError) as e:
        raise PageError("That isn't a web address.") from e
    if u.scheme not in ("http", "https") or not host or re.search(r"\s", url.strip()):
        raise PageError("That isn't a web address.")
    if u.username or u.password:
        raise PageError("This address has a name or password in it. Take that out first.")
    netloc = (f"[{host}]" if ":" in host else host) + (f":{port}" if port else "")
    keep = "%/:=&?~+!$,;'@()*[]"
    return urlunsplit((u.scheme, netloc, quote(u.path or "/", safe=keep), quote(u.query, safe=keep), ""))


def read_page(url: str) -> dict:
    """What the page at `url` says about itself, as `about` gives it. PageError says why not."""
    started = time.monotonic()
    request = urllib.request.Request(address(url), headers={"User-Agent": "termloom", "Accept": "text/html,application/xhtml+xml"})
    try:
        with _opener().open(request, timeout=TIMEOUT) as r:
            kind = r.headers.get_content_type()
            if kind not in ("text/html", "application/xhtml+xml"):
                raise PageError(f"This is {'a PDF' if kind == 'application/pdf' else 'no web page but a file'}, and termloom reads only web pages.")
            raw = b""
            while len(raw) < MOST and (part := r.read1(65536)):
                raw += part
                if time.monotonic() - started > IN_ALL:
                    break
            charset = r.headers.get_content_charset()
    except urllib.error.HTTPError as e:
        why = {401: "asks for a sign-in", 403: "doesn't let programs read it", 404: "doesn't exist", 410: "doesn't exist any more"}.get(e.code, f"answered with error {e.code}")
        raise PageError(f"The page {why}.") from e
    except (OSError, http.client.HTTPException, ValueError) as e:  # URLError is an OSError
        reason = getattr(e, "reason", None)
        if isinstance(reason, PageError):
            raise reason from e
        raise PageError("The website didn't answer.") from e
    if not charset:
        m = re.search(rb"<meta[^>]+charset=[\"']?([\w-]+)", raw[:4096], re.IGNORECASE)
        charset = m.group(1).decode("ascii") if m else "utf-8"
    try:
        html = raw.decode(charset, "replace")
    except LookupError:
        html = raw.decode("utf-8", "replace")
    return about(html)
