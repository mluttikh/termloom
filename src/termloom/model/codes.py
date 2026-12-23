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

from dataclasses import dataclass, field

from rdflib import RDF, RDFS, SKOS, XSD, Graph, Literal, URIRef
from rdflib.namespace import OWL

from ..files.config import Config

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
