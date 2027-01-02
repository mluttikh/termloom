"""Commands that add, change, import and export terms, classes, properties and individuals, and what the project uses of others."""

from __future__ import annotations

import sys
from dataclasses import replace
from pathlib import Path

from ...files.config import CONFIG_FILE, FOUNDATIONS
from . import Stop, config_of, group, tell


def _module_for(cfg, module: str | None, near: list[str]) -> str:
    """The module of something new: the one given; else that of the first of `near` (a broader term, the term a class models); else
    the project's only one."""
    from ...files.names import AuthoringError

    if module:
        return module
    if near:
        from ...files.names import Resolver

        names = Resolver(cfg)
        path = names.where.get(str(names.resolve(near[0]))[len(cfg.base_iri):])
        if found := next((m.id for m in cfg.modules if path and path.is_relative_to(cfg.root / m.path)), ""):
            return found
    if len(cfg.modules) == 1:
        return cfg.modules[0].id
    raise AuthoringError(f"In which module? Add --module, with one of: {', '.join(m.id for m in cfg.modules)}." if cfg.modules
                         else "This project has no modules yet. Add one first, such as: termloom add module shipping --title \"Shipping\"")


def options_add(sub) -> None:
    from .project import options_add_module

    group(sub, "add", "add a term, class, property, individual or module",
          [options_add_term, options_add_class, options_add_property, options_add_individual, options_add_module])


def options_add_term(sub) -> None:
    s = sub.add_parser("term", help="add a term")
    s.add_argument("label", metavar="name", help="the term's name in the default language")
    s.add_argument("--module", help="the module it belongs to (default: that of its broader term, or the project's only module)")
    s.add_argument("--id", help="identifier (default: made from the name, e.g. bonded-warehouse)")
    s.add_argument("--definition", help="one or two sentences: the kind of thing, then what makes it different")
    s.add_argument("--broader", action="append", help="id or name of a broader term")
    s.add_argument("--related", action="append", help="id or name of a related term")
    s.add_argument("--other-name", action="append", help="another name people use")
    s.add_argument("--example", action="append", help="an example of the term in use")
    s.add_argument("--status", default="draft", choices=["draft", "approved", "deprecated", "withdrawn"],
                   help="the term's status")
    s.add_argument("--force", action="store_true", help="replace the term's file if it exists")
    s.add_argument("--answers", metavar="SOURCE/ID", help="a request from data that this term answers; "
                   "'termloom data requests' lists them")
    s.set_defaults(func=cmd_add_term)


def cmd_add_term(args) -> int:
    from ...changes.authoring import ConceptSpec, add_concept, slugify

    cfg = config_of(args)
    asked = None
    if args.answers:  # before anything is written
        from ...files.project import load_project
        from ...model import data

        asked = data.request(load_project(cfg), args.answers)
    spec = ConceptSpec(
        label=args.label, module=_module_for(cfg, args.module, args.broader or []), id=args.id or "", definition=args.definition or "",
        broader=args.broader or [], related=args.related or [], synonyms=args.other_name or [],
        status=args.status, examples=args.example or [],
    )
    path = add_concept(cfg, spec, overwrite=args.force)
    tell(args, iri=cfg.concept_iri(spec.id or slugify(spec.label)))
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
    """What a class is and what is true of its members: for `add class` and `set`."""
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
    s.add_argument("--values-under", metavar="TERM", help="a term (id or name): every term under it is a value of the class, "
                   "e.g. transport-mode")


def options_add_class(sub) -> None:
    s = sub.add_parser("class", help="add an OWL class to a module's ontology",
                       description="Writes <module>/_ontology/<Id>.ttl. With --term the class models that term: "
                                   "it gets the term's names and definitions unless you give them, and a link to it.")
    s.add_argument("label", metavar="name", nargs="?", help="the class's name, e.g. Pallet (default: the name of the --term)")
    s.add_argument("--module", help="the module it belongs to (default: that of the --term, or the project's only module)")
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
    path = add_class(cfg, _module_for(cfg, args.module, [args.term] if args.term else []), args.label or "", id=args.id or "", definition=args.definition or "",
                     subclass_of=args.subclass_of or [], term=args.term or "", status=args.status,
                     rules=args.rule or [], defined_as=args.defined_as or [],
                     keys=args.key or [], divided_into=args.divided_into or [],
                     disjoint_with=args.disjoint_with or [], values_under=args.values_under or "",
                     translations=translations(args))
    print(f"Added {path.relative_to(cfg.root)}")
    return 0


def options_add_property(sub) -> None:
    s = sub.add_parser("property", help="add an OWL property to a module's ontology",
                       description="Writes <module>/_ontology/<id>.ttl. An object property links things (a truck "
                                   "has a driver); a datatype property holds a value (a pallet has a weight).")
    s.add_argument("label", metavar="name", help="the property's name, e.g. has driver")
    s.add_argument("--module", help="the module it belongs to (default: the project's only module)")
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
    path = add_property(cfg, _module_for(cfg, args.module, []), args.label, id=args.id or "", kind=args.kind or "",
                        definition=args.definition or "", domain=args.domain or [], range=args.range or "",
                        subproperty_of=args.subproperty_of or [], inverse_of=args.inverse_of or "",
                        status=args.status, characteristics=args.characteristic or [], same_as=args.same_as or [],
                        disjoint_with=args.disjoint_with or [], chains=args.chain or [],
                        translations=translations(args))
    print(f"Added {path.relative_to(cfg.root)}")
    return 0


def options_add_individual(sub) -> None:
    s = sub.add_parser("individual", help="add an individual (a named member of a class) to a module's ontology",
                       description="Writes <module>/_individuals/<id>.ttl, with the IRI individuals.iri + id. For "
                                   "named things the ontology itself needs, such as transport modes or units.")
    s.add_argument("label", metavar="name", nargs="?", help="its name, e.g. Road transport (default: the name of the --term)")
    s.add_argument("--module", help="the module it belongs to (default: that of the --term, or the project's only module)")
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
            raise Stop(f"Write a value as property=value, not '{v}'.")
        values.append((prop.strip(), value))
    path = add_individual(cfg, _module_for(cfg, args.module, [args.term] if args.term else []), args.label or "", types=args.type or [], id=args.id or "", term=args.term or "",
                          definition=args.definition or "", values=values, status=args.status,
                          same_as=args.same_as or [], different_from=args.different_from or [])
    print(f"Added {path.relative_to(cfg.root)}")
    return 0


def options_sheet(sub) -> None:
    group(sub, "sheet", "work on terms in a spreadsheet (Excel or CSV)", [options_export_sheet, options_import_sheet, options_new_from_pattern])


def options_export_sheet(sub) -> None:
    s = sub.add_parser("export", help="export terms to a spreadsheet (Excel or CSV) to edit and import back")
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
    tell(args, file=str(out), terms=len(sheet.rows))
    print(f"Wrote {len(sheet.rows)} terms to {out}")
    if out.suffix.lower() != ".csv":
        print("Change cells or add rows, then run: termloom sheet import " + out.as_posix())
    return 0


CODE_LIST = 100  # so many terms, most without a definition, are more likely a list of codes than a vocabulary


def options_import_sheet(sub) -> None:
    s = sub.add_parser("import", help="add the new terms of a spreadsheet, and change those that differ",
                       description="Takes a sheet that 'termloom sheet export' made, or a list of your own: only a column with the names is needed. "
                                   "Terms the project has are changed where a cell differs. Nothing is deleted.")
    s.add_argument("file", help="the .xlsx or .csv file")
    s.add_argument("--module", help="the module of new terms, for a sheet without a 'module' column (default: the project's only module)")
    s.add_argument("--new-only", action="store_true", help="only add terms: leave those the project has as they are")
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
        why = exc if isinstance(exc, SheetError) else "it isn't a CSV file in UTF-8. In Excel, save it as 'CSV UTF-8'."
        raise Stop(f"Can't read {args.file}: {why}") from exc
    module = args.module or (cfg.modules[0].id if len(cfg.modules) == 1 else None)
    project = load_project(cfg)
    plan = plan_import(project, table, module, args.new_only)
    known = plan.skipped
    tell(args, changes=[c.sentence for c in plan.changes], unchanged=plan.unchanged, skipped=known, notes=plan.notes, problems=plan.problems)
    for note in plan.notes:
        print(f"Note: {note}")
    if known:
        print(f"{known} {'is' if known == 1 else 'are'} in the project already, and stay{'s' if known == 1 else ''} as {'it is' if known == 1 else 'they are'}.")
    if known and not plan.changes and not plan.problems:
        print("Nothing to add.")
        return 0
    if plan.problems:
        print("Nothing was imported. Fix these rows and try again:", file=sys.stderr)
        for p in plan.problems:
            print(f"  - {p}", file=sys.stderr)
        if not args.new_only and any("there is already a term" in p for p in plan.problems):
            print("To leave out the terms that the project has, add --new-only.", file=sys.stderr)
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
    print(f"Done: {plan.message[len('Import a spreadsheet: '):]}. Run 'termloom check', then commit the "
          "changes on a branch and open a pull request, so they are reviewed as one change.")
    new = [c for c in plan.changes if c.new]
    texts = list(plan.files.values())
    bare = sum("skos:definition" not in t for t in texts)
    if len(new) >= CODE_LIST and bare > len(texts) / 2:
        print(f"{bare} of them have no definition, and termloom asks for one. Is this a code list that others maintain? Then don't "
              "copy it: keep it beside your terms, read-only, with 'termloom external add'.\n"
              "How: https://mluttikh.github.io/termloom/guides/engineers/external/#a-code-list-of-others")
    return 0


def options_new_from_pattern(sub) -> None:
    s = sub.add_parser("fill", help="create many similar terms or classes from a pattern (patterns/) and a spreadsheet")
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
        raise Stop(f"There is no pattern '{args.pattern}' in patterns/.")
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (yaml.YAMLError, UnicodeDecodeError) as exc:
        raise Stop(f"Can't read {path}: {exc}") from exc
    try:
        table = read_table(Path(args.rows))
    except (SheetError, UnicodeDecodeError) as exc:
        raise Stop(f"Can't read {args.rows}: {exc}") from exc
    fields = (raw or {}).get("fields") or []
    rows = rows_of(table, [f if isinstance(f, dict) else {"id": str(f)} for f in fields])
    snap = snapshot(cfg)
    plan = engine.module("patterns").call("patternPlan", {
        "settings": project_settings(cfg), "files": snap["files"], "raw": raw,
        "path": path.relative_to(cfg.root).as_posix() if path.is_relative_to(cfg.root) else path.name,
        "rows": rows, "module": args.module or ""})
    if plan["problems"]:
        raise Stop("The pattern can't be used:" + "".join(f"\n  - {p}" for p in plan["problems"]))
    tell(args, rows=[{"row": i["row"] + 1, "id": i["id"], "name": i["label"], "problems": i["problems"], "notes": i["notes"]} for i in plan["items"]])
    bad = [i for i in plan["items"] if i["problems"]]
    for i in plan["items"]:
        mark = "x" if i["problems"] else "+"
        print(f"  {mark} row {i['row'] + 1}: {i['label'] or '(no name)'}" + (f" ({i['id']})" if i["id"] else ""))
        for p in i["problems"]:
            print(f"      - {p}")
        for n in i["notes"][:1] if not i["problems"] else []:
            print(f"      ~ {n}")
    if not plan["items"]:
        raise Stop("The spreadsheet has no rows.")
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
    print(f"Created {len(plan['changes'])} {what} from the pattern \"{plan['pattern']['title']}\". Run 'termloom check', then "
          " commit them on a branch and open a pull request.")
    return 0


_STAYS = "The old identifier stays, deprecated and replaced by the new one, so links and data that use it learn where it went"
WHY_IT_STAYS = {"": f"{_STAYS}.", "release": f"{_STAYS}: it was in a release.", "data": f"{_STAYS}: a data source uses it.",
                "files": f"{_STAYS}: some files still use it.", "unknown": f"{_STAYS}: nobody can say here whether it was in a release."}


def options_rename(sub) -> None:
    s = sub.add_parser("rename", help="change the identifier (IRI) of a term, class, property or individual")
    s.add_argument("old", help="what to rename: its identifier, prefix:name or IRI")
    s.add_argument("new", help="the new identifier (or prefix:name in the same namespace)")
    s.add_argument("--signpost", action="store_true", help="keep the old identifier as a deprecated entry that points to the new one, also when it was never in a release")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_rename)


def cmd_rename(args) -> int:
    from ...changes.rename import rename, write

    cfg = config_of(args)
    result = rename(cfg, args.old, args.new, signpost=args.signpost)
    if result.problems:
        raise Stop("\n".join(result.problems))
    tell(args, old=result.old, new=result.new, signpost=result.signpost, why=result.held, kept=[k["path"] for k in result.kept])
    short = cfg.all_prefixes()

    def curie(v: str) -> str:
        hits = [f"{k}:{v[len(ns):]}" for k, ns in short.items() if k and v.startswith(ns) and v != ns]
        return min(hits, key=len) if hits else v

    print(f"{result.name}: {curie(result.old)} becomes {curie(result.new)}.")
    for path in sorted(result.changes):
        what = ("goes" if result.changes[path] is None else "new file" if path in result.created
                else "the old identifier: deprecated, renamed" if path == result.home and result.signpost else "now uses the new identifier")
        print(f"  {path}  ({what})")
    for k in result.kept:
        print(f"  ! {k['path']} still uses the old identifier and can't be changed here", file=sys.stderr)
    if args.dry_run:
        print(f"Would change {len(result.changes)} files (nothing written: --dry-run).")
        return 0
    write(cfg, result)
    print("Run 'termloom check', then commit on a branch and open a pull request. "
          + WHY_IT_STAYS.get(result.held, WHY_IT_STAYS[""]) if result.signpost
          else "Run 'termloom check', then commit on a branch and open a pull request. The old identifier is gone: it was never in a release, "
               "and no data uses it.")
    return 0


def options_source(sub) -> None:
    group(sub, "source", "the sources that terms and articles name: collect, check or import them",
          [options_source_collect, options_source_check, options_source_import])


NAMED = "only these sources, by the names in the list; name=other gives one another name"


def options_source_collect(sub) -> None:
    s = sub.add_parser("collect", help="give the sources that terms and articles repeat a file of their own",
                       description="Finds the web addresses and titles that terms and the footnotes of articles name as a source, makes a file "
                                   "for each (sources/<name>.md), and lets the terms and articles refer to it. See it first with --dry-run. It "
                                   "reads only the project, never a website, so check the kind and title in the new files.")
    s.add_argument("name", nargs="*", help=NAMED)
    s.add_argument("--all", action="store_true", help="also the sources that only one term or article uses")
    s.add_argument("--dry-run", action="store_true", help="only show which files it would make and change")
    s.set_defaults(func=cmd_source_collect)


def options_source_check(sub) -> None:
    s = sub.add_parser("check", help="visit the addresses of the sources: are they still there, with the quote?",
                       description="Visits the addresses of the sources that have a file, and says which are gone or moved, and which page has "
                                   "another title. It changes nothing, but for those titles with --titles. It needs lookups.sources in ontology.yaml.")
    s.add_argument("name", nargs="*", help="only these sources")
    s.add_argument("--titles", action="store_true", help="give the sources the title that their page has")
    s.set_defaults(func=cmd_source_check)


def options_source_import(sub) -> None:
    s = sub.add_parser("import", help="make source files from a list you have, such as an export from Zotero",
                       description="Reads a list in CSL JSON or BibTeX, such as an export from Zotero, or an RDF file that describes its sources, "
                                   "and makes a file for each.")
    s.add_argument("list", metavar="file", help="the list: CSL JSON, BibTeX or RDF")
    s.add_argument("name", nargs="*", help=NAMED)
    s.add_argument("--dry-run", action="store_true", help="only show which files it would make")
    s.set_defaults(func=cmd_source_import)


def _some(names: list[str], most: int = 4) -> str:
    return ", ".join(names[:most]) + (f" and {len(names) - most} more" if len(names) > most else "")


SAID = {"gone": "Gone", "moved": "Moved", "words": "The quote isn't there any more", "unsure": "Couldn't check"}


def cmd_source_check(args) -> int:
    """Exit status 1 when somebody has to look at a source; not for what it couldn't check."""
    from ...services.check_sources import check_sources, take_titles

    cfg = config_of(args)
    if not cfg.lookups.sources:
        raise Stop("This visits other websites, and the project doesn't allow that yet. An admin switches it on in ontology.yaml:\n\n"
                   "lookups:\n  sources: true")
    found = check_sources(cfg.root, args.name, lambda n: print(f"Visiting {n} {'page' if n == 1 else 'pages'}...", file=sys.stderr))
    if found["problems"]:
        raise Stop("\n".join(found["problems"]))
    tell(args, sources=[{"name": c.key, "address": c.url, "state": {"words": "quote-gone"}.get(c.state, c.state), "why": c.why, "movedTo": c.to, "saved": c.saved,
                         "title": c.title} for c in found["checked"]])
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


def cmd_source_import(args) -> int:
    from ...changes.collect_sources import write
    from ...changes.import_sources import plan_list

    cfg = config_of(args)
    try:
        plan = plan_list(cfg, Path(args.list), {k: v for k, _, v in (n.partition("=") for n in args.name)})
    except (OSError, ValueError) as e:
        raise Stop(f"Can't read {args.list}: {e.strerror if isinstance(e, OSError) and e.strerror else e}") from e
    for p in plan["problems"]:
        print(p, file=sys.stderr)
    if plan["fatal"]:
        return 2
    tell(args, sources=[{"name": s["key"], "title": s["title"], "type": s["type"]} for s in plan["sources"]], there=[s["key"] for s in plan["there"]],
         skipped=[{"title": s["title"] or s["id"], "why": s["why"]} for s in plan["skipped"]])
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
    if args.dry_run:
        print(f"Would make {files} (nothing written: --dry-run). To take only some, name them.")
        return 0
    write(cfg, plan)
    print(f"Made {files}. Read them before others see them: somebody else may have written the list.")
    return 0


def cmd_source_collect(args) -> int:
    from ...changes.collect_sources import collect, write

    cfg = config_of(args)
    done = not args.dry_run
    plan = collect(cfg, {k: v for k, _, v in (n.partition("=") for n in args.name)}, args.all)
    if plan["problems"]:
        raise Stop("\n".join(plan["problems"]))
    tell(args, sources=[{"name": s["key"], "title": s["title"], "address": s["url"], "usedBy": s["entities"], "articles": s["articles"]} for s in plan["sources"]])
    would = "" if done else "Would "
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
    said = " and ".join(([f"{'made' if done else 'make'} {made} source {'file' if made == 1 else 'files'}"] if made else [])
                        + ([f"{'changed' if done else 'change'} {changed} {'file that uses' if changed == 1 else 'files that use'} them"] if changed else []))
    print(f"{would}{said}." if would else f"{said[0].upper()}{said[1:]}.")
    if not done:
        print("Nothing is written: --dry-run. To take only some, name them.")
        return 0
    write(cfg, plan)
    if made and cfg.lookups.sources:
        print("'termloom source check' shows which pages have another title than the new files.")
    print("Look at the kind and title in the new files. Then run 'termloom check', and commit on a branch.")
    return 0


def write_for_protege(args) -> int:
    from ...changes.bundle import check_output, merge

    cfg = config_of(args)
    out = Path(args.output) if args.output else cfg.root / "dist" / "edit" / f"{cfg.prefix}.ttl"
    check_output(cfg, out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(merge(cfg, args.module), encoding="utf-8")
    tell(args, format="protege", file=str(out))
    print(f"Wrote {out}")
    print("Open it in your ontology tool, save it as Turtle, then run: termloom convert from " + str(out)
          + (" --module " + " --module ".join(args.module) if args.module else ""))
    return 0


def options_split(sub) -> None:
    s = sub.add_parser("from", help="put a file that 'convert to protege' made, and you edited, back into the term files")
    s.add_argument("file", help="Turtle (.ttl), RDF/XML (.owl, .rdf), N-Triples (.nt) or JSON-LD (.jsonld)")
    s.add_argument("--module", action="append", help="a module that the file was made from, when it wasn't made from all")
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
        raise Stop("Nothing was changed, because:" + "".join(f"\n  - {p}" for p in r.problems))
    tell(args, notDeleted=[] if args.allow_delete else [rel(p) for p in r.removed], leftOut=[*r.left_out, *r.unclear, *r.sources], ignored=r.ignored)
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
        print("Next: termloom check, then commit the changes and open a pull request.")
    return 0


def options_external(sub) -> None:
    group(sub, "external", "use another ontology or vocabulary read-only (schema.org, PROV, ...), or build on a top-level one",
          [options_external_add, options_external_update, options_external_remove, options_external_list, options_foundation])


def _external(sub, action: str, what: str, name: str | None):
    s = sub.add_parser(action, help=what)
    if name:
        s.add_argument("name", help=name)
    s.set_defaults(func=cmd_external, action=action)
    return s


def _copy_options(s) -> None:
    s.add_argument("--source", help="download from here, or read this file, instead of where it came from")
    s.add_argument("--version", help="the version of the copy (default: what the ontology says itself, if it does)")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")


def options_external_add(sub) -> None:
    s = _external(sub, "add", "keep a copy of an ontology or vocabulary in the project",
                  "a known ontology (schema, prov, org, dcat, foaf, locn, rdfs, skos, dcterms, qudt), or a file or web address (then give "
                  "--prefix and --namespace)")
    s.add_argument("--prefix", help="its short name, such as gist")
    s.add_argument("--namespace", help="the start of its identifiers, such as https://w3id.org/semanticarts/ns/ontology/gist/")
    s.add_argument("--title", help="its name, shown in the editor")
    _copy_options(s)
    s.add_argument("--names-only", action="store_true",
                   help="keep only names and codes, no definitions or links: for one whose license doesn't allow a copy of its texts")


def options_external_update(sub) -> None:
    s = _external(sub, "update", "move a copy to another version, after showing what that changes for the project", "its prefix")
    _copy_options(s)
    s.add_argument("--yes", action="store_true", help="don't ask before changing the copy")


def options_external_remove(sub) -> None:
    s = _external(sub, "remove", "remove a copy from the project", "its prefix")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")


def options_external_list(sub) -> None:
    _external(sub, "list", "list the ontologies and vocabularies that the project uses", None)


def cmd_external(args) -> int:
    from ...files import external

    cfg = config_of(args)
    if args.action == "list":
        tell(args, external=[{"prefix": e.prefix, "title": e.title, "version": e.version, "namespace": e.namespace, "file": e.file} for e in cfg.external])
        if not cfg.external:
            print("No external ontologies. Add one with: termloom external add schema "
                  f"(known: {', '.join(external.PRESETS)})")
        for e in cfg.external:
            print(f"{e.prefix:<10} {e.title}{' ' + e.version if e.version else ''}  <{e.namespace}>  {e.file}")
        return 0
    if args.action == "remove":
        if args.dry_run:
            entry = external.removable(cfg, args.name)
            print(f"Would remove {entry.title}: {entry.file}, and its entry in ontology.yaml (nothing written: --dry-run).")
            return 0
        external.remove(cfg, args.name)
        print(f"Removed {args.name}.")
        return 0
    if args.action == "update":
        return _update_external(cfg, args)
    had = next((e for e in cfg.external if e.prefix == (args.prefix or args.name)), None)
    entry, n = external.add(cfg, args.name, source=args.source or "", prefix=args.prefix or "", namespace=args.namespace or "",
                            title=args.title or "", names_only=args.names_only, version=args.version or "", dry_run=args.dry_run)
    tell(args, prefix=entry.prefix, title=entry.title, names=n)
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
            raise Stop("Nothing was changed. Run it with --yes to change the copy.")
        if input(f"Change {old.file}? [y/N] ").strip().lower() not in ("y", "yes"):
            print("Nothing was changed.")
            return 1
    external.write(cfg, copy)
    print(f"Changed {old.file} and {CONFIG_FILE}. Next: termloom check. Then commit both files and open a pull request, which shows this list too.")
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
        tell(args, sources=[{"name": s.name, "pulled": m is not None, "version": data.label(m) if m else None, "problem": problem or None}
                            for s, m, problem in data.pinned(cfg)])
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
    pulled = data.pull(cfg, args.name or "", lambda iri: project.describe(URIRef(iri)), Vocabulary.of(project, cfg), write=not args.check)
    tell(args, sources=[{"name": p.source.name, "old": p.old, "new": p.new, "changed": not p.unchanged, "changes": p.changes} for p in pulled])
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
        print("Run 'termloom check' to see whether a change of the vocabulary affects it, and commit the files.")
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
    tell(args, requests=[{"name": r.name, "place": r.place, "asked": r.asked, "answer": r.answer} for r in found])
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
        print(f"\n{n} open. Answer one with 'termloom add term --answers SOURCE/ID', 'termloom data answer SOURCE/ID TERM' or "
              "'termloom data answer SOURCE/ID --no WHY'.")
    return 0


def _answer(args, project) -> int:
    """Answer one request: with a term that is there, or with a no; or take the answer back."""
    from rdflib import URIRef

    from ...model import data
    from ...model.answers import standing

    if not args.name or sum(map(bool, (args.term, args.no, args.reopen))) != 1:
        raise Stop("Name the request and one answer: a term, --no WHY, or --reopen.")
    r = data.request(project, args.name)
    iri = _entity(project, args.term) if args.term else ""
    if iri and standing(project, iri) != iri:
        raise Stop(f"{project.describe(URIRef(iri))} is retired. Answer with the term that is used now.")
    path = data.answer(project.config, r, term=iri, no=args.no or "")
    tell(args, request=r.name, answer=None if args.reopen else {"term": iri} if iri else {"no": args.no})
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
