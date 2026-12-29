"""Commands that add, change, import and export terms, classes, properties and individuals, and what the project uses of others."""

from __future__ import annotations

import sys
from dataclasses import replace
from pathlib import Path

from ...files.config import CONFIG_FILE, FOUNDATIONS
from . import config_of


def options_add(sub) -> None:
    s = sub.add_parser("add", help="add a term")
    s.add_argument("--module", required=True, help="module the term belongs to")
    s.add_argument("--label", required=True, help="the term's name in the default language")
    s.add_argument("--id", help="identifier (default: made from the name, e.g. bonded-warehouse)")
    s.add_argument("--definition", help="one or two sentences: the kind of thing, then what makes it different")
    s.add_argument("--broader", action="append", help="id or name of a broader term")
    s.add_argument("--related", action="append", help="id or name of a related term")
    s.add_argument("--synonym", action="append", help="another name people use")
    s.add_argument("--example", action="append", help="an example of the term in use")
    s.add_argument("--status", default="draft", choices=["draft", "approved", "deprecated", "withdrawn"],
                   help="the term's status")
    s.add_argument("--overwrite", action="store_true", help="replace the term's file if it exists")
    s.add_argument("--answers", metavar="SOURCE/ID", help="a request from data that this term answers; "
                   "'termloom data requests' lists them")
    s.set_defaults(func=cmd_add)


def cmd_add(args) -> int:
    from ...changes.authoring import ConceptSpec, add_concept, slugify

    cfg = config_of(args)
    asked = None
    if args.answers:  # before anything is written
        from ...files.project import load_project
        from ...model import data

        try:
            asked = data.request(load_project(cfg), args.answers)
        except data.DataError as exc:
            print(exc, file=sys.stderr)
            return 1
    spec = ConceptSpec(
        label=args.label, module=args.module, id=args.id or "", definition=args.definition or "",
        broader=args.broader or [], related=args.related or [], synonyms=args.synonym or [],
        status=args.status, examples=args.example or [],
    )
    path = add_concept(cfg, spec, overwrite=args.overwrite)
    print(f"Added {path.relative_to(cfg.root)}")
    if not spec.definition.strip():
        print("It has no definition yet. Write one before the term is approved: the kind of thing, then what makes it different.")
    if asked:
        kept = data.answer(cfg, asked, term=cfg.concept_iri(spec.id or slugify(spec.label)))
        print(f"It answers {asked.name}, in {cfg.rel(kept)}. The data team is offered it when they next pull the digest.")
    return 0


def options_translations(s) -> None:
    for field in ("label", "definition"):
        s.add_argument(f"--{field}-in", action="append", nargs=2, metavar=("LANGUAGE", "TEXT"),
                       help=f"the {field} in another language of the project, e.g. nl \"...\" (repeatable)")


def translations(args) -> dict[str, dict[str, str]]:
    return {"name": dict(args.label_in or []), "definition": dict(args.definition_in or [])}


def options_class_statements(s) -> None:
    """What a class is and what is true of its members: for add-class and add-to-class."""
    s.add_argument("--subclass-of", action="append", help="a superclass (a broader class), also of a foundation or another ontology used "
                   "read-only: id, name, prefix:name (cco:Spacecraft) or IRI")
    s.add_argument("--rule", action="append", help="what is true of every member, in Manchester syntax, "
                   "e.g. 'hasDriver exactly 1 Person'")
    s.add_argument("--key", action="append", help="properties whose values together identify a member, "
                   "separated by commas, e.g. 'tracking number'")
    s.add_argument("--divided-into", action="append", help="kinds without overlap that make up the class, "
                   "separated by commas, e.g. 'Road shipment, Rail shipment'")
    s.add_argument("--disjoint-with", action="append", help="a class that it never overlaps with: nothing is a member of both")
    s.add_argument("--defined-as", action="append", help="a full definition in Manchester syntax, "
                   "e.g. \"Vehicle and (hasDriver some Person)\"")


def options_add_class(sub) -> None:
    s = sub.add_parser("add-class", help="add an OWL class to a module's ontology",
                       description="Writes <module>/_ontology/<Id>.ttl. With --term the class models that term: "
                                   "it gets the term's names and definitions unless you give them, and a link to it.")
    s.add_argument("--module", required=True, help="module the class belongs to")
    s.add_argument("--label", help="the class's name, e.g. Pallet (default: the term's name)")
    s.add_argument("--term", help="the term (id or name) the class models, e.g. pallet")
    s.add_argument("--id", help="identifier (default: made from the name, e.g. PalletJack)")
    s.add_argument("--definition", help="what every member of the class is")
    options_translations(s)
    options_class_statements(s)
    s.add_argument("--status", default="draft", choices=["draft", "approved", "deprecated", "withdrawn"],
                   help="the class's status")
    s.set_defaults(func=cmd_add_class)


def cmd_add_class(args) -> int:
    from ...model.ontology import add_class

    cfg = config_of(args)
    path = add_class(cfg, args.module, args.label or "", id=args.id or "", definition=args.definition or "",
                     subclass_of=args.subclass_of or [], term=args.term or "", status=args.status,
                     rules=args.rule or [], defined_as=args.defined_as or [],
                     keys=args.key or [], divided_into=args.divided_into or [],
                     disjoint_with=args.disjoint_with or [],
                     translations=translations(args))
    print(f"Added {path.relative_to(cfg.root)}")
    return 0


def options_add_to_class(sub) -> None:
    s = sub.add_parser("add-to-class", help="add rules, a full definition or a superclass to a class that exists",
                       description="Adds to the class's own file, with the options of add-class. It takes nothing away: use "
                                   "'termloom edit' for that. Handy for rules, which need relations that need the class first.")
    s.add_argument("name", metavar="class", help="the class: id, name, prefix:name or IRI")
    options_class_statements(s)
    s.set_defaults(func=cmd_add_to_class)


def cmd_add_to_class(args) -> int:
    from ...model.ontology import OntologyError, add_to_class

    more = {"subclass_of": args.subclass_of, "rules": args.rule, "defined_as": args.defined_as, "keys": args.key,
            "divided_into": args.divided_into, "disjoint_with": args.disjoint_with}
    if not any(more.values()):
        raise OntologyError("Say what to add, such as --rule \"'has driver' exactly 1 Person\".")
    cfg = config_of(args)
    path = add_to_class(cfg, args.name, **more)
    print(f"Changed {path.relative_to(cfg.root)}" if path else f"{args.name} says that already.")
    return 0


def options_add_property(sub) -> None:
    s = sub.add_parser("add-property", help="add an OWL property to a module's ontology",
                       description="Writes <module>/_ontology/<id>.ttl. An object property links things (a truck "
                                   "has a driver); a datatype property holds a value (a pallet has a weight).")
    s.add_argument("--module", required=True, help="module the property belongs to")
    s.add_argument("--label", required=True, help="the property's name, e.g. has driver")
    s.add_argument("--id", help="identifier (default: made from the name, e.g. hasDriver)")
    s.add_argument("--kind", choices=["object", "datatype", "annotation"],
                   help="default: datatype when the range is a datatype, else object")
    s.add_argument("--definition", help="what the property means")
    options_translations(s)
    s.add_argument("--domain", action="append", help="the class whose members have this property; "
                   "given more than once, everything that has it is a member of each")
    s.add_argument("--range", help="what it links to: a class; or the kind of value: text, number, whole number, yes/no, date, "
                                   "date and time, link, or xsd:...; with limits: 'whole number[>= 0]', "
                                   "'text[maxLength 8]'")
    s.add_argument("--subproperty-of", action="append", help="a superproperty: whatever has this property also has that one")
    s.add_argument("--inverse-of", help="the property in the other direction (object properties)")
    s.add_argument("--characteristic", action="append", choices=["functional", "identifies", "transitive", "symmetric",
                                                                  "asymmetric", "irreflexive", "reflexive"],
                   help="functional: at most one value; identifies (inverse functional): no two things have it to the same "
                        "thing; "
                        "transitive: passes along; symmetric: both ways; asymmetric: never both ways; "
                        "irreflexive: never to itself; reflexive: always to itself")
    s.add_argument("--same-as", action="append", help="a property that means exactly the same")
    s.add_argument("--disjoint-with", action="append", help="a property that never links the same two things")
    s.add_argument("--chain", action="append", help="properties one after the other that imply this one, "
                   "separated by commas, e.g. 'has parent, has parent' for has grandparent")
    s.add_argument("--status", default="draft", choices=["draft", "approved", "deprecated", "withdrawn"],
                   help="the property's status")
    s.set_defaults(func=cmd_add_property)


def cmd_add_property(args) -> int:
    from ...model.ontology import add_property

    cfg = config_of(args)
    path = add_property(cfg, args.module, args.label, id=args.id or "", kind=args.kind or "",
                        definition=args.definition or "", domain=args.domain or [], range=args.range or "",
                        subproperty_of=args.subproperty_of or [], inverse_of=args.inverse_of or "",
                        status=args.status, characteristics=args.characteristic or [], same_as=args.same_as or [],
                        disjoint_with=args.disjoint_with or [], chains=args.chain or [],
                        translations=translations(args))
    print(f"Added {path.relative_to(cfg.root)}")
    return 0


def options_add_individual(sub) -> None:
    s = sub.add_parser("add-individual", help="add an individual (a named member of a class) to a module's ontology",
                       description="Writes <module>/_individuals/<id>.ttl, with the IRI individuals.iri + id. For "
                                   "named things the ontology itself needs, such as transport modes or units.")
    s.add_argument("--module", required=True, help="module the individual belongs to")
    s.add_argument("--label", help="its name, e.g. Road transport (default: the term's name)")
    s.add_argument("--type", action="append", help="a class it is a member of: id, name, prefix:name or IRI "
                                                   "(repeatable; at least one)")
    s.add_argument("--id", help="identifier (default: made from the name, e.g. road-transport)")
    s.add_argument("--definition", help="what it is")
    s.add_argument("--term", help="the term in the vocabulary that it is, e.g. speedy-freight: gives its name and "
                                  "definition too, unless you give them")
    s.add_argument("--value", action="append", help="a value: property=value, such as 'max speed=90' or "
                                                    "'operated by=speedy-freight' (repeatable)")
    s.add_argument("--same-as", action="append", help="the same individual under another name, e.g. in another "
                   "dataset: id, name, prefix:name or IRI")
    s.add_argument("--different-from", action="append", help="an individual that is surely not this one")
    s.add_argument("--status", default="draft", choices=["draft", "approved", "deprecated", "withdrawn"],
                   help="its status")
    s.set_defaults(func=cmd_add_individual)


def cmd_add_individual(args) -> int:
    from ...model.ontology import add_individual

    cfg = config_of(args)
    values = []
    for v in args.value or []:
        prop, sep, value = v.partition("=")
        if not sep:
            print(f"Error: write a value as property=value, not '{v}'.", file=sys.stderr)
            return 2
        values.append((prop.strip(), value))
    path = add_individual(cfg, args.module, args.label or "", types=args.type or [], id=args.id or "", term=args.term or "",
                          definition=args.definition or "", values=values, status=args.status,
                          same_as=args.same_as or [], different_from=args.different_from or [])
    print(f"Added {path.relative_to(cfg.root)}")
    return 0


def options_import_csv(sub) -> None:
    s = sub.add_parser("import-csv", help="import terms from a spreadsheet (CSV)")
    s.add_argument("file", help="CSV file with a header row; see the spreadsheet guide for the columns")
    s.add_argument("--module", help="module for rows without a 'module' column")
    s.add_argument("--overwrite", action="store_true", help="replace terms that already exist")
    s.set_defaults(func=cmd_import_csv)


CODE_LIST = 100  # so many terms, most without a definition, are more likely a list of codes than a vocabulary


def cmd_import_csv(args) -> int:
    from ...changes.authoring import import_csv, read_csv_specs, unread_columns

    cfg = config_of(args)
    written = import_csv(cfg, Path(args.file), args.module, overwrite=args.overwrite)
    print(f"Imported {len(written)} term{'' if len(written) == 1 else 's'} from {args.file}")
    if (there := len(read_csv_specs(cfg, Path(args.file), args.module)) - len(written)) > 0:
        print(f"{there} {'is' if there == 1 else 'are'} in the project already, and stayed as {'it is' if there == 1 else 'they are'}. "
              "--overwrite replaces them.")
    if unread := unread_columns(Path(args.file)):
        print(f"Not imported, as import-csv doesn't know {'these columns' if len(unread) > 1 else 'this column'}: {', '.join(unread)}.\n"
              "The columns: https://mluttikh.github.io/termloom/guides/engineers/spreadsheet/")
    bare = sum("skos:definition" not in p.read_text(encoding="utf-8") for p in written)
    if len(written) >= CODE_LIST and bare > len(written) / 2:
        print(f"{bare} of them have no definition, and termloom asks for one. Is this a code list that others maintain? Then don't "
              "copy it: keep it beside your terms, read-only, with 'termloom external add'.\n"
              "How: https://mluttikh.github.io/termloom/guides/engineers/external/#a-code-list-of-others")
    return 0


def options_export_sheet(sub) -> None:
    s = sub.add_parser("export-sheet", help="export terms to a spreadsheet (Excel or CSV) to edit and import back")
    s.add_argument("--module", action="append", help="the module to export (repeat for several; default: all)")
    s.add_argument("-o", "--output", help="the file to write, .xlsx or .csv (default: <module>.xlsx)")
    s.set_defaults(func=cmd_export_sheet)


def cmd_export_sheet(args) -> int:
    from ...changes.spreadsheet import export, save
    from ...files.project import load_project

    cfg = config_of(args)
    modules = args.module or None
    for m in modules or []:
        cfg.module(m)  # an unknown module stops here, with its message
    sheet = export(load_project(cfg), modules)
    out = Path(args.output or f"{modules[0] if modules and len(modules) == 1 else cfg.prefix}.xlsx")
    save(sheet, out, cfg)
    print(f"Wrote {len(sheet.rows)} terms to {out}")
    if out.suffix.lower() != ".csv":
        print("Change cells or add rows, then run: termloom import-sheet " + out.as_posix())
    return 0


def options_import_sheet(sub) -> None:
    s = sub.add_parser("import-sheet", help="import changed and new terms from a spreadsheet made by export-sheet")
    s.add_argument("file", help="the .xlsx or .csv file")
    s.add_argument("--module", help="the module of new terms, for a sheet without a 'module' column")
    s.add_argument("--dry-run", action="store_true", help="only list what would change")
    s.set_defaults(func=cmd_import_sheet)


def cmd_import_sheet(args) -> int:
    from ...changes.spreadsheet import SheetError, apply_import, plan_import, read_table
    from ...files.project import load_project

    cfg = config_of(args)
    if args.module:
        cfg.module(args.module)
    try:
        table = read_table(Path(args.file))
    except (SheetError, UnicodeDecodeError) as exc:
        print(f"Can't read {args.file}: {exc}", file=sys.stderr)
        return 1
    plan = plan_import(load_project(cfg), table, args.module)
    for note in plan.notes:
        print(f"Note: {note}")
    if plan.problems:
        print("Nothing was imported. Fix these rows and try again:", file=sys.stderr)
        for p in plan.problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    if not plan.changes:
        print(f"No changes: the sheet's {plan.unchanged} terms are as they are in the files.")
        return 0
    for c in plan.changes:
        print(f"  - {c.sentence}")
    if args.dry_run:
        print(f"Would {plan.message[len('Import a spreadsheet: '):]} (nothing written: --dry-run).")
        return 0
    apply_import(plan)
    print(f"Done: {plan.message[len('Import a spreadsheet: '):]}. Run 'termloom validate', then commit the "
          "changes on a branch and open a pull request, so they are reviewed as one change.")
    return 0


def options_new_from_pattern(sub) -> None:
    s = sub.add_parser("new-from-pattern", help="create many similar terms or classes from a pattern (patterns/) and a spreadsheet")
    s.add_argument("pattern", help="the pattern: its file name in patterns/, such as shipment-by-mode")
    s.add_argument("rows", help="a .csv or .xlsx file: a column per field of the pattern (its id or title), a row per term or class")
    s.add_argument("--module", help="the module to create them in (default: the pattern's module, else the first)")
    s.add_argument("--dry-run", action="store_true", help="only list what would be created")
    s.set_defaults(func=cmd_new_from_pattern)


def cmd_new_from_pattern(args) -> int:
    import yaml

    from ...changes.spreadsheet import SheetError, read_table
    from ...model import engine
    from ...model.patterns import find_pattern, rows_of
    from ...model.project_data import project_settings, snapshot

    cfg = config_of(args)
    if args.module:
        cfg.module(args.module)
    path = find_pattern(cfg, args.pattern)
    if path is None:
        print(f"There is no pattern '{args.pattern}' in patterns/.", file=sys.stderr)
        return 1
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (yaml.YAMLError, UnicodeDecodeError) as exc:
        print(f"Can't read {path}: {exc}", file=sys.stderr)
        return 1
    try:
        table = read_table(Path(args.rows))
    except (SheetError, UnicodeDecodeError) as exc:
        print(f"Can't read {args.rows}: {exc}", file=sys.stderr)
        return 1
    fields = (raw or {}).get("fields") or []
    rows = rows_of(table, [f if isinstance(f, dict) else {"id": str(f)} for f in fields])
    snap = snapshot(cfg)
    plan = engine.module("patterns").call("patternPlan", {
        "settings": project_settings(cfg), "files": snap["files"], "raw": raw,
        "path": path.relative_to(cfg.root).as_posix() if path.is_relative_to(cfg.root) else path.name,
        "rows": rows, "module": args.module or ""})
    if plan["problems"]:
        print("The pattern can't be used:", file=sys.stderr)
        for p in plan["problems"]:
            print(f"  - {p}", file=sys.stderr)
        return 1
    bad = [i for i in plan["items"] if i["problems"]]
    for i in plan["items"]:
        mark = "x" if i["problems"] else "+"
        print(f"  {mark} row {i['row'] + 1}: {i['label'] or '(no name)'}" + (f" ({i['id']})" if i["id"] else ""))
        for p in i["problems"]:
            print(f"      - {p}")
        for n in i["notes"][:1] if not i["problems"] else []:
            print(f"      ~ {n}")
    if not plan["items"]:
        print("The spreadsheet has no rows.", file=sys.stderr)
        return 1
    if bad:
        print(f"Nothing was created: {len(bad)} of {len(plan['items'])} rows have problems. Fix them and try again.",
              file=sys.stderr)
        return 1
    what = "classes" if plan["pattern"]["creates"] == "class" else "terms"
    if args.dry_run:
        print(f"Would create {len(plan['changes'])} {what} (nothing written: --dry-run).")
        return 0
    for c in plan["changes"]:
        target = cfg.root / c["path"]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(c["text"], encoding="utf-8")
    print(f"Created {len(plan['changes'])} {what} from the pattern \"{plan['pattern']['title']}\". Run 'termloom "
          "validate', then commit them on a branch and open a pull request.")
    return 0


def options_rename(sub) -> None:
    s = sub.add_parser("rename", help="change the identifier (IRI) of a term, class, property or individual")
    s.add_argument("old", help="what to rename: its identifier, prefix:name or IRI")
    s.add_argument("new", help="the new identifier (or prefix:name in the same namespace)")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_rename)


def cmd_rename(args) -> int:
    from ...changes.rename import rename, write

    cfg = config_of(args)
    result = rename(cfg, args.old, args.new)
    if result.problems:
        for p in result.problems:
            print(p, file=sys.stderr)
        return 1
    short = cfg.all_prefixes()

    def curie(v: str) -> str:
        hits = [f"{k}:{v[len(ns):]}" for k, ns in short.items() if k and v.startswith(ns) and v != ns]
        return min(hits, key=len) if hits else v

    print(f"{result.name}: {curie(result.old)} becomes {curie(result.new)}.")
    for path in sorted(result.changes):
        what = ("new file" if path in result.created else "the old identifier: deprecated, renamed" if path == result.home
                else "now uses the new identifier")
        print(f"  {path}  ({what})")
    for k in result.kept:
        print(f"  ! {k['path']} still uses the old identifier and can't be changed here", file=sys.stderr)
    if args.dry_run:
        print(f"Would change {len(result.changes)} files (nothing written: --dry-run).")
        return 0
    write(cfg, result)
    print("Run 'termloom validate', then commit on a branch and open a pull request. The old identifier stays, "
          "deprecated and replaced by the new one, so links and data that use it learn where it went.")
    return 0


def options_sources(sub) -> None:
    s = sub.add_parser("sources", help="give the sources that terms and articles repeat a file of their own",
                       description="Finds the web addresses and titles that terms and the footnotes of articles name as a "
                                   "source, and shows which files it would make (sources/<name>.md) and change. With "
                                   "--write it does so. It reads only the project, never a website, so check the kind "
                                   "and title in the new files. With --check it visits the addresses of the sources that have a "
                                   "file, and says which are gone or moved, and which page has another title. It changes nothing, but for those titles "
                                   "with --titles. With --from it reads a list "
                                   "that you have already, such as an export from Zotero, or an RDF file that describes its sources, and shows "
                                   "which files it would make.")
    s.add_argument("name", nargs="*", help="only these sources, by the names in the list; name=other gives one another name")
    s.add_argument("--all", action="store_true", help="also the sources that only one term or article uses")
    s.add_argument("--write", action="store_true", help="make the files and change the terms and articles")
    s.add_argument("--check", action="store_true", help="visit the addresses of the sources that have a file: are they still there, with the "
                                                        "quote? It needs lookups.sources in ontology.yaml")
    s.add_argument("--titles", action="store_true", help="with --check: give the sources the title that their page has")
    s.add_argument("--from", dest="list", metavar="FILE", help="make source files from a list in CSL JSON or BibTeX, such as an export from "
                                                                "Zotero, or from RDF, such as another vocabulary; with names, only those of the list")
    s.set_defaults(func=cmd_sources)


def _some(names: list[str], most: int = 4) -> str:
    return ", ".join(names[:most]) + (f" and {len(names) - most} more" if len(names) > most else "")


SAID = {"gone": "Gone", "moved": "Moved", "words": "The quote isn't there any more", "unsure": "Couldn't check"}


def _check_sources(cfg, args) -> int:
    """Exit status 1 when somebody has to look at a source; not for what it couldn't check."""
    from ...services.check_sources import check_sources, take_titles

    if args.write or args.all:
        print("Use --check without --write and --all: it changes nothing.", file=sys.stderr)
        return 2
    if not cfg.lookups.sources:
        print("This visits other websites, and the project doesn't allow that yet. An admin switches it on in ontology.yaml:\n\n"
              "lookups:\n  sources: true", file=sys.stderr)
        return 1
    found = check_sources(cfg.root, args.name, lambda n: print(f"Visiting {n} {'page' if n == 1 else 'pages'}...", file=sys.stderr))
    for p in found["problems"]:
        print(p, file=sys.stderr)
    if found["problems"]:
        return 1
    of = {state: [c for c in found["checked"] if c.state == state] for state in ("here", *SAID)}
    for state, title in SAID.items():
        if of[state]:
            print(f"{title}:")
        for c in of[state]:
            print(f"  {c.key}: {c.url}")
            if state == "unsure":
                print(f"    {c.why}")
            if c.to:
                print(f"    is now at {c.to}")
            if c.copies:
                print(f"    has a saved copy: {c.saved}" if c.saved else f"    look for a saved copy: {c.copies}")
    other = [c for c in found["checked"] if c.title]
    if other:
        print("The page has another title:")
    for c in other:
        print(f"  {c.key}: {c.title}")
    n = len(of["here"])
    if n:
        print(f"{n} {'source is' if n == 1 else 'sources are'} still there.")
    if found["hidden"]:
        print(f"Not visited: {found['hidden']} internal or restricted {'source' if found['hidden'] == 1 else 'sources'}.")
    if found["without"]:
        print(f"Without a web address: {found['without']}.")
    if not found["checked"]:
        print("No source has an address to visit.")
    if other and args.titles:
        taken = len(take_titles(cfg.root, other))
        print(f"Gave {taken} {'source' if taken == 1 else 'sources'} the title of the page.")
    elif other:
        print("To take over these titles, add --titles; name the sources to take only some.")
    return 1 if of["gone"] or of["moved"] or of["words"] else 0


LEFT_OUT = {"summary": "summaries", "note": "notes", "tag list": "tag lists", "attached file": "attached files", "way of publishing": "ways of publishing"}


def _import_sources(cfg, args) -> int:
    from ...changes.collect_sources import write
    from ...changes.import_sources import plan_list

    if args.check or args.all:
        print("Use --from without --check and --all.", file=sys.stderr)
        return 2
    try:
        plan = plan_list(cfg, Path(args.list), {k: v for k, _, v in (n.partition("=") for n in args.name)})
    except (OSError, ValueError) as e:
        print(f"Can't read {args.list}: {e.strerror if isinstance(e, OSError) and e.strerror else e}", file=sys.stderr)
        return 1
    for p in plan["problems"]:
        print(p, file=sys.stderr)
    if plan["fatal"]:
        return 1
    for s in plan["sources"]:
        what = s["type"] + (f", {s['genre']}" if s["genre"] else "") + (", a guess" if s["guess"] else "")
        print(f"{s['key']}: {s['title']} ({what})" + (", only for people in your organisation" if s["internal"] else ""))
    if plan["there"]:
        print("There already, and they stay as they are:")
    for s in plan["there"]:
        print(f"  {s['key']}: {s['title']}" + (f"\n    the list also has {'; '.join(s['more'])}" if s["more"] else ""))
    if plan["skipped"]:
        print("Skipped:")
    for s in plan["skipped"]:
        print(f"  {' '.join(x for x in (s['id'], s['title']) if x) or 'one'}: {s['why']}")
    others = [k for k in plan["left"] if k not in LEFT_OUT]
    said = [f"{n} {k if n == 1 else LEFT_OUT[k]}" for k, n in plan["left"].items() if k in LEFT_OUT]
    if others:
        said.append(f"the fields {_some(others, 6)}")
    if said:
        print(f"Left out: {', '.join(said)}.")
    n = len(plan["changes"])
    if not n:
        print("Nothing to change.")
        return 0
    files = f"{n} source {'file' if n == 1 else 'files'}"
    if not args.write:
        print(f"Would make {files}.\nNothing is written yet: do so with --write. To take only some, name them.")
        return 0
    write(cfg, plan)
    print(f"Made {files}. Read them before others see them: somebody else may have written the list.")
    return 0


def cmd_sources(args) -> int:
    from ...changes.collect_sources import collect, write

    cfg = config_of(args)
    if args.list:
        return _import_sources(cfg, args)
    if args.titles and not args.check:
        print("Use --titles with --check: the titles come from the pages.", file=sys.stderr)
        return 2
    if args.check:
        return _check_sources(cfg, args)
    plan = collect(cfg, {k: v for k, _, v in (n.partition("=") for n in args.name)}, args.all)
    for p in plan["problems"]:
        print(p, file=sys.stderr)
    if plan["problems"]:
        return 1
    would = "" if args.write else "Would "
    for s in plan["sources"]:
        print(f"{s['key']}: {s['title']}" + (" (has a file)" if s["exists"] else f" ({s['type']}, a guess)"))
        if s["url"] and s["title"] not in s["url"]:
            print(f"  {s['url']}")
        if s["entities"]:
            print(f"  used by {_some(s['entities'])}")
        if s["articles"]:
            print(f"  in the articles {_some(s['articles'])}" if len(s["articles"]) > 1 else f"  in the article {s['articles'][0]}")
    if plan["left"]:
        print("Footnotes that stay as they are:")
        for x in plan["left"]:
            print(f"  {x['path']}{', [^' + x['note'] + ']' if x['note'] else ''}: {x['why']}")
    if plan["once"] and not args.name:
        print(f"{plan['once']} more {'source is' if plan['once'] == 1 else 'sources are'} used by one term or article: see them with --all.")
    if not plan["changes"]:
        print("Nothing to change.")
        return 0
    n, made = len(plan["changes"]), len(plan["created"])
    changed = n - made
    said = " and ".join(([f"{'made' if args.write else 'make'} {made} source {'file' if made == 1 else 'files'}"] if made else [])
                        + ([f"{'changed' if args.write else 'change'} {changed} {'file that uses' if changed == 1 else 'files that use'} them"] if changed else []))
    print(f"{would}{said}." if would else f"{said[0].upper()}{said[1:]}.")
    if not args.write:
        print("Nothing is written yet: do so with --write.")
        return 0
    write(cfg, plan)
    if made and cfg.lookups.sources:
        print("'termloom sources --check' shows which pages have another title than the new files.")
    print("Look at the kind and title in the new files. Then run 'termloom validate', and commit on a branch.")
    return 0


def options_merge(sub) -> None:
    s = sub.add_parser("merge", help="write all terms into one Turtle file, for tools like Protégé")
    s.add_argument("-o", "--output", help="where to write it (default: dist/edit/<prefix>.ttl)")
    s.add_argument("--module", action="append", help="only this module")
    s.set_defaults(func=cmd_merge)


def cmd_merge(args) -> int:
    from ...changes.bundle import check_output, merge

    cfg = config_of(args)
    out = Path(args.output) if args.output else cfg.root / "dist" / "edit" / f"{cfg.prefix}.ttl"
    check_output(cfg, out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(merge(cfg, args.module), encoding="utf-8")
    print(f"Wrote {out}")
    print("Open it in your ontology tool, save it as Turtle, then run: termloom split " + str(out)
          + (" --module " + " --module ".join(args.module) if args.module else ""))
    return 0


def options_split(sub) -> None:
    s = sub.add_parser("split", help="put an edited merged file back into the term files")
    s.add_argument("file", help="Turtle (.ttl), RDF/XML (.owl, .rdf), N-Triples (.nt) or JSON-LD (.jsonld)")
    s.add_argument("--module", action="append", help="a module the file was merged from")
    s.add_argument("--allow-delete", action="store_true", help="delete files whose terms were removed")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_split)


def cmd_split(args) -> int:
    from ...changes.bundle import read_edited, split

    cfg = config_of(args)
    r = split(cfg, read_edited(Path(args.file)), args.module, args.allow_delete, args.dry_run)
    def rel(p):
        return p.relative_to(cfg.root).as_posix()

    if r.problems:
        print("Nothing was changed, because:")
        for p in r.problems:
            print(f"  - {p}")
        return 1
    dry = args.dry_run
    for p in r.changed:
        print(f"{'Would change' if dry else 'Changed'}: {rel(p)}")
    for p in r.added:
        print(f"{'Would add' if dry else 'Added'}: {rel(p)}")
    for p in r.removed:
        if args.allow_delete:
            print(f"{'Would delete' if dry else 'Deleted'}: {rel(p)}")
        else:
            print(f"Kept (its terms are no longer in the file; use --allow-delete to delete it): {rel(p)}")
    if r.ignored:
        declared = [x for x in r.ignored if x.startswith("the declaration of ")]
        parts = [x for x in r.ignored if x not in declared]
        parts += declared if len(declared) == 1 else [f"{len(declared)} declarations of names of others"] if declared else []
        said = parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " and " + parts[-1]
        print(f"Ignored what the editing tool added: {said}.")
    if r.left_out:
        print("Left out, because these names belong to others and no file here describes them:")
        for what in r.left_out:
            print(f"  - {what}")
        print("  To say how your own classes and properties relate to them, say it about your own.")
    if r.unclear:
        print("Left out a restricted source, because the file doesn't say which one. Name it in the editor:")
        for what in r.unclear:
            print(f"  - {what}")
    if r.sources:
        print("Left out what the file says about these sources. Change them in the editor, or in their own files:")
        for what in r.sources:
            print(f"  - {what}")
    if not (r.changed or r.added or (r.removed and args.allow_delete)):
        print("No changes.")
    elif not args.dry_run:
        print("Next: termloom validate, then commit the changes and open a pull request.")
    return 0


def options_external(sub) -> None:
    s = sub.add_parser("external", help="use another ontology or vocabulary read-only (schema.org, PROV, ...)")
    s.add_argument("action", choices=["add", "update", "remove", "list"],
                   help="update: move a copy to another version, after showing what that changes for the project")
    s.add_argument("name", nargs="?", help="a known ontology (schema, prov, org, dcat, foaf, locn, rdfs, skos, dcterms, qudt), or a file or "
                                           "web address (then give --prefix and --namespace); for update and remove: its prefix")
    s.add_argument("--prefix", help="its short name, such as gist")
    s.add_argument("--namespace", help="the start of its identifiers, such as https://w3id.org/semanticarts/ns/ontology/gist/")
    s.add_argument("--title", help="its name, shown in the editor")
    s.add_argument("--source", help="download from here, or read this file, instead of where it came from")
    s.add_argument("--version", help="the version of the copy (default: what the ontology says itself, if it does)")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.add_argument("--yes", action="store_true", help="for update: don't ask before changing the copy")
    s.add_argument("--names-only", action="store_true",
                   help="keep only names and codes, no definitions or links: for one whose license doesn't allow a copy of its texts")
    s.set_defaults(func=cmd_external)


def cmd_external(args) -> int:
    from ...files import external

    cfg = config_of(args)
    if args.action == "list":
        if not cfg.external:
            print("No external ontologies. Add one with: termloom external add schema "
                  f"(known: {', '.join(external.PRESETS)})")
        for e in cfg.external:
            print(f"{e.prefix:<10} {e.title}{' ' + e.version if e.version else ''}  <{e.namespace}>  {e.file}")
        return 0
    if not args.name:
        print("Name the ontology, for example: termloom external add schema", file=sys.stderr)
        return 2
    if args.action == "remove":
        if args.dry_run:
            entry = external.removable(cfg, args.name)
            print(f"Would remove {entry.title}: {entry.file}, and its entry in ontology.yaml (nothing written: --dry-run).")
            return 0
        external.remove(cfg, args.name)
        print(f"Removed {args.name}.")
        return 0
    try:
        if args.action == "update":
            return _update_external(cfg, args)
        had = next((e for e in cfg.external if e.prefix == (args.prefix or args.name)), None)
        entry, n = external.add(cfg, args.name, source=args.source or "", prefix=args.prefix or "",
                                namespace=args.namespace or "", title=args.title or "",
                                names_only=args.names_only, version=args.version or "", dry_run=args.dry_run)
    except external.ExternalError as exc:
        print(exc, file=sys.stderr)
        return 1
    if args.dry_run:
        print(f"Would {'replace the copy of' if had else 'add'} {entry.title} as '{entry.prefix}': {n} classes, properties and terms in "
              f"{entry.file} (nothing written: --dry-run).")
        return 0
    if had:
        print(f"Replaced the copy of {entry.title} that was there{' (' + had.version + ')' if had.version else ''}. Next time, 'termloom external update "
              f"{entry.prefix}' first shows what changes for you.")
    print(f"Added {entry.title} as '{entry.prefix}': {n} classes, properties and terms in {entry.file}.")
    print("The editor now offers them, and the website shows their names. Commit the file and ontology.yaml.")
    return 0


def _update_external(cfg, args) -> int:
    """Show what another version of an ontology that the project uses means for it, and move to it."""
    from ...changes import outside
    from ...files import external
    from ...files.project import load_project

    old = next((e for e in cfg.external if e.prefix == args.name), None)
    copy = external.update(cfg, args.name, args.source or "", args.version or "")
    if old is None or copy is None:
        print(f"termloom has nothing newer than {old.title if old else args.name} {old.version if old else ''}, which this project has. For another version, "
              "give the file or web address with --source.")
        return 0
    project = load_project(cfg)
    path = cfg.root / old.file
    same = path.is_file() and external.same(copy, path)
    if same and copy.entry == old:
        print(f"{old.title}{' ' + old.version if old.version else ''} is up to date.")
        return 0
    before = {cfg.rel(p): t for p, t in project.external_texts.items()}
    new_cfg = replace(cfg, external=[copy.entry if e.prefix == old.prefix else e for e in cfg.external])
    changes = outside.changed(project, cfg, before, new_cfg, {**before, old.file: copy.text})
    print(outside.render(changes) or f"{copy.entry.title}: only texts or links that this project doesn't use are different.\n")
    if not copy.entry.version:
        print("The ontology doesn't say which version it is. Give it with --version, so that others can see it.")
    if args.dry_run:
        print("Nothing was changed (--dry-run).")
        return 0
    if not args.yes:
        if not sys.stdin.isatty():
            print("Nothing was changed. Run it with --yes to change the copy.")
            return 1
        if input(f"Change {old.file}? [y/N] ").strip().lower() not in ("y", "yes"):
            print("Nothing was changed.")
            return 1
    external.write(cfg, copy)
    print(f"Changed {old.file} and {CONFIG_FILE}. Next: termloom validate. Then commit both files and open a pull request, which shows this list too.")
    return 0


def options_foundation(sub) -> None:
    s = sub.add_parser("foundation", help="build on a top-level ontology: BFO, BFO with Common Core, or BFO with IOF Core")
    s.add_argument("name", nargs="?", choices=["none", *FOUNDATIONS],
                   help="the foundation to use, or none to take it away (default: show the choices, and change nothing)")
    s.set_defaults(func=cmd_foundation)


def cmd_foundation(args) -> int:
    from ...files import foundation

    cfg = config_of(args)
    if not args.name:
        print(foundation.describe(cfg))
        return 0
    for line in foundation.choose(cfg, args.name):
        print(line)
    return 0


def options_data(sub) -> None:
    s = sub.add_parser("data", help="pin the binding manifests of the data sources that use the vocabulary "
                       "(data in ontology.yaml; a dbt project's manifest.json is read as one), say what changed, and "
                       "answer the terms they ask for")
    s.add_argument("action", choices=["pull", "list", "requests", "answer"])
    s.add_argument("name", nargs="?", help="for pull and requests: only this source (default: all); for answer: the "
                   "request, as 'termloom data requests' names it")
    s.add_argument("term", nargs="?", help="for answer: the term, class or property to use: its id, name or IRI")
    s.add_argument("--check", action="store_true", help="for pull: change nothing, only say whether a source has "
                   "something newer than what is pinned (exit code 1 when it has)")
    s.add_argument("--no", metavar="WHY", help="for answer: there will be no term, and why")
    s.add_argument("--reopen", action="store_true", help="for answer: take the answer back")
    s.set_defaults(func=cmd_data)


def cmd_data(args) -> int:
    from rdflib import URIRef

    from ...files.project import load_project
    from ...model import data

    cfg = config_of(args)
    if args.action in ("requests", "answer"):
        return _requests(args, load_project(cfg)) if args.action == "requests" else _answer(args, load_project(cfg))
    if args.action == "list":
        if not cfg.data:
            print("No data sources. List them under 'data' in ontology.yaml; see 'Data that uses the vocabulary' "
                  "in the documentation.")
        for source, manifest, problem in data.pinned(cfg):
            if manifest is None:
                state = problem or "not pulled yet: run 'termloom data pull " + source.name + "'"
            else:
                used = data.by_entity(manifest)
                tables = manifest.get("tables") or []
                state = (f"{data.label(manifest)}: {len(tables)} tables, "
                         f"{sum(len(t.get('columns') or []) for t in tables)} columns, {len(used)} entities used")
            print(f"{source.name:<20} {state}")
        return 0
    from ...model.dbt import Vocabulary

    project = load_project(cfg)
    try:
        pulled = data.pull(cfg, args.name or "", lambda iri: project.describe(URIRef(iri)),
                           Vocabulary.of(project, cfg), write=not args.check)
    except data.DataError as exc:
        print(exc, file=sys.stderr)
        return 1
    if args.check:
        return _behind(pulled)
    for p in pulled:
        where = cfg.rel(p.path)
        for note in p.notes:
            print(f"{p.source.name}: {note}", file=sys.stderr)
        if p.unchanged:
            print(f"{p.source.name}: {p.new}, unchanged.")
            continue
        moved = f"{p.old} → {p.new}" if p.old is not None and p.old != p.new else p.new
        print(f"{p.source.name}: {moved}, pinned in {where}.")
        for line in p.changes:
            print(f"  {line}")
    for p in pulled:
        for line in p.answers:
            print(f"  {line}" if not p.unchanged else f"{p.source.name}: {line}")
    if any(not p.unchanged for p in pulled):
        print("Run 'termloom validate' to see whether a change of the vocabulary affects it, and commit the files.")
    return 0



def _behind(pulled) -> int:
    """Say which sources have something newer than what is pinned: until it is pulled, the checks don't know that a
    table uses a term."""
    behind = [p for p in pulled if not p.unchanged]
    for p in pulled:
        print(f"{p.source.name}: {p.behind or p.new + ', up to date'}.")
        for line in p.changes:
            print(f"  {line}")
    if behind:
        print("Until it is pulled, the checks don't know what the data uses now. Run 'termloom data pull', and commit "
              "the files.")
    return 1 if behind else 0


def _requests(args, project) -> int:
    """List what the data sources ask for, with the answers."""
    from rdflib import URIRef

    from ...model import data

    found = [r for r in data.requests(project) if not args.name or r.source.name == args.name]
    for r in found:
        print(f"{r.name}  ({r.place})")
        print(f"    {r.asked}")
        if r.answer is None:
            print("    open")
        elif "no" in r.answer:
            print(f"    no term: {r.answer['no']}")
        else:
            print(f"    answered: {project.describe(URIRef(r.answer['term']))}; waiting for the data team to use it")
    n = sum(r.answer is None for r in found)
    if not found:
        print("No data source asks for a term.")
    elif n:
        print(f"\n{n} open. Answer one with 'termloom add --answers SOURCE/ID', 'termloom data answer SOURCE/ID TERM' or "
              "'termloom data answer SOURCE/ID --no WHY'.")
    return 0


def _answer(args, project) -> int:
    """Answer one request: with a term that is there, or with a no; or take the answer back."""
    from rdflib import URIRef

    from ...model import data
    from ...model.answers import standing

    if not args.name or sum(map(bool, (args.term, args.no, args.reopen))) != 1:
        print("Name the request and one answer: a term, --no WHY, or --reopen.", file=sys.stderr)
        return 2
    try:
        r = data.request(project, args.name)
        iri = _entity(project, args.term) if args.term else ""
        if iri and standing(project, iri) != iri:
            raise data.DataError(f"{project.describe(URIRef(iri))} is retired. Answer with the term that is used now.")
        path = data.answer(project.config, r, term=iri, no=args.no or "")
    except data.DataError as exc:
        print(exc, file=sys.stderr)
        return 1
    if args.reopen:
        print(f"{r.name} is open again.")
        return 0
    print(f"{r.name}: " + (project.describe(URIRef(iri)) if iri else f"no term: {args.no.rstrip('.')}") + f", in {project.config.rel(path)}.")
    print("Commit the file. The data team gets the answer when they next pull the digest.")
    return 0


def _entity(project, written: str) -> str:
    """The IRI of the term, class, property or individual that `written` names: its IRI, prefix:id, id or name."""
    from rdflib import OWL, RDF, SKOS, URIRef

    from ...model.data import DataError
    from ...model.ontology import is_class, property_kind, types_of

    def usable(s) -> bool:  # not a module, a group or a SHACL rule
        g = project.data
        return (s, RDF.type, SKOS.Concept) in g or is_class(g, s) or bool(property_kind(g, s)) or OWL.NamedIndividual in types_of(g, s)

    prefix, colon, local = written.partition(":")
    full = str(project.prefixes[prefix]) + local if colon and prefix in project.prefixes else written
    own = [str(s) for s in project.subject_files if usable(s)]
    if full in own:
        return full
    if colon and any(True for _ in project.external.triples((URIRef(full), None, None))):
        return full
    said = written.casefold()
    found = [i for i in own if i in (project.config.concept_iri(written), project.config.ontology_ns + written)] \
        or [i for i in own if project.label(URIRef(i)).casefold() == said]
    if len(found) == 1:
        return found[0]
    if found:
        raise DataError(f"'{written}' names more than one thing: {', '.join(sorted(project.curie(URIRef(i)) for i in found))}. "
                        "Use one of these.")
    raise DataError(f"There is no term, class or property '{written}' in the vocabulary.")
