---
search:
  exclude: true
---

# The editor and the pages

How the editor's files hang together, and the parts that the editor and the website share. Read [How the code is put together](code.md) first.

## The editor's files

`editor/app.js` starts the editor, signs in, and draws the screen for an address. Each screen is a file of its own, called
after it: `termview.js` (a term's form), `ontologyview.js`, `moduleview.js`, `reviewroomview.js`, `workspaceview.js` and so
on. What a screen shows is worked out in files without a page, which the engine and the tests can run too, such as
`reviewroom.js`, `inbox.js` and `facets.js`.

The state is in `state.js`: the vocabulary (`V`), its ontology (`O`), the settings (`S`), the backend (`B`), the open form
(`editor`), what changed. A screen imports the parts it uses. An import is live, so `V` is always the vocabulary as it is
now; only `setState({ editor: null })` changes which one it is. What several screens use is in files by subject:

| File | What it has |
| --- | --- |
| `nav.js` | The address of each page, and going there (`go`). `route()` draws the page again, `renderTree()` the sidebar |
| `parts.js` | The dialog, menus, help links, the sections of a form |
| `prefs.js` | Each person's choices: density, pictures |
| `saving.js` | The save state of the open form, your changes compared with the official version, saving many files at once |
| `undo.js` | What was done to several files at once, to undo it as a whole |
| `released.js` | Whether an identifier has to stay: it was in a release, or data uses it |
| `checking.js` | Running the checks, and what they found |
| `formview.js` | What the forms of a term and a class share: whether they changed, their problems, the preview while typing |
| `widgets.js`, `chips.js` | The controls of a form: a picker, a list of texts, a chip for each value |
| `inspectorview.js` | The panel beside a form: its page and file while typing, checks, feedback, proposals, history |
| `termactions.js`, `bulkview.js` | The actions on a term, for its menus; and their dialogs, which load when first used: merge, deprecate, move, change the identifier, delete |
| `treeview.js` | The sidebar |

Nothing imports `app.js`: it is the page's script, and importing it would start a second editor. It tells `nav.js` what to
draw with, so a screen can ask for a page without knowing the others. The open form brings what differs between a term and a
class: `editor.save()`, `editor.draw()`, `editor.reopen()` and `editor.problems()`.

No two files import each other, also not through others: `tests/test_layers.py` checks it, and that the files every screen
uses know no screen. When two screens need each other, move what both use to a file below them. `tests/js/screens.test.mjs`
loads each file on its own. `editor_site.py` serves every file in the folder, so a new one needs no list.

Most screens load when they are first opened: `load("ontology")` in `loading.js` gives the file's functions, and nothing
else in the editor uses `import()`. So do Markdown and formulas for articles (`articles.js`; what an article is called and
links to is in `articleindex.js`), and the spreadsheet files. Once the first screen is there, the editor loads the other
screens too, one at a time, so they open at once. `editor_site.py` puts the files of the first screen in the page, so
that the browser asks for them together. `tests/test_editor_loading.py` keeps them under 350 KB compressed: when it fails,
look first for an import at the top of a file that could be a `load()`.

## Types in the editor's JavaScript

`scripts/js_types.py` lets TypeScript read the plain `.js` files, with the settings in `jsconfig.json`, which VS Code uses
too. Nothing is compiled. `scripts/js-types.json` counts the reports there were when the check began (225), per file and
kind; CI fails when there is a new one. Most come from a parameter's default value, `{ lang = "" } = {}`, which TypeScript
takes to be everything the function accepts; a comment says what else it takes:

```js
/** @param {{ lang?: string, name?: (iri: string) => string }} [options] */
```

When you solve some, run `python scripts/js_types.py --update`, so that they don't come back.

## One page

A term's, class's, property's or individual's page is made once, in JavaScript: `editor/page.js`.
`entity(V, O, key)` collects what the page shows (plain data: texts per language, other entities as
keys) and `pageHtml(data, ctx)` makes the HTML, without the DOM. The editor shows it in Read mode;
`termloom build` renders every page with it through `editor/sitepages.js` (in V8, like the checks) and
adds what only the website has in `templates/site/entity.html`: the feedback panel, review campaigns
and proposal previews. Add a section to the page in `page.js`, never in a template, so the website and
the editor keep showing the same page. `tests/js/page.test.mjs` tests the page;
`tests/test_engine.py` checks that V8 and Node.js render the same website.

## What a word of the forms means

`editor/words.js` has the texts behind the question marks: what the word means, in at most 160 characters that need no
knowledge of anything else, and its formal name. `formhelp.js` `addWords` puts them on a form that is ready, as `addHelp` does
with the explanations, so the forms' own code has none of it. All are closed until somebody opens them, which keeps the form calm.

What a field or a section is for, its `.ed-hint`, shows only when it was empty as the form opened (`markFilled`), or when somebody
clicked *Explanations*. So write it where it is now, below the name of the field, and don't show or hide it in the form's own code.

[The building blocks of an ontology](../concepts/building-blocks.md) starts each word with the same sentences (a test keeps them
equal) and then has the room to explain: an example, when to use it and when not, the mistake to watch for and its repair, the formal
definition with a link to the standard, and a comparison with databases for who wants it.

## Lens: the Connections picture

`editor/lens.js` draws an entity's neighbourhood, for the website and the editor alike, without the DOM:
`lensModel` chooses what to show (the entity's broader ones up to the top, its narrower ones, its direct
connections; a group of more than 12 of one kind folds into one node; at most 120 nodes), `lensLayout`
places it (its own hierarchy in layers in the middle, Sugiyama-style: longest-path ranks, barycentre ordering; the
other neighbours, with their own hierarchy, in columns as near beside it as they can be, what it points to on the
right; a picture wider than 650 pixels gets its long rows stacked, never where a line would run through a box, and
its names on narrower lines) and `lensSvg` and `lensList` draw it
and say it in words. Only the edges at the entity and at the nodes opened are drawn, not every edge
between neighbours: that is what makes pictures of whole graphs unreadable. Its layout is
deterministic, so a page doesn't change when nothing it shows changed. The build has no browser to measure
text with, so `textWidth` reckons it by kind of letter; `scripts/screens.py --check` compares each box with
its text in a browser. On the website, `editor/lenspage.js` adds the same picture in one column, and a container
query shows that one where the wide picture would get text under 11 pixels: no page scrolls sideways, which
`tests/test_views.py` measures for every page of the demo. The editor doesn't load it. `editor/lensview.js` makes it
something to explore in the editor (selecting, opening, filters, zoom, the keyboard and an aria-live
region). The picture is `aria-hidden` and its links are out of the Tab order; the list in words is what
screen readers and keyboards use on the website. `tests/js/lens.test.mjs` tests it; its budget in
`tests/js/perf.test.mjs` is 100 ms (it takes under 1 ms at 20,000 terms).

## Saved pictures

A saved view (`views/<name>.json`) is a table filter or a picture (`connections`):
`facets.js` `viewText` and `readView` write and read them, `views.py` checks them (its `RELATIONS`
are lens.js's; `tests/test_views.py` compares them). The website draws the pictures
with `sitepages.js` `pictureFiles` (`site_files.py` `write_picture_views`: a changed view
changes the build's fingerprint, so it builds everything). `lens.js` `lensSvgFile` is the SVG file, with
a copy of the website's Lens styles (`tests/js/views.test.mjs` checks it is the same), and `lensMermaid`
the Mermaid text.

Edit mode draws the page's sections with the same code: `summaryHtml` for *In short* (drawn from the
form as it is, by putting the form's file in the model for a moment: see `withPreview` in `formview.js`) and
`usedByHtml`. A term's broader, narrower and related sentences are marked `listed` in `d.summary`: the page
leaves them out of *In short*, as its lists show them, while the form's read-back (`{ all: true }`), the JSON
and `llms-full.txt` keep them. Every term page has the Connections picture: `lensModel(…, { context: true })` gives a small term (fewer
than `SMALL` boxes) its siblings, marked `context`, and each term box the number of narrower terms not shown
(`below`); saved views leave `context` off. The definition assistant is `editor/define.js`: plain functions over the model, tested in
`tests/js/define.test.mjs`. `scripts/bench.mjs` and `tests/js/perf.test.mjs` time the page, the preview
and the assistant at 20,000 terms.

The page for machines comes from the same data: `entityJson` (the site's `<page>.json`),
`entityText` (`llms-full.txt`) and `toJsonLd` in `turtle.js` (`<page>.jsonld`); `sitepages.js` returns
them with the page.

The website's search is `editor/sitesearch.js`, with the editor's `find.js`: `indexFiles` writes the
index in small files when the site is built (through the engine, like the pages) and `search` finds in
them in the browser, loading only the files a search needs. The articles' texts are in it by section
(`renderArticle` with `sections`); their files load only when someone searches. `assets/search.js` is that module bundled
(`engine.bundle`) with `templates/site/search/loader.js`, which loads the files with `<script>` tags so
the search also works from disk. Tested in `tests/js/sitesearch.test.mjs`, including that it ranks as
the Finder does.

The website must work without JavaScript and be accessible. A short script in `base.html` (the same in the
editor's `index.html`: `INLINE_SCRIPT` in `article_site.py`) adds the class `js` to the page; controls that
need JavaScript have the class `js-only` (hidden without it), and their fallbacks `no-js` (links to GitHub's
forms instead of the feedback form). The same script applies the theme chosen with the switch, before the
page is drawn, by turning the stylesheets' `@media (prefers-color-scheme: dark)` blocks on or off: write dark
colours in such blocks, and a picture drawn in a canvas listens for the `termloom-theme` event.
`tests/test_site_access.py` checks every page of the demo's website: what a browser without JavaScript would
show, and the checks of Lighthouse's accessibility audit that can be made on HTML (names for links, buttons
and fields, a language and title, unique ids, headings in order, lists, images). `tests/test_contrast.py`
checks the contrast of every colour in `style.css` and `editor.css`, in light and dark mode, with the
values in `tokens.css`.

## Diff mode

`editor/compare.js` is what Lens shows of a change: `beforeModel` makes the project with the
changed files as they were, `changesBetween` says per entity whether it is added, removed or changed
(what the changed files say about it differs; blank nodes, such as rules, are compared by what they
say). `lensModel` takes them as options and marks nodes and edges with `diff`. In the
editor, `changesNow` in `saving.js` compares with `B.original` of each changed file; a preview build passes
`Preview.before` (the changed files at the base revision) to `sitepages.load`. Making the project before
takes about 370 ms at 20,000 terms and happens once per set of changed files; the rest under 15 ms.
`tests/js/compare.test.mjs` tests it.

## The reasoner

`editor/el.js` is an OWL EL reasoner: it reads the graph into the normal forms of EL++ (expressions get
classes of their own, made once by key; a class's own "is a kind of" statements are read when it is
first reached), and saturates with the completion rules, first in, first out, so the first derivation
found, which `why` gives, is a short one. Each fact keeps the rule and the statements it came from.
Ranges are folded into the fillers of "some"; individuals are classes of one. `checks.js`
`reasonerChecks` adds what only it finds. `tests/js/el.test.mjs` tests it; its budget in
`tests/js/perf.test.mjs` is 500 ms for every class at 20,000 terms (about 150 ms).

## Test cards and the Consequence panel

`editor/testcards.js` reads a test card's sentence (`readTest`: the longest names first, plurals as
their singular) and checks it on the engine's graph (`runTests`), with `classIndex` and `ownRules` from
ontology.js; `checks.js` `checkProject` runs the cards it is given (`pipeline.load_tests`, the editor's
`snapshot.json`), so validate, readiness, the editor and the website agree. `editor/consequences.js`
compares the graph with `Ontology.afterSave`'s view of it after the form is saved, and runs the test cards
on both. `tests/js/testcards.test.mjs` and `consequences.test.mjs` test them; the panel's budget in
`tests/js/perf.test.mjs` is 100 ms at 20,000 terms, with 50 test cards (about 40 ms).

A property's domain and range are there too (`propertyLines`): what counts as a member because of them, and the classes
and individuals for which that changes.
