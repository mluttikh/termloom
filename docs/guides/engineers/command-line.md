# Work at the command line

A few commands take a term from looking it up to a pull request. They do what the editor does, so you can use both. The examples
are from the [logistics demo](../../getting-started/demo.md).

## Find a term

```console
$ termloom find palet --limit 2
Pallet  (term)  acme:pallet
    A flat transport structure that supports goods so that they can be lifted by a …
Pallet  (class)  acmeo:Pallet
    A flat transport structure that supports goods so that they can be lifted by a …
```

It searches names, other names, misspellings that the project knows, and definitions. Drafts and retired terms are there too,
with their status. `--kind`, `--module` and `--status` make the list shorter.

## Show it

```console
$ termloom show pallet
Pallet  (term, approved)

A flat transport structure that supports goods so that they can be lifted by a forklift
or pallet jack.

  Other names     skid
  In nl           Pallet
  Broader         Shipping unit
  Narrower        Euro pallet
  …
```

Any of its names will do, or its identifier. When a term and a class have the same name, you get the term; `--kind class`
gives the class.

## Add one

```bash
termloom add term "Half pallet" --broader Pallet --definition "A pallet of half the size of a Euro pallet."
```

It goes in the module of its broader term, unless you give `--module`. `add class`, `add property`, `add individual` and
`add module` work the same way.

## Change it

```bash
termloom set pallet --status approved
termloom set pallet --definition "A flat structure that carries goods, and that a forklift can lift."
termloom set pallet --add other-name platform --remove other-name skid
termloom set pallet --lang nl --name Laadbord
```

| You want to | Option |
| --- | --- |
| give it another name | `--name`; the old name stays as another name, unless you add `--forget-old-name` |
| put it under another term | `--broader`; it takes the place of the broader terms it has |
| add to a list, or take something out | `--add FIELD VALUE` and `--remove FIELD VALUE`, such as `related`, `example`, `source` or `expert` |
| retire it | `--status deprecated --replaced-by "Euro pallet"` |
| see it first | `--dry-run` |

If you give several options, all of them are done, or none. For a class, `set` adds [rules](ontology.md) and other statements;
use the [editor](../editor/classes-and-properties.md) for the rest, and for properties. A new identifier is for `termloom rename`.

## Check it

```bash
termloom check --fix
```

It formats the files, and says in plain words what else is wrong. The checks on GitHub run `termloom check` too.

## Propose your changes

```console
$ termloom propose --why "Our carriers call it a platform."
- Changed: Pallet (acme:pallet) (other name)

Title: Change Pallet
Goes to: a pull request on acme/vocabulary, as @ann.
Go on? [y/N]
```

This makes a branch, a commit and a pull request, as [*Propose* in the editor](../editor/save-and-submit.md#propose-your-changes)
does. Change more while it is in review, and `termloom propose` adds to it. After it was accepted, `termloom propose --accepted` gets the
accepted version, with what others changed.

## In a script

`find` and `show` have `--json`. `find` ends with exit code 1 when it finds nothing, and `show` when there is no such term. `propose`
needs `--yes`, as nobody is there to answer. For more than a few changes, the [Python API](../../reference/python-api.md) is
quicker: it reads the project once.
