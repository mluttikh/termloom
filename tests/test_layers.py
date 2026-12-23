"""The Python package has seven layers, each a folder of src/termloom, and a module imports only from its own layer or
one below it. When a new import points up, move what both modules need into the lower layer, or pass it in as an argument
(docs/contributing/decisions.md)."""

import ast
import importlib
import re
from pathlib import Path

from termloom import PACKAGE

#: The folders, lowest first. What each is for is in its __init__.py.
LAYERS = ["files", "model", "adapters", "changes", "services", "publishing", "apps"]


def imports(source: str, layer: str) -> set[str]:
    """The layers that a module in `layer` (a folder, such as "files" or "apps/commands") imports from, also inside
    functions."""
    package = ["termloom", *layer.split("/")]
    found = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            paths = [a.name.split(".") for a in node.names]
        elif isinstance(node, ast.ImportFrom):
            base = (package[:len(package) - node.level + 1] if node.level else []) + (node.module.split(".") if node.module else [])
            paths = [[*base, a.name] for a in node.names]
        else:
            continue
        found |= {path[1] for path in paths if path[0] == "termloom" and len(path) > 1 and path[1] in LAYERS}
    return found


def upward(source: str, layer: str) -> set[str]:
    return {other for other in imports(source, layer) if LAYERS.index(other) > LAYERS.index(layer.split("/")[0])}


def test_every_module_is_in_a_layer():
    assert [p.name for p in PACKAGE.glob("*.py")] == ["__init__.py"], "put a new module in the folder of its layer"
    folders = {p.parent.relative_to(PACKAGE).as_posix() for p in PACKAGE.glob("*/**/*.py")}
    assert folders == {*LAYERS, "apps/commands"}
    assert all((PACKAGE / f / "__init__.py").is_file() for f in folders)
    names = [p.name for p in PACKAGE.glob("*/*.py") if p.name != "__init__.py"]
    assert len(names) == len(set(names)), "the docs and comments name a module by its file alone, so a name is used once"


def test_imports_only_point_down():
    found = {f"{p.relative_to(PACKAGE).as_posix()} -> {other}" for p in PACKAGE.glob("*/**/*.py")
             for other in upward(p.read_text(encoding="utf-8"), p.parent.relative_to(PACKAGE).as_posix())}
    assert not found, "imports from a higher layer; see the top of this file"


def test_every_way_to_write_an_import_counts():
    for line in ("from ..publishing.site import SiteBuilder", "from ..publishing import site", "from .. import publishing",
                 "import termloom.publishing.site", "from termloom.publishing.site import x", "from termloom.publishing import site",
                 "from termloom import publishing", "def f():\n    from ..publishing.site import SiteBuilder"):
        assert upward(line, "files") == {"publishing"}, line
        assert not upward(line, "publishing") and not upward(line, "apps"), line
    assert imports("from ...files.config import Config\nfrom ..editing import Server\nfrom . import config_of", "apps/commands") == {"files", "apps"}
    assert not imports("from pathlib import site\nimport site\nfrom .. import __version__", "apps")


def test_python_in_the_workflows_imports_what_exists():
    """The install check runs a line of Python that no other test runs."""
    workflows = [*(Path(__file__).parents[1] / ".github/workflows").glob("*.yml"), *(PACKAGE / "templates/project/_github/workflows").glob("*.yml")]
    lines = [m for f in workflows for m in re.findall(r"from (termloom[\w.]*) import (\w+)", f.read_text(encoding="utf-8"))]
    assert lines
    for module, name in lines:
        assert hasattr(importlib.import_module(module), name) or importlib.import_module(f"{module}.{name}"), (module, name)
