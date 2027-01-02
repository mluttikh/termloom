# One term per file

A termloom project stores every term in its own small Turtle file: `vocab/<module>/<id>.ttl`. A
vocabulary of 2,000 terms is 2,000 files.

## Why

- **A change is small.** Changing a definition touches one file of a dozen lines. The pull request shows
  exactly that, and two people editing different terms never touch the same file, so they don't get
  merge conflicts.
- **History per term.** GitHub shows each file's history, so every term's page links to who changed
  what, when, and in which pull request.
- **Review fits people.** A reviewer sees "Green bean: definition changed", not a diff in a 5,000-line
  file. The checks summarise changes [by term name](../reference/commands.md#diff).
- **Tools can work on one term.** The website's editor loads and saves one file at a time, through
  GitHub's API, without downloading the whole vocabulary.

This is termloom's standard [file structure](file-structure.md). Files written by hand with several
terms in them work too; `termloom check --only tidy --fix` moves their terms into files of their own when you want.

The cost: many files, and tools such as Protégé expect one. `termloom convert to protege` and `convert from` bridge that;
see [Work in Protégé](../guides/engineers/protege.md). The website offers the whole vocabulary as one
download.

## Identifiers are permanent from the first release

A term's identifier is the project's `base_iri` plus its id: `https://data.example.com/def/green-bean`.
Others link to it, so from the first release on it stays the same, even when the term is renamed; the old name becomes another name of it.
Before the first release nobody else uses it, so until then [an identifier](../guides/editor/retire-a-term.md#change-an-identifier) and
[the address they all start with](../guides/stewards/publishing.md#change-the-web-address) can change without leaving anything behind.
The file name is the id, so renaming a term doesn't move its file.

Ids that differ only in upper and lower case (`Pallet` and `pallet`) are refused: on Windows and macOS
they would be the same file.

## Only broader links are stored

SKOS has both `skos:broader` and its inverse `skos:narrower`. termloom stores only `broader`, on the
narrower term. Narrower links, and which terms are at the top, are worked out when the website and the
downloads are built. So moving a term in the hierarchy changes one file, and the two directions can
never disagree.

## The same bytes every time

`termloom check --fix` writes every file in one fixed form: the same statements, in the same order, with the
same layout. The website's editor has its own Turtle writer that produces exactly the same bytes, and
the tests check that on every file. Whatever tool someone used, a change shows only what really
changed. The pull-request checks fail on files that aren't formatted.

Because files are rewritten from their content, `#` comments are not kept. Use `skos:editorialNote`
or `rdfs:comment`.

## Large modules

GitHub shows at most 1,000 files in a folder. Modules that grow past about 800 terms can switch to
sub-folders by first letter (`vocab/<module>/g/green-bean.ttl`) without changing any identifier. See
[Grow a large module](../guides/engineers/large-modules.md).
