# Groups of terms

*For stewards, in the editor.*

The hierarchy says what a term *is*: a Euro pallet is a kind of Pallet, a Pallet a kind of Shipping unit. A
**group** says what terms are *for*: the load carriers a warehouse system offers, the steps an order goes
through, the terms a customer tracking page shows. Its members can come from any level of the hierarchy and
from any module, and joining a group changes nothing about what a term means.

In SKOS a group is a `skos:Collection`, and a group whose order matters an `skos:OrderedCollection`. termloom
calls both a *group*; the files and the technical details say `skos:Collection`.

| Use | For |
| --- | --- |
| A broader term | What the terms are: a Euro pallet is a Pallet. Each term has its place in one hierarchy. |
| A group | A choice or a purpose: the load carriers in a dropdown, the steps of a process, the terms of one screen or report. A term can be in many groups. |
| A related term | One term that brings another to mind. |


## Make and change a group in the editor

- **A new group**: in a module, *More actions › New group of terms*, or *New group* under the module's
  *Groups of terms*. Give it a name (the identifier follows it), a definition and its members: terms, or
  other groups.
- **Its order**: switch on *Keep in this order* for steps, stages or a list a system shows in a fixed order.
  Drag a member to its place, or select it and press ++alt+arrow-up++ or ++alt+arrow-down++; *Sort A to Z*
  starts from the names.
- **Change a group**: *Edit* on its page. *Delete group…* removes the group, not its members.
- **From a term**: the *Groups* field on the term's form. Saving changes the term's groups too, in their own
  files; a term joins an ordered group at the end.
- **Many terms at once**: in the table view, filter to the terms you want, then *Add these terms to a
  group…*, to a group there is or a new one.
- **In a spreadsheet**: the `groups` column ([Edit in a spreadsheet](spreadsheets.md)).
- **When a term goes**: *Deprecate* and *Merge* say which groups the term is in. With a replacement, the
  replacement takes its place (in an ordered group, the same place); without one, the term stays in the
  group and the checks warn until someone takes it out. *Change identifier* changes its groups too.

## Where they go

By hand: each group has a file of its own in the `_groups/` folder of a module: the module whose steward looks after
it. Its identifier is a name under the base IRI, like a term's, so a group and a term can't share one.

```turtle title="vocab/shipping/_groups/load-carriers.ttl"
@prefix acme: <https://example.org/acme/def/> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

acme:load-carriers
    a skos:Collection ;
    skos:prefLabel "Load carriers"@en, "Ladingdragers"@nl ;
    skos:definition "The things goods are stacked on or packed in for transport, as the warehouse system lists them."@en ;
    skos:member acme:container, acme:euro-pallet, acme:pallet .
```

An ordered group lists its members once, in order:

```turtle title="vocab/warehousing/_groups/warehouse-flow.ttl"
acme:warehouse-flow
    a skos:OrderedCollection ;
    skos:prefLabel "Warehouse flow"@en, "Magazijnstroom"@nl ;
    skos:definition "The steps an order goes through in a warehouse, in the order they happen."@en ;
    skos:memberList ( acme:receiving acme:put-away acme:picking acme:packing acme:dispatch ) .
```

A group has no `skos:inScheme`: it belongs to no module's hierarchy, and its members can come from several
modules (the demo's *Customer tracking* holds terms from Shipping and Warehousing). [`termloom check
--only tidy --fix`](../engineers/tidy.md) moves a group's file into `_groups/` of the module whose folder holds it.

## What people see

- Each group has a page at `g/<id>.html`, with its members in a table: each member's module and broader
  terms, numbered for an ordered group. Like every page, it comes as Markdown, JSON, Turtle and JSON-LD
  too.
- A term's page says which groups it is a member of, with links.
- The module page lists the module's groups under *Groups of terms*; the home page lists them all, and
  the search finds them by name.
- The downloads say each member of an ordered group with `skos:member` too, as SKOS says it is
  ([S36](https://www.w3.org/TR/skos-reference/#S36)), for tools that don't work it out themselves.

## What the checks look at

`termloom check` and the editor check each group: a member that doesn't exist or isn't a term (an
error); a group that is also a term, or has broader, narrower or related terms (an error: SKOS keeps groups
beside the hierarchy); groups that hold each other in a loop (an error); a deprecated member (a warning,
which names its replacement); an empty group, or an ordered group whose order misses a member or names one
twice (warnings); a group without a name or definition. See
[the validation rules](../../reference/validation-rules.md) (the rules starting with `group-`).

## Who approves a change

Like a term, a group is the steward's of its module.

| Change | Review |
| --- | --- |
| A new group; a member added; the order changed; a name in another language | [Minor](approval.md) |
| A member taken out; the group removed; its name or definition in the main language changed | Major: a system that offers the group loses a value, or reads it differently |

A group that holds another group works: its page lists the inner group as *a group*, and the checks find
loops. A group without an identifier of its own, inside another group, is kept but gets no page.

## Use a group in other systems

A group kept in the vocabulary is a choice list systems can share, so a dropdown, a code list and an
assistant offer the same terms in the same order.

- **The term picker**: `data-group="load-carriers"` on a field offers only that group's terms; with nothing
  typed, the down arrow lists them, an ordered group's in its order ([The term picker](../engineers/term-picker.md)).
- **The website's data**: `api/groups.json` has every group with its members, in order, each with its
  identifier, name, module and status. `api/index.json` points to it.
- **The ontology digest**: `groups` beside the entities, for tools that bind data to the vocabulary
  ([Ontology digest](../../reference/ontology-digest.md)).
- **AI assistants**: `termloom ai serve` has `list_groups` and `get_group` ([AI assistants](../engineers/agents.md)).
