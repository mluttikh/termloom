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
| `checked_by` | Who checked it: a GitHub name such as `"@ann"`, or a person's name. The button *I checked this* fills in both. See [Who checked it](#who-checked-it). |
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

## Pictures, formulas, diagrams

- **Pictures**: `![What it shows](euro-pallet.png)` or `![[euro-pallet.png]]`, from the articles folder.
  Always say what a picture shows, for people who can't see it; keep it under 1 MB.
  A text in quotes after the address is the **caption** below the picture, and may have links:
  `![Pallets at a dock](dock.jpg "The dock in Venlo. Photo: [Ann Smit](https://example.org), CC BY 4.0")`. Is a photo somebody else's?
  Then its maker and licence belong there. `check` gives a hint for a photo without a caption in an article without `credit`.
- **Formulas**: `$a \times b$` in a line, `$$ … $$` on lines of their own, in LaTeX.
- **Diagrams**: a ` ```mermaid ` code block, drawn with [Mermaid](https://mermaid.js.org).
- **Callouts**: a quote that starts with `[!note]`, `[!tip]`, `[!warning]` and so on, as in Obsidian. Text after it
  is the title. Without a title it says *Note* or *Warning* in the article's language (Dutch, German, French and
  Spanish; English for others).
- **Footnotes**: `text[^1]` and, anywhere below, `[^1]: The note.`
- **Sources**: `[@en-13698-1, clause 3.1]` makes a footnote that names a [source of the project](sources.md#in-an-article).

HTML in an article is shown as text, not used. That keeps articles safe to publish: an article can't
run anything in a reader's browser, whoever wrote it.

## Live parts

A definition or a list that you copy into an article is out of date as soon as somebody changes the vocabulary. A **live
part** shows it from the vocabulary instead: the article always has it as it is now. There are four:

| You want to show | Write, on a line of its own |
|---|---|
| The definition of a term, class or property | `![[euro-pallet]]` |
| The columns of a table of the data | `![[data:logistics-mart/shipment]]` |
| A list with definitions: the narrower terms of a term, the narrower classes of a class, or the members of a group | a `termloom` block with `list: [[pallet]]` |
| The Connections picture | a `termloom` block with `connections: [[pallet]]` |

A `termloom` block is written like a code block, and may have more lines, each for one part:

````markdown
```termloom
list: [[pallet]]
connections: [[pallet]]
```
````

In the editor, *From the vocabulary* in the toolbar asks what to show and of what, and writes this for you.

- The columns are those of one table in one data source, which is named below them. For tables in two sources, write two parts.
- A list has no deprecated or withdrawn terms. A group's members are in the group's order.
- Names and definitions are in the article's language, or in the vocabulary's first language where there is none.
- In the middle of a sentence, `![[euro-pallet]]` is a link.
- The text around a live part is yours. "These three kinds" is wrong once there is a fourth: write "these kinds".
- A changed definition in a live part doesn't mark the article [*May be out of date*](#may-be-out-of-date). Only a term in `about` does.
- When a part can't be shown, because its name leads nowhere or there is nothing under it, `check` says so (`article-live`).

There are no other lists, such as "all draft terms": the editor has those.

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
text of the original changes later, the translation says *May be out of date*.

## On the website

- Each article has a page, `a/<path>.html`, with the terms it is about at the top, a table of contents
  when it has three headings or more, and the articles that link to it at the bottom. Its Markdown is
  next to it (`.md`), for AI assistants and anyone who wants the source.
- At the top are two buttons for every reader: *Improve this article* and *Ask a question*
  ([more](#changes-from-readers)).
- The page of its **main subject** shows the article under *Article · not part of the definition*,
  after how to use the term: its first part, and the rest folded under *Show the whole article*. The
  page of every other term in `about` lists it under *More about this*. So does the page of a class, property or
  individual that models one of these terms. And the pages of terms it only
  links to or mentions under *Mentioned in*.
- *Articles* in the menu lists them by module; a module's page lists its own. An article about the whole module comes
  first in both, and stands at the top of the module's page under *Read first*. The search box finds
  them by title, alias and heading, and by any word of their text (not of code, formulas or diagrams): it shows
  the sentence with the word and opens the article at that section. The *Changes* page lists changed articles too.
- `downloads/articles.ttl` describes each article as a `schema:Article` about its terms, and each
  term's own `.ttl` and `.jsonld` say `schema:subjectOf` the article. The vocabulary's downloads don't
  change. Both need the website's address (`site.url`).
- An article that moved (renamed in Git) keeps its old address, which forwards to the new one.

Diagrams are drawn by Mermaid in the reader's browser. Mermaid is too big to ship with termloom, so
pages load a pinned version from jsDelivr, which the browser checks against a fixed hash. If your
organisation doesn't allow that, set [`articles.mermaid`](../../reference/settings.md#articles) to
`off` (diagrams show as their text) or to a copy of `mermaid.min.js` in the project. A pull request that
changes that copy has its diagrams as text in its preview, as a proposal's own script doesn't run there.

## Changes from readers

With *Improve this article*, at the top of an article's page, a reader clicks a paragraph, a heading, a list or a table, changes its
text, sees how it will read, and sends it. With the [feedback bot](../admins/feedback-bot.md) they need no account; without it they need a
GitHub account, but no rights in your repository.

**What you do:** open the change from the Inbox in the editor. It shows the old and the new text beside each other, and you
[accept, change or decline it](suggestions.md). The change is also an issue on GitHub, where you can add the label **`accepted`**. If you
correct the new text there, leave the lines with ` ``` ` around it. When the old text isn't in the article any more, or is in it twice, the issue says so: make the change in the editor then.

Two other ways are there for readers:

- **Change the whole article on GitHub**, for larger changes. GitHub makes a copy for who has no rights, and sends the change as a pull
  request. For somebody's first change to a public repository, GitHub may wait until you click *Approve and run* before it starts the checks:
  look at the changed files first. There is no preview, because a copy may not write to your repository. The [Review room](review-room.md)
  shows how the text will read.
- **Ask a question** and **Describe a change in words** open an issue, as [feedback on a term](feedback.md) does. A change in words can't be
  applied by the label `accepted`: make it in the editor.

Pictures, diagrams, formulas and live parts can't be clicked: change those in the editor, or in the whole article.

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
   lists, links, a formula, a diagram, a callout, a table or a [live part](#live-parts). The text stays plain Markdown, so the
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

## For AI assistants

An assistant that uses the vocabulary through [`termloom ai serve`](../engineers/agents.md#articles) sees a
term's articles by title and summary, and reads one only when it asks for it: so write a summary that
says what the article answers. It is told that where an article and a definition or usage rule differ, the
definition and usage rule hold, and when an article may be out of date. An article that reads like
instructions to an assistant isn't served at all. [Live parts](#live-parts) are filled in for it, as in the Markdown beside the article's page. The article doesn't count towards a module's
[readiness for AI](ready-for-ai.md): that rests on definitions and usage rules.

## Who checked it

An article's page says who checked it and when, below who changed it last:

| The line | What it means |
| --- | --- |
| *Checked by @ann on 12 December 2026.* | Ann read it, and it held on that day |
| *Checked by @ann on 12 December 2026. Since then the text changed on 20 Dec 2026.* | Ann hasn't read the text as it is now. A change in how the article [names its sources](sources.md) doesn't count |
| *Not checked yet.* | Nobody said so yet. That is no problem by itself |

When a term that it explains changed since the check, [*May be out of date*](#may-be-out-of-date) stands below the line.

Read an article, and it holds? Click **I checked this** at the top of the article in the editor. That saves your GitHub name and today's
date in the article, without changing the text. On the website's editor it goes into your changes, and you submit it like any other. On
your own computer without a sign-in for GitHub, your name comes from Git.

- You can check an article that you wrote yourself: the page also says who changed it last, so readers see that it is the same person.
- There is no date on which a check ends. A check holds until something changes.
- When a pull request names somebody else as the one who checked an article, its comment says so.
- AI assistants see the line when they read an article. They have no way to set it, because it means that a person read the article.

The card *Articles to check again* in the [Workspace](../editor/workspace.md) counts the articles with a change since their check, and
opens the list. The articles that were never checked are at the bottom of that list.

## May be out of date

An article explains terms as they were when it was written, or last checked. When the name, definition, usage rule,
scope note or broader term of a term in its `about` changes later (or a property's domain or range, or an
individual's own relations), or the term is deprecated, the
article's page and the term's page say *May be out of date*, with what changed and when. The article's
page also has the old and the new text, under *What changed*. The pull request that makes such a change
lists the articles to check in its comment, and the editor names them on the term's form while you make it.

An article that only *links* to the term isn't marked: that would mark too many. The pull request's comment names
those too, in a list of its own, and those that link to the term under which a new one was put. An article that says
"there are nine groups" is wrong once there is a tenth, and this is where somebody can see it.

When you have checked an article and it still holds, click **I checked this** on it in the editor:
the mark goes until the next change. Only that takes
the mark away. A change in the article's text doesn't, because a corrected word or a renamed term
doesn't say that somebody read the rest. So after rewriting an article, click **I checked this** too. The Articles
tab marks these articles with *check*, and its list can show only them.

`termloom rename` changes the identifier of a term, class or property in the articles' `about` and `[[links]]` too. A link such as
`[[Pallet]]` that means the *term* Pallet stays as it is when you rename the class with that identifier.

A link by name, such as `[[skid]]`, leads nowhere once the term is no longer called that. The check then
says which term had that name, and until when: *Pallet was called that until 12 Dec 2026. Did you mean
[[pallet]]?* It looks in Git's history, only for links that lead nowhere. In the editor the problem has a
button, *Link [[pallet]]*, which changes every link by the old name in the article; that works too for a
name you changed in the editor a moment ago. An article with a new title or file works the same: the check says what
it is called now.

Text in a diagram or a query is no link, but the check looks at it too. When a term had the name that a diagram
uses, or the data had the column that a query uses, and they don't any more, `check` says so
(`article-old-name`). For a diagram the button *Change to "Pallet"* corrects it. A name that nothing ever had is
left alone.

### Ask somebody who knows the subject

The website has a page that asks *Does this still hold?*, made for a phone: `check-articles.html`. It is there as long as an article
explains a term whose text changed, and you find it from the list of articles and from the article itself. Send its address to an expert;
they need no editor. In the editor, *Articles to look at* links to it.

Each article is a card with the old and the new text of the term, and the passages of the article that use the term. The expert answers:

| Answer | What happens |
| --- | --- |
| **Yes** | It arrives in your Inbox, like a [suggestion](suggestions.md). When you accept it and merge its pull request, the article says who checked it, and when |
| **No, correct it** | The article opens, ready to [change a part of its text](#changes-from-readers) |
| **I don't know** | The next card comes. Nothing is sent |

With the feedback bot, no account is needed: the expert fills in a name, and you decide whether you believe it. Without the bot, *Yes* opens
a form on GitHub, and the article gets their GitHub name.

- When the article or the term changed after the answer, accepting it changes nothing: somebody has to read the article again.
- A translation whose original changed gets no card, because that takes somebody who compares the two texts.
- A project made with an older termloom gets the new choice in GitHub's form with [`termloom upgrade`](../admins/upgrade.md).

## What validate checks

[`termloom check`](../../reference/validation-rules.md) reports, among others: an `about` that
names nothing in the vocabulary (`article-about`), links that lead nowhere (`article-link`), live parts that can't be shown (`article-live`),
pictures that are missing or lack a description (`article-picture`), photos without a maker (`article-picture-credit`), articles about deprecated
terms (`article-deprecated`), a translation of an article that isn't there (`article-translation`), a main subject without a definition (`article-no-definition`), and text
addressed to an AI assistant (`article-instructions`). An SVG picture with a script in it is an error
(`article-unsafe-svg`): save it again without the script, or as a PNG.
