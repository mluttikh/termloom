---
title: "Decision: one term per container size"
about:
  - container
  - twenty-foot-container
  - forty-foot-container
summary: Why the vocabulary has a term for each container size instead of one term with a size.
---
# Decision: one term per container size

**Decided** in December 2026 by the steward of Shipping.

## The question

Should the vocabulary have one term, [[container]], with the size as a separate field, or a term
for each size?

## What we decided

A term for each size: [[twenty-foot-container]] and [[forty-foot-container]], both narrower than
[[container]].

## Why

- Carriers price and book by size. A booking for "a container" without its size can't be planned.
- Data that records a container's size can then say which term it is, without a separate size field
  that may disagree with it.
- A forty-foot container counts as two twenty-foot equivalent units (TEU), which reports use:
  $\text{TEU} = n_{20} + 2\,n_{40}$.

## What it means

Use [[container]] only when the size really doesn't matter, such as in a rule that holds for every
container. In a booking, an invoice or a report, name the size.
