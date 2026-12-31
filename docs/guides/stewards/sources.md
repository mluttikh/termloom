# Add a source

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

!!! info "Also about sources"
    [Keep sources up to date](sources-up-to-date.md) · [Import and export sources](sources-import.md) ·
    [Every kind and field](../../reference/sources.md)

## In the editor

Click the tab **Sources** in the sidebar. The sidebar lists the sources that the open module uses, and then the others; click one to open it. The page beside it shows every
source with what rests on it. Below those are the web addresses and titles that terms and articles name without a file: **Give it a file** starts a source with what is known.

- **+ New source** first asks for the kind, and then shows the fields that fit. The others are one click away, behind *Add*.
- **Who may see it** shows right away what others will see. [More about that](#who-may-see-it)
- **On a term**, type a part of the title in *Sources* or *Quoted from* and choose the source. Then fill in the place in it, such as *clause 3.1*. Isn't it
  there yet? Choose *+ New source*: a small panel asks for the kind and title, and you go on with the term.
- **In an article**, click *Source* in the toolbar, or type `[@` and a part of the title. [More](#in-an-article)

A source that a term or article still uses can't be deleted. When a newer one came in its place, keep the old one: see [A newer one](sources-up-to-date.md#a-newer-one).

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

## In an article

In the editor, click **Source** in the toolbar, choose the source, and fill in the place in it if you know it. You can also type `[@` and a part of its title, choose it, and type a comma and
the place. Is the source new? Click **Source** and choose *+ New source*.

The text then has its name after `@`, between square brackets, with the place that you mean:

```markdown
We check the goods against the order [@sop-dock, step 3].
```

It becomes a numbered footnote that names the source. The place can be anything: a page, a clause, a minute of a video, a sheet and
cell. Name several with a semicolon: `[@en-13698-1, clause 3.1; @epal]`. Ordinary footnotes stay as they are.

## Where in the source

A source can be long. So say where in it a reader has to look, if you know it: the *place*. It isn't a part of the source itself: each term and each article that
names the source can have another place in it, or none.

Suppose that the definition of *Euro pallet* comes from clause 3.1 of the standard EN 13698-1. You choose the source, and fill in `clause 3.1` at **Place in it**. In the text of
an article you then see `[@en-13698-1, clause 3.1]`: the short name of the source, which is the name of its file, and after the comma the place. A reader sees:

> EN 13698-1:2003: Pallet production specification - Part 1, CEN, 2003, clause 3.1

Write anything that helps to find it: `page 12`, `article 5` of a law, `minute 4:30` of a video, `sheet 2, cell B4`, `point 4` of the minutes of a meeting.
The page of a source in the editor has such an example for that source, at *How to use it*.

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


`termloom check` [warns you](../../reference/validation-rules.md#source-access) when a source looks internal and isn't marked so, and when a file in a public repository tells more than the website.

## Approval

A change to a source is a [minor change](approval.md): it needs one approval, not the steward's.
