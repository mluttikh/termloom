# Guidance for a module, and experts

*For stewards, in the editor.*

A module can say things that hold for all its terms, and a term can say whom to ask. Both reach readers of the website, reviewers and AI assistants.

## Module guidance

Some things hold for every term of a module: what the module covers and where to look instead, units and
time zones, which words need a question back, the mistakes people keep making. Write those once, as the
module's guidance, rather than in every term:

```markdown
## Covers
Shipments from our facilities to customers, returns from customers, and the parties and carriers
involved. Warehouse work (receiving, storing, picking, packing, dispatch) is in Warehousing.

## Defaults
- Weights are gross weights in kilograms.
- Delivery dates are the consignee's local date.

## Ask first
- If someone asks about 'volume' without a unit, ask whether they mean shipments, parcels or kilograms.

## Common mistakes
- Counting parcels as shipments: one shipment can travel as several parcels.
```

Every heading is optional; keep to these four where they fit, since tools find the sections by heading
(`list_modules` returns *Covers*). Aim for about 1,500 characters: the guidance goes at the head of every
context pack of the module, before its terms. What is about one term belongs in that term's usage rules,
which come first where the two differ. See [Write usage rules](usage-rules.md).

The module page on the website shows the guidance; `llms-full.txt` gives it before the terms, and
`termloom ai serve` returns it with the context packs and with each of the module's terms. In the editor,
the module's page has a *Guidance for this module* field (*Start with the headings* fills in the four).
Changing it is a major change, like a usage rule.

In the files it is one `cmns-av:usageNote` per language on the module's scheme, in
`vocab/<module>/_scheme.ttl`:

```turtle
acme:shipping
    a skos:ConceptScheme ;
    skos:prefLabel "Shipping"@en ;
    cmns-av:usageNote """## Covers
Shipments from our facilities to customers, ...

## Common mistakes
- Counting parcels as shipments: one shipment can travel as several parcels."""@en .
```

## Experts

An expert is someone to ask about a term, besides the module's steward: the person in operations who
knows what a *Delivery* is in practice. Name at most three per term, as GitHub users or teams:

- The term's page says *Ask about this term: @ana-ops (expert) · @mluttikh (steward of Shipping)*, and
  `termloom ai serve` returns `experts` and `stewards` with the term, so an assistant can say whom to ask.
- Feedback on the term mentions the experts in its first reply; the steward is still assigned.
- A pull request that changes the term asks its experts to have a look. Their approval isn't required:
  the steward still approves a major change.
- Experts belong to one term: narrower terms don't take them over.

In the editor they are under *Status*: type `@ana-ops` and press Enter for each; a name the editor
can't use (not a GitHub user or team, an e-mail address or a web page) stays in the box with a note.
In spreadsheets they are the `experts` column, as `@ana-ops; @acme/fleet`; on the website, *Change the text fields* (under *Suggest a change*) has an *Experts* field. In the files:

```turtle
acme:delivery
    dcat:contactPoint <https://github.com/ana-ops> .
```

A team is `<https://github.com/orgs/acme/teams/fleet>`, shown as `@acme/fleet`; someone without a GitHub
account can be `<mailto:ana@example.org>`, though then they are only shown, not mentioned. Adding or
removing an expert is a minor change. To ask for an expert on every term, add `expert` to
`readiness.ai.checks` (see [Ready for data and AI](ready-for-ai.md)).
