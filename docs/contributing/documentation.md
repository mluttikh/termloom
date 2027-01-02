---
search:
  exclude: true
---

# The documentation

How the pages of this website are made, and how to write one.

The site is built with [Zensical](https://zensical.org/) from `docs/`, configured in `zensical.toml`.

```bash
uv run --group docs zensical serve            # http://localhost:8000, reloads on changes
uv run --group docs zensical build --strict   # as CI does: warnings fail the build
```

People install the last release, so the website's normal address is about that one, from its version tag. The pages of `main` are below
[`/next/`](https://mluttikh.github.io/termloom/next/), with a line at the top that says so. `scripts/docs_site.py` puts the two together, after every merge and after
every release. (This starts with 0.26.0. Until then, the normal address follows `main`.) Must a correction not wait for the next release? Make it on `main`,
and also on a branch `docs-0.26.0` that starts at the tag. Then start the workflow **Docs** by hand.

A guide is about one task. Put it in `zensical.toml` and in `docs/guides/index.md`, in the group of that task and not of a role, and begin
it with a line in italics that says who it is for and where they do it; `tests/test_docs.py` checks this. It also fails when a guide has more than
1,500 words: split it, or move what people only look up to the reference. When a page or a heading moves, add its old address to `redirect_maps` at the end of `zensical.toml`. The changelog and the pages about
contributing stay out of the search (`search: exclude` at their top).

The pages in `docs/reference/` (except `index.md`) are **generated** from the code: the command
parser's help texts, `SETTINGS` in `config.py`, `RULES` in `validate.py`, the workflow and issue form
templates, and the labels. Don't edit them; change the source and run:

```bash
uv run python scripts/docs.py
```

The tests fail when a generated page is out of date, when `check` can report a rule that `RULES`
doesn't describe, or when `ontology.yaml` has a setting `SETTINGS` doesn't describe.

Commands in the tutorial marked `<!-- test -->` run in the tests too (`<!-- test: fails -->` must fail),
so keep their output in the page in step.

*Terms and data together* needs varda too, so its test is skipped where varda isn't installed. The workflow *Shared
tutorial* runs it with the newest varda, once a week and when the page changes. On your computer:

```bash
uv pip install "varda @ git+https://github.com/mluttikh/varda"
uv run --no-sync pytest tests/test_shared_tutorial.py
```

While a page needs a version that isn't released yet, it installs termloom from GitHub, under a mark such as
`<!-- until 0.26.0 -->`. A test fails when that version is there and the mark is too.

## Screenshots

The pictures in the guides (`docs/assets/screens/`) are made by a script, from the demo project, so
they show what the current version looks like:

```bash
uv run --group screens python scripts/screens.py              # the pictures, then the check below
uv run --group screens python scripts/screens.py --only board  # one picture
```

Each picture has numbered marks; what they point at is listed in `SHOTS` in `scripts/screens.py`, and
the page under the picture says what each number is. When a screen changes so that a mark points at
nothing, the script stops and says which; update `SHOTS` and the words under the picture together.
It uses Google Chrome when installed, otherwise run `uv run --group screens playwright install
chromium` once. Run it before a release and commit the pictures that changed.

`scripts/github_check.py` goes through the editor on GitHub in a browser: a contributor signs in, edits and
submits; a steward finds the proposal in the Inbox and approves it. GitHub is the tests' `FakeGitHub`, so it
needs no account. CI runs it on every push; `--shots <folder>` keeps a picture of each step.

The same script, with `--check`, opens the website's and the editor's main pages (and the editor's
*+ New term* panel and ⌘K palette) for the demo and for a copy with a module of 5,000 terms, in a
laptop-sized window and, for the website, a 360px phone, in the light and the dark theme. It fails when
text is wider than its box, such as a count running into the words beside it or a line in a Connections
picture, when that picture's text is under 11 pixels or its zoom loses the selected box, when a page is wider
than the window, or when text is too faint on what is behind it (WCAG 2: 4.5:1, 3:1 for large text),
as the browser draws it, so colours set by scripts count too. `tests/test_contrast.py` checks the
stylesheets' colour pairs without a browser.

CI runs the whole script on every push (the `screens` job, on Linux with Playwright's Chromium), with
`--out` so the docs' pictures are left alone: a mark that points at nothing, overflow or faint text
fails the build. Its pictures are kept as the run's `screens` download, to look at a change before it is
merged. The committed pictures are still made on a Mac: run the script when a screen changes and commit
the ones that changed.
