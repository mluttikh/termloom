# Let an assistant propose changes

*For everybody who works with an AI assistant, and for the stewards who review what it proposes.*

An assistant that [knows the vocabulary](agents.md) and finds a missing synonym or a definition that confuses people can propose a change, if you
let it. Start the server with `--allow-proposals`:

```bash
claude mcp add termloom -- termloom -C /path/to/your/vocabulary ai serve --allow-proposals
```

The assistant then has one more tool, `propose_change`. It changes a term's definition, name, broader term,
synonyms or related terms, adds a new term as a draft, or changes sentences in an [article](#a-change-to-an-article). The change is made as a suggestion from the website
is, from the files as they are committed, so it has the same form a steward reviews.

The proposal becomes a **commit on a new local branch**, `proposal/<what it does>`, for example
`proposal/add-a-synonym-to-cross-dock`. Nothing else changes:

- not the files you are working in, nor what you have staged;
- not the branch you have checked out, nor the default branch: a proposal is never written to an existing
  branch;
- nothing is pushed.

The commit says why the change is needed, in the assistant's words, and that an AI assistant proposed it
(`Updated-using: AI`). termloom's checks run on the project as the proposal leaves it, and the assistant is
told what they find. Read the branch (`git diff main proposal/...`), change it if you like, and push it and
open a pull request when it is good, or delete it (`git branch -D proposal/...`). From there it is reviewed
like any other change.

At 20,000 terms a proposal takes about 15 seconds, most of it termloom's checks; on a few hundred, a second.

## What keeps proposals clean

- **No second branch on a retry.** An assistant can give each proposal a `request_id` of its own, such as a
  UUID. When it calls again with the same one (after a timeout, say), it gets the branch the first call made;
  the commit carries the id as `Termloom-Request:`. The same id for a different proposal is refused.
- **No near-duplicates.** Before a new term is proposed, the server looks for terms with nearly the same name or
  other name, as the editor does when you add one: the same words in another order or form, or one or two
  letters different. A proposal for *Pallett* gets *Pallet* back, with its definition, and nothing is made.
  The assistant can still propose it with `force`, saying in `why` how it differs.
- **No personal data or secrets.** A proposal is committed and read by reviewers, so one with an e-mail
  address, an access token, a key or a password in any of its texts is refused. The answer says which field,
  not what was found.

## What the change rests on

An assistant can say where it has it from, with `source` and `quote`:

```json
{"kind": "change", "term": "euro-pallet", "what": "definition",
 "text": "A flat wooden pallet of 800 by 1200 mm that conforms to EN 13698-1.",
 "source": "@en-13698-1, clause 3", "quote": "flat wooden pallets of 800 mm x 1200 mm",
 "why": "The definition didn't name the standard."}
```

- **It can't make up a source.** A name that has no file in the project is refused, also in the new words of an article.
- **The term gets the source,** with a new definition and with a new term. With other changes it is only in the message of the commit.
- **A web address stays a remark** in the commit. Only a person makes it a [source](../stewards/sources.md) of the project.
- **You see whether the quote is there.** termloom looks in what the project keeps of the source. When `lookups.sources` is on, it also looks on the page of the source. The commit says what it
  found: the quote is there, it isn't there, or it couldn't check.
- **Without a source** the commit says *Source: none given*.

This is the only time that the server visits a website. It opens only the address in a source's own file, never one that the assistant gives: a harmful text could otherwise
make an assistant send something out with an address.

## A change to an article

With `kind: article` an assistant proposes new words for some sentences of an article, for example after a
definition changed:

```json
{"kind": "article", "article": "shipping/euro-pallet",
 "changes": [{"replace": "A Euro pallet carries 1,500 kg.", "with": "A Euro pallet carries at most 1,500 kg."}],
 "why": "The definition now says that it is a maximum."}
```

- It changes only those words, and only when they are in the article exactly once. For the words as the file has
  them, `get_article` has `source: true`.
- It can't touch what stands at the top of the file, between the lines `---`. So an assistant can't say that
  somebody [checked the article](../stewards/articles-keep-right.md#who-checked-it).
- After you merge it, the article still says that it may be out of date, until a person has read it and says that it holds.
