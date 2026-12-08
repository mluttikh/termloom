"""Business codes: a term's skos:notation, such as ROAD for Road transport.

A code belongs to a code system, written as the notation's datatype, as SKOS intends:
"ROAD"^^acme:transport-codes. A code system is a datatype the project declares (rdfs:Datatype, with a
name), usually in its module's _scheme.ttl::

    acme:transport-codes a rdfs:Datatype ;
        rdfs:label "Transport codes"@en ;
        rdfs:isDefinedBy acme:shipping .

A code without a datatype (or with an XML Schema one) is in no system. Codes are what data stores for a
term: the ontology digest carries them, and data tools make their code lists from them. The checks are in the
engine (editor/checks.js); the browser editor reads and writes codes the same way (editor/codes.js).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from rdflib import RDF, RDFS, SKOS, XSD, Graph, Literal, URIRef
from rdflib.namespace import OWL

from .config import Config

NOTATION = SKOS.notation
_NOT_SYSTEMS = (OWL.onDatatype, OWL.equivalentClass, OWL.unionOf, OWL.oneOf)
_LANG_STRING = RDF.langString


@dataclass(frozen=True, order=True)
class Code:
    system: str  # the code system's IRI, "" for none
    code: str


@dataclass
class CodeSystem:
    iri: str
    id: str
    labels: dict[str, str] = field(default_factory=dict)
    definition: str = ""
    module: str = ""

    def name(self, lang: str, main: str) -> str:
        return self.labels.get(lang) or self.labels.get(main) or self.labels.get("") or \
            next(iter(self.labels.values()), "") or self.id


def system_of(o) -> str:
    """The code system of a notation (a literal): its datatype, or "" (XML Schema types are none)."""
    dt = getattr(o, "datatype", None)
    if dt is None or str(dt).startswith(str(XSD)) or dt == _LANG_STRING:
        return ""
    return str(dt)


def codes_from(objects) -> list[Code]:
    """The codes among literals (the objects of skos:notation), sorted, without repeats."""
    return sorted({Code(system_of(o), str(o)) for o in objects if isinstance(o, Literal) and str(o).strip()})


def codes_of(g: Graph, s) -> list[Code]:
    return codes_from(g.objects(s, NOTATION))


def code_literal(code: str, system: str = "") -> Literal:
    return Literal(code.strip(), datatype=URIRef(system)) if system else Literal(code.strip())


def is_code_system(g: Graph, node, base_iri: str) -> bool:
    """A named datatype of the project's (under its base IRI) that is not a restricted or combined one."""
    return isinstance(node, URIRef) and str(node).startswith(base_iri) and (node, RDF.type, RDFS.Datatype) in g \
        and not any(g.value(node, p) is not None for p in _NOT_SYSTEMS)


def code_systems(g: Graph, cfg: Config) -> list[CodeSystem]:
    """The code systems a graph declares, by IRI."""
    base = cfg.base_iri
    schemes = {cfg.scheme_iri(m.id): m.id for m in cfg.modules}
    out = []
    for s in set(g.subjects(RDF.type, RDFS.Datatype)):
        if not is_code_system(g, s, base):
            continue
        labels: dict[str, str] = {}
        for p in (RDFS.label, SKOS.prefLabel):
            for o in sorted(g.objects(s, p), key=str):
                if isinstance(o, Literal):
                    labels.setdefault(o.language or "", str(o))
        definition = next((str(o) for p in (SKOS.definition, RDFS.comment) for o in sorted(g.objects(s, p), key=str)
                           if isinstance(o, Literal) and (o.language or "") in (cfg.default_language, "")), "")
        module = next((schemes[str(o)] for o in g.objects(s, RDFS.isDefinedBy) if str(o) in schemes), "")
        out.append(CodeSystem(str(s), str(s)[len(base):], labels, definition, module))
    return sorted(out, key=lambda x: x.iri)


# -- in the spreadsheet: "ROAD (Transport codes); R (Short codes); X" ---------------------------------------


def system_refs(systems: list[CodeSystem], main: str) -> dict[str, str]:
    """How the sheet names each system: its name if no other system has it, else its identifier."""
    count: dict[str, int] = {}
    for s in systems:
        n = s.name(main, main).lower()
        count[n] = count.get(n, 0) + 1
    return {s.iri: (s.name(main, main) if count[s.name(main, main).lower()] == 1 else s.id) for s in systems}


def codes_cell(codes: list[Code], refs: dict[str, str]) -> str:
    """A term's codes as one cell: "CODE (system)", or "CODE" for one in no system; sorted."""
    return "; ".join(sorted(f"{c.code} ({refs.get(c.system, c.system)})" if c.system else c.code for c in codes))


_ITEM = re.compile(r"^(.*?)\s*\(([^()]*)\)$")


def parse_codes(items: list[str], resolve) -> tuple[list[Code], str]:
    """The codes of a cell's items, and "" ; or [] and the name of a system `resolve` can't find."""
    out = []
    for item in items:
        m = _ITEM.match(item)
        if not m:
            out.append(Code("", item))
            continue
        system = resolve(m.group(2).strip())
        if not system:
            return [], m.group(2).strip()
        if m.group(1).strip():
            out.append(Code(system, m.group(1).strip()))
    return sorted(set(out)), ""


def system_resolver(systems: list[CodeSystem], cfg: Config):
    """Systems by what a person may call them: name (any language), identifier, prefix:identifier or IRI."""
    by_text = {k.lower(): s.iri for s in systems for k in (s.iri, s.id, f"{cfg.prefix}:{s.id}")}
    names: dict[str, str | None] = {}
    for s in systems:
        for n in s.labels.values():
            k = n.lower()
            names[k] = None if k in names and names[k] != s.iri else s.iri

    def resolve(text: str) -> str | None:
        k = text.strip().lower()
        hit = by_text.get(k) or names.get(k)
        if hit:
            return hit
        return text.strip() if re.fullmatch(r"https?://\S+", text.strip()) else None

    return resolve
