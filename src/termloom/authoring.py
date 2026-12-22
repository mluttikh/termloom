"""Creating content: modules, concepts and spreadsheet (CSV) imports.

Every term lives in its own file (``<module path>/<id>.ttl``) so that many people
can work in parallel without merge conflicts. Only ``skos:broader`` is stored;
``skos:narrower`` and ``skos:hasTopConcept`` are derived when publishing, so adding
a term never touches another term's file.
"""

from __future__ import annotations

import csv
import json
import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

from rdflib import Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, OWL, RDF, RDFS, SKOS, XSD

from .config import ID_PATTERN, RESERVED_PREFIX, Config, ConfigError, Module, reserved_id, reserved_name
from .namespaces import ADMS, CMNS_AV, STATUSES
from .project import iter_ttl_files, label_of
from .turtle import parse_turtle, serialize

SCHEME_FILE = "_scheme.ttl"
_SPLIT = re.compile(r"\s*[;|]\s*")


class AuthoringError(Exception):
    pass


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-").lower()
    return text or "term"


def _write(config: Config, graph: Graph, path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(serialize(graph, config.all_prefixes(), config.languages), encoding="utf-8")
    return path


def scheme_path(config: Config, module: Module) -> Path:
    return config.root / module.path / SCHEME_FILE


def ensure_module(config: Config, module: Module) -> Path:
    """Create the concept-scheme file for a module if it does not exist."""
    path = scheme_path(config, module)
    if path.exists():
        return path
    g = Graph()
    s = URIRef(config.scheme_iri(module.id))
    g.add((s, RDF.type, SKOS.ConceptScheme))
    g.add((s, SKOS.prefLabel, Literal(module.title, lang=config.default_language)))
    if module.description:
        g.add((s, SKOS.definition, Literal(module.description, lang=config.default_language)))
    return _write(config, g, path)


@dataclass
class ConceptSpec:
    label: str
    module: str
    id: str = ""
    definition: str = ""
    broader: list[str] = field(default_factory=list)  # ids or labels
    related: list[str] = field(default_factory=list)
    synonyms: list[str] = field(default_factory=list)
    search_names: list[str] = field(default_factory=list)  # skos:hiddenLabel: searched, never shown
    status: str = "draft"
    example: str = ""  # one example (a proposal or suggestion has one); `examples` for several
    examples: list[str] = field(default_factory=list)  # one text each (skos:example)
    scope_note: str = ""
    usage_rules: list[str] = field(default_factory=list)  # one text each (cmns-av:usageNote)
    see_also: list[str] = field(default_factory=list)
    sources: list[str] = field(default_factory=list)  # dcterms:source: a web address is a link, else a text
    replaced_by: str | list[str] = ""  # one term, or several (a term split in parts)
    translations: dict[str, dict] = field(default_factory=dict)  # lang -> {label, definition, synonyms, search_names}


class _Resolver:
    """Resolve a reference (id, prefixed name, IRI or label) to a concept IRI."""

    def __init__(self, config: Config):
        self.config = config
        self.by_id: dict[str, URIRef] = {}
        self.by_label: dict[str, URIRef] = {}
        self.where: dict[str, Path] = {}  # id -> the file that describes the term (any file, not only its own)
        self.files: dict[Path, set[str]] = {}  # file -> ids of the terms in it
        from .external import files as external_files

        external = set(external_files(config))
        for path in iter_ttl_files(config.root):
            if path.resolve() in external:  # other vocabularies' terms aren't ours to refer to by name
                continue
            try:
                g = parse_turtle(path.read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001 (a file that can't be read: validate reports it)
                continue
            for c in g.subjects(RDF.type, SKOS.Concept):
                if not isinstance(c, URIRef):
                    continue
                self.register(c, label_of(g, c, config.default_language))
                cid = str(c)[len(config.base_iri):] if str(c).startswith(config.base_iri) else ""
                if cid:
                    self.where.setdefault(cid, path)
                    self.files.setdefault(path.resolve(), set()).add(cid)

    def register(self, iri: URIRef, label: str) -> None:
        s = str(iri)
        if s.startswith(self.config.base_iri):
            self.by_id[s[len(self.config.base_iri):]] = iri
        self.by_label.setdefault(label.strip().lower(), iri)

    def resolve(self, ref: str) -> URIRef:
        ref = ref.strip()
        if ref.startswith(("http://", "https://")):
            return URIRef(ref)
        if ref.startswith(self.config.prefix + ":"):
            ref = ref[len(self.config.prefix) + 1:]
        if ref in self.by_id:
            return self.by_id[ref]
        if ref.lower() in self.by_label:
            return self.by_label[ref.lower()]
        if slugify(ref) in self.by_id:
            return self.by_id[slugify(ref)]
        raise AuthoringError(f"Cannot find a term called '{ref}'.")


def build_concept(config: Config, spec: ConceptSpec, resolver: _Resolver) -> tuple[URIRef, Graph]:
    module = config.module(spec.module)
    cid = spec.id or slugify(spec.label)
    c = URIRef(config.concept_iri(cid))
    lang = config.default_language
    g = Graph()
    g.add((c, RDF.type, SKOS.Concept))
    g.add((c, SKOS.prefLabel, Literal(spec.label.strip(), lang=lang)))
    if spec.definition:
        g.add((c, SKOS.definition, Literal(spec.definition.strip(), lang=lang)))
    for syn in spec.synonyms:
        g.add((c, SKOS.altLabel, Literal(syn, lang=lang)))
    for name in spec.search_names:
        g.add((c, SKOS.hiddenLabel, Literal(name, lang=lang)))
    for text in dict.fromkeys(x.strip() for x in [spec.example, *spec.examples] if x.strip()):
        g.add((c, SKOS.example, Literal(text, lang=lang)))
    if spec.scope_note:
        g.add((c, SKOS.scopeNote, Literal(spec.scope_note.strip(), lang=lang)))
    for rule in spec.usage_rules:
        if rule.strip():
            g.add((c, CMNS_AV.usageNote, Literal(rule.strip(), lang=lang)))
    for other_lang, values in spec.translations.items():
        if values.get("label"):
            g.add((c, SKOS.prefLabel, Literal(str(values["label"]).strip(), lang=other_lang)))
        if values.get("definition"):
            g.add((c, SKOS.definition, Literal(str(values["definition"]).strip(), lang=other_lang)))
        if values.get("scope_note"):
            g.add((c, SKOS.scopeNote, Literal(str(values["scope_note"]).strip(), lang=other_lang)))
        for syn in values.get("synonyms") or []:
            g.add((c, SKOS.altLabel, Literal(syn, lang=other_lang)))
        for name in values.get("search_names") or []:
            g.add((c, SKOS.hiddenLabel, Literal(name, lang=other_lang)))
    scheme = URIRef(config.scheme_iri(module.id))
    g.add((c, SKOS.inScheme, scheme))
    for ref in spec.broader:
        g.add((c, SKOS.broader, resolver.resolve(ref)))
    if not spec.broader:
        g.add((c, SKOS.topConceptOf, scheme))
    for ref in spec.related:
        g.add((c, SKOS.related, resolver.resolve(ref)))
    for url in spec.see_also:
        g.add((c, RDFS.seeAlso, URIRef(url)))
    for x in spec.sources:
        g.add((c, DCTERMS.source, URIRef(x) if re.fullmatch(r"https?://\S+", x) else Literal(x)))
    status = spec.status.strip().lower() or "draft"
    if status not in STATUSES:
        raise AuthoringError(f"Unknown status '{spec.status}'. Use one of: {', '.join(STATUSES)}.")
    g.add((c, ADMS.status, STATUSES[status]))
    if status == "deprecated":
        g.add((c, OWL.deprecated, Literal(True, datatype=XSD.boolean)))
    for ref in [spec.replaced_by] if isinstance(spec.replaced_by, str) else spec.replaced_by:
        if ref:
            g.add((c, DCTERMS.isReplacedBy, resolver.resolve(ref)))
    return c, g


def _case_clash(cid: str, existing) -> str:
    """An existing id that differs from `cid` only in upper/lower case, or ""."""
    for other in existing:
        if other != cid and other.casefold() == cid.casefold():
            return other
    return ""


CASE_HINT = ("Identifiers that differ only in upper/lower case are not allowed: on Windows and macOS their "
             "files would be the same file.")


def concept_path(config: Config, module: Module, cid: str) -> Path:
    return config.root / module.term_file(cid)


def _target_problem(config: Config, resolver: _Resolver, cid: str, path: Path, overwrite: bool) -> str:
    """Why the term `cid` can't be written to `path`, its own file; "" if it can. Terms may also be
    described in hand-written files with several terms; those are never overwritten."""
    if reserved_id(cid):
        return (f"The identifier '{cid}' starts with '{RESERVED_PREFIX}', which is reserved for module files "
                "such as _scheme.ttl. Choose another identifier.")
    if not ID_PATTERN.fullmatch(cid):
        return (f"The identifier '{cid}' may only contain letters, digits, dashes, dots and underscores, "
                "and must start with a letter or digit.")
    rel = lambda p: p.relative_to(config.root).as_posix()  # noqa: E731
    found = resolver.where.get(cid)
    if found is not None and found.resolve() != path.resolve():
        return (f"The term '{cid}' already exists, in {rel(found)}. Change it there, or run 'termloom tidy' to "
                "give every term its own file.")
    others = resolver.files.get(path.resolve(), set()) - {cid}
    if path.exists() and (others or found is None):
        return (f"{rel(path)} already exists and holds {'other terms' if others else 'something else'}. "
                "Run 'termloom tidy' first, or choose another identifier.")
    if found is not None and not overwrite:
        return f"A term with id '{cid}' already exists: {rel(path)}"
    return ""


def add_concept(config: Config, spec: ConceptSpec, overwrite: bool = False) -> Path:
    module = config.module(spec.module)
    ensure_module(config, module)
    resolver = _Resolver(config)
    cid = spec.id or slugify(spec.label)
    clash = _case_clash(cid, resolver.by_id)
    if clash:
        raise AuthoringError(f"There is already a term '{clash}'. {CASE_HINT}")
    path = concept_path(config, module, cid)
    problem = _target_problem(config, resolver, cid, path, overwrite)
    if problem:
        raise AuthoringError(problem)
    _, g = build_concept(config, spec, resolver)
    return _write(config, g, path)


# -- CSV import -------------------------------------------------------------------
def _split(value: str | None) -> list[str]:
    return [v for v in _SPLIT.split(value or "") if v]


def read_csv_specs(config: Config, csv_path: Path, default_module: str | None) -> list[ConceptSpec]:
    from .spreadsheet import plain_cell

    with csv_path.open(newline="", encoding="utf-8-sig") as fh:
        rows = list(csv.DictReader(fh))
    specs = []
    for n, raw in enumerate(rows, start=2):
        row = {(k or "").strip().lower(): plain_cell((v or "").strip()) for k, v in raw.items()}
        label = row.get("label") or row.get("preflabel") or row.get("name") or ""
        if not label:
            continue
        module = row.get("module") or default_module
        if not module:
            raise AuthoringError(f"Row {n}: no module given (add a 'module' column or pass --module).")
        translations: dict[str, dict] = {}
        for key, value in row.items():
            if "@" in key and value:
                field_name, lang = key.split("@", 1)
                entry = translations.setdefault(lang, {})
                if field_name in ("label", "preflabel", "name"):
                    entry["label"] = value
                elif field_name == "definition":
                    entry["definition"] = value
                elif field_name in ("synonyms", "altlabel"):
                    entry["synonyms"] = _split(value)
                elif field_name in ("search_names", "hiddenlabel"):
                    entry["search_names"] = _split(value)
        specs.append(
            ConceptSpec(
                label=label,
                module=module,
                id=row.get("id", ""),
                definition=row.get("definition", ""),
                broader=_split(row.get("broader")),
                related=_split(row.get("related")),
                synonyms=_split(row.get("synonyms") or row.get("altlabel")),
                search_names=_split(row.get("search_names") or row.get("hiddenlabel")),
                status=row.get("status") or "draft",
                examples=[x.strip() for x in (row.get("examples") or row.get("example") or "").splitlines() if x.strip()],
                scope_note=row.get("scope_note") or row.get("scopenote", ""),
                usage_rules=[x.strip() for x in (row.get("usage_rules") or row.get("usage") or "").splitlines() if x.strip()],
                see_also=_split(row.get("see_also") or row.get("seealso")),
                replaced_by=row.get("replaced_by", ""),
                translations={k: v for k, v in translations.items() if k != config.default_language},
            )
        )
    return specs


def import_csv(config: Config, csv_path: Path, default_module: str | None = None, overwrite: bool = False) -> list[Path]:
    specs = read_csv_specs(config, csv_path, default_module)
    resolver = _Resolver(config)
    # Check every id before writing anything.
    clashes: list[str] = []
    seen: set[str] = set(resolver.by_id)
    for spec in specs:
        spec.id = spec.id or slugify(spec.label)
        other = _case_clash(spec.id, seen)
        if other:
            clashes.append(f"'{spec.id}' and '{other}'")
        seen.add(spec.id)
    if clashes:
        raise AuthoringError(f"These identifiers differ only in upper/lower case: {'; '.join(clashes)}. {CASE_HINT}")
    # Existing terms are skipped (or, with overwrite, replaced in their own file); check them all first.
    todo, problems = [], []
    for spec in specs:
        path = concept_path(config, config.module(spec.module), spec.id)
        exists = spec.id in resolver.where
        if exists and not overwrite:
            continue
        problem = _target_problem(config, resolver, spec.id, path, overwrite)
        if problem:
            problems.append(problem)
        todo.append((spec, path))
    if problems:
        raise AuthoringError("Nothing was imported:\n  - " + "\n  - ".join(problems))
    # Register all new terms first, so rows can refer to rows further down.
    for spec in specs:
        resolver.register(URIRef(config.concept_iri(spec.id)), spec.label)
    written = []
    for spec, path in todo:
        ensure_module(config, config.module(spec.module))
        _, g = build_concept(config, spec, resolver)
        written.append(_write(config, g, path))
    return written


def module_id_problem(config: Config, module_id: str) -> str:
    """Why `module_id` can't be a new module's id, in plain words, or "". It becomes the module's web address
    (the base IRI and the id, as a term's is) and its folder."""
    if not module_id:
        return "Give the module an identifier."
    if not ID_PATTERN.fullmatch(module_id) or reserved_id(module_id):
        return (f"'{module_id}' can't be an identifier: use letters, digits and hyphens, starting with a letter "
                "or digit.")
    if any(m.id == module_id for m in config.modules):
        return f"There is already a module '{module_id}'."
    if any(f.stem == module_id for m in config.modules if (config.root / m.path).is_dir()
           for f in (config.root / m.path).rglob("*.ttl")
           if not reserved_name(f.relative_to(config.root / m.path).parts[0])):  # its term files
        return (f"There is already a term '{module_id}': a module's web address would be the same as its. "
                "Choose another identifier.")
    return ""


def add_module_to_config(config: Config, module_id: str, title: str, stage: str, steward: str,
                         description: str = "") -> Module:
    """Append a module to ontology.yaml (keeps the file's comments) and create its scheme."""
    from .config import CONFIG_FILE, STAGES

    if any(m.id == module_id for m in config.modules):
        module = config.module(module_id)
    else:
        problem = module_id_problem(config, module_id)
        if problem:
            raise ConfigError(problem)
        if stage not in STAGES:
            raise ConfigError(f"Unknown stage '{stage}'")
        steward = steward.strip()
        if steward and not re.fullmatch(r"@?[A-Za-z0-9][A-Za-z0-9-]*(/[A-Za-z0-9][A-Za-z0-9._-]*)?", steward):
            raise ConfigError(f"'{steward}' isn't a GitHub user (@name) or team (@organization/team).")
        module = Module(id=module_id, title=title.strip() or module_id.title(), path=f"vocab/{module_id}",
                        steward=steward, stage=stage, description=" ".join(description.split()))
        cfg_path = config.root / CONFIG_FILE
        text = cfg_path.read_text(encoding="utf-8").rstrip("\n")
        # Texts in JSON quotes, which YAML reads too: a title with a colon or a quote stays one text.
        block = (
            f"\n  - id: {module.id}\n    title: {json.dumps(module.title, ensure_ascii=False)}\n    path: {module.path}\n"
            f"    stage: {module.stage}\n    steward: {json.dumps(module.steward)}\n"
            + (f"    description: {json.dumps(module.description, ensure_ascii=False)}\n" if module.description else "")
        )
        if re.search(r"^modules:\s*\[\]\s*$", text, flags=re.MULTILINE):
            text = re.sub(r"^modules:\s*\[\]\s*$", "modules:", text, flags=re.MULTILINE)
        if not re.search(r"^modules:", text, flags=re.MULTILINE):
            text += "\nmodules:"
        cfg_path.write_text(_insert_module_block(text, block) + "\n", encoding="utf-8")
        config.modules.append(module)
    ensure_module(config, module)
    return module


def _insert_module_block(text: str, block: str) -> str:
    lines = text.split("\n")
    start = next(i for i, line in enumerate(lines) if line.startswith("modules:"))
    end = start + 1
    while end < len(lines) and (lines[end].startswith((" ", "\t")) or not lines[end].strip()):
        end += 1
    while end > start + 1 and not lines[end - 1].strip():
        end -= 1
    return "\n".join(lines[:end]) + block.rstrip("\n") + ("\n" + "\n".join(lines[end:]) if end < len(lines) else "")
