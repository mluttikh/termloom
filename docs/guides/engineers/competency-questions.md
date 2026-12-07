# Competency questions

Competency questions are the questions an ontology must be able to answer, written in plain
language by the people who will use it: *Which carrier handles this shipment?*, *Which shipments
contain dangerous goods?* They are the ontology's requirements. termloom keeps them next to the
module and, when they have a query, checks on every change that the ontology still answers them.

## Write them down

One file per module, `questions/<module id>.yaml`, a list of questions:

```yaml
- question: Which carrier handles a shipment?
- question: Which shipments contain dangerous goods?
- question: Who is the consignee of a shipment?
```

That alone is useful: it is what the domain experts agreed the ontology is for, and readiness for
the *ontology* stage asks for it. The module's page on the website lists the questions.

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

`termloom validate` runs every query (rule `competency-question`): a question that isn't answered
as expected is a warning, and a query that can't run is an error. `termloom readiness` and the
module's page show each question as answered (✓), not answered (✗), failing (!) or without a query
yet (–).

The same file holds the module's [test cards](test-cards.md): plain sentences about what the
model itself must say, such as *Every Pallet is a Shipping unit*.

## Tips

- Start with the questions, before the classes. Ask the domain experts what they need to find out,
  in their words.
- Keep each question small. *Which carrier handles a shipment, and what does it cost?* is two
  questions.
- A question that needs data you don't have yet can stay without a query: it still documents what the
  ontology is for.
- When a question is answered by the vocabulary alone, query the terms: `?unit skos:broader
  acme:shipping-unit`.
