# Save, submit and undo

On the website, a change goes from your draft, through a review, to the published vocabulary. On
[your own computer](#on-your-computer), you save in the files and publish with Git.

## Save

**Save** keeps the change in your **draft**. Only you see it, and you can save as often as you like. (On
GitHub, your first save makes a branch, `edit/<you>-<time>`, and every save is a commit on it.) The status bar
at the bottom says where your changes are: **Published version**, **Draft · 3 changes** or
**In review · #12**.

The form checks while you type. A problem is shown under its field when you leave the field, often with a
repair that takes one click, and *Why?* opens the explanation of the rule. After you save, the editor checks
the whole project with the same [rules](../../reference/validation-rules.md) as `termloom validate`. The SHACL
rules and competency questions run later, in the checks of the pull request.

If you go to another term before you saved, the editor asks what to do: save, discard, or keep editing.

**Did somebody else change the term meanwhile?** Then your save is refused, and the form shows the latest
version. So nobody's work is lost without a word.

## Submit for review

1. Click **Submit for review**. Or choose **Save and submit…** in the small menu beside *Save*; the button
   remembers what you chose last.
2. **Check your changes** lists what you changed, and which fields. **Change** and **Undo** are beside each.
3. Tick the feedback that your change answers. It is closed when the change is accepted, and the sender is
   told.
4. Submit. This opens a pull request with all your saves. It gets the checks and a
   [preview](../../concepts/previews.md).

Nothing is published until somebody approves it. After that, the website is updated, and the editor tells you
so when you next open it.

Do you want to change more in the meantime? Just do. The button then says **Save to proposal #12**, and what
you save is added to it.

**Ask experts to review.** When your changes are in review, *Changes* has a message with a link, ready to copy
into an email or chat. The people you send it to click **Looks good** or **Needs a change** beside each
change. With the [feedback bot](../admins/feedback-bot.md) they need no GitHub account. Their answers are
comments on your pull request. Reviewers who do use GitHub have the [Review room](../stewards/review-room.md).

## Undo saved changes

**Changes** lists everything you changed, added, moved or deleted. **Undo** beside one puts back the official
version. On your computer, that is the version of Git's last commit. An undo is itself a save, so it is a part
of your draft.

## On your computer

```bash
termloom edit              # or: termloom edit green-bean
```

The same editor opens at `http://127.0.0.1:8001`, and saves straight into the project's files. You don't sign
in. The top bar says *Your files*, or *Your files · 3 not committed*.

To publish, commit and push with Git, as with any file. If you work with pull requests, do so on a branch.

*History* comes from Git. *Feedback* from the website is there when the GitHub CLI is signed in
(`gh auth login`), or when `GITHUB_TOKEN` is set.
