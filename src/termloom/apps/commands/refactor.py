"""Changes to the vocabulary as a whole, which few people need and nobody often: `termloom refactor`."""

from __future__ import annotations

from . import Stop, config_of, group, tell


def options_refactor(sub) -> None:
    group(sub, "refactor", "change how the vocabulary is put together: its web address", [options_address])


def options_address(sub) -> None:
    s = sub.add_parser("address", help="change the web address that every identifier starts with",
                       description="Changes base_iri in ontology.yaml and the address in every file of the project: terms, rules, example data, queries, saved "
                                   "views and articles. Only before the first release: after it, others may use the identifiers, and the old address "
                                   "should send people on to the new one.")
    s.add_argument("address", help="the new address, such as https://w3id.org/acme/def/")
    s.add_argument("--prefix", default="", help="also another short name for it, such as acme in acme:pallet")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_address)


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
