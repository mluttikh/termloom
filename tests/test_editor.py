import json
import shutil
import subprocess
from pathlib import Path

import pytest
from rdflib import BNode, Graph

from termloom.files.config import load_config
from termloom.files.fmt import format_text
from termloom.files.project import iter_ttl_files

ROOT = Path(__file__).parent.parent
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="needs Node.js")


def run_js(config, files, edits=()):
    payload = {"prefixes": config.all_prefixes(), "languages": config.languages, "files": files, "edits": list(edits)}
    r = subprocess.run(["node", str(ROOT / "tests" / "js" / "turtle_parity.mjs")], input=json.dumps(payload),
                       capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


@pytest.mark.parametrize("which", ["demo", "test-project"])
def test_browser_formatter_matches_termloom_fmt(which, project_dir):
    root = ROOT / "examples" / "acme-logistics" if which == "demo" else project_dir
    config = load_config(root)
    files = {str(p.relative_to(root)): p.read_text(encoding="utf-8") for p in iter_ttl_files(root)}
    result = run_js(config, files)["files"]
    for path, text in files.items():
        assert result[path].get("text") == format_text(config, text), (path, result[path].get("error"))
    assert any(isinstance(x, BNode) for text in files.values() for t in Graph().parse(data=text, format="turtle")
               for x in t)  # blank nodes are part of the comparison


def test_browser_edits_are_canonical(config):
    b = config.base_iri
    skos = "http://www.w3.org/2004/02/skos/core#"
    tricky = ['He said "hi" \\ bye', "two\nlines", "tab\there", "emoji 😀 and ﬁ ligature", "Ünïcode", ""]
    triples = [
        [{"iri": b + "new-term"}, {"iri": "http://www.w3.org/1999/02/22-rdf-syntax-ns#type"}, {"iri": skos + "Concept"}],
        [{"iri": b + "new-term"}, {"iri": skos + "inScheme"}, {"iri": b + "fleet"}],
        [{"iri": b + "new-term"}, {"iri": skos + "broader"}, {"iri": b + "truck"}],
        [{"iri": b + "new-term"}, {"iri": skos + "broader"}, {"iri": b + "has space"}],
        [{"iri": b + "new-term"}, {"iri": "http://www.w3.org/2002/07/owl#deprecated"},
         {"lit": "true", "dt": "http://www.w3.org/2001/XMLSchema#boolean"}],
        [{"iri": b + "new-term"}, {"iri": "http://purl.org/dc/terms/created"},
         {"lit": "2027-01-05", "dt": "http://www.w3.org/2001/XMLSchema#date"}],
        [{"iri": b + "new-term"}, {"iri": "http://example.org/custom#prop"}, {"lit": "x"}],
    ]
    for i, text in enumerate(tricky):
        triples.append([{"iri": b + "new-term"}, {"iri": skos + "altLabel"}, {"lit": text, "lang": ["en", "nl", "de"][i % 3]}])
    out = run_js(config, {}, [triples])["edits"][0]
    assert out == format_text(config, out)
    assert '"""two\nlines"""@nl' in out and "<https://example.org/test/has space>" in out


AWKWARD_BLANK_NODES = """
@prefix ex: <https://example.org/test/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

ex:A rdfs:subClassOf [ owl:onProperty ex:p ; owl:someValuesFrom [ owl:unionOf ( ex:B ex:C [ owl:complementOf ex:D ] ) ] ],
    [ owl:onProperty ex:p ; owl:qualifiedCardinality "1"^^xsd:nonNegativeInteger ; owl:onClass ex:B ],
    [ owl:onProperty ex:q ; owl:hasValue "x"@en ], [], [ owl:onProperty ex:p ; owl:someValuesFrom ex:B ] ;
  ex:list ( "a" 1 2.5 true ( ex:x ) ) , () ;
  ex:shared _:s1 .
ex:B ex:shared _:s1 .
_:s1 ex:name "shared" ; ex:loop _:s2 .
_:s2 ex:loop _:s1 .
[] a owl:AllDisjointClasses ; owl:members ( ex:B ex:C ) .
[ a owl:AllDisjointClasses ; owl:members ( ex:A ex:D ) ] .
_:lonely ex:p [ ex:q [ ex:r "deep" ] ] .
_:half rdf:first ex:x .
"""


def test_awkward_blank_nodes_are_written_like_termloom_fmt(config):
    text = AWKWARD_BLANK_NODES.replace("@prefix ex:", "@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .\n@prefix ex:")
    expected = format_text(config, text)
    result = run_js(config, {"awkward": text, "canonical": expected})["files"]
    assert result["awkward"].get("text") == expected, result["awkward"].get("error")
    assert result["canonical"].get("text") == expected


def test_opening_and_saving_a_term_changes_nothing():
    from termloom.model.project_data import editor_settings, snapshot

    config = load_config(ROOT / "examples" / "acme-logistics")
    payload = {"settings": editor_settings(config, "local"), "files": snapshot(config)["files"]}
    r = subprocess.run(["node", str(ROOT / "tests" / "js" / "model_roundtrip.mjs")], input=json.dumps(payload),
                       capture_output=True, text=True, check=True)
    result = json.loads(r.stdout)
    assert result["terms"] == 39
    assert result["ontology"] == 23  # 19 classes and properties, 4 individuals
    assert "shapes/vocabulary.ttl" in payload["files"]  # the SHACL rules, which classes' checks edit
    assert result["differences"] == []


@pytest.fixture
def local_server(config):
    import threading
    from http.server import ThreadingHTTPServer

    from termloom.apps.editing import LocalEditor, make_handler

    server = ThreadingHTTPServer(("127.0.0.1", 0), None)
    port = server.server_address[1]
    server.RequestHandlerClass = make_handler(LocalEditor(config), port)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{port}"
    server.shutdown()
    server.server_close()


def call(url, method="GET", body=None, headers=None):
    import urllib.error
    import urllib.request

    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


def test_local_editor_reads_and_writes_term_files(local_server, config):
    from termloom.apps.editing import blob_sha

    status, settings = call(local_server + "/edit/settings.json")
    assert status == 200 and settings["mode"] == "local" and settings["modules"][0]["id"] == "fleet"
    status, snap = call(local_server + "/edit/snapshot.json")
    path = next(p for p in snap["files"] if p.endswith("/truck.ttl"))
    status, f = call(local_server + "/edit/api/file?path=" + path)
    assert f["exists"] and f["sha"] == blob_sha(f["text"].encode())

    new = f["text"].replace('"lorry"@en', '"heavy goods vehicle"@en,\n        "lorry"@en')
    ok = {"X-Termloom": "1"}
    assert call(local_server + "/edit/api/file", "PUT", {"path": path, "text": new, "sha": "0" * 40}, ok)[0] == 409
    status, result = call(local_server + "/edit/api/file", "PUT", {"path": path, "text": new, "sha": f["sha"]}, ok)
    assert status == 200, result
    assert (config.root / path).read_text() == new and result["issues"] == []

    messy = new.replace(" ;\n    ", " ;\n  ")
    status, result = call(local_server + "/edit/api/file", "PUT", {"path": path, "text": messy, "sha": result["sha"]}, ok)
    assert status == 500 and "differs from 'termloom check --fix'" in result["message"]


def test_local_editor_refuses_other_files_and_sites(local_server):
    ok = {"X-Termloom": "1"}
    for path in ("ontology.yaml", "../../etc/passwd.ttl", "shapes/notes.md"):
        assert call(local_server + "/edit/api/file", "PUT", {"path": path, "text": "", "sha": None}, ok)[0] == 403
        assert call(local_server + "/edit/api/file?path=" + path)[0] == 403
    # Without the header that other websites can't send, nothing is written.
    assert call(local_server + "/edit/api/file", "PUT", {"path": "x.ttl", "text": "", "sha": None})[0] == 403
    # A different host name (DNS rebinding) is refused.
    assert call(local_server + "/edit/settings.json", headers={"Host": "evil.example"})[0] == 403
    assert call(local_server + "/edit/../../ontology.yaml")[0] == 404


def test_website_includes_the_editor(project_dir, tmp_path):
    from termloom.files.project import load_project
    from termloom.model.ontology import add_class
    from termloom.publishing.site import SiteBuilder

    add_class(load_config(project_dir), "fleet", term="truck")
    out = tmp_path / "site"
    SiteBuilder(load_project(load_config(project_dir)), out).build()
    settings = json.loads((out / "edit" / "settings.json").read_text())
    assert settings["mode"] == "github" and settings["github"]["repo"] == "acme/test-vocab"
    assert any(p.endswith("truck.ttl") for p in json.loads((out / "edit" / "snapshot.json").read_text())["files"])
    assert 'href="../edit/#term=truck"' in (out / "c" / "truck.html").read_text()
    assert 'href="../edit/#class=Truck"' in (out / "o" / "Truck.html").read_text()


def run_javascript_tests(files):
    r = subprocess.run(["node", "--test", *sorted(str(p) for p in files)], capture_output=True, text=True)
    out = r.stdout + r.stderr
    assert r.returncode == 0, out[out.find("failing tests:"):][:6000] if "failing tests:" in out else out[-6000:]


JAVASCRIPT_TESTS = set((ROOT / "tests" / "js").glob("*.test.mjs"))
SPEED_TESTS = {ROOT / "tests" / "js" / "perf.test.mjs"}


def test_editor_javascript_tests():
    run_javascript_tests(JAVASCRIPT_TESTS - SPEED_TESTS)


@pytest.mark.speed
def test_the_editor_stays_within_its_time_budgets():
    """It times the editor, so it needs the machine to itself: CI runs it after the others, which run side by side."""
    assert SPEED_TESTS <= JAVASCRIPT_TESTS
    run_javascript_tests(SPEED_TESTS)


def test_local_editor_refuses_a_new_file_differing_only_in_case(local_server, config):
    path = "vocab/fleet/Truck.ttl"
    text = (config.root / "vocab/fleet/truck.ttl").read_text().replace("t:truck", "t:Truck")
    status, result = call(local_server + "/edit/api/file", "PUT", {"path": path, "text": text, "sha": None}, {"X-Termloom": "1"})
    assert status == 409 and "differs only in upper/lower case" in result["message"]
    assert [p.name for p in (config.root / "vocab/fleet").iterdir() if p.name.lower() == "truck.ttl"] == ["truck.ttl"]


def test_browser_formatter_matches_termloom_fmt_for_classes_and_properties(config):
    """The editor doesn't edit classes yet, but it rewrites files with the same writer as everything else."""
    from termloom.model.ontology import add_class, add_property

    add_class(config, "fleet", term="truck")
    add_class(config, "fleet", "Person", definition="A human being.", subclass_of=["schema:Person"])
    add_property(config, "fleet", "has driver", domain=["Truck"], range="Person", definition="Who drives it.")
    add_property(config, "fleet", "has weight", domain=["Truck"], range="number", definition="In kilograms.")
    root = config.root
    files = {str(p.relative_to(root)): p.read_text(encoding="utf-8") for p in (root / "vocab/fleet/_ontology").glob("*.ttl")}
    result = run_js(config, files)["files"]
    for path, text in files.items():
        assert result[path]["text"] == format_text(config, text) == text, path


def test_local_editor_moves_deletes_and_puts_back_in_one_go(local_server, config):
    """A move is one commit of two files; nothing changes if one of them is stale; undo puts back the
    version of Git's last commit."""
    from termloom.apps.editing import blob_sha

    root, ok = config.root, {"X-Termloom": "1"}
    subprocess.run(["git", "init", "-q"], cwd=root, check=True)
    subprocess.run(["git", "add", "-A"], cwd=root, check=True)
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "start"], cwd=root, check=True)
    old = "vocab/fleet/van.ttl"
    text = (root / old).read_text()
    sha = blob_sha(text.encode())
    moved = "vocab/fleet/sub/van.ttl"
    stale = [{"path": old, "text": None, "sha": "0" * 40}, {"path": moved, "text": text, "sha": None}]
    assert call(local_server + "/edit/api/commit", "POST", {"changes": stale}, ok)[0] == 409
    assert (root / old).exists() and not (root / moved).exists()  # nothing changed

    status, result = call(local_server + "/edit/api/commit", "POST",
                          {"changes": [{"path": old, "text": None, "sha": sha}, {"path": moved, "text": text, "sha": None}]}, ok)
    assert status == 200, result
    assert not (root / old).exists() and (root / moved).read_text() == text
    status, changes = call(local_server + "/edit/api/changes")
    assert sorted((c["path"], c["status"]) for c in changes["files"]) == [(moved, "added"), (old, "removed")]

    # Undo: the official version comes back, the new file goes, and its empty folder too.
    assert call(local_server + "/edit/api/original?path=" + old)[1] == {"exists": True, "text": text}
    assert call(local_server + "/edit/api/original?path=" + moved)[1] == {"exists": False}
    undo = [{"path": old, "text": text, "sha": None}, {"path": moved, "text": None, "sha": sha}]
    assert call(local_server + "/edit/api/commit", "POST", {"changes": undo}, ok)[0] == 200
    assert (root / old).read_text() == text and not (root / "vocab/fleet/sub").exists()
    assert call(local_server + "/edit/api/changes")[1]["files"] == []

    # Module files and other folders stay out of reach; a module's _scheme.ttl may change (a new code system
    # is declared there), but not go.
    for path in ("vocab/fleet/_scheme.ttl", "vocab/fleet/_ontology/sub/Truck.ttl", "shapes/notes.md"):
        assert call(local_server + "/edit/api/commit", "POST", {"changes": [{"path": path, "text": None, "sha": None}]}, ok)[0] == 403
    scheme = root / "vocab/fleet/_scheme.ttl"
    declared = scheme.read_text() + "\nt:fleet-codes\n    a rdfs:Datatype ;\n    rdfs:label \"Fleet codes\"@en ;\n    rdfs:isDefinedBy t:fleet .\n"
    declared = format_text(config, declared.replace("@prefix skos:", "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n@prefix skos:", 1))
    change = {"path": "vocab/fleet/_scheme.ttl", "text": declared, "sha": blob_sha(scheme.read_bytes())}
    assert call(local_server + "/edit/api/commit", "POST", {"changes": [change]}, ok)[0] == 200
    assert scheme.read_text() == declared
    assert call(local_server + "/edit/api/commit", "POST", {"changes": []}, ok)[0] == 400
    assert call(local_server + "/edit/api/commit", "POST", {"changes": undo})[0] == 403  # no X-Termloom header


def test_every_editor_file_is_served():
    from termloom.publishing.editor_site import EDITOR_FILES

    assert {"index.html", "app.js", "editor.css", "rules.json", "checks-worker.js"} < set(EDITOR_FILES)
    assert "run.mjs" not in EDITOR_FILES  # only for Node.js (engine.py)


FOREIGN_ONTOLOGY = """
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix t: <https://example.org/test/> .
@prefix to: <https://example.org/test/ontology/> .

to:Lorry a owl:Class ;
  rdfs:label "Lorry"@en, "Truck"@en, "Vrachtwagen"@nl, "untagged" ;
  rdfs:comment "Written by hand."@en, "A second comment."@en ;
  skos:definition "A big vehicle."@en, "Another definition."@en ;
  rdfs:isDefinedBy <https://example.org/test/ontology>, t:fleet ;
  rdfs:seeAlso <https://en.wikipedia.org/wiki/Truck> ;
  rdfs:subClassOf to:Vehicle, [ owl:onProperty to:hasDriver ; owl:someValuesFrom to:Person ],
    [ owl:unionOf ( to:Vehicle to:Person ) ], [ owl:onProperty to:plate ; owl:hasValue "XX-01" ] ;
  owl:equivalentClass to:Truck2, [ owl:intersectionOf ( to:Vehicle [ owl:onProperty to:hasDriver ; owl:minCardinality 1 ] ) ] ;
  owl:deprecated true ;
  owl:hasKey ( to:plate ) .

to:Truck2 a rdfs:Class ; skos:prefLabel "Truck two"@en, "Second truck name"@en ; skos:altLabel "T2"@en ;
  rdfs:isDefinedBy t:fleet ; dcterms:isReplacedBy to:Lorry, to:Vehicle .

to:hasDriver a owl:ObjectProperty, owl:FunctionalProperty, owl:TransitiveProperty, owl:IrreflexiveProperty ;
  rdfs:label "has driver"@en ; rdfs:isDefinedBy t:fleet ;
  rdfs:domain [ owl:unionOf ( to:Vehicle to:Lorry ) ] ; rdfs:range to:Person, to:Driver ;
  owl:propertyChainAxiom ( to:hasVehicle to:hasDriver ) ; owl:equivalentProperty to:drivenBy ;
  owl:inverseOf [ owl:inverseOf to:drives ] .

to:plate a owl:DatatypeProperty ; rdfs:label "plate"@en ; rdfs:isDefinedBy t:fleet ;
  rdfs:range [ a rdfs:Datatype ; owl:onDatatype xsd:string ; owl:withRestrictions ( [ xsd:maxLength 8 ] ) ] .
"""


def test_saving_classes_written_by_hand_loses_nothing(config):
    """Every class and property of a file the editor didn't write: saved unchanged, the graph stays the same;
    with a new definition, only that changes. What the form has no field for is listed in words."""
    from rdflib import Literal, URIRef
    from rdflib.compare import isomorphic
    from rdflib.namespace import SKOS

    from termloom.model.project_data import editor_settings

    path = "vocab/fleet/_ontology/Lorry.ttl"
    payload = {"settings": editor_settings(config, "local"), "files": {path: FOREIGN_ONTOLOGY}}
    r = subprocess.run(["node", str(ROOT / "tests" / "js" / "ontology_roundtrip.mjs")], input=json.dumps(payload),
                       capture_output=True, text=True, check=True)
    result = json.loads(r.stdout)[path]
    assert len(result) == 4
    original = Graph().parse(data=FOREIGN_ONTOLOGY, format="turtle")
    for subject, saved in result.items():
        assert isomorphic(Graph().parse(data=saved["same"], format="turtle"), original), subject
        changed = Graph().parse(data=saved["changed"], format="turtle")
        expected = Graph().parse(data=FOREIGN_ONTOLOGY, format="turtle")
        s = URIRef(subject)
        first = sorted(o for o in expected.objects(s, SKOS.definition) if o.language == "en")[:1]
        for o in first:
            expected.remove((s, SKOS.definition, o))
        expected.add((s, SKOS.definition, Literal("Changed in the editor.", lang="en")))
        assert isomorphic(changed, expected), subject
    kept = result["https://example.org/test/ontology/Lorry"]["kept"]
    assert "see also: https://en.wikipedia.org/wiki/Truck" in kept
    lorry = result["https://example.org/test/ontology/Lorry"]
    assert lorry["defined"] == ["to:Vehicle and (hasDriver min 1)"]  # the full definition is edited in the builder
    assert lorry["fixedRules"] == [] and sorted(lorry["rules"]) == [
        "hasDriver some to:Person", 'plate value "XX-01"', "to:Vehicle or to:Person"]
    assert not any(k.startswith("identified by: ") for k in kept)  # the key is a field now
    assert 'definition: "Another definition." (English)' in kept
    driver = result["https://example.org/test/ontology/hasDriver"]["kept"]
    assert not any(k.startswith(("follows from", "same as", "nothing has it")) for k in driver)  # now fields
    assert "inverse of: the other direction of to:drives" in driver
    assert "domain: to:Vehicle or Lorry" in driver  # only named classes are fields


def test_local_editor_says_what_waits(config, monkeypatch):
    """The Workspace's "Waiting for a decision", from waiting.py, with a token that can read GitHub."""
    import sys

    from termloom.adapters.github_api import GitHubAPI
    from termloom.apps.editing import LocalEditor

    sys.path.insert(0, str(Path(__file__).parent))
    from fake_github import FakeGitHub

    gh = FakeGitHub(repo="acme/test-vocab")
    gh.open_issue("x", "[Change] Truck", ["feedback", "module:fleet"], created="2026-01-05T09:00:00Z")
    monkeypatch.setattr("termloom.adapters.github_api.login", lambda cfg: GitHubAPI(gh.api, "t", gh.repo, gh))
    got = LocalEditor(config).waiting()
    assert got["available"] and [(w["title"], w["module"], w["created"]) for w in got["items"]] == [
        ("[Change] Truck", "fleet", "2026-01-05")]
    monkeypatch.setattr("termloom.adapters.github_api.login", lambda cfg: None)
    assert LocalEditor(config).waiting() == {"available": False, "items": []}


def test_local_editor_knows_who_checks_an_article(local_server, config, monkeypatch):
    """The name for "I checked this": the account on GitHub, or else the name that Git puts in commits."""
    import subprocess
    from types import SimpleNamespace

    from termloom.adapters.github_api import GitHubError

    for args in (["init", "-q"], ["config", "user.name", "Ann Example"]):
        subprocess.run(["git", *args], cwd=config.root, check=True)
    url = f"{local_server}/edit/api/me"
    monkeypatch.setattr("termloom.adapters.github_api.login", lambda cfg: SimpleNamespace(request=lambda *a: {"login": "ann"}))
    assert call(url)[1] == {"name": "@ann"}

    def refused(*args):
        raise GitHubError(403, "Resource not accessible by integration")

    for login in (lambda cfg: None, lambda cfg: SimpleNamespace(request=refused)):
        monkeypatch.setattr("termloom.adapters.github_api.login", login)
        assert call(url)[1] == {"name": "Ann Example"}


def test_local_editor_decides_on_suggestions(local_server, config, monkeypatch):
    """Accept, change first and decline from the editor on this computer, as backends.js does on GitHub."""
    import sys

    from termloom.adapters.github_api import GitHubAPI

    sys.path.insert(0, str(Path(__file__).parent))
    from fake_github import FakeGitHub

    gh = FakeGitHub(repo="acme/test-vocab")
    good, bad, question = (gh.open_issue("text", "[Change] Truck", ["feedback", kind]) for kind in ("change", "new-term", "comment"))
    monkeypatch.setattr("termloom.adapters.github_api.login", lambda cfg: GitHubAPI(gh.api, "t", gh.repo, gh))
    url, own = f"{local_server}/edit/api/suggestion", {"X-Termloom": "1"}
    status, got = call(f"{url}?number={good}")
    assert status == 200 and got["issue"]["body"] == "text" and got["comments"] == got["pulls"] == []
    assert call(f"{url}?number=x")[0] == 400
    accept = {"number": good, "seen": "text", "accept": True, "body": "better"}
    assert call(url, "POST", accept)[0] == 403  # not from another website
    assert call(url, "POST", {**accept, "seen": "older"}, own)[0] == 409
    assert "accepted" not in gh.issue_labels[good] and gh.issues[good]["body"] == "text"
    assert call(url, "POST", accept, own)[0] == 200
    assert "accepted" in gh.issue_labels[good] and gh.issues[good]["body"] == "better"
    decline = {"number": bad, "seen": "text", "accept": False}
    assert call(url, "POST", decline, own)[0] == 400  # with a reason
    assert call(url, "POST", {**decline, "reason": "We count crates."}, own)[0] == 200
    assert gh.issues[bad]["state"] == "closed" and gh.comments[bad][-1]["body"] == "**Not taken over.** We count crates."
    assert call(url, "POST", {**decline, "number": question, "reason": "x"}, own)[0] == 400
    assert gh.issues[question]["state"] == "open"
    monkeypatch.setattr("termloom.adapters.github_api.login", lambda cfg: None)
    assert "gh auth login" in call(f"{url}?number={good}")[1]["message"]


def test_local_editor_makes_a_module_as_add_module_does(local_server, config):
    """The editor's New module… on this computer: ontology.yaml, the module's scheme and CODEOWNERS, and the
    same checks as termloom add module (an identifier that is a term's, a steward that isn't a GitHub name)."""
    from termloom.changes.routing import CODEOWNERS, codeowners
    from termloom.files.config import load_config

    ok = {"X-Termloom": "1"}
    (config.root / CODEOWNERS).parent.mkdir(parents=True, exist_ok=True)
    (config.root / CODEOWNERS).write_text(codeowners(config), encoding="utf-8")
    new = {"id": "customs", "title": "Customs: imports", "aim": "ontology", "steward": "@ann", "questions": ["Which  goods need a licence?", " "],
           "description": 'Import and export declarations, and "duties".'}
    assert call(local_server + "/edit/api/module", "POST", new)[0] == 403  # not from the editor
    term = next(p.stem for p in (config.root / "vocab/fleet").glob("*.ttl") if not p.stem.startswith("_"))
    status, out = call(local_server + "/edit/api/module", "POST", {**new, "id": term}, ok)
    assert status == 400 and "already a term" in out["message"]
    assert call(local_server + "/edit/api/module", "POST", {**new, "steward": "ann smith"}, ok)[0] == 400
    assert call(local_server + "/edit/api/module", "POST", {**new, "aim": "galaxy"}, ok)[0] == 400
    assert call(local_server + "/edit/api/module", "POST", {**new, "id": "_x"}, ok)[0] == 400
    assert call(local_server + "/edit/api/module", "POST", new, ok) == (200, {"id": "customs", "path": "vocab/customs"})
    assert call(local_server + "/edit/api/module", "POST", new, ok)[0] == 409
    module = load_config(config.root).module("customs")
    assert (module.title, module.aim, module.steward) == ("Customs: imports", "ontology", "@ann")
    assert (config.root / "questions/customs.yaml").read_text(encoding="utf-8") == '- question: "Which goods need a licence?"\n'
    assert module.description == 'Import and export declarations, and "duties".'
    assert "skos:definition" in (config.root / "vocab/customs/_scheme.ttl").read_text(encoding="utf-8")
    assert "/vocab/customs/ @ann" in (config.root / CODEOWNERS).read_text(encoding="utf-8")
    status, settings = call(local_server + "/edit/settings.json")
    assert "customs" in [m["id"] for m in settings["modules"]] and settings["aimHelp"]["ontology"]
