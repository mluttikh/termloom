# Terms and classes

termloom starts with a vocabulary: terms (SKOS concepts) that people agree on. A module can grow into
an ontology: OWL classes and properties that systems use to describe data. termloom keeps both, apart
and linked.

## A term and a class are different things

The term *Pallet* is a word and its agreed meaning, for people: its name in every language, a
definition, synonyms, broader and narrower terms. The class `Pallet` is the set of all pallets in your
data, for systems: what a pallet is a kind of, and what every pallet has (a weight, exactly one
owner).

You usually want both, so termloom gives each its own identifier, file and page, and links them:

| | Term | Class |
| --- | --- | --- |
| Identifier | `…/def/pallet` | `…/def/ontology/Pallet` |
| File | `vocab/shipping/pallet.ttl` | `vocab/shipping/_ontology/Pallet.ttl` |
| Name and definition | `skos:prefLabel`, `skos:definition` | `rdfs:label`, `skos:definition` |
| Place in the hierarchy | `skos:broader`: a narrower *term* | `rdfs:subClassOf`: every pallet *is* a shipping unit |
| Module | `skos:inScheme` | `rdfs:isDefinedBy` |
| Website | `c/pallet.html` | `o/Pallet.html` |

The class points to the term it models with `dcterms:subject`. One IRI that is both a concept and a
class ("punning") is something SKOS advises against and tools handle poorly; `termloom validate` warns
about it.

The two hierarchies often look alike, but they don't have to: *broader* means "a more general term"
(*Delivery* is broader than *Proof of delivery*), while *subclass* means "every member is also a
member of" (every pallet is a shipping unit). termloom doesn't copy one into the other.

## Where it is kept

Classes and properties live in the module that defines them, one per file in the module's `_ontology/`
folder; axioms about several classes at once (`owl:AllDisjointClasses`) go in the module's
`_ontology.ttl`. See [File structure](file-structure.md#classes-and-properties).

They get their own namespace, by default `<base_iri>ontology/`. The `owl:Ontology` header (its title
and imports) isn't stored in the files: termloom makes it from `ontology` in `ontology.yaml` when
publishing, merging for Protégé, and in the downloads.

## Rules in words

OWL restrictions are hard to read in Turtle. termloom puts them in words everywhere people see them:
on the website, and in the summary of a pull request.

| OWL | In words |
| --- | --- |
| `owl:someValuesFrom :Driver` on `:hasDriver` | has driver: at least one Driver |
| `owl:allValuesFrom :Driver` | has driver: only Driver |
| `owl:qualifiedCardinality 1` with `owl:onClass :Shipper` | has shipper: exactly 1 Shipper |
| `owl:minCardinality` / `owl:maxCardinality` | at least … / at most … |
| `owl:unionOf`, `owl:intersectionOf`, `owl:complementOf` | … or …, … and …, not … |
| `owl:oneOf` | one of … |

## What termloom does and doesn't do

termloom helps a team build an ontology and keep it healthy on GitHub. In [the editor](../guides/stewards/editor.md#classes-and-properties) you write
classes, properties, individuals, rules and full definitions in forms, and it says what a change does before you save
it. termloom checks all of it in plain language, shows it on the website with feedback buttons, and summarises
changes in pull requests.

It has a [reasoner](../guides/engineers/reasoner.md) of its own, for the part of OWL called EL. That finds most
classes that can never have members, and what follows from your rules. It is not a complete OWL reasoner. If your ontology needs one,
or if you prefer to work in Protégé, [take the ontology there and back](../guides/engineers/ontology.md): termloom
keeps the statements that its forms have no field for.

Do you know databases rather than ontologies? [If you know databases](../reference/if-you-know-databases.md) says
what each part looks like there, and what is different.

Start with [Build an ontology](../guides/engineers/ontology.md).
