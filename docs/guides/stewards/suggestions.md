# Accept suggestions

*For stewards, in the editor or on GitHub.*

When a suggested change or a proposed new term is good, you don't retype it: you accept it, and termloom turns it
into a pull request. You can do that in the editor, or on GitHub.

## In the editor

Open the suggestion from the Inbox of the [Workspace](../editor/workspace.md), or from *Feedback* beside the term. The page
shows the text as it is now and as suggested beside each other, with the words that change marked, and why somebody asks for it.

| Button | What it does |
| --- | --- |
| **Accept** | Makes a pull request with the change. That takes about a minute; then the page has a link to review it |
| **Change it first** | Lets you correct the words. *What it changes* follows while you type, and *Accept* takes your words |
| **Decline** | Asks you why, puts your reason on the suggestion for the person who sent it, and closes it |
| **Change the term myself** | Opens the term, for a change that is bigger than the suggestion |

The page compares with the published version. When you changed the same term or article yourself and that isn't published yet, it says so.

When a suggestion can't be applied, for example because it names a term that doesn't exist, the page says why, and *Accept* is off
until you change it. *Next suggestion* brings you to the next one.

You need write access to the repository. If you signed in with an access token, it needs the permission *Issues: Read and write*. On
your own computer (`termloom edit`) the editor uses your sign-in for GitHub.

## On GitHub

1. Read the suggestion. If the wording needs work, **edit the issue**: click the **⋯** menu on
   the issue's first comment, then *Edit*, and change the text under *Your suggestion* (or *Name of the
   new term* and *What does it mean?*).
2. Add the label **`accepted`**.
3. Within a minute the **Accept suggestion** workflow comments on the issue with a link to a new pull
   request. The pull request
    - is on the branch `suggestion/issue-<number>`,
    - shows the term before and after,
    - closes the issue when it is merged,
    - credits the person who made the suggestion as co-author of the commit (or names them, when they
      used the website without a GitHub account),
    - gets the checks and a [preview](../../concepts/previews.md).
4. Review the pull request and merge it. The website is republished.

Only people with write access to the repository can accept; when someone else adds the label, the
workflow says so in the issue and changes nothing.

Suggestions drafted by AI (`termloom ai suggest --issues`, see [AI suggestions](../engineers/ai.md))
arrive the same way, labelled `ai-suggestion` and marked as such. Check their facts before you
accept them. Their pull request says they were drafted by AI.

## What can be applied

| Suggestion | What termloom does |
| --- | --- |
| Definition | Replaces the definition in the default language. When a term has more than one, it replaces the one in *Current definition*; the others stay, and the pull request lists them. |
| Name | Renames the term and keeps the old name as another name, so searches still find it. The identifier doesn't change. |
| Other names | Adds the suggested other names (separated by semicolons) that the term doesn't have yet. |
| Broader term | Moves the term under the named term. |
| Related terms | Adds links to the named terms. |
| Usage rule | Adds the suggested [usage rules](usage-rules.md), one per line. A major change: the module's steward approves the pull request. |
| Text of an article | From *Improve this article* on an article's page: replaces that part of the [article](articles-keep-right.md#changes-from-readers). |
| An article still holds | From the website's page [*Does this still hold?*](articles-keep-right.md#ask-somebody-who-knows-the-subject): puts who checked the article, and when, at the top of its file. |
| New term | Adds the term as a draft, under the broader term from the form. |
| Several changes (listed) | From *Suggest a change* › *Change the text fields* on the website: makes every change in the list, in one pull request. |

A list of changes has one change per line, and you can edit it in the issue before you accept it, for
example to leave one out:

```text
- Definition (en): "A flat transport structure that supports goods."
- Name (nl): "Pallet"
- Add other name (en): "dolly"
- Remove example (en): "A Euro pallet."
- Add usage rule (en): "Count pallets, not cartons, for storage costs, because we pay per pallet place."
- Scope note (en): none
- Add broader term: "Load carrier"
- Remove related term: "Container"
- Add source: "EN 13698-1:2003"
```

*none* removes a text in that language (not the main language's name or definition). Renaming in the
main language keeps the old name as another name. If one change can't be made, none is, and the issue says
which.

These can't be applied automatically: translations described in words, *Other*, and suggestions that would break a rule
(a name that already exists, a broader term that would make a loop, a term that can't be found). The
workflow then removes the label and says why in the issue. Fix the suggestion and add the label
again, or make the change in the [editor](editor.md).

## When the workflow can't open the pull request

GitHub has a setting *Allow GitHub Actions to create and approve pull requests*. Many organisations
keep it off. termloom then still makes the branch and the commit, and posts a link on the issue:
click it, and then **Create pull request**. You become the pull request's author; everything else is
the same. `termloom doctor` reports which way your repository works.

## On the command line

```bash
termloom ci accept 12 --dry-run     # show the change the workflow would make
```
