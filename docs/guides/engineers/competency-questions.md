# Competency questions

*For those who model the ontology, together with the people who ask the questions.*

Competency questions are the questions an ontology must be able to answer, written in plain
language by the people who will use it: *Which carrier handles this shipment?*, *Which shipments
contain dangerous goods?* They are the ontology's requirements. termloom keeps them next to the
module and checks on every change that the ontology still answers them.

You use them twice: you write them in the first of the [five steps](../../concepts/pipeline.md), before the classes, and in the last
step you see whether they have an answer.

## Write them down

One file per module, `questions/<module id>.yaml`, a list of questions:

```yaml
- question: Which carrier handles a shipment?
- question: Which shipments contain dangerous goods?
- question: Who is the consignee of a shipment?
```

That alone is useful: it is what the domain experts agreed the ontology is for, and the
[guide](../../concepts/pipeline.md#what-to-do-next) asks for it. The module's page on the website lists the questions.

## Questions termloom reads itself

A question in one of these forms needs no query: termloom reads it against the ontology, writes the
query, and checks it like any other. It also says what the question names that the ontology doesn't
have yet, as an info in `termloom check`: *There is no property in "contain dangerous goods" in the
ontology yet*, or *There is nothing called "wibble" in the ontology yet.*

| Form | Answers |
| --- | --- |
| Which kinds of *X* are there? | *X*'s narrower classes. Without those, its members, or the narrower terms of its term |
| Which *X*s are there? | The members of *X* |
| Which *X*s *property* (a) *Y*? | Members of *X* with a value of the property that is a *Y*, or that is the individual *Y*: *Which shipments use transport mode road?* |
| What is the *property* of a *X*? | The values of the property of the members of *X* |

Names are the names on the website. Write the property as a plural subject has it (*shipments use*,
*have carrier*, *are stored in*) or as it is named; *Which shipments have a carrier?* finds *has carrier*. When the
property is for another class (its domain), termloom says so: *Gross weight is for Shipping unit, not
Shipment.* Questions about members need data: with [example data](#make-them-checkable) termloom
answers them; without, the question stays open until there is some. A question in another form stays
as it is: give it a query.

## Make them checkable

Add a SPARQL query that answers the question, and what you expect:

```yaml
- question: Which kinds of shipping unit are there?
  query: SELECT ?unit WHERE { ?unit rdfs:subClassOf acmeo:ShippingUnit }
  expect: [Pallet, Parcel, Container]

- question: Can a shipment have more than one carrier?
  query: |
    ASK { acmeo:hasCarrier a owl:FunctionalProperty }
  expect: some

- question: Which carrier handles shipment S-1001?
  query: |
    SELECT ?carrier WHERE { <https://example.org/acme/data/S-1001> acmeo:hasCarrier ?carrier }
  expect: [https://example.org/acme/data/speedy-freight]
  data: examples/shipments.ttl
```

- **`query`**: SPARQL `SELECT` or `ASK`. The project's prefixes (`ontology.yaml` and the files) are
  declared for you.
- **`expect`**: `some` (default: at least one answer, or *yes*), `none` (no answers, or *no*), or a
  list of answers that must be among the results, by identifier (`Pallet`), short form
  (`acmeo:Pallet`) or full IRI.
- **`data`**: example data files (Turtle, relative to the project) that are added to the vocabulary
  and ontology for this question only. Questions about real things need real-looking things: a few
  shipments, carriers and parties. Keep them out of the module folders, for instance in `examples/`.

!!! note "A query sees what is written, not what follows"

    When a parcel came from a container, and a ship carried the container, a rule can say that the ship carried the parcel too. The
    [reasoner](reasoner.md) finds that. A query doesn't, so let it take the steps itself: `?parcel acmeo:cameFrom*/acmeo:carriedBy ?ship`.
    The `*` means any number of steps, also none. For the kinds of a class, write `?x a/rdfs:subClassOf* acmeo:Pallet`.

`termloom check` runs every query (rule `competency-question`): a question that isn't answered
as expected is a warning, and a query that can't run is an error. `termloom guide <module>` and the
module's *How far it is* page on the website show each question as answered (✓), not answered (✗), failing (!) or without a query
yet (–).

The same file holds the module's [test cards](test-cards.md): plain sentences about what the
model itself must say, such as *Every Pallet is a Shipping unit*.

## How else people ask it

People ask the same question in different words, and an AI assistant that answers questions about the data
does better when it has seen a few of them. Add them as `phrasings`, two to four is plenty; mark the
questions a newcomer should start with as `onboarding`:

```yaml
- question: Which carrier handles shipment ACME-1001?
  phrasings:
    - "Who transports shipment ACME-1001?"
    - "Which company carries ACME-1001?"
  onboarding: true
  query: |
    SELECT ?carrier WHERE { ?s acmeo:trackingNumber "ACME-1001" ; acmeo:hasCarrier ?carrier }
```

Put each phrasing in quotes: a question mark or colon can otherwise confuse YAML. The module's page lists
the questions it answers under *Questions this module answers*, the `onboarding` ones first (*start here*),
each with its phrasings; `api/m/<module>.json` has them too, for tools. A wording that two questions share
is a warning: someone asking it couldn't be told which question is meant.

## Tips

- Ask the domain experts what they need to find out, in their words. Two or three questions are enough to start.
- Keep each question small. *Which carrier handles a shipment, and what does it cost?* is two
  questions.
- A question that needs data you don't have yet can stay without a query: it still documents what the
  ontology is for.
- When a question is answered by the vocabulary alone, query the terms: `?unit skos:broader
  acme:shipping-unit`.
