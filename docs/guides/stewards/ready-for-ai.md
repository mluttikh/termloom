# Ready for data and AI

*For stewards, in the editor and on the website.*

People who build reports and AI assistants that answer questions about your data both lean on the
vocabulary: they pick the term whose name fits and trust its definition. They do well when every term has a
definition, a name that spells its words out, other names that point to that one term only, a note that
sets it apart from a term with a similar name, texts about the business, an owner, and an approved status. `termloom guide --ai` checks exactly that, for every term, class and property, and
says how far each module is.

## The checks

| Check | Passes when |
|---|---|
| `definition` | It has a definition in the main language (for a class or property, a comment counts too) |
| `names` | Its name has no abbreviations: no acronyms such as *SKU* or *ETA*, no short forms such as *qty* or *Qty.*. An abbreviation is fine when the vocabulary says what it means (another term has it as its name or other name), or when the project allows it. A name that is only an acronym fails: spell it out, and keep the acronym as an other name |
| `synonyms` | None of its other names is the name or other name of another term, anywhere in the vocabulary |
| `datatype` | A value (datatype property) says what type it is |
| `owner` | Its module has a steward |
| `approved` | Its status is approved |
| `ai-checked` | Text that AI drafted and nobody named has checked (a proposal through [`termloom ai serve`](../engineers/agents.md)) is checked once the term is approved. Text accepted from an AI suggestion or in the editor was checked by the person who accepted it |
| `disambiguated` | A term with the same name or other name as another term, or a name with the same words (*Shipping container* and *Containers, shipping*), says in its own scope note or usage rules when to use it rather than the other, so it is [not to be confused](usage-rules.md#not-to-be-confused-with) from its side too |
| `clean-text` | Its texts are written about the business: no [placeholder, words in capitals, or text written to an AI assistant](../../reference/validation-rules.md#texts-and-what-ai-assistants-read) |
| `guidance` | The module as a whole: it has [guidance](module-guidance.md#module-guidance) in the main language, within its budget (no `long-guidance` or `guidance-too-big`). It counts once in the module's score; it isn't about any one term, so it doesn't decide whether a term is ready |
| `expert` | Only when `checks` names it: the term has an [expert](module-guidance.md#experts) of its own (`dcat:contactPoint`); experts of broader terms don't count |
| `prefixes` | The project as a whole: each namespace has one prefix in all files. It shows, but doesn't count in the score |

Retired terms (deprecated or withdrawn) aren't checked. Well-known short forms such as *ID*, *ISO*, *URL*
and *VAT* are allowed already.

The **score** is the share of the checks that pass, over every term, class and property. A term is
**ready** when it passes every check; a module is complete when all of its are. In the tree, a branch is
ready only when every term in it is.

## See it

- **Command line**: `termloom guide --ai` for every module, `termloom guide --ai fleet` for one.
  `--format markdown` gives a table, `--json` the checks that each term, class and property misses.
- **Editor**: each module's page shows its score and, per check, how many miss it. Each number opens
  **Find and filter** showing them; the filter *Ready for AI* is there too, and the Workspace has a queue
  *Missing details for data and AI*.
- **Website**: each module's *How far it is* page has a panel *Ready for data and AI* with the same checks; each number
  opens Find and filter in the website's editor. It also lists the module's branches (each top term with
  everything below it) and how many terms in each aren't ready. *How far the vocabulary is* (`progress.html`) shows the
  project's score; the home page and the menu *Subjects* lead to it. And `api/readiness.json` has the checks each term, class and property misses, for tools.
- **Pull requests**: the *Ontology checks* workflow adds the table to its summary.

The editor, the command line and the website use the same checks, so they show the same numbers.

## A badge

Every build writes `badges/ai-ready.svg`: the project's score, green from 90%, yellow from 70%, and red
below that or below the minimum. Put it in the repository's README:

```markdown
![Ready for data and AI](https://your-site.example/badges/ai-ready.svg)
```

## Choose the checks and a minimum

In `ontology.yaml`:

```yaml
readiness:
  ai:
    checks: [definition, names, synonyms, owner, approved]   # leave out to use every check
    minimum: 80        # the lowest score (percent) the Ontology checks workflow accepts
    allow: [SKU, ETA]  # abbreviations your names may use
```

With a minimum, `termloom guide --ai` ends with exit code 1 when the score is below it, and the
*Ontology checks* workflow fails. `--minimum 90` overrides it for one run. Start low, and raise the
minimum as the gaps close.
