# Grow a large module

*For those who look after a module of about a thousand terms or more.*

termloom handles modules of thousands of terms. Two things change as a module grows.

## GitHub's folder limit

GitHub's website shows at most 1,000 files per folder. `termloom check` warns when a module's folder
reaches 800 files (rule `crowded-folder`), and reports an error above 1,000. Then switch the module to
sub-folders by first letter:

```bash
termloom set beans --layout by-letter --dry-run    # what would move
termloom set beans --layout by-letter
termloom check
```

termloom takes as many letters as it needs to keep each folder below 800 files. That matters for terms whose
identifiers begin alike, such as codes: with two letters, `30213100` goes to `vocab/codes/3/0/30213100.ttl`.
Choose the number yourself with `--letters 2`. Has the module grown since, and does `termloom check` warn
again? Then run the same command again.

`vocab/beans/green-bean.ttl` moves to `vocab/beans/g/green-bean.ttl`, as `git mv` does it, so each file's
history is kept. Identifiers and IRIs don't change, and the website looks the same. The setting is
stored as `layout: by-letter` on the module in `ontology.yaml`, with `letters: 2` when it is more than one, and `add term`, `sheet import`, the editor and
`convert from` follow it. `termloom set beans --layout flat` moves them back. Files that hold several terms are
left where they are; [`termloom check --only tidy --fix`](tidy.md) gives their terms files of their own.

The editor on the website asks GitHub for files folder by folder, so it stays quick with sub-folders.

## In the editor

Measured on a module of 5,000 terms: the tree draws only the rows in view, the module page and the
map open at once, and the checks run in the background (a few seconds, the first time) without
holding up the page. The **table view** shows 200 rows at a time and the **board** 50 cards per
column, each with *Show more*; to work on a part of a big module, use *Find and filter* instead.

## A list of codes that isn't yours

Thousands of codes that others maintain, such as the product codes of the European Union, are better read than copied:
see [A code list of others](external.md#a-code-list-of-others).

## Splitting a module

A module is also a unit of ownership: one steward, one section of the website, one review campaign at
a time. When a module covers several areas with different experts, consider splitting it into
modules instead, each with its own steward. Terms can link across modules with `broader` and `related`.

## Why one file per term scales

See [One term per file](../../concepts/one-term-per-file.md).
