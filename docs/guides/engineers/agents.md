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
it [propose changes](agents-changes.md), on branches of their own. The only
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
    "termloom": {"command": "termloom", "args": ["-C", "/path/to/your/vocabulary", "ai", "serve"]}
  }
}
```

**Other assistants** take the same two things: the command `termloom` and the arguments
`-C /path/to/your/vocabulary ai serve`. Look for *MCP servers* in their settings.

The path is the folder with `ontology.yaml`, usually a clone of the vocabulary's repository. Pull it now and
then: the server notices changed files and answers from them at the next question.

## What the assistant can do then

Ask it something about your domain, such as *What is the difference between a delivery and a dispatch?* It can:

- **look terms up**, with what they are connected to, the [groups](../stewards/groups.md) they are in and how your organisation uses them
- **read a [context pack](../../reference/ai-server.md#context-packs)** before it writes: a module's approved vocabulary, in a size that it can keep in mind
- **check a query**: whether each IRI in it exists, and whether its properties fit the classes
- **read what a table holds**, when a [data source](data.md) is pinned: what a row is, the unit of a column, what each code means, what not to sum
- **read [articles](../stewards/articles.md) and [sources](../stewards/sources.md)**, when it asks for one
- **explain** a word such as *broader term* or *domain*, or a rule of `termloom check`

[What AI assistants get](../../reference/ai-server.md) lists every tool with its answer.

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
