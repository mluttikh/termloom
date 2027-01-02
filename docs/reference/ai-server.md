# What AI assistants get

The tools of `termloom ai serve`, and what they answer. [Give AI assistants the vocabulary](../guides/engineers/agents.md) says how to start it.

## The tools

| Tool | What it answers |
|---|---|
| `list_modules` | The modules, with how many terms, classes, properties and individuals each has, and the data sources |
| `search_terms` | Terms, classes, properties and individuals matching what was typed: names, other names, search-only names, codes, identifiers, definitions and usage rules, a typo in a name allowed |
| `get_term` | One entity as its page on the website has it, the names of what it refers to, and the tables, columns and codes that hold it |
| `traverse` | What an entity is connected to, up to three steps out: broader, narrower, related, classes, superclasses, domains, ranges and more |
| `list_groups` | The [groups of terms](../guides/stewards/groups.md): what each is for, whether its order matters, how many members it has |
| `get_group` | One group's members, with their names and status, in the group's order when it has one: the choices a system offers, the steps of a process |
| `get_context_pack` | A module's context pack: what the assistant reads before it writes about the domain: see [Context packs](#context-packs) |
| `validate_sparql` | Whether a query parses, whether every IRI of the vocabulary in it exists and is still in use, and whether its properties are used with the classes their domains and ranges allow |
| `explain` | What a word that vocabularies are made with means, such as *broader term*, *domain* or *disjoint*, or what a rule of `termloom check` checks: termloom's own short text, the formal names, and the address of the full explanation |
| `list_tables` | The tables of the data sources, with what a row of each is |
| `get_table` | One table: each column's type, role, meaning, codes and what each code means, unit, what it joins, and the relationship a join stands for, with how many each side has |
| `search_articles` | With [articles](../guides/stewards/articles.md): those matching some words, or about a term; titles and summaries, not the text |
| `get_article` | One article's text, as Markdown an assistant can read, with the terms it is about: see [Articles](#articles) |
| `search_sources` | With [sources](../guides/stewards/sources.md): those matching some words, with how many terms and articles rest on each |
| `get_source` | One source, with every term and article that rests on it and the place in the source |
| `propose_change` | Only with `--allow-proposals`: a change to a term, or a new term, committed on a branch of its own: see [Let an assistant propose changes](../guides/engineers/agents-changes.md) |
| `report_feedback` | Only with `--usage-log`: what the vocabulary lacked or got wrong, kept for its stewards: see [Learn what is missing](../guides/engineers/agents.md#learn-what-is-missing) |

The answers are the website's: `get_term` gives what the entity's `<page>.json` has, and every name is the
one its page shows. So an assistant and a person reading the website see the same vocabulary.

## Context packs

A context pack is a module's approved vocabulary, compact enough for an assistant to keep in mind: the
questions the module answers (with how else people ask them, the [first questions](../guides/engineers/competency-questions.md#how-else-people-ask-it)
on top), and each term, class and property in one line: its name, its identifier, its definition, its
other names, what it is a kind of, the class that models a term, a class's rules and keys, a property's
domain and range. The code lists close it. A pack keeps to a size, 8,000 bytes unless `site.pack_size`
says otherwise, or the assistant asks with `max_chars`.

A module too big for one pack comes in parts. The first has its questions, its code lists and the
properties that belong to no class, and lists the other parts; each other part is a branch of a tree: a
top term with the terms below it, or a top class with the classes below it and their properties. A branch
too big for one part keeps its top and what is right below it, and lists its deeper branches, each a part
of its own. Ask for one with `part`:

```text
get_context_pack(module="shipping")                              # the first, with the list of parts
get_context_pack(module="shipping", part="shipping--terms--shipment")
```

The website has the same packs, as `packs/<module>.md` and `packs/<module>.json` (and one file per part),
and `llms.txt` links to them. Pack and part are made from the same files the same way, so a pack from the
server and the one on the website are the same, byte for byte. Drafts are left out unless the assistant
asks with `include_drafts`, and then each is marked *(draft)*.

## Articles

[Articles](../guides/stewards/articles.md) explain terms at more length than a definition can. An assistant gets
their text only when it asks for one, so a long article never fills its context unasked:

- `get_term` names a term's articles: its main article (id, title, summary), the others about it, and how
  many more mention it. Never their text.
- `search_articles` finds articles by words (titles, headings, other names, summaries and text) or by the
  term they are about, and gives each one's id, title, summary and terms.
- `get_article` gives one article's text. Links to terms read *Euro pallet (acme:euro-pallet)*, pictures
  as what they show, formulas stay LaTeX and diagrams Mermaid source. An article over 40,000 characters is
  cut at a heading and marked `truncated` (ask with `max_chars` for more, up to 200,000).
- A context pack gives a term with a main article one more sentence: *Article: Euro pallets in practice
  (get_article shipping/euro-pallet, or https://…/a/shipping/euro-pallet.md)*.

The server says what articles are: *Articles explain terms; where an article and a definition or usage
rule differ, the definition and usage rule hold.* An article that may be out of date, because a term it is
about changed since it was last checked, comes with `stale`, which says what changed and when, and with
`changes`: the texts of those terms before and after. So the assistant can use the new definition where the
article still follows the old one, and say so. Articles about a draft term are served only when asked for with `include_drafts`,
those about a deprecated term with a notice; an article with text that reads like an instruction to an
assistant (`article-instructions`) is never served.

You can also ask an assistant to check an article: *Does the article about Euro pallets agree with our
definitions?* With `definitions: true`, `get_article` adds the definition and usage rules of every term in the
article. termloom gives the texts and doesn't judge them: the comparing is done by the assistant and the model
that you chose.

## Does a warning about old articles help?

We measured it with 16 questions about outdated articles, 144 answers of Haiku 5.5. The model never followed the outdated text, also when it
wasn't told that anything had changed: it looked up the definition itself. So for right answers the warning and the texts made no difference
here. They did for what the person is told: without a warning, 1 of 36 answers said that the definition had changed since the article was
written; with it, all 36. The questions were easy and the articles short, so this says little about harder ones. The questions, the numbers
and what went wrong are in [`bench/`](https://github.com/mluttikh/termloom/tree/main/bench).

## Data

With a data source's manifest pinned (see [Data that uses the vocabulary](../guides/engineers/data.md)), the assistant can read
what a table holds before it writes SQL: `get_table mart.fct_shipment` says what a row is, which columns
are measures and in which unit, what not to sum them over, what they join, and for a coded column what each
code means in the vocabulary. `get_term` of a term lists the tables, columns and codes that use it. A
source published as `counts` or `impact-only` is still served in full here: the server runs only on
computers that have the project.

## How fast

At 20,000 terms, 8,000 classes and 3,000 properties, a search answers in under 100 ms and a term or a
traversal in a few. Reading such a project takes some seconds; the server starts reading as soon as the
assistant connects, so the first question rarely waits for it.
