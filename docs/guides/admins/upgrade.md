# Upgrade a project

*For those who look after the repository, at the command line.*

termloom is in two places: on your own computer, and in the project's workflows on GitHub, which build the website and its
editor and check every pull request. A new version on your computer changes nothing on GitHub. `termloom upgrade` brings the
project along.

You can see which version built a website at the bottom of each page: *made with termloom 0.26.0*.

## Steps

1. Get the newest termloom, with what you installed it with:

    ```bash
    uv tool upgrade termloom          # or: pipx upgrade termloom, or: pip install --upgrade termloom
    ```

2. In the project's folder, on a new branch and with everything committed:

    ```bash
    git switch -c upgrade-termloom
    termloom upgrade
    ```

    It shows what it would change and asks before it changes anything. `termloom upgrade --dry-run` only shows it.

3. Do what it lists under *Left for you*, if anything. Then look at the result with `git diff`, commit it and open a pull
   request.
4. Read *Upgrading from* in the [changelog](../../changelog.md) for the versions you skip: it says what else changes for you.
5. Merge. The website is published again, now with the new version.

## What it changes

| Files | What happens |
| --- | --- |
| The workflows in `.github/workflows` | They install the new version, and get termloom's newest text. In a workflow of your own, only the version of termloom changes. |
| The issue forms, the pull request template, `AGENTS.md`, `CLAUDE.md`, `.gitignore`, `.pre-commit-config.yaml` | They get termloom's newest text. |
| The feedback bot | The same. [Deploy it](feedback-bot.md) again afterwards. |
| `.github/CODEOWNERS`, when `termloom github owners` wrote it | Made again from the stewards in `ontology.yaml`. |
| `ontology.yaml` and the saved views in `views/` | Only what termloom no longer has goes: the setting `site.network`, and a view of the Map becomes a list. |

It never touches `README.md`, your SHACL rules, terms, classes or articles, and it commits nothing.

**A file you changed stays as it is.** termloom knows the text that each version gave a file, so it can tell. It shows what is
new in its own version, for you to copy if you want it. **A file you deleted stays deleted**; a file that is new in termloom is
added.

## Commands with a new name

In version 0.25 the commands got other names, in groups: `termloom` alone lists them. The old names don't work any more.

If the project is on 0.24 or earlier and has workflows that you changed, upgrade in two steps. Version 0.25.1 still knows the old names: it puts the
new ones in your workflows, and says where you have to do it yourself. Commit the result, and go on with the steps above.

```bash
uvx termloom@0.25.1 upgrade
```

| Was | Is now |
| --- | --- |
| `add --label NAME` | `add term NAME` |
| `add-class` | `add class` |
| `add-individual` | `add individual` |
| `add-module` | `add module` |
| `add-property` | `add property` |
| `add-to-class` | `set` |
| `codeowners` | `github owners` |
| `comment` | `ci comment` |
| `export` | `convert to` |
| `export-sheet` | `sheet export` |
| `fmt` | `check --fix` |
| `fmt --check` | `check --only format` |
| `foundation` | `external foundation` |
| `gaps` | `ai gaps` |
| `import-csv` | `sheet import` |
| `import-sheet` | `sheet import` |
| `layout` | `set MODULE --layout` |
| `mcp` | `ai serve` |
| `merge` | `convert to protege` |
| `new-from-pattern` | `sheet fill` |
| `notify` | `ci notify` |
| `pages` | `ci pages` |
| `provenance` | `ai record` |
| `readiness --ai` | `guide --ai` |
| `reason` | `check --only reasoner` |
| `review` | `github reviews` |
| `route` | `ci route` |
| `setup-github` | `github setup` |
| `sources` | `source collect` |
| `sources --check` | `source check` |
| `sources --from` | `source import` |
| `split` | `convert from` |
| `suggest` | `ai suggest` |
| `suggestion apply` | `ci accept` |
| `tidy` | `check --only tidy --fix` |
| `tidy --check` | `check --only tidy` |
| `triage` | `ci triage` |
| `validate` | `check` |
| `vault` | `convert to obsidian` |
| `waiting` | `github waiting` |

A few options changed as well:

- The name of something new comes right after its kind: `termloom add term "Euro pallet" --broader Pallet`. `--synonym` is `--other-name`, and
  `--module` is optional when the broader term says it.
- `check` also looks whether the files are formatted, which was `fmt --check`.
- `sheet import` changes the terms whose `id` the project has. `import-csv` skipped them: for that, add `--new-only`.
- `source collect` and `source import` write their files at once. Look first with `--dry-run`; there is no `--write` any more.
- For JSON, every command has `--json`. It was `--format json`, and gives one object now: the problems of `check` are in `issues`.
- `--overwrite` is `--force`.
- The exit codes mean the same everywhere: 1 is *there is something to do*, 2 is *the command was wrong* and 3 is *GitHub or another website couldn't be reached*. See
  [For every command](../../reference/commands.md#for-every-command).

## Add an optional part

A new project has only the files that every project uses. The others come when you switch the part on in `ontology.yaml` and run
`termloom upgrade`, or at once with `--add`:

| Part | Files | Switched on by |
| --- | --- | --- |
| `feedback-bot` | `feedback-bot/` and the *Notify senders* workflow: [feedback without a GitHub account](feedback-bot.md) | `feedback.endpoint` |
| `ai` | The [*AI suggestions*](../engineers/ai.md#on-github) workflow | `ai.provider` |
| `data` | The [*Data*](../engineers/data.md) workflow, which looks every week for newer tables | `data` |
| `reasoner` | The [*Reasoner*](../engineers/reasoner.md) workflow | `reasoner` |

```bash
termloom upgrade --add feedback-bot
```

The feedback bot has no address before you deploy it, so for that one you need `--add`. `termloom doctor` says when a part is
switched on and its workflow is missing.

## When it stops

- *These files have changes that aren't committed*: commit them first, so that Git can undo the upgrade.
- *The workflows install a newer termloom than yours*: someone upgraded the project already. Upgrade your own termloom.

## In a company

When the variable `TERMLOOM_SPEC` is set on GitHub, for the repository or the organisation, it decides which termloom the
workflows install, whatever the files say: change it there. See [Company variables](../../reference/variables.md). A workflow
that installs one exact version (`termloom==0.11.0`) gets the exact new version. One that installs from a Git address keeps it.
