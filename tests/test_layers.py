"""The Python package has seven layers, and a module imports only from its own layer or one below it.

The layers aren't folders yet: LAYERS says which module is where. When a new import points up, move what both modules
need into the lower layer, or pass it in as an argument (docs/contributing/decisions.md)."""

import ast
from pathlib import Path

import termloom

PACKAGE = Path(termloom.__file__).parent

#: Lowest first.
LAYERS = {
    # settings, Turtle, reading a project and its Git history
    "files": "__init__ config external fields fmt history layout names namespaces project questions turtle views",
    # terms, classes, groups, codes, articles, data sources, the engine
    "model": "articles campaigns codes data dbt editor_data engine experts expressions groups guidance ontology patterns pipeline "
             "provenance sensitive term_rules",
    # GitHub
    "adapters": "github_api",
    # everything that works out or describes a change
    "changes": "authoring bundle diff rename routing spreadsheet tidy",
    # checks, reviews, suggestions, proposals, AI drafts, what is sent and listed
    "services": "ai notify packs proposals reason reviews suggestions triage usage_log validate waiting",
    # the website, and what else is made from the whole project: releases, the digest, Obsidian's cards
    "publishing": "article_site data_site digest editor_site pages preview release site vault",
    # what people and other programs start
    "apps": "cli doctor editing gaps github_setup mcp scaffold upgrade",
}
LAYER_OF = {module: i for i, modules in enumerate(LAYERS.values()) for module in modules.split()}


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
    assert not found, "imports from a higher layer; see the top of this file"


def test_every_way_to_write_an_import_counts():
    for line in ("from .site import SiteBuilder", "from . import site", "import termloom.site", "from termloom.site import x",
                 "from termloom import site", "def f():\n    from .site import SiteBuilder"):
        assert upward({"config": line}) == {"config -> site"}, line
    assert upward({"site": "from .config import Config\nfrom pathlib import site\nimport site"}) == set()
