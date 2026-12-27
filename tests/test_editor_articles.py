"""Articles in the editor (part 3): `termloom edit` reads and writes articles and their pictures, and refuses what
isn't one; the settings and snapshot; the website's editor gets the index without the texts (design D13)."""

import base64
import hashlib
import json
import os
import re
import subprocess
import threading
import unicodedata
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

import pytest

from termloom.apps.editing import EditError, LocalEditor, blob_sha, make_handler
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.model.articles import picture_problem, svg_problem
from termloom.model.project_data import editor_settings, snapshot
from termloom.publishing.site import SiteBuilder

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
OK = {"X-Termloom": "1"}
ARTICLE = "---\nabout: truck\n---\n# Trucks\n\nA [[truck]].\n"


@pytest.fixture
def server(config):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), None)
    port = srv.server_address[1]
    srv.RequestHandlerClass = make_handler(LocalEditor(config), port)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{port}"
    srv.shutdown()
    srv.server_close()


def call(url, method="GET", body=None, headers=None, raw=False):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req) as r:
            return (r.status, r.read(), dict(r.headers)) if raw else (r.status, json.loads(r.read() or b"null"))
    except urllib.error.HTTPError as e:
        return (e.code, e.read(), dict(e.headers)) if raw else (e.code, json.loads(e.read() or b"null"))


def commit(server, changes):
    return call(server + "/edit/api/commit", "POST", {"changes": changes, "message": "x"}, OK)


def test_an_article_and_its_picture_are_saved_in_one_go(server, config):
    picture = {"path": "articles/fleet/assets/trucks-1.png", "base64": base64.b64encode(PNG).decode(), "sha": None}
    status, out = commit(server, [{"path": "articles/fleet/trucks.md", "text": ARTICLE, "sha": None}, picture])
    assert status == 200, out
    assert (config.root / "articles/fleet/trucks.md").read_text() == ARTICLE
    assert (config.root / "articles/fleet/assets/trucks-1.png").read_bytes() == PNG
    status, f = call(server + "/edit/api/file?path=articles/fleet/assets/trucks-1.png")
    assert base64.b64decode(f["base64"]) == PNG and f["sha"] == blob_sha(PNG) and "text" not in f
    status, data, headers = call(server + "/edit/api/raw?path=articles/fleet/assets/trucks-1.png", raw=True)
    assert status == 200 and data == PNG and headers["Content-Type"] == "image/png"
    assert "sandbox" in headers["Content-Security-Policy"] and headers["X-Content-Type-Options"] == "nosniff"
    # A second save must say which version it changes.
    status, out = commit(server, [{"path": "articles/fleet/trucks.md", "text": ARTICLE + "More.\n", "sha": None}])
    assert status == 409
    status, out = commit(server, [{"path": "articles/fleet/trucks.md", "text": ARTICLE + "More.\n", "sha": blob_sha(ARTICLE.encode())},
                                  {"path": "articles/fleet/assets/trucks-1.png", "text": None, "sha": blob_sha(PNG)}])
    assert status == 200, out
    assert not (config.root / "articles/fleet/assets").exists(), "the empty folder goes too"
    assert (config.root / "articles").is_dir(), "never the articles folder itself"


def test_what_isnt_an_article_or_a_safe_picture_is_refused(server, config):
    svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    cases = [
        ({"path": "articles/_terms/truck.md", "text": "x\n", "sha": None}, 403),  # reserved
        ({"path": "articles/.obsidian/app.md", "text": "x\n", "sha": None}, 403),
        ({"path": "articles/fleet/notes.txt", "text": "x\n", "sha": None}, 403),
        ({"path": "articles/../vocab/fleet/x.md", "text": "x\n", "sha": None}, 403),
        ({"path": "articles/fleet/a.md", "text": "x\r\n", "sha": None}, 500),  # not as the editor writes it
        ({"path": "articles/fleet/p.png", "text": "not bytes", "sha": None}, 400),
        ({"path": "articles/fleet/p.png", "base64": base64.b64encode(b"<html>").decode(), "sha": None}, 400),
        ({"path": "articles/fleet/p.svg", "base64": base64.b64encode(svg.encode()).decode(), "sha": None}, 400),
        ({"path": "articles/fleet/p.pdf", "base64": base64.b64encode(b"%PDF").decode(), "sha": None}, 403),
    ]
    for change, expected in cases:
        status, out = commit(server, [change])
        assert status == expected, (change["path"], out)
    assert not (config.root / "articles").exists()
    assert call(server + "/edit/api/raw?path=vocab/fleet/truck.ttl")[0] == 404


def test_pictures_are_checked_by_their_bytes():
    assert picture_problem("a.png", PNG) == ""
    assert "isn't a PNG" in picture_problem("a.png", b"GIF89a")
    assert "at most 5 MB" in picture_problem("a.gif", b"GIF89a" + b"\0" * (5 * 1024 * 1024))
    assert picture_problem("a.svg", b'<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>') == ""
    assert "script" in picture_problem("a.svg", b"<svg><script/></svg>")
    assert svg_problem('<svg><image href="https://evil.example/x.png"/></svg>') == "it refers to something outside it"
    assert svg_problem('<svg onload="x()"/>').startswith("it has an event handler")
    assert svg_problem('<x:svg xmlns:x="http://www.w3.org/2000/svg"><x:script/></x:svg>') == "it has a script"
    for hidden in ('<a href="&#106;avascript:x()"/>', '<set attributeName="href" to="javascript:x()"/>', "<a href='&#x6A;avascript:x()'/>"):
        assert svg_problem(f"<svg>{hidden}</svg>") == "it refers to something outside it"
    assert svg_problem("<svg><title>JavaScript: a history</title></svg>") == ""


def test_the_editor_is_told_where_articles_are_and_gets_their_texts(server, config):
    (config.root / "articles/fleet").mkdir(parents=True)
    (config.root / "articles/fleet/trucks.md").write_text(ARTICLE)
    (config.root / "articles/fleet/truck.png").write_bytes(PNG)
    status, s = call(server + "/edit/settings.json")
    assert s["articles"]["path"] == "articles" and s["articles"]["mermaid"]["src"].startswith("https://cdn.jsdelivr.net/")
    status, snap = call(server + "/edit/snapshot.json")
    assert snap["articles"]["texts"] == {"articles/fleet/trucks.md": ARTICLE}
    assert snap["articles"]["assets"] == {"articles/fleet/truck.png": {"size": len(PNG)}}
    status, css, headers = call(server + "/edit/katex/katex.css", raw=True)
    assert status == 200 and b"@font-face" in css
    assert call(server + "/edit/katex/../../ontology.yaml")[0] == 404
    status, stale = call(server + "/edit/api/stale")
    assert status == 200 and stale == {"stale": {}, "staleChanges": {}, "edited": {}, "former": {}}  # no Git history: never a false mark


def test_changes_list_articles_and_their_pictures(config):
    root = config.root
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=root, check=True)
    (root / "articles/fleet").mkdir(parents=True)
    (root / "articles/fleet/trucks.md").write_text(ARTICLE)
    (root / "articles/fleet/truck.png").write_bytes(PNG)
    (root / "articles/fleet/notes.txt").write_text("not an article")
    (root / "articles/_terms").mkdir()
    (root / "articles/_terms/truck.md").write_text("a card")
    paths = {c["path"]: c["status"] for c in LocalEditor(load_config(root)).changes()}
    assert paths["articles/fleet/trucks.md"] == "added" and paths["articles/fleet/truck.png"] == "added"
    assert "articles/fleet/notes.txt" not in paths and "articles/_terms/truck.md" not in paths


def test_changes_list_every_name_and_the_shacl_rules(config):
    root = config.root
    (root / "shapes").mkdir(exist_ok=True)
    (root / "shapes/own.ttl").write_text("# rules\n")
    (root / "articles").mkdir()
    (root / "articles/old name.md").write_text(ARTICLE)
    for args in (["init", "-q", "-b", "main"], ["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"]):
        subprocess.run(["git", *args], cwd=root, check=True)
    (root / "shapes/own.ttl").write_text("# other rules\n")
    (root / "articles/Überblick.md").write_text(ARTICLE)
    subprocess.run(["git", "mv", "articles/old name.md", "articles/new -> name.md"], cwd=root, check=True)
    changes = {unicodedata.normalize("NFC", c["path"]): c["status"] for c in LocalEditor(load_config(root)).changes()}
    assert changes == {"shapes/own.ttl": "modified", "articles/Überblick.md": "added", "articles/old name.md": "removed",
                       "articles/new -> name.md": "added"}


def test_two_saves_at_the_same_moment_keep_the_first(config):
    editor = LocalEditor(config)
    rel = "vocab/fleet/truck.ttl"
    for turn in range(20):
        start = editor.read(rel)
        texts = [re.sub(r'"Truck[^"]*"@en', f'"Truck {n}{turn}"@en', start["text"], count=1) for n in "ab"]
        assert len({start["text"], *texts}) == 3
        gate, results = threading.Barrier(2), []

        def save(text):
            gate.wait()
            try:
                editor.write(rel, text, start["sha"])
                results.append(text)
            except EditError as e:
                assert e.status == 409
        people = [threading.Thread(target=save, args=(t,)) for t in texts]
        [p.start() for p in people], [p.join() for p in people]
        assert len(results) == 1 and editor.read(rel)["text"] == results[0]


def test_files_saved_together_are_all_written_or_none(config, monkeypatch):
    editor = LocalEditor(config)
    folder = config.root / "vocab/fleet"
    before = {p.name: p.read_bytes() for p in folder.iterdir()}
    truck, van = editor.read("vocab/fleet/truck.ttl"), editor.read("vocab/fleet/van.ttl")
    real, calls = os.replace, []

    def full(a, b):
        calls.append(b)
        if len(calls) == 2:
            raise OSError(28, "No space left on device", str(b))
        real(a, b)
    monkeypatch.setattr("termloom.apps.editing.os.replace", full)
    changes = [{"path": "vocab/fleet/driver.ttl", "text": None, "sha": editor.read("vocab/fleet/driver.ttl")["sha"]},
               {"path": "vocab/fleet/truck.ttl", "text": truck["text"].replace("A large", "A heavy"), "sha": truck["sha"]},
               {"path": "vocab/fleet/van.ttl", "text": van["text"].replace("@en", "@en", 1), "sha": van["sha"]}]
    with pytest.raises(EditError, match="Nothing was saved: No space left on device"):
        editor.commit(changes)
    assert {p.name: p.read_bytes() for p in folder.iterdir()} == before


def test_the_editor_page_runs_only_its_own_scripts(server, config, tmp_path):
    from termloom.model.articles import MERMAID_CDN
    from termloom.publishing.editor_site import write_editor

    status, local, _ = call(server + "/edit/", raw=True)
    write_editor(config, tmp_path / "edit", version="abc")
    for page in (local.decode(), (tmp_path / "edit/index.html").read_text()):
        policy = re.search(r'Content-Security-Policy" content="([^"]+)"', page)[1]
        inline = re.findall(r"<script>(.*?)</script>", page, re.DOTALL)
        assert len(inline) == 1 and page.index("Content-Security-Policy") < page.index("<script")
        digest = base64.b64encode(hashlib.sha256(inline[0].encode()).digest()).decode()
        assert policy == f"script-src 'self' 'sha256-{digest}' {MERMAID_CDN}; object-src 'none'; base-uri 'self'"
        assert not re.search(r"<[^>]+\son[a-z]+=", page)  # it would block these


def test_mermaid_from_the_project_and_no_articles(config):
    raw = (config.root / "ontology.yaml").read_text()
    (config.root / "ontology.yaml").write_text(raw + "articles:\n  mermaid: vendor/m.js\n")
    cfg = load_config(config.root)
    assert editor_settings(cfg, "local")["articles"]["mermaid"] == {"src": "api/mermaid.js", "sri": ""}
    assert editor_settings(cfg, "github")["articles"]["mermaid"] == {"src": "../assets/mermaid.js", "sri": ""}
    (config.root / "ontology.yaml").write_text(raw + "articles:\n  path: ''\n")
    cfg = load_config(config.root)
    assert editor_settings(cfg, "local")["articles"] is None and "articles" not in snapshot(cfg)


def test_the_websites_editor_gets_the_index_and_not_the_texts(config, tmp_path):
    (config.root / "articles/fleet").mkdir(parents=True)
    (config.root / "articles/fleet/trucks.md").write_text(ARTICLE)
    raw = (config.root / "ontology.yaml").read_text()
    (config.root / "ontology.yaml").write_text(raw + "github:\n  repo: acme/vocab\n")
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(config.root)), out).build()
    snap = json.loads((out / "edit/snapshot.json").read_text())
    assert "texts" not in snap["articles"]
    [a] = snap["articles"]["index"]
    assert a["path"] == "articles/fleet/trucks.md" and a["title"] == "Trucks" and a["main"].endswith("/truck")
    assert (out / "edit/katex/katex.css").is_file()
    for name in ("articleview.js", "articleedit.js", "caret.js"):
        assert (out / "edit" / name).is_file()
