"""Rename, join and remove modules (`termloom refactor module`, `join` and `remove`, and the editor's page Reorganise).

A module is a folder, an entry in ontology.yaml and a web address (its skos:ConceptScheme), and much is named after it: its
questions, its answers to the guide, its articles, the records of AI drafts, and the saved views, review campaigns and patterns
that choose it. All of that changes together. No term or class gets another identifier.

Joining is renaming to a module that is there already: what both have is put together, and `notes` says what a person should look at.
After a release that has the module's address, it stays (files/released.py)."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from dataclasses import dataclass, field, replace

import yaml
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import SKOS

from ..files.config import CONFIG_FILE, Config, ConfigError, Module, load_config
from ..files.namespaces import CMNS_AV
from ..model.guidefile import GUIDE_DIR
from ..model.provenance import PROV_DIR
from .address import project_files
from .authoring import module_id_problem

USAGE_NOTE = CMNS_AV.usageNote
#: These say how things were called then: a changelog, and a data project's copy of what a release said.
_HISTORY = ("CHANGELOG.md", ".digest.json")


class ModuleError(Exception):
    """Why the module can't change, in words."""


@dataclass
class ModuleChange:
    module: str  # the module's identifier afterwards; "" when it goes
    changes: dict[str, bytes | None] = field(default_factory=dict)  # path -> new content, or None: the file goes
    notes: list[str] = field(default_factory=list)  # what a person should look at, in sentences
    elsewhere: list[str] = field(default_factory=list)  # what has to be done in other places


# -- may it? ------------------------------------------------------------------------------------------


def refusal(config: Config, module: Module) -> str:
    """Why the module's web address is permanent, or "" while it can still change or go."""
    from ..files.released import released

    known = released(config)
    if known == []:
        return ""
    address = config.scheme_iri(module.id)
    if known is None:
        return (f"The vocabulary was in use already, or it isn't known here what its releases had, so others may use the address of {module.title}, {address}. "
                "It is permanent.")
    if address in known or module.iri:  # an address of its own may be outside the vocabulary's, where `released` doesn't look
        return f"{module.title} was in a release, so others may use its address, {address}. It is permanent."
    return ""


# -- ontology.yaml, with its comments ------------------------------------------------------------------


def _entry(text: str, module_id: str):
    """The entry of a module in ontology.yaml as YAML nodes: (the list, the entry, {key: (key node, value node)})."""
    root = yaml.compose(text)
    for key, modules in root.value if isinstance(root, yaml.MappingNode) else []:
        if key.value == "modules" and isinstance(modules, yaml.SequenceNode):
            for entry in modules.value:
                fields = {k.value: (k, v) for k, v in entry.value} if isinstance(entry, yaml.MappingNode) else {}
                if "id" in fields and fields["id"][1].value == module_id and not entry.flow_style and not modules.flow_style:
                    return modules, entry, fields
    raise ModuleError(f"termloom can't find the module '{module_id}' in {CONFIG_FILE} as it usually writes it: a list with each setting on a line of its own. "
                      "Write it that way, then try again.")


def _scalar(value: str, style: str | None = None) -> str:
    if style == "'" and "'" not in value:
        return f"'{value}'"
    if style:
        return json.dumps(value, ensure_ascii=False)
    return value if re.fullmatch(r"[A-Za-z][\w./ -]*\w", value) and yaml.safe_load(value) == value else json.dumps(value, ensure_ascii=False)


def _set(text: str, module_id: str, key: str, value: str) -> str:
    _, entry, fields = _entry(text, module_id)
    if key in fields:
        node = fields[key][1]
        return text[:node.start_mark.index] + _scalar(value, node.style) + text[node.end_mark.index:]
    lines = text.split("\n")
    lines.insert(fields["id"][1].end_mark.line + 1, " " * entry.start_mark.column + f"{key}: {_scalar(value)}")
    return "\n".join(lines)


def _without(text: str, module_id: str) -> str:
    modules, entry, fields = _entry(text, module_id)
    ends = [v.end_mark for _, v in fields.values()]
    last = max(m.line if m.column == 0 else m.line + 1 for m in ends)  # a text of several lines ends where the next line starts
    lines = text.split("\n")
    del lines[entry.start_mark.line:last]
    if len(modules.value) == 1:
        at = next(i for i, line in enumerate(lines) if re.match(r"modules:", line))
        lines[at] = re.sub(r"^modules:", "modules: []", lines[at])
    return "\n".join(lines)


def _settings(config: Config, text: str, expected: list[str]) -> Config:
    try:
        new = load_config(config.root, text)
    except ConfigError as e:
        raise ModuleError(f"{CONFIG_FILE} can't be changed: {e}") from e
    if [m.id for m in new.modules] != expected:
        raise ModuleError(f"termloom can't change {CONFIG_FILE} as it is written. Write each setting of a module on a line of its own, then try again.")
    return new


# -- the files ----------------------------------------------------------------------------------------


def _places(config: Config, old: Module, new: Module) -> Callable[[str], str]:
    """Where a file of module `old` belongs when the module is `new`; any other file stays."""
    folder, articles = old.path.strip("/") + "/", f"{config.articles_path}/" if config.articles_path else ""
    named = {**{f"questions/{old.id}.{x}": f"questions/{new.id}.{x}" for x in ("yaml", "yml")}, f"{GUIDE_DIR}/{old.id}.json": f"{GUIDE_DIR}/{new.id}.json"}

    def place(name: str) -> str:
        if name in named:
            return named[name]
        if name.startswith(folder):
            rel = name[len(folder):]
            stem = rel.rsplit("/", 1)[-1].removesuffix(".ttl")
            if not rel.startswith("_") and name == old.term_file(stem):
                return new.term_file(stem)
            return f"{new.path.strip('/')}/{rel}"
        if articles and name.startswith(f"{articles}{old.id}/"):
            return f"{articles}{new.id}/{name[len(articles) + len(old.id) + 1:]}"
        if name.startswith(f"{PROV_DIR}/") and name.endswith(".yaml"):  # each beside the file it is about
            return f"{PROV_DIR}/{place(name[len(PROV_DIR) + 1:-5] + '.ttl')[:-4]}.yaml"
        return name

    return place


def _names(config: Config, old: Module, new: Module) -> Callable[[str, str], str]:
    """A file's text with what it says of module `old` said of `new`: its address, its folders, and its identifier where a view, a
    review campaign, a pattern or an article names it."""
    from ..files.released import _PREFIX
    from ..model.articles import rename_forms, rename_in
    from .rename import _in_text

    here, there = config.scheme_iri(old.id), new.iri or config.base_iri + new.id
    folders = {old.path.strip("/"): new.path.strip("/"), f"questions/{old.id}.yaml": f"questions/{new.id}.yaml", f"{GUIDE_DIR}/{old.id}.json": f"{GUIDE_DIR}/{new.id}.json",
               **({f"{config.articles_path}/{old.id}": f"{config.articles_path}/{new.id}"} if config.articles_path else {})}
    path = re.compile(r"(?<![\w.-])(" + "|".join(re.escape(a) for a in sorted(folders, key=len, reverse=True)) + r")(?![\w-]|\.\w)")
    forms = rename_forms(config, here, there) if here != there else {}  # an article may be about a module
    chosen = re.compile(r"(?m)^(\s*module:\s*)([\"']?)" + re.escape(old.id) + r"\2(?=\s*(?:#.*)?$)")
    link = re.compile(r"(\]\((?:\.\.?/)*|\[\[|(?m:^)translates:\s*[\"']?(?:\[\[)?)" + re.escape(old.id) + "/")

    def swap(name: str, text: str) -> str:
        if here != there:
            text = _in_text(text, here, there, {**config.all_prefixes(), **dict(_PREFIX.findall(text))})
        if name.endswith(".ttl"):
            return text
        text = path.sub(lambda m: folders[m[1]], text)
        if name.startswith("views/") and name.endswith(".json"):
            return _view(text, old.id, new.id)
        if name.startswith(("reviews/", "patterns/")):
            return chosen.sub(lambda m: m[1] + _scalar(new.id), text)
        if config.articles_path and name.startswith(f"{config.articles_path}/"):
            return rename_in(link.sub(lambda m: f"{m[1]}{new.id}/", text), forms)
        return text

    return swap


def _view(text: str, old: str, new: str) -> str:
    try:
        view = json.loads(text)
        chosen = view["filters"]["module"]
    except (ValueError, KeyError, TypeError):  # a picture, or a view that termloom check reports
        return text
    if not isinstance(chosen, list) or old not in chosen:
        return text
    view["filters"]["module"] = list(dict.fromkeys(new if m == old else m for m in chosen))
    return json.dumps(view, ensure_ascii=False, indent=2) + "\n"


def _rehome(config: Config, new_config: Config, old: Module, new: Module, out: ModuleChange) -> None:
    """Put in `out` every file that changes when module `old` is `new`, which may be there already."""
    from ..files.external import files as external_files
    from ..files.fmt import format_text
    from .routing import CODEOWNERS, by_hand, codeowners

    place, swap, outside = _places(config, old, new), _names(config, old, new), set(external_files(config))
    clashes = []
    names = [n for n in project_files(config) if n != CONFIG_FILE and (config.root / n).is_file() and not (config.root / n).is_symlink()
             and (config.root / n).resolve() not in outside]
    coming: dict[str, tuple[str, bytes]] = {}
    for name in names:
        before = after = (config.root / name).read_bytes()
        target = place(name)
        try:
            text = before.decode("utf-8")
        except UnicodeDecodeError:  # a picture
            text = None
        if text is not None and not name.endswith(_HISTORY):
            changed = swap(name, text)
            if changed != text and name.endswith(".ttl"):  # its order may follow the address
                try:
                    changed = format_text(new_config, changed) if format_text(config, text) == text else changed
                except Exception:  # noqa: BLE001 (termloom check reports files it can't read)
                    pass
            after = changed.encode("utf-8")
        if target != name:
            out.changes[name] = None
            coming[target] = (name, after)
        elif after != before:
            out.changes[name] = after
    for target, (name, data) in coming.items():
        there = config.root / target
        if target in names or there.exists():
            both = _both(new_config, new, target, out.changes.get(target) or there.read_bytes(), data, out.notes)
            if both is None:
                clashes.append(f"{name} and {target}")
                continue
            data = both
        out.changes[target] = data
    if clashes:
        raise ModuleError(f"{new.title} has a file of the same name already: {'; '.join(clashes[:5])}{' and others' if len(clashes) > 5 else ''}. Rename one of the two first.")
    owners = config.root / CODEOWNERS
    if owners.is_file() and not by_hand(text := owners.read_text(encoding="utf-8")) and any(m.steward for m in new_config.modules):
        want = codeowners(new_config, text)
        out.changes.pop(CODEOWNERS, None)
        if want != text:
            out.changes[CODEOWNERS] = want.encode("utf-8")
    if config.github.enabled and old.id != new.id:
        there = any(m.id == new.id for m in config.modules)
        out.elsewhere.append(f"Feedback on GitHub about the module has the label module:{old.id}. " +
                             (f"Give open issues module:{new.id} instead." if there else f"Run 'termloom github setup' for the label module:{new.id}, and give open issues that one."))


# -- what two modules both have ------------------------------------------------------------------------


def _both(config: Config, into: Module, name: str, there: bytes, coming: bytes, notes: list[str]) -> bytes | None:
    """One file for two with the same place, the one that is there first; None when a person has to choose."""
    a, b = there.decode("utf-8", errors="replace"), coming.decode("utf-8", errors="replace")
    folder = into.path.strip("/") + "/"
    if name.startswith(folder + "_") and name.endswith(".ttl"):
        rest = name[len(folder):]
        return _both_graphs(config, into, a, b, rest == "_scheme.ttl", notes).encode("utf-8") if "/" not in rest else None
    if name == f"questions/{into.id}.yaml":
        try:
            first, second = yaml.safe_load(a) or [], yaml.safe_load(b) or []
            if not isinstance(first, list) or not isinstance(second, list):
                return None
            text = a.rstrip("\n") + "\n\n" + b if first and second else b if second else a
            if yaml.safe_load(text) != [*first, *second]:
                raise ValueError
        except (yaml.YAMLError, ValueError, TypeError):
            return None
        return text.encode("utf-8")
    if name == f"{GUIDE_DIR}/{into.id}.json":
        from ..model.guidefile import GuideFileError, check, dumps

        try:
            one, two = check(a), check(b)
        except GuideFileError:
            return None
        for key, answers in two.items():
            said = [x["about"] for x in one.get(key, [])]
            one[key] = [*one.get(key, []), *(x for x in answers if x["about"] not in said)]
        return dumps(one).encode("utf-8")
    return None


def _both_graphs(config: Config, into: Module, a: str, b: str, scheme_file: bool, notes: list[str]) -> str:
    """Two of a module's own files together: its code systems, and what is always true of its classes. In _scheme.ttl the name and description
    of the module that stays count, and the guidance of both, heading by heading."""
    from ..files.fmt import prefixes_for
    from ..files.turtle import parse_turtle, serialize

    one, two = parse_turtle(a), parse_turtle(b)
    scheme = URIRef(config.scheme_iri(into.id))
    if scheme_file:
        for lang in sorted({t.language or "" for t in two.objects(scheme, USAGE_NOTE) if isinstance(t, Literal)}):
            mine = [t for t in one.objects(scheme, USAGE_NOTE) if isinstance(t, Literal) and (t.language or "") == lang]
            theirs = [str(t) for t in two.objects(scheme, USAGE_NOTE) if isinstance(t, Literal) and (t.language or "") == lang]
            for t in mine:
                one.remove((scheme, USAGE_NOTE, t))
            one.add((scheme, USAGE_NOTE, Literal(guidance(*(str(t) for t in mine), *theirs), lang=lang or None)))
            if mine:
                notes.append(f"{into.title} has the guidance of both modules now. Read it, and take out what it says twice or no longer fits.")
        for s, p, o in list(two):
            if s == scheme and p != SKOS.hasTopConcept:
                two.remove((s, p, o))
    both = Graph()
    for g in (one, two):
        for t in g:
            both.add(t)
        for prefix, ns in g.namespaces():
            both.bind(prefix, ns)
    return serialize(both, prefixes_for(config, both), config.languages)


def guidance(*texts: str) -> str:
    """Module guidances as one: what stands under the same heading goes together, in the order of the first, and what has no heading comes first."""
    parts: dict[str, list[str]] = {"": []}
    for text in texts:
        for head, body in re.findall(r"(?ms)^(## [^\n]*|)\n?(.*?)(?=^## |\Z)", text.strip() + "\n"):
            if head or body.strip():
                said = parts.setdefault(head.strip(), [])
                if body.strip() and body.strip() not in said:
                    said.append(body.strip())
    return "\n\n".join("\n".join([*([head] if head else []), *said]) for head, said in parts.items() if head or said)


# -- the three actions ----------------------------------------------------------------------------------


def _module(config: Config, module_id: str) -> Module:
    try:
        return config.module(module_id)
    except ConfigError as e:
        raise ModuleError(str(e)) from e


def rename_module(config: Config, module_id: str, to: str = "", title: str = "") -> ModuleChange:
    """What another identifier `to`, or another name `title`, changes. The name can always change. Nothing is written."""
    old = _module(config, module_id)
    to, title = to.strip() or old.id, " ".join(title.split()) or old.title
    if (to, title) == (old.id, old.title):
        raise ModuleError("The module is called that already." if to == old.id else "Nothing would change.")
    if to != old.id:
        if why := refusal(config, old):
            raise ModuleError(f"{why} You can still change its name, the title.")
        if to.lower() == old.id.lower():
            raise ModuleError("Only upper/lower case would change, and on Windows and macOS that would be the same folder. Choose another identifier.")
        if why := module_id_problem(config, to):
            raise ModuleError(why)
    before = (config.root / CONFIG_FILE).read_text(encoding="utf-8")
    after = before if title == old.title else _set(before, old.id, "title", title)
    folder = old.path.strip("/")
    path = f"{folder[:-len(old.id)]}{to}" if folder.split("/")[-1] == old.id else folder
    if to != old.id:
        if path != folder:
            if any(p.is_file() for p in (config.root / path).rglob("*")):
                raise ModuleError(f"There is already a folder {path}. Choose another identifier, or remove that folder first.")
            after = _set(after, old.id, "path", path)
        after = _set(after, old.id, "id", to)
    settings = _settings(config, after, [to if m.id == old.id else m.id for m in config.modules])
    out = ModuleChange(to, {CONFIG_FILE: after.encode("utf-8")})
    if to != old.id:
        _rehome(config, settings, old, settings.module(to), out)
    if title != old.title:
        name = f"{path}/_scheme.ttl"
        data = out.changes.get(name) or ((config.root / name).read_bytes() if (config.root / name).is_file() else b"")
        out.changes[name] = _retitled(settings, to, data.decode("utf-8"), old.title, title).encode("utf-8")
    return out


def _retitled(config: Config, module_id: str, text: str, old: str, new: str) -> str:
    from ..files.fmt import prefixes_for
    from ..files.turtle import parse_turtle, serialize

    g = parse_turtle(text)
    scheme, lang = URIRef(config.scheme_iri(module_id)), config.default_language
    for t in list(g.objects(scheme, SKOS.prefLabel)):
        if isinstance(t, Literal) and (t.language or "") == lang:
            g.remove((scheme, SKOS.prefLabel, t))
    g.add((scheme, SKOS.prefLabel, Literal(new, lang=lang)))
    return serialize(g, prefixes_for(config, g), config.languages)


def join_modules(config: Config, module_id: str, into_id: str) -> ModuleChange:
    """What changes when everything of one module goes to another, and the module itself goes. Nothing is written."""
    old, into = _module(config, module_id), _module(config, into_id)
    if old.id == into.id:
        raise ModuleError("Choose two different modules.")
    if why := refusal(config, old):
        raise ModuleError(f"{why} You can still move its terms and classes to {into.title}: termloom refactor move.")
    after = _without((config.root / CONFIG_FILE).read_text(encoding="utf-8"), old.id)
    aim = _aim(config, old)
    grows = aim == "ontology" and into.aim == "vocabulary"
    if grows:
        after = _set(after, into.id, "aim", "ontology")
    settings = _settings(config, after, [m.id for m in config.modules if m.id != old.id])
    out = ModuleChange(into.id, {CONFIG_FILE: after.encode("utf-8")})
    _rehome(config, settings, old, settings.module(into.id), out)
    if grows:
        out.notes.append(f"{into.title} gets the aim 'ontology', as {old.title} has classes, questions or that aim.")
    if old.description:
        out.notes.append(f"The description of {old.title} isn't kept: \"{old.description}\" Add to that of {into.title} what is missing there.")
    if old.steward and old.steward != into.steward:
        out.notes.append(f"{old.steward} looks after {old.title}. From now on that is {into.steward or 'nobody: ' + into.title + ' has no steward'}.")
    if same := _same_names(config, old, into):
        out.notes.append(f"Both modules have a term called {', '.join(same[:8])}{' and others' if len(same) > 8 else ''}. Merge those afterwards, or give one another name.")
    return out


def _aim(config: Config, module: Module) -> str:
    """The module's aim, worked out as far as the files tell."""
    from ..files.questions import modules_with_questions

    own = config.root / module.path
    return module.aim or ("ontology" if module.id in modules_with_questions(config) or any((own / "_ontology").glob("*.ttl")) else "")


def _same_names(config: Config, one: Module, other: Module) -> list[str]:
    """The names, in the main language, that a term of each of two modules has."""
    from ..files.project import is_tombstone, load_project

    data = load_project(config).data

    def names(m: Module) -> dict[str, str]:
        return {str(t).strip().lower(): str(t) for c in data.subjects(SKOS.inScheme, URIRef(config.scheme_iri(m.id))) if not is_tombstone(data, c)
                for t in data.objects(c, SKOS.prefLabel) if isinstance(t, Literal) and (t.language or config.default_language) == config.default_language}

    mine, theirs = names(one), names(other)
    return sorted(mine[n] for n in mine.keys() & theirs.keys())


def remove_module(config: Config, module_id: str) -> ModuleChange:
    """What changes when an empty module goes. ModuleError says what is still in it, or names it. Nothing is written."""
    from ..files.questions import load_questions, load_tests
    from ..files.turtle import parse_turtle

    old = _module(config, module_id)
    if why := refusal(config, old):
        raise ModuleError(why)
    folder, scheme = old.path.strip("/") + "/", URIRef(config.scheme_iri(old.id))
    mine = [n for n in project_files(config) if (config.root / n).is_file() and _places(config, old, replace(old, id=f"{old.id}-", path=f"{old.path}-"))(n) != n]
    text = (config.root / folder / "_scheme.ttl").read_text(encoding="utf-8") if (config.root / folder / "_scheme.ttl").is_file() else ""
    has = {"terms, classes or groups": [n for n in mine if n.startswith(folder) and n != f"{folder}_scheme.ttl"],
           "articles": [n for n in mine if config.articles_path and n.startswith(f"{config.articles_path}/")],
           "questions": [q for q in (*load_questions(config)[0], *load_tests(config)) if (q["module"] if isinstance(q, dict) else q.module) == old.id],
           "code systems": {s for s in parse_turtle(text).subjects() if isinstance(s, URIRef) and s != scheme} if text else []}
    if full := [what for what, things in has.items() if things]:
        raise ModuleError(f"{old.title} isn't empty: it has {' and '.join(full)}. Move them to another module first, or join the modules: then everything goes along.")
    swap = _names(config, old, replace(old, id=f"{old.id}-"))
    users = []
    for name in project_files(config):
        path = config.root / name
        if name not in mine and name.startswith(("views/", "reviews/", "patterns/")) and path.is_file():
            text = path.read_text(encoding="utf-8", errors="replace")
            if swap(name, text) != text:
                users.append(name)
    if users:
        raise ModuleError(f"{', '.join(users)} still choose{'s' if len(users) == 1 else ''} {old.title}. Change or remove {'it' if len(users) == 1 else 'them'} first.")
    after = _without((config.root / CONFIG_FILE).read_text(encoding="utf-8"), old.id)
    settings = _settings(config, after, [m.id for m in config.modules if m.id != old.id])
    out = ModuleChange("", {CONFIG_FILE: after.encode("utf-8"), **dict.fromkeys(mine)})
    from .routing import CODEOWNERS, by_hand, codeowners

    owners = config.root / CODEOWNERS
    if owners.is_file() and not by_hand(text := owners.read_text(encoding="utf-8")) and (want := codeowners(settings, text)) != text:
        out.changes[CODEOWNERS] = want.encode("utf-8")
    return out


def write(config: Config, found: ModuleChange) -> None:
    """Write it: all files, or none when one can't be written. Folders that are left empty go."""
    before = {n: (config.root / n).read_bytes() if (config.root / n).is_file() else None for n in found.changes}

    def put(files: dict[str, bytes | None]) -> None:
        for name, data in files.items():
            if data is not None:
                (config.root / name).parent.mkdir(parents=True, exist_ok=True)
                (config.root / name).write_bytes(data)
        for name, data in files.items():
            if data is None:
                (config.root / name).unlink(missing_ok=True)

    try:
        put(found.changes)
    except OSError:
        put(before)
        raise
    root = config.root.resolve()
    for name in (n for n, data in found.changes.items() if data is None):
        folder = (root / name).parent
        while folder != root and folder.parent != root and folder.is_dir() and not any(p.is_file() for p in folder.rglob("*")):
            for inside in sorted((p for p in folder.rglob("*") if p.is_dir()), reverse=True):
                inside.rmdir()
            folder.rmdir()
            folder = folder.parent
