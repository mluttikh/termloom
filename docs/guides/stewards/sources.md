# Sources

*For everybody who writes terms or articles, in the editor.*

A definition or an article is easier to trust when a reader can see where it comes from. A **source** is anything it can come from:
a standard, a book or a web page, but also a procedure, a contract, a dashboard, a decision in a meeting, or what an
experienced planner told you.

You can simply type a title or a web address in the [Sources](../editor/describe-a-term.md#sources) of a term, or write a footnote in an
article. Give a source a **file of its own** when more than one term or article uses it, or when readers need to know more about it. Then:

- you describe it once, and correct it once
- every term and article that uses it shows the same words
- it has a page on the website with everything that rests on it, so you know what to read again when it changes

A definition doesn't need a source. Many definitions are simply how your organisation uses a word.

## In the editor

Click the tab **Sources** in the sidebar. The sidebar lists the sources that the open module uses, and then the others; click one to open it. The page beside it shows every
source with what rests on it. Below those are the web addresses and titles that terms and articles name without a file: **Give it a file** starts a source with what is known.

- **+ New source** first asks for the kind, and then shows the fields that fit. The others are one click away, behind *Add*.
- **Who may see it** shows right away what others will see. [More about that](#who-may-see-it)
- **On a term**, type a part of the title in *Sources* or *Quoted from* and choose the source. Then fill in the place in it, such as *clause 3.1*. Isn't it
  there yet? Choose *+ New source*: a small panel asks for the kind and title, and you go on with the term.

- **In an article**, click *Source* in the toolbar, or type `[@` and a part of the title. [More](#in-an-article)

A source that a term or article still uses can't be deleted. When a newer one came in its place, keep the old one: see [below](#a-newer-one).

## A newer one

A standard gets a new edition, a procedure a new version. What rests on the old one may not hold any more. So tell termloom:

1. Open the old source, click *Replaced by* under *Add*, and choose the new source. Isn't it there yet? *+ New source for the newer one* makes it.
2. Save. termloom shows everything that still rests on the old one: terms, modules and articles, each with what it says.
3. Answer for each one: does it still hold?

| Answer | What happens |
|---|---|
| **Still right** | It names the new source from now on. Is the place in it another one now, such as clause 4.1 and no longer clause 3? Change that first. |
| **Change it** | Opens the term or article. Correct it, and name the new source there. |
| **Keep the old one** | It goes by the old source on purpose, such as a contract that follows the edition of 2003. It isn't asked again. |

You don't have to finish at once. What is left waits in the **Inbox** of the Workspace, for the people who look after those modules, and `termloom check` warns
about it ([`source-replaced`](../../reference/validation-rules.md#source-replaced)). Readers see on the page of a term that its source was replaced, and by which one.

## Look it up

Does it have a DOI, an ISBN or a web address? Paste that at the top of the form and click **Look it up**. termloom fills in the title, the authors, the
publisher and the date. Check them before you save: others wrote them, and they can be wrong. What you typed yourself stays. Where the two differ, you see both and can
choose.

An admin switches this on in `ontology.yaml`, because it asks services outside your project:

```yaml
lookups:
  sources: true
```

| You paste | termloom asks | On the website's editor |
|---|---|---|
| a DOI, such as `10.1000/182` | doi.org, which sends it on to the register that has it | yes |
| an ISBN | openlibrary.org | yes |
| a web address | that page itself | no: a browser may not read another website |

It asks only when somebody clicks, and sends only the DOI, ISBN or address. It never opens an address within your company's network. It also can't read a page
that asks for a sign-in, or a PDF. Not every book or DOI is known there; then you fill in the rest yourself.

## The file

The editor makes a file for you. You can also make it yourself, in the folder `sources/`, such as `sources/en-13698-1.md`. The name of the file is what people type, so keep it short, and
don't change it later. It has only letters without accents, digits, `-` and `_`.

```markdown
---
type: standard
title: Pallet production specification - Part 1
number: EN 13698-1:2003
publisher: CEN
date: 2003
---
The size, the wood and the nails of a Euro pallet. The standard costs money, so ask the warehouse team for their copy.
```

Only `type` and `title` are required. Below the second `---`, write what it is or why it matters, if that isn't clear from the title.

## In an article

In the editor, click **Source** in the toolbar, choose the source, and fill in the place in it if you know it. You can also type `[@` and a part of its title, choose it, and type a comma and
the place. Is the source new? Click **Source** and choose *+ New source*.

The text then has its name after `@`, between square brackets, with the place that you mean:

```markdown
We check the goods against the order [@sop-dock, step 3].
```

It becomes a numbered footnote that names the source. The place can be anything: a page, a clause, a minute of a video, a sheet and
cell. Name several with a semicolon: `[@en-13698-1, clause 3.1; @epal]`. Ordinary footnotes stay as they are.

## On a term

The form of a term asks for its sources below the definition, and so does the panel *Add a term*. A term without a source says so on its page in the
editor: click *Add a source* there.

Click the box to choose one of your sources, type a part of its title, or paste its web address, DOI or ISBN. Then fill in **Place in it** if you know it: a page, a
clause, a minute. Typing the same as in an article, `@en-13698-1, clause 3.1`, works too. There are three boxes, for three questions:

| Box | Means | In RDF |
|---|---|---|
| **Quoted from** | The definition has the words of this source. | `cmns-av:directSource` |
| **Source** | The definition is based on it, in your own words. | `dcterms:source` |
| **Links**, *See also* | More to read about the subject. | `rdfs:seeAlso` |

*Links* takes only web addresses.

The forms of classes, properties and individuals have sources too: click **+ Add source** below the definition. Does a class model a term that already
says where the definition comes from? Then you don't need to say it again.

After you save a new or changed definition without a source, the editor asks: *Do you know where this definition comes from?* Click **Add a source** or
**Not now**. It asks once for each term. A definition that you agreed on in a meeting may have no source, and that is fine. The card *No source yet* in the
[Workspace](../editor/workspace.md#suggestions) lists the terms without one, to do a few in a row. To turn off the question and the card for your vocabulary, add this to
`ontology.yaml`:

```yaml
editor:
  ask_source: false
```

## Where in the source

A source can be long. So say where in it a reader has to look, if you know it: the *place*. It isn't a part of the source itself: each term and each article that
names the source can have another place in it, or none.

Suppose that the definition of *Euro pallet* comes from clause 3.1 of the standard EN 13698-1. You choose the source, and fill in `clause 3.1` at **Place in it**. This is what you get:

| | Without a place | With a place |
|---|---|---|
| You see in the text of an article | `[@en-13698-1]` | `[@en-13698-1, clause 3.1]` |
| A reader sees | EN 13698-1:2003: Pallet production specification - Part 1, CEN, 2003 | EN 13698-1:2003: Pallet production specification - Part 1, CEN, 2003, clause 3.1 |

`en-13698-1` is the short name of the source, which is the name of its file. After the comma comes the place. You can write anything there that helps to find it:

| Source | Place |
|---|---|
| Book, report or paper | `page 12`, `chapter 3` |
| Standard | `clause 3.1` |
| Law | `article 5` |
| Web page | `section Opening hours` |
| Video or podcast | `minute 4:30` |
| Data set or spreadsheet | `column weight`, `sheet 2, cell B4` |
| Minutes of a meeting | `point 4` |

The page of a source in the editor has such an example for that source, at *How to use it*.

## Kinds

Choose the kind that fits best. For a more exact word, add `genre`, such as `genre: handbook`: any word is fine. Without it, termloom uses the
first word in the third column.

| `type` | For | Usual words for `genre` |
|---|---|---|
| `book` | Book, or a chapter in one | book, chapter, classic, sheet music |
| `paper` | Research paper, preprint or thesis | journal article, conference paper, preprint, thesis |
| `article` | Newspaper, magazine or blog, or an entry in a dictionary or encyclopedia | newspaper article, blog post, dictionary entry |
| `report` | Report, white paper or manual | report, annual report, white paper, manual |
| `media` | Picture, map, video, podcast or photo | video, podcast, map, picture |
| `talk` | Presentation, lecture or training | presentation, training |
| `standard` | Standard or specification | standard |
| `law` | Law, regulation, treaty, bill or court decision | law, regulation, court decision |
| `document` | Policy, procedure, contract, form or other document | document, policy, procedure, contract, form |
| `webpage` | Page on a website, wiki or intranet | web page, wiki page, intranet page |
| `dataset` | Data set, code list or register | data set, code list, register entry |
| `software` | Program, source code, API or model | software, API |
| `system` | Application, database, table, report or screen | application, database, table, dashboard |
| `ticket` | Ticket, request or case in a system | ticket, change request |
| `message` | E-mail, letter, chat or forum post | e-mail, letter, chat |
| `meeting` | Meeting, decision or workshop | minutes, decision, workshop |
| `person` | What somebody knows: an expert or an interview | interview, expert knowledge |
| `other` | Anything else, such as a sign, a label or an observation | other |

For a table or column that a [data source](../engineers/data.md) of the project has, link the table itself: `[[data:shipment]]`.

The answer of an AI assistant is not a source: nobody can look it up, and the next answer may differ. Name what the assistant based it on,
after you have read it.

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

## Is it still there? { #check }

Web pages disappear, move and change. Ask termloom to visit the addresses of your sources:

```console
$ termloom source check
Visiting 9 pages...
Gone:
  pallet-guide: https://www.carrier.example/pallets
    look for a saved copy: https://web.archive.org/web/20250314/https://www.carrier.example/pallets
Moved:
  epal: https://www.epal.example/euro-pallet
    is now at https://www.epal.example/pallets/euro
The quote isn't there any more:
  waiting-times: https://www.port.example/waiting
    look for a saved copy: https://web.archive.org/web/*/https://www.port.example/waiting
Couldn't check:
  iso-668: https://www.iso.example/standard/668
    The page doesn't let programs read it.
The page has another title:
  tariffs: Tariffs and conditions 2026
5 sources are still there.
Not visited: 2 internal or restricted sources.
To take over these titles, add --titles; name the sources to take only some.
```

It changes nothing, because a page can be away for a day. You decide:

- **Gone:** open the link to the Internet Archive. If there is a copy, put its address in *Saved copy* (`archived`). It opens near the day you read the page, if you
  filled that in.
- **Moved:** put the new address in the source.
- **The quote isn't there any more:** read the page again. Does what rests on it still hold? If the page says something else now, see [A newer one](#a-newer-one).
- **Couldn't check:** this doesn't mean that it is gone. Many websites don't let programs in. Open the address yourself.
- **The page has another title:** `termloom source check --titles tariffs` gives the source that title. That helps after `termloom source collect`, which takes the words of a link as
  the title. A title that you wrote on purpose can stay. termloom compares titles only for web pages, articles and data sets.

It looks for a quote only if you filled in *Quote* (`quote`), and not in a PDF. For a few sources, name them: `termloom source check epal iso-668`.

It works when `lookups.sources` is on, as for [Look it up](#look-it-up). It sends only the address, so not your quote. It skips internal and restricted sources, and never
opens an address within your company's network. It visits only sources that have a file. The exit status is 1 when something is gone, has moved or lost its quote.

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

## Fields

Every kind has the same fields. Fill in what helps a reader to find the source.

| Field | What to write |
|---|---|
| `type`, `title` | Required. |
| `genre` | A more exact word for what it is. |
| `number` | What people know it by: *EN 13698-1:2003*, *SOP-22*, *CHG0031337*. |
| `version` | The edition, version or revision that you used. |
| `authors`, `editors` | One name, or a list. A person is *Jansen, Ann*. Put an organisation with a comma in its name in braces: `"{Example Trucks, Inc.}"`. |
| `publisher` | The organisation that brought it out. |
| `date` | `2026`, `2026-12` or `2026-12-27`. A period is `2025-07-01/2028-06-30`, and `2019/` is since 2019. |
| `url`, `doi`, `isbn`, `issn` | Where to find it. |
| `archived`, `accessed` | The address of a saved copy, and the day you read the page. Good for web pages, which change. |
| `quote` | The words that matter to you, exactly as they are there. The link then opens the page at these words, in browsers that can do that. Write `...` where you left words out. |
| `in`, `volume`, `issue`, `pages` | The journal, book, site or system it is in, and where. |
| `place` | Where it was or is: a town, a building, a shared drive. |
| `language` | The language it is written in: `nl`. |
| `access`, `owner` | Who may see it, and whom to ask: see below. |
| `replaced_by` | The name of the source that came in its place. The page of the old one then leads to the new one. [More](#a-newer-one) |
| `kept_for` | What keeps this old source on purpose. The editor fills it in when you choose *Keep the old one*: a term by its identifier (`euro-pallet`), an article by its file (`articles/shipping/euro-pallet.md`). |

## Internal sources { #who-may-see-it }

Many good sources are inside your organisation. Say so with `access`, and termloom shows others only what they may see:

| `access` | The website, the downloads and AI assistants get |
|---|---|
| `public`, or nothing | Everything |
| `internal` | The kind, the title, the `number` and the `owner`. Not the address, the text or the other fields. If others may not know the number either, choose `restricted` |
| `restricted` | Only the words *A restricted source*. It has no page of its own |

In `owner`, write a role or a team rather than a person: *the warehouse team* still answers when somebody leaves.

!!! warning "The file itself is in Git"
    `access` changes what termloom shows. It doesn't hide the file: whoever can read the repository can read all of it, and its history. In
    a public repository, leave out what others may not know. The name of the file is visible too, also for a restricted source, because
    terms and articles use it. So don't put a secret in the name.

termloom warns you ([`source-access`](../../reference/validation-rules.md#source-access)):

- when the address of a source looks internal and the source isn't marked as internal
- when the repository is public and the file of an internal or restricted source tells more than the website. The checks on GitHub know
  whether the repository is public; on your own computer, `termloom doctor` asks GitHub.

## What termloom checks

`termloom check` reports a source that has no title or an unknown kind, a date it can't read, a field it doesn't know
([`source-file`](../../reference/validation-rules.md#source-file)), and a name such as `@en-13698-1` that has no file
([`source-unknown`](../../reference/validation-rules.md#source-unknown)). It never visits the address of a source by itself: [ask for that](#check).

A change to a source is a [minor change](approval.md).

## Use the list somewhere else { #lists }

Are you writing a report or a paper that rests on the same sources? The page *Sources* of the website has them as a file, and the page of a source has only that one:

| File | For |
|---|---|
| `sources.csl.json` (CSL JSON) | Zotero, Pandoc and Quarto. From Zotero, also Word and Google Docs. In Zotero: *File*, *Import*. |
| `sources.bib` (BibTeX) | LaTeX, and other tools that only read BibTeX |

Take CSL JSON if you can choose. BibTeX has no kind for a standard, a contract or a ticket, so there they are `@misc`, with what they are in words.

Both have every source with a file of its own. Of an internal source they have only what the website shows, and restricted sources are left out. They are copies: change
a source here, and not in the file, as the next build of the website makes the files again.

## For AI assistants

Assistants that use [`termloom ai serve`](../engineers/agents.md) can search the sources and see what rests on each. So you can ask: *what do we base the definition of Euro pallet
on?* or *what must we read again when EN 13698-1 changes?* They see what the website shows, so of an internal source only the title, the number and whom to ask.

An assistant that proposes a change can [name its source](../engineers/agents.md#what-the-change-rests-on). It can only name one that is there, and it can't make a new one.

## Take sources from another vocabulary

Does another vocabulary describe its sources in RDF, as every file from termloom does? Then you can take them from there, in the same way as from Zotero:

```bash
termloom source import their-vocabulary.ttl --dry-run      # what is in it
termloom source import their-vocabulary.ttl en-13698-1     # only this one
```

To take over the whole vocabulary, terms and sources together, see [Tidy](../engineers/tidy.md#take-over-an-exported-vocabulary).

## For other tools

Every file that leaves the project says what its sources are, so it can also be read without your website. It names a source by its own address, and
also in words, with the place in it:

```turtle
acme:euro-pallet
    cmns-av:directSource <https://example.org/acme/def/sources/en-13698-1> ;
    dcterms:source <urn:isbn:9780691170817> ;
    dc:source
        "EN 13698-1:2003: Pallet production specification, CEN, 2003, clause 3.1 (quoted)",
        "Marc Levinson, The Box, Princeton University Press, 2016, page 7" .
```

| The source has | Its name in these files |
|---|---|
| a DOI | `https://doi.org/…` |
| a web address | that address |
| only an ISBN, and it is a whole book | `urn:isbn:…` |
| none of these, such as a standard on paper, *DOC12345* or a meeting | a name in your vocabulary: `…/sources/<key>` |
| the same address as another source, such as two versions of one page | a name in your vocabulary, for both |
| `access: restricted` | none, only the words *A restricted source* |

**Several sources** on one term each have a link and a line in words. A line begins with exactly the words that the source has as its
`dcterms:bibliographicCitation`, so a program can put the two together; it takes the longest one that fits. *(quoted)* at the end means that the
definition has the words of that source. A source that you typed as plain words has only the line, and a web address without a file only the link.

The same file describes each source, with everything you filled in:

| Field | In the file |
|---|---|
| `title`, `in` | `dcterms:title`, and `dcterms:isPartOf` with a `dcterms:title`, both in the `language` of the source, or else the main language of the vocabulary |
| `authors`, `editors`, `publisher` | `dcterms:creator`, `schema:editor`, `dcterms:publisher` |
| `number`, `date`, `language` | `dcterms:identifier`, `dcterms:date`, `dcterms:language` |
| `type`, `genre` | `dcterms:type` in words, and a class: `foaf:Document`, `dcmitype:Dataset`, `dcmitype:Software` or `dcmitype:Event` |
| `version` | `schema:bookEdition` for a book, else `schema:version` |
| `volume`, `issue`, `pages`, `place` | `schema:volumeNumber`, `schema:issueNumber`, `schema:pagination`, `schema:location` |
| `isbn`, `issn` | `schema:isbn`, and `urn:issn:…` as the `dcterms:identifier` of the journal. For a chapter or a paper, the ISBN is that of the whole |
| `url`, `doi`, `archived` | `schema:url`, the source's own name (or `schema:sameAs`), `schema:archivedAt` |
| `accessed`, `quote` | `fabio:hasAccessDate`, and `schema:hasPart` with a `schema:Quotation` |
| `owner`, `access: internal` | `dcat:contactPoint` with a `vcard:fn`, and `dcterms:accessRights` with the word *internal* |
| `replaced_by` | `dcterms:isReplacedBy` |
| The text below the fields | `rdfs:comment` |

Every source is also a `dcterms:BibliographicResource`. Only `kept_for` isn't there, because it is about your own terms. RDF has no order, so the order of the authors is only in
`dcterms:bibliographicCitation`. Of an internal source, the file has no more than
[what others may see](#who-may-see-it).

Do two sources have exactly the same words? Then nobody can tell them apart, and `termloom check` warns you
([`source-file`](../../reference/validation-rules.md#source-file)). Fill in the date, the version or the number.

The downloads describe every source. The file of one term, beside its page, has the sources that it
names, and so has the file for [Protégé and other ontology tools](../engineers/protege.md). The [digest](../../reference/ontology-digest.md) for
data teams has them in words, in `citations`.

Your own files, in `vocab/`, keep the name of the source here, with the place after the `#`. So when you correct a title or an address, you do it
in one file. Give others a download or a merged file, not a file from `vocab/`:

```turtle
acme:euro-pallet dcterms:source <https://example.org/acme/def/sources/en-13698-1#clause%203.1> .
```
