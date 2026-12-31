# Sources: kinds, fields and RDF

What the file of a [source](../guides/stewards/sources.md) can have in it, and what others get of it.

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

For a table or column that a [data source](../guides/engineers/data.md) of the project has, link the table itself: `[[data:shipment]]`.

The answer of an AI assistant is not a source: nobody can look it up, and the next answer may differ. Name what the assistant based it on,
after you have read it.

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
| `access`, `owner` | Who may see it, and whom to ask: [who may see it](../guides/stewards/sources.md#who-may-see-it). |
| `replaced_by` | The name of the source that came in its place. The page of the old one then leads to the new one. [More](../guides/stewards/sources-up-to-date.md#a-newer-one) |
| `kept_for` | What keeps this old source on purpose. The editor fills it in when you choose *Keep the old one*: a term by its identifier (`euro-pallet`), an article by its file (`articles/shipping/euro-pallet.md`). |

## What termloom checks

| Rule | When |
|---|---|
| [`source-file`](validation-rules.md#source-file) | A source has no title or an unknown kind, a date that can't be read, a field that termloom doesn't know, or the same words as another source |
| [`source-unknown`](validation-rules.md#source-unknown) | A name such as `@en-13698-1` has no file |
| [`source-replaced`](validation-rules.md#source-replaced) | A term or article still rests on a source that was replaced |
| [`source-access`](validation-rules.md#source-access) | The address of a source looks internal and the source isn't marked so, or the repository is public and the file of an internal or restricted source tells more than the website |

The checks on GitHub know whether the repository is public; on your own computer, `termloom doctor` asks GitHub. `termloom check` never visits the address of a source:
[ask for that](../guides/stewards/sources-up-to-date.md#check).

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
[what others may see](../guides/stewards/sources.md#who-may-see-it).

Do two sources have exactly the same words? Then nobody can tell them apart, and `termloom check` warns you
([`source-file`](validation-rules.md#source-file)). Fill in the date, the version or the number.

The downloads describe every source. The file of one term, beside its page, has the sources that it
names, and so has the file for [Protégé and other ontology tools](../guides/engineers/protege.md). The [digest](ontology-digest.md) for
data teams has them in words, in `citations`.

Your own files, in `vocab/`, keep the name of the source here, with the place after the `#`. So when you correct a title or an address, you do it
in one file. Give others a download or a merged file, not a file from `vocab/`:

```turtle
acme:euro-pallet dcterms:source <https://example.org/acme/def/sources/en-13698-1#clause%203.1> .
```
