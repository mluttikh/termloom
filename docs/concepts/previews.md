# Previews

Every pull request gets its own preview website, with the proposed change in it, at
`<website>/preview/pr-<number>/`. The **Preview** workflow builds it on every push to the pull request,
links it in a comment, and removes it when the pull request is closed.

## Why

Most people who should check a change won't read Turtle or a diff. A preview shows them the change the
way they will see it later, and lets them react the way they already know.

## What it shows

- A banner on every page: this is a preview of pull request N, not the official website.
- A **What changes** page, where the preview opens: new, changed and removed terms, with only the
  changed words marked.
- Badges in the tree and on term pages, and on a changed term the text before and after.
- The Connections picture on each page marks what the proposal adds (green), changes (amber) and
  removes (red, dashed), and the Map opens on *What changed*, with what it removes listed above it.
- Feedback buttons that lead to the pull request's discussion instead of a new issue, so comments land
  where the change is decided.

## Which pages it has

A preview has the pages the proposal may change: those of the terms, classes and properties it changes, of
what they mention, and the pages that show any of those. It also has everything that isn't about one
entity, such as the module pages, the search and the Map. Links to all other pages go to the website,
where they are the same, so you leave the preview there: go back to return to it.

So a preview stays small, also for a vocabulary of thousands of terms. It has every page when the proposal
changes something that every page may show, such as `ontology.yaml`, the SHACL rules, a review or
a data source, and when it goes to another branch than `github.branch`.

## How it is published

With `site.publishing: branch` (the default), the website lives on the `gh-pages` branch: the official
website at its root and each preview in `preview/pr-<number>/`. The workflows update that branch through
GitHub's API, with commits signed by GitHub, and never force-push.

Two cases get no preview (the checks and their comment still work):

- With `site.publishing: actions`, GitHub's own Pages deployment publishes the official website only.
  Organisations whose rules don't let workflows update any branch need this; see
  [Company GitHub](../guides/admins/company-github.md#branch-rules-rulesets).
- Pull requests from forks, because their workflows may not write to the repository.

## Building one yourself

```bash
termloom build --preview-base origin/main     # a preview of your changes since main
```

This one has every page. With `--preview-number`, as the workflow has it, it has only those the changes
affect; add `--full` for all of them.
