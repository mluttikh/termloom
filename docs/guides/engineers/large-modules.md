# Grow a large module

termloom handles modules of thousands of terms. Two things change as a module grows.

## GitHub's folder limit

GitHub's website shows at most 1,000 files per folder. `termloom validate` warns when a module's folder
reaches 800 files (rule `crowded-folder`), and reports an error above 1,000. Then switch the module to
sub-folders by first letter:

```bash
termloom layout beans by-letter --dry-run    # what would move
termloom layout beans by-letter
termloom validate
```

`vocab/beans/green-bean.ttl` moves to `vocab/beans/g/green-bean.ttl`, with `git mv`, so each file's
history is kept. Identifiers and IRIs don't change, and the website looks the same. The setting is
stored as `layout: by-letter` on the module in `ontology.yaml`, and `add`, `import-csv`, the editor and
`split` follow it. `termloom layout beans flat` moves them back. Files that hold several terms are
left where they are; [`termloom tidy`](tidy.md) gives their terms files of their own.

The editor on the website asks GitHub for files folder by folder, so it stays quick with sub-folders.

## In the editor

Measured on a module of 5,000 terms: the tree draws only the rows in view, the module page and the
map open at once, and the checks run in the background (a few seconds, the first time) without
holding up the page. The **table view** shows 200 rows at a time and the **board** 50 cards per
column, each with *Show more*; to work on a part of a big module, use *Find and filter* instead.

## Splitting a module

A module is also a unit of ownership: one steward, one section of the website, one review campaign at
a time. When a module covers several areas with different experts, consider splitting it into
modules instead, each with its own steward. Terms can link across modules with `broader` and `related`.

## Why one file per term scales

See [One term per file](../../concepts/one-term-per-file.md).
