"""The Python package has seven layers, and a module imports only from its own layer or one below it.

The layers aren't folders yet: LAYERS says which module is where. EXCEPTIONS are the imports that still point up.
The list only gets shorter: an import that points up and isn't in it fails here, and so does an entry that is no
longer needed. When a new import points up, move what both modules need into the lower layer, or pass it in as an
argument (docs/contributing/decisions.md)."""

import ast
from pathlib import Path

import termloom

PACKAGE = Path(termloom.__file__).parent

#: Lowest first.
LAYERS = {
    # settings, Turtle, reading a project and its Git history
    "files": "__init__ config external fields fmt history layout namespaces project turtle views",
    # terms, classes, groups, codes, articles, data sources, the engine
    "model": "articles codes data engine experts expressions groups guidance ontology pipeline provenance term_rules",
    # GitHub
    "adapters": "github_api",
    # everything that works out or describes a change
    "changes": "authoring bundle diff patterns proposals rename routing spreadsheet suggestions tidy",
    # checks, reviews, releases, AI drafts, what is sent and listed
    "services": "ai dbt digest gaps notify packs reason release reviews sensitive triage usage_log validate vault waiting",
    # the website
    "publishing": "article_site data_site pages preview site",
    # what people and other programs start
    "apps": "cli doctor editing github_setup mcp scaffold upgrade",
}
LAYER_OF = {module: i for i, modules in enumerate(LAYERS.values()) for module in modules.split()}

#: "module -> the module it imports from a higher layer".
EXCEPTIONS = {
    "articles -> editing",
    "data -> dbt",
    "digest -> site",
    "engine -> reviews",
    "gaps -> mcp",
    "ontology -> authoring",
    "project -> pipeline",
    "proposals -> sensitive",
    "proposals -> validate",
    "provenance -> ai",
    "release -> site",
    "rename -> editing",
    "site -> editing",
    "suggestions -> ai",
    "suggestions -> pages",
    "suggestions -> reviews",
    "suggestions -> triage",
    "vault -> pages",
    "vault -> site",
}


def imports(source: str, modules: set[str]) -> set[str]:
    """The package's modules that a module's source imports, also inside functions."""
    found = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            found |= {a.name.split(".")[1] for a in node.names if a.name.startswith("termloom.")}
        elif isinstance(node, ast.ImportFrom):
            path = (node.module or "").split(".") if node.module else []
            if not node.level and path[:1] != ["termloom"]:
                continue
            path = path if node.level else path[1:]
            found |= {path[0]} if path else {a.name for a in node.names}
    return found & modules


def upward(sources: dict[str, str]) -> set[str]:
    return {f"{m} -> {other}" for m, text in sources.items() for other in imports(text, set(LAYER_OF)) if LAYER_OF[other] > LAYER_OF[m]}


def test_every_module_has_a_layer():
    assert sorted(LAYER_OF) == sorted(p.stem for p in PACKAGE.glob("*.py")), "say in LAYERS which layer a new module is in"
    assert len(LAYER_OF) == sum(len(modules.split()) for modules in LAYERS.values()), "a module is in two layers"


def test_imports_only_point_down():
    found = upward({p.stem: p.read_text(encoding="utf-8") for p in PACKAGE.glob("*.py")})
    assert not found - EXCEPTIONS, "imports from a higher layer; see the top of this file"
    assert not EXCEPTIONS - found, "these no longer point up: take them out of EXCEPTIONS"


def test_every_way_to_write_an_import_counts():
    for line in ("from .site import SiteBuilder", "from . import site", "import termloom.site", "from termloom.site import x",
                 "from termloom import site", "def f():\n    from .site import SiteBuilder"):
        assert upward({"config": line}) == {"config -> site"}, line
    assert upward({"site": "from .config import Config\nfrom pathlib import site\nimport site"}) == set()
