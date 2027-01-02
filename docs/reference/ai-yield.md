# How AI suggestions fare

The columns of [AI suggestions](../guides/engineers/ai.md) in the report of `termloom ai record yield`.

The report has a row for each of the eight kinds of suggestion:

| Column | What it counts |
|---|---|
| First pass | Of what the AI answered, the share that passed termloom's own checks. The rest never reaches a person: a synonym that is already another term's name, a broader term that would make a loop |
| Offered | Suggestions offered for review: issues, and questions added to the questions files |
| Accepted, Declined, Waiting | Issues accepted, closed without, and still open; a question counts as accepted once it has a query |
| Changed first | Accepted after a steward changed the draft in the issue |
| Acceptance | Accepted, of accepted and declined |
| Used in the editor | Drafts used in `termloom edit` and saved as drafted |
| Discarded in the editor | Drafts discarded in `termloom edit`, and why: `5 (3 too vague, 2 wrong meaning)` |
| Still as accepted | Of the AI text accepted, the share nobody has changed since |

The issues are read from GitHub, with `GITHUB_TOKEN` or the GitHub CLI's login; without them, the columns
that depend on them show `?`. The workflow **AI suggestions** adds the table to the summary of every run,
and runs once a week (Mondays) for the table alone. The first pass is counted for runs that open issues or
add questions; drafts asked for in the editor are counted only when they are saved.
