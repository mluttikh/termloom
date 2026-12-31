# Pictures, formulas and live parts

*For everybody who writes articles.*

An [article](articles.md) can have more than text. In the editor, the toolbar puts all of these in; here is what you get, and how to write it by hand.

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
- A changed definition in a live part doesn't mark the article [*May be out of date*](articles-keep-right.md#may-be-out-of-date). Only a term in `about` does.
- When a part can't be shown, because its name leads nowhere or there is nothing under it, `check` says so (`article-live`).

There are no other lists, such as "all draft terms": the editor has those.

## When a diagram isn't drawn

Diagrams are drawn by Mermaid in the reader's browser. Mermaid is too big to ship with termloom, so
pages load a pinned version from jsDelivr, which the browser checks against a fixed hash. If your
organisation doesn't allow that, set [`articles.mermaid`](../../reference/settings.md#articles) to
`off` (diagrams show as their text) or to a copy of `mermaid.min.js` in the project. A pull request that
changes that copy has its diagrams as text in its preview, as a proposal's own script doesn't run there.
