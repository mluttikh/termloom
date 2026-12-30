"""Canonical, deterministic Turtle serialization.

The same graph always produces the same bytes, so a one-term change is a small,
readable Git diff. Rules:

* only prefixes that are used are declared, sorted by prefix name;
* subjects are sorted (ontology and concept-scheme headers first, then by IRI);
* predicates follow a fixed, human-friendly order, then alphabetical;
* objects are sorted (IRIs, then literals by language and text, then blank nodes);
* blank nodes used once are written inline as ``[ ... ]``, RDF lists as ``( ... )``;
* one predicate per line, extra objects on their own line.
"""

from __future__ import annotations

import re
from collections import Counter

import rdflib
from rdflib import BNode, Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, OWL, RDF, RDFS, SKOS, XSD

from .namespaces import ADMS, CMNS_AV, DCAT, SH

INDENT = "    "



def keep_literals() -> None:
    """Keep literals as they are written: rdflib would otherwise rewrite some of them while reading, such as
    "2024-11-20T10:15:00Z" to "2024-11-20T10:15:00+00:00" or "01"^^xsd:integer to "1", so that formatting a
    file changes its data. The browser editor (turtle.js) keeps them too. A global setting of rdflib, which
    pyshacl switches back after validating, so it is set again before reading."""
    setattr(rdflib, "NORMALIZE_LITERALS", False)  # noqa: B010 (typed as always True)


keep_literals()

PREDICATE_ORDER = [
    RDF.type,
    SKOS.prefLabel,
    RDFS.label,
    DCTERMS.title,
    SKOS.altLabel,
    SKOS.hiddenLabel,
    SKOS.definition,
    CMNS_AV.directSource,
    CMNS_AV.adaptedFrom,
    DCTERMS.source,
    DCTERMS.description,
    RDFS.comment,
    SKOS.scopeNote,
    CMNS_AV.usageNote,
    SKOS.example,
    SKOS.broader,
    RDFS.subClassOf,
    SKOS.narrower,
    SKOS.related,
    SKOS.topConceptOf,
    SKOS.hasTopConcept,
    SKOS.inScheme,
    SKOS.exactMatch,
    SKOS.closeMatch,
    SKOS.broadMatch,
    SKOS.narrowMatch,
    SKOS.relatedMatch,
    RDFS.seeAlso,
    ADMS.status,
    OWL.deprecated,
    DCTERMS.isReplacedBy,
    SKOS.notation,
    SKOS.note,
    SKOS.editorialNote,
    SKOS.changeNote,
    SKOS.historyNote,
    DCTERMS.creator,
    DCTERMS.contributor,
    DCAT.contactPoint,
    DCTERMS.created,
    DCTERMS.modified,
    SH.targetClass,
    SH.path,
    SH.name,
    SH.description,
]
_PRED_RANK = {p: i for i, p in enumerate(PREDICATE_ORDER)}

_HEADER_TYPES = {OWL.Ontology: 0, SKOS.ConceptScheme: 1}

_PN_LOCAL = re.compile(r"^(?:[A-Za-z0-9_](?:[A-Za-z0-9_.\-]*[A-Za-z0-9_\-])?)?$")
_INTEGER = re.compile(r"^[+-]?\d+$")
_DECIMAL = re.compile(r"^[+-]?\d*\.\d+$")


def _escape(text: str, long: bool) -> str:
    text = text.replace("\\", "\\\\").replace('"', '\\"')
    if not long:
        text = text.replace("\n", "\\n").replace("\r", "\\r").replace("\t", "\\t")
    return text


class _Writer:
    def __init__(self, graph: Graph, prefixes: dict[str, str], languages: list[str]):
        self.g = graph
        # Longest namespace first so the most specific prefix wins.
        self.prefixes = sorted(prefixes.items(), key=lambda kv: (-len(kv[1]), kv[0]))
        self.used: set[str] = set()
        self.lang_rank = {lang: i for i, lang in enumerate(languages)}
        self.refs = Counter(o for o in graph.objects() if isinstance(o, BNode))
        self.labels: dict[BNode, str] = {}
        self._iris: dict[URIRef, tuple[str, str | None]] = {}  # each IRI written, and the prefix it used

    # -- terms ---------------------------------------------------------------
    def iri(self, uri, record: bool = True) -> str:
        hit = self._iris.get(uri)
        if hit is None:
            hit = self._iris[uri] = self._shorten(str(uri))
        text, prefix = hit
        if record and prefix is not None:
            self.used.add(prefix)
        return text

    def _shorten(self, s: str) -> tuple[str, str | None]:
        for prefix, ns in self.prefixes:
            if s.startswith(ns):
                local = s[len(ns) :]
                if _PN_LOCAL.match(local):
                    return f"{prefix}:{local}", prefix
        return f"<{s}>", None

    def literal(self, lit: Literal) -> str:
        lex = str(lit)
        dt = lit.datatype
        if lit.language:
            return self._quote(lex) + "@" + lit.language
        if dt is None or dt == XSD.string:
            return self._quote(lex)
        if dt == XSD.boolean and lex in ("true", "false"):
            return lex
        if dt == XSD.integer and _INTEGER.match(lex):
            return lex
        if dt == XSD.decimal and _DECIMAL.match(lex):
            return lex
        return self._quote(lex) + "^^" + self.iri(dt)

    @staticmethod
    def _quote(lex: str) -> str:
        if "\n" in lex:
            return '"""' + _escape(lex, long=True) + '"""'
        return '"' + _escape(lex, long=False) + '"'

    # -- blank nodes ---------------------------------------------------------
    def inlinable(self, b: BNode) -> bool:
        return self.refs[b] == 1

    def as_list(self, b: BNode) -> list | None:
        """Return the items if ``b`` heads a well-formed RDF list that can be inlined."""
        items, node, seen = [], b, set()
        while node != RDF.nil:
            if not isinstance(node, BNode) or node in seen:
                return None
            seen.add(node)
            preds = list(self.g.predicate_objects(node))
            if sorted(str(p) for p, _ in preds) != sorted([str(RDF.first), str(RDF.rest)]):
                return None
            if node is not b and self.refs[node] != 1:
                return None
            items.append(self.g.value(node, RDF.first))
            node = self.g.value(node, RDF.rest)
        return items

    def obj(self, o, indent: int, stack: frozenset) -> str:
        if isinstance(o, URIRef):
            return self.iri(o)
        if isinstance(o, Literal):
            return self.literal(o)
        if isinstance(o, BNode):
            if o in stack or not self.inlinable(o):
                return self.label(o)
            items = self.as_list(o)
            if items is not None:
                return self.collection(items, indent, stack | {o})
            body = self.predicate_lines(o, indent + 1, stack | {o})
            if not body:
                return "[]"
            pad = INDENT * indent
            return "[\n" + " ;\n".join(body) + "\n" + pad + "]"
        raise TypeError(f"Unsupported term {o!r}")

    def collection(self, items: list, indent: int, stack: frozenset) -> str:
        if not items:
            return "()"
        if not any(isinstance(i, BNode) for i in items):
            return "( " + " ".join(self.obj(i, indent, stack) for i in items) + " )"
        pad = INDENT * (indent + 1)
        inner = "\n".join(pad + self.obj(i, indent + 1, stack) for i in items)
        return "(\n" + inner + "\n" + INDENT * indent + ")"

    def label(self, b) -> str:
        if b not in self.labels:
            self.labels[b] = f"_:b{len(self.labels)}"
        return self.labels[b]

    # -- sorting -------------------------------------------------------------
    def object_key(self, o, rendered: str):
        if isinstance(o, URIRef):
            return (0, 0, rendered)
        if isinstance(o, Literal):
            lang = o.language or ""
            return (1, self.lang_rank.get(lang, len(self.lang_rank)), lang + "\x00" + rendered)
        return (2, 0, rendered)

    def predicate_key(self, p):
        return (_PRED_RANK.get(p, len(_PRED_RANK)), self.iri(p, record=False))

    # -- blocks --------------------------------------------------------------
    def predicate_lines(self, s, indent: int, stack: frozenset) -> list[str]:
        pad = INDENT * indent
        lines = []
        for p in sorted(set(self.g.predicates(s)), key=self.predicate_key):
            verb = "a" if p == RDF.type else self.iri(p)
            objs = list(self.g.objects(s, p))
            # Sort on a stable rendering (indent 0), then render in place.
            keyed = sorted(objs, key=lambda o: self.object_key(o, self._probe(o, stack)))
            first = self.obj(keyed[0], indent, stack)
            rest = [pad + INDENT + self.obj(o, indent + 1, stack) for o in keyed[1:]]
            lines.append(pad + verb + " " + ",\n".join([first, *rest]))
        return lines

    def _probe(self, o, stack: frozenset) -> str:
        if isinstance(o, BNode):
            saved_used, saved_labels = set(self.used), dict(self.labels)
            text = self.obj(o, 0, stack)
            self.used, self.labels = saved_used, saved_labels
            return text
        return self.obj(o, 0, stack)

    def subject_key(self, s):
        types = set(self.g.objects(s, RDF.type))
        rank = min((_HEADER_TYPES.get(t, 9) for t in types), default=9)
        if isinstance(s, BNode):
            return (rank, 1, self._probe_subject(s))
        return (rank, 0, str(s))

    def _probe_subject(self, s: BNode) -> str:
        saved_used, saved_labels = set(self.used), dict(self.labels)
        text = "\n".join(self.predicate_lines(s, 1, frozenset({s})))
        self.used, self.labels = saved_used, saved_labels
        return text

    def write(self) -> str:
        subjects = set(self.g.subjects())
        top = [s for s in subjects if not (isinstance(s, BNode) and self.inlinable(s))]
        blocks = []
        for s in sorted(top, key=self.subject_key):
            head = self.iri(s) if isinstance(s, URIRef) else self.label(s)
            body = self.predicate_lines(s, 1, frozenset({s}))
            blocks.append(head + "\n" + " ;\n".join(body) + " .\n")
        header = "".join(
            f"@prefix {p}: <{ns}> .\n" for p, ns in sorted(self.prefixes) if p in self.used
        )
        return header + ("\n" if header and blocks else "") + "\n".join(blocks)


def serialize(graph: Graph, prefixes: dict[str, str], languages: list[str] | None = None) -> str:
    """Serialize ``graph`` to canonical Turtle."""
    if len(graph) == 0:
        return ""
    return _Writer(graph, prefixes, languages or []).write()


def parse_turtle(text: str, source: str = "<string>") -> Graph:
    keep_literals()
    g = Graph(bind_namespaces="none")
    g.parse(data=text, format="turtle", publicID=None)
    return g


def file_prefixes(graph: Graph) -> dict[str, str]:
    return {p: str(ns) for p, ns in graph.namespaces() if p}


_LOCAL = re.compile(r"[A-Za-z_][\w.-]*", re.ASCII)


def to_jsonld(triples, prefixes: dict[str, str]) -> dict:
    """The triples as JSON-LD, the way the editor writes it (turtle.js toJsonLd): one node per subject, short
    names where a prefix fits, in order. Much faster than rdflib's JSON-LD writer, for a whole vocabulary."""
    by_length = sorted(((p, str(ns)) for p, ns in prefixes.items() if p), key=lambda x: -len(x[1]))
    used: dict[str, str] = {}
    memo: dict[str, str] = {}

    def short(v: str) -> str:
        out = memo.get(v)
        if out is None:
            out = v
            for p, ns in by_length:
                if v.startswith(ns):
                    local = v[len(ns):]
                    if _LOCAL.fullmatch(local) and not local.endswith("."):
                        used[p] = ns
                        out = f"{p}:{local}"
                        break
            memo[v] = out
        return out

    def ident(t) -> str:
        return f"_:{t}" if isinstance(t, BNode) else short(str(t))

    nodes: dict[str, dict] = {}
    rdf_type = str(RDF.type)
    for s_, p_, o in triples:
        key = ident(s_)
        node = nodes.setdefault(key, {"@id": key})
        if str(p_) == rdf_type and not isinstance(o, Literal):
            prop, value = "@type", ident(o)
        else:
            prop = short(str(p_))
            if isinstance(o, Literal):
                value = ({"@value": str(o), "@language": o.language} if o.language else
                         {"@value": str(o), "@type": short(str(o.datatype))} if o.datatype else str(o))
            else:
                value = {"@id": ident(o)}
        old = node.get(prop)
        if old is None:
            node[prop] = value
        elif isinstance(old, list):
            old.append(value)
        else:
            node[prop] = [old, value]
    # In order (rdflib's order changes from run to run): nodes by id, then @id, @type and the properties by
    # name, and the values of a property by their text.
    graph = []
    for k in sorted(nodes):
        node = nodes[k]
        for value in node.values():
            if isinstance(value, list):
                value.sort(key=_value_key)
        graph.append({p: node[p] for p in sorted(node, key=lambda p: (p != "@id", p != "@type", p))})
    return {"@context": dict(sorted(used.items())), "@graph": graph}


def _value_key(value) -> tuple:
    if isinstance(value, str):
        return (0, value, "")
    return (1, value.get("@id") or value.get("@value", ""), value.get("@language") or value.get("@type") or "")
