# Bring a vocabulary you have

*For stewards and those who set up a project, at the command line.*

Do you have a vocabulary in SKOS, the standard for lists of terms? It may come from PoolParty, VocBench, TopBraid, Protégé or a script. This guide imports
it into a new termloom project. Every term keeps its address, so whatever refers to it goes on working.

Is it a spreadsheet? Then see [Work in a spreadsheet](spreadsheets.md#start-from-a-list-you-have).

## Move it, or link to it?

Who looks after the vocabulary from now on?

| | What to do |
|---|---|
| **You do.** The words are yours, or you take them over from who made them. | Move it, as this page describes. termloom becomes the place where it changes. |
| **Somebody else does**, and you use their words. | Don't move it: you would have a second version, which goes its own way. Keep a copy beside your project that you can read and link to, with [`termloom external add`](../engineers/external.md). |

To move a vocabulary that others made, you need their permission. Its license says what you may do, and often that you name them. When you find no license, ask.

It must be a vocabulary of terms. Classes, properties and rules of an ontology don't come in. The report lists them.

## 1. Look at what would happen

Export the vocabulary as one file: Turtle (`.ttl`), RDF/XML (`.rdf`), N-Triples (`.nt`) or JSON-LD (`.jsonld`). Then, in the folder above the new project:

```bash
termloom init freight --from freight.ttl --dry-run
```

This writes nothing. It says what would be kept, changed and left out:

```text
Freight terms, in en, nl
Made by Example Freight Institute

Kept
  4 terms, in 1 module
  all addresses, which start with https://data.example.com/freight/

Changed
  Names with spaces around them, or two in a row: 1
  Terms without a status, now 4 drafts: 4
  …

For you to decide
  The file doesn't say what others may do with it: add a license to ontology.yaml

Mistakes that were in the file, for you to repair
  Box (f:crate): has 2 preferred names in 'en': Box, Crate. Keep one; the others can be other names.
```

termloom repairs the form, such as a space too many. It doesn't touch the meaning: which of two names is the right one is for you to say.

## 2. Make the project

```bash
termloom init freight --from freight.ttl
```

It asks at most two questions, and only when the file doesn't answer them:

- **In which language are the names?** For names that don't say it. In a script: `--language en`.
- **Are these terms in use already?** Then those with a definition are approved and the others are drafts. Otherwise all of them are drafts. In a script: `--in-use` or `--drafts`. A status
  that the file has stays.

Each vocabulary in the file (`skos:ConceptScheme`) becomes a [module](../../concepts/building-blocks.md). Then termloom writes the whole vocabulary out again and compares that with your file. If a
statement would be lost without being listed, it stops and makes nothing.

## 3. Read the report

The project has a file `import-report.md`, with every change by name. Go through it in this order:

1. **Left out.** Is there something you need? Often these are facts about other things than terms.
2. **For you to decide**, such as the license and the names of the makers. They are in `ontology.yaml`: see
   [The license](publishing.md#the-license-and-where-it-comes-from) and [Who made it](publishing.md#who-made-it-and-how-to-cite-it). Names become public, so ask the people first.
3. **Mistakes that were in the file.** Repair them in the editor:

```bash
cd freight
termloom edit
termloom check
```

`termloom check` has to pass before changes can be merged, so repair the errors first. Warnings can wait. Do many terms lack a name in some language? Then take that language out of
`languages` in `ontology.yaml`, if you don't mean to keep it up. The names stay in the files.

Afterwards you may delete the report, or keep it as a record of the move.

## 4. Put it on GitHub

Push the folder to a new repository. Then run `termloom github setup`, as in
[the tutorial](../../getting-started/tutorial/1-create.md). Tell people where the vocabulary lives now, and make the old place read-only, so that nobody changes a term there.

## 5. Let the old addresses lead to the new website

A term's address, such as `https://data.example.com/freight/pallet`, is in the data and documents of others. It stays the same in termloom, but it still goes to the old server. Let
that server send readers on. On the website, the page of a term is `c/`, the last part of its address, and `.html`:

| The address | The page |
|---|---|
| `https://data.example.com/freight/pallet` | `https://example-freight.github.io/freight/c/pallet.html` |

On an Apache server, or at [w3id.org](https://w3id.org/), one rule in `.htaccess` in the folder `freight` does it for every term:

```apache
RewriteEngine on
RewriteRule ^([^/]+)$ https://example-freight.github.io/freight/c/$1.html [R=303,L]
```

Code 303 means *see this page about it*, which is what web standards advise for the address of a term. The addresses of a module or a group have pages of their own, so they need a rule each, above this one.

An address with a `#`, such as `https://data.example.com/freight#pallet`, can't be led on term by term: a browser doesn't send the part after the `#`. Let the address before it lead to the home page.

Is the address on the website's own domain? Then termloom makes these pages itself: see [Identifiers that open](publishing.md#identifiers-that-open).

Try a few addresses in your browser before you turn off the old system.

## When it stops

| It says | What to do |
|---|---|
| *There are no terms in this file* | The file has no `skos:Concept`. Did you export the vocabulary itself, and not only its description? |
| *This file is mostly an ontology* | Use [`termloom external add`](../engineers/external.md) to read it and link to it. |
| *… have an address that termloom can't keep* | Every address must be the same start and then one name, without a slash in it. termloom can't move this vocabulary yet. You can link to it. |
| *… differ only in capitals* | Each term is a file, and on Windows and a Mac those two would be the same file. One of them needs another address. |
| *termloom would lose … statements* | A mistake in termloom. Please [report it](https://github.com/mluttikh/termloom/issues), with a small part of the file if you may share it. |

Next: `termloom guide` says what the vocabulary needs most, such as definitions or somebody who looks after it.
