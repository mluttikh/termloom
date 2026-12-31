# Tidy hand-written files

*For those who write Turtle by hand, at the command line.*

If you write Turtle by hand, you may have files with several terms in them, or terms in files named
after something else. That works (see [File structure](../../concepts/file-structure.md)).
When you want termloom's standard structure, one file per term, `termloom check --only tidy --fix` makes it for you.

## See what would change

```bash
termloom check --only tidy --fix --dry-run
```

```text
Would add vocab/beans/dark-roast.ttl
Would add vocab/beans/light-roast.ttl
Would remove vocab/beans/roasts.ttl (its statements moved to other files)
```

## Tidy

```bash
termloom check --only tidy --fix
termloom check
git status          # the moves, new files and removals are staged, new files and removals
```

Commit the result and open a pull request as usual. The change summary on the pull request shows no
changed terms, because only the files changed; the exception is narrower links, which show up as
broader links added to the narrower terms (see below).

## What it does

- **Every term goes to its own file**, `<module>/<id>.ttl` (following the module's
  [layout](large-modules.md)), with its blank nodes. Its module is its `skos:inScheme`.
- **Every module's scheme goes to `<module>/_scheme.ttl`**, including statements about it found in
  other files.
- **A term described in several files** is brought together in its own file.
- **History is kept where possible:** a file whose content all goes to one new place is moved with
  `git mv`. A file with several terms is split; Git can't follow history through a split, so the new
  files start their history here. A file named after one of its terms keeps that term (and its history).
- **Only the place changes, not the content**, except for sources that a file describes (see
  [below](#take-over-an-exported-vocabulary)) and, from the
  [standard](../../concepts/file-structure.md): `skos:narrower` and `skos:hasTopConcept` are stored as
  `skos:broader` and `skos:topConceptOf` on the term.
- **Only files whose statements change are written.** It doesn't reformat other files; that is
  `termloom check --fix`.

Classes and properties go to `<module>/_ontology/<Id>.ttl` by their `rdfs:isDefinedBy`, with their
rules, and axioms about several classes to the module's `_ontology.ttl` (see
[Classes and properties](../../concepts/file-structure.md#classes-and-properties)).

What it leaves where it is, and lists under *Left where they are*: anything that isn't a term, class,
property or module; terms without a module or in two modules; classes and properties without a module
or outside the ontology's namespace; terms whose identifier isn't under the project's `base_iri`; and
an `owl:Ontology` header, which termloom makes from `ontology.yaml` instead.

It changes nothing at all, and says why, when a file can't be read, when a blank node is shared by
terms that belong in different files, or when two terms would get files whose names differ only in
upper/lower case.

## Take over an exported vocabulary

Do you have only the file that termloom exported, such as a download from a website or the result of `termloom convert to protege`? It is enough to go on with.
Make a project with the same `base_iri` and modules, put the file in a module's folder, and run `termloom check --only tidy --fix`:

- every term, class and property gets its own file, as above
- **every source that the file describes gets a file too**, `sources/<name>.md`, and the terms name it as you do: with its place, and *quoted* or not

A few things are not as they were:

- A source that has an address of its own can get another short name, because the file names it by that address.
- Of an internal source only what others may see comes back, and a restricted one is only the words *A restricted source*.
- Sources that only an article uses aren't in the file, and neither are the articles.
- The `owl:Ontology` header stays behind in the file you put there. Delete that file when nothing else is in it: termloom makes the header itself.

It also works with a vocabulary that another tool made, if it describes its sources with Dublin Core: with a `dcterms:title`, and as a
`dcterms:BibliographicResource` or with a `dcterms:bibliographicCitation`. It says which facts a source file has no field for. Look with
`--dry-run` first, and read the new files before others see them. With `--module`, sources stay as they are.

## One module at a time

```bash
termloom check --only tidy --module beans --fix --dry-run
```

## Keep it tidy

To make the standard structure a rule for your project, add a step to
`.github/workflows/ontology-checks.yml`:

```yaml
      - name: Check the file structure
        run: termloom check --only tidy
```

It fails when a term has no file of its own. Leave it out if your team prefers to
write files its own way.
