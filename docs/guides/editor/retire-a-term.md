# Rename, move, merge or retire a term

*For stewards, in the editor.*

Other people and systems may already use a term. So the editor changes everything that points to it in the
same change, and never takes its page away once it was approved. The name and
the module you change on the form. The rest is in **More actions**: at the bottom of the form, or beside *Edit*
on the page.

| What you want | What to do |
| --- | --- |
| Another name for people to see | [Edit the name](#change-the-name) |
| Another identifier, because it is wrong | [Change identifier…](#change-an-identifier) |
| It belongs in another module | [Change its module](#move-a-term-to-another-module) |
| Two terms mean the same | [Merge into another term…](#merge-two-terms) |
| Nobody should use it any more | [Deprecate…](#deprecate-a-term) |
| It was never approved | [Delete term…](#delete-a-term) |

## Change the name

Edit the **Name** and save. The identifier stays, so all links keep working. A box under the name says *Keep
"Pallet" as another name*, so that people still find the term by its old name. Clear it when the old name was
wrong.

This works for the name in the main language, on the form and on the page. In a module's table the old name
goes, unless you add it under *Other names* there; the row says so.

## Change an identifier

The identifier is the last part of a term's address (`acme:road-transport`) and the name of its file. Links,
data and other ontologies use it. So change it only when it is wrong.

**Change identifier…** asks for the new one, and shows what will change:

- The term moves to the new identifier and file, with everything it says.
- Everything in the project that referred to it follows: narrower terms, classes, rules, SHACL rules and saved
  views.
- The old identifier stays as a short deprecated entry that points to the new one. It isn't in the tree, but
  its page still works, and data that uses it learns where it went: the digest marks it as `renamed`.

The editor doesn't change example data or the queries of competency questions. An engineer can run
[`termloom rename`](../../reference/commands.md#rename), which does. A deprecated term keeps its identifier.

You can do this with classes, properties and individuals too.

## Move a term to another module

Choose another **Module** on the form and save. The identifier stays, so links keep working. Its narrower
terms stay where they are. To take them along, choose **Move with its narrower terms…** under *More actions*.

A term whose broader term is in another module is at the top of its own module's tree.

## Merge two terms

Do two terms mean the same? Open the one you don't want to keep, choose **Merge into another term…** and
pick the one to keep. Then:

- It becomes *deprecated*, replaced by the term you keep. So its page and links still work.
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

**Delete term…** is for a term that was never approved: one that you added, or one that is still a draft in
the official vocabulary. An approved or deprecated term can't be deleted, as others may use it.
[Deprecate](#deprecate-a-term) it.

Do other terms or classes refer to it? Then the editor says which ones, so that you can change them first.
