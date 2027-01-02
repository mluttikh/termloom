# Rules and individuals

*For ontology engineers, at the command line and in Turtle files.*

Classes and properties say what there is. Rules say what is always true of them, and individuals are the particular things. This guide goes on where
[Build an ontology on top of the vocabulary](ontology.md) stops, with the same roastery project. The editor has a form for all of it:
[rules and full definitions](../editor/rules-and-definitions.md), and [individuals](../editor/classes-and-properties.md#an-individual). What each word means exactly is in
[The building blocks](../../concepts/building-blocks.md).

## Add rules

Rules (OWL restrictions) say what every member of a class has, for example that every roasted bean has
exactly one roast date. Give them to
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

Rules can be written in the class's file too, or in [Protégé](protege.md). Run `termloom check --fix` afterwards.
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
Anything that fits is counted as a member, also by accident.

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
record facts about. For a list of words, the terms can be [the values themselves](#values-of-a-class). Data about everyday batches belongs in your systems.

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
the prefix `<prefix>id`; [`individuals`](../../reference/settings.md) in `ontology.yaml` changes both.

`termloom check` checks individuals too: that each is a member of a class that exists, isn't a
member of two classes that never overlap, and has values that fit their properties. A date must look
like `2026-12-06`, a relationship must link to an individual, and a property meant for another class
is a warning. The website has a page for every individual, and class pages list their members.

## Classes that can never have members

`termloom check` finds classes that can never have members, and says why, without a reasoner:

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
