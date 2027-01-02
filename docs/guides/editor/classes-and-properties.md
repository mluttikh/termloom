# Make classes and properties

*For those who model the ontology, in the editor.*

This is for a project with an [ontology](../engineers/ontology.md). Is it new to you? First do
[part 5 of the tutorial](../../getting-started/tutorial/5-ontology.md), and read
[which terms become a class](../../concepts/terms-and-classes.md#which-terms-become-a-class). Each word on the forms has a question mark, and is
explained in full in [The building blocks](../../concepts/building-blocks.md).

Click **Ontology** at the top of the tree. It has the module's classes as a tree, and its properties as a
list. Saving, moving, deleting and undoing work as for terms.

| What you make | Start from |
| --- | --- |
| A class for a term that your questions name | **Make a class** under *What to do next*, on the module's page |
| A class for another term | **+ The class**, at the top of the term's form |
| A term for a class | **+ The term**, at the top of the class's form |
| A property of a class | **Add a property**, under *More actions* on the class's form |
| A member of a class | **+ Individual** under *Members* on the class's form. Has it no members yet? Then click *Another field…* and choose *Members* first |

## A class for a term

A word that is a term and a class has two tabs under its name: *The term* and *The class*. Each is a form with its own identifier and
status. The tree at the left goes along: the terms beside *The term*, and the classes beside *The class*. The other way round, **Ontology**
above the tree opens the class of the term that is open.

**Save** writes both. You can switch while you work: your changes stay, and a dot on a tab says that its view has some. What you change in
the name or the definition of the term shows in the class at once, if the class had the same. **Undo changes** undoes both.

Has the word no class yet? Then the tab is **+ The class**. It says when a class is useful, and **Make the class** opens its form, with the
names and the definition of the term. If the broader term has a class, the new class starts below it. Keep it there only if every member is one: every
return shipment is a shipment, but a proof of delivery isn't a delivery. Nothing is saved until you click **Add class**.

**+ The term** does the same for a class without a term. Saving the new term also writes the link in the class's file.

A module without an ontology has no tabs.

## A class

Besides its name and definition, a class has the term that it models, its broader classes (*Subclass of*), the
classes that it never overlaps with (*Disjoint with*), and its
[rules and full definition](rules-and-definitions.md). The rules of broader classes are listed below its own,
because they hold here too.

A class with a term has the term's name and definition, and changes with them. If you give the class another name, it keeps that one. **Write a separate definition** gives it one of its own;
**Use the term's definition** goes back. See [Terms and classes](../../concepts/terms-and-classes.md).

What a class doesn't have yet, such as a rule, is beside **Add**, below the form ([more](screen.md#what-the-form-shows)).

**Checks on data (SHACL)** say what data about its members must contain to be accepted, such as *tracking
number: exactly 1, text*. *Start from the rules* drafts them from the class's rules. They are
saved in `shapes/` ([more](../engineers/shacl.md#checks-on-data-for-a-class)).

## A property

First choose what it is: a *relationship* links to other things, and a *value* is a text, a number, a date or
the like.

- *Domain* is the class that has it. *Range* is what it links to, or the kind of value. Both give conclusions
  and refuse nothing: [Domain and range](../engineers/ontology.md#domain-and-range).
- The characteristics, such as *Transitive* and *Symmetric*, each say what they mean. They and the next ones are beside **Add** until
  the property has one.
- *Inverse of*, *Equivalent to* and *Disjoint with* name other properties.
- A *Property chain* gives properties that together imply this one: a shipment *has vehicle*, which *has
  driver*, so the shipment has that driver. A chain may use the same property twice.

## Members of a class

**Members** shows what is in the class: its individuals, and the terms that are its values.

Is the class a list of words, such as the transport modes? Choose the term they are under at *Its values are the terms under*. Every term under
it is then a value of the class, also one that you add later, and rules can use it. You don't make an individual for it as well. See
[Values of a class](../engineers/ontology-rules.md#values-of-a-class).

**+ Value** then adds a term there. For particular things, such as carriers, use **+ Individual**.

Do you make an individual with a word that is a term already? Then the editor asks: *Is this one particular thing in the world, that you want to
record facts about?* A carrier or a warehouse is. A word in a list is not: choose **No, the term is enough**, and the editor goes to the class, where
you say where its values are.

**A value that exists twice**, as a term and as an individual, can become one. Choose **Make it one…** in the class's *Members* or on the individual, or
**Use a term instead…** in the individual's *More actions* when their names differ. The editor shows first what changes:

- The rules and properties that use the individual use the term.
- A name that the term doesn't have becomes another name of it.
- The individual goes. If it was approved before, or data uses it, it stays as an old identifier that points to the term.

An individual with facts of its own stays: it is a particular thing. Queries of questions and example data aren't changed; `termloom check` says when
a question has no answer any more.

## An individual

One particular thing, such as the carrier *Speedy Freight*. It has classes (*Is a*) and values, each a property
with its value. The form offers the properties that are meant for its classes first. A relationship links to
another individual, and a value must fit the property: a date looks like `2026-12-06`.

*Same as* names the same thing under another name. *Different from* names individuals that are surely other
things.

Classes, properties and individuals can also have other names, a comment and
[sources](../stewards/sources.md#on-a-term).

## What the editor checks

While you type, it checks whether the class can still have members, and explains it when not: *This class can
never have members: has shipper must have at least 2 Shipper, and at most 1.* It also says when your change
makes another class impossible, such as a narrower class that inherits a rule. `termloom check` makes the
same check (`unsatisfiable-class`). A full OWL [reasoner](../engineers/reasoner.md) finds more.

## Files written elsewhere

Files from Protégé or another tool often say more than the form has fields for, such as a second comment. The
form lists that in words under **Other facts**, where you can remove it. To change it, use the file or the
other tool.

Saving changes only what you changed. Names may be `rdfs:label` or `skos:prefLabel`, and the editor keeps what
the file uses. A problem that was already in the file is a warning, and doesn't stop you from saving.

The fields have the names of the OWL and RDF standards, as in Protégé. ⌘K also finds them by an everyday word:
*links to* leads to *Range*.
