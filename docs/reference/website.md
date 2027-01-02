# What is on the website

`termloom build` makes the website from the files in the repository. [Publish and preview](../guides/stewards/publishing.md) says when that happens and what you can set.
Every page works without JavaScript: what needs it (the search box, the feedback form, the *Copy*
buttons) isn't shown then, and the feedback buttons open GitHub's form instead. The pages are checked
for accessibility (names for links, buttons and fields, headings in order, contrast in light and dark
mode) with every change to termloom.

## The pages

| Page | What it has |
| --- | --- |
| Home | The search and the vocabulary's subjects (its modules), each with its description and four of its terms: those that the definitions of others name most, because they are the ones to know first. With more than eight modules, or with one, a few terms under the search instead. Then the groups of terms, the three newest articles and the three terms that changed last. The downloads, the licence and the version are at the end |
| Terms | Every term, A to Z, with its subject and the start of its definition. Or *By subject*: the modules and their largest branches first, with a bar and a number for how many terms are below each |
| Subjects | A page per module: its terms as a tree, with the module's guidance folded under them |
| Data | The tables and columns of the [data that uses the vocabulary](../guides/engineers/data.md), if there is any |
| Articles | The [articles](#articles), by module, if there are any |
| Changes | The terms, classes, properties and articles changed most recently, by day and by change (in a preview, what the proposal changes), and [feeds](../guides/stewards/publishing.md#follow-the-changes) to follow them |
| Explore: Pictures | The project's saved pictures ([saved views](../guides/editor/find.md#find-and-filter)), each on a page of its own, with an SVG file to download and the same picture as Mermaid |
| Explore: Sources | [What rests on a source](#what-rests-on-a-source) |
| Reviews | The [review campaigns](../guides/stewards/reviews.md) |
| Downloads | The whole vocabulary: Turtle, JSON-LD and CSV, and the SHACL rules |

The button at the top right is for the theme: as the computer is set, light or dark.

## The page of a term

Each term, class, property and individual has a page. It is the same page as the editor's Read mode:

- first a card with the name, how settled it is, its short identifier (*Copy* gives the whole one), the definition and its other names, also in other languages
- beside it the facts: its subject, its steward and experts, when it changed, its codes and what it is in the standards
- a *Use this page* menu: copy the page as Markdown or its identifier, the page as data (Markdown, Turtle, JSON-LD, JSON), its file, history and edit form on GitHub and,
  if you turn them on (`site.ai_chats`), *Ask Claude* or *Ask ChatGPT* about it
- a summary in plain words, examples, its connections as a row of names per kind (with a picture of them, and the picture in words), the groups it is a member of and what uses it
- the notes, the history, the technical details and [*Other facts*](#other-facts), folded until you open them
- the feedback buttons

A word that is a term and a class has two views at the top: [*The term* and *The class*](../concepts/terms-and-classes.md#one-word-two-views). Under the rules of a class, and with a
property, *Formal notation* has the same in Manchester syntax, as Protégé shows it. Who opens it once finds it open on the next page.

Beside the page are its module's terms (or classes) as a tree, opened at this one, and *On this page*, which lists the page's parts and marks the one you are reading. On a narrow
screen the tree steps aside.

## The page of a class or property


`termloom build` makes a page for every class, property and individual. A class page starts with a
summary in plain words, by aspect: what it is (*Every Pallet is a Shipping unit*), what it has (its
rules, also those of its broader classes: *Every Pallet carries: at least one Unit (as every Shipping
unit)*) and what it can't be (*A Pallet is never also a Container*). Then come its examples (its
individuals) and non-examples (classes beside it that nothing can also be), its place among the
classes, its rules, its properties and those from each broader class (*Properties from Shipping
unit*), the term it models, and **Used by**: the rules of other classes, the properties whose value it
is, the SHACL rules that check it. Property pages say what the property links (*has carrier links
Shipment to Carrier*), its characteristics and its chains. The term's page links back to the class. Module pages list the classes as a tree, and the Turtle download
includes the ontology with its `owl:Ontology` header.

Visitors can comment on classes and suggest changes, like on terms. The feedback goes to the module's
steward. If you use the [feedback bot](../guides/admins/feedback-bot.md) and changed `ontology.iri`, set
`ONTOLOGY_IRI` in its `wrangler.toml` too.

## Search and links

- The **search box** (press `/` or ⌘K) finds as the editor does: names, other names and other languages, with a typo, and definitions. It also looks in the text of the articles:
  the result shows the sentence and leads to its section.
- Its results are grouped (terms, the ontology, articles, the data), each with where it sits, how it was found and the start of its definition, and a status unless it is
  approved. When they come from more than one module or status, you can keep only one.
- With nothing found it offers to propose the name as a new term, or to ask a question about it.
- It loads only the parts of the index a search needs, so it stays quick on a site of tens of thousands of terms. It also works when the site is opened from disk.
- **Pointing at a link** to a term (or reaching it with Tab) shows a small card with its name, status, where it sits and the first sentence of its definition. Escape closes it. Not
  on touch screens, and not when the website is opened from disk.
- **Pages open at once** in Chrome and Edge: holding the pointer over a link makes the next page ready (speculation rules). Moving between pages is a short fade, unless your computer is
  set to reduce motion.

## Articles

More about them: [Write articles](../guides/stewards/articles.md).

- Each article has a page, `a/<path>.html`, with the terms it is about at the top, a table of contents
  when it has three headings or more, and the articles that link to it at the bottom. Its Markdown is
  next to it (`.md`), for AI assistants and anyone who wants the source.
- At the top are two buttons for every reader: *Improve this article* and *Ask a question*
  ([more](../guides/stewards/articles-keep-right.md#changes-from-readers)).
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

## What rests on a source

*Sources*, under *Explore* in the menu, lists every standard, document and web page that the vocabulary names as a source, once each,
with the terms and articles that name it. So when a standard gets a new edition, you see what to read again. termloom makes the page from
what is there already:

- the [sources with a file of their own](../guides/stewards/sources.md): each also has a page of its own
- the [Sources](../guides/editor/describe-a-term.md#sources) of terms, classes, properties and groups
- the footnotes of [articles](../guides/stewards/articles.md)
- the `sources` in `ontology.yaml`: those of the whole vocabulary come first

A web address counts as the same source with `http` or `https`, with or without `www.`, and whatever its place on the page (`#…`). The name
comes from `ontology.yaml`, else from the words of the link in a footnote; else you see the address. A source in words, such as *EN 13698-1:2003*,
counts as the same one only when the words are the same.

Footnotes without a web address come at the end. They may be a source or only a remark: termloom can't tell.

## Other facts

A term's page shows what termloom has a field for in its own sections. Everything else its file says
about it is listed under *Other facts*, folded, at the bottom: one line per property, with its name and
its values. The name comes from termloom's list of common properties (Dublin Core, SKOS, OWL, PROV,
DCAT, schema.org), then from the label the property has in an [external ontology](../guides/engineers/external.md)
or in your files, and otherwise from its short form (`ex:loadLimit`). A value that is a term or class
links to its page; a date reads as *4 March 2019*; a text in another language than the page's is left
out when there is one in the page's language. Search-only names and notes for editors aren't listed:
they aren't meant for the page. The page's `.json`, `llms-full.txt` and `termloom ai serve`'s `get_term` have
the same facts.

A group of terms (a `skos:Collection` or `skos:OrderedCollection`, in a file of the module) is shown on
each member's page as *Member of*, by the group's name.

## For programs and language models

Next to every page is the same as data, at the same address with another extension:

| File | What it is |
| --- | --- |
| `c/pallet.json` | What the page shows, as JSON: names, definitions, connections (by IRI), where it sits (`where`, by name), the summary in words |
| `c/pallet.ttl` | The term's file, in Turtle |
| `c/pallet.jsonld` | The same, in JSON-LD |

Classes and properties are under `o/`, individuals under `i/`. Each page links to them with
`<link rel="alternate">`. Also:

- `api/index.json`: every module, with links to `api/m/<module>.json`, which lists its terms, classes,
  properties and individuals with the addresses of their pages and data;
- `api/picker/<module>.json` and `assets/picker.js`: the [term picker](../guides/engineers/term-picker.md), for
  forms on other websites; `picker.html` shows how to use it, and `_headers` lets other sites read `api/`;
- `api/digest.json`: the [ontology digest](ontology-digest.md), every term, class,
  property and individual in one file, with what a tool that binds data to the vocabulary needs: names,
  definitions, status and replacement, broader terms, domains and ranges;
- `llms.txt` ([llmstxt.org](https://llmstxt.org)): what the vocabulary is and where to find what, for
  language models; `llms-full.txt` has every term, class and property in words;
- `packs/<module>.md` and `.json`: each module's [context pack](ai-server.md#context-packs), its
  approved vocabulary within a size (`site.pack_size`, 8,000 bytes), for an assistant to read first; a big
  module's packs come in parts, by branch;
- `.htaccess`: on an Apache server, a page's address without `.html` gives what the client asks for,
  so `curl -H "Accept: text/turtle" <website>/c/pallet` gives the Turtle. Other hosts (GitHub Pages)
  ignore it; the files themselves are always there.
