"""termloom from Python: load a project, check it, edit its terms, build its website and export it. ``import termloom``
offers these names (docs/reference/python-api.md); everything else in the package can change with any release.

An export format is a function that takes the Project and returns a text or bytes. A package adds one with an entry point in
the group ``termloom.exports``."""

from __future__ import annotations

from importlib.metadata import EntryPoint, entry_points
from os import PathLike
from pathlib import Path
from typing import TYPE_CHECKING

from ..files.config import ConfigError, load_config
from ..files.project import load_project
from ..services.validate import Issue

if TYPE_CHECKING:
    from rdflib import Graph

    from ..publishing.site_views import SiteViews

EXPORTS = "termloom.exports"  # the entry point group


class ProjectError(Exception):
    """What was asked can't be done with this project; the message says why."""


def load(path: str | PathLike[str] | None = None) -> Project:
    """The project in the folder `path` or the nearest one above it with an ontology.yaml (default: from the current folder).
    Files that can't be read don't stop it: `Project.check` reports them."""
    return Project(path)


class Project:
    """A project as its files were when it was loaded, with the edits made since. Use `load` to get one."""

    def __init__(self, path: str | PathLike[str] | None = None):
        try:
            self._loaded = load_project(load_config(None if path is None else Path(path)))
        except ConfigError as exc:
            raise ProjectError(str(exc)) from exc
        self._on_disk: dict[Path, str | None] = {}  # the files that edits changed, as they were loaded (None: not there)
        self._views: SiteViews | None = None

    @property
    def root(self) -> Path:
        """The project's folder."""
        return self._loaded.config.root

    def __repr__(self) -> str:
        return f"<termloom project {self._loaded.config.title!r} in {self.root}>"

    # -- reading ----------------------------------------------------------------------------------------

    def check(self) -> list[Issue]:
        """What `termloom validate` reports, for the project with its edits."""
        from ..services.validate import validate

        return validate(self._loaded)

    def graph(self) -> Graph:
        """The published data, as in the website's Turtle download: a new rdflib graph."""
        from ..publishing.site_files import published_graph

        return published_graph(self._read())

    def digest(self) -> dict:
        """The ontology digest: every term, class, property and individual, as plain data with a documented format."""
        from ..publishing.digest import make

        return make(self._read())

    def articles(self) -> list[dict]:
        """The articles, each with its text as ordinary Markdown: live parts filled in, links to terms as links to their web
        address, and links to articles and pictures as paths from the project's folder, starting with a slash."""
        from ..publishing.site_views import SiteViews

        self._readable()
        views = SiteViews(self._loaded)
        views.read_articles()
        if not views.articles:
            return []
        with views.pages_engine({}) as pages:
            return pages.call("articlesToShare", {})

    def sources(self) -> list[dict]:
        """What the vocabulary rests on, each source once, with the terms and articles that name it: as the website shows it, so of
        an internal source only its title, its number and whom to ask, and no restricted ones."""
        from ..publishing.site_views import SiteViews

        self._readable()
        views = SiteViews(self._loaded)
        views.read_articles()
        with views.pages_engine({}) as pages:
            return pages.call("sourcesToShare", {})

    def _read(self) -> SiteViews:
        from ..publishing.site_views import SiteViews

        self._readable()
        if self._views is None:
            self._views = SiteViews(self._loaded)
        return self._views

    def _readable(self) -> None:
        if self._loaded.errors:
            raise ProjectError("These files can't be read: " + "; ".join(
                f"{self._loaded.config.rel(e.path)}: {e.message}" for e in self._loaded.errors))

    # -- editing ----------------------------------------------------------------------------------------

    def apply(self, edits: list[dict]) -> list[dict]:
        """Make these edits, in order, in memory: `save` writes them. All of them, or none when one can't be made
        (ProjectError). Returns the edits that changed something, with what they replaced."""
        from ..files.project import replace_files
        from ..model.engine import EngineError, ask

        if isinstance(edits, dict):
            raise ProjectError("apply takes a list of edits.")
        edits = list(edits)
        try:
            done = ask(self._loaded, "edit", edits)
        except (EngineError, TypeError, ValueError) as exc:  # not JSON, or no engine on this computer
            raise ProjectError(f"The edits can't be made: {exc}") from exc
        if "problem" in done:
            raise ProjectError(f"Edit {done['at'] + 1} of {len(edits)}: {done['problem']}")
        texts = {self.root / c["path"]: c["text"] for c in done["changes"]}
        for path in texts:
            self._on_disk.setdefault(path, self._loaded.texts.get(path))
        replace_files(self._loaded, texts)
        self._views = None
        return done["made"]

    def save(self) -> list[Path]:
        """Write the files that edits changed, and return them. Nothing is written when one of them was changed on disk
        since the project was loaded (ProjectError)."""
        for path, was in self._on_disk.items():
            if (path.read_text(encoding="utf-8") if path.is_file() else None) != was:
                raise ProjectError(f"{self._loaded.config.rel(path)} was changed after the project was loaded, so nothing was "
                                   "saved. Load the project again and repeat the edits.")
        written = self._changed()
        for path in written:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(self._loaded.texts[path], encoding="utf-8")
        self._on_disk.clear()
        return written

    def _changed(self) -> list[Path]:
        """The files that `save` would write."""
        return [path for path, was in self._on_disk.items() if self._loaded.texts[path] != was]

    # -- publishing -------------------------------------------------------------------------------------

    def build(self, out: str | PathLike[str]) -> Path:
        """Build the website into the folder `out`, which must be new, empty, or an earlier website by termloom: that is
        deleted first. Returns the folder."""
        from ..publishing.site import SiteBuilder

        self._readable()
        folder = Path(out).resolve()
        try:
            SiteBuilder(self._loaded, folder).build()
        except FileExistsError as exc:
            raise ProjectError(str(exc)) from exc
        return folder

    def export(self, name: str) -> str | bytes:
        """The project in the format `name`: one of `export_formats()`."""
        self._readable()
        return _format(name)(self)


# -- export formats ------------------------------------------------------------------------------------------------------


def _own() -> dict:
    from ..publishing import digest
    from ..publishing.site_files import DOWNLOADS, download

    def text(name: str):
        return lambda project: download(project._read(), name)

    return {name: text(name) for name in DOWNLOADS} | {"digest": lambda project: digest.dumps(project.digest())}


def _others() -> dict[str, list[EntryPoint]]:
    found: dict[str, list[EntryPoint]] = {}
    for e in entry_points(group=EXPORTS):
        found.setdefault(e.name, []).append(e)
    return found


def export_formats() -> list[str]:
    """The names of the formats `Project.export` knows: termloom's own, then those of installed packages."""
    own = list(_own())
    return own + sorted(set(_others()) - set(own))


def _format(name: str):
    own = _own()
    if name in own:
        return own[name]
    found = _others().get(name, [])
    if not found:
        raise ProjectError(f"There is no export format '{name}'. Use one of: {', '.join(export_formats())}.")
    if len(found) > 1:
        packages = " and ".join(sorted(e.dist.name if e.dist else e.value for e in found))
        raise ProjectError(f"More than one package adds the export format '{name}': {packages}. Uninstall one of them.")
    try:
        make = found[0].load()
    except (ImportError, AttributeError) as exc:
        raise ProjectError(f"The export format '{name}' can't be loaded from {found[0].value}: {exc}") from exc

    def run(project: Project) -> str | bytes:
        made = make(project)
        if not isinstance(made, str | bytes):
            raise ProjectError(f"The export format '{name}' ({found[0].value}) must return a text or bytes, not {type(made).__name__}.")
        return made

    return run
