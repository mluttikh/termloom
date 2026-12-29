"""Command-line interface: ``termloom <command>``. The commands are in commands/."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from .. import __version__
from ..files.config import ConfigError, find_root, not_utf8
from .commands import assistants, checks, lookup, project, reviews, terms, website
from .conduct import FINE, WRONG, Command, Stop, Usage, code_of, equip, failed, read, run
from .renamed import new_name

#: Every command, as `termloom --help` and the documentation group them.
COMMANDS = {
    "Every day": [website.options_edit, lookup.options_find, lookup.options_show, terms.options_add, lookup.options_set, terms.options_rename,
                  checks.options_check, checks.options_guide, checks.options_explain],
    "Share": [checks.options_diff, reviews.options_propose, website.options_build, website.options_serve, website.options_release],
    "Project": [project.options_init, project.options_doctor, project.options_upgrade, project.options_completion],
    "More": [terms.options_sheet, terms.options_external, terms.options_source, terms.options_data, website.options_convert,
             reviews.options_github, assistants.options_ai, reviews.options_ci],
}
EXAMPLES = """  termloom edit                                          open the editor in your browser
  termloom add term "Euro pallet" --broader Pallet       add a term
  termloom show Pallet                                   read what is there
  termloom check                                         find mistakes"""


class _Parser(Command):
    """The help of `termloom` itself: its commands in groups."""

    groups: dict[str, list[tuple[str, str]]]

    def format_help(self) -> str:
        width = max(len(name) for commands in self.groups.values() for name, _ in commands)
        out = [f"{self.description}\n", "Usage: termloom [-C FOLDER] COMMAND ...\n"]
        for title, commands in self.groups.items():
            out += [title, *(f"  {name:{width}}  {what}" for name, what in commands), ""]
        out += ["Options", "  -C, --project FOLDER  the project (default: the nearest folder upwards with an ontology.yaml)",
                "  --version             show termloom's version", "", "Examples", EXAMPLES, "",
                "Help for one command: termloom help add term    Guide: https://mluttikh.github.io/termloom/", ""]
        return "\n".join(out)


def build_parser() -> _Parser:
    # The help texts are also the documentation's command reference (scripts/docs.py).
    p = _Parser(prog="termloom", description="Build a shared vocabulary with the people who know the subject.")
    p.add_argument("--version", action="version", version=f"termloom {__version__}", help="show termloom's version")
    p.add_argument("-C", "--project", help="project folder (default: the nearest folder upwards with an ontology.yaml)")
    sub = p.add_subparsers(dest="command", metavar="COMMAND", parser_class=Command)
    p.set_defaults(parser=p)
    p.groups = {}
    for title, commands in COMMANDS.items():
        before = len(sub._choices_actions)
        for options in commands:
            options(sub)
        p.groups[title] = [(a.dest, a.help or "") for a in sub._choices_actions[before:]]
    equip(p)
    return p


def _which_file(args, exc: UnicodeDecodeError) -> str:
    """The file that couldn't be read as text: Python's error has its bytes, but not its name."""
    given = [Path(v) for v in vars(args).values() if isinstance(v, str)]
    root = find_root(Path(args.project) if args.project else None)
    for path in (*given, *(p for p in root.rglob("*") if p.suffix in (".ttl", ".md", ".yaml", ".yml", ".json", ".csv"))):
        if path.is_file() and path.stat().st_size == len(exc.object) and path.read_bytes() == exc.object:
            return str(path.relative_to(root)) if path.is_relative_to(root) else str(path)
    return "a file of the project"


def _known_errors() -> tuple[type[Exception], ...]:
    """The errors that say in words what is wrong; any other is a mistake in termloom."""
    from urllib.error import URLError

    from ..adapters.github_api import GitHubError
    from ..changes.bundle import BundleError
    from ..changes.spreadsheet import SheetError
    from ..changes.tidy import TidyError
    from ..files.external import ExternalError
    from ..files.names import AuthoringError
    from ..files.views import ViewError
    from ..model.answers import AnswersError
    from ..model.data import DataError
    from ..model.engine import EngineError
    from ..model.expressions import ExpressionError
    from ..model.guidefile import GuideFileError
    from ..model.ontology import OntologyError
    from ..publishing.pages import PagesError
    from ..publishing.release import ReleaseError
    from ..services.ai import AIError
    from ..services.reason import ReasonError
    from ..services.suggestions import SuggestionError
    from ..services.versions import VersionError
    from .api import ProjectError
    from .upgrade import UpgradeError

    return (AIError, AnswersError, AuthoringError, BundleError, DataError, EngineError, ExpressionError, ExternalError, GitHubError, GuideFileError, OntologyError, PagesError,
            ProjectError, ReasonError, ReleaseError, SheetError, SuggestionError, TidyError, UpgradeError, URLError, VersionError, ViewError)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else list(argv)
    if argv[:1] == ["__complete"]:  # what the shell asks when you press Tab
        from .completion import answers

        print("\n".join(answers(build_parser(), argv[1:])))
        return FINE
    if argv[:1] == ["help"]:  # `termloom help add term` is `termloom add term --help`
        argv = [*argv[1:], "--help"]
    if said := new_name(argv):
        print(said, file=sys.stderr)
        return WRONG
    as_json = "--json" in argv
    try:
        args = read(build_parser(), argv)
    except Usage as exc:
        code = failed(str(exc), WRONG, as_json)
        print(f"See: {exc.parser.prog} --help", file=sys.stderr)
        return code
    if not hasattr(args, "func"):  # `termloom`, or a group of commands such as `termloom sheet`
        args.parser.print_help()
        return WRONG if args.command else FINE
    try:
        code = run(args)
        sys.stdout.flush()
        return code
    except (ConfigError, FileExistsError, Stop) as exc:
        return failed(str(exc), code_of(exc), as_json)
    except UnicodeDecodeError as exc:
        return failed(f"{_which_file(args, exc)} {not_utf8(exc)}", WRONG, as_json)
    except KeyboardInterrupt:
        print("\nStopped.", file=sys.stderr)
        return 130
    except BrokenPipeError:  # `termloom check | head`: nobody reads the rest
        os.dup2(os.open(os.devnull, os.O_WRONLY), sys.stdout.fileno())
        return 141
    except Exception as exc:
        if isinstance(exc, _known_errors()):
            return failed(str(exc), code_of(exc), as_json)
        raise


if __name__ == "__main__":
    sys.exit(main())
