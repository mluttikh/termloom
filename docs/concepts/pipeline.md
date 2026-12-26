# The ontology pipeline

Most vocabularies don't start as ontologies, and many never need to become one. termloom goes from a list of words to an
ontology in five steps. Each module goes at its own pace, and may stop where it is useful enough:

| Step | The question it asks | Useful for |
| --- | --- | --- |
| **1. Purpose** | Who is this for, and which questions must it answer? | Knowing which words belong here |
| **2. Words** | What do people call these things, and what do they mean? | Saying the same thing with the same word |
| **3. Order** | Which is a kind of which, and what has to do with what? | Navigation, search, classifying documents |
| **4. Classes and rules** | Which of these words do you want to record facts about? | Describing things in data, and checking that data |
| **5. Try it** | Can it answer the questions, with real or example data? | Answering questions across systems |

People in the field have names for a vocabulary at each point: a list of terms with definitions is a *controlled vocabulary*, with
broader and narrower terms it is a *taxonomy*, and with related terms and other names a *thesaurus*.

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
is shared words. Changing the aim is a [major change](../guides/stewards/approval.md): the module's steward approves it. `validate` says
so when a module of shared words has classes (rule [`aim-behind`](../reference/validation-rules.md#aim-behind)).

The aim decides two things: the editor shows the *Ontology* tab, and the guide goes on after step 3. It doesn't hide any
field of a term and doesn't switch off any check. It says nothing about how agreed the terms are either: that is the
[status](../guides/editor/describe-a-term.md) of each term.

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

A module with only shared words needs the first three. The steps are a good
order of work and not a rule: nothing is locked, and new words often come up while you make classes.

Going from words to classes is the hardest part, so the guide helps most there. It starts with the terms that your questions
name, and asks of each: is it a kind of thing that you record facts about, such as each shipment with its weight and date, or a
value in a list, such as a mode of transport? For two classes whose terms are broader and narrower it asks "Is every return
shipment a shipment?" The questions give you a start and not the whole list: in a test on ontologies of others, they named
about four in ten of the classes that people made in the end.

## Why competency questions

An ontology is finished when it answers the questions it was made for, not when it has a certain
number of classes. Writing those questions down first keeps the modelling focused, and checking them
on every change keeps it honest. See [Competency questions](../guides/engineers/competency-questions.md).
