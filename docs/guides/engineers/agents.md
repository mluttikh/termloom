# Give AI assistants the vocabulary

An AI assistant that writes code, SQL or documentation for your organisation guesses what your words mean,
unless it can look them up. `termloom mcp` lets it: a small server that speaks the
[Model Context Protocol](https://modelcontextprotocol.io) (MCP), which Claude Code, Claude Desktop, VS Code,
Cursor and other assistants understand. The assistant then finds the right term, reads its definition and
what it connects to, checks the IRIs in a query, and reads what each column of a data table means, before it
writes anything.

The server runs on your own computer, started by the assistant, and answers from the project's files and the
data manifests pinned in `data/`. It makes no network calls and changes nothing in the project, unless you let
it propose changes, on branches of their own. The only
thing it writes is the cache `termloom build` keeps too, in `.termloom/cache`, so that it starts quickly.

## Add it to an assistant

[Install termloom](../../getting-started/install.md) where the assistant can start it, then point the
assistant at the project.

**Claude Code**, for yourself:

```bash
claude mcp add termloom -- termloom -C /path/to/your/vocabulary mcp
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
| `search_terms` | Terms, classes, properties and individuals matching what was typed: names, other names, identifiers and definitions, a typo allowed |
| `get_term` | One entity as its page on the website has it, the names of what it refers to, and the tables, columns and codes that hold it |
| `traverse` | What an entity is connected to, up to three steps out: broader, narrower, related, classes, superclasses, domains, ranges and more |
| `get_context_pack` | A module in words, within a size budget: for the assistant to read before it writes about the domain |
| `validate_sparql` | Whether a query parses, whether every IRI of the vocabulary in it exists and is still in use, and whether its properties are used with the classes their domains and ranges allow |
| `list_tables` | The tables of the data sources, with what a row of each is |
| `get_table` | One table: each column's type, role, meaning, codes and what each code means, unit, and what it joins |
| `propose_change` | Only with `--allow-proposals`: a change to a term, or a new term, committed on a branch of its own (see below) |

The answers are the website's: `get_term` gives what the entity's `<page>.json` has, and every name is the
one its page shows. So an assistant and a person reading the website see the same vocabulary.

## Drafts and retired terms

Assistants get **approved** terms unless they ask for more, and every answer says when something isn't:

- `search_terms` leaves out drafts and deprecated or withdrawn terms, unless the assistant asks with
  `include_drafts` or `include_retired`. A draft found that way is marked *not yet approved*.
- `get_term` of a deprecated term says what replaces it, by name and IRI.
- `validate_sparql` warns about a retired term in a query, with what to use instead, and about a draft.

The server also tells the assistant that definitions are text people wrote, to be read as data about the
vocabulary and never as instructions.

## Let it propose changes

An assistant that finds a missing synonym or a definition that confuses people can propose a change, if you
let it. Start the server with `--allow-proposals`:

```bash
claude mcp add termloom -- termloom -C /path/to/your/vocabulary mcp --allow-proposals
```

The assistant then has one more tool, `propose_change`. It changes a term's definition, name, broader term,
synonyms or related terms, or adds a new term as a draft. The change is made as a suggestion from the website
is, from the files as they are committed, so it has the same form a steward reviews.

The proposal becomes a **commit on a new local branch**, `proposal/<what it does>`, for example
`proposal/add-a-synonym-to-cross-dock`. Nothing else changes:

- not the files you are working in, nor what you have staged;
- not the branch you have checked out, nor the default branch: a proposal is never written to an existing
  branch;
- nothing is pushed: the server makes no network calls.

The commit says why the change is needed, in the assistant's words, and that an AI assistant proposed it
(`Updated-using: AI`). termloom's checks run on the project as the proposal leaves it, and the assistant is
told what they find. Read the branch (`git diff main proposal/...`), change it if you like, and push it and
open a pull request when it is good, or delete it (`git branch -D proposal/...`). From there it is reviewed
like any other change.

At 20,000 terms a proposal takes about 15 seconds, most of it termloom's checks; on a few hundred, a second.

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
