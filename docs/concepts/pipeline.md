# From words to an ontology

Most vocabularies don't start as ontologies, and many never need to become one. termloom goes from a list of words to an
ontology in five steps. Each module goes at its own pace, and may stop as soon as it is useful enough.

| Step | The question it asks | When it is in place, you can |
| --- | --- | --- |
| [**1. Purpose**](#1-purpose) | Who is this for, and what must it answer? | Decide which words belong here |
| [**2. Words**](#2-words) | What do people call these things, and what do they mean? | Say the same thing with the same word |
| [**3. Order**](#3-order) | Which is a kind of which, and what has to do with what? | Browse, search and classify documents |
| [**4. Classes and rules**](#4-classes-and-rules) | Which of these things do you record facts about? | Describe data, and check it |
| [**5. Try it**](#5-try-it) | Does it answer the questions, with real or example data? | Trust it to answer questions across systems |

The steps are a good order of work and not a rule: nothing is locked. New words often come up while you make classes, and an
imported file may start in the middle. Whether people *agree* on a term is something else again: that is its
[status](statuses.md), and you can ask for a [review](../guides/stewards/reviews.md) at any moment.

The [tutorial](../getting-started/tutorial/1-create.md) goes through all five with a small example: parts 1 and 2 have the first
three steps, and [part 5](../getting-started/tutorial/5-ontology.md) the last two.

## The five steps

### 1. Purpose

Write one or two sentences that say what the module covers, and what it leaves out. For an ontology, also write two or three
questions that it must answer, in the words of the people who ask them: *Which carrier handles a shipment?* They show which words and
classes you need, and later whether you are done.

*How:* the new-module dialog asks for both. Later, use the module's guidance ([Covers](../guides/stewards/module-guidance.md#module-guidance))
and [its questions](../guides/engineers/competency-questions.md).

### 2. Words

Collect the words that people use, and give each a definition of a sentence or two: what kind of thing it is, and what sets
it apart from others of that kind. Add the other names that people use for the same thing. Two teams that use one word for two things
need two terms.

*How:* [add a term](../guides/editor/add-a-term.md), or [import a spreadsheet](../guides/stewards/spreadsheets.md).

**You may stop here** if people only need to look words up.

### 3. Order

Give a term its broader term: a pallet is a kind of shipping unit. Link terms that have to do with each other but where neither is a
kind of the other: a shipment and its carrier. Some terms need neither.

*How:* *Broader* and *Related* on the term's form, or the columns `broader` and `related` in a spreadsheet.
[Broader term](building-blocks.md#broader-term) and [related term](building-blocks.md#related-term) say when to use which.

**You may stop here** if people use the words to find and classify things. A module of *shared words* is now complete.

### 4. Classes and rules

This is the hardest step. A term is a word with its meaning; a class is a kind of thing that you record facts about. So ask of each
term that your questions name:

- **Do you record facts about each one?** For each shipment you record its weight, its date and its carrier. Make *Shipment* a class.
- **Is it a value that you pick from a list?** Of *road*, *rail* and *sea* you record nothing else. They can stay terms.

Then say how the classes belong together. The verb in the question is often the relation: a shipment *has carrier* a
carrier. Last come the rules: what is always true, such as *every shipment has exactly one shipper*.

Most terms never become a class, and that is fine. [Terms and classes](terms-and-classes.md) says how the two differ.

*How:* [make classes and properties](../guides/editor/classes-and-properties.md) in the editor, or
[build an ontology](../guides/engineers/ontology.md) with commands.

### 5. Try it

Give the ontology a little example data and see whether it answers the questions. Write
[test cards](../guides/engineers/test-cards.md) for what must be true: *No pallet is a container*. An ontology is finished when it
answers the questions that it was made for, not when it has a certain number of classes. termloom asks the questions again on
every change, so it stays that way.

*How:* [make the questions checkable](../guides/engineers/competency-questions.md#make-them-checkable), and link it to
[your real data](../guides/engineers/data.md).

## The guides for each step

`termloom guide` says which step is next in your project.

| Step | Guides |
| --- | --- |
| **1. Purpose** | [Add a module](../guides/editor/whole-module.md#add-a-module) · [say what it covers](../guides/stewards/module-guidance.md#module-guidance) · [write its questions](../guides/engineers/competency-questions.md) |
| **2. Words** | [Import a spreadsheet](../guides/stewards/spreadsheets.md) · [add a term](../guides/editor/add-a-term.md) · [translations and drafts by AI](../guides/engineers/ai.md) |
| **3. Order** | [Change many terms at once](../guides/editor/whole-module.md#many-terms-at-once) · [see how terms are connected](../guides/editor/connections.md) · [link to other vocabularies](../guides/editor/link-vocabularies.md) |
| **4. Classes and rules** | [Make classes and properties](../guides/editor/classes-and-properties.md) · [write rules](../guides/editor/rules-and-definitions.md) · [build an ontology with commands](../guides/engineers/ontology.md) · [build on other ontologies](../guides/engineers/external.md) |
| **5. Try it** | [Make the questions checkable](../guides/engineers/competency-questions.md#make-them-checkable) · [test cards](../guides/engineers/test-cards.md) · [run a reasoner](../guides/engineers/reasoner.md) · [link it to data](../guides/engineers/data.md) |

## What others call it

Books and tools have names for what you have at each point. These are the usual ones, but not everybody draws the lines in the same
place:

| You have | Often called |
| --- | --- |
| Words with a definition | *Glossary*, or *controlled vocabulary* when everybody must choose from them |
| Also broader and narrower terms | *Taxonomy* |
| Also related terms and other names | *Thesaurus* |
| Also classes, relations and rules | *Ontology* |
| An ontology with data about real things | *Knowledge graph* |

The first four live in termloom. The data stays in your own systems.

The order of the steps leans on Jessica Talisman's
[Ontology Pipeline](https://jessicatalisman.substack.com/p/the-ontology-pipeline-refreshed), which goes from a controlled vocabulary, through
a taxonomy and a thesaurus, to an ontology and a knowledge graph. termloom differs in two ways: the questions come first, and you
may go back or skip ahead.

## The aim of a module

Each module can say what it is for, in `ontology.yaml`:

```yaml
modules:
  - id: shipping
    title: Shipping
    path: vocab/shipping
    aim: ontology
```

- **`vocabulary`**: shared words. People use the same words, with the same meaning. Steps 1 to 3 are enough.
- **`ontology`**: also classes, relations and rules, to record facts with. All five steps.

You can leave the aim out. A module with classes, properties, questions or test cards is then an ontology, and any other module
is shared words. Changing the aim is a [major change](../guides/stewards/approval.md): the module's steward approves it. `check` says
so when a module of shared words has classes (rule [`aim-behind`](../reference/validation-rules.md#aim-behind)).

The aim decides two things: the editor shows the *Ontology* tab, and the guide goes on after step 3. It doesn't hide any
field of a term and doesn't switch off any check.

## What to do next

```bash
termloom guide                # every module; or: termloom guide shipping
```

The guide looks at what is in a module, and names at most three tasks that are most useful now. A module's page in the editor
starts with the same list. Nobody sets anything for it: it reads the files, and measures how far each step is. `termloom guide shipping`
also says for each question whether it has an answer, and why not. The website shows the steps of a module on its *How far it is*
page (`m/<module>/progress.html`), and those of all modules on `progress.html`.

You can answer some of its questions where they stand, on the module's page:

- **Is every return shipment a shipment?** *Yes, always* makes the one class a subclass of the other. If that would contradict the
  ontology, it says why and changes nothing.
- **What does a carrier have to do with a transport mode?** *Make a relation* opens the form of a new property with the domain
  and range filled in; *The other way round* swaps them.
- **Which of these terms become a class?** *Make a class* opens the form with the term's name and definition.

Each of them can also have a no: *No*, *No relation needed* or *Keep it a term*, with a reason if you like. The guide then
doesn't ask it again, of you or of anyone else: the answers are in `guide/<module>.json`, and are reviewed with your other
changes, as a minor change. The page lists them under *answered with no*, where *Ask again* takes one back.

The guide helps you to begin, and doesn't know your field. In a test on ontologies of others, the questions named about four
in ten of the classes that people made in the end.
