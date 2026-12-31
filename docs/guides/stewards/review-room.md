# Review proposals in the Review room

*For stewards, in the editor on the website.*

A proposal is a pull request: changes someone made in the [editor](editor.md), or an accepted
[suggestion](suggestions.md). The **Review room** in the editor shows what a proposal changes, term by
term, so you can accept or leave out each change without reading Turtle.

Open it with **Reviews** in the editor's top bar, which shows how many proposals are waiting, with
*Review room* in the command palette (⌘K), or from the Workspace (*Also waiting for a decision* → *Review
room*, or a pull request in that list).
It needs the editor on GitHub; on your own computer, `termloom diff` lists what a branch changes.

## What you see

- **What it does**: the test cards whose outcome changes, and what the reasoner concludes differently
  about the classes and individuals it changes, as the checks comment on the pull request says.
- **What it changes**: every term, class, individual or group it adds, changes or removes, one change per line:
  `Definition (en): "old" → "new"`, `+ Other name (en): "dolly"`, `− Related term: Container`. A new or
  removed entity is one change, with all it says; so are the members of an ordered group. A rule about no single
  class, such as *Pallet, Container and Parcel never overlap*, is listed by itself.
- **Major**: each change that changes the meaning, the structure or what AI assistants are told is marked *Major*. Point
  at the mark to see why. These are the same words and the same rules as under *Who reviews this* on the pull request (see
  [Approve major changes](approval.md)), which also says who approves.
- **Also changed in**: another open proposal changes the same file. Whichever is accepted second may
  need to be brought up to date.
- **Comments per term**: a question about one term stays with that term. On GitHub it is an ordinary
  comment on the pull request, headed *About Pallet*.
- **Articles**: each article it adds, changes, moves or deletes, with what changed in its text beside
  how it will read. Each has its own comments, and you accept or leave out the article's change as a
  whole: left out, a new article isn't added (nor the pictures only it shows), a deleted one stays, a
  moved one stays where it was, and a changed one keeps its old text.

## The list and the proposal

The Review room is a list beside a detail: the open proposals on the left,
the one you are reviewing on the right, so the next one is a click away. And:

- **In short**, at the top: what the proposal adds, changes and removes, in one sentence, said from the
  changes below it (so it can't say anything they don't).
- **Where it stands**: *Already published* when what it proposes is in the published vocabulary now (it
  can be closed), or *Conflicted* when the same lines changed since, and the author has to bring it up to
  date first.
- **Marks by word**: a changed text shows what was taken out (struck out) and what was put in
  (underlined), not just the old and the new text.
- **Viewed**: tick it on a term once you have been through it; it folds away. It stays ticked in this
  browser until the term's changes change; then it says *Changed since you viewed it*.
- **Another version of an [outside ontology](../engineers/external.md#another-version)** is one change. Below it is what your vocabulary uses of it and is
  different: what is gone, retired, renamed or has another definition. When you leave it out, the author takes it out, as its entry in `ontology.yaml` goes with it.
- **Preview as accepted**: the term's page with every change of the proposal in it.

When the proposal changes files this page doesn't show, such as the settings, it lists them, with a link to
GitHub. When GitHub doesn't give all of a very large proposal's files (it stops at 3,000), the page says how
many are missing, and you can't approve it here: review it on GitHub. The same goes for a file that can't be read.

## Deciding

Every change starts as *Accept*, each article's too. Press **Leave out** on the ones you don't want, and
say why if you like. Then:

| Button | What happens |
|---|---|
| **Approve** | Everything is accepted: your approval is added to the pull request. |
| **Take them out and approve the rest** | One commit on the proposal leaves those changes out, then you approve it. The review lists what was left out and why. |
| **Ask for these changes** | The author is asked to leave them out (GitHub's *Request changes*). |
| **Comment only** | Your note, and the list, without approving. |

Taking changes out needs write access to the repository, and works for proposals from a branch of
it (not from a fork). You can't approve your own proposal; you can still take changes out of it.

A major change still needs the module steward's approval (see [Approve major changes](approval.md)):
approving in the Review room is a GitHub approval, so it counts. It counts for the version you reviewed: when
the author changes the proposal afterwards, it needs your approval again.

If the proposal changed while you were reviewing, nothing is saved: the room reloads, and you review the
new version.
