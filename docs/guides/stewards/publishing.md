# Publish and preview

## The official website

The website is rebuilt and published whenever something is merged into `main` (the **Publish
website** workflow). There is nothing to do by hand. A merged change is usually online within two
minutes; the workflow's run under **Actions** shows the progress.

The website has:

- a top bar with the sections: **Terms**, **Modules** (a menu), **Data** and **Articles** (if there are
  any), **Changes** and **Explore** (a menu with the Map, the Network and Pictures, those the project
  has), the search box (press `/` or ⌘K) and a button for the theme (as the computer is set, light or
  dark);
- **Terms**: every term, A to Z, with its module and the start of its definition, or *By subject*: the modules and their
  largest subjects first, with a bar and a number for how many terms are below each;
- **Changes**: the terms, classes, properties and articles changed most recently, by day and by change (in a
  preview, what the proposal changes), and [feeds](#follow-the-changes) to follow them;
- a home page with the modules, and a page per module with its terms as a tree;
- a **Map** of every term (and every class) at once, coloured for what needs attention, to zoom into;
- with `site.network: true` in `ontology.yaml`, the **Network**: every term and class as a dot, linked as
  they are connected, so that each module forms a cluster, coloured for what needs attention (see
  [below](#the-network));
- **Pictures**, when the project has saved pictures or maps ([saved views](../editor/find.md#find-and-filter)):
  each picture on a page of its own, with an SVG file to download and the same picture as Mermaid;
- beside the page of a term, its module's terms as a tree, opened at the term (and beside a class,
  property or individual, the module's classes), and *On this page*, which lists the page's parts and
  marks the one you are reading; on a narrow screen the tree steps aside;
- on that page, first a card with the name, how settled it is, its short identifier (*Copy* gives the whole one), the
  definition and its other names, and beside it the facts: the module, its steward and experts, when it changed, its codes and
  what it is in the standards,
  and a *Use this page* menu: copy the page as Markdown or its identifier, the page as data (Markdown,
  Turtle, JSON-LD, JSON), its file, history and edit form on GitHub and, if you turn them on
  (`site.ai_chats`), *Ask Claude* or *Ask ChatGPT* about it; its connections as a row of names per
  kind; the notes, the history and the technical details folded until you open them;
- for a word that is a term and a class, two views at the top: [*The term* and *The class*](../../concepts/terms-and-classes.md#one-word-two-views);
- under the rules of a class, and with a property, *Formal notation*: the same in Manchester syntax, as Protégé shows it. Who opens it once finds
  it open on the next page;
- on any page, pointing at a link to a term (or reaching it with Tab) shows a small card with its name, status,
  where it sits and the first sentence of its definition, so you can tell what it is without leaving the page;
  Escape closes it. Not on touch screens, and not when the website is opened from disk;
- a page per term, class, property and individual, the same page as the editor's Read mode: names in
  all languages, definition, a summary in plain words, examples, connections (with a picture of
  them, and the picture in words), the groups it is a member of, what uses it, its history on GitHub,
  *Other facts* (everything else its file says about it, such as `dcterms:created` or a property of
  your own, by name: [below](#other-facts)), and the feedback buttons;
- on a module's page, its terms first, as a tree, and the module's guidance folded under them;
- pages that open at once in Chrome and Edge: holding the pointer over a link to another page of the
  website makes it ready (speculation rules), and moving between pages is a short fade, unless your
  computer is set to reduce motion. Reading text (definitions' notes, articles, guidance) grows from 16
  to 18 pixels on wider screens, with lines kept to about 70 characters;
- a search box that finds as the editor does: names, other names and other languages, with a typo,
  and definitions. Its results are grouped (terms, the ontology, articles, the data), each with where
  it sits, how it was found and the start of its definition, and a status unless it is approved; when
  they come from more than one module or status, you can keep only one. It also looks in the text of the
  articles: the result shows the sentence and leads to its section. With nothing found it offers to
  propose the name as a new term, or to ask a question about it. It loads only the parts of the index a search needs, so it stays quick
  on a site of tens of thousands of terms; it also works when the site is opened from disk;
- the [review campaigns](reviews.md);
- downloads of the whole vocabulary: Turtle, JSON-LD and CSV, and the SHACL rules.

Every page works without JavaScript: what needs it (the search box, the feedback form, the *Copy*
buttons) isn't shown then, and the feedback buttons open GitHub's form instead. The pages are checked
for accessibility (names for links, buttons and fields, headings in order, contrast in light and dark
mode) with every change to termloom.

### Identifiers that open

A term's identifier looks like an address, so people paste it in a browser. It opens the term's page when `base_iri` is
under the website's own address (`site.url`):

```yaml
base_iri: https://acme.github.io/logistics/def/
site:
  url: https://acme.github.io/logistics/
```

`termloom build` then makes a small page at each identifier, such as `def/pallet/`, that sends readers on to
`c/pallet.html`. For programs it names the data, with `<link rel="alternate">`. Classes, properties, individuals, groups
and modules get one too.

With another `base_iri`, such as `https://data.example.com/def/`, only the server at that address can do this: let it send
readers on to the website. Never change `base_iri` for this once others use the identifiers.

### For programs and language models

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
- `api/picker/<module>.json` and `assets/picker.js`: the [term picker](../engineers/term-picker.md), for
  forms on other websites; `picker.html` shows how to use it, and `_headers` lets other sites read `api/`;
- `api/digest.json`: the [ontology digest](../../reference/ontology-digest.md), every term, class,
  property and individual in one file, with what a tool that binds data to the vocabulary needs: names,
  definitions, status and replacement, broader terms, domains and ranges;
- `llms.txt` ([llmstxt.org](https://llmstxt.org)): what the vocabulary is and where to find what, for
  language models; `llms-full.txt` has every term, class and property in words;
- `packs/<module>.md` and `.json`: each module's [context pack](../engineers/agents.md#context-packs), its
  approved vocabulary within a size (`site.pack_size`, 8,000 bytes), for an assistant to read first; a big
  module's packs come in parts, by branch;
- `.htaccess`: on an Apache server, a page's address without `.html` gives what the client asks for,
  so `curl -H "Accept: text/turtle" <website>/c/pallet` gives the Turtle. Other hosts (GitHub Pages)
  ignore it; the files themselves are always there.


### The license and where it comes from

Say what others may do with the vocabulary, and give credit to what it was made from:

```yaml
license:
  title: CC BY 4.0
  url: https://creativecommons.org/licenses/by/4.0/
sources:
  - title: UN/LOCODE
    url: https://unece.org/trade/uncefact/unlocode
```

Both are at the foot of every page, and the license is beside the downloads too. They are in the Turtle and JSON-LD
downloads and in the files of a release, as `dcterms:license` and `dcterms:source`, and in `api/digest.json` and
`llms.txt`. A module that says its own in `_scheme.ttl` keeps that.

The `url` may be left out, as in `title: For use inside Acme only`. RDF then has the text instead, as `dcterms:rights`.
Where one term comes from is a field of that term: [Sources](../editor/describe-a-term.md#sources).

A data source can say the same of its data. varda takes it from `varda.yaml`, and the source's page shows it.

### What rests on a source

*Sources*, under *Explore* in the menu, lists every standard, document and web page that the vocabulary names as a source, once each,
with the terms and articles that name it. So when a standard gets a new edition, you see what to read again. termloom makes the page from
what is there already:

- the [sources with a file of their own](sources.md): each also has a page of its own
- the [Sources](../editor/describe-a-term.md#sources) of terms, classes, properties and groups
- the footnotes of [articles](articles.md)
- the `sources` in `ontology.yaml`: those of the whole vocabulary come first

A web address counts as the same source with `http` or `https`, with or without `www.`, and whatever its place on the page (`#…`). The name
comes from `ontology.yaml`, else from the words of the link in a footnote; else you see the address. A source in words, such as *EN 13698-1:2003*,
counts as the same one only when the words are the same.

Footnotes without a web address come at the end. They may be a source or only a remark: termloom can't tell.

### The Network

The Network shows the health of the whole vocabulary at a glance, which the tree and the pages can't:
what stands on its own, with no connection to anything else; what has no definition yet; what is still
a draft; what changed lately; and how the modules hang together. It is not a way to find or read a term
(the search, the map and the trees are), and it is off unless you turn it on:

```yaml
site:
  network: true
```

It is laid out when the website is built, so that each module becomes a cluster; that takes a few
seconds for 20,000 terms. What has no link to the main picture is put in rows just under it, under *On
their own* (or *Not linked to the rest*, when some of it is linked among itself). On the page, drag to move and use Ctrl or ⌘ with the wheel, or − and +, to
zoom; click a dot to see what it is and what it is connected to, double-click to open its page. With the
keyboard: Tab to it and press Enter for the most connected one, then Right and Left go through its
connections one by one and Enter goes to the one said. Under it, *What needs attention, in words* lists
the ones on their own, without a definition and not approved yet, each linked to its page.

### Other facts

A term's page shows what termloom has a field for in its own sections. Everything else its file says
about it is listed under *Other facts*, folded, at the bottom: one line per property, with its name and
its values. The name comes from termloom's list of common properties (Dublin Core, SKOS, OWL, PROV,
DCAT, schema.org), then from the label the property has in an [external ontology](../engineers/external.md)
or in your files, and otherwise from its short form (`ex:loadLimit`). A value that is a term or class
links to its page; a date reads as *4 March 2019*; a text in another language than the page's is left
out when there is one in the page's language. Search-only names and notes for editors aren't listed:
they aren't meant for the page. The page's `.json`, `llms-full.txt` and `termloom ai serve`'s `get_term` have
the same facts.

A group of terms (a `skos:Collection` or `skos:OrderedCollection`, in a file of the module) is shown on
each member's page as *Member of*, by the group's name.

## Follow the changes

People can follow the vocabulary without looking at the website: it has a feed (Atom), which feed readers such as Feedly or
Thunderbird read. Many chat programs can read one too; in Slack, `/feed subscribe` and the feed's address in a channel, when the
Slack app *RSS* is installed.

The addresses are on the **Changes** page: one for everything (`feed.xml`), and one for each module (`m/shipping.xml`). A message in
the feed is one change, with its description and the terms and articles it touched. So write the title of a change for the people who
follow it: "Free time is 5 days now" says more than "Update free-time.ttl".

- The website needs its address in `ontology.yaml` (`site.url`), otherwise it has no feeds.
- When people must sign in to see the website, a feed reader or Slack usually can't read the feed.
- The feed has the last 40 changes. A preview of a proposal has none.

## Previews of pull requests

Every pull request gets a preview at `<website>/preview/pr-<number>/`, with the pages it may change, linked
from a comment on the pull request and updated with every push. See [Previews](../../concepts/previews.md).
The preview is removed when the pull request is closed.

## How big it can get

GitHub Pages publishes at most [1 GB](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits),
the website and its previews together. With 5,000 terms, 2,000 classes and 1,000 properties the website is about
220 MB, and a preview of a small change about 35 MB. `termloom build` warns when the website alone is over
600 MB.

GitHub also limits how fast a workflow may publish. termloom waits when GitHub asks it to, at most 20 minutes, and
says so in the workflow's log. This matters mostly for the first time a very big website is published.

## Building it yourself

```bash
termloom build                                  # into dist/site/
termloom serve                                  # build and open it
termloom build --preview-base origin/main       # a preview of your changes since main
termloom build --full                           # every page again
```

The first build makes every page. After that, `termloom build` into the same folder makes again only
the pages a change may affect: the pages of what changed, of what it mentions, and the pages that show
any of those. A big vocabulary is quick to rebuild: at 20,000 terms the first build takes about a
minute, a build after changing one term under 30 seconds. termloom keeps what it needs for this in
`.termloom/cache/` in the project, which Git ignores. A change to `ontology.yaml`, the review
campaigns or termloom itself makes every page again; so does `--full`.

## When publishing fails

Run `termloom doctor`. The usual cause in companies is a branch rule that doesn't let workflows
update the `gh-pages` branch; [Company GitHub](../admins/company-github.md#branch-rules-rulesets)
explains the options.
