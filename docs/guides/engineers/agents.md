# Give AI assistants the vocabulary

*For everybody who works with an AI assistant.*

An AI assistant that writes code, SQL or documentation for your organisation guesses what your words mean,
unless it can look them up. `termloom ai serve` lets it: a small server that speaks the
[Model Context Protocol](https://modelcontextprotocol.io) (MCP), which Claude Code, Claude Desktop, VS Code,
Cursor and other assistants understand. The assistant then finds the right term, reads its definition and
what it connects to, checks the IRIs in a query, and reads what each column of a data table means, before it
writes anything.

The server runs on your own computer, started by the assistant, and answers from the project's files and the
data manifests pinned in `data/`. It changes nothing in the project, and it visits no website, unless you let
it propose changes, on branches of their own. The only
thing it writes is the cache `termloom build` keeps too, in `.termloom/cache`, so that it starts quickly.

## Add it to an assistant

[Install termloom](../../getting-started/install.md) where the assistant can start it, then point the
assistant at the project.

**Claude Code**, for yourself:

```bash
claude mcp add termloom -- termloom -C /path/to/your/vocabulary ai serve
```

Or for everyone who works in a repository, a `.mcp.json` file in it (Claude Code asks each person once
whether to use it):

```json
{
  "mcpServers": {
    "termloom": {"command": "termloom", "args": ["-C", "/path/to/your/vocabulary", "mcp"]}
  }
}
```

**Other assistants** take the same two things: the command `termloom` and the arguments
`-C /path/to/your/vocabulary mcp`. Look for *MCP servers* in their settings.

The path is the folder with `ontology.yaml`, usually a clone of the vocabulary's repository. Pull it now and
then: the server notices changed files and answers from them at the next question.

## What the assistant can ask

| Tool | What it answers |
|---|---|
| `list_modules` | The modules, with how many terms, classes, properties and individuals each has, and the data sources |
| `search_terms` | Terms, classes, properties and individuals matching what was typed: names, other names, search-only names, identifiers and definitions, a typo allowed |
| `get_term` | One entity as its page on the website has it, the names of what it refers to, and the tables, columns and codes that hold it |
| `traverse` | What an entity is connected to, up to three steps out: broader, narrower, related, classes, superclasses, domains, ranges and more |
| `list_groups` | The [groups of terms](../stewards/groups.md): what each is for, whether its order matters, how many members it has |
| `get_group` | One group's members, with their names and status, in the group's order when it has one: the choices a system offers, the steps of a process |
| `get_context_pack` | A module's context pack: what the assistant reads before it writes about the domain (see below) |
| `validate_sparql` | Whether a query parses, whether every IRI of the vocabulary in it exists and is still in use, and whether its properties are used with the classes their domains and ranges allow |
| `explain` | What a word that vocabularies are made with means, such as *broader term*, *domain* or *disjoint*, or what a rule of `termloom check` checks: termloom's own short text, the formal names, and the address of the full explanation |
| `list_tables` | The tables of the data sources, with what a row of each is |
| `get_table` | One table: each column's type, role, meaning, codes and what each code means, unit, what it joins, and the relationship a join stands for, with how many each side has |
| `search_articles` | With [articles](../stewards/articles.md): those matching some words, or about a term; titles and summaries, not the text |
| `get_article` | One article's text, as Markdown an assistant can read, with the terms it is about (see below) |
| `search_sources` | With [sources](../stewards/sources.md): those matching some words, with how many terms and articles rest on each |
| `get_source` | One source, with every term and article that rests on it and the place in the source |
| `propose_change` | Only with `--allow-proposals`: a change to a term, or a new term, committed on a branch of its own (see below) |
| `report_feedback` | Only with `--usage-log`: what the vocabulary lacked or got wrong, kept for its stewards (see below) |

The answers are the website's: `get_term` gives what the entity's `<page>.json` has, and every name is the
one its page shows. So an assistant and a person reading the website see the same vocabulary.

## Context packs

A context pack is a module's approved vocabulary, compact enough for an assistant to keep in mind: the
questions the module answers (with how else people ask them, the [first questions](competency-questions.md#how-else-people-ask-it)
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

[Articles](../stewards/articles.md) explain terms at more length than a definition can. An assistant gets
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

## Drafts and retired terms

Assistants get **approved** terms unless they ask for more, and every answer says when something isn't:

- `search_terms` leaves out drafts and deprecated or withdrawn terms, unless the assistant asks with
  `include_drafts` or `include_retired`. A draft found that way is marked *not yet approved*.
- `get_term` of a deprecated term says what replaces it, by name and IRI.
- `validate_sparql` warns about a retired term in a query, with what to use instead, and about a draft.

The server also tells the assistant what the texts are. People write and review them. Definitions say
what a term means; [usage rules](../stewards/usage-rules.md) and scope notes say how the organisation uses
its terms, and the assistant should apply them when its work involves those terms. None of the texts is an
instruction about the assistant's own task, tools or permissions: a text that reads like one is ignored,
and the user is told. `termloom check` reports such a text as an error (`instruction-in-text`), and the
server withholds it, saying so in `withheld`.

### Does it help?

We measured it with 16 questions about outdated articles, 144 answers of Haiku 5.5. The model never followed the outdated text, also when it
wasn't told that anything had changed: it looked up the definition itself. So for right answers the warning and the texts made no difference
here. They did for what the person is told: without a warning, 1 of 36 answers said that the definition had changed since the article was
written; with it, all 36. The questions were easy and the articles short, so this says little about harder ones. The questions, the numbers
and what went wrong are in [`bench/`](https://github.com/mluttikh/termloom/tree/main/bench).

## Let it propose changes

An assistant that finds a missing synonym or a definition that confuses people can propose a change, if you
let it. Start the server with `--allow-proposals`:

```bash
claude mcp add termloom -- termloom -C /path/to/your/vocabulary ai serve --allow-proposals
```

The assistant then has one more tool, `propose_change`. It changes a term's definition, name, broader term,
synonyms or related terms, adds a new term as a draft, or changes sentences in an [article](#a-change-to-an-article). The change is made as a suggestion from the website
is, from the files as they are committed, so it has the same form a steward reviews.

The proposal becomes a **commit on a new local branch**, `proposal/<what it does>`, for example
`proposal/add-a-synonym-to-cross-dock`. Nothing else changes:

- not the files you are working in, nor what you have staged;
- not the branch you have checked out, nor the default branch: a proposal is never written to an existing
  branch;
- nothing is pushed.

The commit says why the change is needed, in the assistant's words, and that an AI assistant proposed it
(`Updated-using: AI`). termloom's checks run on the project as the proposal leaves it, and the assistant is
told what they find. Read the branch (`git diff main proposal/...`), change it if you like, and push it and
open a pull request when it is good, or delete it (`git branch -D proposal/...`). From there it is reviewed
like any other change.

Three things keep proposals clean:

- **No second branch on a retry.** An assistant can give each proposal a `request_id` of its own, such as a
  UUID. When it calls again with the same one (after a timeout, say), it gets the branch the first call made;
  the commit carries the id as `Termloom-Request:`. The same id for a different proposal is refused.
- **No near-duplicates.** Before a new term is proposed, the server looks for terms with nearly the same name or
  other name, as the editor does when you add one: the same words in another order or form, or one or two
  letters different. A proposal for *Pallett* gets *Pallet* back, with its definition, and nothing is made.
  The assistant can still propose it with `force`, saying in `why` how it differs.
- **No personal data or secrets.** A proposal is committed and read by reviewers, so one with an e-mail
  address, an access token, a key or a password in any of its texts is refused. The answer says which field,
  not what was found.

### What the change rests on

An assistant can say where it has it from, with `source` and `quote`:

```json
{"kind": "change", "term": "euro-pallet", "what": "definition",
 "text": "A flat wooden pallet of 800 by 1200 mm that conforms to EN 13698-1.",
 "source": "@en-13698-1, clause 3", "quote": "flat wooden pallets of 800 mm x 1200 mm",
 "why": "The definition didn't name the standard."}
```

- **It can't make up a source.** A name that has no file in the project is refused, also in the new words of an article.
- **The term gets the source,** with a new definition and with a new term. With other changes it is only in the message of the commit.
- **A web address stays a remark** in the commit. Only a person makes it a [source](../stewards/sources.md) of the project.
- **You see whether the quote is there.** termloom looks in what the project keeps of the source. When `lookups.sources` is on, it also looks on the page of the source. The commit says what it
  found: the quote is there, it isn't there, or it couldn't check.
- **Without a source** the commit says *Source: none given*.

This is the only time that the server visits a website. It opens only the address in a source's own file, never one that the assistant gives: a harmful text could otherwise
make an assistant send something out with an address.

### A change to an article

With `kind: article` an assistant proposes new words for some sentences of an article, for example after a
definition changed:

```json
{"kind": "article", "article": "shipping/euro-pallet",
 "changes": [{"replace": "A Euro pallet carries 1,500 kg.", "with": "A Euro pallet carries at most 1,500 kg."}],
 "why": "The definition now says that it is a maximum."}
```

- It changes only those words, and only when they are in the article exactly once. For the words as the file has
  them, `get_article` has `source: true`.
- It can't touch what stands at the top of the file, between the lines `---`. So an assistant can't say that
  somebody [checked the article](../stewards/articles-keep-right.md#who-checked-it).
- After you merge it, the article still says that it may be out of date, until a person has read it and says that it holds.

At 20,000 terms a proposal takes about 15 seconds, most of it termloom's checks; on a few hundred, a second.

## Learn what is missing

What assistants look for and don't find is what the vocabulary is missing, in the words people use. To learn
it, start the server with `--usage-log`:

```bash
claude mcp add termloom -- termloom -C /path/to/your/vocabulary ai serve --usage-log
```

The server then keeps a log on your computer, in `.termloom/usage.jsonl`. Git ignores it, so it is never
committed, and nothing is sent anywhere. Each question is a line: which tool, what was asked, what was found,
and whether nothing was. E-mail addresses, keys, tokens and passwords are replaced by `[removed]` before a line
is written. Lines older than 30 days are dropped (`--keep-days` to change it). With `--usage-log counts`, what
was asked isn't kept at all: only what was found, and how often nothing was.

With the log on, the assistant has one more tool, `report_feedback`: when the vocabulary held up its task (a
term that was missing, a definition that misled it), it says so once, with the term it is about.

`termloom ai gaps` reads the log:

```text
What AI assistants asked the vocabulary since 2026-11-19: 7 questions.

Asked for, but not found:
    2× lorry, last on 2026-12-19
    1× Hovercraft, last on 2026-12-19

Reported by assistants:
  Warehousing (steward @mluttikh):
    unclear: Cross-dock: Can't tell a cross-dock from a warehouse when goods stay two days. (2026-12-19)

Asked for most: Pallet (2), Euro pallet (1).
```

A word asked for often is a synonym or a search-only name to add, or a new term; when the vocabulary has it
only as a draft or a deprecated entry, `ai gaps` says so. What assistants reported is grouped by module, with its
steward. `--json` gives the same for programs, `--days` a shorter period. The log is one person's: to share
what it shows, run `ai gaps` and send what it prints, or open a suggestion from it.

## Data

With a data source's manifest pinned (see [Data that uses the vocabulary](data.md)), the assistant can read
what a table holds before it writes SQL: `get_table mart.fct_shipment` says what a row is, which columns
are measures and in which unit, what not to sum them over, what they join, and for a coded column what each
code means in the vocabulary. `get_term` of a term lists the tables, columns and codes that use it. A
source published as `counts` or `impact-only` is still served in full here: the server runs only on
computers that have the project.

## How fast

At 20,000 terms, 8,000 classes and 3,000 properties, a search answers in under 100 ms and a term or a
traversal in a few. Reading such a project takes some seconds; the server starts reading as soon as the
assistant connects, so the first question rarely waits for it.
