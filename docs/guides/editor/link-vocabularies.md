# Link to other vocabularies

*For everybody who writes terms, in the editor.*

Does another vocabulary have the same thing? Then link to it, so that data described with either one can be
joined. You find these links under *Links to other vocabularies* on a term's form: *Same as*
(`skos:exactMatch`), *Close match*, *Broader match*, and so on. When in doubt, choose *Close match*:
[why](../../concepts/building-blocks.md#links-to-other-vocabularies).

## For one term: Look up

**Look up**, below the definition, searches for the term's name in the
[external ontologies](../engineers/external.md) that the project keeps. You can use a result as the start of
your definition, or add it as a *Same as* link.

The project can also switch on Wikidata or a Skosmos vocabulary, in `ontology.yaml`. These are services
outside your organisation, so they are off otherwise, and the editor says what it sends before you click.

## For a whole module: Match with other vocabularies

Choose **Match with other vocabularies** under a module's *More actions*. It lists every term with its links,
and beside it similar names in the vocabulary that you compare with.

1. Mark a suggestion as *Same*, *Close* or *Broader*. Remove a link with ×.
2. For outside services, *Find* looks up one term, and *Find all terms without links* the rest.
3. Save once for all of them.

## For many terms: a spreadsheet

Do you have a list of links already? Put them in a column `exact_match`, `close_match` or `broad_match` of
[the module's spreadsheet](../stewards/spreadsheets.md), and import that.

**What can go wrong:** the same name doesn't mean the same thing. Read the definition in the other vocabulary
before you choose *Same*.
