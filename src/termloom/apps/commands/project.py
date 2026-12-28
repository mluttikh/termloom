"""Commands for the project itself: starting one, its modules, and its files and settings on GitHub."""

from __future__ import annotations

import sys
from pathlib import Path

from ... import __version__
from ...files.config import AIMS, FOUNDATIONS, load_config
from . import config_of


def options_init(sub) -> None:
    s = sub.add_parser("init", help="create a new ontology repository")
    s.add_argument("directory", nargs="?", default=".", help="folder to create it in (default: the current folder)")
    s.add_argument("--title", required=True, help="the vocabulary's name")
    s.add_argument("--base-iri", required=True, help="start of every term's identifier, e.g. https://data.example.com/def/")
    s.add_argument("--prefix", required=True, help="short name for the base IRI, e.g. ex")
    s.add_argument("--repo", help="GitHub repository as owner/name; enables the feedback buttons and the editor")
    s.add_argument("--description", help="one or two sentences about the vocabulary")
    s.add_argument("--foundation", choices=FOUNDATIONS, help="build on a top-level ontology ('termloom foundation' explains the choices; "
                   "you can also choose later)")
    s.add_argument("--tool-spec", default=None, help="what the workflows install (default: this release's minor version from PyPI, "
                   "such as termloom~=0.2.0; or termloom==0.2.1, or a Git address)")
    s.add_argument("--force", action="store_true", help="write into a folder that isn't empty")
    s.add_argument("--host", default="github.com",
                   help="GitHub server: github.com, <company>.ghe.com, or your GitHub Enterprise Server")
    s.set_defaults(func=cmd_init)


def cmd_init(args) -> int:
    from ..scaffold import DEFAULT_SPEC, init_project

    target = Path(args.directory).resolve()
    target.mkdir(parents=True, exist_ok=True)
    written = init_project(
        target, title=args.title, base_iri=args.base_iri, prefix=args.prefix, repo=args.repo or "",
        description=args.description or "", tool_spec=args.tool_spec or DEFAULT_SPEC, force=args.force,
        host=args.host,
    )
    print(f"Created {len(written)} files in {target}")
    if args.foundation:
        from ...files import foundation

        for line in foundation.choose(load_config(target), args.foundation):
            print(line)
    into = "" if target == Path.cwd() else f"cd {args.directory}, then "
    print(f"Next: {into}termloom check, and termloom serve to see the website.")
    print("Then: termloom add-module <id> --title \"...\", and termloom edit to write terms in the browser.")
    print("On GitHub: push the folder, then run 'termloom setup-github' (labels and Pages).")
    return 0


def options_add_module(sub) -> None:
    s = sub.add_parser("add-module", help="add a module (concept scheme) to the project")
    s.add_argument("id", help="the module's identifier, e.g. warehousing")
    s.add_argument("--title", help="the module's name (default: the id)")
    s.add_argument("--aim", default="", choices=list(AIMS), help="shared words, or an ontology with classes, relations and rules too "
                   "(default: worked out from what is in the module)")
    s.add_argument("--steward", help="who looks after it, e.g. @github-user")
    s.add_argument("--description", help="a sentence about what the module covers")
    s.add_argument("--question", action="append", default=[], help="a question that it must answer (repeatable)")
    s.set_defaults(func=cmd_add_module)


def cmd_add_module(args) -> int:
    from ...changes.authoring import add_module_to_config
    from ...changes.routing import CODEOWNERS, update_codeowners

    cfg = config_of(args)
    module = add_module_to_config(cfg, args.id, args.title or "", args.aim, args.steward or "",
                                  args.description or "", args.question)
    print(f"Module '{module.id}' ready in {module.path}/")
    written = update_codeowners(cfg)
    if written:
        print(f"Wrote {CODEOWNERS}, so that GitHub asks the stewards to review.")
    elif written is None:
        print(f"{CODEOWNERS} was written by hand, so it stays as it is. The checks on GitHub want termloom's own: "
              "'termloom codeowners' replaces it.")
    return 0


def options_layout(sub) -> None:
    s = sub.add_parser("layout", help="change how a module's term files are arranged in folders")
    s.add_argument("module", help="the module's id")
    s.add_argument("layout", choices=["flat", "by-letter"], help="flat: <module>/<id>.ttl; by-letter: <module>/<letter>/<id>.ttl")
    s.add_argument("--letters", type=int, help="by-letter: how many letters get a folder, each inside the one before "
                   "(default: as many as needed to keep each folder below GitHub's limit)")
    s.add_argument("--dry-run", action="store_true", help="only show what would move")
    s.set_defaults(func=cmd_layout)


def cmd_layout(args) -> int:
    from ...files.layout import relayout, shared_files

    cfg = config_of(args)
    moves = relayout(cfg, args.module, args.layout, args.dry_run, args.letters)
    for m in moves:
        print(f"{'Would move' if args.dry_run else 'Moved'} {m.source.relative_to(cfg.root)} -> {m.target.relative_to(cfg.root)}")
    if not args.dry_run:
        letters = cfg.module(args.module).letters
        how = f"{args.layout}' with {letters} letters" if letters > 1 else f"{args.layout}'"
        print(f"Module '{args.module}' now uses the layout '{how} ({len(moves)} file(s) moved; ids are unchanged).")
    shared = shared_files(cfg, cfg.module(args.module))
    if shared:
        print(f"Left {len(shared)} file(s) with several terms where they are; 'termloom tidy' gives each term its own "
              "file in this layout.")
    return 0


def options_upgrade(sub) -> None:
    s = sub.add_parser("upgrade", help="bring the files termloom made (workflows, issue forms, ...) to this version",
                       description="Compares the workflows, issue forms, AGENTS.md, the feedback bot and the other files that "
                                   "'termloom init' made with this version's, shows what would change, and asks before it "
                                   "changes anything. A file you changed is left as it is, and you see what is new for it; only "
                                   "the version of termloom that a workflow installs is updated. ontology.yaml, README.md, your "
                                   "SHACL rules, terms and articles are never touched, and nothing is committed.")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.add_argument("--yes", action="store_true", help="don't ask before changing the files")
    s.set_defaults(func=cmd_upgrade)


def cmd_upgrade(args) -> int:
    from .. import upgrade

    cfg = config_of(args)
    try:
        plan = upgrade.plan(cfg)
        print(upgrade.render(plan))
        if not plan.changes:
            print(f"The files termloom made are up to date with termloom {__version__}.")
        elif args.dry_run:
            print("Nothing was changed (--dry-run).")
        else:
            upgrade.check_undoable(cfg, plan.changes)
            many = f"{len(plan.changes)} file{'s' if len(plan.changes) > 1 else ''}"
            if not args.yes:
                if not sys.stdin.isatty():
                    print("Nothing was changed. Run it with --yes to make these changes.")
                    return 1
                if input(f"Change {many}? [y/N] ").strip().lower() not in ("y", "yes"):
                    print("Nothing was changed.")
                    return 1
            upgrade.apply(plan.changes)
            print(f"Changed {many}. Look at them with git diff, then commit them and open a pull request. Once it is merged, "
                  "the website is published again.")
    except upgrade.UpgradeError as exc:
        print(f"Nothing was changed. {exc}", file=sys.stderr)
        return 1
    if todo := upgrade.left_to_do(cfg, plan):
        print("\nLeft for you:")
        for line in todo:
            print(f"  - {line}")
    return 0


def options_doctor(sub) -> None:
    s = sub.add_parser("doctor", help="check the repository's GitHub settings and explain what to change")
    s.set_defaults(func=cmd_doctor)


def cmd_doctor(args) -> int:
    from ..doctor import FAIL, Doctor, login, render

    cfg = config_of(args)
    checks = Doctor(cfg, login(cfg)).run()
    print(render(cfg, checks))
    return 1 if any(c.status == FAIL for c in checks) else 0


def options_setup_github(sub) -> None:
    s = sub.add_parser("setup-github", help="create feedback labels and enable GitHub Pages (uses gh)")
    s.add_argument("--no-pages", action="store_true", help="only create the labels")
    s.set_defaults(func=cmd_setup_github)


def cmd_setup_github(args) -> int:
    from ..github_setup import setup_github

    cfg = config_of(args)
    try:
        for line in setup_github(cfg, pages=not args.no_pages):
            print(line)
    except RuntimeError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    return 0
