# Import a spreadsheet

*For those who set up the vocabulary, at the command line.*

Most vocabularies start as a spreadsheet. `termloom sheet import` turns one into term files.

Is the project still empty? Then `termloom edit` can also take the list: choose *Bring a list*, and paste it or pick the file. It shows what
it understood before it adds anything.

## Prepare the file

Save the spreadsheet as **CSV (UTF-8)** with a header row. Column names are case-insensitive; only
`label` is required.

| Column | Meaning |
| --- | --- |
| `label` | The term's name in the default language. Also accepted: `name`, `term`, `word`, `prefLabel`. |
| `id` | Identifier. Default: made from the label (`Green bean` → `green-bean`). |
| `module` | Module id. Or give `--module` for all rows. |
| `definition` | The definition in the default language. Also accepted: `meaning`, `description`. |
| `broader` | Broader terms, by id or by label. |
| `related` | Related terms, by id or by label. |
| `synonyms` | Other names. Also accepted: `altLabel`. |
| `search_names` | [Search-only names](../editor/describe-a-term.md#search-only-names): misspellings and other words people search with. Also accepted: `hiddenLabel`. |
| `status` | `draft` (default), `approved`, `deprecated` or `withdrawn`. |
| `examples` | Examples of the term in use, one per line in the cell (not separated by `;`). Also accepted: `example`. |
| `scope_note` | When to use the term, and when not. |
| `usage_rules` | [Usage rules](../stewards/usage-rules.md), one per line in the cell (not separated by `;`). |
| `see_also` | Links to other pages. |
| `experts` | [Experts](../stewards/usage-rules.md#experts) to ask about the term: `@name` or `@organisation/team`. |
| `codes` | [Codes](../editor/describe-a-term.md#codes) that your data stores for the term, each with its code system in brackets: `ROAD (Transport codes)`. The code system must exist already. |
| `exact_match`, `close_match`, `broad_match`, `narrow_match`, `related_match` | [Links to other vocabularies](../editor/link-vocabularies.md): a web address, or a prefix that the project knows and the name there, such as `schema:Organization`. |
| `replaced_by` | For deprecated terms: the term to use instead; for a term split in parts, each of them. |
| `label@nl`, `definition@nl`, `synonyms@nl`, `search_names@nl`, `examples@nl`, `scope_note@nl`, `usage_rules@nl` | The same in another language (any language code). |

Separate several values in one cell with `;` or `|`. A broader term may be a term in the same file,
in any order. Cells may be separated by commas or by semicolons, as Excel does in many countries. Excel files (`.xlsx`) work too. The command names each column that it doesn't know, and leaves that one out.

```csv
id,module,label,definition,broader,synonyms,status,label@nl
coffee-bean,beans,Coffee bean,"The seed of the coffee plant, used to make coffee.",,,approved,Koffieboon
arabica,beans,Arabica,"Beans of the Coffea arabica plant, with a mild, sweet taste.",coffee-bean,,draft,Arabica
robusta,beans,Robusta,"Beans of the Coffea canephora plant, with a strong, bitter taste.",coffee-bean,canephora,draft,Robusta
```

## Import

```bash
termloom add module beans --title "Coffee beans"      # if the module doesn't exist yet
termloom sheet import glossary.csv
termloom check
```

See first what it would do with `--dry-run`. If one row is wrong, nothing is imported.

You can run the import again after adding rows. With `--new-only`, the terms that the project has stay as they are, and only new
ones are added. Without it, a row with an `id` that the project has changes that term, where the sheet says something else.

Translations need the language in `languages` in `ontology.yaml`, for example `languages: [en, nl]`.

## After the import

Run `termloom check` and fix what it reports: usually duplicate names, missing definitions, and
broader terms that don't exist because of a typo. Then commit, push and open a pull request.

Then run `termloom guide`: it says what the imported terms still need, such as a definition or a broader term, and what to do
after that. See [From words to an ontology](../../concepts/pipeline.md).

From then on, treat the files as the source, not the spreadsheet: people edit through the website,
the [editor](../stewards/editor.md) or pull requests. To keep working in a spreadsheet, use the
[round trip](../stewards/spreadsheets.md): `termloom sheet export` makes the sheet, and `termloom sheet import` takes it back.

The demo's spreadsheet is a complete example:
[`examples/acme-logistics/import/glossary.csv`](https://github.com/mluttikh/termloom/blob/main/examples/acme-logistics/import/glossary.csv).
