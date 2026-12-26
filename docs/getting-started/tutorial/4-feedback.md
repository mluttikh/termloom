# 4. Handle the first feedback

Now play both roles: a domain expert who suggests a change, and the steward who accepts it.

## Suggest a change

On the website, open **Green bean** and click **Suggest a change**. GitHub opens an issue form with
the term and its current definition filled in. Choose *Definition* and suggest:

> A coffee bean that has been processed and dried, but not yet roasted.

Submit the issue. Within a minute the **Feedback triage** workflow labels it with the module, assigns
the steward (you, from `--steward`) and thanks the contributor.

## Accept it

Add the label **`accepted`** to the issue. The **Accept suggestion** workflow:

1. changes the definition in `vocab/beans/green-bean.ttl`, on a new branch `suggestion/issue-1`;
2. opens a pull request that shows the old and the new definition and closes the issue when merged;
3. starts the checks and the preview on it.

!!! note "If no pull request appears"

    Some accounts and organisations don't let workflows open pull requests. The workflow then posts a
    link on the issue; click it to open the pull request yourself. See
    [Accept suggestions](../../guides/stewards/suggestions.md).

## Review and merge

On the pull request:

- the **Ontology checks** comment summarises the change by term name and reports any problems;
- the **Preview** comment links to a preview website with the change, opening on a page that shows
  what changes, with the changed words marked.

Merge the pull request. The issue closes, and the website is republished with the new definition.

## What you have now

A vocabulary on GitHub with a website, plain-language checks on every change, previews, and a feedback
loop that needs no Git from the people giving feedback. From here:

- invite colleagues to the website: [Taking part](../../guides/domain-experts.md) is the page to send them;
- ask experts to check a set of terms by a date: [Run a review campaign](../../guides/stewards/reviews.md);
- edit terms in the browser: [Use the editor](../../guides/stewards/editor.md);
- let people without a GitHub account give feedback: [Deploy the feedback bot](../../guides/admins/feedback-bot.md).

Is a shared vocabulary all you need? Then you are done. Do you also want to record facts in data, and check them? The last
part makes an ontology of it.

[Next: from words to an ontology →](5-ontology.md){ .md-button }
