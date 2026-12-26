# Work in a spreadsheet

Some people would rather work through a list in Excel than open an editor. The spreadsheet round trip
lets them do that: export a module's terms, have them change the file, and import it again. Only the
cells that changed change the terms, and the import becomes one change that is reviewed like any
other.

## Get the sheet

Use any of these. They give the same file.

- **Website:** on a module's page, *Download the terms for Excel*. Experts can download it themselves.
- **Editor:** under *More actions* on any of a module's views, *Download for Excel* (or *Download as CSV*). On the
  website, this includes the changes in your draft.
- **Command line:** `termloom export-sheet --module beans` writes `beans.xlsx`. Use `-o beans.csv`
  for CSV, and leave out `--module` for every module in one sheet (it then gets a `module` column).

The sheet has one row per term, in the order of the module's tree, and an *About* sheet that explains
the columns. Which columns it has depends on the module's [stage](../../concepts/pipeline.md): a
taxonomy adds `broader`, a thesaurus adds `related`, `search_names` and `see_also`. A column that a term already uses
is always included.

| Column | What it holds |
| --- | --- |
| `id` | The identifier. Leave it as it is. To add a new term, leave it empty. |
| `label`, `synonyms`, `definition`, `scope_note` | The texts in the default language. |
| `search_names` | The term's [search-only names](../editor/describe-a-term.md#search-only-names): misspellings and other words people search with, separated by semicolons. From the thesaurus stage, or when a term has some. |
| `examples` | Examples of the term in use, one per line in the cell (Alt+Enter in Excel, Ctrl+Enter in Google Sheets). Sheets with the older `example` column still import. |
| `usage_rules` | The term's [usage rules](usage-rules.md) in the default language, one per line in the cell (Alt+Enter in Excel, Ctrl+Enter in Google Sheets). |
| `codes` | The term's [codes](../editor/describe-a-term.md#codes), each with its code system in brackets: `ROAD (Transport codes)`. A code in no system has no brackets. Shown when the project has code systems, or a term has a code. |
| `broader`, `related`, `replaced_by` | Other terms, by name or identifier. A deprecated term split in two has both in `replaced_by`. |
| `status` | `draft`, `approved`, `deprecated` or `withdrawn`. |
| `see_also` | Web addresses. |
| `experts` | Who to ask about the term ([experts](usage-rules.md#experts)): `@name` or `@organisation/team`. |
| `groups` | The [groups of terms](groups.md) it is in, by name or identifier, separated by semicolons. Importing changes the groups' own files; an ordered group gets a new member at the end. Only in a sheet whose terms are in a group; to add the first, add the column. |
| `sources` | Where the definition comes from ([sources](../editor/describe-a-term.md#sources)), one per line in the cell: a text such as `EN 13698-1:2003`, or a web address, which becomes a link. Only in a sheet whose terms have sources; to add the first, add the column. |
| `exact_match`, `close_match`, `broad_match`, `narrow_match`, `related_match` | The term's [links to other vocabularies](../editor/link-vocabularies.md), separated by semicolons: a web address, or a prefix that the project knows and the name there, such as `schema:Organization`. Only in a sheet whose terms have such a link; to add the first, add the column. |
| `note`, `history_note`, `editorial_note` | The term's [notes](../editor/describe-a-term.md#notes), history notes and notes for editors in the default language, one per line in the cell. Only in a sheet whose terms have them; to add the first, add the column (`historyNote` and `editorialNote` are understood too). |
| `label@nl`, `synonyms@nl`, `search_names@nl`, `definition@nl`, `scope_note@nl` | The same in another language. |
| `_version` | Leave it as it is (see below). |

Separate several values in one cell with semicolons. A name that more than one term has is written as
an identifier, so it always points to the right term.

A term with [more than one](../editor/describe-a-term.md#more-than-one-in-a-language) definition or scope note in a
language has them one per line in the cell; change a line to change that one. Sheets exported before
termloom 0.6.0 still import, but for such a term they held only the first: export again before
changing it.

## Change it

Change cells, and add rows for new terms. A new row needs at least a `label`; its broader term may be
another new row.

The sheet changes nothing that it doesn't show. Links of other kinds, notes, and anything written by
Protégé or by hand stay as they are. Removing a row doesn't delete the term. To withdraw a term, set
its `status`. Moving a term to another module is done in the [editor](../editor/retire-a-term.md#move-a-term-to-another-module).

**Renaming a term** in the sheet doesn't keep its old name, because the sheet has a column for the other names:
add the old name to `synonyms` if people still search for it. The list of what will change says when a name
goes.

## Import it

- **Editor:** *Import a spreadsheet…* under *More actions* on any of a module's views. The editor lists what will change, and
  saves it as one change in your draft. Submit it for review as usual. On your computer
  (`termloom edit`), it writes the files.
- **Command line:**

  ```bash
  termloom import-sheet beans.xlsx --dry-run   # list what would change
  termloom import-sheet beans.xlsx
  termloom validate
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
