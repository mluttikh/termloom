"""What a web page says about itself (its title, authors, date), to fill in a source in ``termloom edit``.

And whether it is still there, for ``termloom sources --check``.

Only when the project allows it (`lookups.sources`) and somebody asks for it (*Look it up*, or --check). A page within the company's network is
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
import unicodedata
import urllib.error
import urllib.request
from html.parser import HTMLParser
from urllib.parse import quote, urlsplit, urlunsplit

TIMEOUT = 10  # seconds for each answer
IN_ALL = 20  # seconds for the whole page
MOST = 1_500_000  # bytes: what a page says about itself is at its start
FEW = 400  # characters: a page with less text than this is filled in by its scripts
HTML = ("text/html", "application/xhtml+xml")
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


def _opener(redirects: urllib.request.HTTPRedirectHandler | None) -> urllib.request.OpenerDirector:
    # not build_opener: that one also reads files and FTP, and asks a proxy, which could reach the company's network
    opener = urllib.request.OpenerDirector()
    if redirects:
        opener.add_handler(redirects)
    for handler in (_HttpHandler, _HttpsHandler, urllib.request.HTTPDefaultErrorHandler,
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


def _body(r, started: float) -> tuple[str, bool]:
    """(the page's HTML, whether that is all of it)."""
    raw, whole = b"", False
    while len(raw) < MOST:
        part = r.read1(65536)
        if not part:
            whole = True
            break
        raw += part
        if time.monotonic() - started > IN_ALL:
            break
    charset = r.headers.get_content_charset()
    if not charset:
        m = re.search(rb"<meta[^>]+charset=[\"']?([\w-]+)", raw[:4096], re.IGNORECASE)
        charset = m.group(1).decode("ascii") if m else "utf-8"
    try:
        return raw.decode(charset, "replace"), whole
    except LookupError:
        return raw.decode("utf-8", "replace"), whole


def _request(url: str) -> urllib.request.Request:
    return urllib.request.Request(address(url), headers={"User-Agent": "termloom", "Accept": "text/html,application/xhtml+xml,*/*;q=0.5"})


def _refused(e: urllib.error.HTTPError) -> str:
    why = {401: "asks for a sign-in", 403: "doesn't let programs read it", 404: "doesn't exist", 410: "doesn't exist any more"}.get(e.code, f"answered with error {e.code}")
    return f"The page {why}."


def _no_answer(e: Exception) -> PageError:
    reason = getattr(e, "reason", None)
    return reason if isinstance(reason, PageError) else PageError("The website didn't answer.")


def read_page(url: str) -> dict:
    """What the page at `url` says about itself, as `about` gives it. PageError says why not."""
    started = time.monotonic()
    try:
        with _opener(urllib.request.HTTPRedirectHandler()).open(_request(url), timeout=TIMEOUT) as r:
            kind = r.headers.get_content_type()
            if kind not in HTML:
                raise PageError(f"This is {'a PDF' if kind == 'application/pdf' else 'no web page but a file'}, and termloom reads only web pages.")
            html, _ = _body(r, started)
    except urllib.error.HTTPError as e:
        raise PageError(_refused(e)) from e
    except (OSError, http.client.HTTPException, ValueError) as e:  # URLError is an OSError
        raise _no_answer(e) from e
    return about(html)


# -- is it still there? (termloom sources --check) ---------------------------------------------------------------------------


class _Steps(urllib.request.HTTPRedirectHandler):
    """Follows where a page leads on to, and keeps the steps: [(whether for good, address)]."""

    def __init__(self):
        self.steps: list[tuple[bool, str]] = []

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        self.steps.append((code in (301, 308), newurl))
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class _Words(HTMLParser):
    """The words that a page shows."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.words: list[str] = []
        self._in = ""

    def handle_starttag(self, tag, attrs):
        if not self._in and tag in ("script", "style", "template", "title"):
            self._in = tag

    def handle_endtag(self, tag):
        if tag == self._in:
            self._in = ""

    def handle_data(self, data):
        if not self._in:
            self.words.append(data)


ALIKE = {ord(c): to for to, chars in {'"': "\u201c\u201d\u201e\u00ab\u00bb", "'": "\u2018\u2019\u201a", "-": "\u2010\u2011\u2012\u2013\u2014\u2212", "": "\u00ad\u200b\u2060"}.items() for c in chars}


def _plain(text: str) -> str:
    """The text without what differs between a page and somebody's copy of it: capitals, spaces, kinds of quotes and dashes."""
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text.translate(ALIKE)).casefold())


def has_words(html: str, quote: str) -> bool:
    """Whether the page shows these words. Dots (...) in the quote stand for words left out."""
    words = _Words()
    words.feed(html)
    words.close()
    return contains("".join(words.words), quote)


def contains(text: str, quote: str) -> bool:
    """As has_words, in a plain text."""
    page, at = _plain(text), 0
    for part in re.split(r"\[?\.\.\.+\]?", _plain(quote).strip("\"'")):
        part = part.rstrip(".")
        found = page.find(part, at)
        if found < 0:
            return False
        at = found + len(part)
    return True


def _same(a: str, b: str) -> bool:
    """Whether two addresses differ only in http or https, www, or a slash at the end."""
    def bare(url):
        return re.sub(r"^https?://(?:www\.)?", "", url, flags=re.IGNORECASE).split("#")[0].rstrip("/").lower()
    return bare(a) == bare(b)


def _first_page(url: str, to: str) -> bool:
    """Whether a website's first page only leads on within the website, such as to the one in your language."""
    was = urlsplit(address(url))
    return not was.path.strip("/") and not was.query and _same(f"http://{was.netloc}", f"http://{urlsplit(to).netloc}")


def visit(url: str, quote: str = "", follow: bool = True) -> dict:
    """Whether the page is still there: {state, why, to, home, about}. state: here, gone, moved (for good, `to` its new address),
    words (the page is there, the quote isn't) or unsure. home: it leads to the website's first page, as many do for a page that is
    gone. about: what a web page says about itself, or None. PageError when it can't be visited. follow False: an address that only leads on, such as that of a DOI, is there when it does."""
    started, steps = time.monotonic(), _Steps()
    opener = _opener(steps if follow else None)
    out = {"state": "here", "why": "", "to": "", "home": False, "about": None}
    try:
        with opener.open(_request(url), timeout=TIMEOUT) as r:
            kind, last = r.headers.get_content_type(), r.geturl()
            try:
                html, whole = _body(r, started) if kind in HTML else ("", False)
            except (OSError, http.client.HTTPException):
                if quote:
                    raise
                html, whole = "", False  # it is there, which is what was asked
    except urllib.error.HTTPError as e:
        if not follow and e.code in (301, 302, 303, 307, 308):
            return out
        return {**out, "state": "gone" if e.code in (404, 410) else "unsure", "why": _refused(e)}
    except (OSError, http.client.HTTPException, ValueError) as e:
        raise _no_answer(e) from e
    if steps.steps and urlsplit(address(url)).path.strip("/") and not urlsplit(last).path.strip("/") and not urlsplit(last).query:
        return {**out, "state": "unsure", "why": f"It leads to the first page of {urlsplit(last).hostname}, so the page itself is probably gone.", "home": True}
    out["about"] = about(html) if html else None
    for good, to in steps.steps:
        if not good:
            break
        out["to"] = to
    if out["to"] and (_same(out["to"], address(url)) or _first_page(url, out["to"])):
        out["to"] = ""
    if quote and kind not in HTML:
        out.update(state="unsure", why=f"It is there, but termloom can't read {'a PDF' if kind == 'application/pdf' else 'this kind of file'} to look for the quote.")
    elif quote and not has_words(html, quote):
        if not whole:
            out.update(state="unsure", why="It is there, but it is too long to look for the quote in all of it.")
        elif len(re.sub(r"<script.*?</script>|<[^>]*>|\s", "", html, flags=re.DOTALL | re.IGNORECASE)) < FEW:
            out.update(state="unsure", why="It is there, but it shows its text only in a browser, so termloom can't look for the quote.")
        else:
            out.update(state="words", why="The page is there, but the quote isn't on it.")
    if out["to"] and out["state"] == "here":
        out["state"] = "moved"
    return out
