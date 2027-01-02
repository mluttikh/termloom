"""A SKOS vocabulary that was made elsewhere, as the files of a new project (`termloom init --from`; apps/bring.py writes them).

Every address stays as it was. What is written in another form than termloom's is repaired, and counted; what changes the meaning
is left as it is, for a person; and what has no place in a project is left out, and listed. So each statement of the file is kept,
changed or left out, and `Plan` says which. Words only: classes and properties are left out.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.namespace import DC, DCTERMS, FOAF, OWL, RDF, RDFS, SKOS, XSD, Namespace
from rdflib.term import Node

from ..files.config import ID_PATTERN, ConfigError, Credit, iri_problem, reserved_id
from ..files.names import slugify
from ..files.namespaces import ADMS, SCHEMA, STATUS_NAMES, STATUSES
from ..model.groups import is_group, members
from .bundle import _closure

XL = Namespace("http://www.w3.org/2008/05/skos-xl#")
NAMES = (SKOS.prefLabel, SKOS.altLabel, SKOS.hiddenLabel)
TEXTS = (*NAMES, SKOS.definition, SKOS.scopeNote, SKOS.example, SKOS.note, SKOS.historyNote, SKOS.editorialNote, SKOS.changeNote)
TITLES = (SKOS.prefLabel, DCTERMS.title, RDFS.label, DC.title)
ABOUTS = (SKOS.definition, DCTERMS.description, DC.description, RDFS.comment)
CALLED = (FOAF.name, SCHEMA.name, URIRef("http://schema.org/name"), SKOS.prefLabel, RDFS.label, DCTERMS.title)  # a person or an organization
VERSION = (OWL.versionInfo, OWL.versionIRI, OWL.priorVersion, DCTERMS.modified)
LINKS = (SKOS.exactMatch, SKOS.closeMatch, SKOS.broadMatch, SKOS.narrowMatch, SKOS.relatedMatch)
PLAIN = {"scheme", "conceptscheme", "concept-scheme", "index", "vocabulary", "thesaurus"}  # a last part that says nothing of the subject
LICENSE_TOO = ("https://schema.org/license", "http://schema.org/license", "http://creativecommons.org/ns#license")
LICENSES = (  # the name of a license by its address
    (r"creativecommons\.org/publicdomain/zero/1\.0", "CC0 1.0"), (r"creativecommons\.org/licenses/([a-z-]+)/(\d\.\d)", "CC {0} {1}"),
    (r"opendatacommons\.org/licenses/by", "ODC-By"), (r"opendatacommons\.org/licenses/odbl", "ODbL"),
    (r"opendatacommons\.org/licenses/pddl", "PDDL"), (r"apache\.org/licenses/LICENSE-2\.0", "Apache 2.0"))
FEW = 0.1  # the part of the terms that may be left out because their address doesn't fit (or two, in a small file)


class NotBrought(ConfigError):
    """This file can't become a project: why, and what to do."""


@dataclass
class ModuleIn:
    id: str
    iri: URIRef
    title: str
    description: str = ""
    made: bool = False  # the file had no such scheme


@dataclass
class Plan:
    graph: Graph  # what the project's files say
    base_iri: str
    prefix: str  # the file's own short name for base_iri, or ""
    title: str
    description: str
    modules: list[ModuleIn]
    home: dict[Node, str]  # a term, group or module -> the id of its module
    languages: list[str]
    terms: int = 0
    groups: int = 0
    links: int = 0  # to other vocabularies
    no_status: list[str] = field(default_factory=list)
    license: Credit | None = None
    creators: list[Credit] = field(default_factory=list)
    contributors: list[Credit] = field(default_factory=list)
    publisher: Credit | None = None
    created: str = ""
    changed: dict[str, list[str]] = field(default_factory=dict)  # what was done -> each one that it was done to
    left_out: dict[str, list[str]] = field(default_factory=dict)
    decide: dict[str, list[str]] = field(default_factory=dict)
    gone: set[tuple] = field(default_factory=set)  # the statements that aren't in the project, each explained above
    new: set[tuple] = field(default_factory=set)  # those that the file didn't have

    def drop(self, t: tuple) -> None:
        self.graph.remove(t)
        self.gone.add(t)

    def put(self, t: tuple) -> None:
        if t not in self.graph:
            self.graph.add(t)
            self.new.add(t)

    def name(self, s: Node) -> str:
        """As a list shows it: its name, and its address."""
        label = text_of(self.graph, s, (SKOS.prefLabel, RDFS.label, FOAF.name), self.languages[0] if self.languages else "")
        return f"{label} ({s})" if label else str(s)


def text_of(g: Graph, s: Node, properties: Iterable[URIRef], lang: str) -> str:
    """The first of these texts that `s` has, in `lang` if there is one."""
    for p in properties:
        found = sorted((o for o in g.objects(s, p) if isinstance(o, Literal)), key=lambda o: (o.language != lang, bool(o.language), str(o)))
        if found:
            return " ".join(str(found[0]).split())
    return ""


def plain(g: Graph) -> Graph:
    """A text with the type xsd:string is the same as one without."""
    out = Graph()
    for prefix, ns in g.namespaces():
        out.bind(prefix, ns)
    for s, p, o in g:
        out.add((s, p, Literal(str(o)) if isinstance(o, Literal) and o.datatype == XSD.string else o))
    return out


def start_of(iri: str) -> str:
    """An address without its last part."""
    return iri[:max(iri.rfind("/"), iri.rfind("#")) + 1]


def _described(g: Graph) -> set[Node]:
    """What a project has files for. The names of anything else, and the notes inside a statement, stay as they are."""
    return {s for t in (SKOS.Concept, SKOS.ConceptScheme, SKOS.Collection, SKOS.OrderedCollection, XL.Label) for s in g.subjects(RDF.type, t)}


def untagged(g: Graph) -> int:
    """How many names and notes don't say which language they are in."""
    ours = _described(g)
    return sum(1 for p in (*TEXTS, XL.literalForm) for s, o in g.subject_objects(p)
               if s in ours and isinstance(o, Literal) and not o.language and o.datatype in (None, XSD.string))


def without_status(g: Graph) -> int:
    return sum(1 for c in set(g.subjects(RDF.type, SKOS.Concept)) if not _status(g, c))


def _status(g: Graph, c: Node) -> str:
    if (c, OWL.deprecated, Literal(True)) in g:
        return "deprecated"
    return next((name for o in g.objects(c, ADMS.status) for iri, name in STATUS_NAMES.items() if o == iri), "")


def plan(source: Graph, name: str, *, title: str = "", base_iri: str = "", language: str = "", in_use: bool = False) -> Plan:
    """`name`: that of the file, for a vocabulary without a title. `language`: of names that don't say it, and the project's first.
    `in_use`: people use the terms already, so one with a definition is approved."""
    p = Plan(plain(source), "", "", "", "", [], {}, [])
    _plain_names(p)
    _types(p)
    g = p.graph
    concepts = {s for s in g.subjects(RDF.type, SKOS.Concept) if isinstance(s, URIRef)}
    classes = {s for t in (OWL.Class, RDFS.Class) for s in g.subjects(RDF.type, t) if isinstance(s, URIRef)} - concepts
    if not concepts:
        raise NotBrought("There are no terms in this file (skos:Concept). " + (
            "It is an ontology: 'termloom external add' keeps a copy beside a project, to read and to link to." if classes else
            "It must be a SKOS vocabulary."))
    if len(classes) > len(concepts):
        raise NotBrought(f"This file is mostly an ontology: {len(classes)} classes and {len(concepts)} terms. Only terms come in with "
                         "--from. 'termloom external add' keeps a copy of an ontology beside a project.")
    p.base_iri = base_iri or Counter(start_of(str(c)) for c in concepts).most_common(1)[0][0]
    if problem := iri_problem(p.base_iri):
        raise NotBrought(f"The start of the addresses {problem}")
    concepts = _own(p, concepts)
    _language(p, concepts, language)
    _tidy_names(p)
    _links(p)
    _modules(p, concepts, title or "", name)
    _home(p, concepts)
    _statuses(p, concepts, in_use)
    _facts(p)
    _rest(p, concepts)
    p.terms = len(concepts)
    p.links = sum(1 for q in LINKS for _ in g.triples((None, q, None)))
    if not any(c in p.home and (c, SKOS.definition, None) in g for c in concepts):
        p.decide["no term has a definition"] = []
    return p


def _say(where: dict[str, list[str]], what: str, which: str) -> None:
    where.setdefault(what, []).append(which)


def _plain_names(p: Plan) -> None:
    """SKOS-XL gives a name an address of its own; termloom has ordinary names."""
    g = p.graph
    labels = set()
    for xl, skos in ((XL.prefLabel, SKOS.prefLabel), (XL.altLabel, SKOS.altLabel), (XL.hiddenLabel, SKOS.hiddenLabel)):
        for s, label in list(g.subject_objects(xl)):
            labels.add(label)
            p.drop((s, xl, label))
            for text in g.objects(label, XL.literalForm):
                p.put((s, skos, text))
    labels |= set(g.subjects(RDF.type, XL.Label))
    for label in sorted(labels, key=str):
        said = sorted({str(q) for _, q, _ in g.triples((label, None, None)) if q not in (RDF.type, XL.literalForm)})
        text = next(iter(g.objects(label, XL.literalForm)), "")
        what = "addresses of names (SKOS-XL); the names themselves are kept"
        _say(p.left_out, what, f"{text}{'' if isinstance(label, BNode) else f' ({label})'}" + (f", with {', '.join(said)}" if said else ""))
        for t in [*_closure(g, label)] if isinstance(label, BNode) else [*g.triples((label, None, None))]:
            p.drop(t)
        for t in list(g.triples((None, None, label))):
            p.drop(t)


def _types(p: Plan) -> None:
    """What SKOS infers: who is in the hierarchy is a term, also when the file doesn't say so."""
    g = p.graph
    terms = {x for q in (SKOS.broader, SKOS.narrower) for s, o in g.subject_objects(q) for x in (s, o)} \
        | set(g.objects(None, SKOS.hasTopConcept)) | set(g.subjects(SKOS.topConceptOf, None))
    for s in sorted(terms, key=str):
        if isinstance(s, URIRef) and (s, SKOS.prefLabel, None) in g and (s, RDF.type, SKOS.Concept) not in g:
            p.put((s, RDF.type, SKOS.Concept))
            _say(p.changed, "terms that the file didn't call a term", p.name(s))


def _own(p: Plan, concepts: set) -> set:
    """The terms that can have a file: their address starts as the others do, and its last part can be the name of a file."""
    g, base = p.graph, p.base_iri
    bad = {c for c in concepts if not str(c).startswith(base) or not ID_PATTERN.fullmatch(str(c)[len(base):]) or reserved_id(str(c)[len(base):])}
    if len(bad) > max(2, FEW * len(concepts)):
        slash = sum(1 for c in bad if str(c).startswith(base) and "/" in str(c)[len(base):])
        raise NotBrought(f"{len(bad)} of the {len(concepts)} terms have an address that termloom can't keep, such as {min(bad, key=str)}. It must be "
                         f"{base} and then one name of letters, digits, '-', '_' or '.'" + (", without a slash" if slash else "") + ".")
    seen: dict[str, Node] = {}
    for c in sorted(concepts - bad, key=str):
        if (other := seen.setdefault(str(c).lower(), c)) != c:
            raise NotBrought(f"{other} and {c} differ only in capitals. Each term has a file, and on Windows and a Mac those two are the same file.")
    for c in sorted(bad, key=str):
        _say(p.left_out, f"terms with an address that doesn't fit: {base} and then one name", p.name(c))
        for t in _closure(g, c):
            p.drop(t)
    return concepts - bad


def _language(p: Plan, concepts: set, language: str) -> None:
    g = p.graph
    count = Counter(o.language for c in concepts for o in g.objects(c, SKOS.prefLabel) if isinstance(o, Literal) and o.language)
    used = Counter(o.language for q in TEXTS for o in g.objects(None, q) if isinstance(o, Literal) and o.language)
    first = language.lower() or max(sorted(count), key=lambda x: (count[x], x == "en"), default="en")
    p.languages = [first, *sorted((x for x in used if x != first), key=lambda x: (-used[x], x))]
    ours = _described(g)
    for q in TEXTS:
        for s, o in list(g.subject_objects(q)):
            if s in ours and isinstance(o, Literal) and not o.language and o.datatype is None:
                p.drop((s, q, o))
                p.put((s, q, Literal(str(o), lang=first)))
                _say(p.changed, f"names and notes without a language, now '{first}'", f"{o} ({s})")


def _tidy_names(p: Plan) -> None:
    g = p.graph
    ours = _described(g)
    for q in NAMES:
        for s, o in list(g.subject_objects(q)):
            if s in ours and isinstance(o, Literal) and (tidy := " ".join(str(o).split())) != str(o):
                p.drop((s, q, o))
                if tidy:
                    p.put((s, q, Literal(tidy, lang=o.language, datatype=o.datatype)))
                _say(p.changed, "names with spaces around them, or two in a row", f"{tidy} ({s})")
    for more, before in ((SKOS.altLabel, (SKOS.prefLabel,)), (SKOS.hiddenLabel, (SKOS.prefLabel, SKOS.altLabel))):
        for s, o in list(g.subject_objects(more)):
            if s in ours and any((s, q, o) in g for q in before):
                p.drop((s, more, o))
                _say(p.changed, "other names that are the same as the name; once is enough", f"{o} ({s})")


def _links(p: Plan) -> None:
    """Links that go down become links that go up, which say the same. They come back in what the project publishes."""
    g = p.graph
    for down, up in ((SKOS.narrower, SKOS.broader), (SKOS.hasTopConcept, SKOS.topConceptOf)):
        for a, b in list(g.subject_objects(down)):
            g.remove((a, down, b))
            p.put((b, up, a))


def _modules(p: Plan, concepts: set, title: str, name: str) -> None:
    g, lang = p.graph, p.languages[0]
    schemes = {s for s in g.subjects(RDF.type, SKOS.ConceptScheme) if isinstance(s, URIRef)}
    schemes |= {o for c in concepts for q in (SKOS.inScheme, SKOS.topConceptOf) for o in g.objects(c, q)
                if isinstance(o, URIRef) and ((o, None, None) in g or not schemes)}
    size = Counter(o for c in concepts for o in {*g.objects(c, SKOS.inScheme), *g.objects(c, SKOS.topConceptOf)})
    for s in [s for s in schemes if not size[s]]:  # a part without terms here
        schemes.discard(s)
        _say(p.left_out, "schemes without a term in this file", p.name(s))
        for t in _closure(g, s):
            p.drop(t)
    main = text_of(g, max(schemes, key=lambda s: (size[s], str(s))), TITLES, lang) if schemes else ""
    header = next((s for s in g.subjects(RDF.type, OWL.Ontology)), None)
    p.title = title or (text_of(g, header, TITLES, lang) if header is not None else "") or main \
        or re.sub(r"[-_]+", " ", name).strip().capitalize() or "Vocabulary"
    taken = {str(c)[len(p.base_iri):].lower() for c in concepts}
    if not schemes:
        mid = _free(slugify(p.title), taken)
        made = URIRef(p.base_iri + mid)
        schemes = {made}
        size[made] = len(concepts)
        p.put((made, RDF.type, SKOS.ConceptScheme))
        p.modules.append(ModuleIn(mid, made, p.title, made=True))
        _say(p.changed, "vocabulary without an address of its own (skos:ConceptScheme); termloom made one", str(made))
    else:
        for s in sorted(schemes, key=lambda s: (-size[s], str(s))):
            its = text_of(g, s, TITLES, lang)
            last = str(s)[len(p.base_iri):] if str(s).startswith(p.base_iri) else ""
            mid = last if ID_PATTERN.fullmatch(last) and not reserved_id(last) and last.lower() not in taken and last.lower() not in PLAIN else \
                _free(slugify(its or re.split(r"[/#]", str(s).rstrip("/#"))[-1]), taken)
            taken.add(mid.lower())
            p.put((s, RDF.type, SKOS.ConceptScheme))
            p.modules.append(ModuleIn(mid, s, its or mid, text_of(g, s, ABOUTS, lang)))
    for m in p.modules:
        if not any(isinstance(o, Literal) and o.language == lang for o in g.objects(m.iri, SKOS.prefLabel)):
            p.put((m.iri, SKOS.prefLabel, Literal(m.title, lang=lang)))
            if not m.made:
                _say(p.changed, "modules without a name (skos:prefLabel), now with that of their title", m.title)
        p.home[m.iri] = m.id
    p.description = (text_of(g, header, ABOUTS, lang) if header is not None else "") or p.modules[0].description
    bound = {str(ns): prefix for prefix, ns in g.namespaces()}.get(p.base_iri, "")
    p.prefix = bound if re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", bound) else ""


def _free(mid: str, taken: set[str]) -> str:
    """An identifier that no term has."""
    while mid.lower() in taken:
        mid += "-words"
    return mid


def _home(p: Plan, concepts: set) -> None:
    """Each term and group gets one module."""
    g = p.graph
    ids: dict[Node, str] = {m.iri: m.id for m in p.modules}
    iris = {m.id: m.iri for m in p.modules}
    waiting = []
    for c in sorted(concepts, key=str):
        inside = [m for m in p.modules if (c, SKOS.inScheme, m.iri) in g or (c, SKOS.topConceptOf, m.iri) in g]
        if not inside:
            waiting.append(c)
            continue
        p.home[c] = inside[0].id
        if len(inside) > 1:
            _say(p.decide, "terms in more than one module; their file is in the first", f"{p.name(c)}: {', '.join(m.title for m in inside)}")
        for m in inside:
            if (c, SKOS.inScheme, m.iri) not in g:  # a top concept is in its scheme
                p.put((c, SKOS.inScheme, m.iri))
    for c in waiting:
        up, seen = c, set()
        while up is not None and up not in p.home and up not in seen:
            seen.add(up)
            up = next(iter(sorted((o for o in g.objects(up, SKOS.broader) if o in concepts), key=str)), None)
        p.home[c] = p.home.get(up, p.modules[0].id) if up is not None else p.modules[0].id
        p.put((c, SKOS.inScheme, iris[p.home[c]]))
        if not p.modules[0].made:
            _say(p.changed, "terms that didn't say which vocabulary they are in (skos:inScheme)", p.name(c))
    for c in sorted(concepts, key=str):
        top = (c, SKOS.topConceptOf, iris[p.home[c]])
        if top not in g and not any(o in concepts for o in g.objects(c, SKOS.broader)):
            p.put(top)
            _say(p.changed, "terms with nothing above them, now marked as the top of their vocabulary", p.name(c))
    systems = {URIRef(o.datatype) for o in g.objects(None, SKOS.notation) if isinstance(o, Literal) and o.datatype}
    for s in sorted(systems, key=str):  # code systems are in the file of a module
        if str(s).startswith(p.base_iri) and (s, None, None) in g and s not in p.home:
            p.put((s, RDF.type, RDFS.Datatype))
            p.home[s] = p.modules[0].id
    for s in sorted({s for s in g.subjects() if is_group(g, s) and (s, RDF.type, SKOS.Concept) not in g}, key=str):
        gid = str(s)[len(p.base_iri):] if str(s).startswith(p.base_iri) else ""
        if not isinstance(s, URIRef) or not ID_PATTERN.fullmatch(gid) or reserved_id(gid):
            if isinstance(s, BNode) and any(g.subjects(None, s)) and (s, SKOS.prefLabel, None) not in g:
                continue  # part of something else
            _say(p.left_out, f"groups of terms without an address that starts with {p.base_iri}", p.name(s))
            for t in [*_closure(g, s), *g.triples((None, None, s))]:
                p.drop(t)
            continue
        own = next((ids[o] for o in g.objects(s, SKOS.inScheme) if o in ids), None)
        votes = Counter(p.home[x] for x in members(g, s) if x in p.home)
        p.home[s] = own or (votes.most_common(1)[0][0] if votes else p.modules[0].id)
        p.groups += 1


def _statuses(p: Plan, concepts: set, in_use: bool) -> None:
    g = p.graph
    count: Counter[str] = Counter()
    for c in sorted(concepts, key=str):
        if any(o in STATUS_NAMES for o in g.objects(c, ADMS.status)):
            continue
        said = _status(g, c)
        status = said or ("approved" if in_use and (c, SKOS.definition, None) in g else "draft")
        for o in list(g.objects(c, ADMS.status)):
            p.drop((c, ADMS.status, o))
            _say(p.left_out, "statuses that termloom doesn't know", f"{p.name(c)}: {o}")
        p.put((c, ADMS.status, STATUSES[status]))
        if not said:
            count[status] += 1
            p.no_status.append(f"{p.name(c)}: {status}")
    if count:
        p.changed["terms without a status, now " + " and ".join(f"{n:,} {k if k == 'approved' else 'drafts' if n > 1 else 'draft'}" for k, n in sorted(count.items()))] = p.no_status


def _facts(p: Plan) -> None:
    """Who made it, its license and its age: for ontology.yaml. They stay in the module's file as well, when the settings can't say
    exactly the same (bring.py takes out the others)."""
    g, lang = p.graph, p.languages[0]
    about = [m.iri for m in p.modules] + sorted(g.subjects(RDF.type, OWL.Ontology), key=str)
    for m in p.modules:
        for q in VERSION:  # a copy of these would be out of date after the first release
            for o in list(g.objects(m.iri, q)):
                p.drop((m.iri, q, o))
                _say(p.left_out, "version and last change of the vocabulary; termloom gives these with each release", str(o))
        for name in ("creator", "contributor", "publisher"):  # DCMI's newer property wants an address
            for o in list(g.objects(m.iri, DCTERMS[name])):
                if isinstance(o, Literal):
                    p.drop((m.iri, DCTERMS[name], o))
                    p.put((m.iri, DC[name], Literal(" ".join(str(o).split()))))
                    _say(p.changed, "makers that are a text, now with dc:creator instead of dcterms:creator (and so on)", str(o))

    def said(*properties: URIRef) -> list[Node]:
        return list(dict.fromkeys(o for s in about for q in properties for o in sorted(g.objects(s, q), key=str)))

    def who(name: str) -> list[Credit]:
        out = []
        for o in said(DCTERMS[name], DC[name]):
            known = text_of(g, o, CALLED, lang) if not isinstance(o, Literal) else " ".join(str(o).split())
            if known and "@" not in known:  # no e-mail addresses in a citation
                out.append(Credit(known, str(o) if isinstance(o, URIRef) and re.match(r"https?://", str(o)) else ""))
            elif not known:
                _say(p.decide, f"{name} without a name in the file; add it to {name}{'s' if name != 'publisher' else ''} in ontology.yaml", str(o))
        return out

    p.creators, p.contributors = who("creator"), who("contributor")
    p.publisher = next(iter(who("publisher")), None)
    for o in said(DCTERMS.license, *(URIRef(x) for x in LICENSE_TOO), DCTERMS.rights, DC.rights):
        url = str(o) if isinstance(o, URIRef) or re.match(r"https?://\S+$", str(o)) else ""
        if p.license is None and not url and len(str(o)) <= 120:
            p.license = Credit(" ".join(str(o).split()))
        elif (p.license is None or not p.license.url) and re.match(r"https?://", url):
            p.license = Credit(next((name.format(*(x.upper() for x in m.groups())) for at, name in LICENSES if (m := re.search(at, url))), url), url)
    for o in said(DCTERMS.created, DCTERMS.issued):
        if not p.created and (m := re.match(r"\d{4}(-\d\d(-\d\d)?)?", str(o))):
            p.created = m[0]
    if p.license is None:
        p.decide["the file doesn't say what others may do with it: add a license to ontology.yaml"] = []


def _rest(p: Plan, concepts: set) -> None:
    """What is neither a term, a group nor a module has no file."""
    g = p.graph
    kept = {x for s in p.home for x in _closure(g, s).subjects()}
    kinds: dict[Node, str] = {OWL.Ontology: "the header of an ontology", OWL.Class: "classes", RDFS.Class: "classes", RDFS.Datatype: "datatypes",
             OWL.ObjectProperty: "properties", OWL.DatatypeProperty: "properties", OWL.AnnotationProperty: "properties", RDF.Property: "properties"}
    inside: set[Node] = set()
    named = {x.url for x in (*p.creators, *p.contributors, *([p.publisher] if p.publisher else []))}
    for s in sorted({s for s in g.subjects() if s not in kept}, key=lambda s: (isinstance(s, BNode), str(s))):
        if s in inside:
            continue
        its = _closure(g, s)
        inside |= {x for x in its.subjects() if isinstance(x, BNode)}
        what = next((kinds[t] for t in g.objects(s, RDF.type) if t in kinds), "other things than terms that the file describes")
        if isinstance(s, URIRef) and str(s) in named and {q for _, q, _ in its} <= {RDF.type, *CALLED}:
            _say(p.changed, "names of people and organizations, now in ontology.yaml", p.name(s))
        else:
            _say(p.left_out, what, p.name(s) if isinstance(s, URIRef) else "something without an address")
        for t in its:
            if t[0] not in kept:
                p.drop(t)


# -- comparing ------------------------------------------------------------------------------------------------

def spoken(g: Graph) -> dict[tuple, tuple]:
    """Every statement by a key that is the same in another file: what has no address goes by what is said of it."""
    words: dict[Node, str] = {}

    def word(n: Node, inside: tuple = ()) -> str:
        if not isinstance(n, BNode):
            return n.n3()
        if n in inside:
            return "[loop]"
        if n not in words or inside:
            said = sorted(f"{q.n3()} {word(o, (*inside, n))}" for q, o in g.predicate_objects(n))
            if inside:
                return f"[{'; '.join(said)}]"
            words[n] = f"[{'; '.join(said)}]"
        return words[n]

    return {(word(s), q.n3(), word(o)): (s, q, o) for s, q, o in g}
