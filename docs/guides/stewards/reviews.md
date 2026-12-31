# Run a review campaign

*For stewards. The experts answer on the website.*

A review campaign asks a group of experts to check a set of terms by a deadline: for example all
draft terms of a module, before you approve them.

## Start a campaign

Add a file `reviews/<name>.yaml` to the repository (on GitHub: *Add file* → *Create new file*):

```yaml
title: Warehousing terms, first review
description: Before we approve these terms, please check that each means what you'd expect.
deadline: 2027-01-31
reviewers: ["@alice", "@bob"]   # optional; mentioned in the tracking issue
terms:
  module: warehousing           # any of: module, status (e.g. draft), ids: [picking, packing]
```

Commit it (through a pull request, as usual; the checks report mistakes such as an unknown module).
When it is merged:

- the website gets a **Reviews** page, and a page for the campaign listing every term with
  **Looks good** and **Needs a change** buttons. Terms under review show a banner. Visitors see which
  terms they have already answered.
- the **Review campaigns** workflow opens a **tracking issue** that mentions the reviewers and shows a
  table of verdicts per term.

Send the reviewers the campaign's page. [Taking part](../domain-experts.md) explains what they see.

## Ask with review cards

Experts check faster than they write. With `cards: true`, the campaign's page asks about each term in
short questions, each answered with **Yes**, **No** or **Not sure**:

| Question | Comes from |
|---|---|
| *Is every Pallet a Loaded thing?* | what termloom's [reasoner](../engineers/reasoner.md) works out from the rules of the class that models the term, but no statement says directly; *Why ask?* shows the steps |
| *Is a Pallet a kind of Shipping unit?* | its broader terms |
| *Can something be both a Pallet and a Container?* | the classes its class never overlaps with |
| *Does the definition say what you mean by Pallet?* | its definition |

Terms with a question of the first kind come first: surprises hide in what follows from the rules.

```yaml
title: Shipping in questions
deadline: 2027-03-31
cards: true
terms:
  module: shipping
```

Each answer is a verdict on the term, with the question in it. An answer that agrees with the vocabulary
(*Yes*, or *No* to "can something be both") counts as *Looks good*; one that doesn't as *Needs a
change*, which goes to the steward like any other; a comment is welcome, but not needed. A person's
latest answer to each question counts. A term without questions (no definition, no broader term) gets
the usual buttons.

## While it runs

Each verdict is its own small issue. The triage workflow counts it in the tracking issue's table.

- *Looks good* without a comment is thanked and closed.
- *Needs a change* and *Not sure* go to the module's steward like other feedback; handle them as in
  [Handle feedback](feedback.md).
- A person's latest verdict on a term replaces their earlier ones (with review cards: their latest answer
  to each question).

## End it

After the deadline the workflow closes the tracking issue with a summary. To end it earlier, add
`closed: true` to the file. Then approve the terms that passed: change their status to *approved* in
the [editor](editor.md)'s table view, several at once.

```bash
termloom github reviews list     # the campaigns, their terms and their state
```
