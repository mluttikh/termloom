"""The ontology digest (api/digest.json, and a file of each release): everything a tool that binds data to the
ontology needs from it, in one file, and nothing else.

A data model says "this table's rows are Shipments", "this column is gross weight", "this code means Road
transport". To check that, and to document it, a tool needs each class, property, term and individual with
its kind, names, definition, status and replacement, how terms are ordered (broader), a term's codes and the
code systems they are in (codes.py), which class models which term, a property's domain and range, and how many each
side of a relationship has (relationships.js), which explains a join. Not the rules, shapes or axioms: the full
ontology is in the release's Turtle and JSON-LD for that.

A consumer pins one version of this file (varda's `varda bind pull` does), so its checks are offline and
reproducible and an update arrives as a diff. The format is ontology-digest/1, described by
schemas/ontology-digest-1.schema.json: a consumer refuses another major version and ignores fields it
doesn't know. IRIs are written in full. Entities are sorted by IRI, so two builds of the same files give the
same bytes.

Deprecated and withdrawn entities stay in it as long as their files do (deprecating keeps the file), with what
replaced them and why, so a data model bound to one learns what to use instead.

Groups of terms (groups.py) are in `groups`, beside the entities: each with its members, in its order when it
has one, for a code list or a choice list made from a group (varda). A reader that doesn't know them skips them.

The terms data asked for, with the answers (answers.py), are in `requests`: a data team that pulls the digest is offered
the term where it asked for it.

Entities from outside the vocabulary are in it too, marked `external`: the few standard properties data binds to
all the time (a name is rdfs:label, a code dcterms:identifier), so no ontology has to restate them, and the classes
and properties of the external ontologies (external/) that the vocabulary's own entities refer to, such as the
schema:Organization a Shipper is a kind of. They have a name and a definition, and no page or status.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import TYPE_CHECKING

from rdflib import OWL, RDF, RDFS, SKOS, Literal, URIRef
from rdflib.namespace import DCTERMS

from .. import PACKAGE
from ..files.namespaces import CMNS_AV
from ..files.project import status_of
from ..model.codes import code_systems, codes_of
from ..model.data import answers_given
from ..model.ontology import CONCEPT_LINK, _members, all_values, is_class, module_of, property_kind, types_of

if TYPE_CHECKING:
    from .site_views import SiteViews

FORMAT = "ontology-digest/1"
# With this line the same file is JSON-LD, so any RDF tool reads it: schemas/ontology-digest-1.context.json, published
# with the documentation, says what each field is in SKOS, OWL, RDF Schema and Dublin Core. A field without a word in a
# standard isn't in it, and so isn't in the RDF.
CONTEXT = "https://mluttikh.github.io/termloom/schemas/ontology-digest-1.context.json"

# How the editor opens an entity, or starts a term, by link relation (RFC 6861): URI templates (RFC 6570), relative to the
# site as a page is. `request` is SOURCE/ID, which the term then answers; `near` an entity whose module it belongs in.
# `termloom edit` says the same in a header (beside.py).
LINKS = {"edit-form": "edit/#iri={iri}",
         "create-form": "edit/#new=&name={name}&definition={definition}&answers={request}&near={near}"}

# The standard properties every digest carries (external: "standard"), with the names and definitions their own
# specifications give: RDF Schema, SKOS and DCMI Metadata Terms. Always these, also when the project keeps one of
# them in external/: there DCMI's definition is a comment beside a usage note, and RDF Schema's names have no
# language, so the digest would change with what the project happens to keep.
STANDARD: list[tuple[URIRef, str, str, str, URIRef | None]] = [
    (RDFS.label, "annotation", "label", "A human-readable name for the subject.", RDFS.Literal),
    (RDFS.comment, "annotation", "comment", "A description of the subject resource.", RDFS.Literal),
    (SKOS.prefLabel, "annotation", "preferred label", "The preferred lexical label for a resource, in a given "
     "language.", None),
    (SKOS.altLabel, "annotation", "alternative label", "An alternative lexical label for a resource.", None),
    (SKOS.definition, "annotation", "definition", "A statement or formal explanation of the meaning of a concept.",
     None),
    (SKOS.notation, "datatype", "notation", "A string of characters used to uniquely identify a concept within the "
     "scope of a given concept scheme.", None),
    (DCTERMS.identifier, "property", "Identifier", "An unambiguous reference to the resource within a given "
     "context.", RDFS.Literal),
    (DCTERMS.title, "property", "Title", "A name given to the resource.", RDFS.Literal),
    (DCTERMS.description, "property", "Description", "An account of the resource.", None),
    (DCTERMS.created, "property", "Date Created", "Date of creation of the resource.", RDFS.Literal),
    (DCTERMS.modified, "property", "Date Modified", "Date on which the resource was changed.", RDFS.Literal),
]
REFERRING = ("superclasses", "superproperties", "domain", "range", "inverse", "types")  # fields naming other entities
SCHEMA = PACKAGE / "schemas" / "ontology-digest-1.schema.json"
WHY = re.compile(r"^(Deprecated|Withdrawn)\b")
RENAMED = re.compile(r"^Renamed\b")  # the history note a rename leaves (editor/bulk.js renamePlan)


def _texts(g, s, *preds) -> dict[str, str]:
    """{language: text} of the first predicate that has any; "" for text without a language."""
    for p in preds:
        out: dict[str, str] = {}
        for o in sorted(g.objects(s, p), key=str):
            if isinstance(o, Literal) and str(o).strip():
                out.setdefault(o.language or "", " ".join(str(o).split()))
        if out:
            return out
    return {}


def _lists(g, s, p) -> dict[str, list[str]]:
    """{language: [texts]}, sorted, of a predicate that may have several texts per language (usage rules)."""
    out: dict[str, list[str]] = {}
    for o in g.objects(s, p):
        if isinstance(o, Literal) and str(o).strip():
            out.setdefault(o.language or "", []).append(" ".join(str(o).split()))
    return {k: sorted(v) for k, v in sorted(out.items())}


def _named(g, node) -> list[str]:
    """The named classes or datatypes a domain or range is about: itself if named; the members of a union;
    the base datatype of a restricted one (xsd:integer for 'whole number, at least 0')."""
    if isinstance(node, URIRef):
        return [str(node)]
    base = g.value(node, OWL.onDatatype)
    if isinstance(base, URIRef):
        return [str(base)]
    members = g.value(node, OWL.unionOf)
    if members is not None:
        return [x for m in _members(g, members) for x in _named(g, m)]
    return []


def _iris(nodes) -> list[str]:
    return sorted({str(n) for n in nodes if isinstance(n, URIRef)})


def _relationships(views: SiteViews, facts: dict[str, dict] | None) -> dict[str, dict]:
    """How many each side of each relationship has, by its IRI, from what its page says (page.js): `facts` when a
    website's build has them, else asked of the engine."""
    keys = [str(s) for s in views.properties if property_kind(views.g, s) == "object"]
    if facts is None:
        from ..model.engine import ask
        from ..model.project_data import external_data

        facts = ask(views.p, "relationships", {"keys": keys, "external": external_data(views.cfg)}) if keys else {}
    out = {}
    for key in keys:
        if f := facts.get(key):
            out[key] = {"shape": f["shape"], **{k: f[k] for k in ("from", "to") if f[k]},
                        **{k: {"min": f[k]["min"], "max": f[k]["max"]} for k in ("forward", "reverse")}, "text": f["short"]}
    return out


def make(views: SiteViews, relationships: dict[str, dict] | None = None) -> dict:
    """The digest of a project, with the pages its website has. `relationships`: what a website's build knows of
    them already (Made.packdata)."""
    g, cfg = views.g, views.cfg
    entities = []
    how_many = _relationships(views, relationships)
    cited = _citations(views)

    def common(s, kind: str, page: str, names: dict, definition: dict) -> dict:
        e: dict = {"iri": str(s), "kind": kind}
        module = views.module_of(s) if kind == "term" else module_of(cfg, g, s)
        if module:
            e["module"] = module.id
        e["name"] = names or {cfg.default_language: views.p.label(s) if kind == "term" else views.onto_label(s)}
        if definition:
            e["definition"] = definition
        status = status_of(g, s)
        if status:
            e["status"] = status
        if (s, OWL.deprecated, Literal(True)) in g and status not in ("deprecated", "withdrawn"):
            e["status"] = "deprecated"
        replaced = _iris(g.objects(s, DCTERMS.isReplacedBy))
        if replaced:
            e["replacedBy"] = replaced
        if e.get("status") in ("deprecated", "withdrawn"):
            if replaced and any(isinstance(o, Literal) and RENAMED.match(str(o)) for o in g.objects(s, SKOS.historyNote)):
                e["renamed"] = True  # the same thing under a new IRI: data can switch without asking anyone
            notes = [str(o) for o in g.objects(s, SKOS.historyNote) if isinstance(o, Literal) and WHY.match(str(o))]
            if notes:
                e["why"] = re.sub(r"^(Deprecated|Withdrawn)(\s+on\s+\S+)?:\s*", "", max(notes))
        # How to use it (R9.1): usage rules, scope and examples, for tools that pass them on to AI (R11 exports).
        usage, scope, examples = _lists(g, s, CMNS_AV.usageNote), _texts(g, s, SKOS.scopeNote), _lists(g, s, SKOS.example)
        if usage:
            e["usage"] = usage
        if scope:
            e["scope"] = scope
        for key, p in (("definitions", SKOS.definition), ("scopes", SKOS.scopeNote)):  # all, where a language has several
            every = _lists(g, s, p)
            if any(len(v) > 1 for v in every.values()):
                e[key] = every
        if examples:
            e["examples"] = examples
        if str(s) in cited:  # since 0.22
            e["citations"] = cited[str(s)]
        e["page"] = page
        return e

    models = {}  # term -> the classes that model it
    for c in views.classes:
        for t in g.objects(c, CONCEPT_LINK):
            models.setdefault(t, set()).add(c)
    values = all_values(g)  # term -> the classes it is a value of

    for c in views.concepts:
        e = common(c, "term", f"c/{views.slugs[c]}.html", _texts(g, c, SKOS.prefLabel), _texts(g, c, SKOS.definition))
        for prop, key in ((SKOS.altLabel, "otherNames"), (SKOS.hiddenLabel, "searchNames")):
            names: dict[str, list[str]] = {}
            for o in g.objects(c, prop):
                if isinstance(o, Literal):
                    names.setdefault(o.language or "", []).append(str(o))
            if names:
                e[key] = {k: sorted(v, key=str.lower) for k, v in sorted(names.items())}
        broader = _iris(g.objects(c, SKOS.broader))
        if broader:
            e["broader"] = broader
        codes = codes_of(g, c)
        if codes:
            e["notations"] = [{"code": x.code, **({"system": x.system} if x.system else {})} for x in codes]
        schemes = _iris(g.objects(c, SKOS.inScheme))
        if schemes:
            e["schemes"] = schemes
        if c in models:
            e["classes"] = _iris(models[c])
        if c in values:  # since 0.25
            e["types"] = _iris(values[c])
        entities.append(e)

    for s in [*views.classes, *views.properties]:
        kind = "class" if is_class(g, s) else property_kind(g, s)
        e = common(s, kind, f"o/{views.onto_slugs[s]}.html", _texts(g, s, RDFS.label, SKOS.prefLabel),
                   _texts(g, s, SKOS.definition, RDFS.comment))
        if kind == "class":
            supers = _iris(o for o in g.objects(s, RDFS.subClassOf) if o != OWL.Thing)
            if supers:
                e["superclasses"] = supers
            terms = _iris(g.objects(s, CONCEPT_LINK))
            if terms:
                e["terms"] = terms
        else:
            for key, pred in (("domain", RDFS.domain), ("range", RDFS.range)):
                named = sorted({x for o in g.objects(s, pred) for x in _named(g, o)})
                if named:
                    e[key] = named
            supers = _iris(g.objects(s, RDFS.subPropertyOf))
            if supers:
                e["superproperties"] = supers
            inverse = _iris([*g.objects(s, OWL.inverseOf), *g.subjects(OWL.inverseOf, s)])
            if inverse:
                e["inverse"] = inverse
            if str(s) in how_many:
                e["relationship"] = how_many[str(s)]
            terms = _iris(g.objects(s, CONCEPT_LINK))
            if terms:
                e["terms"] = terms
        entities.append(e)

    for i in views.individuals:
        e = common(i, "individual", f"i/{views.ind_slugs[i]}.html", _texts(g, i, RDFS.label, SKOS.prefLabel),
                   _texts(g, i, SKOS.definition, RDFS.comment))
        types = _iris(types_of(g, i))
        if types:
            e["types"] = types
        entities.append(e)

    asked = _requests(views)
    entities += _outside(views, entities, [r["iri"] for r in asked if "iri" in r])
    site = cfg.site_url.rstrip("/") + "/" if cfg.site_url else None
    ontology = {"title": cfg.title, "version": cfg.version or None, "site": site,
                "languages": list(cfg.languages), "defaultLanguage": cfg.default_language,
                "prefixes": {k: str(v) for k, v in sorted(views.p.prefixes.items())},
                "modules": [{"id": m.id, "title": m.title, "iri": cfg.scheme_iri(m.id)} for m in cfg.modules]}
    if site and cfg.github.enabled:  # the website has the editor (site.py); since 0.14
        ontology["links"] = LINKS
    if cfg.description:
        ontology["description"] = cfg.description
    if cfg.license:  # since 0.15, as are the sources
        ontology["license"] = cfg.license.to_dict()
    if cfg.sources:
        ontology["sources"] = [x.to_dict() for x in cfg.sources]
    systems = code_systems(g, cfg)
    if systems:
        ontology["codeSystems"] = [{"iri": x.iri, "name": x.labels, **({"definition": x.definition} if x.definition else {}),
                                    **({"module": x.module} if x.module else {})} for x in systems]
    out = {"@context": CONTEXT, "format": FORMAT, "ontology": ontology, "entities": sorted(entities, key=lambda e: e["iri"])}
    if views.groups:  # since 0.8: a reader that doesn't know groups skips them
        out["groups"] = [{**views.group_record(x, full=False), "kind": "orderedGroup" if x.ordered else "group"}
                         for x in views.groups]
    there = {e["iri"] for e in entities}
    asked = [r for r in asked if r.get("iri", "") in there or "why" in r]
    if asked:  # since 0.14
        out["requests"] = asked
    return out


def _citations(views: SiteViews) -> dict[str, list[dict]]:
    """What each definition rests on, in words that need nothing else: {IRI: [{text, url, quoted}]}, those it quotes first. One of
    the project's sources is written out, with the place in it (editor/sourcelists.js cited)."""
    from ..files.source_files import shown_sources
    from ..model import engine

    named = [(s, p, o) for p in (CMNS_AV.directSource, DCTERMS.source) for s, o in views.g.subject_objects(p) if isinstance(s, URIRef)]
    iris = sorted({str(o) for _, _, o in named if isinstance(o, URIRef)})
    settings = {"baseIri": views.cfg.base_iri, "defaultLanguage": views.cfg.default_language, "sourceFiles": shown_sources(views.cfg.root)}
    said = dict(zip(iris, engine.module("sourcelists").call("cited", {"settings": settings, "iris": iris}), strict=True)) if iris else {}
    out: dict[str, list[dict]] = {}
    for s, p, o in named:
        x = said[str(o)] if isinstance(o, URIRef) else {"text": " ".join(str(o).split())} if isinstance(o, Literal) else {}
        if x.get("text"):
            out.setdefault(str(s), []).append({**x, **({"quoted": True} if p == CMNS_AV.directSource else {})})
    return {s: sorted(v, key=lambda x: (not x.get("quoted"), x["text"])) for s, v in out.items()}


def _requests(views: SiteViews) -> list[dict]:
    """The answers to the terms data asks for (answers.py), for the data teams to take over. A source that shows no
    names (publish counts or impact-only) gets none: its requests would name its tables here."""
    out = []
    for source, manifest, key, a in answers_given(views.p):
        if source.publish not in ("full", "names"):
            continue
        given = {"status": "answered", "iri": a["term"]} if "term" in a else {"status": "declined", "why": a["no"]}
        out.append({"source": str(manifest["source"]["name"]), "id": key, "asked": a["asked"], **given})
    return sorted(out, key=lambda r: (r["source"], r["id"]))


def _outside(views: SiteViews, own: list[dict], answers: list[str]) -> list[dict]:
    """The entities from outside the vocabulary: the standard properties, and what its own entities refer to in
    the external ontologies, or answers a request for a term. With the broader classes of those, up to the top: a
    reader sees that a Launch, which is a Planned Act, is an occurrent too."""
    from ..files.external import KINDS

    ext, cfg = views.p.external, views.cfg
    mine = {e["iri"] for e in own}
    lang = cfg.default_language
    out: dict[str, dict] = {}
    for iri, kind, name, definition, rng in STANDARD:
        if str(iri) in mine:
            continue
        e = {"iri": str(iri), "kind": kind, "external": "standard",
             "name": {"en": name}, "definition": {"en": definition}}
        if rng is not None:
            e["range"] = [str(rng)]
        out[str(iri)] = e
    wanted = sorted({i for i in [*answers, *(x for e in own for f in REFERRING for x in e.get(f, []))] if i not in mine and i not in out})
    for iri in wanted:  # grows with the broader classes
        node = URIRef(iri)
        kinds = [KINDS[t] for t in ext.objects(node, RDF.type) if isinstance(t, URIRef) and t in KINDS]
        source = cfg.external_for(iri)
        if not kinds or source is None:
            continue
        kind = "term" if kinds[0] == "concept" else kinds[0]
        e = {"iri": iri, "kind": kind, "external": source.prefix,
             "name": _texts(ext, node, SKOS.prefLabel, RDFS.label) or {lang: views.p.curie(node)}}
        definition = _texts(ext, node, SKOS.definition, RDFS.comment)
        if definition:
            e["definition"] = definition
        if kind == "class":
            supers = _iris(o for o in ext.objects(node, RDFS.subClassOf) if o != OWL.Thing)
            if supers:
                e["superclasses"] = supers
                wanted += [x for x in supers if x not in mine and x not in out and x not in wanted]
        elif kind != "term":
            for key, pred in (("domain", RDFS.domain), ("range", RDFS.range)):
                named = sorted({x for o in ext.objects(node, pred) for x in _named(ext, o)})
                if named:
                    e[key] = named
        if (node, OWL.deprecated, Literal(True)) in ext:
            e["status"] = "deprecated"
        out[iri] = e
    return list(out.values())


def dumps(digest: dict) -> str:
    """One entity a line, so a pinned digest diffs entity by entity."""
    head = json.dumps({k: v for k, v in digest.items() if k not in ("entities", "groups", "requests")}, ensure_ascii=False, sort_keys=True)
    out = head[:-1]
    for key in ("entities", "groups", "requests"):
        if key in digest:
            lines = [json.dumps(e, ensure_ascii=False, sort_keys=True) for e in digest[key]]
            out += f',\n"{key}": [\n' + ",\n".join(lines) + "\n]"
    return out + "}\n"


def write(views: SiteViews, path: Path, relationships: dict[str, dict] | None = None) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(dumps(make(views, relationships)), encoding="utf-8")
    return path
