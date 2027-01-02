# Work on a whole module

*For stewards, in the editor.*

A module is a part of the vocabulary with its own folder, aim and steward. Pick it at the top of the tree at
the left: click its name, type a part of another name and press Enter.

Don't know where to begin? *What to do next* on the module's page names the most useful tasks, from
[a list of words to an ontology](../../concepts/pipeline.md).

## A module's views

- **Overview**: [what to do next](../../concepts/pipeline.md#what-to-do-next), its aim, its guidance, and whether it is ready for data and AI
- **Table**: a row for each term
- **Board**: the terms in a column for each status

At the right, **+ New term** adds a term. **More actions** has the rest, such as *Match with other
vocabularies*, *Find and replace…*, the spreadsheet, and *New from a pattern* for each
[pattern](../engineers/patterns.md) that the project has.

## Many terms at once

Each of these is one change, so reviewers see it as a whole.

| What you want | What to do |
| --- | --- |
| Change several fields of several terms | Use the **Table** |
| Approve a batch of drafts after a review | Drag the terms to another column on the **Board**, or choose the status on the card |
| Replace a word in names, other names or definitions | **Find and replace…** under *More actions*. You see every change first |
| Move terms to another module, or to a new one | [Choose them in a list](#move-terms) |
| Merge two terms | [Merge into another term…](retire-a-term.md#merge-two-terms) |
| Work in Excel | [Download the module, and import what you changed](../stewards/spreadsheets.md) |

![The board: the module's terms by status](../../assets/screens/board.png)

**Find and replace** keeps the old name of each term as another name, unless you say no, so people still find
it. It follows the capitals of what it found: *Shipment* becomes *Consignment*, and *shipment* becomes
*consignment*.

## Move terms to another module { #move-terms }

1. Choose **Move terms to another module…** under the module's *More actions*. It opens the list of its terms. Any other list
   in *Find and filter* works too.
2. Tick the terms. The box at the top ticks the whole list, so filter first when you want many.
3. Click **Move to another module…** and choose the module. On your own computer you can also choose **A new module…**. You
   give it a name, and then the window opens again with the same terms.

The classes that are linked to the terms go along, unless you clear that box. The narrower terms go along when you tick
theirs. Everything keeps its identifier and its links, so data, articles and other terms need no change. **Undo** in the message puts it
all back.

For one term, use **Move to another module…** under its *More actions*, or choose another *Module* in its form. A class that stayed
behind in another module than its term gets [a suggestion](../../reference/validation-rules.md#class-other-module) in the checks.

On the command line:

```bash
termloom refactor move pallet "Parcel" --to warehousing --dry-run
```

`--narrower` takes the narrower terms along, and `--without-classes` leaves the classes where they are.

## Add a module

Click **+ New module**, the last card under *Modules* on the Workspace. It asks for the name, an identifier, its
[aim](../../concepts/pipeline.md#the-aim-of-a-module) and its steward. **Next** asks what the module covers and, for an ontology, for
the first questions that it must answer. With **Later** you skip that; the module's page asks for it again.

Think about the **identifier**, as it is hard to change later. It is made from the name, and becomes the
module's web address and its folder. A term can't have the same one.

- **On your computer**, **Make module** adds it as `termloom add module` does, writes `.github/CODEOWNERS` for
  its steward, and opens its page. Then commit the changes with Git.
- **On the website**, click **+ Ask for a new module**. It opens a GitHub issue for the maintainers with your
  answers and the commands to run. Submit it there. The module is in the editor after a maintainer added it
  and the website is built again.
