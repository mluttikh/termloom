## What and why



## Checklist

- [ ] Tests added or updated (`uv run pytest`)
- [ ] Docs updated: the pages this affects, and the [changelog](../docs/changelog.md) if people will notice
- [ ] Reference pages regenerated if commands, settings, rules, workflows or labels changed (`uv run python scripts/docs.py`)

### If it changes what people see

- [ ] One primary button per view; the rest secondary or quiet (`.ghost`, the editor's `.link`)
- [ ] Only the [components](../docs/contributing/design.md#components): no button, input, badge or chip with a look of its own
- [ ] Colours, sizes, radii and shadows from the tokens (`tests/test_tokens.py`), never written out
- [ ] Words from the [voice chart and word list](../docs/contributing/design.md#voice), in sentence case
- [ ] Each fact said once on a screen; a state shown where it applies, not in three places
- [ ] Light and dark both checked (`scripts/screens.py --check` does both)
- [ ] The website works at 360px wide; the editor in a 1000px window
- [ ] Every action works from the keyboard, with a visible focus ring; Esc closes what opened
- [ ] Every control has a name people can read or hear (a label or `aria-label`); no icon without words
- [ ] A problem is said beside the field, with how to fix it
- [ ] It uses one of the [fixed places](../docs/contributing/design.md#where-things-go), named here; no new top-level button, sidebar entry or Workspace card
- [ ] Screenshots made again if a screen changed (`scripts/screens.py`), and the guides say what changed
