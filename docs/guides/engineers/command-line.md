# Work at the command line

*For those who have the repository on their own computer.*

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
| give it a code | `--add code "ROAD (Transport codes)"`, or `--add code ROAD` when the project has one code system |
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

## See it first

Every command that changes something has `--dry-run`. It shows what would change, and changes nothing:

```console
$ termloom add term "Half pallet" --broader Pallet --dry-run
Would add vocab/shipping/half-pallet.ttl
Nothing was changed (--dry-run).
```

For a command that changes something on GitHub, it shows what GitHub would be told.

## Get help

`termloom help add term` shows what a command does, with examples. After a typing mistake, termloom says what looks like it:

```console
$ termloom add term Reefer --brooder Pallet
Error: there is no option --brooder. Did you mean --broader?
See: termloom add term --help
```

With the Tab key, your terminal completes commands, options and the terms of your project. `termloom completion` says how to
switch that on, for zsh, bash and fish.

## In a script

`--json` gives the result as JSON, and nothing else on standard output:

```console
$ termloom add term "Half pallet" --broader Pallet --json 2>/dev/null
{
  "ok": true,
  "dryRun": false,
  "iri": "https://example.org/acme/def/half-pallet",
  "files": {
    "added": [
      "vocab/shipping/half-pallet.ttl"
    ],
    "changed": [],
    "removed": []
  }
}
```

The exit code is 0 when all is well, 1 when there is something to do, 2 when the command was wrong, and 3 when GitHub or another website
couldn't be reached. The [list of commands](../../reference/commands.md#for-every-command) says more. A command that asks before it goes on, such as
`propose`, needs `--yes`, as nobody is there to answer. For more than a few changes, the [Python API](../../reference/python-api.md) is
quicker: it reads the project once.
