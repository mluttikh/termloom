"""Command-line interface: ``termloom <command>``. The commands are in commands/."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .. import __version__
from ..files.config import ConfigError, find_root, not_utf8
from .commands import assistants, checks, lookup, project, reviews, terms, website

#: Every command, in the order of ``termloom --help`` and the documentation.
COMMANDS = [
    project.options_init, project.options_add_module, lookup.options_find, lookup.options_show, terms.options_add, lookup.options_set, terms.options_add_class,
    terms.options_add_to_class,
    terms.options_add_individual, terms.options_add_property, terms.options_import_csv, terms.options_export_sheet,
    terms.options_import_sheet, terms.options_new_from_pattern, terms.options_external, terms.options_foundation, terms.options_data,
    checks.options_fmt, checks.options_validate, checks.options_explain, checks.options_guide, checks.options_readiness, checks.options_diff,
    reviews.options_propose, reviews.options_route,
    reviews.options_waiting, reviews.options_codeowners, website.options_build, website.options_serve,
    assistants.options_provenance, assistants.options_mcp, assistants.options_gaps, website.options_vault,
    website.options_export, website.options_edit, website.options_pages, reviews.options_comment, reviews.options_notify,
    assistants.options_suggestion, terms.options_rename, terms.options_sources, terms.options_merge, terms.options_split,
    project.options_layout, checks.options_tidy, website.options_release, checks.options_reason,
    assistants.options_suggest, project.options_upgrade, project.options_doctor, project.options_setup_github,
    reviews.options_review, reviews.options_triage,
]


def build_parser() -> argparse.ArgumentParser:
    # The help texts are also the documentation's command reference (scripts/docs.py).
    p = argparse.ArgumentParser(prog="termloom", description="Build, check, publish and review Git-based ontologies.")
    p.add_argument("--version", action="version", version=f"termloom {__version__}", help="show termloom's version")
    p.add_argument("-C", "--project", help="project folder (default: the nearest folder upwards with an ontology.yaml)")
    sub = p.add_subparsers(dest="command", required=True)
    for options in COMMANDS:
        options(sub)
    return p


def _which_file(args, exc: UnicodeDecodeError) -> str:
    """The file that couldn't be read as text: Python's error has its bytes, but not its name."""
    given = [Path(v) for v in vars(args).values() if isinstance(v, str)]
    root = find_root(Path(args.project) if args.project else None)
    for path in (*given, *(p for p in root.rglob("*") if p.suffix in (".ttl", ".md", ".yaml", ".yml", ".json", ".csv"))):
        if path.is_file() and path.stat().st_size == len(exc.object) and path.read_bytes() == exc.object:
            return str(path.relative_to(root)) if path.is_relative_to(root) else str(path)
    return "a file of the project"


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.func(args)
    except (ConfigError, FileExistsError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    except UnicodeDecodeError as exc:
        print(f"Error: {_which_file(args, exc)} {not_utf8(exc)}", file=sys.stderr)
        return 2
    except Exception as exc:
        from ..changes.bundle import BundleError
        from ..files.names import AuthoringError
        from ..model.engine import EngineError
        from ..model.ontology import OntologyError
        from .api import ProjectError

        if isinstance(exc, (AuthoringError, BundleError, OntologyError, EngineError, ProjectError)):
            print(f"Error: {exc}", file=sys.stderr)
            return 2
        raise


if __name__ == "__main__":
    sys.exit(main())
