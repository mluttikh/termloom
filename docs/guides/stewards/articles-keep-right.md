# Keep articles right

*For stewards, and for everybody who looks after articles.*

An [article](articles.md) explains terms as they were when somebody wrote it. termloom sees when a term changed after that, and shows it to readers and to you. Readers can help:
they correct a text on the website, or say that it still holds.

## Who checked it

An article's page says who checked it and when, below who changed it last:

| The line | What it means |
| --- | --- |
| *Checked by @ann on 12 December 2026.* | Ann read it, and it held on that day |
| *Checked by @ann on 12 December 2026. Since then the text changed on 20 Dec 2026.* | Ann hasn't read the text as it is now. A change in how the article [names its sources](sources.md) doesn't count |
| *Not checked yet.* | Nobody said so yet. That is no problem by itself |

When a term that it explains changed since the check, [*May be out of date*](#may-be-out-of-date) stands below the line.

Read an article, and it holds? Click **I checked this** at the top of the article in the editor. That saves your GitHub name and today's
date in the article, without changing the text. On the website's editor it goes into your changes, and you submit it like any other. On
your own computer without a sign-in for GitHub, your name comes from Git.

- You can check an article that you wrote yourself: the page also says who changed it last, so readers see that it is the same person.
- There is no date on which a check ends. A check holds until something changes.
- When a pull request names somebody else as the one who checked an article, its comment says so.
- AI assistants see the line when they read an article. They have no way to set it, because it means that a person read the article.

The card *Articles to check again* in the [Workspace](../editor/workspace.md) counts the articles with a change since their check, and
opens the list. The articles that were never checked are at the bottom of that list.

## May be out of date

An article explains terms as they were when it was written, or last checked. When the name, definition, usage rule,
scope note or broader term of a term in its `about` changes later (or a property's domain or range, or an
individual's own relations), or the term is deprecated, the
article's page and the term's page say *May be out of date*, with what changed and when. The article's
page also has the old and the new text, under *What changed*. The pull request that makes such a change
lists the articles to check in its comment, and the editor names them on the term's form while you make it.

An article that only *links* to the term isn't marked: that would mark too many. The pull request's comment names
those too, in a list of its own, and those that link to the term under which a new one was put. An article that says
"there are nine groups" is wrong once there is a tenth, and this is where somebody can see it.

When you have checked an article and it still holds, click **I checked this** on it in the editor:
the mark goes until the next change. Only that takes
the mark away. A change in the article's text doesn't, because a corrected word or a renamed term
doesn't say that somebody read the rest. So after rewriting an article, click **I checked this** too. The Articles
tab marks these articles with *check*, and its list can show only them.

`termloom rename` changes the identifier of a term, class or property in the articles' `about` and `[[links]]` too. A link such as
`[[Pallet]]` that means the *term* Pallet stays as it is when you rename the class with that identifier.

A link by name, such as `[[skid]]`, leads nowhere once the term is no longer called that. The check then
says which term had that name, and until when: *Pallet was called that until 12 Dec 2026. Did you mean
[[pallet]]?* It looks in Git's history, only for links that lead nowhere. In the editor the problem has a
button, *Link [[pallet]]*, which changes every link by the old name in the article; that works too for a
name you changed in the editor a moment ago. An article with a new title or file works the same: the check says what
it is called now.

Text in a diagram or a query is no link, but the check looks at it too. When a term had the name that a diagram
uses, or the data had the column that a query uses, and they don't any more, `check` says so
(`article-old-name`). For a diagram the button *Change to "Pallet"* corrects it. A name that nothing ever had is
left alone.

## Ask somebody who knows the subject

The website has a page that asks *Does this still hold?*, made for a phone: `check-articles.html`. It is there as long as an article
explains a term whose text changed, and you find it from the list of articles and from the article itself. Send its address to an expert;
they need no editor. In the editor, *Articles to look at* links to it.

Each article is a card with the old and the new text of the term, and the passages of the article that use the term. The expert answers:

| Answer | What happens |
| --- | --- |
| **Yes** | It arrives in your Inbox, like a [suggestion](suggestions.md). When you accept it and merge its pull request, the article says who checked it, and when |
| **No, correct it** | The article opens, ready to [change a part of its text](#changes-from-readers) |
| **I don't know** | The next card comes. Nothing is sent |

With the feedback bot, no account is needed: the expert fills in a name, and you decide whether you believe it. Without the bot, *Yes* opens
a form on GitHub, and the article gets their GitHub name.

- When the article or the term changed after the answer, accepting it changes nothing: somebody has to read the article again.
- A translation whose original changed gets no card, because that takes somebody who compares the two texts.
- A project made with an older termloom gets the new choice in GitHub's form with [`termloom upgrade`](../admins/upgrade.md).

## Changes from readers

With *Improve this article*, at the top of an article's page, a reader clicks a paragraph, a heading, a list or a table, changes its
text, sees how it will read, and sends it. With the [feedback bot](../admins/feedback-bot.md) they need no account; without it they need a
GitHub account, but no rights in your repository.

**What you do:** open the change from the Inbox in the editor. It shows the old and the new text beside each other, and you
[accept, change or decline it](suggestions.md). The change is also an issue on GitHub, where you can add the label **`accepted`**. If you
correct the new text there, leave the lines with ` ``` ` around it. When the old text isn't in the article any more, or is in it twice, the issue says so: make the change in the editor then.

Two other ways are there for readers:

- **Change the whole article on GitHub**, for larger changes. GitHub makes a copy for who has no rights, and sends the change as a pull
  request. For somebody's first change to a public repository, GitHub may wait until you click *Approve and run* before it starts the checks:
  look at the changed files first. There is no preview, because a copy may not write to your repository. The [Review room](review-room.md)
  shows how the text will read.
- **Ask a question** and **Describe a change in words** open an issue, as [feedback on a term](feedback.md) does. A change in words can't be
  applied by the label `accepted`: make it in the editor.

Pictures, diagrams, formulas and live parts can't be clicked: change those in the editor, or in the whole article.

## The checks

[`termloom check`](../../reference/validation-rules.md) reports, among others: an `about` that
names nothing in the vocabulary (`article-about`), links that lead nowhere (`article-link`), live parts that can't be shown (`article-live`),
pictures that are missing or lack a description (`article-picture`), photos without a maker (`article-picture-credit`), articles about deprecated
terms (`article-deprecated`), a translation of an article that isn't there (`article-translation`), a main subject without a definition (`article-no-definition`), and text
addressed to an AI assistant (`article-instructions`). An SVG picture with a script in it is an error
(`article-unsafe-svg`): save it again without the script, or as a PNG.
