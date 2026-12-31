# Handle feedback

*For stewards, on GitHub.*

Every term page on the website has two buttons, *Ask or comment* and *Suggest a change*; the second
offers *Change the text fields*, *Describe it in words* and *Propose a narrower term*. Each opens a GitHub issue (or, with the
[feedback bot](../admins/feedback-bot.md), a form on the page that files the issue for the visitor):

| Button | Issue label | What the visitor fills in |
| --- | --- | --- |
| **Ask or comment** | `comment` | Whether the description is right, and a comment. |
| **Suggest a change** › *Describe it in words* | `change` | What should change (definition, name, synonyms, broader term, related terms, translation, other), the suggestion and why. |
| **Suggest a change** › *Propose a narrower term* | `new-term` | Name, meaning, other names, an example. |

The term, its current definition, the page and the website's version are filled in automatically,
so you always know what the visitor was looking at.

An article has its own buttons: *Improve this article* and *Ask a question* ([more](articles-keep-right.md#changes-from-readers)).

## What happens by itself

When an issue is opened, the **Feedback triage** workflow:

- finds the term (from the form, or from the issue's title),
- adds the label of its module (`module:beans`) and assigns the module's steward,
- thanks the contributor and links the term.

As a steward you get a GitHub notification for every issue about your modules. Set
`steward` per module in `ontology.yaml`; a GitHub team (`@org/team`) works too.

## Answering

| The feedback is | Do this |
| --- | --- |
| a question or a remark | Answer in the issue and close it. |
| a good suggested change | Add the label **`accepted`**: termloom makes the pull request. See [Accept suggestions](suggestions.md). |
| a good idea, but the text needs work | Edit the suggestion in the issue first, then add `accepted`. |
| something only you can change (a translation, a split into two terms) | Change it in the [editor](editor.md), and mention the issue (`Closes #12`) in the pull request. |
| not right | Explain why in the issue and close it as *not planned*. |

!!! tip "Find open feedback"

    On GitHub, filter the issues with `is:open label:feedback label:module:beans`, or
    `assignee:@me`. Bookmark the search.

## Feedback on a preview

Preview websites of pull requests have the same buttons, but they lead to the pull request's discussion
instead of a new issue. See [Previews](../../concepts/previews.md).
