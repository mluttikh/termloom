"""OWL classes and properties: what they are in a project, their module, and their axioms in words.

A module's ontology part lives next to its terms (see docs/concepts/file-structure.md):

    <module>/_ontology/<Id>.ttl     one class or property, IRI <ontology.iri><Id>
    <module>/_ontology.ttl          axioms about no single class (owl:AllDisjointClasses, ...)
    <module>/_individuals/<id>.ttl  one individual (a named thing, member of classes), IRI <individuals.iri><id>

A class or property says which module it belongs to with rdfs:isDefinedBy <the module's IRI>, as a
term does with skos:inScheme, so tools can place it without knowing where its file was. A class is
linked to the term it models with dcterms:subject: a concept and a class are different resources.
The owl:Ontology header is not stored; it is made from ontology.yaml when publishing.
"""

from __future__ import annotations

import re
import unicodedata
from difflib import get_close_matches
from pathlib import Path

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.collection import Collection
from rdflib.namespace import DCTERMS, FOAF, OWL, RDF, RDFS, SKOS, XSD
from rdflib.term import Node

from ..files.config import Config, External, Module
from ..files.namespaces import CMNS_AV

CLASS_TYPES = (OWL.Class, RDFS.Class)
PROPERTY_KINDS = {OWL.ObjectProperty: "object", OWL.DatatypeProperty: "datatype",
                  OWL.AnnotationProperty: "annotation", RDF.Property: "property"}
KIND_TYPES = {v: k for k, v in PROPERTY_KINDS.items()}
CONCEPT_LINK = DCTERMS.subject  # class -> the term (skos:Concept) it models
# Property characteristics, as `add property --characteristic` names them, with their OWL type and words (as
# CHARACTERISTICS in editor/ontology.js), and which kinds of property may have them.
CHARACTERISTICS = {
    "functional": (OWL.FunctionalProperty, "functional", ("object", "datatype")),
    "identifies": (OWL.InverseFunctionalProperty, "inverse functional", ("object",)),
    "transitive": (OWL.TransitiveProperty, "transitive", ("object",)),
    "symmetric": (OWL.SymmetricProperty, "symmetric", ("object",)),
    "asymmetric": (OWL.AsymmetricProperty, "asymmetric", ("object",)),
    "irreflexive": (OWL.IrreflexiveProperty, "irreflexive", ("object",)),
    "reflexive": (OWL.ReflexiveProperty, "reflexive", ("object",)),
}
MODULE_LINK = RDFS.isDefinedBy  # class or property -> its module

# Datatypes people can name in `termloom add property --range`, in words.
DATATYPES = {
    "text": XSD.string, "string": XSD.string, "number": XSD.decimal, "decimal": XSD.decimal,
    "integer": XSD.integer, "whole number": XSD.integer, "boolean": XSD.boolean, "yes/no": XSD.boolean,
    "date": XSD.date, "datetime": XSD.dateTime, "date and time": XSD.dateTime, "time": XSD.time,
    "duration": XSD.duration, "uri": XSD.anyURI, "link": XSD.anyURI, "language text": RDF.langString,
}
DATATYPE_NAMES = {XSD.string: "text", XSD.decimal: "number", XSD.integer: "whole number", XSD.boolean: "yes/no",
                  XSD.date: "date", XSD.dateTime: "date and time", XSD.time: "time", XSD.duration: "duration",
                  XSD.anyURI: "link", RDF.langString: "text with a language", XSD.double: "number",
                  XSD.float: "number", XSD.nonNegativeInteger: "whole number", XSD.positiveInteger: "whole number"}


def _words(label: str) -> list[str]:
    text = unicodedata.normalize("NFKD", label).encode("ascii", "ignore").decode()
    return [w for w in re.split(r"[^A-Za-z0-9]+", text) if w]


def class_id(label: str) -> str:
    """'Pallet jack' -> 'PalletJack' (the usual OWL style for classes)."""
    return "".join(w[:1].upper() + w[1:] for w in _words(label)) or "Thing"


def property_id(label: str) -> str:
    """'has weight' -> 'hasWeight' (the usual OWL style for properties)."""
    words = _words(label)
    if not words:
        return "property"
    return words[0][:1].lower() + words[0][1:] + "".join(w[:1].upper() + w[1:] for w in words[1:])


def in_namespace(config: Config, node) -> bool:
    return isinstance(node, URIRef) and str(node).startswith(config.ontology_ns)


def local_id(config: Config, node) -> str:
    return str(node)[len(config.ontology_ns):] if in_namespace(config, node) else ""


def is_class(g: Graph, s) -> bool:
    return any((s, RDF.type, t) in g for t in CLASS_TYPES)


def property_kind(g: Graph, s) -> str:
    """'object', 'datatype', 'annotation', 'property', or '' for something that isn't a property."""
    for t, kind in PROPERTY_KINDS.items():
        if (s, RDF.type, t) in g:
            return kind
    return ""


def classes(config: Config, g: Graph) -> list[URIRef]:
    """The project's own classes (in the ontology namespace)."""
    return sorted({s for t in CLASS_TYPES for s in g.subjects(RDF.type, t) if isinstance(s, URIRef) and in_namespace(config, s)}, key=str)


def properties(config: Config, g: Graph) -> list[URIRef]:
    return sorted({s for t in PROPERTY_KINDS for s in g.subjects(RDF.type, t) if isinstance(s, URIRef) and in_namespace(config, s)}, key=str)


def is_individual(config: Config, g: Graph, s) -> bool:
    """A named thing with a type: in the individuals' namespace, or declared an owl:NamedIndividual in the
    ontology's own namespace."""
    if not isinstance(s, URIRef) or (s, RDF.type, None) not in g:
        return False
    if str(s).startswith(config.individuals_ns):
        return True
    return (s, RDF.type, OWL.NamedIndividual) in g and in_namespace(config, s)


def individuals(config: Config, g: Graph) -> list[URIRef]:
    """The project's own individuals."""
    return sorted({s for s in g.subjects(RDF.type, None) if isinstance(s, URIRef) and is_individual(config, g, s)}, key=str)


def types_of(g: Graph, s) -> list[URIRef]:
    """The classes an individual is a member of (its rdf:types other than owl:NamedIndividual)."""
    return sorted((o for o in g.objects(s, RDF.type) if isinstance(o, URIRef) and o != OWL.NamedIndividual), key=str)


UNDER = SKOS.broaderTransitive  # "everything under this term", in a class's full definition (editor/values.js)


def value_types(g: Graph) -> list[tuple[URIRef, URIRef]]:
    """The terms that are values of a class because of where they are: (term, class), for each class whose full definition is
    "everything under a term". What is published says it of every term, for tools that don't infer. As editor/values.js."""
    out = set()
    for node in g.subjects(OWL.onProperty, UNDER):
        top = g.value(node, OWL.hasValue)
        owners = [c for c in g.subjects(OWL.equivalentClass, node) if isinstance(c, URIRef)]
        if not isinstance(top, URIRef) or not owners:
            continue
        found: set[URIRef] = set()
        todo = [top]
        while todo:
            for s in g.subjects(SKOS.broader, todo.pop()):
                if isinstance(s, URIRef) and s != top and s not in found:
                    found.add(s)
                    todo.append(s)
        out |= {(s, c) for s in found for c in owners}
    return sorted(out)


def focus(config: Config, g: Graph) -> list[tuple[URIRef, URIRef, URIRef]]:
    """From each term to the one thing in the world that it is the word for: the company Arriva, not the word. As
    foaf:focus, only in what is published: the files say it once, from the thing to its term (dcterms:subject). Not for a class,
    which isn't one thing, for a term that is itself a value, or for a thing that another replaced. As editor/twoviews.js."""
    from ..files.project import is_tombstone

    values = all_values(g)
    return [(t, FOAF.focus, s) for s in individuals(config, g) for t in sorted(g.objects(s, CONCEPT_LINK), key=str)
            if isinstance(t, URIRef) and (t, RDF.type, SKOS.Concept) in g and t not in values and not is_tombstone(g, s)]


def all_values(g: Graph) -> dict[URIRef, list[URIRef]]:
    """Every term that is a value of a class, with those classes: because of where it is, or because it says so itself."""
    out: dict[URIRef, set[URIRef]] = {}
    for s, c in value_types(g):
        out.setdefault(s, set()).add(c)
    for t in CLASS_TYPES:
        for c in g.subjects(RDF.type, t):
            if not isinstance(c, URIRef):
                continue
            for s in g.subjects(RDF.type, c):
                if isinstance(s, URIRef) and (s, RDF.type, SKOS.Concept) in g:
                    out.setdefault(s, set()).add(c)
    return {s: sorted(cs) for s, cs in sorted(out.items())}


def with_values(g: Graph) -> Graph:
    """The graph with the class of every value (value_types), in a copy; the graph itself when there are none."""
    found = value_types(g)
    if not found:
        return g
    out = Graph()
    for t in g:
        out.add(t)
    for s, c in found:
        out.add((s, RDF.type, c))
    return out


def individual_id(config: Config, node) -> str:
    s = str(node)
    if s.startswith(config.individuals_ns):
        return s[len(config.individuals_ns):]
    return local_id(config, node)


def module_of(config: Config, g: Graph, s) -> Module | None:
    """The module a class or property belongs to (rdfs:isDefinedBy), or None."""
    schemes: dict[Node, Module] = {URIRef(config.scheme_iri(m.id)): m for m in config.modules}
    found = [schemes[o] for o in g.objects(s, MODULE_LINK) if o in schemes]
    return found[0] if len(found) == 1 else None


def label(g: Graph, node, lang: str) -> str:
    """rdfs:label (or skos:prefLabel) in `lang`, else any, else the IRI's last part."""
    for p in (RDFS.label, SKOS.prefLabel):
        values = [o for o in g.objects(node, p) if isinstance(o, Literal)]
        for wanted in (lang, None, ""):
            for o in values:
                if (o.language or None) == (wanted or None):
                    return str(o)
        if values:
            return str(min(values, key=str))
    if node in DATATYPE_NAMES:
        return DATATYPE_NAMES[node]
    s = str(node)
    return s.rsplit("/", 1)[-1].rsplit("#", 1)[-1] or s


def header(config: Config) -> Graph:
    """The owl:Ontology header, made from ontology.yaml (it is not stored in the files)."""
    g = Graph()
    o = URIRef(config.ontology_iri)
    g.add((o, RDF.type, OWL.Ontology))
    g.add((o, DCTERMS.title, Literal(config.ontology.title or f"{config.title} ontology", lang=config.default_language)))
    if config.description:
        g.add((o, DCTERMS.description, Literal(config.description, lang=config.default_language)))
    for iri in config.ontology.imports:
        g.add((o, OWL.imports, URIRef(iri)))
    if config.version:
        g.add((o, OWL.versionInfo, Literal(config.version)))
        g.add((o, OWL.versionIRI, URIRef(f"{config.ontology_iri}/{config.version}")))
    add_credits(g, o, config)
    return g


def add_credits(g: Graph, node: Node, config: Config) -> None:
    """The license and the sources of ontology.yaml, on a node that doesn't say its own. DCMI's license and source are
    resources, so one without an address is a text: dcterms:rights for a license, a literal for a source."""
    said = config.license
    if said and (node, DCTERMS.license, None) not in g and (node, DCTERMS.rights, None) not in g:
        g.add((node, DCTERMS.license, URIRef(said.url)) if said.url else (node, DCTERMS.rights, Literal(said.title)))
    if (node, DCTERMS.source, None) not in g:
        for source in config.sources:
            g.add((node, DCTERMS.source, URIRef(source.url) if source.url else Literal(source.title)))


# -- class expressions in words -----------------------------------------------------------------

def _members(g: Graph, node) -> list:
    try:
        return list(Collection(g, node))
    except Exception:  # noqa: BLE001 (not a well-formed list: the checks say so)
        return []


FACET_WORDS = {"minInclusive": "at least %", "minExclusive": "more than %", "maxInclusive": "at most %",
               "maxExclusive": "less than %", "length": "exactly % characters", "minLength": "at least % characters",
               "maxLength": "at most % characters", "pattern": "matching %", "langRange": "in language %"}


def describe(g: Graph, node, lang: str, name=None) -> str:
    """A class expression in plain words: 'has driver: at least one Driver', 'Truck or Van'.
    `name(node)` gives the name of a named class or property (default: its label)."""
    name = name or (lambda n: label(g, n, lang))
    if not isinstance(node, BNode):
        return name(node)

    def sub(n) -> str:
        text = describe(g, n, lang, name)
        plain = text.startswith("one of") or g.value(n, OWL.onDatatype) is not None
        return f"({text})" if isinstance(n, BNode) and " " in text and not plain else text

    for p, joiner in ((OWL.intersectionOf, " and "), (OWL.unionOf, " or ")):
        items = g.value(node, p)
        if items is not None:
            return joiner.join(sub(m) for m in _members(g, items))
    if (c := g.value(node, OWL.complementOf) or g.value(node, OWL.datatypeComplementOf)) is not None:
        return f"not {sub(c)}"
    if (base := g.value(node, OWL.onDatatype)) is not None:
        parts = []
        for r in _members(g, g.value(node, OWL.withRestrictions)):
            for p, v in g.predicate_objects(r):
                f = str(p)[len(str(XSD)):]
                if f in FACET_WORDS:
                    parts.append(FACET_WORDS[f].replace("%", str(v)))
        return f"{name(base)} ({', '.join(parts)})"
    if (items := g.value(node, OWL.oneOf)) is not None:
        return "one of " + ", ".join(name(m) if isinstance(m, URIRef) else str(m) for m in _members(g, items))
    prop = g.value(node, OWL.onProperty)
    if prop is None:
        return "an unnamed class"
    if prop == UNDER and isinstance(top := g.value(node, OWL.hasValue), URIRef):
        return f"a term under {name(top)}"
    p = name(prop) if isinstance(prop, URIRef) else "(inverse of " + name(g.value(prop, OWL.inverseOf)) + ")"
    filler = g.value(node, OWL.onClass) or g.value(node, OWL.onDataRange)
    of = f" {sub(filler)}" if filler is not None else ""
    if (c := g.value(node, OWL.someValuesFrom)) is not None:
        return f"{p}: at least one {sub(c)}"
    if (c := g.value(node, OWL.allValuesFrom)) is not None:
        return f"{p}: only {sub(c)}"
    if (v := g.value(node, OWL.hasValue)) is not None:
        return f"{p}: {name(v) if isinstance(v, URIRef) else v}"
    if g.value(node, OWL.hasSelf) is not None:
        return f"{p}: itself"
    for preds, words in (((OWL.minCardinality, OWL.minQualifiedCardinality), "at least"),
                         ((OWL.maxCardinality, OWL.maxQualifiedCardinality), "at most"),
                         ((OWL.cardinality, OWL.qualifiedCardinality), "exactly")):
        for q in preds:
            if (n := g.value(node, q)) is not None:
                return f"{p}: {words} {n}{of}"
    return f"{p}: (a restriction termloom can't put in words)"


# -- adding classes and properties --------------------------------------------------------------

class OntologyError(Exception):
    pass


def resource_file(config: Config, module: Module, resource_id: str, folder: str = "_ontology"):
    """<module>/_ontology/<Id>.ttl (or <module>/_individuals/<id>.ttl), relative to the project root."""
    from pathlib import Path

    return Path(module.path) / folder / f"{resource_id}.ttl"


class _Refs:
    """Resolve what people type (an id, a name, prefix:name or an IRI) to a class, property or term."""

    def __init__(self, config: Config, data: Graph):
        self.config, self.data = config, data
        self.prefixes = config.all_prefixes()
        self._others: dict[str, dict[URIRef, set[str]]] = {}
        self._parsed: dict[Path, Graph] = {}

    def _iri(self, ref: str) -> URIRef | None:
        """The identifier that `ref` spells out: an IRI, or prefix:name. A name with spaces can't be part of one."""
        ref = ref.strip()
        if ref.startswith(("http://", "https://", "urn:")):
            return URIRef(ref)
        if ":" in ref:
            p, local = ref.split(":", 1)
            if p in self.prefixes:
                return URIRef(self.prefixes[p] + local)
        return None

    def _named(self, candidates: list[URIRef], ref: str, what: str) -> URIRef:
        prefix, _, name = ref.strip().partition(":")
        if (other := next((e for e in self.config.external if e.prefix == prefix), None)) and what in ("class", "property"):
            return self._prefixed(ref, name, other, what)
        iri = self._iri(ref)
        if iri is not None:
            return iri
        lang = self.config.default_language
        for c in candidates:
            if individual_id(self.config, c) == ref.strip():
                return c
        matches = [c for c in candidates if label(self.data, c, lang).casefold() == ref.strip().casefold()]
        if len(matches) == 1:
            return matches[0]
        raise OntologyError(f"Cannot find a {what} called '{ref}'." if not matches else
                            f"More than one {what} is called '{ref}'; use its id.")

    def _prefixed(self, ref: str, name: str, other: External, what: str) -> URIRef:
        """What `name` is in `other`, an ontology that is used read-only: its identifier, or its name, as in
        cco:Spacecraft, where the identifier is a number. It tells their Spacecraft from the project's own."""
        space = other.namespace
        known = {str(x): names for x, names in self._outside_all(what).items() if x.startswith(space)}
        if space + name in known or not known:  # without a copy, nobody can say
            return URIRef(space + name)
        named = [x for x, names in known.items() if name.strip().casefold() in names]
        if len(named) == 1:
            return URIRef(named[0])
        prefix = ref.strip().partition(":")[0]
        if named:
            raise OntologyError(f"More than one {what} is called '{ref}': {', '.join(f'{prefix}:{x[len(space):]}' for x in sorted(named))}. Use its identifier.")
        words = sorted({n for names in known.values() for n in names} | {x[len(space):].casefold() for x in known})
        near = get_close_matches(name.strip().casefold(), words, 3, 0.75)
        shown = [min((x for x, names in known.items() if n in names or x[len(space):].casefold() == n), key=str) for n in near]
        said = " or ".join(f"'{prefix}:{self._outside_label(x)}'" for x in dict.fromkeys(shown))
        raise OntologyError(f"There is no {what} '{ref}' in the project's copy of {other.title}."
                            + (f" Did you mean {said}?" if said else ""))

    def _outside_label(self, iri: str) -> str:
        together = next((g for g in self._parsed.values() if (URIRef(iri), RDFS.label, None) in g), self.data)
        return label(together, URIRef(iri), self.config.default_language)

    def cls(self, ref: str) -> URIRef:
        try:
            return self._named(classes(self.config, self.data), ref, "class")
        except OntologyError as e:
            if str(e).startswith("More than one"):
                raise
            return self._outside(ref, "class", e)

    def _outside_all(self, what: str) -> dict[URIRef, set[str]]:
        """The classes or properties of the ontologies used read-only (external/), with their names in lower case."""
        if what not in self._others:
            from ..files.external import files
            from ..files.turtle import parse_turtle

            types = (OWL.Class, RDFS.Class) if what == "class" else (OWL.ObjectProperty, OWL.DatatypeProperty, OWL.AnnotationProperty, RDF.Property)
            found: dict[URIRef, set[str]] = {}
            for path in files(self.config):
                if path.is_file():
                    g = self._parsed.get(path) or self._parsed.setdefault(path, parse_turtle(path.read_text(encoding="utf-8"), str(path)))
                    for c in {c for t in types for c in g.subjects(RDF.type, t) if isinstance(c, URIRef)}:
                        found.setdefault(c, set()).update(str(x).casefold() for x in g.objects(c, RDFS.label))
            self._others[what] = found
        return self._others[what]

    def _outside_named(self, name: str, what: str) -> list[URIRef]:
        return sorted(c for c, names in self._outside_all(what).items() if name.strip().casefold() in names)

    def _outside(self, ref: str, what: str, problem: OntologyError) -> URIRef:
        """The class or property with this name in the ontologies used read-only, such as Material Artifact, or `problem`."""
        found = self._outside_named(ref, what)
        if not found:
            raise problem
        if len(found) > 1:
            raise OntologyError(f"More than one {what} that the project uses of others is called '{ref}': "
                                f"{', '.join(found)}. Give the identifier.") from problem
        return found[0]

    def prop(self, ref: str) -> URIRef:
        try:
            return self._named(properties(self.config, self.data), ref, "property")
        except OntologyError as e:
            if str(e).startswith("More than one"):
                raise
            return self._outside(ref, "property", e)

    def individual(self, ref: str) -> URIRef:
        """An individual, or a term that is a value of a class."""
        try:
            return self._named(individuals(self.config, self.data), ref, "individual")
        except OntologyError:
            values = all_values(self.data)
            if values:
                try:
                    term = self.term(ref)
                except OntologyError:
                    term = None
                if term is not None and term in values:
                    return term
            raise

    def expression(self, text: str):
        """A class expression in Manchester syntax ('hasDriver some Person'), with names as ids, names in
        'quotes', prefix:name or <IRI>."""
        from .expressions import ExpressionError, parse

        def resolve(name: str, kind: str):
            try:
                if kind == "property":
                    return str(self.prop(name))
                if kind == "individual":
                    return str(self.individual(name))
                if name.strip().lower() in DATATYPES:
                    return str(DATATYPES[name.strip().lower()])
                return None if kind == "datatype" else str(self.cls(name))
            except OntologyError:
                return None

        try:
            return parse(text, resolve)
        except ExpressionError as e:
            raise OntologyError(f"In '{text}': {e}") from e

    def range(self, ref: str):
        """A datatype in words ('number', 'date'), xsd:..., or a class."""
        if ref.strip().lower() in DATATYPES:
            return DATATYPES[ref.strip().lower()]
        return self.cls(ref)

    def term(self, ref: str) -> URIRef:
        from ..files.names import AuthoringError, Resolver

        try:
            return Resolver(self.config).resolve(ref)
        except AuthoringError as e:
            raise OntologyError(str(e)) from e


def _check_new(config: Config, data: Graph, module: Module, rid: str, iri: URIRef):
    from ..files.config import ID_PATTERN, reserved_id

    if reserved_id(rid) or not ID_PATTERN.fullmatch(rid):
        raise OntologyError(f"The identifier '{rid}' may only contain letters, digits, dashes, dots and "
                            "underscores, and must start with a letter or digit.")
    if (iri, None, None) in data:
        raise OntologyError(f"There is already a class or property '{rid}' ({iri}).")
    clash = next((x for x in [*classes(config, data), *properties(config, data)]
                  if local_id(config, x).casefold() == rid.casefold()), None)
    if clash is not None:
        raise OntologyError(f"There is already '{local_id(config, clash)}', which differs only in upper/lower case; "
                            "on Windows and macOS their files would be the same file.")
    path = config.root / resource_file(config, module, rid)
    if path.exists():
        raise OntologyError(f"{path.relative_to(config.root)} already exists.")
    return path


def _common(config: Config, g: Graph, s: URIRef, module: Module, name: str, definition: str, status: str):
    from ..files.namespaces import ADMS, STATUSES

    lang = config.default_language
    g.add((s, RDFS.label, Literal(name.strip(), lang=lang)))
    if definition:
        g.add((s, SKOS.definition, Literal(definition.strip(), lang=lang)))
    g.add((s, MODULE_LINK, URIRef(config.scheme_iri(module.id))))
    status = (status or "draft").strip().lower()
    if status not in STATUSES:
        raise OntologyError(f"Unknown status '{status}'. Use one of: {', '.join(STATUSES)}.")
    g.add((s, ADMS.status, STATUSES[status]))


def _translate(config: Config, g: Graph, s: URIRef, translations: dict[str, dict[str, str]] | None):
    """Names and definitions in the project's other languages, instead of those of the term."""
    for field, prop in (("name", RDFS.label), ("definition", SKOS.definition)):
        for lang, text in (translations or {}).get(field, {}).items():
            if lang not in config.languages:
                raise OntologyError(f"The project has no language '{lang}': it has {', '.join(config.languages)}.")
            if lang == config.default_language:
                raise OntologyError(f"'{lang}' is the main language: give that {field} without a language.")
            for o in [o for o in g.objects(s, prop) if isinstance(o, Literal) and o.language == lang]:
                g.remove((s, prop, o))
            g.add((s, prop, Literal(text.strip(), lang=lang)))


def _about_term(config: Config, g: Graph, s: URIRef, data: Graph, concept: URIRef | None, definition: str):
    """What a class or individual takes from the term it is: the link, the name's translations, and the
    definitions unless it has its own."""
    if concept is None:
        return
    g.add((s, CONCEPT_LINK, concept))
    for o in data.objects(concept, SKOS.definition) if not definition else ():
        g.add((s, SKOS.definition, o))
    for o in data.objects(concept, SKOS.prefLabel):
        if isinstance(o, Literal) and o.language != config.default_language:
            g.add((s, RDFS.label, o))


def _defined_apart(data: Graph, concept: URIRef, g: Graph, s: URIRef) -> bool:
    """Whether `s` (in `g`) has another definition than the term `concept`, in a language that both have."""
    def texts(graph: Graph, node: URIRef) -> dict[str, set[str]]:
        out: dict[str, set[str]] = {}
        for o in graph.objects(node, SKOS.definition):
            if isinstance(o, Literal):
                out.setdefault(o.language or "", set()).add(" ".join(str(o).split()))
        return out

    mine, theirs = texts(g, s), texts(data, concept)
    return any(lang in theirs and not found & theirs[lang] for lang, found in mine.items())


def _write(config: Config, g: Graph, path):
    from ..files.turtle import serialize

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(serialize(g, config.all_prefixes(), config.languages), encoding="utf-8")
    return path


def _class_statements(refs: _Refs, g: Graph, s: URIRef, subclass_of: list[str] | None, rules: list[str] | None, defined_as: list[str] | None,
                      keys: list[str] | None, divided_into: list[str] | None, disjoint_with: list[str] | None, values_under: str = "") -> None:
    """What `add_class` and `add_to_class` say about class `s`, in graph `g`. What the graph says already isn't written twice."""
    from .expressions import is_datatype_iri, read
    from .expressions import write as write_expression

    is_dt = lambda v: is_datatype_iri(refs.data, v)  # noqa: E731

    def say(p: URIRef, x) -> None:
        if not any(read(g, o) == x for o in g.objects(s, p)):
            g.add((s, p, write_expression(g, x, is_dt)))

    def say_list(p: URIRef, items: list[Node]) -> None:
        if not any(list(Collection(g, o)) == items for o in g.objects(s, p)):
            head = BNode()
            Collection(g, head, items)
            g.add((s, p, head))

    for ref in subclass_of or []:
        broader = refs.cls(ref)
        if broader == s:
            raise OntologyError("A class can't be a subclass of itself.")
        g.add((s, RDFS.subClassOf, broader))
    for text in rules or []:
        say(RDFS.subClassOf, refs.expression(text))
    for text in defined_as or []:
        say(OWL.equivalentClass, refs.expression(text))
    if values_under:
        top = refs.term(values_under)
        there = {g.value(x, OWL.hasValue) for x in g.objects(s, OWL.equivalentClass) if g.value(x, OWL.onProperty) == UNDER}
        if there - {top}:
            raise OntologyError("The class takes its values from the terms under another term already. Remove that full definition first.")
        say(OWL.equivalentClass, refs.expression(f"<{UNDER}> value <{top}>"))
    for text in keys or []:  # properties that together identify a member: "tracking number"
        say_list(OWL.hasKey, [refs.prop(x) for x in text.split(",") if x.strip()])
    for text in divided_into or []:  # kinds without overlap that make up the class: "Road, Rail, Sea"
        parts: list[Node] = [refs.cls(x) for x in text.split(",") if x.strip()]
        if len(parts) < 2:
            raise OntologyError(f"Divide a class into two or more classes, separated by commas: '{text}'.")
        if s in parts:
            raise OntologyError("A class can't be one of its own parts.")
        say_list(OWL.disjointUnionOf, parts)
    for ref in disjoint_with or []:
        other = refs.cls(ref)
        if other == s:
            raise OntologyError("A class always overlaps with itself.")
        g.add((s, OWL.disjointWith, other))


def add_to_class(config: Config, ref: str, *, subclass_of: list[str] | None = None, rules: list[str] | None = None,
                 defined_as: list[str] | None = None, keys: list[str] | None = None, divided_into: list[str] | None = None,
                 disjoint_with: list[str] | None = None, values_under: str = "", dry_run: bool = False):
    """Say more about a class that exists: the arguments are those of `add_class`. Nothing is taken away. The class's file, or
    None when the file says it all already."""
    from ..files.project import load_project
    from ..files.turtle import parse_turtle

    project = load_project(config)
    refs = _Refs(config, project.data)
    s = refs.cls(ref)
    path = project.file_of(s)
    if path is None or s not in classes(config, project.data):
        raise OntologyError(f"'{ref}' isn't a class of this project, so it can't be changed here.")
    text = path.read_text(encoding="utf-8")
    g = parse_turtle(text, str(path))
    before = len(g)
    _class_statements(refs, g, s, subclass_of, rules, defined_as, keys, divided_into, disjoint_with, values_under)
    if len(g) == before:
        return None
    return path if dry_run else _write(config, g, path)


def add_class(config: Config, module_id: str, name: str = "", *, id: str = "", definition: str = "",
              subclass_of: list[str] | None = None, term: str = "", status: str = "draft",
              rules: list[str] | None = None, defined_as: list[str] | None = None,
              keys: list[str] | None = None, divided_into: list[str] | None = None,
              disjoint_with: list[str] | None = None, values_under: str = "",
              translations: dict[str, dict[str, str]] | None = None):
    """Add a class in its own file. With `term`, the class models that term: it gets the term's names
    and definitions (in every language) unless given, and links to it with dcterms:subject. `rules` (what
    is true of every member) and `defined_as` (a full definition) are class expressions in Manchester
    syntax, such as 'hasDriver exactly 1 Person'. `values_under`: a term; every term under it is a member of
    the class, such as Open procedure of Procedure type. `translations`: names and definitions in other languages,
    {"name": {"nl": "Pallet"}, "definition": {}}."""
    from ..files.project import load_project

    module = config.module(module_id)
    data = load_project(config).data
    refs = _Refs(config, data)
    concept = refs.term(term) if term else None
    if concept is not None and not name:
        name = label(data, concept, config.default_language)
    if not name:
        raise OntologyError("Give the class a name (or the term it models).")
    rid = id or class_id(name)
    s = URIRef(config.class_iri(rid))
    path = _check_new(config, data, module, rid, s)
    g = Graph()
    g.add((s, RDF.type, OWL.Class))
    _about_term(config, g, s, data, concept, definition)
    _common(config, g, s, module, name, definition, status)
    _translate(config, g, s, translations)
    if concept is not None and _defined_apart(data, concept, g, s):
        g.add((s, CMNS_AV.adaptedFrom, concept))  # a definition of its own: it doesn't change with the term's (editor/follow.js)
    _class_statements(refs, g, s, subclass_of, rules, defined_as, keys, divided_into, disjoint_with, values_under)
    return _write(config, g, path)


def add_property(config: Config, module_id: str, name: str, *, id: str = "", kind: str = "",
                 definition: str = "", domain: list[str] | None = None, range: str = "",
                 subproperty_of: list[str] | None = None, inverse_of: str = "", status: str = "draft",
                 characteristics: list[str] | None = None, same_as: list[str] | None = None,
                 disjoint_with: list[str] | None = None, chains: list[str] | None = None,
                 translations: dict[str, dict[str, str]] | None = None):
    """Add a property in its own file. `kind`: object (links to things) or datatype (holds a value);
    by default datatype when the range is a datatype, else object. `characteristics`: keys of
    CHARACTERISTICS. `chains`: properties one after the other that imply this one, such as
    'has vehicle, has driver'. `translations`: as for add_class."""
    from ..files.project import load_project

    module = config.module(module_id)
    data = load_project(config).data
    refs = _Refs(config, data)
    limited = None
    if "[" in range:  # a kind of value with limits: 'whole number[>= 0]'
        base, _, rest = range.partition("[")
        datatype = refs.range(base)
        limited = refs.expression(f"<{datatype}>[{rest}")
        if not isinstance(limited, dict) or limited.get("t") != "facets":
            raise OntologyError(f"Write limits like 'whole number[>= 0]' or 'text[maxLength 8]', not '{range}'.")
    rng = refs.range(range.partition("[")[0]) if range else None
    is_datatype = rng is not None and (str(rng).startswith(str(XSD)) or rng == RDF.langString)
    if limited is not None and not is_datatype:
        raise OntologyError(f"Only kinds of value have limits, and '{range.partition('[')[0].strip()}' is a class.")
    kind = kind or ("datatype" if is_datatype else "object")
    if kind not in ("object", "datatype", "annotation"):
        raise OntologyError(f"Unknown kind '{kind}': use object, datatype or annotation.")
    if kind == "object" and is_datatype:
        raise OntologyError(f"An object property links to things, but '{range}' is a datatype; use --kind datatype.")
    if kind == "datatype" and rng is not None and not is_datatype:
        raise OntologyError(f"A datatype property holds a value, but '{range}' is a class; use --kind object.")
    if inverse_of and kind != "object":
        raise OntologyError("Only object properties have an inverse.")
    for c in characteristics or []:
        if c not in CHARACTERISTICS:
            raise OntologyError(f"Unknown characteristic '{c}': use {', '.join(CHARACTERISTICS)}.")
        if kind not in CHARACTERISTICS[c][2]:
            raise OntologyError(f"Only object properties can be {c}.")
    if chains and kind != "object":
        raise OntologyError("Only object properties follow from a chain.")
    rid = id or property_id(name)
    s = URIRef(config.class_iri(rid))
    path = _check_new(config, data, module, rid, s)
    prop = lambda ref: s if ref.strip() in (rid, name) else refs.prop(ref)  # noqa: E731 - a chain may end in itself
    g = Graph()
    g.add((s, RDF.type, KIND_TYPES[kind]))
    _common(config, g, s, module, name, definition, status)
    _translate(config, g, s, translations)
    for ref in domain or []:
        g.add((s, RDFS.domain, refs.cls(ref)))
    if limited is not None:
        from .expressions import write as write_expression

        g.add((s, RDFS.range, write_expression(g, limited, lambda v: True)))
    elif rng is not None:
        g.add((s, RDFS.range, rng))
    for ref in subproperty_of or []:
        g.add((s, RDFS.subPropertyOf, refs.prop(ref)))
    if inverse_of:
        g.add((s, OWL.inverseOf, refs.prop(inverse_of)))
    for c in characteristics or []:
        g.add((s, RDF.type, CHARACTERISTICS[c][0]))
    for ref in same_as or []:
        g.add((s, OWL.equivalentProperty, refs.prop(ref)))
    for ref in disjoint_with or []:
        g.add((s, OWL.propertyDisjointWith, refs.prop(ref)))
    for text in chains or []:
        links: list[Node] = [prop(x) for x in text.split(",") if x.strip()]
        if len(links) < 2:
            raise OntologyError(f"A chain needs at least two properties, separated by commas: '{text}'.")
        head = BNode()
        Collection(g, head, links)
        g.add((s, OWL.propertyChainAxiom, head))
    return _write(config, g, path)


INDIVIDUALS_DIR = "_individuals"


# What a value of a datatype looks like (the lexical forms of XML Schema, simplified). The editor checks
# values with the same patterns (VALUE_PATTERNS in editor/ontology.js); tests/value-cases.json holds the
# cases both are tested with.
_INT, _DEC = r"[+-]?\d+", r"[+-]?(\d+(\.\d*)?|\.\d+)"
_TZ = r"(Z|[+-]\d{2}:\d{2})?"
_DATE = r"-?\d{4,}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])"
_TIME = r"([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?"
VALUE_PATTERNS = {
    XSD.integer: _INT, XSD.int: _INT, XSD.long: _INT, XSD.short: _INT,
    XSD.nonNegativeInteger: r"\+?\d+", XSD.positiveInteger: r"\+?0*[1-9]\d*",
    XSD.decimal: _DEC, XSD.double: _DEC + r"([eE][+-]?\d+)?|INF|-INF|NaN", XSD.float: _DEC + r"([eE][+-]?\d+)?|INF|-INF|NaN",
    XSD.boolean: r"true|false|1|0",
    XSD.date: _DATE + _TZ, XSD.dateTime: _DATE + "T" + _TIME + _TZ, XSD.time: _TIME + _TZ,
    XSD.gYear: r"-?\d{4,}" + _TZ,
    XSD.duration: r"-?P(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?",
    XSD.anyURI: r"\S+",
}
_COMPATIBLE = {  # a value of the key's datatype also fits these ranges
    XSD.integer: {XSD.decimal, XSD.double, XSD.float}, XSD.nonNegativeInteger: {XSD.integer, XSD.decimal},
    XSD.positiveInteger: {XSD.nonNegativeInteger, XSD.integer, XSD.decimal}, XSD.int: {XSD.integer, XSD.decimal},
    XSD.long: {XSD.integer, XSD.decimal}, XSD.decimal: {XSD.double, XSD.float}, XSD.string: {RDF.langString},
}


def fits(value: str, datatype) -> bool:
    """Does `value` (as typed) look like a value of `datatype`? Unknown datatypes: anything fits."""
    pattern = VALUE_PATTERNS.get(datatype)
    return pattern is None or re.fullmatch(pattern, value) is not None


def value_problem(o, rng) -> str:
    """Why literal `o` isn't a value of the datatype `rng` ("" if it is): 'is "abc", which isn't a number'."""
    if rng is None or not isinstance(o, Literal):
        return ""
    kind = DATATYPE_NAMES.get(rng, str(rng).rsplit("#", 1)[-1])
    dt = o.datatype or (RDF.langString if o.language else XSD.string)
    if dt == rng or rng in _COMPATIBLE.get(dt, ()):
        return "" if fits(str(o), dt) else f"is \"{o}\", which isn't a {DATATYPE_NAMES.get(dt, kind)}"
    if dt in (XSD.string, RDF.langString) and rng not in (XSD.string, RDF.langString):
        return f"is the text \"{o}\", but should be a {kind}"
    return f"is a {DATATYPE_NAMES.get(dt, str(dt).rsplit('#', 1)[-1])}, but should be a {kind}"


def literal_for(value: str, datatype) -> Literal:
    """A value as typed, as a literal of `datatype` (or plain text). Raises OntologyError if it doesn't fit."""
    value = value.strip()
    if datatype is None or datatype == XSD.string:
        return Literal(value)
    if datatype == RDF.langString:
        raise OntologyError("A text with a language: give it in the file, with its language tag.")
    if not fits(value, datatype):
        raise OntologyError(f"'{value}' isn't a {DATATYPE_NAMES.get(datatype, str(datatype).rsplit('#', 1)[-1])}.")
    return Literal(value, datatype=datatype)


def add_individual(config: Config, module_id: str, name: str = "", *, types: list[str], id: str = "", term: str = "",
                   definition: str = "", values: list[tuple[str, str]] | None = None, status: str = "draft",
                   same_as: list[str] | None = None, different_from: list[str] | None = None):
    """Add an individual (a named member of classes) in its own file. `values`: (property, value) pairs; the
    value of a relationship is another individual (id, name, prefix:id or IRI), else a value of the
    property's kind. With `term`, the individual is what that term names: it gets the term's names and
    definitions (in every language) unless given, and links to it with dcterms:subject."""
    from ..files.config import ID_PATTERN, reserved_id
    from ..files.names import slugify
    from ..files.project import load_project

    module = config.module(module_id)
    data = load_project(config).data
    refs = _Refs(config, data)
    concept = refs.term(term) if term else None
    if concept is not None and not name.strip():
        name = label(data, concept, config.default_language)
    if not name.strip():
        raise OntologyError("Give the individual a name (or the term it is).")
    if not types:
        raise OntologyError("Say which class it is a member of: --type <class>.")
    rid = id or slugify(name)
    if reserved_id(rid) or not ID_PATTERN.fullmatch(rid):
        raise OntologyError(f"The identifier '{rid}' may only contain letters, digits, dashes, dots and "
                            "underscores, and must start with a letter or digit.")
    s = URIRef(config.individuals_ns + rid)
    own = individuals(config, data)
    if (s, None, None) in data or any(individual_id(config, x).casefold() == rid.casefold() for x in own):
        raise OntologyError(f"There is already an individual '{rid}'.")
    path = config.root / resource_file(config, module, rid, INDIVIDUALS_DIR)
    if path.exists():
        raise OntologyError(f"{path.relative_to(config.root)} already exists.")
    g = Graph()
    g.add((s, RDF.type, OWL.NamedIndividual))
    for ref in types:
        g.add((s, RDF.type, refs.cls(ref)))
    _about_term(config, g, s, data, concept, definition)
    _common(config, g, s, module, name, definition, status)
    for prop_ref, value in values or []:
        prop = refs.prop(prop_ref)
        if property_kind(data, prop) == "object":
            target = refs._iri(value)
            if target is None:
                by = [x for x in own if individual_id(config, x) == value.strip()
                      or label(data, x, config.default_language).casefold() == value.strip().casefold()]
                if len(by) != 1:
                    raise OntologyError(f"Cannot find one individual called '{value}' (the value of {prop_ref}).")
                target = by[0]
            g.add((s, prop, target))
        else:
            g.add((s, prop, literal_for(value, data.value(prop, RDFS.range))))
    for p, refs_ in ((OWL.sameAs, same_as), (OWL.differentFrom, different_from)):
        for ref in refs_ or []:
            g.add((s, p, refs._iri(ref) or refs.individual(ref)))
    return _write(config, g, path)

