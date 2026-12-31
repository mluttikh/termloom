# Write articles in Obsidian

*For those who like to write in Obsidian and have the repository on their own computer.*

[Obsidian](https://obsidian.md) is a free note-taking app that works on a folder of Markdown files, which it
calls a vault. [Articles](articles.md) are such a folder: their front matter is what Obsidian calls
properties, and their `[[links]]`, callouts, formulas and diagrams are written the way Obsidian writes them.
So people who already take notes in Obsidian can write articles there, and the editor and the website show
the same text.

What Obsidian doesn't know is the vocabulary: to it, `[[euro-pallet]]` is a link to a note that doesn't
exist. `termloom convert to obsidian` fixes that with a card per term.

## Open the articles as a vault

You need a copy of the project on your computer (a clone of its repository) and termloom.

```bash
termloom convert to obsidian
```

It does three things:

1. **A card per term**, in `articles/_terms/<id>.md`: the term's name and other names as Obsidian's
   aliases, its definition, what it is a kind of and its related terms as links, its module and its page on
   the website. Obsidian then opens `[[euro-pallet]]`, offers the terms' names as you type `[[`, and draws
   the vocabulary in its graph, with the articles linked to the terms they explain.
2. **`.gitignore` lines**, so that Git leaves out the cards and what Obsidian keeps for one person (open
   tabs, the layout of the window: `.obsidian/workspace*.json`).
3. **Obsidian's settings**, when the folder has none yet (`articles/.obsidian/app.json`): links written as
   `[[wikilinks]]`, a new picture saved in `assets/` next to the article, properties shown above the text.

Then, in Obsidian, choose *Open folder as vault* and pick the project's `articles/` folder. You can open the
whole repository as a vault instead; the articles and cards work the same.

Run `termloom convert to obsidian` again after the terms change (after a pull, say): the cards are made again from the
vocabulary, and the cards of terms that are gone are removed. Notes of your own in `_terms/` are never
touched.

!!! warning "The cards are a view, not the terms"
    A card says *change the term in termloom, not here*: it is made again each time, so what you write in it
    is lost. termloom never reads it, and the editor, the website and `termloom check` ignore the
    `_terms/` folder. Change a definition in the editor.

## Write an article

- **New article**: make a note in a module's folder, such as `articles/shipping/`. Give it a title (a
  `# heading`) and, in its properties, `about` with the identifier of the term it explains first:

    ```markdown
    ---
    about:
      - euro-pallet
    summary: How big a Euro pallet is, and how many fit in a trailer.
    ---
    # Euro pallets in practice
    ```

- **Link a term**: type `[[` and part of its name; Obsidian offers the cards. Picking a name that is an
  alias writes `[[euro-pallet|Euro pallet]]`: the identifier, then the text. termloom reads the same link.
- **Pictures**: paste or drop one into the note. With the settings above it goes in `assets/` next to the
  article. Write what it shows between the brackets, `![[pallet.png|A pallet from above]]` or
  `![A pallet from above](assets/pallet.png)`, for people who can't see it; `termloom check` asks for it.
- **Formulas, diagrams and callouts** are written as Obsidian writes them: `$...$` and `$$...$$`,
  ` ```mermaid ` blocks, and `> [!note]`.

Commit and push the article as usual, or open a pull request: a change to an article alone is a
[minor change](approval.md). `termloom check` checks it, and the pull request's comment says what it changes.

## What works where

| | Obsidian | The website and editor | GitHub |
|---|---|---|---|
| `[[links]]` to terms | to the term's card | to the term's page | as text |
| `[[links]]` to articles | yes | yes | as text |
| Properties (front matter) | yes | yes | as a table |
| Formulas, Mermaid diagrams | yes | yes | yes |
| Callouts | yes | yes | partly |
| `![[picture.png]]` | yes | yes | no |
| `![[euro-pallet]]` on a line of its own ([live part](articles-pictures.md#live-parts)) | the term's card | the definition | as text |
| `termloom` blocks | as code | the list or picture | as code |
| `![[another note]]` (a note inside a note) | yes | a link to it | no |
| Plugins, Dataview | with the plugin | shown as code | as code |

Keep to what works everywhere: the website is what most readers see.

## When names collide

Obsidian finds a link's file by its name. termloom reads `[[euro-pallet]]` as the term first, and only then
as an article. An article whose file name is a term's identifier, such as `shipping/euro-pallet.md` (which
the editor makes for *Write an article about it*), has the same name as the term's card. In Obsidian,
`[[euro-pallet]]` may then open the article instead of the card; on the website it is always the term. To
link the article itself, write its folder too: `[[shipping/euro-pallet]]`.

## Names that aren't terms yet

When articles use a name the vocabulary doesn't have, as a `[[link]]` that leads nowhere or in **bold** in
more than one article, the editor's Workspace lists it under *Suggestions*: *Names in articles that aren't terms*.
Add the term, or add the name as a synonym of the term that is meant. Then run `termloom convert to obsidian` again, and
the link opens in Obsidian too.
