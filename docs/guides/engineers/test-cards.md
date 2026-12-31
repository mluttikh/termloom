# Test cards

*For those who model the ontology, and for the domain experts who check it.*

A test card is one plain sentence about what the ontology must say: *Every Pallet is a Shipping
unit*, *No Pallet is a Container*, *Every Shipment has shipper exactly 1 Shipper*. Domain experts can
write and read them; termloom checks them on every change, in `termloom check`, in pull requests,
in the editor and on the website.

Where a [competency question](competency-questions.md) asks what the data can answer, a test card
states what the model itself must say. Write the test first, then model until it holds: in a study
with 25 novices, testing first raised the correctness of their ontologies from 62% to 88%
([Keet, Davies and Ławrynowicz, 2018](https://arxiv.org/abs/1812.06015)).

They belong to *Try it*, the last of the [five steps](../../concepts/pipeline.md), but you can write them as soon as you know what must be
true.

## Write them down

In the module's questions file, `questions/<module id>.yaml`, next to the questions:

```yaml
- test: Every Pallet is a Shipping unit
- test: No Pallet is a Container
- test: Every Shipment has shipper exactly 1 Shipper
- test: Every Shipment contains unit a Shipping unit
- test: Road is a Transport mode
```

Names are the names on the website: labels in any language, other names, or the identifier.
Capitals, articles and a full stop don't matter, and plurals are fine (*All pallets are shipping
units*, *at least 2 Pallets*).

After the subject you may also name a class or property of an ontology that you use read-only, such as your
[foundation](foundation.md): *Every Loading is a Planned Act*. A name that you use yourself means your own.

## The sentences termloom understands

| Sentence | Holds when |
| --- | --- |
| Every *X* is a *Y*, All *X*s are *Y*s, Every *X* is a kind of *Y* | *X* is a kind of *Y*, directly or through other classes. For terms: *X* is a narrower term of *Y*. |
| No *X* is a *Y*, No *X*s are *Y*s | *X* and *Y*, or classes they are kinds of, are declared never to overlap. |
| Every *X* *property* a / some / at least *n* / at most *n* / exactly *n* / only *Y* | The rules of *X*, or of a class it is a kind of, say so. *Y* may be left out, and may be a broader class than the rule's. |
| Every *X* has *property* | As above, for a property whose name is a noun: *Every Shipment has gross weight*. |
| *individual* is a *Y* | One of the individual's types is *Y*, or a kind of *Y*. |

## Outcomes

Each test gets one of four outcomes, as in test-driven ontology development, rather than pass or fail:

- **Holds** (✓): what the files say makes it so. *Why* lists the steps, each linked to the page of
  what it is about: *Euro pallet is a kind of Pallet. Pallet is a kind of Shipping unit.*
- **Doesn't follow yet** (–): nothing says so yet. That is what to model next, not a failure.
- **Contradicts the ontology** (✗): the files say the opposite; adding it would give a class that can
  never have members. *Why* shows the statements that say so. A warning in `termloom check`.
- **Can't be checked** (!): a name in it isn't in the ontology yet, or termloom doesn't understand the
  sentence. For a name that isn't there yet, it says what to make: *There is no class called "carrier" yet*.
  That is a note in `termloom check`, so you can write the tests first; look there too when you
  mistyped a name. A sentence that termloom doesn't understand is an error (rule `test-card`).

On a pull request, the checks' comment lists the tests whose outcome the change changes, and new
tests with their outcome (`termloom diff`). While you edit a class in the editor, *What this change does* says when your change makes a test hold,
contradict the ontology, or no longer follow. `termloom guide` counts the cards that are true, and names the others. The
module's *How far it is* page on the website (`m/<module>/progress.html`) lists the tests with their outcome and why.

## How far the checks go

termloom checks test cards with what it knows from the files themselves: the classes each class is
a kind of, which ones never overlap, and the rules (restrictions) of each class and of the classes it
is a kind of. That is fast enough to run on every change in the editor. It doesn't run a full OWL
reasoner: a test that only follows from, say, an equivalence or a property chain doesn't follow yet
here, even when [`termloom check --only reasoner`](../../reference/commands.md) would show it does.
