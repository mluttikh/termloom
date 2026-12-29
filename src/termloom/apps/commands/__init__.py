"""The commands of ``termloom``, by subject. Each has two functions, next to each other: ``options_x(sub)`` adds its options
and help to the parser, and ``cmd_x(args)`` does it and returns the exit code. cli.py lists them, in the order of the help."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from ...files.config import Config, load_config


def config_of(args) -> Config:
    """The settings of the project the command is for: -C, or the nearest folder upwards with an ontology.yaml."""
    return load_config(Path(args.project) if args.project else None)


def group(sub, name: str, what: str, commands: list[Callable], description: str | None = None) -> None:
    """A command with commands of its own: `termloom sheet export`."""
    s = sub.add_parser(name, help=what, description=description)
    inner = s.add_subparsers(dest=f"{name}_command", required=True, metavar="COMMAND", title="commands")
    for options in commands:
        options(inner)
