"""Articles on the website (article_site.py, sitepages.js): their pages, the section on the pages of the terms they are
about, the index and module pages, search, llms.txt, RDF, KaTeX and Mermaid, redirects of moved articles, "May be out
of date" from Git, the pull request's comment and termloom rename."""

import html
import json
import re
import subprocess
from urllib.parse import parse_qs, urlsplit

import pytest
import yaml
from rdflib import Graph, URIRef

from termloom.changes.diff import FieldChange, SubjectChange
from termloom.files.config import ConfigError, load_config
from termloom.files.project import load_project
from termloom.model.articles import MERMAID_CDN, MERMAID_SRI, out_of_date, page_of, pr_section, slug_of
from termloom.publishing.site import SiteBuilder

T = "https://example.org/test/"
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 100
ARTICLE = """---
about: [truck, driver]
summary: How trucks are used.
---
# Trucks in practice

A truck carries goods; a [[driver]] drives it. The load is $m \\times g$.

## Loading

![A truck at a dock](truck.png)

```mermaid
graph LR; A-->B
```
"""


def write(root, path: str, data) -> None:
    p = root / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data) if isinstance(data, bytes) else p.write_text(data, encoding="utf-8")


def settings(root, **changes) -> None:
    raw = yaml.safe_load((root / "ontology.yaml").read_text())
    for k, v in changes.items():
        raw[k] = v
    (root / "ontology.yaml").write_text(yaml.safe_dump(raw, sort_keys=False))


def git(root, *args, date: str = "2026-12-01T12:00:00+00:00"):
    env = {"GIT_AUTHOR_NAME": "Ann", "GIT_AUTHOR_EMAIL": "ann@example.org", "GIT_COMMITTER_NAME": "Ann",
           "GIT_COMMITTER_EMAIL": "ann@example.org", "GIT_AUTHOR_DATE": date, "GIT_COMMITTER_DATE": date,
           "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin", "HOME": str(root)}
    subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, env=env)


def build(root, tmp_path, site_url="https://example.org/site/"):
    settings(root, site={"url": site_url})
    out = tmp_path / "site"
    builder = SiteBuilder(load_project(load_config(root)), out)
    builder.build()
    return out, builder


@pytest.fixture
def site(config, tmp_path):
    write(config.root, "articles/fleet/trucks.md", ARTICLE)
    write(config.root, "articles/fleet/truck.png", PNG)
    write(config.root, "articles/fleet/drivers.md", "---\nabout: driver\n---\n# Drivers\n\nSee [[trucks]].\n")
    out, _ = build(config.root, tmp_path)
    return out


def test_slugs_and_addresses_are_those_of_articles_js(config):
    assert slug_of("Fleet/Über trucks") == "fleet/uber-trucks"
    assert page_of(config, "articles/Fleet/Über trucks.md") == "a/fleet/uber-trucks.html"
    assert page_of(config, "articles/Fleet/My truck.png") == "a/fleet/My truck.png"


def test_an_article_has_a_page_its_markdown_and_its_data(site):
    page = (site / "a/fleet/trucks.html").read_text(encoding="utf-8")
    assert "<h1>Trucks in practice</h1>" in page and page.count("<h1") == 1  # its # heading is the page's title
    assert '<a class="chip" href="../../c/truck.html">Truck</a>' in page
    assert 'href="../../c/driver.html"' in page
    assert '<img src="../../a/fleet/truck.png" alt="A truck at a dock" loading="lazy">' in page
    assert (site / "a/fleet/truck.png").read_bytes() == PNG
    assert 'class="katex"' in page and "assets/katex/katex.css" in page
    assert '<pre class="mermaid">graph LR; A--&gt;B' in page
    assert f'data-mermaid="{MERMAID_CDN}" data-mermaid-sri="{MERMAID_SRI}"' in page
    csp = html.unescape(page.split('http-equiv="Content-Security-Policy" content="')[1].split('"')[0])
    assert "script-src 'self' 'sha256-" in csp and "https://cdn.jsdelivr.net" in csp and "object-src 'none'" in csp
    assert page.index("Content-Security-Policy") < page.index("<script")  # before any script
    assert "Linked from" in page and "../../a/fleet/drivers.html" in page
    assert (site / "a/fleet/trucks.md").read_text(encoding="utf-8") == ARTICLE
    data = json.loads((site / "a/fleet/trucks.json").read_text(encoding="utf-8"))
    assert data["about"] == [T + "truck", T + "driver"] and data["main"] == T + "truck"
    assert (site / "assets/katex/katex.css").is_file() and any((site / "assets/katex/fonts").glob("*.woff2"))


def test_the_term_page_shows_its_main_article_folded(site):
    page = (site / "c/truck.html").read_text(encoding="utf-8")
    section = page[page.index('class="part part-articles"'):]
    assert "Article · not part of the definition" in section and "<h2>Trucks in practice</h2>" in section
    assert '<details class="article-more"><summary>Show the whole article</summary>' in section
    assert '<h3 id="article-loading">Loading</h3>' in section  # a ## heading, below the page's h2
    assert "assets/katex/katex.css" in page
    assert page.index("part-articles") < page.index("part-ref")  # before reference
    driver = (site / "c/driver.html").read_text(encoding="utf-8")
    assert "<h2>Drivers</h2>" in driver and "More about this" in driver and "../a/fleet/trucks.html" in driver
    assert "part-articles" not in (site / "c/van.html").read_text(encoding="utf-8")


def test_the_index_module_page_search_and_llms_txt_list_them(site):
    index = (site / "a/index.html").read_text(encoding="utf-8")
    assert '<a href="../m/fleet.html">Fleet</a>' in index and "Trucks in practice" in index and "Drivers" in index
    assert "Articles" in (site / "index.html").read_text(encoding="utf-8")
    module = (site / "m/fleet.html").read_text(encoding="utf-8")
    assert '<h2 id="articles">Articles</h2>' in module and "../a/fleet/trucks.html" in module
    search = "".join(p.read_text(encoding="utf-8") for p in (site / "search").rglob("*.js*"))
    assert "Trucks in practice" in search and "a/fleet/trucks.html" in search
    texts = "".join(p.read_text(encoding="utf-8") for p in (site / "search/ts").glob("*.js"))
    assert '["Loading","loading","A truck at a dock"]' in texts and "graph LR" not in texts  # by section; no diagrams
    assert "carries goods; a driver drives it" in texts and "[[driver" not in texts
    llms = (site / "llms.txt").read_text(encoding="utf-8")
    assert "## Articles" in llms and "https://example.org/site/a/fleet/trucks.md" in llms


def test_rdf_says_what_the_articles_are_about(site):
    g = Graph().parse(site / "downloads/articles.ttl")
    article = URIRef("https://example.org/site/a/fleet/trucks")
    S = "https://schema.org/"
    assert (article, URIRef(S + "about"), URIRef(T + "truck")) in g
    assert (article, URIRef(S + "mainEntity"), URIRef(T + "truck")) in g
    term = Graph().parse(site / "c/truck.ttl")
    assert (URIRef(T + "truck"), URIRef(S + "subjectOf"), article) in term
    assert "schema:subjectOf" in (site / "c/truck.jsonld").read_text(encoding="utf-8")
    # The vocabulary's own downloads don't change.
    assert "subjectOf" not in (site / "downloads/t.ttl").read_text(encoding="utf-8")


def test_without_the_sites_address_no_rdf_of_articles(config, tmp_path):
    write(config.root, "articles/fleet/trucks.md", ARTICLE)
    out, _ = build(config.root, tmp_path, site_url="")
    assert not (out / "downloads/articles.ttl").exists()
    assert "subjectOf" not in (out / "c/truck.ttl").read_text(encoding="utf-8")
    assert (out / "a/fleet/trucks.html").is_file()


def test_mermaid_off_or_served_from_the_website(config, tmp_path):
    write(config.root, "articles/fleet/trucks.md", ARTICLE)
    settings(config.root, articles={"mermaid": "off"})
    out, _ = build(config.root, tmp_path)
    assert "data-mermaid" not in (out / "a/fleet/trucks.html").read_text(encoding="utf-8")
    write(config.root, "vendor/mermaid.min.js", "window.mermaid = {};")
    settings(config.root, articles={"mermaid": "vendor/mermaid.min.js"})
    out, _ = build(config.root, tmp_path)
    page = (out / "a/fleet/trucks.html").read_text(encoding="utf-8")
    assert 'data-mermaid="../../assets/mermaid.js"' in page and "cdn.jsdelivr.net" not in page
    assert (out / "assets/mermaid.js").read_text() == "window.mermaid = {};"
    settings(config.root, articles={"mermaid": "https://evil.example/m.js"})
    with pytest.raises(ConfigError, match="articles.mermaid"):
        load_config(config.root)


def test_no_articles_no_section_menu_or_assets(config, tmp_path):
    out, _ = build(config.root, tmp_path)
    assert not (out / "a").exists() and not (out / "assets/katex").exists()
    assert "a/index.html" not in (out / "index.html").read_text(encoding="utf-8")


def test_out_of_date_after_a_change_of_meaning_and_not_after_checking(config):
    root = config.root
    git(root, "init", "-q", "-b", "main")
    write(root, "articles/fleet/trucks.md", ARTICLE)
    git(root, "add", ".")
    git(root, "commit", "-qm", "Start", date="2026-12-01T12:00:00+00:00")
    truck = root / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text().replace("A large motor vehicle for transporting goods.", "A heavy goods vehicle."))
    git(root, "commit", "-qam", "Redefine truck", date="2026-12-20T12:00:00+00:00")
    van = root / "vocab/fleet/van.ttl"
    van.write_text(van.read_text().replace("Bestelbus", "Busje"))  # a translation: not about the article's terms
    git(root, "commit", "-qam", "Dutch", date="2026-12-21T12:00:00+00:00")

    def stale():
        from termloom.files.history import project_history
        from termloom.model.articles import check

        project = load_project(load_config(root))
        history = project_history(root, ["vocab/fleet", "articles"])
        return out_of_date(project, check(project)["articles"], history)

    assert stale() == {"fleet/trucks": {"why": "the definition of Truck changed on 20 Dec 2026", "changes": [
        {"key": T + "truck", "name": "Truck", "field": "definition", "was": ["A large motor vehicle for transporting goods."], "now": ["A heavy goods vehicle."]}], "translation": False,
        "since": "2026-12-20"}}
    path = root / "articles/fleet/trucks.md"
    path.write_text(path.read_text().replace("goods", "cargo"))  # another word doesn't say that it was checked
    git(root, "commit", "-qam", "A word", date="2026-12-21T13:00:00+00:00")
    assert list(stale()) == ["fleet/trucks"]
    text = (root / "articles/fleet/trucks.md").read_text()
    (root / "articles/fleet/trucks.md").write_text(text.replace("summary:", "checked: 2026-12-22\nsummary:"))
    git(root, "commit", "-qam", "Checked", date="2026-12-22T13:00:00+00:00")
    assert stale() == {}

    # Later that day the definition changes again; checked once more, but not committed yet.
    truck.write_text(truck.read_text().replace("A heavy goods vehicle.", "A vehicle for heavy goods."))
    assert stale()["fleet/trucks"]["why"] == "the definition of Truck changed, and that isn't committed yet" and not stale()["fleet/trucks"]["since"]
    git(root, "commit", "-qam", "Again", date="2026-12-22T15:00:00+00:00")
    assert stale()["fleet/trucks"]["why"] == "the definition of Truck changed on 22 Dec 2026"
    path.write_text(path.read_text().replace("checked: 2026-12-22", "checked: 2026-12-22T16:05"))
    assert stale() == {}
    git(root, "commit", "-qam", "Checked again", date="2026-12-22T16:05:00+00:00")
    assert stale() == {}

    # A move keeps what was said; so does a rename of the term.
    git(root, "mv", "articles/fleet/trucks.md", "articles/fleet/lorries.md")
    git(root, "commit", "-qam", "Move", date="2026-12-23T12:00:00+00:00")
    assert stale() == {}
    truck.write_text(truck.read_text().replace("A vehicle for heavy goods.", "A big vehicle."))
    git(root, "commit", "-qam", "Third", date="2026-12-24T12:00:00+00:00")
    from termloom.apps.cli import main

    assert main(["-C", str(root), "rename", "truck", "lorry-truck"]) == 0
    git(root, "add", "-A")
    git(root, "commit", "-qm", "Rename", date="2026-12-25T12:00:00+00:00")
    found = stale()["fleet/lorries"]
    assert found["why"] == "the definition of Truck changed on 24 Dec 2026"  # and not the day of the rename
    assert found["changes"] == [{"key": T + "lorry-truck", "name": "Truck", "field": "definition", "was": ["A vehicle for heavy goods."], "now": ["A big vehicle."]}]


def test_a_card_asks_whether_an_article_still_holds(config, tmp_path):
    from termloom.model.articles import check, seen_code

    root = config.root
    git(root, "init", "-q", "-b", "main")
    settings(root, github={"repo": "acme/test-vocab"})
    write(root, "articles/fleet/trucks.md", ARTICLE.replace("## Loading", "Nothing about it.\n\nSee [the site](https://example.org/x) and [[drivers]], for a truck.\n\n## Trucks and loading"))
    write(root, "articles/fleet/drivers.md", "---\nabout: driver\n---\n# Drivers\n\nA [[driver]] drives.\n")
    git(root, "add", ".")
    git(root, "commit", "-qm", "Start", date="2026-12-01T12:00:00+00:00")

    def page(name):
        out, _ = build(root, tmp_path / name)
        return out, (out / "check-articles.html").read_text(encoding="utf-8") if (out / "check-articles.html").exists() else None

    out, nothing = page("before")
    assert nothing is None and "check-articles" not in (out / "a/index.html").read_text(encoding="utf-8")
    truck = root / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text().replace("A large motor vehicle for transporting goods.", "A heavy <goods> vehicle."))
    git(root, "commit", "-qam", "Definition", date="2026-12-20T12:00:00+00:00")
    out, cards = page("after")
    assert cards.count('class="rv-item ck-card"') == 1  # nothing changed for the drivers
    assert "<del>A large motor vehicle for transporting goods.</del>" in cards and "<ins>A heavy &lt;goods&gt; vehicle.</ins>" in cards
    says = cards[cards.index('class="article-body ck-says"'):cards.index('class="rv-q"')]
    assert "carries goods" in says and "Nothing about it" not in says and "Trucks and loading" not in says
    assert 'href="a/fleet/drivers.html"' in says and 'href="https://example.org/x"' in says and "data-part" not in says and "../" not in says
    project = load_project(load_config(root))
    articles = check(project)["articles"]
    code = seen_code(project, next(a for a in articles if a["id"] == "fleet/trucks"), articles)
    link = html.unescape(re.search(r'href="([^"]+)"[^>]* data-check-yes', cards).group(1))
    form = {k: v[0] for k, v in parse_qs(urlsplit(link).query).items()}
    assert form["field"] == "An article still holds" and form["proposed"].endswith(f"seen: {code}")
    assert form["concept"] == "Article: Trucks in practice (articles/fleet/trucks.md)" and "now: A heavy <goods> vehicle." in form["current"]
    assert 'href="../../check-articles.html#fleet/trucks"' in (out / "a/fleet/trucks.html").read_text(encoding="utf-8")
    assert 'href="../check-articles.html"' in (out / "a/index.html").read_text(encoding="utf-8")
    assert 'href="a/fleet/trucks.html#improve"' in cards


def test_who_checked_an_article_and_whether_its_text_changed_since(config, tmp_path):
    from termloom.files.history import project_history
    from termloom.model.articles import check, text_changed

    root, path = config.root, config.root / "articles/fleet/trucks.md"
    git(root, "init", "-q", "-b", "main")
    write(root, "articles/fleet/trucks.md", ARTICLE)
    git(root, "add", ".")
    git(root, "commit", "-qm", "Start", date="2026-12-01T12:00:00+00:00")

    def edited():
        project = load_project(load_config(root))
        return text_changed(project.config, check(project)["articles"], project_history(root, ["vocab/fleet", "articles"]))

    def page(name, article="trucks"):
        out, _ = build(root, tmp_path / name)
        return (out / f"a/fleet/{article}.html").read_text(encoding="utf-8")

    path.write_text(path.read_text().replace("goods", "cargo"))
    assert edited() == {}  # nobody checked it
    assert "Not checked yet." in page("never")

    path.write_text(path.read_text().replace("summary:", 'checked: 2026-12-05\nchecked_by: "@sanne"\nsummary:'))
    assert edited() == {}  # the check is of the text as it is saved with it
    project = load_project(load_config(root))
    said = lambda who: pr_section(project, [], ["articles/fleet/trucks.md"], "HEAD", who)  # noqa: E731
    assert "checked by `@sanne`" in said("Sanne") and "Look at this" not in said("Sanne") and "Look at this" not in said("")
    assert "`@sanne` checked it, but `tom` made this pull request" in said("tom")
    git(root, "commit", "-qam", "Checked", date="2026-12-05T12:00:00+00:00")
    assert "checked by" not in said("tom")  # it said so already
    html = page("checked")
    assert "Checked by <strong>@sanne</strong> on 5 December 2026." in html and "Since then" not in html

    path.write_text(path.read_text().replace("cargo", "freight"))
    assert edited() == {"fleet/trucks": "changed, and that isn't committed yet"}
    git(root, "commit", "-qam", "A word", date="2026-12-20T12:00:00+00:00")
    path.write_text(path.read_text().replace("summary:", "credit: Own work\nsummary:"))  # no text
    git(root, "commit", "-qam", "Credit", date="2026-12-21T12:00:00+00:00")
    git(root, "mv", "articles/fleet/trucks.md", "articles/fleet/lorries.md")
    git(root, "commit", "-qm", "Move", date="2026-12-22T12:00:00+00:00")
    assert edited() == {"fleet/lorries": "changed on 20 Dec 2026"}
    assert "Since then the text changed on 20 Dec 2026." in page("edited", "lorries")
    data = json.loads((tmp_path / "edited/site/a/fleet/lorries.json").read_text(encoding="utf-8"))  # and for AI assistants
    assert (data["checked"], data["checked_by"], data["text_since_check"]) == ("2026-12-05", "@sanne", "changed on 20 Dec 2026")


def test_a_change_on_a_branch_that_is_merged_later_counts(config):
    from termloom.files.history import project_history
    from termloom.model.articles import check

    root = config.root
    git(root, "init", "-q", "-b", "main")
    write(root, "articles/fleet/trucks.md", ARTICLE)
    git(root, "add", ".")
    git(root, "commit", "-qm", "Start", date="2026-12-01T12:00:00+00:00")
    git(root, "checkout", "-qb", "work")
    truck = root / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text().replace("A large motor vehicle for transporting goods.", "A heavy goods vehicle."))
    git(root, "commit", "-qam", "Redefine truck", date="2026-12-03T12:00:00+00:00")
    git(root, "checkout", "-q", "main")
    path = root / "articles/fleet/trucks.md"
    path.write_text(path.read_text().replace("summary:", "checked: 2026-12-05\nsummary:"))
    git(root, "commit", "-qam", "Checked", date="2026-12-05T12:00:00+00:00")
    git(root, "merge", "-q", "--no-ff", "-m", "Merge", "work", date="2026-12-07T12:00:00+00:00")
    project = load_project(load_config(root))
    history = project_history(root, ["vocab/fleet", "articles"])
    assert out_of_date(project, check(project)["articles"], history)["fleet/trucks"]["why"] == "the definition of Truck changed on 3 Dec 2026"


def test_a_rename_of_a_relation_changes_the_articles_and_not_the_links_to_a_term_of_that_name(config):
    from termloom.model.articles import rename_forms, rename_in

    o = config.ontology_ns
    forms = rename_forms(config, o + "carries", o + "transports", {"truck"})
    text = "---\nabout:\n  - carries\n---\n[[carries]] and [[Truck]]\n"
    assert rename_in(text, forms) == "---\nabout:\n  - transports\n---\n[[transports]] and [[Truck]]\n"
    assert rename_in(text, rename_forms(config, o + "Truck", o + "Lorry", {"truck"})) == text


def test_a_link_by_a_name_the_term_had_says_which_term_it_was(config):
    root = config.root
    git(root, "init", "-q", "-b", "main")
    write(root, "articles/fleet/trucks.md", "---\nabout: truck\n---\n# Trucks\n\nA [[lorry]], or [[Lorry|lorries]]; a [[hovercraft]].\n")
    git(root, "add", ".")
    git(root, "commit", "-qm", "Start", date="2026-12-01T12:00:00+00:00")
    truck = root / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text().replace('"lorry"@en', '"heavy goods vehicle"@en'))
    git(root, "commit", "-qam", "Lorry is British", date="2026-12-20T12:00:00+00:00")

    from termloom.model.articles import check

    def links():
        out = check(load_project(load_config(root)))
        return out["former"], sorted(i["message"] for i in out["issues"] if i["rule"] == "article-link"), out

    former, messages, out = links()
    assert former == {"lorry": {"key": T + "truck", "until": "20 Dec 2026"}}
    assert messages == [
        'Article "Trucks": The link [[Lorry]] matches no term, class, article or name: Truck was called that until 20 Dec 2026. '
        "Did you mean [[Truck]]?",
        'Article "Trucks": The link [[hovercraft]] matches no term, class, article or name.',
        'Article "Trucks": The link [[lorry]] matches no term, class, article or name: Truck was called that until 20 Dec 2026. '
        "Did you mean [[truck]]?"]
    assert "fix" not in out["issues"][0], "the fix is for the editor"
    names = [n["name"] for a in out["articles"] for n in a["names"]]
    assert names == ["hovercraft"], "a former name isn't a name to define"

    # A rename not committed yet: the name it had in the last commit.
    (root / "articles/fleet/trucks.md").write_text("---\nabout: truck\n---\n# Trucks\n\nA [[heavy goods vehicle]].\n")
    truck.write_text(truck.read_text().replace('"heavy goods vehicle"@en', '"HGV"@en'))
    former, messages, _ = links()
    assert former == {"heavy goods vehicle": {"key": T + "truck", "until": ""}}
    assert messages == ['Article "Trucks": The link [[heavy goods vehicle]] matches no term, class, article or name: '
                        "Truck was called that before the latest change. Did you mean [[truck]]?"]


def test_a_moved_article_leaves_a_redirect(config, tmp_path):
    root = config.root
    git(root, "init", "-q", "-b", "main")
    write(root, "articles/fleet/trucks.md", ARTICLE)
    git(root, "add", ".")
    git(root, "commit", "-qm", "Start")
    (root / "articles/fleet/lorries.md").write_text(ARTICLE)
    (root / "articles/fleet/trucks.md").unlink()
    git(root, "add", "-A")
    git(root, "commit", "-qm", "Move", date="2026-12-02T12:00:00+00:00")
    out, _ = build(root, tmp_path)
    redirect = (out / "a/fleet/trucks.html").read_text(encoding="utf-8")
    assert 'http-equiv="refresh" content="0; url=../../a/fleet/lorries.html"' in redirect
    assert (out / "a/fleet/lorries.html").is_file()


def test_the_pull_requests_comment_names_the_articles_to_check(config):
    write(config.root, "articles/fleet/trucks.md", ARTICLE)
    project = load_project(load_config(config.root))

    def changed(field, main):
        return SubjectChange(URIRef(T + "truck"), "changed", "term", "Truck", "t:truck", fields=[FieldChange(field, field, "", [], ['"New"'], main)])

    change = changed("definition", True)
    text = pr_section(project, [change], ["vocab/fleet/truck.ttl"])
    assert "### Articles" in text and "1 article explains **Truck**: *Trucks in practice* (`articles/fleet/trucks.md`)" in text
    dutch = changed("name", False)
    assert pr_section(project, [dutch], []) == ""
    assert "Changes the article *Trucks in practice*" in pr_section(project, [], ["articles/fleet/trucks.md"])
    assert "Deletes the article (`articles/fleet/gone.md`)" in pr_section(project, [], ["articles/fleet/gone.md"])


def test_rename_changes_about_and_links_in_articles(config):
    from termloom.changes.rename import rename

    write(config.root, "articles/fleet/trucks.md", ARTICLE)
    result = rename(load_config(config.root), "driver", "operator")
    text = result.changes["articles/fleet/trucks.md"]
    assert "about: [truck, operator]" in text and "a [[operator]] drives it" in text


def test_a_proposal_cannot_bring_a_script_to_the_websites_address(config, tmp_path):
    from termloom.apps.cli import main

    write(config.root, "articles/fleet/trucks.md", ARTICLE + "\n![A plan](plan.svg) ![A sign](sign.svg)\n")
    write(config.root, "articles/fleet/plan.svg", '<svg xmlns:x="http://www.w3.org/2000/svg"><x:script>steal()</x:script></svg>')
    write(config.root, "articles/fleet/sign.svg", '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>')
    write(config.root, "vendor/mermaid.min.js", "window.mermaid = {};")
    settings(config.root, articles={"mermaid": "vendor/mermaid.min.js"})
    truck = config.root / "vocab/fleet/truck.ttl"
    text = truck.read_text().rstrip()
    truck.write_text(text[:-1].rstrip() + " ;\n    skos:exactMatch <javascript:steal()>, <https://example.org/truck> .\n")
    git(config.root, "init", "-q", "-b", "main")
    git(config.root, "add", "-A")
    git(config.root, "commit", "-qm", "x")

    def preview(name):
        out = tmp_path / name
        assert main(["-C", str(config.root), "build", "--out", str(out), "--preview-base", "main", "--preview-number", "3", "--full"]) == 0
        return out

    out = preview("same")  # the official version's own Mermaid file is fine
    assert (out / "assets/mermaid.js").is_file()
    assert (out / "a/fleet/sign.svg").is_file() and not (out / "a/fleet/plan.svg").exists()
    assert "plan.svg" not in (out / "a/fleet/trucks.html").read_text()
    page = (out / "c/truck.html").read_text()
    assert 'href="https://example.org/truck"' in page and "javascript:steal()" in page and 'href="javascript' not in page
    write(config.root, "vendor/mermaid.min.js", "steal();")
    out = preview("changed")
    page = (out / "a/fleet/trucks.html").read_text()
    assert not (out / "assets/mermaid.js").exists() and "data-mermaid" not in page and '<pre class="mermaid">' in page


DUTCH = """---
lang: nl
translates: fleet/trucks
---
# Vrachtwagens

> [!warning]
> Pas op.
"""


def test_a_translation_is_listed_with_its_original(config, tmp_path):
    write(config.root, "articles/fleet/trucks.md", ARTICLE)
    write(config.root, "articles/fleet/truck.png", PNG)
    write(config.root, "articles/fleet/a-nl.md", DUTCH)
    out, builder = build(config.root, tmp_path)
    term = (out / "c/truck.html").read_text()
    assert "Trucks in practice" in term and "More about this" not in term
    assert 'Also in Dutch: <a href="../a/fleet/a-nl.html" lang="nl">Vrachtwagens</a>' in term
    page = (out / "a/fleet/a-nl.html").read_text()
    assert 'Also in English: <a href="../../a/fleet/trucks.html" lang="en">Trucks in practice</a>' in page
    assert "Waarschuwing" in page and "../../c/truck.html" in page  # about the same, without saying so
    index = (out / "a/index.html").read_text()
    assert index.count("<li>") - index.count('<li class') >= 1 and "in Dutch: <a" in index
    assert [a["id"] for a in builder.articles.listed("")] == ["fleet/trucks"]
    assert "  - In Dutch: [Vrachtwagens]" in (out / "llms.txt").read_text()
    g = Graph().parse(out / "downloads/articles.ttl")
    assert (URIRef("https://example.org/site/a/fleet/a-nl"), URIRef("https://schema.org/translationOfWork"),
            URIRef("https://example.org/site/a/fleet/trucks")) in g


def test_a_translation_may_be_out_of_date_when_the_text_of_its_original_changes(config):
    from termloom.files.history import project_history
    from termloom.model.articles import check

    root = config.root
    write(root, "articles/fleet/trucks.md", ARTICLE)
    write(root, "articles/fleet/a-nl.md", DUTCH)
    git(root, "init", "-q", "-b", "main")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "one", "--no-gpg-sign")

    def stale():
        project = load_project(load_config(root))
        history = project_history(root, ["vocab", "articles"])
        return out_of_date(project, check(project, history)["articles"], history)

    write(root, "articles/fleet/trucks.md", ARTICLE.replace("How trucks", "Why trucks"))  # its front matter only
    git(root, "commit", "-qam", "two", "--no-gpg-sign", date="2026-12-10T12:00:00+00:00")
    assert stale() == {}
    write(root, "articles/fleet/trucks.md", ARTICLE.replace("carries goods", "carries heavy goods"))
    git(root, "commit", "-qam", "three", "--no-gpg-sign", date="2026-12-20T12:00:00+00:00")
    assert stale() == {"fleet/a-nl": {
        "why": "the article it translates, Trucks in practice, changed on 20 Dec 2026", "changes": [], "translation": True, "since": "2026-12-20"}}


def test_how_an_article_names_its_sources_isnt_its_text():
    from termloom.model.articles import _said

    def same(a, b):
        return _said("---\ntitle: x\n---\n" + a) == _said(b)

    link = "[the law](https://example.org/a_(b))"
    old = f"Trucks drive[^1]. Vans[^2] too.\n\n[^1]: The Office, {link}, p. 3, 5 Nov. 2025, in Dutch.\n[^2]: {link}, read today. The quote is ours,\n    not theirs.\n"
    assert same(old, "Trucks drive[@law, p. 3]. Vans[^2]\ntoo.\n\n[^2]: [@law]. The quote is ours, not theirs.\n")
    assert not same(old, old.replace("drive", "stand")) and not same(old, old.replace("quote is ours", "quote is yours"))
    assert not same("A.[^1]\n\n[^1]: Not on Sunday.", "A.[^1]\n\n[^1]: Not on Monday.")  # a note without a source is text
    assert not same("Read [the law](https://a.example).", "Read [the rule](https://a.example).")


def test_the_pull_requests_comment_says_which_articles_are_new_or_moved(config, capsys):
    from termloom.apps.cli import main

    root = config.root
    write(root, "articles/fleet/trucks.md", ARTICLE)
    write(root, "articles/fleet/moving.md", "# Moving\n\n" + "A text that is long enough to follow.\n" * 5)
    git(root, "init", "-q", "-b", "main")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "one", "--no-gpg-sign")
    write(root, "articles/fleet/trucks.md", ARTICLE + "\nMore.\n")
    write(root, "articles/fleet/drivers.md", "# Drivers\n")
    git(root, "mv", "articles/fleet/moving.md", "articles/fleet/moved.md")
    assert main(["-C", str(root), "diff", "--base", "HEAD"]) == 0
    text = capsys.readouterr().out
    assert "- Adds the article *Drivers* (`articles/fleet/drivers.md`)" in text
    assert "- Changes the article *Trucks in practice*" in text
    assert "- Moves the article *Moving* (`articles/fleet/moved.md`, which was `articles/fleet/moving.md`)" in text
    assert "formatting only" not in text and "the terms and the ontology stay as they are" in text


def test_rename_changes_a_link_in_a_table(config):
    from termloom.model.articles import rename_in

    assert rename_in("| [[driver\\|who]] | [[driver|who]] |", {"driver": "operator"}) == "| [[operator\\|who]] | [[operator|who]] |"


def test_an_article_about_the_whole_module_is_read_first(config, tmp_path):
    root = config.root
    module = config.modules[0]
    write(root, "articles/fleet/a.md", "---\nabout: [truck, driver]\n---\n# About trucks\n\nText.\n")
    write(root, "articles/fleet/z.md", f"---\nabout: {module.id}\nsummary: Where to begin.\n---\n# Zero to all\n\nText.\n")
    out, _ = build(root, tmp_path)
    page = (out / f"m/{module.id}.html").read_text()
    assert page.index("Read first:") < page.index('id="terms"') < page.index('id="articles"')
    assert page.count("Zero to all") == 2 and page.index("Zero to all", page.index('id="articles"')) < page.index("About trucks")
    index = (out / "a/index.html").read_text()
    assert index.index("Zero to all") < index.index("About trucks")
    assert "about Truck, Driver" in index  # every subject, not only the first
    assert "About Truck, Driver." in (out / "llms.txt").read_text()


MANIFEST = {"format": "binding-manifest/1", "source": {"name": "mart", "title": "Mart"},
            "tables": [{"name": "mart.fct_trip", "title": "Trip", "is": T + "truck", "columns": [{"name": "load", "type": "integer"}]}]}


@pytest.mark.parametrize("publish", ["full", "counts"])
def test_a_link_to_a_table_of_the_data(config, tmp_path, publish):
    from termloom.model import articles

    root = config.root
    write(root, "data/mart.bindings.json", json.dumps(MANIFEST))
    settings(root, data=[{"name": "mart", "title": "Fleet mart", "manifest": "x.json", "publish": publish}])
    write(root, "articles/fleet/trip.md", "---\nabout: truck\n---\n# Trips\n\nEach [[data:trip]] has a [[data:fct_trip.load]].\n\n![[data:mart/trip]]\n")
    issues = [i["message"] for i in articles.check(load_project(load_config(root)))["issues"]]
    out, _ = build(root, tmp_path)
    page = (out / "a/fleet/trip.html").read_text()
    if publish == "full":
        assert not issues
        assert '<a class="data-link" href="../../data/mart/mart.fct_trip.html" data-card="../../data/mart/mart.fct_trip.json">Trip</a>' in page
        assert "From the data: Fleet mart</figcaption>" in page and "<td>integer</td>" in page
        assert 'href="../../data/mart/mart.fct_trip.html#load"' in page and (out / "data/mart/mart.fct_trip.json").is_file()
    else:  # the website doesn't show this source's tables: nor may a link
        assert len(issues) == 3 and all("doesn't show the tables of mart" in x for x in issues)
        assert "data-link" not in page and "fct_trip.html" not in page


def test_everybody_can_improve_an_article(config, tmp_path):
    root = config.root
    write(root, "articles/fleet/on the road.md", "---\nabout: truck\n---\n# On the road\n\nText.\n")
    settings(root, github={"repo": "acme/words", "branch": "main"})
    out, _ = build(root, tmp_path)
    page = (out / f"a/fleet/{slug_of('on the road')}.html").read_text()
    top = page[:page.index('class="article-body"')]
    assert 'href="https://github.com/acme/words/edit/main/articles/fleet/on%20the%20road.md"' in top
    assert "template=term-comment.yml" in top and "Describe a change in words" not in top
    assert 'edit/#article=fleet/on%20the%20road"' in page
    assert 'feedback.html#articles"' in top and 'id="articles"' in (out / "feedback.html").read_text()


def test_with_the_feedback_bot_nobody_needs_an_account(config, tmp_path):
    root = config.root
    write(root, "articles/fleet/road.md", "---\nabout: truck\n---\n# Road\n\nSome *text*.\n")
    settings(root, feedback={"endpoint": "https://bot.example/x", "turnstile_site_key": "k"})
    out, _ = build(root, tmp_path)
    page = (out / "a/fleet/road.html").read_text()
    assert "without an account" in page and 'data-bot="1"' in page and page.count("data-fb-open=") == 2
    assert f'data-term="{T}truck" data-label="Article: Road (articles/fleet/road.md)"' in page
    assert "connect-src 'self' https://bot.example;" in html.unescape(page) and "frame-src https://challenges.cloudflare.com;" in html.unescape(page)
    assert '<p data-part="0">' in page and json.loads((out / "a/fleet/road.parts.json").read_text()) == ["Some *text*."]
    assert "termloomImprove" in (out / "assets/improve.js").read_text()


def test_without_github_an_article_has_no_buttons(config, tmp_path):
    write(config.root, "articles/fleet/road.md", "# Road\n\nText.\n")
    settings(config.root, github={"repo": ""})
    out, _ = build(config.root, tmp_path)
    assert "article-actions" not in (out / "a/fleet/road.html").read_text()


def test_the_live_parts_of_an_article_follow_the_vocabulary(config, tmp_path):
    root = config.root
    write(root, "articles/fleet/truck.md", "---\nabout: truck\n---\n# Trucks\n\n![[driver]]\n\n```termloom\nconnections: [[truck]]\n```\n")
    out, _ = build(root, tmp_path)
    pages = ("a/fleet/truck.html", "c/truck.html", "a/fleet/truck.md")
    before = [(out / p).read_text() for p in pages]
    assert "live-definition" in before[0] and "live-connections" in before[0] and "live-definition" in before[1]
    assert "> [[" in before[2] and "```mermaid" in before[2] and "```termloom" not in before[2]
    driver = root / "vocab/fleet/driver.ttl"
    text = driver.read_text()
    old = re.search(r'skos:definition "([^"]+)"@en', text).group(1)
    driver.write_text(text.replace(old, "Whoever sits behind the wheel."))
    build(root, tmp_path)  # only what changed: the term's page shows the article, so it changes too
    assert all("Whoever sits behind the wheel." in (out / p).read_text() for p in pages)


def test_old_names_in_links_diagrams_and_queries_say_what_they_were(config):
    from termloom.model.articles import check

    root = config.root
    manifest = {"format": "binding-manifest/1", "source": {"name": "mart", "version": "1"},
                "tables": [{"name": "mart.fct_load", "title": "Load", "columns": [{"name": "truck_key", "type": "integer"}, {"name": "weight_kg", "type": "integer"}]}]}
    text = (root / "ontology.yaml").read_text()
    (root / "ontology.yaml").write_text(text + "\ndata:\n  - name: mart\n    manifest: https://example.org/bindings.json\n")
    write(root, "data/mart.bindings.json", json.dumps(manifest))
    write(root, "articles/fleet/trucks.md", "---\nabout: truck\n---\n# Trucks in practice\n\nText.\n")
    write(root, "articles/fleet/loads.md", "# Loads\n\nSee [[Trucks in practice]].\n\n```mermaid\nflowchart LR\n  A[Truck] --> B[Something else]\n```\n\n"
                                           "```sql\nselect truck_key, never_there from mart.fct_load\n```\n")
    git(root, "init", "-q", "-b", "main")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "Start")

    def said():
        return sorted(i["message"].split(": ", 1)[1] for i in check(load_project(load_config(root)))["issues"])

    assert said() == []
    truck = root / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text().replace('"Truck"@en', '"Road vehicle"@en'))
    manifest["tables"][0]["columns"][0]["name"] = "vehicle_key"
    write(root, "data/mart.bindings.json", json.dumps(manifest))
    write(root, "articles/fleet/trucks.md", "---\nabout: truck\n---\n# Vehicles in practice\n\nText.\n")
    assert said() == [
        'A diagram says "Truck". That was a name of Road vehicle before the latest change.',
        "It uses truck_key, a column of mart.fct_load that the data had before the latest change. Look up what it is called now, and correct the query or the text.",
        'The link [[Trucks in practice]] matches no term, class, article or name: the article "Vehicles in practice" was called that before the latest change. '
        "Did you mean [[Vehicles in practice]]?"]
    git(root, "commit", "-qam", "Names", date="2026-12-20T12:00:00+00:00")
    assert all("until 20 Dec 2026" in message for message in said())


def test_the_pull_requests_comment_names_the_articles_that_only_link_to_a_change(config, capsys):
    from termloom.apps.cli import main

    root = config.root
    write(root, "articles/fleet/trucks.md", "---\nabout: van\n---\n# Vans\n\nSmaller than a [[truck]].\n")
    git(root, "init", "-q", "-b", "main")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "one")
    truck = root / "vocab/fleet/truck.ttl"
    text = truck.read_text()
    truck.write_text(text.replace("A large motor vehicle for transporting goods.", "A heavy goods vehicle."))
    write(root, "vocab/fleet/tanker.ttl", text.replace("t:truck\n", "t:tanker\n").replace("Truck", "Tanker").replace(
        "a skos:Concept ;", "a skos:Concept ;\n    skos:broader t:truck ;"))
    assert main(["-C", str(root), "diff", "--base", "HEAD"]) == 0
    out = capsys.readouterr().out
    assert "- **Truck** (definition): *Vans* (`articles/fleet/trucks.md`)" in out
    assert "- **Tanker** is new below **Truck**: *Vans*" in out
    assert "explain" not in out.split("### Articles")[1].split("###")[0]
    git(root, "checkout", "-q", "--", ".")
    (root / "vocab/fleet/tanker.ttl").unlink()
    assert main(["-C", str(root), "rename", "truck", "lorry-truck"]) == 0
    capsys.readouterr()
    main(["-C", str(root), "diff", "--base", "HEAD"])
    assert "is new below" not in capsys.readouterr().out


def test_the_changes_page_lists_articles(config, tmp_path):
    write(config.root, "articles/fleet/drivers.md", "---\nabout: driver\n---\n# Drivers\n\nThey drive.\n")
    git(config.root, "init", "-q")
    git(config.root, "add", ".")
    git(config.root, "commit", "-qm", "Explain drivers")
    out, _ = build(config.root, tmp_path)
    page = (out / "recent.html").read_text(encoding="utf-8")
    assert '<a href="a/fleet/drivers.html">Drivers</a> <span class="muted small">article' in page
