# Rename, move, merge or retire a term

*For stewards, in the editor.*

From the first [release](../engineers/releases.md) on, other people and systems may use a term. So the editor changes everything
that points to it in the same change, and never takes its page away once it was in a release. Before that, nothing has to stay. The name and
the module you change on the form. The rest is in **More actions**: at the bottom of the form, or beside *Edit*
on the page.

| What you want | What to do |
| --- | --- |
| Another name for people to see | [Edit the name](#change-the-name) |
| Another identifier, because it is wrong | [Change identifier…](#change-an-identifier) |
| It belongs in another module | [Change its module](#move-a-term-to-another-module) |
| Two terms mean the same | [Merge into another term…](#merge-two-terms) |
| Nobody should use it any more | [Deprecate…](#deprecate-a-term) |
| It was never in a release | [Delete term…](#delete-a-term) |
| All of it should go back | [Undo](#undo-it) |

## Change the name

Edit the **Name** and save. The identifier stays, so all links keep working. A box under the name says *Keep
"Pallet" as another name*, so that people still find the term by its old name. Clear it when the old name was
wrong.

This works for the name in the main language, on the form and on the page. In a module's table the old name
goes, unless you add it under *Other names* there; the row says so.

## Change an identifier

The identifier is the last part of a term's address (`acme:road-transport`) and the name of its file. The first release that has
it makes it permanent, because links, data and other ontologies may use it from then on. Until then it can change freely.

**Change identifier…** asks for the new one, and shows what will change:

- The term moves to the new identifier and file, with everything it says.
- Everything in the project that referred to it follows: narrower terms, classes, rules, SHACL rules and saved
  views.
- The old identifier **goes without a trace** when it was never in a release and no data source uses it.
- Otherwise it stays as a **signpost**: a short deprecated entry that points to the new one. It isn't in the tree, but
  its page still works, and data that uses it learns where it went: the digest marks it as `renamed`.

The window says which of the two it is, and why. To keep a signpost that isn't needed, for instance because a colleague has a link
to the term, tick *Leave a signpost at the old identifier*.

The editor doesn't change example data, review campaigns, articles or the queries of competency questions, and the window says when they have the old
identifier. Then run [`termloom rename`](../../reference/commands.md#rename) instead, which changes them too. Changing only capitals, as in
`pallet` to `Pallet`, works when no signpost has to stay. A deprecated term keeps its identifier.

You can do this with classes, properties and individuals too.

## Move a term to another module

Choose another **Module** on the form and save. The identifier stays, so links keep working. Its narrower
terms stay where they are. To take them along, choose **Move with its narrower terms…** under *More actions*.

A term whose broader term is in another module is at the top of its own module's tree.

## Merge two terms

Do two terms mean the same? Open the one you don't want to keep, choose **Merge into another term…** and
pick the one to keep. Then:

- It goes, when it was never in a release and no data source uses it. Otherwise it becomes *deprecated*, replaced by the term you
  keep, so its page and links still work.
- Its names become other names of the term you keep, or its name in a language in which that has none.
- Everything that pointed to it, such as narrower terms, related terms and classes, points to the term you
  keep.

**What can go wrong:** its definition doesn't come along. Copy what is worth keeping first.

## Deprecate a term

**Deprecate…** retires a term that others may already use. Its page stays, and says that the term is no longer
to be used. You fill in:

- **Deprecated or withdrawn.** *Deprecated*: it was right, and shouldn't be used any more. *Withdrawn*: it was
  proposed, and rejected before it was approved ([Statuses](../../concepts/statuses.md)).
- **Why**, in a sentence. It is shown on the page, and kept as a history note with the date.
- **Replaced by**, if there is a term to use instead. Was the term split in two? Choose one here, and add the
  other later under *Replaced by* in the form. The page then says to use one or the other.

Before you confirm, you see what happens to everything that points to the term, all in the same change:

- **With a replacement**, it points to the replacement. Narrower terms go under it, and related terms become
  related to it.
- **Without one**, narrower terms go up to the broader term, or to the top of the module. Related links go.
- **Classes that model it**, and links from files that the editor can't change, stay as they are. You see
  their names, so that you can decide.

## Delete a term

**Delete term…** is for a term that was never in a release, also when it is approved already. One that was in a release can't be
deleted, as others may use it. [Deprecate](#deprecate-a-term) it.

Sometimes termloom can't say what was released: the vocabulary had users before it came into termloom, or the Git tag of the last release isn't on this
computer. Then a term can go only when it was never approved, and a changed identifier always leaves a signpost.

Do other terms or classes refer to it? Then the editor says which ones, so that you can change them first.

## Undo it

Another identifier, a merge and a move each change several files. **Undo** in the message puts all of them back at once. Later, open
**Changes**: under *Done in one go* is every such change that isn't in a version yet, each with its own *Undo*. Did one of its files
change again since? Undo that first.
