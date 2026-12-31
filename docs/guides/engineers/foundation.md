# Build on a foundation

*For ontology engineers, at the command line and in the editor.*

A **foundation** is a general ontology under your own. It says which basic kinds of things there are, such as things, events,
roles and information, and your classes get a place in it: a *Pallet* is a kind of *Material Artifact*, a *Loading* is a kind of
*Planned Act*. Such an ontology is called a **top-level ontology** or upper ontology. A **mid-level ontology** adds classes that many fields
share, such as *Organization* and *Vehicle*.

It is a choice. By default a project has no foundation, and most vocabularies don't need one.

## When it helps

Choose a foundation when:

- your data must be combined with that of partners who build on the same one;
- a customer or a regulator asks for it;
- several teams each make a part, and the parts must fit together later.

Leave it out when:

- you make a list of shared words, without classes and rules;
- the ontology serves one application;
- nobody has time to learn the basic distinctions.

You can also choose one later. Many people report benefits, but few studies have measured them. Finding the right place for a
class takes practice, and experts disagree about it too.

## Choose one

```bash
termloom external foundation        # the choices, and what the project has now
termloom external foundation cco    # BFO with the Common Core Ontologies
```

| Name | What it is | Suits |
|---|---|---|
| `bfo` | The Basic Formal Ontology (BFO), an international standard: ISO/IEC 21838-2 | Fields with a middle layer of their own, such as biomedicine, or people who know BFO well |
| `cco` | BFO with the Common Core Ontologies (CCO) | Most projects that want a foundation |
| `iof` | BFO with IOF Core, of the Industrial Ontologies Foundry | Manufacturing, supply chain and maintenance |

Do you doubt between them? Take `cco`: BFO alone has no classes as familiar as *Organization*. For a new project, `termloom init --foundation cco` does it at once.

The command writes the setting `foundation` in `ontology.yaml`, puts the copies in `external/`, and lists them under `external`. Commit all of
that. The copies come with termloom, so nothing is downloaded. They keep names, definitions, examples, notes and
the links between the classes, in English. Other rules of these ontologies aren't in the copy.

Your project keeps the version that it has, also when you upgrade termloom. When termloom comes with a newer one, `termloom external update cco --dry-run`
shows what it would change for your classes. See [Move to another version](external.md#another-version).

## Give your classes a place

In the editor, click in the empty field *Subclass of*. You see about twenty **starting points**: the classes of the foundation that people
need most, in groups such as *What happens* and *Places and times*. Each has a short explanation in plain words, and under it the classes
above it: Material Artifact is a kind of *material entity → independent continuant → continuant → entity*. Once you choose a class, its
formal definition appears under the field.

Or type, to search all classes. Your own come first, then those of the foundation. Everyday words work too:

| You type | You find | Because |
|---|---|---|
| company | *Commercial Organization* | It is the name for a company there |
| customer | *role* | Somebody is a customer for a while, and stays a person or an organization |
| shipment | *object aggregate*, *Act of Cargo Transportation* | People use the word for the goods, and for moving them |
| delay | Nothing | No class fits. Try a more general word, or leave the field empty |

A word that you type leads to a class that your class may be a *kind of*. It isn't another name for it, so read the explanation before you choose.

### Where does it belong?

Do you not know which class to take? Choose *Where does it belong?* under the field. It first shows classes that fit your
class's name, or what its definition begins with: "A building in which …" leads to *Facility*. Is it none of those? Then it asks at most four questions, with examples:

| Question | It separates |
|---|---|
| Does it happen, or is it there? | A delivery from a pallet |
| Can you copy it, and still have the same one? | An order from the paper that it is printed on |
| Is it only there because something or somebody else has it? | A weight and the role of shipper from a pallet and a company |
| What is it? | Things that people made, people, organizations, groups, buildings, spaces, paths and other matter |

What happens and what is information each get one other question instead of the last ones: does somebody do it on purpose, and what does it do?

**Is it a list of kinds?** Such as *Transport mode* or *Pallet type*. That is an answer to the first question, and the advice is to leave *Subclass of*
empty. A foundation is about single things and events, and one transport mode, "road", is a kind that many shipments have. Often the kinds are better off
as terms, in a list that your data takes its values from.

You can go back to every answer. **Not sure** is an answer too: you then see what is certain so far, or the advice to leave the field empty for now.
At the end you see the class, and what follows from it: what the members are, what it can never be as well, and how the definition can begin.
The class may be too general. Open *kinds of* below it to go down step by step: *Facility*, *Transportation Facility*, *Airport*. Nothing changes in the form until you choose the class.

!!! example "Shipper"

    A shipper is there, a copy of it is another one, and it is only there because a company has it: it is a *role*. What follows is that the
    members of your class are roles, not companies. Do you mean the companies that send goods? Then the class belongs under *Organization*, and *Shipper*
    is what they are for a while. Both are possible, but not in one class.

!!! warning "One class for two things"

    *Haulier: the company, or the trade name on the truck*. A company is there by itself, a name is something that is said or written, and nothing can be both.
    When you give the narrower classes *Company* and *Trade name* their places, and also give *Haulier* one, termloom says so before you save. Leave *Haulier* itself
    without a place, or make two classes of it.

    No check can see that a place is *wrong* when nothing contradicts it. So try the class on one example from your data.

The questions are a help, not a judge. People who know BFO well also choose differently at times.

### On the command line

Use the name of the class:

```bash
termloom add class Pallet --module logistics --subclass-of "Material Artifact"
```

Do you have a *Spacecraft* of your own? Then the name alone means yours, and `"cco:Spacecraft"` the one of the foundation.

The relations of the foundation go the same way. A relation of your own can be a more specific one:

```bash
termloom add property loads --module logistics --kind object --domain Loading --subproperty-of "has participant"
```

- **Only your most general classes need a place.** When *Pallet* is a Material Artifact, *Euro pallet* is one too.
- **A class without a place is fine.** termloom doesn't warn about it. No place is better than a wrong one.
- **`termloom check` finds contradictions.** The most important distinction in BFO is between what exists as a whole at any moment (a
  *continuant*, such as a pallet, a role or a weight) and what happens (an *occurrent*, such as a transport). Nothing is both. So when
  *Shipment* is a Material Artifact and also a Planned Act, termloom reports that it can never have members. Then the word
  covers two ideas: the goods, and moving them. Make two classes.
- **It also looks at relations.** *Has participant* is only for what happens. When you put *tells about*, a relation of a report, under it, termloom
  warns that [nothing can ever have that relation](../../reference/validation-rules.md#broader-property).
- **[Test cards](test-cards.md) can name the foundation's classes**: *Every Loading is a Planned Act*.

## What others get

Your own files name a class of the foundation by its number only, such as `cco:ont00000995`. Others can't read that, so everything that leaves the
project says more:

- **On the website**, the page of a class has *All the way up*: Euro pallet, Pallet, Material Artifact, and so on to *entity*, with the version
  of the foundation.
- **Every RDF download** has the names of the classes that you use and of those above them, and the version. So does the file of one
  class, and the file that [`termloom convert to protege`](protege.md) makes. Other tools show *Material Artifact*, also without termloom.

Two more downloads are there only when the project has a foundation:

| File | For whom |
|---|---|
| `<prefix>-with-import.ttl` | Who opens it in Protégé or runs a reasoner, and wants all classes and rules of the foundation. The tool downloads the foundation itself, in the version of your copy |
| `<prefix>-without-foundation.ttl` | Who doesn't use the foundation. Every statement that refers to it is gone. That includes a whole rule when one part refers to it, because half a rule says something else |

```bash
termloom convert to with-import -o logistics.ttl
termloom convert to without-foundation -o logistics.ttl
```

In the second file, a class can lose its only place: *Pallet* isn't a kind of anything there. *Euro pallet* is still a kind of *Pallet*.

## Change or remove it

```bash
termloom external foundation iof     # another one
termloom external foundation none    # none any more
```

termloom removes a copy only when nothing refers to it. Otherwise it names the files that do, and changes nothing.

## Licenses

BFO and IOF Core have the license [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and the Common Core Ontologies have the BSD 3-Clause
license. Each copy names its makers and its license at the top: leave that there. termloom doesn't publish the copies
on your website, apart from the names above and what the web editor needs to offer their classes.

For another ontology, such as gist or DOLCE, see [Build on other ontologies](external.md).
