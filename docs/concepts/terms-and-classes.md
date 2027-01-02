# Terms and classes

A module starts with terms (SKOS concepts): words and what they mean. If its [aim](pipeline.md#the-aim-of-a-module) is an
ontology, it also has OWL classes and properties, which systems use to describe data. termloom keeps both, apart
and linked.

## A term and a class are different things

The term *Pallet* is a word and its agreed meaning, for people: its name in every language, a
definition, synonyms, broader and narrower terms. The class `Pallet` is the set of all pallets in your
data, for systems: what a pallet is a kind of, and what every pallet has (a weight, exactly one
owner).

A thing that you record facts about needs both, so termloom gives each its own identifier, file and page, and links them:

| | Term | Class |
| --- | --- | --- |
| Identifier | `…/def/pallet` | `…/def/ontology/Pallet` |
| File | `vocab/shipping/pallet.ttl` | `vocab/shipping/_ontology/Pallet.ttl` |
| Name and definition | `skos:prefLabel`, `skos:definition` | `rdfs:label`, `skos:definition` |
| Place in the hierarchy | `skos:broader`: a narrower *term* | `rdfs:subClassOf`: every pallet *is* a shipping unit |
| Module | `skos:inScheme` | `rdfs:isDefinedBy` |
| Website | `c/pallet.html` | `o/Pallet.html` |

The class points to the term it models with `dcterms:subject`. The class has the
name and the definition of its term, and changes with them: in the editor, in a spreadsheet and with `termloom set`. The text is in both files,
so other tools find it with the class.

Does the class have another name than its term? Then it keeps that name. An identifier never changes with a name.

Must the class be more precise? Choose **Write a separate definition** on its form. Its file then has `cmns-av:adaptedFrom` with
the term, and its definition stays as it is when the term's changes. `termloom check` says when the two differ and the class
[doesn't say so](../reference/validation-rules.md#class-definition-differs): somebody probably changed one of the two files by hand.

??? note "Why not one IRI for both?"

    One IRI can be a concept and a class at the same time ("punning"). SKOS allows it, and
    [leaves the choice to you](https://www.w3.org/TR/skos-reference/#L896). OWL 2 allows it too, but takes the concept and
    the class as two separate things. termloom gives each an IRI of its own:

    - What you say is about one of the two: a status, a steward or a date of the term isn't one of the class.
    - Tools that read only SKOS, or only OWL, get what they know.

    `termloom check` [tells you](../reference/validation-rules.md#concept-as-class) about one IRI that is both, and what follows from
    it. That is information, not a warning: an imported vocabulary may have it, and it isn't a mistake.

The two hierarchies often look alike, but they don't have to: *broader* means "a more general term"
(*Delivery* is broader than *Proof of delivery*), while *subclass* means "every member is also a
member of" (every pallet is a shipping unit). termloom doesn't copy one into the other. When you make a class from a term in the editor, it proposes the class of the
broader term as its superclass. Keep it only if every member is one of those too.

## One word, two views

On the website and in the editor, a word that is a term and a class has two views at the top of its page:

- **The term**: what people mean by the word. It has the other names, how to use it, examples and the broader and narrower terms.
- **The class**: the things themselves, and what is true of every one of them. It has the rules, the properties and the
  broader and narrower classes, also in formal notation.

Each view is a page with its own address, identifier, status and tree. The page says when both have the same definition, and where the
two trees differ. In the demo, *Inbound shipment* is a narrower term of *Shipment*, but it isn't a class; *Road shipment* is a narrower class
without a term.

The search shows such a word once, as *Term and class*, if both have the same name.

In the editor, a term without a class has **+ The class** beside *The term*, and a class without a term has **+ The term**. It says when a second
view is useful, and makes it. See [Make a class for a term](../guides/editor/classes-and-properties.md#a-class-for-a-term).

### One particular thing

A term can also be the word for one particular thing in the world, such as the carrier *Speedy Freight*. You record facts about it, so it is an individual in the ontology.
Its page has two views as well, and the second has the name of its class:

- **The term**: what people mean by *Speedy Freight*, its other names, and where it is among the words.
- **The carrier**: the company itself, and the facts about it.

The individual points to its term with `dcterms:subject`, as a class does. What termloom publishes (the downloads and the data beside each page) also has the way back, `foaf:focus`: from the word to the
thing itself. Libraries use this property for their lists of people and organisations, so their tools find the thing. Your files don't have it: termloom makes it from the link that is there. A class
doesn't get it, because a class isn't one thing.

A term that is a [value of a class](../guides/engineers/ontology-rules.md#values-of-a-class), such as *Road transport*, has no second view: there the term is the value.

## Which terms become a class

Not every term. Ask of each one: do you record facts about each member of it, or is it a value that you pick from a list?

| Term | Ask yourself | So |
| --- | --- | --- |
| *Shipment* | You record the weight, the date and the carrier of each one | A class |
| *Carrier* | You record the name and the contract of each one | A class |
| *Rail transport* | You only pick it, as the mode of a shipment | It can stay a term |
| *Proof of delivery* | Do you record who signed each one, and when? | Then a class; otherwise a term |

The last row shows that it depends on your questions, not on the word. Start with the terms that your
[questions](../guides/engineers/competency-questions.md) name, and add a class when a question needs it. The
[guide](pipeline.md#what-to-do-next) asks this of each term that your questions name, and remembers a *Keep it a term*.

Sometimes a value needs to be there for rules or data too, such as *Rail* as a mode of transport. The term can be that value: the class
*Transport mode* says that [its values](../guides/engineers/ontology-rules.md#values-of-a-class) are the terms under *Transport mode*. For one
particular thing in the world that you record facts about, such as a carrier, make an [individual](building-blocks.md#individual).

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

termloom helps a team build an ontology and keep it healthy on GitHub. In [the editor](../guides/editor/classes-and-properties.md) you write
classes, properties, individuals, rules and full definitions in forms, and it says what a change does before you save
it. termloom checks all of it in plain language, shows it on the website with feedback buttons, and summarises
changes in pull requests.

It has a [reasoner](../guides/engineers/reasoner.md) of its own, for the part of OWL called EL. That finds most
classes that can never have members, and what follows from your rules. It is not a complete OWL reasoner. If your ontology needs one,
or if you prefer to work in Protégé, [take the ontology there and back](../guides/engineers/ontology.md): termloom
keeps the statements that its forms have no field for.

[The building blocks of an ontology](building-blocks.md) explains each part, such as subclasses, rules and domains, with its
formal definition.

Start with [part 5 of the tutorial](../getting-started/tutorial/5-ontology.md), or with
[Build an ontology](../guides/engineers/ontology.md) for every option.
