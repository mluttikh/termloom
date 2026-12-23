"""The commands of ``termloom``, by subject. Each has two functions, next to each other: ``options_x(sub)`` adds its options
and help to the parser, and ``cmd_x(args)`` does it and returns the exit code. cli.py lists them, in the order of the help."""

from __future__ import annotations

from pathlib import Path

from ...files.config import Config, load_config


def config_of(args) -> Config:
    """The settings of the project the command is for: -C, or the nearest folder upwards with an ontology.yaml."""
    return load_config(Path(args.project) if args.project else None)
