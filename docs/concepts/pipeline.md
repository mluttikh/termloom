# The ontology pipeline

Most vocabularies don't start as ontologies, and many never need to become one. termloom treats the
step from a list of words to a knowledge graph as a ladder that each module climbs at its own pace.
Each step adds one kind of structure, and is useful on its own:

| Stage | What it adds | Useful for |
| --- | --- | --- |
| **Vocabulary** | Agreed names and definitions | Saying the same thing with the same word |
| **Metadata standard** | Statuses and a steward; definitions everywhere | Using the terms in forms, fields and reports |
| **Taxonomy** | Broader and narrower terms, in one tree | Navigation, filters, classifying documents |
| **Thesaurus** | Synonyms, related terms, translations, links to other vocabularies | Search, and working across languages and systems |
| **Ontology** | Classes and properties with rules, driven by competency questions | Describing things in data, and checking that data |
| **Knowledge graph** | Real data that answers the questions | Answering questions across systems |

## The stage is explicit

Each module says where it is, in `ontology.yaml`:

```yaml
modules:
  - id: shipping
    title: Shipping
    path: vocab/shipping
    stage: ontology
```

The stage is a decision, made by the module's maintainers, and changed like anything else: in a pull
request. termloom doesn't move a module up by itself. `validate` does say so when a module has more than its stage
says, such as broader terms for most terms of a *vocabulary* (rule
[`stage-behind`](../reference/validation-rules.md#stage-behind)).

A stage says which structure a module has. It says nothing about how good or how agreed the terms are: that is
the [status](../guides/editor/describe-a-term.md) of each term. You don't have to take the steps one by one. If you write
broader terms and translations from the first day, start at *thesaurus*.

termloom does three things with the stage:

- **The editor offers what the stage needs.** A vocabulary's form has names, other names, definitions
  and status; a taxonomy's adds the broader term; a thesaurus's adds related terms, search-only names,
  history notes and links; an
  ontology gets the *Ontology* tab with classes and properties. A field that a term already uses is
  always shown, so nothing in a file is hidden. People who only need a glossary aren't confronted with
  OWL.
- **Checks come when they matter.** Some [validation rules](../reference/validation-rules.md) start at
  a stage: a term with only one narrower term is worth a look in a taxonomy, not in a glossary;
  missing translations matter in a thesaurus; a property without a domain and range matters in an
  ontology.
- **Readiness says what the next stage needs.** For each module, termloom lists the checks of its
  own stage and the next one, with what is missing.

## What to do next

```bash
termloom guide                # every module; or: termloom guide shipping
```

The guide looks at what is in a module, and names at most three tasks that are most useful now. A module's page in the editor
starts with the same list. Nobody sets anything for it: it reads the files, and measures five steps:

| Step | The question it asks |
| --- | --- |
| **1. Purpose** | Who is this for, and which questions must it answer? |
| **2. Words** | What do people call these things, and what do they mean? |
| **3. Order** | Which is a kind of which, and what has to do with what? |
| **4. Classes and rules** | Which of these words do you want to record facts about? |
| **5. Try it** | Can it answer the questions, with real or example data? |

You can answer some of its questions where they stand, on the module's page:

- **Is every return shipment a shipment?** *Yes, always* makes the one class a subclass of the other. If that would contradict the
  ontology, it says why and changes nothing.
- **What does a carrier have to do with a transport mode?** *Make a relation* opens the form of a new property with the domain
  and range filled in; *The other way round* swaps them.
- **Which of these terms become a class?** *Make a class* opens the form with the term's name and definition.

Each of them can also have a no: *No*, *No relation needed* or *Keep it a term*, with a reason if you like. The guide then
doesn't ask it again, of you or of anyone else: the answers are in `guide/<module>.json`, and are reviewed with your other
changes, as a minor change. The page lists them under *answered with no*, where *Ask again* takes one back.

A module with only shared words needs the first three. The other two appear when it has a question or a class. The steps are a good
order of work and not a rule: nothing is locked, and new words often come up while you make classes.

Going from words to classes is the hardest part, so the guide helps most there. It starts with the terms that your questions
name, and asks of each: is it a kind of thing that you record facts about, such as each shipment with its weight and date, or a
value in a list, such as a mode of transport? For two classes whose terms are broader and narrower it asks "Is every return
shipment a shipment?" The questions give you a start and not the whole list: in a test on ontologies of others, they named
about four in ten of the classes that people made in the end.

## Readiness

```bash
termloom readiness            # every module; or: termloom readiness shipping
```

```text
Warehousing: Taxonomy, next thesaurus
-------------------------------------
  Taxonomy (this stage)
    ✓ Every term has a broader term, or is a top term (15 of 15 terms)
    ✓ At most 12 top terms (5 top terms)
    · No term with only one narrower term (1 found) (advice)
        Distribution centre (acme:distribution-centre)
  Thesaurus (next stage)
    ✓ Other names are recorded (12 of 15 terms have other names)
    ✓ Related terms are linked (7 of 15 terms have related terms)
    ✓ No other name is the name of another term
    ✓ Names and definitions in every language (en, nl) (15 of 15 terms)
  Ready for the thesaurus stage. Change the module's stage in ontology.yaml.
```

The same list is on the module's *How far it is* page on the website (`m/<module>/progress.html`, linked
from the stage on the module's page) and in the editor. `progress.html` shows every module's stage side
by side. Checks marked *advice* are
worth doing but don't hold a module back. What each stage checks:

- **Metadata standard:** every term has a definition and a status; no definition repeats the term's
  own name; the module has a steward.
- **Taxonomy:** every term has a broader term or is a top term; advice: at most 12 top terms, and no
  term with a single narrower term.
- **Thesaurus:** other names and related terms are recorded; no other name is the name of another term;
  names and definitions in every language of the project.
- **Ontology:** competency questions are written down; the ontology has classes, each with a
  definition; every property says what it is used for and what its value is; no class that can never
  have members.
- **Knowledge graph:** every competency question has a query that answers it; advice: example data
  that shows the ontology in use.

## Why competency questions

An ontology is finished when it answers the questions it was made for, not when it has a certain
number of classes. Writing those questions down first keeps the modelling focused, and checking them
on every change keeps it honest. See [Competency questions](../guides/engineers/competency-questions.md).
