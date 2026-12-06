# Previews

Every pull request gets its own copy of the website, with the proposed change in it, at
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
