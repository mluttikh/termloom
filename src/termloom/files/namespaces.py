"""Namespaces and vocabulary constants used throughout termloom."""

from rdflib import Graph, Literal, Namespace
from rdflib.namespace import DCTERMS, FOAF, OWL, RDF, RDFS, SKOS, XSD

ADMS = Namespace("http://www.w3.org/ns/adms#")
ADMS_STATUS = Namespace("http://purl.org/adms/status/")
SH = Namespace("http://www.w3.org/ns/shacl#")
DCAT = Namespace("http://www.w3.org/ns/dcat#")
SCHEMA = Namespace("https://schema.org/")
PROV = Namespace("http://www.w3.org/ns/prov#")
# The OMG Commons annotation vocabulary: usageNote (a subproperty of skos:note) holds a usage rule (R9.1).
CMNS_AV = Namespace("https://www.omg.org/spec/Commons/AnnotationVocabulary/")

STANDARD_PREFIXES: dict[str, str] = {
    "adms": str(ADMS),
    "admsstatus": str(ADMS_STATUS),
    "cmns-av": str(CMNS_AV),
    "dcat": str(DCAT),
    "dcterms": str(DCTERMS),
    "owl": str(OWL),
    "prov": str(PROV),
    "rdf": str(RDF),
    "rdfs": str(RDFS),
    "schema": str(SCHEMA),
    "sh": str(SH),
    "skos": str(SKOS),
    "xsd": str(XSD),
}

# Friendly status names <-> ADMS status IRIs.
STATUSES = {
    "draft": ADMS_STATUS.UnderDevelopment,
    "approved": ADMS_STATUS.Completed,
    "deprecated": ADMS_STATUS.Deprecated,
    "withdrawn": ADMS_STATUS.Withdrawn,
}
STATUS_NAMES = {v: k for k, v in STATUSES.items()}

MAPPING_PROPERTIES = {
    SKOS.exactMatch: "Exact match",
    SKOS.closeMatch: "Close match",
    SKOS.broadMatch: "Broader match",
    SKOS.narrowMatch: "Narrower match",
    SKOS.relatedMatch: "Related match",
    RDFS.seeAlso: "See also",
}

def declarations(g: Graph) -> Graph:
    """The declarations of the borrowed properties `g` uses that ontology tools don't know (cmns-av:usageNote):
    for downloads and merged files, so Protégé shows it as an annotation property and tools that apply RDFS find
    the text as a skos:note. Not in term files (split drops them again), and never fetched from omg.org."""
    out = Graph()
    usage = CMNS_AV.usageNote
    if next(g.triples((None, usage, None)), None) is not None:
        out.add((usage, RDF.type, OWL.AnnotationProperty))
        out.add((usage, RDFS.subPropertyOf, SKOS.note))
        out.add((usage, RDFS.label, Literal("usage note", lang="en")))
        out.add((usage, SKOS.definition, Literal("note that provides information about how a given resource is used "
                                                 "or may be extended", lang="en")))
    quoted = CMNS_AV.directSource
    if next(g.triples((None, quoted, None)), None) is not None:  # tools that don't know it find a dcterms:source
        out.add((quoted, RDF.type, OWL.AnnotationProperty))
        out.add((quoted, RDFS.subPropertyOf, DCTERMS.source))
        out.add((quoted, RDFS.label, Literal("direct source", lang="en")))
    adapted = CMNS_AV.adaptedFrom  # a class with a definition of its own names the term (editor/follow.js)
    if next(g.triples((None, adapted, None)), None) is not None:
        out.add((adapted, RDF.type, OWL.AnnotationProperty))
        out.add((adapted, RDFS.subPropertyOf, DCTERMS.source))
        out.add((adapted, RDFS.label, Literal("adapted from", lang="en")))
    if next(g.triples((None, FOAF.focus, None)), None) is not None:  # from a term to the thing (ontology.py focus)
        out.add((FOAF.focus, RDF.type, OWL.ObjectProperty))
        out.add((FOAF.focus, RDFS.label, Literal("focus", lang="en")))
    return out


__all__ = [
    "ADMS",
    "ADMS_STATUS",
    "CMNS_AV",
    "DCAT",
    "DCTERMS",
    "MAPPING_PROPERTIES",
    "OWL",
    "PROV",
    "RDF",
    "RDFS",
    "SCHEMA",
    "SH",
    "SKOS",
    "STANDARD_PREFIXES",
    "STATUSES",
    "STATUS_NAMES",
    "XSD",
    "declarations",
]
