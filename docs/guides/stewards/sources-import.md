# Import and export sources

*For those who set up the vocabulary, at the command line. The files to download are for everybody.*

Most projects have sources already: as web addresses in the terms, in a program such as Zotero, or in another vocabulary. termloom can make the files from those.
The other way works too: the website gives your sources as a list for other programs.

## Start from what is there { #collect }

Does your project already name the same web addresses again and again? Let termloom make the files:

```console
$ termloom source collect --dry-run
epal-pallets: epal-pallets.org (webpage, a guess)
  https://www.epal-pallets.org/
  used by Euro pallet, Pallet
Would make 1 source file and change 2 files that use them.
Nothing is written: --dry-run. To take only some, name them.
```

It finds the web addresses and titles that more than one term or article names as a source. With `--all`, also those that are used once.
A name in the list becomes the name of the file, and is hard to change later. So give a better one right away, or choose
only some:

```bash
termloom source collect epal-pallets=epal
```

Without `--dry-run` it makes the files and changes the terms and footnotes that name them. Look at the new files: termloom never visits a
website, so it guesses the kind, and can't know a title that nobody wrote. Both have a remark in the file.

A footnote such as *CEN, [Pallet specification](https://example.org), 2003, clause 3* becomes `[@pallet-specification, clause 3]`, and its publisher and
date go to the file. Other words stay in the footnote. A footnote that termloom doesn't understand stays as it is, and the list says why.
A source that you made a file for yourself works too: what still names its address then changes to its name.

## Start from a list you have { #from }

Do you keep your sources in Zotero, or in a `.bib` file? Then don't type them again:

```console
$ termloom source import references.json --dry-run
craft-of-research: The Craft of Research (book)
pallets-in-europe: Pallets in Europe (paper)
rules-for-half-pallets: Rules for half pallets (document, a guess)
There already, and they stay as they are:
  iso-6346: ISO 6346:2022: Freight containers - Coding, identification and marking
    the list also has url: https://www.iso.example/standard/6346
Left out: 2 summaries, 1 note.
Would make 3 source files (nothing written: --dry-run). To take only some, name them.
```

It reads CSL JSON and BibTeX. **Take CSL JSON if you can choose**: Zotero offers it when you export a library or a collection. BibTeX has fewer kinds, so there termloom has to
guess more often. A guess is marked in the file.

- **Take only what you need.** A library can have hundreds of sources, and a vocabulary may need ten: `termloom source import references.json craft-of-research`. With
  `craft-of-research=craft` it gets another name.
- **What you have stays.** termloom recognises a source by its DOI, ISBN, web address or number, or by its title with the year and the first author. It changes nothing in
  it, but says what more the list knows.
- **Summaries, notes, tags and attached files are left out.** Your notes may not be meant for others.
- **An address within your company** makes the source `internal`.

It is a copy, made once. After that, the files here are the ones to change.

## Take sources from another vocabulary

Does another vocabulary describe its sources in RDF, as every file from termloom does? Then you can take them from there, in the same way as from Zotero:

```bash
termloom source import their-vocabulary.ttl --dry-run      # what is in it
termloom source import their-vocabulary.ttl en-13698-1     # only this one
```

To take over the whole vocabulary, terms and sources together, see [Tidy](../engineers/tidy.md#take-over-an-exported-vocabulary).

## Use the list somewhere else { #lists }

Are you writing a report or a paper that rests on the same sources? The page *Sources* of the website has them as a file, and the page of a source has only that one:

| File | For |
|---|---|
| `sources.csl.json` (CSL JSON) | Zotero, Pandoc and Quarto. From Zotero, also Word and Google Docs. In Zotero: *File*, *Import*. |
| `sources.bib` (BibTeX) | LaTeX, and other tools that only read BibTeX |

Take CSL JSON if you can choose. BibTeX has no kind for a standard, a contract or a ticket, so there they are `@misc`, with what they are in words.

Both have every source with a file of its own. Of an internal source they have only what the website shows, and restricted sources are left out. They are copies: change
a source here, and not in the file, as the next build of the website makes the files again.
