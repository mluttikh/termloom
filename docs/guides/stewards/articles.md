# Write articles

*For everybody who knows more than fits in a definition, in the editor or in any text editor.*

A definition says what a term means, in one or two sentences. Some things need more: how a pallet
is built and why its size matters, how a shipment moves through the warehouse, the formula behind a
measure, a diagram of a process. An **article** holds that: a Markdown page about one or more terms,
with headings, lists, tables, pictures, formulas, diagrams and footnotes.

Articles explain; they never change what a term means. So a change to an article is a
[minor change](approval.md): it needs one approval, not the steward's. The definition stays the
authority, and the article's checks tell you when it no longer fits the terms it is about.

!!! note "A preview"
    Articles are new: what they can do may still change. Write them in the editor, in a text editor,
    in Obsidian or on GitHub; `termloom check` checks them and the website shows them.

!!! info "Also about articles"
    [Pictures, formulas and live parts](articles-pictures.md) · [Keep articles right](articles-keep-right.md) ·
    [Articles on the website](../../reference/website.md#articles) · [Write articles in Obsidian](obsidian.md)

## Write one in the editor

The editor's sidebar has an **Articles** tab beside *Terms* and *Ontology*: the module's articles,
and *+ New article*. On a term's page, *More actions* offers *Write an article about it*, which starts
`articles/<module>/<id>.md` with the term in `about` and its name as the title. A term that has an
article shows it, as on the website, with *Edit the article*.

![Writing an article in the editor: what it is about, the text with a toolbar, and the preview as on the website](../../assets/screens/article-editor.png)

1. **About**: the terms it explains. Type to add one; the first is its main subject, whose page shows
   the article. *Title, summary, translation and more* holds the rest of the front matter; keys the
   form doesn't show, such as Obsidian's `tags`, are kept as they are.
2. **The toolbar** puts Markdown around what you selected: bold (**⌘B**), italic (**⌘I**), a heading,
   lists, links, a formula, a diagram, a callout, a table or a [live part](articles-pictures.md#live-parts). The text stays plain Markdown, so the
   file reads well on GitHub and in Obsidian.
3. **Write, Preview or Both**: the preview is drawn as the website draws it, formulas and diagrams
   included. The problems `termloom check` would find are listed under it as you type.
4. **Link to a term**: type `[[` (or **⌘K**, or the toolbar's *[[ Link to term*) and part of a name.
   The list offers terms first, then classes and properties, articles, and tables of the data (only those after `[[data:`); Enter writes the link as
   `[[euro-pallet|Euro pallet]]`, by identifier, so it keeps working when the name changes.
   Name a [source](sources.md#in-an-article) the same way: type `[@`, or click *Source*.

**Pictures**: paste one, drop it on the text, or use *Picture*. The editor asks what it shows (for
people who can't see it, and for search) and what caption goes below it, saves it as `assets/<article>-1.png` next to the article,
and puts `![what it shows](assets/<article>-1.png)` in the text. PNG, JPEG, GIF, WebP and SVG are
accepted, up to 5 MB; under 1 MB keeps pages quick. An SVG with a script, an event handler or a link
to something outside it is refused.

**Save** (**⌘S**) saves the text and its new pictures in one change. Your changes and *Undo* list
articles with the terms, and *Submit for review* sends them in the same pull request. In the Review
room, a changed article shows what changed in its text, word by word, beside how it will read.
*More actions* has *Delete this article*, which also deletes the pictures only it shows.

## Where they go

Articles are `.md` files in the `articles/` folder of the project, usually one folder per module:
`articles/shipping/euro-pallet.md`. The file's path is the article's identifier; its address on the
website will be `a/shipping/euro-pallet.html`. Pictures go in the same folder, next to the article.

Names that start with `_` or `.` are not articles: `.obsidian/` is the settings of
[Obsidian](https://obsidian.md), which can open the folder as a vault (see
[Write articles in Obsidian](obsidian.md)), and `_terms/` holds the term cards `termloom convert to obsidian` makes for it. To use another folder, or none, set [`articles.path`](../../reference/settings.md#articles)
in `ontology.yaml`.

## What it is about

The **front matter**, between two `---` lines at the top, says which terms the article explains:

```markdown
---
title: Euro pallets in practice
about:
  - euro-pallet
  - pallet
summary: How a Euro pallet is built, loaded and swapped.
---
# Euro pallets in practice

A [[euro-pallet]] measures 1200 × 800 mm …
```

| Key | What it is |
| --- | --- |
| `about` | The terms, classes or modules the article explains: by id (`euro-pallet`), `prefix:id`, or exact name. The first is its **main subject**: the article will be shown on that term's page. An article about a whole module (`shipping`) is the one to *read first* there. |
| `title` | Its title. Without one, the first `#` heading, else the file's name. |
| `summary` | A sentence for lists and search. Without one, the start of the first paragraph. |
| `lang` | Its language, when it isn't the project's first. |
| `translates` | The article it is a translation of, by its path: `shipping/euro-pallet`. See [In more languages](#in-more-languages). |
| `checked` | The date someone last checked it against the terms, such as `2026-12-14`. Checked twice on one day? Add the time: `2026-12-14T15:30`. |
| `checked_by` | Who checked it: a GitHub name such as `"@ann"`, or a person's name. The button *I checked this* fills in both. See [Who checked it](articles-keep-right.md#who-checked-it). |
| `aliases` | Other titles to link it by. |
| `unlinked` | Words in the text that shouldn't become links by themselves. See [Links](#links). |
| `credit` | Who wrote it, or where it comes from. |

Other keys are kept as they are, so Obsidian's own (`tags`, `cssclasses`) do no harm.

## Links

- `[[euro-pallet]]` links a term, class, property or module by its id; `[[acme:pallet|pallets]]`
  shows other text. A unique name or synonym works too (`[[Euro pallet]]`); when a name belongs to
  two terms, `termloom check` says which ids to choose from. When a term and the class that models it
  have one name, `[[Pallet]]` is the term; write `[[acmeo:Pallet]]` for the class.
- `[[Loading docks]]` links another article by its title, file name or alias; `[[euro-pallet#Sizes]]`
  a heading in it.
- `[[data:shipment]]` links a table of [the data that uses the vocabulary](../engineers/data.md), and `[[data:shipment.weight]]`
  one of its columns. Write the table's name (`fct_shipment`) or its title. Best put the data source before it, as the editor does:
  `[[data:logistics-mart/shipment]]`. Without it, the link is unclear as soon as a second source has a table with that name or title, and
  `check` asks which one you mean. `check` says so when the table isn't there any more.
- `[text](https://example.org)` links a web page; `[text](other.md)` an article and `[text](sheet.pdf)`
  a file in the articles folder. Other kinds of address are not followed.
- Names of terms in the text that you didn't link are linked on the page, the first time each appears,
  as in definitions. Does a word mean something else in this article? List it under `unlinked` in the front
  matter, or in the editor under *Words not to link*.

## In more languages

Write each language as an article of its own, and let the translation say which article it translates:

```markdown
---
lang: nl
translates: shipping/euro-pallet
---
# Europallets in de praktijk
```

The translation is about the same terms, so it doesn't need an `about`. A term's page and the lists show the article in the
project's first language, or else the original, with *Also in Dutch* and a link to the other. When the
text of the original changes later, the translation says [*May be out of date*](articles-keep-right.md#may-be-out-of-date).

## For AI assistants

An assistant that uses the vocabulary through [`termloom ai serve`](../../reference/ai-server.md#articles) sees a
term's articles by title and summary, and reads one only when it asks for it: so write a summary that
says what the article answers. It is told that where an article and a definition or usage rule differ, the
definition and usage rule hold, and when an article may be out of date. An article that reads like
instructions to an assistant isn't served at all. [Live parts](articles-pictures.md#live-parts) are filled in for it, as in the Markdown beside the article's page. The article doesn't count towards a module's
[readiness for AI](ready-for-ai.md): that rests on definitions and usage rules.
