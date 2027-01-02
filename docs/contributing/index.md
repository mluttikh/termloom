---
search:
  exclude: true
---

# Contributing

termloom is developed at <https://github.com/mluttikh/termloom>. Issues and pull requests are welcome.
Why termloom is built the way it is, is in [Decisions](decisions.md).

## Set up

```bash
git clone https://github.com/mluttikh/termloom && cd termloom
uv sync
uv run pytest -n auto -m "not speed"                                # also runs the editor's JavaScript tests
uv run pytest -m speed                                              # time budgets, by itself
uv run ruff check src tests scripts                                 # mistakes and outdated Python (--fix mends most)
uv run ty check                                                     # types
npx --yes oxlint@1.99.0 -c .oxlintrc.json src/termloom/editor       # the same for the editor's JavaScript (needs Node.js)
uv run python scripts/js_types.py                                   # types in the editor's JavaScript (needs Node.js)
(cd src/termloom/templates/project/feedback-bot && node --test)     # the feedback bot
```

## Where to read on

| You want to | Read |
| --- | --- |
| Change these pages | [The documentation](documentation.md) |
| Change how something looks, or a text on the screen | [How termloom looks and speaks](design.md) |
| Change what termloom does | [How the code is put together](code.md), and for a screen or a page [The editor and the pages](editor.md) |
| Know why it is built this way | [Decisions](decisions.md) |
| Try a change with people | [Usability tests](usability-tests.md) |
| Bring out a version | [Releasing termloom](releasing.md) |

## Style

- Write for the reader's role and task. Domain experts never need to see Turtle or Git.
- Plain words and short sentences; say what to do, not only what is wrong.
- [Diátaxis](https://diataxis.fr/): a tutorial teaches, a guide does one task, a concept explains, the
  reference describes. Don't mix them on one page; link instead.
- Changes to the website or the editor get a [usability test](usability-tests.md) with five new people.
- A change that people notice comes with a line in the [changelog](../changelog.md) and an update to the
  pages it affects.
