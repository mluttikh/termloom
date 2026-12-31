# Work in a spreadsheet

*For stewards, for experts who prefer Excel, and for those who set up a vocabulary.*

There are two reasons to use a spreadsheet. Most vocabularies **start as one**: a list of words that somebody made. And some people would rather
**work through a list** in Excel than open an editor. For both, termloom reads the sheet, says what will change, and makes it one change that is reviewed like any other.

## Start from a list you have

Is the project still empty? `termloom edit` can take the list: choose *Bring a list*, and paste it or pick the file. It shows what
it understood before it adds anything.

At the command line, save the list as an Excel file (`.xlsx`) or as CSV (UTF-8), with a header row. Only `label` is required:

```csv
label,definition,broader,synonyms,label@nl
Coffee bean,"The seed of the coffee plant, used to make coffee.",,,Koffieboon
Arabica,"Beans of the Coffea arabica plant, with a mild, sweet taste.",Coffee bean,,Arabica
Robusta,"Beans of the Coffea canephora plant, with a strong, bitter taste.",Coffee bean,canephora,Robusta
```

```bash
termloom add module beans --title "Coffee beans"      # if the module doesn't exist yet
termloom sheet import glossary.csv --module beans --dry-run   # list what would change
termloom sheet import glossary.csv --module beans
termloom check
```

`termloom check` then says what to repair: usually duplicate names, missing definitions, and broader terms that don't exist because of a typo. Commit on a branch and open a pull request.
`termloom guide` says what the words still need after that. See [From words to an ontology](../../concepts/pipeline.md).

From then on, the files are the source and not the list. Do you get a longer list later? Import it with `--new-only`: the terms that the project has stay as they are, and only new ones
are added. Without it, a row with an `id` that the project has changes that term, where the sheet says something else.

The demo has a complete example:
[`import/glossary.csv`](https://github.com/mluttikh/termloom/blob/main/examples/acme-logistics/import/glossary.csv).

## Change a module in Excel

Get the sheet in any of these ways. They give the same file.

- **Website:** on a module's page, *Download the terms for Excel*. Experts can download it themselves.
- **Editor:** under *More actions* on any of a module's views, *Download for Excel* (or *Download as CSV*). On the
  website, this includes the changes in your draft.
- **Command line:** `termloom sheet export --module beans` writes `beans.xlsx`. Use `-o beans.csv`
  for CSV, and leave out `--module` for every module in one sheet (it then gets a `module` column).

The sheet has one row per term, in the order of the module's tree, and an *About* sheet that explains
the columns. Columns that few terms need, such as `sources` and notes, are there when a term has some.

### Change it

Change cells, and add rows for new terms. A new row needs at least a `label`; its broader term may be
another new row.

The sheet changes nothing that it doesn't show. Links of other kinds, notes, and anything written by
Protégé or by hand stay as they are. Removing a row doesn't delete the term. To withdraw a term, set
its `status`. Moving a term to another module is done in the [editor](../editor/retire-a-term.md#move-a-term-to-another-module).

**Renaming a term** in the sheet doesn't keep its old name, because the sheet has a column for the other names:
add the old name to `synonyms` if people still search for it. The list of what will change says when a name
goes.

### Import it

- **Editor:** *Import a spreadsheet…* under *More actions* on any of a module's views. The editor lists what will change, and
  saves it as one change in your draft. Submit it for review as usual. On your computer
  (`termloom edit`), it writes the files.
- **Command line:**

  ```bash
  termloom sheet import beans.xlsx --dry-run   # list what would change
  termloom sheet import beans.xlsx
  termloom check
  ```

  Then commit on a branch and open a pull request.

Both accept `.xlsx` files and CSV files, including CSV saved with semicolons, as Excel does in many
countries. Columns that termloom doesn't know, such as a column for your own notes, are left out.

In a CSV file, a cell that starts with `=`, `+`, `-` or `@` gets an apostrophe before it (`'-20 °C`), as a
spreadsheet would run it as a formula. The import takes it off again. Excel files don't need this.

The import is all or nothing. If a row has a problem, nothing is imported and every problem is
listed with its row number. Typical problems are an unknown broader term, an unknown status, an empty
name, or a hierarchy that would make a loop.

### Changed in the meantime

`_version` is a short checksum of the row as it was exported. Suppose someone changes a term in the
editor after you sent out the sheet, and the sheet also changes that term. The import then refuses
that row instead of quietly undoing the other change. Export a new sheet and make the change there.
Rows that change nothing are never a problem.

## The columns

Column names are the same in every sheet; capitals don't matter. A sheet that termloom made also has columns to leave as they are: `id` and `_version`.

| Column | What it holds | Also accepted |
| --- | --- | --- |
| `label` | The term's name in the default language. | `name`, `term`, `word`, `prefLabel` |
| `id` | The identifier. Empty for a new term: termloom makes it from the label (`Green bean` → `green-bean`). | |
| `module` | The module. Or give `--module` for all rows. | |
| `definition` | The definition in the default language. | `meaning`, `description` |
| `scope_note` | When to use the term, and when not. | |
| `broader`, `related` | Other terms, by name or identifier. A broader term may be another row of the sheet, in any order. | |
| `synonyms` | Other names. | `altLabel` |
| `search_names` | [Search-only names](../editor/describe-a-term.md#search-only-names): misspellings and other words people search with. | `hiddenLabel` |
| `status` | `draft` (default), `approved`, `deprecated` or `withdrawn`. | |
| `replaced_by` | For a deprecated term: the term to use instead. For a term split in parts, each of them. | |
| `examples` | Examples of the term in use, one per line in the cell. | `example` |
| `usage_rules` | [Usage rules](usage-rules.md), one per line in the cell. | |
| `codes` | [Codes](../editor/describe-a-term.md#codes), each with its code system in brackets: `ROAD (Transport codes)`. The code system must exist already. A code in no system has no brackets. | |
| `see_also` | Web addresses of other pages. | |
| `experts` | [Experts](module-guidance.md#experts) to ask about the term: `@name` or `@organisation/team`. | |
| `groups` | The [groups of terms](groups.md) it is in, by name or identifier. Importing changes the groups' own files; an ordered group gets a new member at the end. | |
| `sources` | Where the definition comes from ([sources](../editor/describe-a-term.md#sources)), one per line in the cell: a text such as `EN 13698-1:2003`, or a web address. | |
| `exact_match`, `close_match`, `broad_match`, `narrow_match`, `related_match` | [Links to other vocabularies](../editor/link-vocabularies.md): a web address, or a prefix that the project knows and the name there, such as `schema:Organization`. | |
| `note`, `history_note`, `editorial_note` | The term's [notes](../editor/describe-a-term.md#notes), one per line in the cell. | `historyNote`, `editorialNote` |
| `label@nl`, `definition@nl`, … | A text in another language, with its code after the `@`. The language must be in `languages` in `ontology.yaml`, for example `languages: [en, nl]`. | |
| `_version` | Leave it as it is: see [Changed in the meantime](#changed-in-the-meantime). | |

- **Several values in one cell** go with a semicolon (or `|`) between them. Texts that can have a semicolon themselves, such as examples and usage rules, go one per line: Alt+Enter in Excel, Ctrl+Enter
  in Google Sheets.
- **A sheet that termloom made has only the columns that its terms use.** To give the first term a group, a source, a note or a link, add the column.
- **A name that more than one term has** is written as an identifier, so it always points to the right term.
- **A term with [more than one](../editor/describe-a-term.md#more-than-one-in-a-language) definition or scope note** in a language has them one per line in the cell; change a line to change that
  one. A sheet exported before termloom 0.6.0 held only the first: export again before changing it.
