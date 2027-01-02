# Build an ontology on top of the vocabulary

*For ontology engineers, at the command line and in Turtle files.*

An ontology describes the things that your terms stand for: which kinds of things exist, what they have, and how they
relate. It has OWL classes and properties. termloom keeps it next to the terms, in the same repository, checks it in plain
language and shows it on the website.

This guide makes classes and properties with commands; [Rules and individuals](ontology-rules.md) goes on from there. Is it your first ontology? Then do
[part 5 of the tutorial](../../getting-started/tutorial/5-ontology.md) first; both guides go on with its roastery project. The
[editor](../editor/classes-and-properties.md) has a form for everything here.

## Start with the questions

You don't need to wait until all terms are approved. What you do need is two or three questions that the ontology must answer, in
`questions/<module>.yaml`. They tell you where to begin:

1. **The things a question names** are the first classes, if you record facts about each of them. A value that you pick from a
   list can stay a term ([how to tell](../../concepts/terms-and-classes.md#which-terms-become-a-class)).
2. **The verb between them** is often the property: beans *grown in* a region.
3. **What must always be true** is a rule, and a [test card](test-cards.md) that checks it.

`termloom guide beans` says which of these is next, and which questions have an answer. See
[Competency questions](competency-questions.md) for how to write them.

## Add classes for your terms

A class usually models a term. `--term` gives the class the term's names (in every language) and
definition, and a link to the term:

<!-- test -->
```bash
termloom add term "Arabica bean" --module beans --broader "Coffee bean" \
    --definition "A bean of the Coffea arabica plant, with a mild, sweet taste."
termloom add class --module beans --term arabica-bean --subclass-of "Coffee bean"
```

Each class gets its own file, here `vocab/beans/_ontology/ArabicaBean.ttl`, and an identifier in
the ontology's namespace: `https://data.example.com/def/ontology/ArabicaBean`. Class ids are made from
the name in the usual OWL style (`ArabicaBean`); give `--id` to choose another.

A class doesn't need a term. `--subclass-of` takes a class of this ontology (by name or id) or of
another one (`schema:Place`, or a full IRI):

<!-- test -->
```bash
termloom add class "Farm" --module beans \
    --definition "A place where one owner grows coffee." --subclass-of schema:Place
```

## Add properties

A property links things (an *object property*: a bean comes from a farm) or holds a value (a
*datatype property*: a roasted bean has a roast date). termloom picks the kind from the range:

<!-- test -->
```bash
termloom add property "from farm" --module beans --domain "Coffee bean" --range Farm \
    --definition "The farm where the beans were grown."
termloom add property "roast date" --module beans --domain "Roasted bean" --range date \
    --definition "The day the beans were roasted."
termloom check
```

Ranges in words are `text`, `number`, `whole number`, `yes/no`, `date`, `date and time`, `time`,
`duration`, `link` and `language text`; anything else is a class, or an `xsd:` datatype. Mistakes are
refused before anything is written, such as a datatype property whose range is a class:

<!-- test: fails -->
```bash
termloom add property "origin" --module beans --kind datatype --range "Growing region"
```

In a project with more languages, give the name and definition in the others with `--label-in nl "..."` and
`--definition-in nl "..."`. Both commands have them. A class that models a term takes that term's names and definitions by itself.

### Domain and range

The **domain** (`rdfs:domain`) is the class that has the property, and the **range** (`rdfs:range`) is what it links to: a
class, or for a value the kind of value. *Has carrier* has the domain *Shipment* and the range *Carrier*.

They aren't a filter that refuses data, and two domains mean *and*, not *or*: see [Domain](../../concepts/building-blocks.md#domain) and
[Range](../../concepts/building-blocks.md#range), with the mistakes that people make with them.

| On the form | In the file | Means |
|---|---|---|
| Domain | `rdfs:domain` | The class that has the property. |
| Range | `rdfs:range` | What it links to, or the kind of value. |
| Subproperty of | `rdfs:subPropertyOf` | Whatever has this property also has that one. |
| Inverse of | `owl:inverseOf` | The same, the other way round: *carries* and *carried by*. |
| Equivalent to | `owl:equivalentProperty` | Whatever has one has the other. |
| Disjoint with | `owl:propertyDisjointWith` | The two never link the same two things. |
| Property chain | `owl:propertyChainAxiom` | Properties one after the other that imply this one. |

### Limits on a value

A value property can say which values fit, with limits in brackets after the kind of value:

<!-- test -->
```bash
termloom add property "altitude" --module beans --domain "Coffee bean" \
    --range "whole number[>= 0, <= 3000]" --definition "Metres above sea level where the beans grew."
```

The limits are `>=` (at least), `>` (more than), `<=` (at most), `<` (less than), and for text
`length`, `minLength`, `maxLength` (a number of characters) and `pattern` (a regular expression):
`text[maxLength 8, pattern "^[A-Z]"]`. In the editor, the limits are rows under *Range*.
The reasoner uses them: a rule that needs an altitude of 4000 contradicts this range. Limits on
dates (`xsd:date[>= "2020-01-01"]`) are kept, but `termloom check --only reasoner` leaves them out, because OWL
reasoners don't handle dates.

### Characteristics, and properties that follow from others

`--characteristic` says more about how a relationship behaves. A reasoner draws conclusions from them,
and `termloom check` refuses combinations that contradict each other or that reasoners can't
handle.

| `--characteristic` | In the editor | Means |
|---|---|---|
| `functional` | Functional | A thing has it once, or not at all (also for values). |
| `identifies` | Inverse functional | No two things have it to the same thing. |
| `transitive` | Transitive | If A has it to B, and B to C, then A has it to C: *part of*. |
| `symmetric` | Symmetric | If A has it to B, B has it to A: *next to*. |
| `asymmetric` | Asymmetric | If A has it to B, B never has it to A: *inside*. |
| `irreflexive` | Irreflexive | Nothing has it to itself: *parent of*. |
| `reflexive` | Reflexive | Everything has it to itself. Rarely right. |

On a relationship's form, the editor asks the first two as **How many**, one question for each side:
*How many Carriers can one Shipment have through it?* (*At most one* makes it functional) and *How many
Shipments can have it to one Carrier?* (*At most one* makes it inverse functional, `identifies` on the command line). Under it, and on the
relationship's page, the whole is said in words, with what the rules of the classes on each side add
("exactly 1") and what the other direction says:

> Each Shipment links to exactly one Shipper; each Shipper is linked from any number of Shipments
> (many-to-one).

Context packs and `termloom ai serve` say it too, so an assistant knows how a join behaves before it writes
SQL. When data binds a foreign key to the relationship, the checks compare the two (see
[Relationships and foreign keys](../../reference/data.md#relationships-and-foreign-keys)).

`--same-as` names a property that means exactly the same (often in another ontology), and
`--disjoint-with` one that never links the same two things. `--chain` says that the property follows
from others, one after the other:

<!-- test -->
```bash
termloom add property "grown in country" --module beans --domain "Coffee bean" \
    --range schema:Country --definition "The country where the beans were grown." \
    --chain "grown in, schema:containedInPlace"
```

If a bean is grown in a region, and the region is in a country, the bean is grown in that country. A
property with a chain can't also be *functional*, *identifies*, *asymmetric* or *irreflexive*: OWL
reasoners don't allow it.

See [`add class`](../../reference/commands.md#add-class), [`set`](../../reference/commands.md#set) and
[`add property`](../../reference/commands.md#add-property) for every option.

## Check it

`termloom check` checks the ontology along with the terms: every class and property needs a name,
a module (`rdfs:isDefinedBy`) and preferably a definition; references to classes, properties and terms
must exist; ranges must fit the kind of property; subclass links can't form a loop. See
[Validation rules](../../reference/validation-rules.md) for the full list.

## Choose the web address once

Class identifiers begin with `ontology.iri`, by default the `base_iri` with `ontology/` after it. Choose it before the first release: like term identifiers, they are permanent from then on.
The prefix, the title and the imports are [settings](../../reference/settings.md) too.

## Who looks after what

The ontology lives in the `_ontology/` folders, so a `CODEOWNERS` file can ask ontology engineers to
review changes there while stewards keep reviewing the terms:

```text
/vocab/*/_ontology/   @acme/ontology-engineers
/vocab/*/_ontology.ttl @acme/ontology-engineers
```

## In Protégé

[`convert to protege` and `convert from`](protege.md) include the ontology: `convert to protege` adds the `owl:Ontology` header (made
from `ontology` in `ontology.yaml`, with your `imports`), and `convert from` puts new classes and properties
in `_ontology/` and leaves the header out again.
