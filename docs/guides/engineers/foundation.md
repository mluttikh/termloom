# Build on a foundation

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
termloom foundation        # the choices, and what the project has now
termloom foundation cco    # BFO with the Common Core Ontologies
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

Your project keeps the version that it has, also when you upgrade termloom.

## Give your classes a place

In the editor, type a name at *Subclass of*. Your own classes come first, then those of the foundation. On the command line, use the
class's identifier:

```bash
termloom add-class --module logistics --label Pallet --subclass-of cco:ont00000995    # Material Artifact
```

- **Only your most general classes need a place.** When *Pallet* is a Material Artifact, *Euro pallet* is one too.
- **A class without a place is fine.** termloom doesn't warn about it. No place is better than a wrong one.
- **`termloom validate` finds contradictions.** The most important distinction in BFO is between what exists as a whole at any moment (a
  *continuant*, such as a pallet, a role or a weight) and what happens (an *occurrent*, such as a transport). Nothing is both. So when
  *Shipment* is a Material Artifact and also a Planned Act, termloom reports that it can never have members. Then the word
  covers two ideas: the goods, and moving them. Make two classes.

## Change or remove it

```bash
termloom foundation iof     # another one
termloom foundation none    # none any more
```

termloom removes a copy only when nothing refers to it. Otherwise it names the files that do, and changes nothing.

## Licenses

BFO and IOF Core have the license [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and the Common Core Ontologies have the BSD 3-Clause
license. Each copy names its makers and its license at the top: leave that there. termloom doesn't publish the copies
on your website, apart from what the web editor needs to offer their classes.

For another ontology, such as gist or DOLCE, see [Build on other ontologies](external.md).
