"""Commands for one term at the keyboard: find it, show it, and change it. They search and read as an AI assistant does (mcp.py), and
change a term as the editor does (editor/edits.js)."""

from __future__ import annotations

import re
import shutil
import sys
from textwrap import fill, shorten
from types import SimpleNamespace

from ...files.fields import FIELDS
from . import config_of, tell

KINDS = {"term": ("term",), "class": ("class",), "property": ("object", "datatype", "annotation"), "individual": ("individual",)}
STATUSES = ["draft", "approved", "deprecated", "withdrawn"]
#: What `set --add` and `--remove` take, as people write it on the command line: the field's id in fields.js.
LISTS = {"other-name": "otherName", "search-name": "searchName", "related": "related", "example": "example", "usage-rule": "usageRule", "source": "source",
         "quoted-from": "quotedFrom", "expert": "expert", "note": "note", "history-note": "historyNote", "editor-note": "editorialNote",
         "code": "code"}


def kind_of(item) -> str:
    return next(k for k, kinds in KINDS.items() if item.kind in kinds)


def _width() -> int:
    return max(50, min(shutil.get_terminal_size((88, 24)).columns, 100))


def _names(item) -> set[str]:
    """Every name it has, also other and search-only ones, without upper case."""
    more = [x for texts in (getattr(item, "synonyms", None) or {}, getattr(item, "search_names", None) or {}) for xs in texts.values() for x in xs]
    return {str(x).casefold() for x in (*item.labels.values(), *more)}


def pick(vocab, text: str, kind: str = "") -> tuple[str, list[str]]:
    """What somebody means with `text`: an address, prefix:name, identifier or name. (its IRI, the others with that name); the IRI is ""
    when there is none, or when it could be several. A term comes before the class that models it."""
    items = {k: i for k, i in vocab.items.items() if not kind or kind_of(i) == kind}
    if text in items:
        return text, []
    low = " ".join(text.split()).casefold()
    for same in (lambda i: i.curie.casefold() == low, lambda i: re.split("[:/]", i.curie)[-1].casefold() == low,
                 lambda i: low in {x.casefold() for x in i.labels.values()}, lambda i: low in _names(i)):
        found = [k for k, i in items.items() if same(i)]
        terms = [k for k in found if items[k].kind == "term"]
        if len(terms) == 1 or len(found) == 1:
            best = (terms or found)[0]
            return best, [k for k in found if k != best]
        if found:
            return "", found
    return "", []


def _which(vocab, text: str, kind: str = "") -> str:
    """The IRI of what `text` means; "" after a message that says why there is none."""
    key, others = pick(vocab, text, kind)
    if key:
        return key
    if others:
        print(f"'{text}' could mean {len(others)} things. Write the one you mean:", file=sys.stderr)
        for k in others:
            print(f"  {vocab.items[k].curie:<32} {kind_of(vocab.items[k])} {vocab.items[k].label}", file=sys.stderr)
        return ""
    near = vocab.call("search", {"text": text, "kinds": [kind] if kind else list(KINDS), "statuses": None, "module": "", "limit": 3})
    print(f"There is no {kind or 'term or class'} called '{text}'."
          + (f" Did you mean {' or '.join(dict.fromkeys(h['name'] for h in near))}?" if near else ""), file=sys.stderr)
    return ""


# -- find ------------------------------------------------------------------------------------------------


def options_find(sub) -> None:
    s = sub.add_parser("find", help="search the terms, classes, properties and individuals",
                       description="Searches names, other names, misspellings that the project knows, and definitions. Drafts and retired "
                                   "terms are there too, with their status.")
    s.add_argument("words", nargs="+", help="what to look for, such as: pallet, or a word from a definition")
    s.add_argument("--kind", choices=list(KINDS), action="append", help="only these (repeatable)")
    s.add_argument("--module", default="", help="only in this module")
    s.add_argument("--status", choices=STATUSES, action="append", help="only with this status (repeatable)")
    s.add_argument("--limit", type=int, default=10, help="how many at most")
    s.set_defaults(func=cmd_find)


def cmd_find(args) -> int:
    from ..mcp import Vocabulary

    cfg = config_of(args)
    if args.module:
        cfg.module(args.module)
    limit = max(1, args.limit)
    vocab = Vocabulary.load(cfg)
    try:
        hits = vocab.call("search", {"text": " ".join(args.words), "kinds": args.kind or list(KINDS), "statuses": args.status,
                                     "module": args.module, "limit": limit + 1})
    finally:
        vocab.close()
    more, hits = len(hits) > limit, hits[:limit]
    tell(args, more=more, found=[{"iri": h["key"], "id": vocab.items[h["key"]].curie, "name": h["name"], "kind": h["kind"], "module": h["module"],
                           "status": h["status"] or None, "definition": h["definition"], "file": vocab.items[h["key"]].file} for h in hits])
    if not hits:
        print(f"Nothing found for '{' '.join(args.words)}'. Try another word, or fewer.", file=sys.stderr)
        return 1  # it looked: not an error
    for h in hits:
        item = vocab.items[h["key"]]
        status = f", {h['status']}" if h["status"] and h["status"] != "approved" else ""
        print(f"{h['name']}  ({kind_of(item)}{status})  {item.curie}")
        if h["definition"]:
            print("    " + shorten(h["definition"], _width() - 4, placeholder=" …"))
    if more:
        print(f"\nThere are more: add --limit {limit * 5}, or another word.")
    return 0


# -- show ------------------------------------------------------------------------------------------------


def options_show(sub) -> None:
    s = sub.add_parser("show", help="show a term, class, property or individual: what it means, and what it is connected to")
    s.add_argument("name", nargs="+", help="its name, identifier, prefix:name or IRI, such as: pallet")
    s.add_argument("--kind", choices=list(KINDS), help="which, when several have the name (default: the term)")
    s.set_defaults(func=cmd_show)


def cmd_show(args) -> int:
    from ..mcp import Vocabulary

    vocab = Vocabulary.load(config_of(args))
    try:
        key = _which(vocab, " ".join(args.name), args.kind or "")
        if not key:
            return 2
        [found] = vocab.call("describe", {"keys": [key]})
        page = found["json"]
        names = vocab.call("names", {"keys": sorted({n["key"] for n in found["neighbours"]})})
    finally:
        vocab.close()
    item, web = vocab.items[key], vocab.url(page.get("page", "")) if vocab.site else ""
    tell(args, **{**{k: v for k, v in page.items() if k not in ("paths", "path")}, "curie": item.curie, "file": page.get("path", item.file), "page": web or None,
                  "names": names})

    lang, width = vocab.config.default_language, _width()

    def name(k: str) -> str:
        other = vocab.items.get(k)
        status = f" ({other.status})" if other is not None and other.status and other.status != "approved" else ""
        return (names.get(k) or k) + status

    def row(title: str, values) -> None:
        values = [v for v in ([values] if isinstance(values, str) else values or []) if v]
        if values:
            print(fill("; ".join(values), width, initial_indent=f"  {title:<16}", subsequent_indent=" " * 18, break_long_words=False, break_on_hyphens=False))

    def texts(by_language: dict) -> list[str]:
        return by_language.get(lang) or by_language.get("") or []

    print(f"{item.label}  ({kind_of(item)}{', ' + page['status'] if page.get('status') else ''})")
    definition = page["definitions"].get(lang) or ""
    print("\n" + fill(definition or "It has no definition yet.", width) + "\n")
    retired = [name(k) for k in page.get("replacements") or []]
    row("Use instead", retired)
    row("Why", page.get("why") or "")
    row("Other names", texts(page["synonyms"]))
    for other, label in sorted(page["labels"].items()):
        if other and other != lang:
            row(f"In {other}", label)
    row("Scope", texts({k: [v] if isinstance(v, str) else v for k, v in page["scope"].items()}))
    row("Usage rules", texts({k: [v] if isinstance(v, str) else v for k, v in page["usage"].items()}))
    for title, field in (("Broader", "broader"), ("Narrower", "narrower"), ("Related", "related"), ("Class", "classes"), ("Models", "terms"),
                         ("Subclass of", "superclasses"), ("Subclasses", "subclasses"), ("Is a", "types")):
        row(title, [name(k) for k in page.get(field) or [] if isinstance(k, str)])
    if item.kind != "term":
        row("In short", " ".join(s["text"] for s in page.get("summary") or []))
    row("Groups", [g["name"] for g in page.get("memberOf") or []])
    row("Module", page["module"]["title"] if page.get("module") else "")
    row("Steward", page.get("stewards"))
    row("Identifier", f"{item.curie}  {key}")
    row("File", page.get("path") or item.file)
    row("Page", web)
    return 0


# -- set -------------------------------------------------------------------------------------------------


def options_set(sub) -> None:
    from .terms import options_class_statements

    s = sub.add_parser("set", help="change a term: its name, definition, status, broader terms and other fields; or a class or module",
                       description="Changes the term's file as the editor does. Everything you give is changed, or, when one thing can't be, nothing. "
                                   "For a class, the options for a class add rules and other statements, and take nothing away. For other changes to a "
                                   "class, and for a property or individual, use 'termloom edit'. To change an identifier, use 'termloom rename'.")
    s.add_argument("term", metavar="name", help="the term, class or module: its name, identifier, prefix:name or IRI")
    s.add_argument("--name", help="a new name; the old one stays as another name, unless you add --forget-old-name")
    s.add_argument("--forget-old-name", action="store_true", help="with --name: don't keep the old name")
    s.add_argument("--definition", help="one or two sentences: the kind of thing, then what makes it different")
    s.add_argument("--scope-note", help="when to use the term, and when not")
    s.add_argument("--status", choices=STATUSES, help="the term's status")
    s.add_argument("--broader", action="append", metavar="TERM", help="its broader term, in place of the ones it has (repeatable)")
    s.add_argument("--no-broader", action="store_true", help="make it a top term")
    s.add_argument("--replaced-by", action="append", metavar="TERM", help="for a retired term: what to use instead (repeatable)")
    s.add_argument("--add", action="append", nargs=2, metavar=("FIELD", "VALUE"),
                   help=f"add one of a list, such as: --add other-name skid (repeatable). FIELD: {', '.join(LISTS)}")
    s.add_argument("--remove", action="append", nargs=2, metavar=("FIELD", "VALUE"), help="take one out of a list, with the same fields (repeatable)")
    s.add_argument("--lang", default="", help="the language of the texts you give (default: the project's first)")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    options_class_statements(s.add_argument_group("for a class (added to what it says)"))
    m = s.add_argument_group("for a module")
    m.add_argument("--layout", choices=["flat", "by-letter"], help="how its term files are arranged. flat: <module>/<id>.ttl; by-letter: <module>/<letter>/<id>.ttl")
    m.add_argument("--letters", type=int, help="with --layout by-letter: how many letters get a folder, each inside the one before "
                   "(default: as many as needed to keep each folder below GitHub's limit)")
    s.set_defaults(func=cmd_set)


def cmd_set(args) -> int:
    from ...files.names import AuthoringError
    from .. import api

    edits = _edits(args)
    codes = any(map(_is_code, [*(args.add or []), *(args.remove or [])]))
    statements = {"subclass_of": args.subclass_of, "rules": args.rule, "defined_as": args.defined_as, "keys": args.key,
                  "divided_into": args.divided_into, "disjoint_with": args.disjoint_with, "values_under": args.values_under}
    if sum(map(bool, (edits or codes, any(statements.values()), args.layout))) > 1:
        raise AuthoringError("These options belong to different things: a term, a class or a module. Change them one at a time.")
    if args.letters is not None and not args.layout:
        raise AuthoringError("--letters goes with --layout by-letter.")
    if args.layout:
        from .project import set_layout

        return set_layout(args)
    if any(statements.values()):
        return _set_class(args, statements)
    if not edits and not codes:
        raise AuthoringError("Say what to change, such as --status approved or --definition \"…\". 'termloom set --help' lists it all.")
    project = api.load(args.project)
    views = project._read()
    term = _term(project, views, args.term)
    if not term:
        return 2
    edits += _codes(project, views, term, args)
    try:
        made = project.apply([{**e, "term": term} for e in edits])
    except api.ProjectError as exc:
        raise AuthoringError(re.sub(r"^Edit \d+ of \d+: ", "", str(exc))) from exc
    tell(args, iri=term, edits=made)
    done = [e for e in made if e.get("from") != (e["to"] if "to" in e else object())]
    paths = sorted(project._changed())
    if not paths:
        print(f"{args.term} has that already: nothing to change.")
        return 0
    label = {str(k): views.view(k).label for k in views.concepts}

    systems = _systems(project, views) if codes else {}

    def one(v) -> str:
        if isinstance(v, dict):  # a code
            return f"{v['code']} ({systems.get(v['system'], v['system'])})" if v.get("system") else v["code"]
        return label.get(str(v), str(v))

    def said(value) -> str:
        return ", ".join(map(one, value if isinstance(value, list) else [value])) or "(none)"

    print(f"{label[term]}:")
    titles = {f.id: f.one for f in FIELDS}
    for e in done:
        what = {"rename": "name", "setStatus": "status", "move": "broader term"}.get(e["edit"]) or titles.get(e.get("field", ""), "")
        lang = f" ({e['lang']})" if e.get("lang") and e["lang"] != project._loaded.config.default_language else ""
        if e["edit"] in ("addText", "addLink", "removeText", "removeLink"):
            line = f"{'added' if e['edit'].startswith('add') else 'removed'} {what}{lang}: {said(e.get('text', e.get('to')))}"
        elif e.get("from"):
            line = f"{what}{lang}: {said(e['from'])} → {said(e['to'])}"
        else:
            line = f"{what}{lang}: {said(e['to'])}"
        print(fill(line, _width(), initial_indent="  ", subsequent_indent="    ", break_long_words=False, break_on_hyphens=False))
    if args.dry_run:
        print(f"Would change {', '.join(project._loaded.config.rel(p) for p in paths)} (nothing written: --dry-run).")
        return 0
    print(f"Changed {', '.join(project._loaded.config.rel(p) for p in sorted(project.save()))}")
    return 0


def _systems(project, views) -> dict[str, str]:
    """What to call each code system (by IRI): its name, or its identifier when another has that name."""
    from ...model.codes import code_systems

    systems, main = code_systems(views.g, project._loaded.config), project._loaded.config.default_language
    names = [s.name(main, main) for s in systems]
    return {s.iri: n if names.count(n) == 1 else s.id for s, n in zip(systems, names, strict=True)}


def _is_code(pair: list[str]) -> bool:
    return pair[0].lower() == "code"


def _codes(project, views, term: str, args) -> list[dict]:
    """--add code and --remove code as one edit: the codes the term has then. A code is written as in the spreadsheet, ROAD (Transport codes),
    or without its system when the project has only one."""
    from rdflib import URIRef

    from ...files.names import AuthoringError
    from ...model.codes import Code, codes_of

    pairs = [(do, pair[1]) for do, given in (("remove", args.remove), ("add", args.add)) for pair in given or [] if _is_code(pair)]
    if not pairs:
        return []
    title = _systems(project, views)
    systems = list(title)
    base = project._loaded.config.base_iri
    called = {x.casefold(): s for s, name in title.items() for x in (s.removeprefix(base), name)}
    listed = ", ".join(title.values())

    def said(c: Code) -> str:
        return f"{c.code} ({title.get(c.system, c.system)})" if c.system else c.code

    codes = codes_of(views.g, URIRef(term))
    for do, value in pairs:
        text = " ".join(value.split())
        m = re.fullmatch(r"(.+?)\s*\(([^()]*)\)", text)
        system = called.get(m[2].strip().casefold()) if m else None
        code = m[1] if m and system else text
        if not code:
            raise AuthoringError(f"--{do} code needs a code, such as ROAD.")
        if do == "remove":
            found = [c for c in codes if c.code == code and system in (None, c.system)]
            if len(found) != 1:
                have = ", ".join(map(said, codes)) or "none"
                raise AuthoringError(f"{'Say which one' if found else 'There is no code'} '{text}' to remove. Its codes: {have}.")
            codes.remove(found[0])
            continue
        if system is None and len(systems) > 1:
            raise AuthoringError(f"Say which code system '{text}' is in, such as: --add code \"{m[1] if m else text} ({title[systems[0]]})\". "
                                 f"There are: {listed}.")
        if system is None and m and systems:
            raise AuthoringError(f"There is no code system '{m[2].strip()}'. There is: {listed}.")
        new = Code(system if system is not None else systems[0] if systems else "", code)
        other = next((str(c) for c in views.concepts if str(c) != term and new in codes_of(views.g, c)), "")
        if other and new.system:
            raise AuthoringError(f"{views.view(URIRef(other)).label} has the code {said(new)} already. A code means one term.")
        if new not in codes:
            codes.append(new)
    return [{"edit": "setList", "field": "code", "to": [said(c) for c in sorted(codes)]}]


def _set_class(args, statements: dict) -> int:
    from ...model.ontology import add_to_class
    from . import config_of

    cfg = config_of(args)
    path = add_to_class(cfg, args.term, **statements, dry_run=args.dry_run)
    if not path:
        print(f"{args.term} says that already: nothing to change.")
    elif args.dry_run:
        print(f"Would change {cfg.rel(path)} (nothing written: --dry-run).")
    else:
        print(f"Changed {cfg.rel(path)}")
    return 0


def _term(project, views, text: str) -> str:
    """The IRI of the term that `text` means; "" after a message."""
    from ..mcp import Vocabulary

    known = SimpleNamespace(items={**{str(c): views.view(c) for c in views.concepts},
                                   **{str(x): views.onto_view(x) for x in views.classes + views.properties + views.individuals}})
    key, _ = pick(known, text, "term")
    if key:
        return key
    if other := pick(known, text)[0]:
        item = known.items[other]
        print(f"'{text}' is {'an' if kind_of(item) == 'individual' else 'a'} {kind_of(item)}, and 'set' changes terms only. "
              f"Use: termloom edit {re.split('[:/]', item.curie)[-1]}", file=sys.stderr)
        return ""
    vocab = Vocabulary.load(project._loaded.config)  # for what looks like it
    try:
        return _which(vocab, text, "term")
    finally:
        vocab.close()


def _edits(args) -> list[dict]:
    """The options as named edits (editor/edits.js), without the term."""
    from ...files.names import AuthoringError

    lang = {"lang": args.lang} if args.lang else {}
    out: list[dict] = []
    if args.name is not None:
        out.append({"edit": "rename", "to": args.name, **lang, **({"keepOldName": False} if args.forget_old_name else {})})
    for field, value in (("definition", args.definition), ("scopeNote", args.scope_note)):
        if value is not None:
            out.append({"edit": "setText", "field": field, "to": value, **lang})
    if args.broader and args.no_broader:
        raise AuthoringError("Give --broader or --no-broader, not both.")
    if args.broader or args.no_broader:
        out.append({"edit": "move", "to": args.broader or []})
    for do, pairs in (("remove", args.remove), ("add", args.add)):
        for name, value in pairs or []:
            field = LISTS.get(name.lower())
            if not field:
                raise AuthoringError(f"--{do} doesn't take '{name}'. It takes: {', '.join(LISTS)}.")
            if field == "code":
                continue  # needs the project: _codes
            if field == "related":
                out.append({"edit": f"{do}Link", "field": field, "to": value})
            else:
                out.append({"edit": f"{do}Text", "field": field, "text": value, **({} if field in ("expert", "source", "quotedFrom") else lang)})
    if args.replaced_by:
        out.append({"edit": "setList", "field": "replacement", "to": args.replaced_by})
    if args.status:
        out.append({"edit": "setStatus", "to": args.status})
    return out
