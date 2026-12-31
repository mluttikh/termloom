# AI suggestions

*For stewards, once it is switched on: in the editor on your own computer, at the command line or on GitHub.*

An AI model can draft the dull parts of vocabulary work: definitions for terms that have none,
other names, translations, a place in the hierarchy, terms that may be duplicates, new terms found in
a document, and competency questions. termloom treats these as suggestions, like those from
people. They are marked as made by AI and go through the normal review, and a person decides. Nothing
is merged on its own.

## Switch it on

AI is **off** unless the project switches it on, because the AI service receives the terms it is
asked about: their names and definitions, and those of their broader and narrower terms. Choose the
provider in `ontology.yaml`:

```yaml
ai:
  provider: anthropic          # or openai: any OpenAI-compatible server
  model: claude-opus-5-5       # the default for anthropic
  key: ANTHROPIC_API_KEY       # the name of the environment variable with the key
```

- **anthropic** uses Anthropic's Claude models. Install termloom with the SDK:
  `pip install 'termloom[ai]'`. On your own computer, `ant auth login` signs in without a key;
  otherwise set the key in the variable named by `key`.
- **openai** works with any server that speaks the OpenAI chat API: OpenAI, Azure OpenAI, or a model
  in your own network with Ollama or vLLM (`url: http://localhost:11434/v1`). The terms then never
  leave your organisation. Set `model` too.

The key is never in `ontology.yaml`, only the name of the variable that holds it. termloom refuses a
setting that looks like a key.

## On the command line

```bash
termloom ai suggest definition "Last-mile delivery"   # one term
termloom ai suggest definition --module shipping      # every term in the module without one
termloom ai suggest synonyms Pallet
termloom ai suggest translations --module shipping --lang nl
termloom ai suggest broader "Euro pallet"
termloom ai suggest usage Dispatch                    # usage rules that set it apart from a look-alike
termloom ai suggest usage --module shipping           # every term without a usage rule that has a look-alike
termloom ai suggest duplicates --module shipping
termloom ai suggest terms --module shipping --from tender.md
termloom ai suggest questions --module shipping --write
```

Each prints its suggestions and changes nothing. `--limit` (default 20) caps how many terms or
suggestions it asks for. Then:

- **`--issues`** opens each suggestion as a feedback issue, labelled `ai-suggestion`, in the same form
  as suggestions from the website. Stewards see them in the editor (tagged *AI*) and on GitHub. Adding
  the label `accepted` turns one into a pull request, as for
  [any suggestion](../stewards/suggestions.md). The pull request says it was drafted by AI, and nobody is
  credited as its author.
- **`--write`** (questions only) adds the questions to `questions/<module>.yaml`, without a query yet,
  under a comment saying they were drafted by AI. Review them in the pull request like any change.

termloom checks every answer against the vocabulary before showing it:

- a broader term must exist and must not create a loop;
- a synonym must not be another term's name;
- a new term must not already be in the module;
- a usage rule must name one of the terms termloom offered as look-alikes, be at most 300 characters,
  and pass the [checks on how texts are written](../../reference/validation-rules.md#texts-and-what-ai-assistants-read): no placeholder,
  capitals, text to an AI, hedging, link or instruction.

For `usage`, termloom picks the terms people may mix a term up with (one with the same or a similar name,
one whose notes name it already, a sibling with a similar definition) and asks only for rules that set them
apart, in the patterns of [Write usage rules](../stewards/usage-rules.md): "Use A, not B, for P, because R".
The AI is told to use only what the definitions and notes say. A usage rule changes what AI assistants are
told, so accepting one is a major change, like any usage rule.

Possible duplicates are picked first by shared words in names and definitions. The AI judges only
those pairs, so the whole vocabulary isn't sent. A document for `terms` may be text, Markdown or HTML,
up to 300,000 characters. Split a longer one; termloom never cuts it off silently.

## On GitHub

The workflow **AI suggestions** (`.github/workflows/ai-suggestions.yml`) runs `termloom ai suggest
--issues` from the *Actions* tab. Choose a task and a module or term. It needs `ai` in
`ontology.yaml` and the key as a repository secret, named as in `ai.key`. Once
`ai` is there, `termloom upgrade` adds the workflow to the project.

## In the editor on your computer

With `ai` switched on, `termloom edit` adds *Draft a definition*, *Suggest other names*, *Suggest a
broader term* and *Draft translations* to a term's form, also while you create a new one. Each draft
is shown as an *AI draft*; nothing is saved until you save the
form. The editor on the website doesn't offer this, because it would need the key in the browser. There, AI
suggestions arrive as feedback issues.

Each draft is a tracked suggestion:

- It shows what it would change: in a definition, the words it takes out are struck out and the words
  it puts in are underlined.
- Beside it is the checks' verdict: *Passes the checks*, or what the checks and the definition's hints
  would say once it is kept (*It uses the name it defines*).
- **Keep** fills the field. **Edit** fills it and puts the cursor in it: once you change the text it is
  yours, and it isn't marked as AI's. **Discard** asks why (wrong meaning, too vague, too long, not our
  style, already there, another reason).
- **Compare three drafts** asks for three different definitions, side by side.
- Other names and translations come as a list to tick: untick what you don't want, see what the field
  becomes, and keep the rest at once.

The reasons for discarding are counted when you save, in `provenance/_discarded.yaml`: how many of each
kind and why, with no text and no names.

## Where AI text came from

When a person accepts text that AI drafted, termloom keeps a record of it: which term and field (name,
definition, other name, broader term, usage rule) and language, the exact text, the model, the task, where it came from
and who accepted it, and when. It happens when an AI suggestion's issue is accepted, when a draft used in the
editor is saved, and when an assistant proposes a change through [`termloom ai serve`](agents.md). The records of
the terms in `vocab/shipping/pallet.ttl` are in `provenance/vocab/shipping/pallet.yaml`, committed with the
change.

The website marks the text on the term's page, *Drafted by AI (model): the definition. Accepted by … on …*,
and so do its JSON, `llms-full.txt` and the answers of `termloom ai serve`. The mark stays while the text is
exactly as accepted: **a person who edits the text makes it theirs**, and the mark goes, without anyone
removing the record. A draft that a steward changed in the issue before accepting it is recorded as edited
and isn't marked either.

Commits that bring in AI text end with `Updated-using: AI`. On every pull request, the check *Where AI text
came from* (`termloom ai record check`) fails when such a commit brought in text that is still there and has
no record: AI text then can't arrive unmarked by accident. Projects made before this check existed can copy
the step from a new project's `.github/workflows/ontology-checks.yml`.

```bash
termloom ai record list     # the AI-drafted text that is still as accepted
termloom ai record prune    # remove the records of text people have since changed
```

## How well it works

`termloom ai record yield` shows, for each of the eight kinds of suggestion, how AI suggestions fare in
your project:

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

## Good to know

- Check facts, not just wording. A fluent definition can still be wrong for your organisation.
- The drafts follow the module's own style: termloom sends a few existing definitions as examples.
- The service may decline a question. termloom then says so and changes nothing.
