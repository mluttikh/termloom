# Save, submit and undo

*For everybody who changes terms, in the editor.*

On the website, a change goes from your draft, through a review, to the published vocabulary. On
[your own computer](#on-your-computer), you save in the files and propose them with one button.

## Save

**Save** keeps the change in your **draft**. Only you see it, and you can save as often as you like. (On
GitHub, your first save makes a branch, `edit/<you>-<time>`, and every save is a commit on it.) The status bar
at the bottom says where your changes are: **Published version**, **Draft · 3 changes** or
**In review · #12**.

The form checks while you type. A problem is shown under its field when you leave the field, often with a
repair that takes one click, and *Why?* opens the explanation of the rule. After you save, the editor checks
the whole project with the same [rules](../../reference/validation-rules.md) as `termloom check`. The SHACL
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
in. The top bar says *Your files*, or *Your files · 3 changed*.

### Propose your changes

You don't need to know Git for this. **Changes** lists what you changed, and which fields. Give it a title, say why if you
like, and click **Propose**. The editor then:

1. makes a branch of its own, `edit/<you>-<time>`, so that the main branch stays as it is;
2. saves the vocabulary's files on it as one version (a commit);
3. sends it to GitHub, and opens a pull request.

Before you click, the window says which files go along and which stay out. Files that termloom doesn't know, such as your
notes, always stay out. It also names earlier versions that GitHub doesn't have yet, because those go along too.

| Afterwards | What *Changes* offers |
| --- | --- |
| You change more while it is in review | **Add to proposal #12** |
| It was accepted | **Get the accepted version**, with what others changed. Or just go on: your next proposal starts from there by itself. |
| It was closed without being accepted | **Propose** it again, or go back to the accepted version. Your proposal stays in Git, on its own branch. |
| Something went wrong halfway, such as the connection | The reason, and the same button to try again. Your changes are already saved on this computer. |

**You need** a project [on GitHub](../../getting-started/tutorial/3-github.md) and a sign-in: run `gh auth login` once, with
[GitHub's own tool](https://cli.github.com), or set `GITHUB_TOKEN`. You also need write access, or a fork that you
cloned. termloom never overwrites anything: when you and somebody else changed the same file, it stops and says so.

In a terminal, [`termloom propose`](../engineers/command-line.md#propose-your-changes) does the same.

**Without GitHub**, the button is **Save a version**. It makes a commit on the branch you work on, and it stays on this computer.

Do you know Git? Then commit and push as you are used to. On a branch that you made yourself, *Propose* uses that branch.

*History* comes from Git. *Feedback* from the website is there when the GitHub CLI is signed in
(`gh auth login`), or when `GITHUB_TOKEN` is set.
