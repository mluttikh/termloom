"""Ontologies and vocabularies used read-only: schema.org, PROV, a partner's thesaurus, ...

`termloom external add` keeps a compact copy in ``external/<prefix>.ttl``: the classes, properties and
concepts in the namespace, with their names, codes, definitions, examples and notes, and the links between them (broader class,
domain and range, what never overlaps, broader concept). Rules such as "at least one" aren't kept. termloom never changes or publishes these files. They let forms
offer the classes to build on, show names instead of identifiers, map terms to the vocabulary, and
check that what you refer to exists.
"""

from __future__ import annotations

import re
import urllib.request
from dataclasses import dataclass, field, replace
from pathlib import Path

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.collection import Collection
from rdflib.namespace import DCTERMS, OWL, RDF, RDFS, SKOS

from .config import CONFIG_FILE, EXTERNAL_DIR, Config, ConfigError, External

SCHEMA = "https://schema.org/"
SCHEMA_HTTP = "http://schema.org/"

# Well-known ontologies: prefix -> (title, namespace, where to download it).
PRESETS: dict[str, tuple[str, str, str]] = {
    "schema": ("Schema.org", SCHEMA, "https://schema.org/version/latest/schemaorg-current-https.ttl"),
    "prov": ("PROV-O", "http://www.w3.org/ns/prov#", "https://www.w3.org/ns/prov-o.ttl"),
    "org": ("Organization ontology", "http://www.w3.org/ns/org#", "https://www.w3.org/ns/org.ttl"),
    "dcat": ("DCAT", "http://www.w3.org/ns/dcat#", "https://www.w3.org/ns/dcat3.ttl"),
    "foaf": ("FOAF", "http://xmlns.com/foaf/0.1/", "http://xmlns.com/foaf/spec/index.rdf"),
    "locn": ("ISA Core Location", "http://www.w3.org/ns/locn#", "https://www.w3.org/ns/locn.ttl"),
    # The vocabularies data binds to most (a name, a code, a unit). The digest carries their few standard
    # properties anyway (digest.STANDARD); keeping one here adds the rest of it, for the editor and the checks.
    "rdfs": ("RDF Schema", "http://www.w3.org/2000/01/rdf-schema#", "https://www.w3.org/2000/01/rdf-schema.ttl"),
    "skos": ("SKOS", "http://www.w3.org/2004/02/skos/core#", "https://www.w3.org/2009/08/skos-reference/skos.rdf"),
    "dcterms": ("DCMI Metadata Terms", "http://purl.org/dc/terms/",
                "https://www.dublincore.org/specifications/dublin-core/dcmi-terms/dublin_core_terms.ttl"),
    "qudt": ("QUDT", "http://qudt.org/schema/qudt/", "https://qudt.org/schema/qudt/"),
}

KINDS = {OWL.Class: "class", RDFS.Class: "class", OWL.ObjectProperty: "object", OWL.DatatypeProperty: "datatype",
         OWL.AnnotationProperty: "annotation", RDF.Property: "property", SKOS.Concept: "concept"}
NAMES = (SKOS.prefLabel, RDFS.label)
TEXTS = (SKOS.prefLabel, RDFS.label, SKOS.altLabel, SKOS.definition, RDFS.comment)
IOF_AV = "https://spec.industrialontologies.org/ontology/annotation/"
# The texts that a copy keeps, and what each becomes: ontologies have their own ways to write a definition (PROV-O, OBO,
# Dublin Core, the Industrial Ontologies Foundry), an example or a note.
KEPT_AS = {**{p: p for p in TEXTS}, SKOS.example: SKOS.example, SKOS.scopeNote: SKOS.scopeNote,
           URIRef("http://www.w3.org/ns/prov#definition"): SKOS.definition,
           URIRef("http://purl.obolibrary.org/obo/IAO_0000115"): SKOS.definition, DCTERMS.description: SKOS.definition,
           URIRef("http://purl.obolibrary.org/obo/IAO_0000112"): SKOS.example,
           URIRef(IOF_AV + "naturalLanguageDefinition"): SKOS.definition, URIRef(IOF_AV + "explanatoryNote"): SKOS.scopeNote,
           URIRef(IOF_AV + "usageNote"): SKOS.scopeNote, URIRef(IOF_AV + "synonym"): SKOS.altLabel,
           URIRef(IOF_AV + "abbreviation"): SKOS.altLabel}
LINKS = (RDFS.subClassOf, RDFS.subPropertyOf, RDFS.domain, RDFS.range, OWL.inverseOf, OWL.equivalentClass, OWL.disjointWith,
         OWL.equivalentProperty, OWL.propertyDisjointWith, SKOS.broader, SKOS.inScheme,
         URIRef(SCHEMA + "domainIncludes"), URIRef(SCHEMA + "rangeIncludes"), DCTERMS.isReplacedBy,
         URIRef(SCHEMA + "supersededBy"))
# "Use this one instead", as the ontologies of the OBO Foundry write it.
LINK_AS = {URIRef("http://purl.obolibrary.org/obo/IAO_0100001"): DCTERMS.isReplacedBy}


# What a property is besides its kind: kept, as a reasoner needs it.
CHARACTERISTICS = (OWL.FunctionalProperty, OWL.InverseFunctionalProperty, OWL.TransitiveProperty, OWL.SymmetricProperty,
                   OWL.AsymmetricProperty, OWL.ReflexiveProperty, OWL.IrreflexiveProperty)


GONE = "\n# Not in this version any more, but still used in this project: their names.\n"


class ExternalError(Exception):
    pass


def _fetch(source: str) -> tuple[bytes, str]:
    if re.match(r"https?://", source):
        req = urllib.request.Request(source, headers={
            "Accept": "text/turtle, application/rdf+xml;q=0.9, application/ld+json;q=0.8, */*;q=0.1",
            "User-Agent": "termloom"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read(), r.headers.get("Content-Type", "")
        except OSError as exc:
            raise ExternalError(f"Could not download {source}: {exc}") from exc
    path = Path(source)
    if not path.is_file():
        raise ExternalError(f"No such file: {source}")
    return path.read_bytes(), ""


def _format(source: str, content_type: str, data: bytes) -> str:
    ct = content_type.split(";")[0].strip()
    by_type = {"text/turtle": "turtle", "application/rdf+xml": "xml", "application/ld+json": "json-ld",
               "application/n-triples": "nt", "application/x-turtle": "turtle"}
    if ct in by_type:
        return by_type[ct]
    ext = Path(source.split("?")[0]).suffix.lower()
    by_ext = {".ttl": "turtle", ".rdf": "xml", ".owl": "xml", ".xml": "xml", ".jsonld": "json-ld", ".nt": "nt"}
    if ext in by_ext:
        return by_ext[ext]
    return "xml" if data.lstrip()[:1] == b"<" else "turtle"


def compact(g: Graph, namespace: str, languages: list[str], names_only: bool = False) -> Graph:
    """The part of `g` termloom uses: typed resources in `namespace`, their names, definitions and links.
    With `names_only`, no more than what each is, its name and its codes.
    Schema.org's older http:// identifiers are read as https://, as schema.org itself now writes them."""
    out = Graph()
    alts = (namespace, SCHEMA_HTTP) if namespace == SCHEMA else (namespace,)

    def fix(n):
        return URIRef(SCHEMA + str(n)[len(SCHEMA_HTTP):]) if namespace == SCHEMA and isinstance(n, URIRef) \
            and str(n).startswith(SCHEMA_HTTP) else n

    for s, _, t in g.triples((None, RDF.type, None)):
        if not isinstance(s, URIRef) or not str(s).startswith(alts) or t not in KINDS:
            continue
        out.add((fix(s), RDF.type, t))
        for p in NAMES if names_only else KEPT_AS:
            texts = [o for o in g.objects(s, p) if isinstance(o, Literal)]
            written = {o.language for o in texts}
            for o in texts:
                lang = _in_project(o.language, languages, written)
                if lang is not None:
                    out.add((fix(s), KEPT_AS[p], Literal(re.sub(r"\s+", " ", str(o)).strip(), lang=lang or None)))
        for o in g.objects(s, SKOS.notation):  # its code: what people know an entry of a code list by
            if isinstance(o, Literal):
                out.add((fix(s), SKOS.notation, Literal(str(o).strip())))
        if (s, OWL.deprecated, Literal(True)) in g:
            out.add((fix(s), OWL.deprecated, Literal(True)))
        if names_only:
            continue
        for p in (*LINKS, *LINK_AS):
            for o in g.objects(s, p):
                if isinstance(o, URIRef):
                    out.add((fix(s), LINK_AS.get(p, p), fix(o)))
        for t in CHARACTERISTICS:
            if (s, RDF.type, t) in g:
                out.add((fix(s), RDF.type, t))
    if names_only:
        return out
    # Classes that never overlap, said as a list.
    for x in sorted(g.subjects(RDF.type, OWL.AllDisjointClasses), key=str):
        members = apart_in(g, x)
        if any(str(m).startswith(alts) for m in members):
            group, head = BNode(), BNode()
            out.add((group, RDF.type, OWL.AllDisjointClasses))
            out.add((group, OWL.members, head))
            Collection(out, head, sorted((fix(m) for m in members), key=str))
    for s, head in sorted(g.subject_objects(OWL.disjointUnionOf), key=str):
        parts = list(Collection(g, head))
        if (fix(s), RDF.type, None) in out and all(isinstance(m, URIRef) for m in parts):
            new = BNode()
            out.add((fix(s), OWL.disjointUnionOf, new))
            Collection(out, new, [fix(m) for m in parts])
    return out


def _in_project(lang: str | None, languages: list[str], written: set) -> str | None:
    """The project's language that a text is in: its own, or for en-US also en, unless there is a text in en itself. "" for a text
    without a language, None for one in another language."""
    if not lang or lang in languages:
        return lang or ""
    base = lang.split("-")[0]
    return base if base in languages and base not in written else None


def apart_in(g: Graph, group) -> list[URIRef]:
    """The named classes of an owl:AllDisjointClasses."""
    return [m for head in g.objects(group, OWL.members) for m in Collection(g, head) if isinstance(m, URIRef)]


@dataclass
class Copy:
    """A copy that isn't written yet: its entry in ontology.yaml, and the file's text."""

    entry: External
    text: str
    graph: Graph
    count: int  # how many classes, properties and concepts it has


def add(config: Config, name: str, source: str = "", prefix: str = "", namespace: str = "", title: str = "",
        names_only: bool = False, version: str = "", dry_run: bool = False) -> tuple[External, int]:
    """Download (or read) an ontology, keep its compact copy, and list it in ontology.yaml. Returns the entry
    and the number of classes, properties and concepts kept. A copy with only names stays one when it is updated.
    `dry_run`: read it, but write nothing."""
    if name in PRESETS:
        p_title, p_ns, p_source = PRESETS[name]
        prefix, namespace, title, source = prefix or name, namespace or p_ns, title or p_title, source or p_source
    else:
        source = source or name
        if not prefix or not namespace:
            raise ExternalError(f"'{name}' isn't a known ontology ({', '.join(PRESETS)}). For another one, give "
                                "--prefix and --namespace, and the file or web address.")
    if not re.fullmatch(r"[A-Za-z][\w.-]*", prefix):
        raise ExternalError(f"'{prefix}' can't be a prefix: use letters, digits, '-', '_' or '.'.")
    if prefix in (config.prefix, config.ontology_prefix):
        raise ExternalError(f"'{prefix}' is this project's own prefix.")
    names_only = names_only or any(e.prefix == prefix and e.names_only for e in config.external)
    copy = read(config, External(prefix=prefix, namespace=namespace, title=title or prefix, version=version, names_only=names_only), source)
    if not dry_run:
        write(config, copy)
    return copy.entry, copy.count


def read(config: Config, entry: External, source: str) -> Copy:
    """The compact copy of the ontology at `source`, a file or a web address, for `entry`. Without a version in `entry`,
    the one that the ontology gives itself."""
    data, content_type = _fetch(source)
    g = Graph()
    try:
        g.parse(data=data, format=_format(source, content_type, data))
    except Exception as exc:  # rdflib raises several kinds
        raise ExternalError(f"Could not read {source} as RDF: {exc}") from exc
    small = compact(g, entry.namespace, config.languages, entry.names_only)
    n = _count(small)
    if not n:
        raise ExternalError(f"{source} has no classes, properties or terms in {entry.namespace}. Is the namespace right?")
    from .fmt import prefixes_for
    from .turtle import serialize

    small.bind(entry.prefix, entry.namespace)
    entry = replace(entry, version=entry.version or _own_version(g), source=source if re.match(r"https?://", source) else "")
    return Copy(entry, serialize(small, prefixes_for(config, small), config.languages), small, n)


def _count(g: Graph) -> int:
    return len({s for s in g.subjects(RDF.type, None) if isinstance(s, URIRef)})


def _own_version(g: Graph) -> str:
    """The version that an ontology gives itself, when that is one short number: "Version 2.2" is 2.2."""
    found = {m.group(1) for s in g.subjects(RDF.type, OWL.Ontology) for o in g.objects(s, OWL.versionInfo)
             if (m := re.fullmatch(r"(?:version\s*)?v?(\d[\w.-]*)", str(o).strip(), re.IGNORECASE))}
    return found.pop() if len(found) == 1 else ""


def update(config: Config, prefix: str, source: str = "", version: str = "") -> Copy | None:
    """The copy of another version of an ontology that the project has, to look at before `write`: from `source`, else the one
    that comes with termloom when it is a foundation's, else from where it came. None when termloom's own isn't newer."""
    from . import foundation

    entry = next((e for e in config.external if e.prefix == prefix), None)
    if not entry:
        known = ", ".join(e.prefix for e in config.external) or "none"
        raise ExternalError(f"There is no external ontology '{prefix}' (this project has: {known}).")
    if not source and (part := next((p for p, x in foundation.PARTS.items() if x.namespace == entry.namespace), "")):
        x = foundation.PARTS[part]
        if (config.root / entry.file).is_file() and (entry.version == x.version or foundation.newer(entry.version, x.version)):
            return None
        text = (foundation.FOLDER / f"{part}.ttl").read_text(encoding="utf-8")
        g = Graph().parse(data=text, format="turtle")
        return Copy(replace(entry, title=x.title, source=x.source, version=x.version, names_only=False), text, g, _count(g))
    source = source or entry.source
    if not source:
        raise ExternalError(f"The project doesn't know where {entry.title} came from. Give the file or web address with --source.")
    return read(config, replace(entry, version=version), source)


def write(config: Config, copy: Copy) -> None:
    """Put the copy in external/, and its entry in ontology.yaml. What the project uses and this version doesn't have keeps its
    name in the file, without being a class or property any more: so messages can still say what it was."""
    entry, path = copy.entry, config.root / copy.entry.file
    text = copy.text
    if path.is_file():
        text += _names_of_gone(config, copy)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    config.external = [entry if e.prefix == entry.prefix else e for e in config.external]
    if entry not in config.external:
        config.external.append(entry)
    _write_config(config, entry)


def same(copy: Copy, path: Path) -> bool:
    """Whether the file has this copy already, apart from the names that `write` keeps."""
    return path.read_text(encoding="utf-8").split(GONE)[0] == copy.text


def _names_of_gone(config: Config, copy: Copy) -> str:
    from .project import load_project
    from .turtle import parse_turtle

    path = config.root / copy.entry.file
    try:
        old = parse_turtle(path.read_text(encoding="utf-8"), str(path))
    except Exception:  # noqa: BLE001 (it can't be read: then there are no names to keep)
        return ""
    used = {n for g in load_project(config).files.values() for t in g for n in t if isinstance(n, URIRef) and str(n).startswith(copy.entry.namespace)}
    gone = sorted(n for n in used if (n, RDF.type, None) not in copy.graph)
    names = [f"{n.n3()} {p.n3()} {o.n3()} ." for n in gone for p in NAMES for o in sorted(old.objects(n, p), key=str) if isinstance(o, Literal)]
    return GONE + "\n".join(names) + "\n" if names else ""


def _write_config(config: Config, entry: External) -> None:
    """Add or replace the entry in ontology.yaml's 'external' list, keeping the rest of the file."""
    path = config.root / CONFIG_FILE
    text = path.read_text(encoding="utf-8").rstrip("\n")
    block = (f"  - prefix: {entry.prefix}\n    namespace: \"{entry.namespace}\"\n    title: \"{entry.title}\"\n"
             + (f"    version: \"{entry.version}\"\n" if entry.version else "")
             + (f"    source: \"{entry.source}\"\n" if entry.source else "")
             + ("    names_only: true\n" if entry.names_only else ""))
    lines = text.split("\n")
    if not any(re.match(r"external:\s*(\[\])?\s*$", line) for line in lines):
        path.write_text(text + "\n\n# Ontologies and vocabularies used read-only (termloom external add).\nexternal:\n"
                        + block, encoding="utf-8")
        return
    start = next(i for i, line in enumerate(lines) if re.match(r"external:", line))
    lines[start] = "external:"
    end = start + 1
    while end < len(lines) and (lines[end].startswith((" ", "\t")) or not lines[end].strip()):
        end += 1
    while end > start + 1 and not lines[end - 1].strip():
        end -= 1
    # Entries: "  - prefix: x" up to the next "  - ".
    entries, current = [], []
    for line in lines[start + 1:end]:
        if line.startswith("  - ") and current:
            entries.append(current)
            current = []
        current.append(line)
    if current:
        entries.append(current)
    entries = [e for e in entries if not re.match(rf"\s*-\s*prefix:\s*['\"]?{re.escape(entry.prefix)}['\"]?\s*$", e[0])]
    new = [line for e in entries for line in e] + block.rstrip("\n").split("\n")
    path.write_text("\n".join(lines[:start + 1] + new + lines[end:]) + "\n", encoding="utf-8")


def removable(config: Config, prefix: str) -> External:
    """The entry of an external ontology that may be removed, or a ConfigError that says why not."""
    entry = next((e for e in config.external if e.prefix == prefix), None)
    if entry is None:
        raise ConfigError(f"There is no external ontology '{prefix}'.")
    from .foundation import missing_without

    if missing_without(config, prefix):
        raise ConfigError(f"'{prefix}' is part of the project's foundation ({config.foundation}). To do without a foundation, run "
                          "'termloom external foundation none'.")
    return entry


def remove(config: Config, prefix: str) -> None:
    removable(config, prefix)
    path = config.root / CONFIG_FILE
    lines = path.read_text(encoding="utf-8").split("\n")
    out, skipping = [], False
    for line in lines:
        if re.match(rf"\s*-\s*prefix:\s*['\"]?{re.escape(prefix)}['\"]?\s*$", line):
            skipping = True
            continue
        if skipping and line.startswith("    ") and not line.lstrip().startswith("- "):
            continue
        skipping = False
        out.append(line)
    path.write_text("\n".join(out), encoding="utf-8")
    (config.root / f"{EXTERNAL_DIR}/{prefix}.ttl").unlink(missing_ok=True)


# -- what the rest of termloom needs to know ---------------------------------------------------------


def files(config: Config) -> list[Path]:
    return [(config.root / e.file).resolve() for e in config.external]


@dataclass
class Item:
    iri: str
    kind: str
    label: str
    definition: str
    parents: list[str]
    domain: list[str]
    range: list[str]
    source: str  # the external's prefix
    apart: list[str] = field(default_factory=list)  # the classes it never overlaps with
    code: str = ""  # its first skos:notation
    others: list[str] = field(default_factory=list)  # its other names
    inverses: list[str] = field(default_factory=list)  # of a property: the ones the other way round


def items(config: Config, g: Graph) -> list[Item]:
    """Every class, property and concept of the external ontologies (`g`: their files together)."""
    lang = config.default_language
    out = []

    def text(s, preds) -> str:
        for p in preds:
            values = [o for o in g.objects(s, p) if isinstance(o, Literal)]
            for wanted in (lang, None):
                hit = sorted(str(o) for o in values if (o.language or None) == wanted)
                if hit:
                    return hit[0]
            if values:
                return min(str(o) for o in values)
        return ""

    together: dict[URIRef, set[str]] = {}
    wholes: dict[URIRef, set[str]] = {}  # a part of a division is a kind of the whole
    groups = [apart_in(g, x) for x in g.subjects(RDF.type, OWL.AllDisjointClasses)]
    groups += [[m for m in Collection(g, head) if isinstance(m, URIRef)] for head in g.objects(None, OWL.disjointUnionOf)]
    for members in groups:
        for m in members:
            together.setdefault(m, set()).update(str(x) for x in members if x != m)
    for whole, head in g.subject_objects(OWL.disjointUnionOf):
        for m in Collection(g, head):
            if isinstance(m, URIRef):
                wholes.setdefault(m, set()).add(str(whole))
    for s in sorted(set(g.subjects(RDF.type, None)), key=str):
        if not isinstance(s, URIRef):
            continue
        e = config.external_for(str(s))
        if e is None:
            continue
        types = [KINDS[t] for t in g.objects(s, RDF.type) if isinstance(t, URIRef) and t in KINDS]
        if not types:
            continue
        kind = "class" if "class" in types else "concept" if "concept" in types else next(
            (k for k in ("object", "datatype", "annotation") if k in types), types[0])
        iris = lambda *ps, s=s: sorted({str(o) for p in ps for o in g.objects(s, p) if isinstance(o, URIRef)})  # noqa: E731
        out.append(Item(
            iri=str(s), kind=kind, label=text(s, NAMES) or str(s)[len(e.namespace):],
            definition=text(s, (SKOS.definition, RDFS.comment)),
            parents=sorted({*iris(RDFS.subClassOf, RDFS.subPropertyOf, SKOS.broader), *wholes.get(s, ())}),
            domain=iris(RDFS.domain, URIRef(SCHEMA + "domainIncludes")),
            range=iris(RDFS.range, URIRef(SCHEMA + "rangeIncludes")), source=e.prefix,
            apart=sorted({*iris(OWL.disjointWith), *together.get(s, ())}),
            code=min((str(o) for o in g.objects(s, SKOS.notation)), default=""),
            others=sorted({str(o) for o in g.objects(s, SKOS.altLabel) if isinstance(o, Literal)}), inverses=iris(OWL.inverseOf)))
    return out


def editor_data(config: Config, g: Graph) -> dict:
    """external.json for the editor: short keys, definitions cut to a few sentences. With a foundation also where to start in it."""
    from .foundation import starting_points

    def short(text: str) -> str:
        text = re.sub(r"<[^>]+>|\[\[([^\]]+)\]\]|\\n", lambda m: m.group(1) or " ", text)
        return text if len(text) <= most else text[:most - 3].rsplit(" ", 1)[0] + "…"

    found = items(config, g)
    most = 700 if config.foundation else 240  # the form shows the formal definition of a class of a foundation
    return {"items": [{k: v for k, v in {"i": it.iri, "k": it.kind, "l": it.label, "a": it.others, "c": it.code, "d": short(it.definition),
                                          "p": it.parents, "dm": it.domain, "r": it.range, "x": it.apart, "n": it.inverses, "s": it.source}.items() if v}
                      for it in found],
            **starting_points(config, {it.iri: it.parents for it in found}, {name for it in found for name in (it.label, *it.others)})}
