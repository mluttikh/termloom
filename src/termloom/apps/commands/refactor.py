"""Changes to the vocabulary as a whole, which few people need and nobody often: `termloom refactor`."""

from __future__ import annotations

from . import Stop, config_of, group, tell


def options_refactor(sub) -> None:
    group(sub, "refactor", "change how the vocabulary is put together: its web address, its modules, and what is in which module",
          [options_address, options_move, options_module, options_join, options_remove])


def options_address(sub) -> None:
    s = sub.add_parser("address", help="change the web address that every identifier starts with",
                       description="Changes base_iri in ontology.yaml and the address in every file of the project: terms, rules, example data, queries, saved "
                                   "views and articles. Only before the first release: after it, others may use the identifiers, and the old address "
                                   "should send people on to the new one.")
    s.add_argument("address", help="the new address, such as https://w3id.org/acme/def/")
    s.add_argument("--prefix", default="", help="also another short name for it, such as acme in acme:pallet")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_address)


def options_move(sub) -> None:
    s = sub.add_parser("move", help="move terms and classes to another module",
                       description="Moves terms to another module, with the classes that are linked to them. Everything keeps its identifier, so links and data "
                                   "keep working. A new module: make it first, with 'termloom add module'.")
    s.add_argument("names", metavar="name", nargs="+", help="a term, class, property or individual: its name, identifier, prefix:name or IRI")
    s.add_argument("--to", required=True, metavar="MODULE", help="the module's identifier, as in ontology.yaml")
    s.add_argument("--narrower", action="store_true", help="also the narrower terms, as far as they are in the same module")
    s.add_argument("--without-classes", action="store_true", help="leave the classes of the terms where they are")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_move)


def cmd_move(args) -> int:
    from ...changes.move import move
    from ...changes.rename import write

    cfg = config_of(args)
    found = move(cfg, args.names, args.to, narrower=args.narrower, classes=not args.without_classes)
    if found.problems:
        raise Stop("\n".join(found.problems))
    tell(args, to=args.to, terms=[x["iri"] for x in found.terms], classes=[x["iri"] for x in found.items])
    title = cfg.module(args.to).title
    for what, things in (("Terms", found.terms), ("Classes and others", found.items)):
        if things:
            print(f"{what} to {title}: {', '.join(x['name'] for x in things)}.")
    for path in sorted(found.changes):
        print(f"  {path}" + ("  (goes)" if found.changes[path] is None else ""))
    if args.dry_run:
        print(f"Would change {len(found.changes)} files (nothing written: --dry-run).")
        return 0
    write(cfg, found)
    print("Run 'termloom check', then commit on a branch and open a pull request. Every identifier is the same as before.")
    return 0


def options_module(sub) -> None:
    s = sub.add_parser("module", help="give a module another identifier or another name",
                       description="Another identifier changes the module's folder and web address, and everything that is named after it: its questions, articles and "
                                   "answers to the guide, and the views, review campaigns and patterns that choose it. Only before the first release "
                                   "that has the module. Its name (--title) can always change. No term gets another identifier.")
    s.add_argument("module", help="the module's identifier, as in ontology.yaml")
    s.add_argument("to", nargs="?", default="", help="the new identifier")
    s.add_argument("--title", default="", help="the new name, as people see it")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_module)


def cmd_module(args) -> int:
    from ...changes.modules import rename_module

    return _module_change(args, lambda cfg: rename_module(cfg, args.module, args.to, args.title),
                          lambda cfg, found: f"{cfg.module(args.module).title} ({args.module}) becomes {args.title or cfg.module(args.module).title} ({found.module}).")


def options_join(sub) -> None:
    s = sub.add_parser("join", help="put everything of one module in another, and remove the empty one",
                       description="Terms, classes, groups, questions, articles and guidance go to the other module. Every term keeps its identifier. The other module keeps "
                                   "its name, description and steward. Only before the first release that has the module that goes.")
    s.add_argument("module", help="the module that goes")
    s.add_argument("into", help="the module that stays")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_join)


def cmd_join(args) -> int:
    from ...changes.modules import join_modules

    return _module_change(args, lambda cfg: join_modules(cfg, args.module, args.into),
                          lambda cfg, found: f"Everything of {cfg.module(args.module).title} goes to {cfg.module(args.into).title}.")


def options_remove(sub) -> None:
    s = sub.add_parser("remove", help="remove an empty module",
                       description="Removes a module without terms, classes, articles or questions from ontology.yaml, with its folder. To remove one that has any, join it to another.")
    s.add_argument("module", help="the module's identifier, as in ontology.yaml")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_remove)


def cmd_remove(args) -> int:
    from ...changes.modules import remove_module

    return _module_change(args, lambda cfg: remove_module(cfg, args.module), lambda cfg, found: f"The module {cfg.module(args.module).title} goes.")


def _module_change(args, plan, words) -> int:
    """Say what a change to a module does, and do it unless --dry-run."""
    from ...changes.modules import ModuleError, write

    cfg = config_of(args)
    try:
        found = plan(cfg)
    except ModuleError as e:
        raise Stop(str(e)) from e
    tell(args, module=found.module, files=sorted(found.changes), notes=found.notes, elsewhere=found.elsewhere)
    print(words(cfg, found))
    for path in sorted(found.changes):
        print(f"  {path}" + ("  (goes)" if found.changes[path] is None else ""))
    for title, lines in (("To look at:", found.notes), ("To do in other places:", found.elsewhere)):
        if lines:
            print(title)
            for line in lines:
                print(f"  - {line}")
    if args.dry_run:
        print(f"Would change {len(found.changes)} files (nothing written: --dry-run).")
        return 0
    write(cfg, found)
    print(f"Changed {len(found.changes)} files. Run 'termloom check', then commit on a branch and open a pull request.")
    return 0


def cmd_address(args) -> int:
    from ...changes.address import AddressError, change_address, write

    cfg = config_of(args)
    try:
        found = change_address(cfg, args.address, args.prefix)
    except AddressError as e:
        raise Stop(str(e)) from e
    tell(args, old=found.old, new=found.new, prefix=found.prefix, elsewhere=found.elsewhere)
    print(f"{found.old} becomes {found.new}" + (f", and {found.old_prefix}: becomes {found.prefix}:" if found.prefix != found.old_prefix else "") + ".")
    folders: dict[str, int] = {}
    for path in found.changes:
        top = path.split("/")[0] + ("/" if "/" in path else "")
        folders[top] = folders.get(top, 0) + 1
    for top, n in folders.items():
        print(f"  {top}" + (f"  ({n} file{'s' if n != 1 else ''})" if top.endswith("/") else ""))
    if found.elsewhere:
        print("To do in other places:")
        for line in found.elsewhere:
            print(f"  - {line}")
    if args.dry_run:
        print(f"Would change {len(found.changes)} files (nothing written: --dry-run).")
        return 0
    write(cfg, found)
    print(f"Changed {len(found.changes)} files. Run 'termloom check', then commit on a branch and open a pull request.")
    return 0
