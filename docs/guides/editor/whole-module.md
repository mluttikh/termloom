# Work on a whole module

A module is a part of the vocabulary with its own folder, stage and steward. Pick it at the top of the tree at
the left: click its name, type a part of another name and press Enter.

## A module's views

- **Overview**: its [stage](../../concepts/pipeline.md) and what it still needs for the next one, its
  guidance, and whether it is ready for data and AI
- **Table**: a row for each term
- **Board**: the terms in a column for each status
- **Map**: the terms or classes as [a picture](connections.md#the-map), from general to specific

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
| Move a branch to another module | **Move with its narrower terms…** under the term's *More actions* |
| Merge two terms | [Merge into another term…](retire-a-term.md#merge-two-terms) |
| Work in Excel | [Download the module, and import what you changed](../stewards/spreadsheets.md) |

![The board: the module's terms by status](../../assets/screens/board.png)

**Find and replace** keeps the old name of each term as another name, unless you say no, so people still find
it. It follows the capitals of what it found: *Shipment* becomes *Consignment*, and *shipment* becomes
*consignment*.

## Add a module

Click **+ New module**, the last card under *Modules* on the Workspace. It asks for the name, an identifier, a
sentence on what the module covers, its stage and its steward.

Think about the **identifier**, as it is hard to change later. It is made from the name, and becomes the
module's web address and its folder. A term can't have the same one.

- **On your computer**, **Make module** adds it as `termloom add-module` does, writes `.github/CODEOWNERS` for
  its steward, and opens its page. Then commit the changes with Git.
- **On the website**, click **+ Ask for a new module**. It opens a GitHub issue for the maintainers with your
  answers and the commands to run. Submit it there. The module is in the editor after a maintainer added it
  and the website is built again.
