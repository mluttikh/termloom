# Build an ontology on top of the vocabulary

*For ontology engineers, at the command line and in Turtle files.*

An ontology describes the things that your terms stand for: which kinds of things exist, what they have, and how they
relate. It has OWL classes and properties. termloom keeps it next to the terms, in the same repository, checks it in plain
language and shows it on the website.

This guide shows each part in detail, with commands. Is it your first ontology? Then do
[part 5 of the tutorial](../../getting-started/tutorial/5-ontology.md) first; this guide continues with its roastery project. The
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

They aren't a filter that refuses data; they are statements to conclude from. If something has a carrier, it counts as a
shipment, and whatever is its carrier counts as a carrier. So choose the class that is true for everything with the property.

**Two domains mean *and*, not *or*.** With the domains *Shipment* and *Shipping unit*, everything that has the property
counts as both. For a property that either can have, choose one class that covers them, such as a broader class of the two. The
form warns about this, and so does `termloom check` (rule `several-domains`). If you do mean both, leave it: it is only a
warning.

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
[Relationships and foreign keys](data.md#relationships-and-foreign-keys)).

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

## Add rules

Rules (OWL restrictions) say what every member of a class has, for example that every roasted bean has
exactly one roast date. The easiest way to add them is the [editor](../editor/rules-and-definitions.md#rules-and-full-definitions)
(`termloom edit`). Each rule is a sentence, *grown in: exactly 1 Growing region*, made of a property, how many, and what. You can also give them to
`add class` in the Manchester syntax that Protégé uses:

<!-- test -->
```bash
termloom add class "Single-origin bean" --module beans --subclass-of "Roasted bean" \
    --definition "Roasted beans that were all grown in one region." \
    --rule "'grown in' exactly 1 'Growing region'"
```

A rule needs a relation, and the relation needs the class first. So add the rule afterwards, with the same options:

<!-- test -->
```bash
termloom set "Growing region" --rule "inverse 'grown in' only 'Coffee bean'"
```

Write names as identifiers (`grownIn`), as names in single quotes (`'grown in'`), as `prefix:name`, or
as a full IRI in `<…>`. Kinds of value are words or `xsd:` datatypes: `'roast date' some date`.

| Manchester syntax | In words | What it says |
|---|---|---|
| `grownIn some Region` | grown in: at least one Region | at least one value that is a Region |
| `grownIn only Region` | grown in: only Region | every value is a Region (there may be none) |
| `grownIn exactly 1 Region` | grown in: exactly 1 Region | also `min` (at least) and `max` (at most) |
| `roastLevel value dark-roast` | roast level: Dark roast | this one individual, or a value such as `"dark"` |
| `knows Self` | knows: itself | linked to itself |
| `inverse grownIn some Bean` | (inverse of grown in): at least one Bean | the other direction: a bean is grown in it |
| `A and B`, `A or B`, `not A` | A and B, ... | all of, any of, not; with brackets |
| `{dark-roast, light-roast}` | one of Dark roast, Light roast | exactly these individuals |
| `altitude some xsd:integer[>= 1500]` | altitude: at least one whole number (at least 1500) | a value within limits |

Rules can be written in the class's file too, or in Protégé (below). Run `termloom check --fix` afterwards.
The website and the pull-request summary put rules in words: *grown in: exactly 1 Growing region*.
Axioms about several classes at once, such as `owl:AllDisjointClasses`, go in the module's
`_ontology.ttl`.

## Full definitions

A rule says what is true of every member. A **full definition** says what makes something a member,
and nothing else: a single-origin bean *is* a roasted bean grown in exactly one region. It is an
`owl:equivalentClass` with a class expression. A reasoner then knows that every roasted bean grown in
exactly one region is a single-origin bean, even if nobody said so.

<!-- test -->
```bash
termloom add class "Region-labelled bean" --module beans \
    --definition "Coffee beans whose region of growth is known." \
    --defined-as "'Coffee bean' and ('grown in' some 'Growing region')"
termloom check
```

In the editor, **Full definition (equivalent class)** on a class's form builds one with the same rows and groups as rules.
Use full definitions with care: anything that fits is counted as a member, also by accident.

## Keys, and kinds without overlap

A **key** (`owl:hasKey`) names the properties whose values together identify a member: two lots
with the same lot number are the same lot. A class **divided into** kinds (`owl:disjointUnionOf`)
says that every member is exactly one of them: each kind is a kind of the class, no two overlap, and
there are no others.

<!-- test -->
```bash
termloom add property "lot number" --module beans --domain "Coffee bean" --range text \
    --definition "The number the farm gives a lot of beans."
termloom add class "Washed bean" --module beans --subclass-of "Green bean" \
    --definition "Green beans whose fruit was washed off before drying."
termloom add class "Natural bean" --module beans --subclass-of "Green bean" \
    --definition "Green beans dried inside the fruit."
termloom add class "Processed bean" --module beans --subclass-of "Green bean" \
    --definition "Green beans after processing at the farm." \
    --divided-into "Washed bean, Natural bean" --key "lot number"
termloom check
```

Separate several properties of one key, or the kinds, with commas; repeat the option for a second
key. In the editor they are **Key** and **Disjoint union of** on the class's form. Groups
of classes that never overlap written as `owl:AllDisjointClasses` in a module's `_ontology.ttl` are
shown on each class's form; change them in the file.

## Values of a class

The members of some classes are words: the transport modes, the statuses of a shipment, the incoterms. Such a value is a term already, so
it doesn't have to exist again as an individual. Say in the class where its values are:

```bash
termloom set TransportMode --values-under transport-mode
```

Every term under *Transport mode*, at any depth, is now a value of the class. A term that you add there later is one at once, and a rule can
name it: `usesTransportMode value road-transport`. The term *Transport mode* itself is not a value. In the
[editor](../editor/classes-and-properties.md#members-of-a-class), it is the field *Its values are the terms under*. `termloom add class` has the same option.

In the file it is a [full definition](#full-definitions), in standard OWL and SKOS:

```turtle
acmeo:TransportMode owl:equivalentClass [
    a owl:Restriction ;
    owl:onProperty skos:broaderTransitive ;
    owl:hasValue acme:transport-mode
] .
```

A SKOS concept is an individual in OWL, so a term can be a member of a class. What termloom publishes says it of each term too
(`acme:road-transport a skos:Concept, acmeo:TransportMode`), so other programs don't need a reasoner to know it.

Use this only when *every* term under it is a value. Does the list have terms that only group others? Then they count as values too.

If the class also has individuals, `termloom check` [says which ones exist twice](../../reference/validation-rules.md#value-twice).

## Add individuals

An individual is one particular thing, rather than a kind of thing: the roast level *Dark roast*, the
farm *Finca La Esperanza*. Use them for things in the world that everyone refers to, and that you want to
record facts about. For a list of words, the terms can be [the values themselves](#values-of-a-class). (Data about everyday batches belongs in your systems, not in the ontology.)

```bash
termloom add individual "Dark roast" --module beans --type RoastLevel \
    --definition "Roasted until the beans are dark brown and oily."
termloom add individual "Finca La Esperanza" --module beans --type Farm \
    --value "altitude=1650"
```

Each individual has a file in the module's `_individuals/` folder, named after its identifier
(`dark-roast.ttl`), and is an `owl:NamedIndividual` and a member of its classes. `--value property=value`
gives it a value: an individual's identifier for a relationship, otherwise a text, number or date
that fits the property's kind of value. `--term` links it to the term that names it, and takes that term's
names and definitions along. `--same-as` names the same thing elsewhere, such as in another
dataset (`owl:sameAs`), and `--different-from` an individual that is surely another one
(`owl:differentFrom`): reasoners don't assume that two names mean two things. In the [editor](../editor/classes-and-properties.md),
**+ Individual** on a class starts one, and the form offers the properties meant for its classes.

Individuals get their own namespace, so their web addresses never clash with those of terms or
classes. By default it is `<base_iri>id/` (or `…/id/` next to a `base_iri` that ends in `/def/`), with
the prefix `<prefix>id`:

```yaml
individuals:
  iri: https://data.example.com/id/   # default: see above
  prefix: rstid                       # default: prefix + "id"
```

`termloom check` checks individuals too: that each is a member of a class that exists, isn't a
member of two classes that never overlap, and has values that fit their properties. A date must look
like `2026-12-06`, a relationship must link to an individual, and a property meant for another class
is a warning. The website has a page for every individual, and class pages list their members.

## Check it

`termloom check` checks the ontology along with the terms: every class and property needs a name,
a module (`rdfs:isDefinedBy`) and preferably a definition; references to classes, properties and terms
must exist; ranges must fit the kind of property; subclass links can't form a loop. See
[Validation rules](../../reference/validation-rules.md) for the full list.

It also finds classes that can never have members, and says why, without a reasoner:

- a class that is a kind of two classes that never overlap (`owl:disjointWith`,
  `owl:AllDisjointClasses`);
- counts that contradict each other, also with rules inherited from broader classes, or with a
  property that has at most one value (`owl:FunctionalProperty`): *at least 2* and *at most 1*;
- *only X* together with *at least one Y*, where X and Y never overlap;
- *at least one Y* where the property's values (its `rdfs:range`) never overlap with Y.

```text
ERROR    Roasted bean (rsto:RoastedBean): can never have members: roast date must have at least 2, and at most 1 (from Coffee bean).  [vocab/beans/_ontology/RoastedBean.ttl]
```

These are the mistakes people make by hand. A full OWL reasoner finds every case: see
[Run a reasoner](reasoner.md).

## On the website

`termloom build` makes a page for every class, property and individual. A class page starts with a
summary in plain words, by aspect: what it is (*Every Pallet is a Shipping unit*), what it has (its
rules, also those of its broader classes: *Every Pallet carries: at least one Unit (as every Shipping
unit)*) and what it can't be (*A Pallet is never also a Container*). Then come its examples (its
individuals) and non-examples (classes beside it that nothing can also be), its place among the
classes, its rules, its properties and those from each broader class (*Properties from Shipping
unit*), the term it models, and **Used by**: the rules of other classes, the properties whose value it
is, the SHACL rules that check it. Property pages say what the property links (*has carrier links
Shipment to Carrier*), its characteristics and its chains. The term's page links back to the class. Module pages list the classes as a tree, and the Turtle download
includes the ontology with its `owl:Ontology` header.

Visitors can comment on classes and suggest changes, like on terms. The feedback goes to the module's
steward. If you use the [feedback bot](../admins/feedback-bot.md) and changed `ontology.iri`, set
`ONTOLOGY_IRI` in its `wrangler.toml` too.

## In Protégé

[`convert to protege` and `convert from`](protege.md) include the ontology: `convert to protege` adds the `owl:Ontology` header (made
from `ontology` in `ontology.yaml`, with your `imports`), and `convert from` puts new classes and properties
in `_ontology/` and leaves the header out again.

## Settings

```yaml
ontology:
  iri: https://data.example.com/def/ontology/   # default: base_iri + "ontology/"
  prefix: rsto                                  # default: prefix + "o"
  title: Roastery ontology                      # default: the title + " ontology"
  imports: [https://schema.org/]                # owl:imports in the header
individuals:
  iri: https://data.example.com/id/             # default: base_iri + "id/"
```

Choose `iri` once, before you publish: like term identifiers, class identifiers are permanent.
See [Settings](../../reference/settings.md).

## Who looks after what

The ontology lives in the `_ontology/` folders, so a `CODEOWNERS` file can ask ontology engineers to
review changes there while stewards keep reviewing the terms:

```text
/vocab/*/_ontology/   @acme/ontology-engineers
/vocab/*/_ontology.ttl @acme/ontology-engineers
```

The editor on the website edits terms only.
