# Approve major changes

*For stewards, on GitHub.*

Not every change needs the same care. termloom sorts every pull request into one of two kinds, by
what it changes:

| Minor: one approval is enough | Major: the module's steward approves |
|---|---|
| another name, an example, a scope note or other note | a name or definition in the main language |
| an expert to ask about a term | a [usage rule](usage-rules.md), in any language: it changes what AI assistants are told |
| a related term, a mapping, a link, a source | moving a term or class (its broader terms or classes, or to another module) |
| a name or definition in another language, also when it goes | rules and other statements about classes and properties, such as classes that never overlap |
| a new draft term or individual, a new group | a new class or property, or an approved term |
| competency questions and test cards, saved views, review campaigns | a status (approving, deprecating, withdrawing, or back to draft) |
| | removing a term, class, property, group or rule, or taking a term out of a group |
| | a module's aim, SHACL rules, the settings, other files |

A pull request with one major change is major. Removing one of the other names, a note or a
translation is minor; removing a term is major.

## On the pull request

The checks comment says which it is and why, under *Who reviews this*:

```text
Major change: it changes meaning or structure, so the steward of Shipping (@ann) approves it.

- It changes the definition of Carrier.
- It sets the status of Pallet to approved.
```

The **Steward approval** workflow labels the pull request *minor change* or *major change*. For a
major change, its check fails until the steward of every module it touches has approved the pull
request on GitHub (*Files changed* → *Review changes* → *Approve*). If the steward later asks for
changes, the check fails again. A minor change passes at once; the repository's own rules (for
example: one approval) still apply to it.

An approval counts for what was approved. When the pull request changes after it, the check says so and
waits for a new approval. Bringing the branch up to date with `main` keeps the approval, unless `main`
changed one of the same files.

Who approves is read from `ontology.yaml` on `main`, not from the pull request, so a pull request can't
choose its own steward. Changing a steward, the settings, the SHACL rules, the workflows or other files
outside the modules needs a maintainer's approval: `review.escalate_to`, or any module's steward when that
isn't set.

## When the steward is the author

Nobody can approve their own pull request on GitHub, not even the steward. For a major change by the
module's steward, the check accepts someone else's approval:

1. When the steward is a team, another member of the team, or `review.escalate_to`.
2. Otherwise `review.escalate_to`.
3. When that isn't set either, or is the author too, anyone else who may change the repository.

The checks comment names who it is:

```text
Major change: it changes meaning or structure. @ann, its author, is the steward of Shipping, so @bo approves instead.
```

When the change also touches another module, that module's steward still approves their part.

If you are the only one who can change the repository, nobody can approve your major changes. Then set
`steward_approval` to `others`, as below. `termloom doctor` tells you when this is so.

Run it on your own computer to see what a change will need:

```bash
termloom ci route --base origin/main
```

## Choose how strict the check is

`review.steward_approval` in `ontology.yaml` says what the check does with a major change:

| Value | A change by someone else | A steward's own change |
|---|---|---|
| `required` (the default) | fails until the steward approves | fails until someone else approves |
| `others` | fails until the steward approves | passes |
| `advisory` | passes, and says who should approve | passes, and says who should approve |

```yaml
review:
  steward_approval: others
```

- **`required`** suits a team where a second person looks at every major change.
- **`others`** suits a vocabulary with one maintainer, or stewards who may decide about their own
  module alone. A steward's change to someone else's module still needs that module's steward. What
  belongs to no module, such as the settings, passes when its author is `review.escalate_to`, or any
  module's steward when that isn't set. The check looks at who opened the pull request, not at who
  added commits to it later.
- **`advisory`** suits a project that is just starting. The labels and the checks comment stay.

Like the stewards, the value is read from `main`. A pull request that changes it is still judged by
the old value.

## Set it up

1. Give each module a steward in `ontology.yaml`: a GitHub user or team.

    ```yaml
    modules:
      - id: shipping
        steward: "@ann"            # or a team: "@acme/shipping-experts"
    ```

2. Run `termloom github owners` (`termloom add module` with a steward does it for you). It writes `.github/CODEOWNERS`, so GitHub asks the steward to review
   every pull request that touches their module, and the maintainers to review one that touches the
   settings, the SHACL rules or `.github/`. Commit it. The checks fail when it no longer matches
   `ontology.yaml`. Lines that another tool keeps between its own marks, as
   [varda](https://mluttikh.github.io/varda/table-files/#owners-on-github) does for a data model in
   the same repository, stay as they are.
3. Make **Steward approval** a required check on `main`: repository *Settings* → *Rules* →
   *Rulesets* → *Require status checks to pass* → add *Steward approval*. Without that, the check
   shows the steward's approval is missing but doesn't block merging. `termloom doctor` says whether
   it is required.

Don't also turn on *Require review from Code Owners*: that makes the steward approve every change,
minor ones too.

A steward that is a team needs one more thing. The workflow's own token can't see who is in a team, so
add a repository secret `TERMLOOM_ORG_TOKEN`, a token that can read the organisation's teams
(`read:org`). Without it, an approval by a team member doesn't count.

A module without a steward has no extra check: the repository's own rules decide.

## Waiting too long

A suggestion or pull request should get a decision within **5 working days**. Change that with
`review.waiting_days` in `ontology.yaml`. The editor's Workspace lists what waits under *Waiting for a
decision*, longest first, and how many working days each has waited. Weekends don't count.

What waits longer is escalated by the **Waiting** workflow, every working day, and each step happens
once:

1. After `waiting_days`, the steward of its module is asked in a comment (for a pull request, also
   as a reviewer), and it gets the label *waiting too long*.
2. After twice as long, or straight away for a module without a steward, `review.escalate_to` is
   asked: the maintainers, as a user or a team. They also approve [what a steward
   can't](#when-the-steward-is-the-author).

```yaml
review:
  waiting_days: 5
  escalate_to: "@acme/vocabulary-maintainers"
```

A suggestion counts as decided once it is labelled *accepted* (its pull request then waits instead),
*wontfix*, *duplicate* or *invalid*, or is closed. Draft pull requests don't wait. To see the list on
your computer (it uses the login of the GitHub CLI, `gh`, or `GITHUB_TOKEN`):

```bash
termloom github waiting
```
