# Semantic layer, context layer, context graph: where termloom fits

Many products now promise that an AI assistant will understand your business. They use new words for it, and not all in
the same way. This page says what the words mostly mean, which part termloom does, and when you need something else.

**In short:** termloom is where people write down what words mean, agree on it, and keep it right. It gives the result to
readers, to data teams and to AI assistants. It doesn't calculate with data, and it doesn't learn meanings by itself.

## The words

| Word | What it mostly means | In termloom |
| --- | --- | --- |
| **Ontology** | In the standards: concepts, with classes, properties and rules (OWL). In some products: business objects linked to tables, sometimes with actions | The first kind, [as far as you want to go](pipeline.md). Tables are linked [through a manifest](../getting-started/with-data.md). There are no actions |
| **Semantic layer** | Metrics, dimensions and joins over tables, defined once, from which a program makes SQL | Not in termloom. A data team describes its tables elsewhere, for example with [varda](https://mluttikh.github.io/varda/), and links them to the terms |
| **Context layer** | All that an assistant needs to know besides the data: meaning, rules, metrics, who may see what | The meaning and the rules for its use, [served to assistants](../guides/engineers/agents.md). Nothing about who may see what |
| **Context graph** | Mostly: a record of decisions, so that an earlier one can be found again. Some use it for any graph that feeds an assistant | Only for the words: every change of a term has its review and its reason on GitHub. An assistant doesn't get those yet |

## What people decide, and what a program finds

Large data platforms now keep two kinds of knowledge apart. One is official: somebody wrote it and somebody else approved
it. The other is found by a program in queries and documents. The official kind goes first.

termloom is about the first kind. An AI assistant may [propose a change](../guides/engineers/agents.md), and it stays a
proposal until a person accepts it. What assistants looked for and didn't find is a list for the stewards, and not a new
definition. The reason is that a wrong definition does more harm than a missing one: readers and assistants trust it.

## When something else fits better

| What you need | What fits better |
| --- | --- |
| One place that calculates every metric, for all reports | A semantic layer, such as Cube, MetricFlow or the one in your data platform |
| A list of all tables in the company, found by scanning databases | A data catalogue, such as DataHub or OpenMetadata |
| Business objects on which people and programs carry out actions | An operational ontology, such as that of Palantir Foundry |
| A memory for an assistant, filled from conversations and documents | A graph memory, such as Graphiti or Cognee |

For other tools to edit a vocabulary, see [Is termloom for you?](../getting-started/for-you.md)
