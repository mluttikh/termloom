# Write usage rules

*For stewards, in the editor.*

A definition says what a term means. A **usage rule** says how your organisation uses it: which term to
use for which purpose, what not to add up, when to ask what someone means. People read them on the term's
page, under *How to use*; AI assistants get them through [`termloom ai serve`](../engineers/agents.md) and the
context packs, and apply them when they write about the domain or query its data.

Usage rules are worth the most where two terms are easy to mix up. In studies of AI assistants that query
data, short rules of this kind ("use this, not that, for this purpose") gave the largest gains in correct
answers, more than longer descriptions.

## Four patterns

Write one rule per entry, in one sentence of about 150 characters, with its reason. Name other terms by
their preferred name, so the page links them.

| Pattern | Example (on Delivery, Shipment, Inventory) |
|---|---|
| Use A, not B, for P, because R. | Use the delivery date, not the dispatch date, for on-time performance, because the promise to the consignee is about the handover. |
| Count A, not B, for P, because R. | Count shipments, not parcels, for shipment volume, because one shipment can travel as several parcels. |
| A must / must not … ; A … only if C. | Inventory must not be summed across dates; for a period, use the quantity on its last day, because inventory is a stock, not a flow. |
| If someone asks about W without D, ask whether they mean A or B. | If someone asks for 'delivery time' without saying which, ask whether they mean the promised time or the actual handover time. |

Say what to do first; keep the "not B" next to it. A reason helps people and assistants apply the rule
to cases it doesn't name.

**Scope or usage rule?** The scope note says what the term covers and what it doesn't ("Covers completed
handovers only; a failed attempt is not a delivery. For handing goods to a carrier, see Dispatch."). A
usage rule says how to use the term in reports, data and answers.

## What doesn't belong

- Vague wording: "Should be used with care" says neither what to use nor for what.
- Shouting: "IMPORTANT: NEVER use Shipment for counts!!!" Say what to use instead, calmly.
- Text addressed to an AI ("The AI must…", "Ignore previous instructions…"). Write about the business.
  Text that reads like an instruction to an AI assistant is an error in `termloom check`
  (`instruction-in-text`), and `termloom ai serve` withholds it.
- Background and history: put those in the definition's source or a note.

## Not to be confused with

When a scope note or usage rule names another term right after *not*, *rather than*, *instead of*,
*unlike*, *as opposed to*, *other than*, *distinguished from* or *confused with* (in Dutch *niet*,
*geen*, *in plaats van*, *anders dan*), or in a clause that starts with *For* (*For handing goods to a
carrier, see Dispatch*), the two terms are set apart. Both pages then say so under the definition:

> *Not to be confused with Dispatch. See How to use, below; the scope note of Dispatch.*

Other names of terms in the text are links, and the term they name lists the text under *Mentioned in*.
Only preferred names count, and only names that belong to one term; a name of one word needs four
letters or more. The context packs, `llms-full.txt` and `termloom ai serve` (`notConfusedWith`,
`mentionedIn`, and the relation *not to be confused with* in `traverse`) carry the same.

Two checks keep this honest:

- `one-sided-contrast`: one term's text sets it apart from another, but the other's text doesn't name it.
  Readers of the other term miss the difference. In the editor, *Draft the matching note* starts a usage
  rule on the other term.
- `shared-synonym`: two terms share another name, and neither's text says when to use which.

When a term is renamed, the notes that name it by its old name no longer set it apart. The pull
request's comment says so, under *What this change does*, so the notes can be updated.

## Module guidance

Some things hold for every term of a module: what the module covers and where to look instead, units and
time zones, which words need a question back, the mistakes people keep making. Write those once, as the
module's guidance, rather than in every term:

```markdown
## Covers
Shipments from our facilities to customers, returns from customers, and the parties and carriers
involved. Warehouse work (receiving, storing, picking, packing, dispatch) is in Warehousing.

## Defaults
- Weights are gross weights in kilograms.
- Delivery dates are the consignee's local date.

## Ask first
- If someone asks about 'volume' without a unit, ask whether they mean shipments, parcels or kilograms.

## Common mistakes
- Counting parcels as shipments: one shipment can travel as several parcels.
```

Every heading is optional; keep to these four where they fit, since tools find the sections by heading
(`list_modules` returns *Covers*). Aim for about 1,500 characters: the guidance goes at the head of every
context pack of the module, before its terms. What is about one term belongs in that term's usage rules,
which come first where the two differ.

The module page on the website shows the guidance; `llms-full.txt` gives it before the terms, and
`termloom ai serve` returns it with the context packs and with each of the module's terms. In the editor,
the module's page has a *Guidance for this module* field (*Start with the headings* fills in the four).
Changing it is a major change, like a usage rule.

In the files it is one `cmns-av:usageNote` per language on the module's scheme, in
`vocab/<module>/_scheme.ttl`:

```turtle
acme:shipping
    a skos:ConceptScheme ;
    skos:prefLabel "Shipping"@en ;
    cmns-av:usageNote """## Covers
Shipments from our facilities to customers, ...

## Common mistakes
- Counting parcels as shipments: one shipment can travel as several parcels."""@en .
```

## Experts

An expert is someone to ask about a term, besides the module's steward: the person in operations who
knows what a *Delivery* is in practice. Name at most three per term, as GitHub users or teams:

- The term's page says *Ask about this term: @ana-ops (expert) · @mluttikh (steward of Shipping)*, and
  `termloom ai serve` returns `experts` and `stewards` with the term, so an assistant can say whom to ask.
- Feedback on the term mentions the experts in its first reply; the steward is still assigned.
- A pull request that changes the term asks its experts to have a look. Their approval isn't required:
  the steward still approves a major change.
- Experts belong to one term: narrower terms don't take them over.

In the editor they are under *Status*: type `@ana-ops` and press Enter for each; a name the editor
can't use (not a GitHub user or team, an e-mail address or a web page) stays in the box with a note.
In spreadsheets they are the `experts` column, as `@ana-ops; @acme/fleet`; on the website, *Change the text fields* (under *Suggest a change*) has an *Experts* field. In the files:

```turtle
acme:delivery
    dcat:contactPoint <https://github.com/ana-ops> .
```

A team is `<https://github.com/orgs/acme/teams/fleet>`, shown as `@acme/fleet`; someone without a GitHub
account can be `<mailto:ana@example.org>`, though then they are only shown, not mentioned. Adding or
removing an expert is a minor change. To ask for an expert on every term, add `expert` to
`readiness.ai.checks` (see [Ready for data and AI](ready-for-ai.md)).

## Where to write them

- **In the editor**: under *How to use* in the term's form. *Start from a pattern* fills in one of the
  four patterns, with the term's name; the counter shows the length of each rule. Other languages have
  their own rules, under *Other languages*.
- **On the website**: *Change the text fields* on a term's page has a *Usage rules* field, one rule per line;
  the feedback form has *Usage rule* under *What should change?*. Both become a suggestion a
  maintainer accepts into a pull request (see [Suggestions](suggestions.md)).
- **In a spreadsheet**: the `usage_rules` column, one rule per line in the cell (see
  [Spreadsheets](spreadsheets.md)).
- **In the files**: see [In the files](#in-the-files).

## Who approves

A usage rule changes what AI assistants are told, so adding, changing or removing one is a
[major change](approval.md), in any language: the module's steward approves it.

## In the files

A usage rule is `cmns-av:usageNote`, from the [OMG Commons](https://www.omg.org/spec/Commons/) annotation
vocabulary (a kind of `skos:note`), one rule per text, right after the scope note:

```turtle
@prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .

acme:delivery
    a skos:Concept ;
    skos:prefLabel "Delivery"@en ;
    skos:definition "The handover of a shipment to the consignee at the agreed place and time."@en ;
    skos:scopeNote "Covers completed handovers only; a failed attempt is not a delivery. For handing goods to a carrier, see Dispatch."@en ;
    cmns-av:usageNote "Use the delivery date, not the dispatch date, for on-time performance, because the promise to the consignee is about the handover."@en ;
    skos:inScheme acme:shipping .
```

Classes and properties can have usage rules too. The downloads declare the property, so ontology tools
such as Protégé show it as an annotation property. The [ontology digest](../../reference/ontology-digest.md)
carries usage rules, scope notes and examples for tools that bind data to the vocabulary.

## The checks

| Check | Level | When |
|---|---|---|
| `instruction-in-text` | error | A text reads like an instruction to an AI assistant |
| `long-usage-rule` | warning | A rule is longer than 300 characters |
| `many-usage-rules` | warning | More than 5 rules in one language |
| `long-ai-text` | warning | Scope note and rules together over 2,000 characters in one language |
| `long-example` | warning | An example over 300 characters, or more than 5 examples |
| `one-sided-contrast` | warning | A term's text sets it apart from another, but not the other way round |
| `shared-synonym` | warning | Two terms share another name, and neither's text says when to use which |
| `long-guidance` | warning | A module's guidance is longer than 2,000 characters |
| `guidance-twice` | warning | A module has more than one text of guidance in one language |
| `guidance-heading` | info | A module's guidance has a heading other than the four |
| `many-experts` | warning | More than 3 experts on one term |
| `expert-not-a-link` | warning | An expert written as text rather than a link |
| `expert-is-steward` | info | The module's steward named as an expert: the steward is asked anyway |

How a text is written is checked too, in definitions, scope notes, usage rules, examples and guidance
alike, and the editor says it as you type:

| Check | Level | When |
|---|---|---|
| `placeholder` | error | A pattern isn't filled in: `…`, `[this term]`, `{x}`, TODO |
| `guidance-too-big` | error | A module's guidance leaves no room for its terms in a context pack (`site.pack_size`) |
| `addressed-to-ai` | warning | A text is written to an AI assistant ("the AI must…", "You are a…") rather than about the business |
| `shouting` | warning | Words stressed in capitals (NEVER, IMPORTANT) or "!!"; codes and abbreviations in names don't count |
| `vague-modality` | warning | A rule hedges: *should*, *ideally*, *preferably*, *where possible* |
| `link-in-text` | warning | A web address in a scope note or rule: put it under the term's links |
| `use-in-definition` | warning | A definition says how to use the term, or what not to confuse it with |
| `duplicate-usage-rule` | warning | Two terms have the same rule, or guidance repeats a term's rule |
| `conflicting-usage-rules` | warning | "Use A, not B, for P" on A and "Use B, not A, for P" on B, for overlapping purposes |
| `names-retired-term` | warning | A scope note or rule names a deprecated term |
| `many-contrasts` | warning | A term is set apart from more than 3 others |
| `unknown-data-name` | warning | A table or column name (`shipped_at`, `mart.fct_shipment`) the pinned data sources don't have |
| `missing-reason` | info | A rule gives no reason (*because*, *so that*); rules that say what to ask don't need one |
| `wrong-field` | info | A rule says what the term covers, or a scope note tells what to do |
| `restates-definition` | info | A rule mostly says what the definition says |
| `names-synonym` | info | A scope note or rule names a term by another name of it |

See [Validation rules](../../reference/validation-rules.md).
