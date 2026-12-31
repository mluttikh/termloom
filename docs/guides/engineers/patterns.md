# Create many terms from a pattern

*For ontology engineers, who write the pattern, and for everybody who then uses it.*

Many terms and classes follow the same shape: *a shipment by one transport mode*, *a container of one
size*. A **pattern** describes that shape once. Then anyone can make many of them from a table, in the
editor or from a spreadsheet, and every row is checked before anything is made.

## A pattern file

A pattern is a file in `patterns/`. This one, from the demo, makes one class per transport mode:

```yaml
title: Shipment by transport mode
description: A kind of shipment for one transport mode, defined by that mode.
creates: class             # term (the default) or class
module: shipping           # where they go, unless the person picks another
fields:                    # what each row fills in
  - id: mode
    title: Transport mode
    kind: individual       # text (the default), term, class, individual or property
name:
  en: "{mode} shipment"
definition: "A shipment that travels by {mode|lower}."
parents: [Shipment]
defined_as:
  - "Shipment and usesTransportMode value {mode}"
```

A row with *Rail* makes the class *Rail shipment*, under *Shipment*, defined as a shipment whose
transport mode is the individual *Rail*: the same as writing the class by hand.

| Setting | What it is |
|---|---|
| `title`, `description` | What the pattern is for, as the editor shows it. |
| `creates` | `term` or `class`. |
| `module` | The module they go in by default. |
| `fields` | The columns of a row: `id`, `title`, `kind`, `hint`, `optional: true`. A field of kind term, class, individual or property names one, by its name, identifier or `prefix:name`. |
| `name` | The name, with fields in braces. Required in the main language; other languages are optional. |
| `definition`, `example`, `scope_note` | Texts, the same way. |
| `synonyms` | Other names: a list, or a list per language. |
| `parents` | Broader terms (`creates: term`) or superclasses (`creates: class`). |
| `related` | Related terms (terms only). |
| `defined_as`, `rules` | For classes: a definition (*is exactly*) and rules (*is a kind of*), in [the words of the class form](ontology.md). |
| `identifier` | The identifier, if it shouldn't be made from the name. |
| `status` | The status of what it makes (default draft). |

In a text, `{mode}` is the field's value; for a field that names something, its name. `{mode|lower}`,
`{mode|upper}` and `{mode|capital}` change its case. In `parents`, `defined_as` and `rules`, a field
that names something stands for that thing itself. A text that uses an optional field that is empty is
left out.

`termloom check` reports a pattern file it can't use (rule `pattern`).

## Using a pattern

**In the editor**: a module's page lists the patterns under *Many similar ones at once* (or press
++ctrl+k++ and type *pattern*). Fill in a row per term or class, or copy rows from a spreadsheet and
paste them into the first cell. Each row shows what it makes, or what is wrong with it: a name or
identifier that exists already, a field that names nothing, two rows that make the same thing.
*Create* makes them all at once, as one change, when every row is right.

**From a spreadsheet**: a CSV or Excel file with a column per field (its id or title) and a row per term
or class:

```console
$ termloom sheet fill shipment-by-mode modes.csv --dry-run
  + row 2: Rail shipment (RailShipment)
  + row 3: Sea shipment (SeaShipment)
  x row 4: Road shipment (RoadShipment)
      - There is already a class or property with the identifier "RoadShipment".
```

Without `--dry-run`, and with no row in error, it writes the files. Commit them on a branch and open a
pull request, so they are reviewed together.
