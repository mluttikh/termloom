# How changes flow

Everything changes through a **pull request**: a proposed change, reviewed and checked before it is
merged into `main`. What differs is who starts it.

```mermaid
flowchart TD
    web["Website: Suggest a change"] --> issue["Issue<br>(triage: label, steward)"]
    issue -- "steward adds 'accepted'" --> sbranch["Branch suggestion/issue-N"]
    editor["Editor, on the website<br>or on your computer"] --> ebranch["Branch edit/&lt;user&gt;-&lt;time&gt;"]
    local["Command line, Protégé, text editor"] --> lbranch["Your own branch"]
    sbranch --> pr["Pull request"]
    ebranch --> pr
    lbranch --> pr
    pr --> checks["Checks: format, rules,<br>change summary"]
    pr --> preview["Preview website"]
    checks --> merge{"Reviewed<br>and merged"}
    preview --> merge
    merge --> publish["Website republished"]
```

## Starting a change

| Who | How | Needs |
| --- | --- | --- |
| A domain expert | Feedback buttons on the website: an issue. A steward [accepts](../guides/stewards/suggestions.md) it. | Nothing, with the [feedback bot](../guides/admins/feedback-bot.md); otherwise a GitHub account. |
| A steward | The [editor](../guides/stewards/editor.md), on the website or [on their own computer](../guides/editor/save-and-submit.md#propose-your-changes). | Write access. |
| An engineer | Files on their own computer, with termloom's commands or any tool. | Write access, Git. |

## On every pull request

The **Ontology checks** workflow runs `termloom fmt --check` and `termloom validate`, and posts a
comment that summarises the change by term name: new, changed and removed terms, with the old and new
text. Under *What this change does* it says, in sentences, what the change does beyond those
statements: [test cards](../guides/engineers/test-cards.md) whose outcome changes (*The test "No
Pallet is a Container" now contradicts the ontology*), new test cards, and what each changed class is
now, or no longer, a kind of, with the rules that come with it. Each has a *Why* with the steps.
Under *Who reviews this* it says whether the change is **minor** (it adds without changing what
anything means) or **major** (it changes meaning or structure), and so who approves it.
Problems appear in the comment and next to the lines in the pull request's *Files* tab. Errors
make the check fail, and a [branch rule](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)
requiring the check then blocks merging.

The **Preview** workflow publishes a [preview](previews.md) and links it in a second comment.

## After merging

The **Publish website** workflow rebuilds the website from `main`. An issue named in the pull
request with `Closes #N` (as accepted suggestions are) is closed, and its author is notified.

## Who decides

Write access to the repository is the permission to change the vocabulary. Stewards are assigned the
feedback for their modules, and GitHub asks them to review pull requests that touch their module
(`termloom codeowners`). A major change needs their approval: the **Steward approval** check fails
until they give it, unless the project chose a milder setting. See [Approve major changes](../guides/stewards/approval.md).
