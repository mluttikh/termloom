# Run a reasoner

*For ontology engineers, at the command line and on GitHub.*

termloom has two reasoners. **Its own**, built in, runs with every check, with nothing to install. A
**full OWL reasoner** (HermiT, through ROBOT, a Java tool) finds everything, with `termloom check --only reasoner`.

## termloom's own reasoner

`termloom check`, the pull request's checks, the website build and the editor while you type all
work out what follows from the ontology, not only what the statements say directly:

- the classes each class is a kind of, through its rules (*some*, fixed values), full definitions,
  what properties are used for and their values (domain and range), sub-properties, property chains and
  transitive properties: *Every Parcel has shipper something; anything with "has shipper" is a
  Shipment*, so every Parcel is a Shipment;
- the classes individuals are members of, through their types and values;
- classes that can never have members, and individuals that contradict the ontology, however they
  come about through these (rules `unsatisfiable-class` and `individual-classes`).

Each comes with the statements that make it so:

```text
ERROR    Driver (acmeo:Driver): can never have members, because: Every Driver: employs some Person. Anything with "employs" is a Company. Driver is a kind of Person. Person and Company never overlap.
```

[Test cards](test-cards.md) hold through it too, and the editor's *What this change does* lists what
now follows (*Parcel is now also a kind of Shipment*), each with *Why?*. It is an OWL EL reasoner, the
kind ELK is, written for termloom: at 20,000 terms it classifies every class in about 0.15 seconds,
and works out what one change does in under 0.1 seconds.

It reads *or* where it leads to a class, as in a full definition: when *Bulky load* is exactly a load that is long or wide, every
long load is one. It leaves out *only*, any other *or*, *not*, *at most* and counts above one; termloom's checks still find the
common clashes of those (counts that contradict each other, an *only* that never fits). For the rest,
run the full reasoner.

## A full OWL reasoner

An **OWL reasoner** such as HermiT finds every case, however it comes about: through an *only* rule
three classes up, a union, or an individual that ends up in two classes that never overlap through
them. termloom runs one and explains what it finds in sentences.

```text
ERROR    Shipment (acmeo:Shipment): can never have members (HermiT), because: every Shipment has a rule, has shipper: exactly 1 Shipper; every Shipper is a Party; nothing is both a Party and a Shipper.  [vocab/shipping/_ontology/Shipment.ttl]
ERROR    The ontology contradicts itself (HermiT), because: Acme Shipping is a Shipper; nothing is both a Party and a Shipper; every Shipper is a Party.  [vocab/shipping/_individuals/acme-shipping.ttl]
```

The reasons are the statements that together cause the problem. Change or remove one of them; usually
the newest one is the mistake. A contradiction is serious: from a contradiction anything follows, so
other tools may draw nonsense from the data.

## Set it up on your computer

The reasoner runs in [ROBOT](https://robot.obolibrary.org), a Java tool. You need:

1. **Java** 11 or newer, for example from <https://adoptium.net>, or `brew install openjdk`.
2. **robot.jar** from <https://github.com/ontodev/robot/releases>.

Then:

```bash
export ROBOT_JAR=~/tools/robot.jar     # or: termloom check --only reasoner --robot ~/tools/robot.jar
termloom check --only reasoner
```

termloom finds Java through `JAVA_HOME`, on the `PATH`, or where Homebrew puts it on a Mac. If you installed ROBOT's `robot` script
instead, termloom uses that.

## Which reasoner?

| | HermiT (default) | ELK |
|---|---|---|
| Handles | all of OWL | most rules; it ignores *only*, *at most* and *not*, and handles counts only partly |
| Speed | fine for thousands of classes | fast for hundreds of thousands |

Choose with `--reasoner elk`, or for the project with `reasoner` in `ontology.yaml`. HermiT doesn't
handle dates and other values outside OWL 2's datatypes (`xsd:date`, `xsd:gYear`, ...). termloom
treats those as plain text for the reasoner, so they never stop it; the reasoner only can't draw
conclusions about the values themselves.

The reasoner reads the whole project as `termloom convert to protege` makes it: terms, classes, properties and
individuals. It also reads the copies of [external ontologies](external.md): their broader classes,
domains, ranges and what never overlaps, but not their other rules. A class of theirs that can never
have members is a warning, and doesn't stop your pull request: only its makers can repair that.

## On every pull request

```yaml
reasoner: hermit   # or elk
```

in `ontology.yaml` switches on the **Reasoner** workflow (`.github/workflows/reasoner.yml`). It runs
the reasoner on every pull request that changes the vocabulary, and marks the files with problems, like
the ontology checks. It installs Java, and downloads ROBOT from GitHub and checks its checksum.
Once the setting is there, `termloom upgrade` adds the workflow to the project. On company runners without internet access, see
[GitHub in your company](../admins/company-github.md).

## Reasoner or checks on data?

A reasoner works with the ontology's rules, which say what is true. A shipment without a shipper isn't
a mistake for a reasoner: it concludes that there is a shipper, nobody wrote it down. To catch data
that is incomplete, use [checks on data](shacl.md#checks-on-data-for-a-class).
