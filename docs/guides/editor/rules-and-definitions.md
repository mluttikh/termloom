# Write rules and full definitions

A **rule** says what is true of every member of a class: *every shipment has exactly one shipper*. A
**full definition** says what makes something a member: *a shipment by road is a road shipment, and nothing
else is*. If you doubt which one you need, choose a rule. The building blocks explain
[both](../../concepts/building-blocks.md#rules) and the mistakes that people make with them.

## Rules and full definitions

A rule is a line with three parts:

1. a property, such as *has shipper*
2. how many: *at least one*, *only*, *exactly*, *at least*, *at most*, *is* (one particular value) or *itself*
3. what: a class, a kind of value, or an individual

Read *Means:* below it. It says in a sentence what you wrote. Is that what you meant?

**Mind the word *only*.** *Carries only pallets* is also true of something that carries nothing. Add *at least
one* if there must be some.

**Combine…** beside a class turns it into a group: *all of*, *any of*, *not*, *one of these individuals*, or a
rule about a property. So the value of a rule can be *Shipper or Consignee*. Groups can hold other groups.
Beside a kind of value, it adds *limits*: a lowest and highest value, a number of characters, or a pattern,
such as *whole number, at least 26*. The *Range* of a value property has the same limits.

**As text** shows the same rule in Manchester syntax, as in Protégé: `hasShipper some (Shipper or Consignee)`.
The names are suggested while you type (Tab or Enter picks one), and a mistake is explained when you pause.
**In words** goes back.

Rules that you don't change are saved exactly as they were. Parts that the editor has no rows for are shown in
words, and kept.

## Keys, and kinds that make up a class

- **Key**: properties whose values together identify a member, such as a shipment's tracking number.
- **Disjoint union of**: kinds that together make up the class, without overlap. Every member is exactly one
  of them.

## What this change does

A change in one place can have consequences in another. When you change what something is a kind of, its
rules, what it never overlaps with, or a property's domain or range, the form lists them, the most important
first:

- [test cards](../engineers/test-cards.md) with another outcome: *The test "No Pallet is a Container" now
  contradicts the ontology.*
- what it is now, or no longer, a kind or a member of: *Pallet is now also a kind of Asset.*
- the rules that come with that: *Every Pallet now also has a rule from Asset: has owner some Person.*
- the classes that it now never overlaps with, or may overlap with again
- how many narrower classes and members change with it
- for a property, what now counts as a member: *Every Shipment with "has carrier" now counts as a Road
  shipment.* So also a shipment by sea

**Why?** under a line gives the steps: *1. Pallet is a kind of Container. 2. Pallet and Container never
overlap.*

When you change only names, definitions or a status, there are no such consequences, and no list.
