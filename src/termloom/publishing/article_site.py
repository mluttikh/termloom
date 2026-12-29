"""The website's articles (articles.py, editor/articles.js): a page per article (a/<slug>.html, with its Markdown
next to it as .md and its data as .json), the pictures and files next to them, a/index.html (by module), redirects
from the addresses of moved articles, the article section of the pages of the terms they are about (sitepages.js),
search entries, lines in llms.txt, downloads/articles.ttl (schema:Article, about the terms), and what Mermaid and
KaTeX need on pages that have a diagram or a formula.

Article pages are safe by construction (articles.js); they also carry a Content-Security-Policy that allows scripts
only from the website (and Mermaid's pinned address), so that a mistake in that can't run a script on the origin
that keeps the editor's GitHub token.
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import shutil
from datetime import datetime
from html import escape, unescape
from pathlib import Path
from posixpath import dirname, join, normpath
from typing import TYPE_CHECKING
from urllib.parse import quote, urlencode

from rdflib import URIRef

from .. import PACKAGE
from ..model.articles import (
    MERMAID_CDN,
    MERMAID_SRI,
    ArticleFiles,
    article_id,
    check,
    find,
    out_of_date,
    page_of,
    payload,
    seen_code,
    svg_problem,
    text_changed,
)
from .site_html import sends_on

if TYPE_CHECKING:
    from .site import SiteBuilder
    from .site_views import SiteViews

KATEX = PACKAGE / "templates" / "site" / "katex"  # scripts/vendor_js.py writes it
CHECK_PAGE = "check-articles.html"  # does this article still hold? One question per card
STILL_HOLDS = "An article still holds"  # the form's "What should change?" (services/suggestions.py APPLICABLE)
BATCH = 200  # article pages rendered per call of the page engine
# The one inline script of the website's pages (base.html) and the editor (editor/index.html), allowed on article
# pages by its hash. It runs after the stylesheets and before the page is drawn: it marks that JavaScript runs
# (.js-only controls), and applies a theme chosen with the switch (localStorage "termloom-theme": light or dark;
# none follows the computer) by turning the stylesheets' dark-mode blocks on or off, so there is no flash of
# the other theme. window.termloomTheme(theme) changes it ("" for the computer's) and returns the one in use;
# pictures drawn in a canvas listen for the "termloom-theme" event. Where the browser doesn't let scripts read the
# stylesheets (Chrome, for a website opened from its files), the switch is hidden and the computer's theme is used.
# Speculation rules (Chrome, Edge): a page you hold the pointer over, or press, is made ready before you click, so
# it opens at once. Only the website's own pages (.html): not the editor, nor a file to download or a new tab.
# Browsers without them follow the links as always.
SPECULATION_RULES = (
    '{"prerender": [{"where": {"and": [{"href_matches": {"pathname": "/*.html"}}, '
    '{"not": {"href_matches": {"pathname": "/edit/*"}}}, {"not": {"href_matches": {"pathname": "/*/edit/*"}}}, '
    '{"not": {"selector_matches": "[target], [download], [rel~=nofollow]"}}]}, "eagerness": "moderate"}]}'
)

INLINE_SCRIPT = """(function () {
  var root = document.documentElement, dark = [], locked = false;
  root.classList.add("js");
  for (var i = 0; i < document.styleSheets.length; i++) {
    var sheet = document.styleSheets[i], rules;
    try { rules = sheet.cssRules; } catch (e) { locked = locked || /(tokens|style|site|editor)\\.css/.test(sheet.href); continue; }
    for (var j = 0; j < rules.length; j++) {
      var m = rules[j].media;
      if (m && /prefers-color-scheme:\\s*dark/.test(m.mediaText)) dark.push([m, m.mediaText]);
    }
  }
  function apply() {
    var t;
    try { t = localStorage.getItem("termloom-theme"); } catch (e) {}
    if (locked || (t !== "light" && t !== "dark")) t = "";
    dark.forEach(function (d) { d[0].mediaText = t ? (t === "dark" ? "all" : "not all") : d[1]; });
    if (t) root.setAttribute("data-theme", t); else root.removeAttribute("data-theme");
    root.style.colorScheme = t;
    return t;
  }
  window.termloomTheme = function (theme) {
    if (theme === undefined) return apply();
    try { if (theme) localStorage.setItem("termloom-theme", theme); else localStorage.removeItem("termloom-theme"); } catch (e) {}
    theme = apply();
    dispatchEvent(new Event("termloom-theme"));
    return theme;
  };
  window.termloomTheme.locked = locked; /* pages opened from a file: the browser keeps their rules from scripts */
  addEventListener("storage", function (e) {
    if (e.key === "termloom-theme") { apply(); dispatchEvent(new Event("termloom-theme")); }
  });
  apply();
})();"""


PASSAGES = 3  # how many of an article's passages a card shows


def passages(html: str) -> list[str]:
    """The blocks of an article's page that a reader can change (data-part, articles.js), without the headings, as HTML
    that can stand on another page: without ids."""
    out = []
    for m in re.finditer(r"<(p|ul|ol|table|blockquote)\b[^>]*\bdata-part=", html):
        tag, depth = m.group(1), 0
        for t in re.finditer(rf"<(/?){tag}\b", html[m.start():]):
            depth += -1 if t.group(1) else 1
            if not depth:
                block = html[m.start():html.index(">", m.start() + t.start()) + 1]
                out.append(re.sub(r"(<[^>]*?)\s(?:id|data-part)=\"[^\"]*\"", r"\1", block))
                break
    return out


def _at_root(html: str, url: str) -> str:
    """HTML of the page `url` with its links as they are from a page at the website's root."""
    def moved(m: re.Match) -> str:
        to = unescape(m.group(2))
        if re.match(r"[a-z][a-z0-9+.-]*:|/", to, re.IGNORECASE):
            return m.group(0)
        path, mark, rest = to.partition("#")
        return f'{m.group(1)}="{escape(normpath(join(dirname(url), path)) if path else url)}{mark}{escape(rest)}"'

    return re.sub(r'\b(href|src)="([^"]*)"', moved, html)


def _iso_day(iso: str) -> str:
    try:
        d = datetime.fromisoformat(iso)
    except (TypeError, ValueError):
        return ""
    return f"{d.day} {d.strftime('%B')} {d.year}"


class ArticleSite:
    """The articles of a project, whose other pages are in `views`. False when it has none."""

    def __init__(self, views: SiteViews, load: bool = True):
        """`load`: read and check the articles; without it, none (until SiteViews.read_articles)."""
        self.views = views
        cfg = views.cfg
        self.found = find(cfg) if load else ArticleFiles(cfg.articles_path)
        self.articles: list[dict] = []  # articles.js's index (without problems), with page and module added
        self.urls: dict[str, str] = {}  # id -> a/<slug>.html
        self.asset_urls: dict[str, str] = {}  # path -> a/.../<name>
        self.sections: dict[str, list[dict]] = {}  # id -> its text by section, for the search (set by write)
        self.info: dict[str, dict] = {}  # id -> {updated, author, stale (why), changes (texts before and after),
        # edited (when its text changed since it was checked)}
        self.pages_written = 0
        self.former: dict = {}
        if not self.found.texts:
            return
        result = check(views.p, getattr(views, "history", None))
        self.former = result.get("former", {})  # names terms had, that links still use (for the website's editor)
        taken = set()
        for a in sorted(result["articles"], key=lambda a: a["path"]):
            url = page_of(cfg, a["path"])
            if url in taken:  # two articles with one address (article-slug): the first keeps it
                continue
            taken.add(url)
            self.urls[a["id"]] = url
            self.articles.append(a)
        # An SVG with a script, which validate reports as an error, isn't published: opened on its own, it would run.
        self.asset_urls = {p: page_of(cfg, p) for p in self.found.assets
                           if Path(p).suffix.lower() != ".svg"
                           or not svg_problem((cfg.root / p).read_text(encoding="utf-8", errors="replace"))}

    def __bool__(self) -> bool:
        return bool(self.articles)

    # -- what the build needs first ----------------------------------------------------------------------------------

    def load_history(self, history: dict) -> None:
        """Dates and authors from Git (site.project_history, with the articles' folder), and what may be out of date."""
        stale = out_of_date(self.views.p, self.articles, history) if self.articles else {}
        edited = text_changed(self.views.cfg, self.articles, history)
        for a in self.articles:
            changes = history.get(a["path"]) or []
            self.info[a["id"]] = {"updated": changes[0].date if changes else "",
                                  "author": changes[0].author if changes else "", "stale": stale.get(a["id"], {}).get("why", ""),
                                  "changes": stale.get(a["id"], {}).get("changes", []), "translation": stale.get(a["id"], {}).get("translation", False), "edited": edited.get(a["id"], ""),
                                  "since": stale.get(a["id"], {}).get("since", "")}

    def module_of(self, a: dict) -> str:
        """The module an article is listed under: its main subject's, else its first folder when that is a module."""
        views = self.views
        main = a.get("main") or ""
        if main:
            for m in views.cfg.modules:
                if views.cfg.scheme_iri(m.id) == main:
                    return m.id
            node = URIRef(main)
            m = views.module_of(node) if node in views.slugs else None
            if m is None and (node in views.onto_slugs or node in views.ind_slugs):
                v = views.onto_view(node)
                m = v.module
            if m:
                return m.id
        first = a["id"].split("/")[0] if "/" in a["id"] else ""
        return first if any(m.id == first for m in views.cfg.modules) else ""

    def listed(self, root: str) -> list[dict]:
        """Every article for lists (a/index.html, module pages): by title, with its address from `root`. An article
        and its translations are one entry: the one in the vocabulary's language, else the original, with the others in
        `translations`."""
        out = []
        versions: dict[str, list[dict]] = {}
        for a in self.articles:
            versions.setdefault(a.get("translationOf") or a["id"], []).append(a)
        for of, same in versions.items():
            main_lang = self.views.cfg.default_language
            a, *others = sorted(same, key=lambda x: (x["lang"] != main_lang, x["id"] != of, x["lang"]))
            info = self.info.get(a["id"], {})
            out.append({"id": a["id"], "title": a["title"], "summary": a["summary"], "href": root + self.urls[a["id"]],
                        "module": self.module_of(a), "updated": _iso_day(info.get("updated", "")),
                        "translations": [{"id": x["id"], "title": x["title"], "href": root + self.urls[x["id"]], "lang": x["lang"],
                                          "language": self.language(x["lang"])} for x in others],
                        "date": info.get("updated", ""), "stale": info.get("stale", ""),
                        "about": [self.views.p.label(URIRef(k)) for k in a["about"]],
                        "whole": any(self.views.cfg.scheme_iri(m.id) == a.get("main") for m in self.views.cfg.modules)})
        return sorted(out, key=lambda x: (x["title"].lower(), x["id"]))

    def for_module(self, module_id: str, root: str) -> list[dict]:
        """A module's articles, those about the whole module first: they are the ones to read first."""
        return sorted((a for a in self.listed(root) if a["module"] == module_id), key=lambda a: not a["whole"])

    def engine_payload(self) -> dict | None:
        """For sitepages.js load: the articles, their addresses and what Git says of them."""
        if not self:
            return None
        return {**payload(self.views.cfg, self.found), "urls": self.urls, "assetUrls": self.asset_urls,
                "info": {k: {"updated": v["updated"], "stale": v["stale"], "edited": v["edited"], "changes": v["changes"], "since": v["since"]} for k, v in self.info.items()}}

    def state(self) -> tuple[dict, dict, dict]:
        """For incremental builds (site.build_state): each article file's content, the key of its page as its
        subject, and the entities it is about, links or mentions, whose pages list it. Pictures count for the
        articles that show them."""
        files, subjects, mentions = {}, {}, {}
        history = self.views.history
        for a in self.articles:
            text = self.found.texts.get(a["path"], "")
            changes = history.get(a["path"])
            files[a["path"]] = hashlib.sha1(text.encode("utf-8")).hexdigest() + ":" + (changes[0].sha if changes else "")
            subjects[a["path"]] = ["article:" + a["id"]]
            mentions[a["path"]] = sorted({*a["about"], *a["links"], *a["mentions"]})
        for path, size in self.found.assets.items():
            users = [a for a in self.articles if path in a.get("assets", [])]
            files[path] = f"{size}:{(self.views.cfg.root / path).stat().st_mtime_ns}"
            subjects[path] = []
            mentions[path] = sorted({k for a in users for k in a["about"]})
        return files, subjects, mentions

    # -- the pages ---------------------------------------------------------------------------------------------------

    @property
    def mermaid(self) -> dict | None:
        """Where pages load Mermaid from: {src, sri}, or None (articles.mermaid: off)."""
        mode = self.views.cfg.articles_mermaid
        if mode == "off":
            return None
        if mode == "cdn":
            return {"src": MERMAID_CDN, "sri": MERMAID_SRI}
        # A preview is at the website's address, where the editor keeps a token: only the official version's file.
        if self.views.preview and not self.views.preview.own_mermaid:
            return None
        return {"src": "assets/mermaid.js", "sri": ""}

    def csp(self) -> str:
        """The Content-Security-Policy of an article page (a meta tag: GitHub Pages sends no headers of a site's own)."""
        inline, rules = (base64.b64encode(hashlib.sha256(x.encode()).digest()).decode() for x in (INLINE_SCRIPT, SPECULATION_RULES))
        m = self.mermaid
        scripts = " ".join(["'self'", f"'sha256-{inline}'", f"'sha256-{rules}'",
                            *(["https://cdn.jsdelivr.net"] if m and m["sri"] else [])])
        cfg = self.views.cfg.feedback
        bot = "/".join(cfg.endpoint.split("/")[:3]) if cfg.enabled else ""  # the feedback form sends to it
        check = "https://challenges.cloudflare.com" if bot and cfg.turnstile_site_key else ""
        more = (f"connect-src 'self' {bot}; " if bot else "") + (f"frame-src {check}; " if check else "")
        scripts += f" {check}" if check else ""
        return (f"default-src 'self'; {more}script-src {scripts}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                "font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'")

    def feedback(self, a: dict, page: str) -> dict:
        """GitHub issue-form links about an article: the same forms as for terms, naming the article's file."""
        gh = self.views.cfg.github
        if not gh.enabled or self.views.preview:
            return {}
        url = (self.views.cfg.site_url.rstrip("/") + "/" + page) if self.views.cfg.site_url else page
        common = {"concept": f"Article: {a['title']} ({a['path']})", "page": url, "version": self.views.version or "unknown"}

        def link(template: str, title: str) -> str:
            return f"{gh.url}/issues/new?" + urlencode({"template": template, "title": title, **common, "current": a["summary"]})

        return {"comment": link("term-comment.yml", f"[comment] article {a['title']}"),
                "change": link("suggest-change.yml", f"[change] article {a['title']}")}

    def subject(self, a: dict, page: str) -> dict:
        """The article as feedback-form.html reads what a page is about. The feedback bot takes only what is about an entity:
        the article's main subject, else the module it is in."""
        modules = self.views.cfg.modules
        label = f"Article: {a['title']} ({a['path']})"
        return {"kind": "article", "title": a["title"], "url": page, "definition": "",
                "label": label if len(label) <= 200 else f"Article: {a['path']}",
                "iri": a.get("main") or (self.views.cfg.scheme_iri(self.module_of(a) or modules[0].id) if modules else "")}

    def repo(self, path: str) -> dict:
        gh = self.views.cfg.github
        if not gh.enabled:
            return {}
        rel = quote(f"{gh.path}/{path}" if gh.path else path)  # an article's file name may have a space
        return {"view": f"{gh.url}/blob/{gh.branch}/{rel}", "edit": f"{gh.url}/edit/{gh.branch}/{rel}",
                "history": f"{gh.url}/commits/{gh.branch}/{rel}"}

    def card(self, a: dict, page: dict, info: dict) -> dict | None:
        """The article's card on check-articles.html, when a text of a term it explains changed: what changed, and the passages
        that use the term. None for a translation whose original changed: that takes somebody who compares the two."""
        if not info.get("changes") or info.get("translation"):
            return None
        url = self.urls[a["id"]]
        hrefs = {x["key"]: x["href"] for x in page["about"] if x["href"]}
        changed = {c["key"]: c for c in info["changes"]}
        names = {n for c in info["changes"] for n in (c["name"], *(c["was"] if c["field"] == "name" else []))}
        word = re.compile(rf"(?<!\w)(?:{'|'.join(re.escape(n) for n in sorted(names, key=len, reverse=True))})(?!\w)", re.IGNORECASE)
        links = [f'href="{escape(hrefs[k])}"' for k in changed if k in hrefs]
        found = [p for p in passages(page["html"]) if any(x in p for x in links) or word.search(unescape(re.sub(r"<[^>]*>", "", p)))]
        code = seen_code(self.views.p, a, self.articles)
        what = [f"{info['stale'][0].upper()}{info['stale'][1:]}."]
        what += [f"{c['name']}, {c['field']}, now: {'; '.join(c['now']) or 'none'}" for c in info["changes"]]
        subject = self.subject(a, url)
        proposed = f"The article still holds.\n\nseen: {code}"
        gh = self.feedback(a, url)["change"] + "&" + urlencode({"field": STILL_HOLDS, "proposed": proposed})
        current = "\n\n".join(what)
        current = current if len(current) <= 1500 else current[:1500].rstrip() + "…"
        gh = re.sub(r"([?&]current=)[^&]*", lambda m: m.group(1) + quote(current), gh)
        return {"id": a["id"], "title": a["title"], "lang": a["lang"], "url": url, "why": info["stale"], "changes": info["changes"],
                "passages": [_at_root(p, url) for p in found[:PASSAGES]], "more": max(0, len(found) - PASSAGES), "summary": a["summary"],
                "names": sorted(names), "code": code, "gh": gh, "current": current, "proposed": proposed, "subject": subject,
                "math": page["math"]}

    def write(self, site: SiteBuilder, pages) -> None:
        """Every article page (`pages`: the page engine, loaded with engine_payload), the Markdown and data next to
        them, the pictures, a/index.html, redirects, and KaTeX's style sheet and Mermaid when a page needs them."""
        out = site.out / "a"
        shutil.rmtree(out, ignore_errors=True)  # moved and deleted articles: their pages too
        (site.out / CHECK_PAGE).unlink(missing_ok=True)
        shutil.rmtree(site.out / "assets" / "katex", ignore_errors=True)
        (site.out / "assets" / "mermaid.js").unlink(missing_ok=True)
        if not self:
            return
        modules = {m.id: m for m in site.cfg.modules}
        math = mermaid = False
        cards = []
        ids = [a["id"] for a in self.articles]
        by_id = {a["id"]: a for a in self.articles}
        for i in range(0, len(ids), BATCH):
            for page in pages.call("articlePages", {"ids": ids[i:i + BATCH]}):
                if page is None:
                    continue
                a = by_id[page["id"]]
                url = self.urls[a["id"]]
                info = self.info.get(a["id"], {})
                math |= bool(page["math"])
                mermaid |= bool(page["mermaid"])
                self.sections[a["id"]] = page["sections"]
                module = modules.get(self.module_of(a))
                stem = url[:-len(".html")]
                feedback = self.feedback(a, url)
                site.render("article.html", url, a=a, page=page, module=module, info=info, updated=_iso_day(info.get("updated", "")),
                          csp=self.csp(), stem=stem.rsplit("/", 1)[-1], feedback=feedback, repo=self.repo(a["path"]),
                          lang_name=self.lang_name(a["lang"]), c=self.subject(a, url))
                (site.out / f"{stem}.md").write_text(page["markdown"], encoding="utf-8")
                (site.out / f"{stem}.json").write_text(page["json"], encoding="utf-8")
                if feedback and (card := self.card(a, page, info)):
                    cards.append(card)
                if feedback:  # the text of each part that a reader can change (improveview.js)
                    (site.out / f"{stem}.parts.json").write_text(json.dumps(page["parts"], ensure_ascii=False) + "\n", encoding="utf-8")
                self.pages_written += 1
        for path, url in self.asset_urls.items():
            target = site.out / url
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(site.cfg.root / path, target)
        self.write_redirects(site)
        groups = []
        listed = self.listed("../")
        for m in site.cfg.modules:
            mine = self.for_module(m.id, "../")
            if mine:
                groups.append({"title": m.title, "href": f"../m/{m.id}.html", "articles": mine})
        general = [a for a in listed if not a["module"]]
        if general:
            groups.append({"title": "General", "href": "", "articles": general})
        recent = sorted((a for a in listed if a["date"]), key=lambda a: a["date"], reverse=True)[:5]
        site.render("articles.html", "a/index.html", groups=groups, recent=recent, total=len(listed), to_check=len(cards))
        if cards:
            cards.sort(key=lambda x: (x["title"].lower(), x["id"]))
            site.render("check-articles.html", CHECK_PAGE, cards=cards, csp=self.csp(), c=cards[0]["subject"], field=STILL_HOLDS, feedback={})
        # The term pages that show an article need them too, also those an incremental build didn't render again.
        if math or any(a["stats"]["math"] for a in self.articles):
            shutil.copytree(KATEX, site.out / "assets" / "katex")
        if (mermaid or any(a["stats"]["mermaid"] for a in self.articles)) and self.mermaid and not self.mermaid["sri"]:
            shutil.copyfile(site.cfg.root / site.cfg.articles_mermaid, site.out / "assets" / "mermaid.js")

    @staticmethod
    def language(lang: str) -> str:
        from ..files.config import LANGUAGE_NAMES

        return LANGUAGE_NAMES.get(lang, lang)

    def lang_name(self, lang: str) -> str:
        return self.language(lang) if lang and lang != self.views.cfg.default_language else ""

    def write_redirects(self, site: SiteBuilder) -> None:
        """A page at the address of each article Git saw moved, which sends readers on to where it is now."""
        from ..files.history import renames

        cfg = site.cfg
        now = set(self.urls.values())
        for old, new in renames(cfg.root, cfg.articles_path).items():
            if not (old.lower().endswith(".md") and new.lower().endswith(".md")) or not old.startswith(cfg.articles_path + "/"):
                continue
            src, dst = page_of(cfg, old), self.urls.get(article_id(cfg, new))
            if not dst or src in now or src == dst:
                continue
            depth = src.count("/")
            href = "../" * depth + dst
            target = site.out / src
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(
                sends_on(cfg.default_language, href, f'This article moved: <a href="{escape(href)}">{escape(href)}</a>.'),
                encoding="utf-8")

    def changed(self, paths: list[str], before: dict[str, str | None]) -> list[dict]:
        """The articles a proposal adds, changes or deletes (Preview.articles), for changes.html, with the paragraphs that change."""
        from ..model.articles import paragraphs_changed

        by_path = {a["path"]: a for a in self.articles}
        root = self.views.cfg.root
        return [{"path": p, "title": by_path[p]["title"] if p in by_path else p.rsplit("/", 1)[-1][:-3],
                 "href": self.urls[by_path[p]["id"]] if p in by_path else "",
                 "changes": paragraphs_changed(was, (root / p).read_text(encoding="utf-8")) if p in by_path and (was := before.get(p)) else []} for p in paths]

    def pack_lines(self, call, statuses: tuple | list) -> dict[str, tuple[str, str]]:
        """For the context packs (packs.py): key -> (title, where to read it) of each term's main article that
        agents are served (sitepages.js mainArticles, through `call`). The same in the website's packs and termloom
        ai serve's, which are byte for byte the same: get_article, and the Markdown's address when the website's is known."""
        if not self:
            return {}
        from ..files.config import public_url

        cfg = self.views.cfg
        site = public_url(cfg) if cfg.site_url or cfg.github.enabled else ""
        out = {}
        for k, a in call("mainArticles", {"statuses": list(statuses)}).items():
            if a["id"] in self.urls:
                md = self.urls[a["id"]][:-len(".html")] + ".md"
                out[k] = (a["title"], f"get_article {a['id']}" + (f", or {site}{md}" if site else ""))
        return out

    # -- search, llms.txt, RDF -------------------------------------------------------------------------------------

    def search_entries(self) -> list[dict]:
        modules = {m.id: m.title for m in self.views.cfg.modules}
        out = []
        for a in self.articles:
            module = modules.get(self.module_of(a), "")
            out.append({"l": a["title"], "o": [], "s": [*a.get("aliases", []), *a.get("headings", [])][:20],
                        "d": a["summary"], "u": self.urls[a["id"]], "m": "Article" + (f" · {module}" if module else ""), "x": "", "md": module, "t": self.sections.get(a["id"], [])})
        return out

    def llms(self, site: str) -> list[str]:
        if not self:
            return []
        lines = ["## Articles", "", "Longer explanations of terms, in Markdown. They explain the definitions; where "
                 "they differ, the term's definition and usage rules hold.", ""]
        for a in self.listed(""):
            md = self.urls[a["id"]][:-len(".html")] + ".md"
            about = f" About {', '.join(a['about'])}." if a["about"] else ""
            lines.append(f"- [{a['title']}]({site}{md}): {a['summary']}{about}".rstrip())
            for x in a["translations"]:
                lines.append(f"  - In {x['language']}: [{x['title']}]({site}{self.urls[x['id']][:-len('.html')]}.md)")
        return [*lines, ""]

    def download(self, d) -> dict | None:
        """downloads/articles.ttl: each article as a schema:Article about its terms. Needs the website's address
        (site.url), because an article's IRI is its page's address. The vocabulary's downloads stay as they are."""
        from rdflib import BNode, Graph, Literal
        from rdflib.namespace import RDF, XSD

        site = self.views.cfg.site_url.rstrip("/") + "/" if self.views.cfg.site_url else ""
        (d / "articles.ttl").unlink(missing_ok=True)  # the last build's
        if not self or not site:
            return None
        schema = self.views.p.prefixes.get("schema") or "https://schema.org/"
        g = Graph()
        g.bind("schema", schema)
        for prefix, ns in self.views.p.prefixes.items():
            if prefix != "schema":
                g.bind(prefix, ns)
        S = lambda name: URIRef(schema + name)  # noqa: E731
        for a in self.articles:
            iri = URIRef(site + self.urls[a["id"]][:-len(".html")])
            g.add((iri, RDF.type, S("Article")))
            g.add((iri, S("name"), Literal(a["title"], lang=a["lang"])))
            g.add((iri, S("inLanguage"), Literal(a["lang"])))
            if a.get("translationOf") in self.urls:
                g.add((iri, S("translationOfWork"), URIRef(site + self.urls[a["translationOf"]][:-len(".html")])))
            if a["summary"]:
                g.add((iri, S("abstract"), Literal(a["summary"], lang=a["lang"])))
            for k in a["about"]:
                g.add((iri, S("about"), URIRef(k)))
            if a.get("main"):
                g.add((iri, S("mainEntity"), URIRef(a["main"])))
            for k in sorted(set(a["links"]) | set(a["mentions"])):
                if k not in a["about"]:
                    g.add((iri, S("mentions"), URIRef(k)))
            updated = self.info.get(a["id"], {}).get("updated", "")
            if updated:
                g.add((iri, S("dateModified"), Literal(updated[:10], datatype=XSD.date)))
            md = BNode()
            g.add((iri, S("encoding"), md))
            g.add((md, RDF.type, S("MediaObject")))
            g.add((md, S("encodingFormat"), Literal("text/markdown")))
            g.add((md, S("contentUrl"), URIRef(site + self.urls[a["id"]][:-len(".html")] + ".md")))
        (d / "articles.ttl").write_text(g.serialize(format="turtle"), encoding="utf-8")
        return {"name": "articles.ttl", "label": "Articles (Turtle: schema:Article, about the terms)"}
