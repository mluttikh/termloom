"""termloom: Git-native ontology toolkit for domain experts and ontology designers.

From Python: ``termloom.load(folder)`` gives a project to check, edit, build and export (docs/reference/python-api.md). Only
the names in ``__all__`` are meant for other programs."""

from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .apps.api import Issue, Project, ProjectError, export_formats, load

__version__ = "0.14.3"
__all__ = ["Issue", "Project", "ProjectError", "__version__", "export_formats", "load"]
PACKAGE = Path(__file__).parent  # with the editor, the templates and the schemas in it


def __getattr__(name: str):
    """The names of the API, loaded when they are used: the command line imports this file for every command."""
    if name in __all__:
        from .apps import api

        return getattr(api, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
