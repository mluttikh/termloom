"""The Tab key in a terminal: `termloom completion` says how to switch it on. The shell then asks termloom what fits, by running
`termloom __complete` with the words so far, the last one unfinished."""

from __future__ import annotations

import argparse
import os
from pathlib import Path

from ..files.config import ConfigError, load_config
from .conduct import Command

BASH = r"""_termloom() {
    local words=("${COMP_WORDS[@]:1:COMP_CWORD}")  # before IFS: bash 3.2, of macOS, would make one word of them
    local IFS=$'\n'
    COMPREPLY=($(termloom __complete "${words[@]}" 2>/dev/null))
}
complete -o default -F _termloom termloom"""
ZSH = r"""#compdef termloom
_termloom() {
    local -a found
    found=("${(@f)$(termloom __complete "${(@)words[2,CURRENT]}" 2>/dev/null)}")
    if [[ -n "${found[1]}" ]]; then compadd -a found; else _files; fi
}
compdef _termloom termloom"""
FISH = r"""function __termloom_complete
    set -l words (commandline -opc) (commandline -ct)
    termloom __complete $words[2..-1] 2>/dev/null
end
complete -c termloom -a '(__termloom_complete)'"""
SCRIPTS = {"bash": BASH, "zsh": ZSH, "fish": FISH}
#: Options and arguments that take a term, class or property of the project.
TERMS = {"broader", "related", "term", "values_under", "old", "subclass_of", "disjoint_with", "domain", "inverse_of", "subproperty_of", "same_as", "replaced_by", "type", "name"}
NAMED = {"show", "set", "rename", "edit", "ai suggest", "data"}  # commands whose own argument is one


def how() -> str:
    shell = Path(os.environ.get("SHELL", "")).name
    ways = {"zsh": ("~/.zshrc", 'autoload -Uz compinit && compinit\neval "$(termloom completion zsh)"'),
            "bash": ("~/.bashrc", 'eval "$(termloom completion bash)"'),
            "fish": ("~/.config/fish/config.fish", "termloom completion fish | source")}
    shown = {shell: ways[shell]} if shell in ways else ways
    out = ["With the Tab key, your terminal can complete termloom's commands, options and the terms of the project."]
    for file, lines in shown.values():
        out += ["", f"Put this at the end of {file}, and open a new terminal:", "", *(f"  {x}" for x in lines.split("\n"))]
    return "\n".join(out)


def _project(words: list[str]):
    at = next((words[i + 1] for i, w in enumerate(words[:-2]) if w in ("-C", "--project")), None)
    try:
        return load_config(Path(at) if at else None)
    except (ConfigError, OSError, UnicodeDecodeError):
        return None


def _terms(config) -> list[str]:
    """The identifiers, from the names of the files: quick, also in a large vocabulary."""
    return [p.stem for m in config.modules for p in (config.root / m.path).rglob("*.ttl") if not p.name.startswith("_")]


def answers(parser: Command, words: list[str]) -> list[str]:
    """What fits at the end of `words`, whose last one is unfinished; nothing when that is a file, which the shell completes itself."""
    *before, last = words or [""]
    if before[:1] == ["help"]:
        before = before[1:]
    name: list[str] = []
    takes, given = None, 0  # the option that waits for a value, and how many arguments there are
    for word in before:
        if takes is not None:
            takes = None
            continue
        inner = next((a for a in parser._actions if isinstance(a, argparse._SubParsersAction)), None)
        if word.startswith("-"):
            option = next((a for a in parser._actions if word in a.option_strings), None)
            takes = option if option is not None and option.nargs != 0 else None
        elif inner is not None and word in inner.choices:
            parser = inner.choices[word]
            name.append(word)
        else:
            given += 1
    inner = next((a for a in parser._actions if isinstance(a, argparse._SubParsersAction)), None)
    if takes is None and last.startswith("-"):
        found = [o for a in parser._actions for o in a.option_strings if o.startswith("--") or len(last) == 1]
    elif takes is None and inner is not None:
        found = list(inner.choices)
    else:
        own = [a for a in parser._actions if not a.option_strings]
        action = takes or (own[min(given, len(own) - 1)] if own else None)
        if action is None:
            return []
        if action.choices:
            found = [str(c) for c in action.choices]
        elif (config := _project(words)) is None:
            return []
        elif action.dest == "module" or (name == ["guide"] and takes is None):
            found = [m.id for m in config.modules]
        elif action.dest in TERMS and (takes is not None or " ".join(name) in NAMED):
            found = _terms(config)
        else:
            return []
    return sorted({f for f in found if f.casefold().startswith(last.casefold())})
