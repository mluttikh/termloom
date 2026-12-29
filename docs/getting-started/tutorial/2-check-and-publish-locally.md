# 2. Check it and see the website

## Check the vocabulary

<!-- test -->
```bash
termloom check
```

```text
WARNING  Roasted bean (rst:roasted-bean): has no definition yet.  [vocab/beans/roasted-bean.ttl]

0 error(s), 1 warning(s).

What each rule means, and how to fix it:
  shape  https://mluttikh.github.io/termloom/reference/validation-rules/#shape
```

We left out a definition on purpose. `check` runs the project's [rules](../../reference/validation-rules.md)
and says, in plain words, which term has which problem and in which file. A draft may still wait for its
definition, so this is a warning. An approved term without one is an error. On GitHub, every pull request
runs the same check, and an error blocks the change from being merged. `termloom validate` is the same
command under its first name, which you will see in the workflows.

Give the term a definition. `--overwrite` replaces the file:

<!-- test -->
```bash
termloom add --module beans --label "Roasted bean" --broader "Coffee bean" --overwrite \
    --definition "A coffee bean that has been heated until it turns brown and develops its flavour."
termloom check
```

```text
Validation passed. No problems found.
```

## Ask what to do next

`check` says what is wrong. `guide` says what would be useful to do next:

<!-- test -->
```bash
termloom guide
```

```text
Coffee beans: shared words
--------------------------
  ✓ 1. Purpose            in place     what it covers is written down
  ✓ 2. Words              in place     3 of 3 terms defined
  ✓ 3. Order              in place     3 of 3 terms in a tree, 0 with related terms
  0 of 3 terms approved

  Nothing to suggest now.
```

A vocabulary grows in steps: what it is for, the words, and their order. For three terms that is quickly done. In your
own project, start here when you don't know how to go on. See [From words to an ontology](../../concepts/pipeline.md).

## Keep the files tidy

<!-- test -->
```bash
termloom fmt
```

`fmt` writes every Turtle file in one fixed way: same content, same bytes. Whoever or whatever edited
a file (a text editor, Protégé, the website's editor), a change then shows up as the few lines that
really changed. `termloom fmt --check` only reports files that need it; the pull-request checks run
that.

## Look at the website

<!-- test -->
```bash
termloom build
```

```bash
termloom serve
```

`build` writes the website to `dist/site/`; `serve` builds it and opens it in your browser. You see the
module as a tree, a page per term with its definition, synonyms, broader and narrower terms, and
downloads of the whole vocabulary as Turtle, JSON-LD and CSV.

The feedback buttons on each term page don't work yet: they need a GitHub repository. That is next.

[Next: put it on GitHub →](3-github.md){ .md-button }
