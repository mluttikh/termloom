# Does the hierarchy help an assistant, and do the classes?

A vocabulary in termloom can have names, definitions and usage rules only. It can also have a hierarchy of terms, and classes with rules.
This measures what each of those adds to the right answers of an AI assistant. There are 30 questions about the vocabulary of a made-up
company that rents out machines: 64 terms, 15 classes and 9 properties.

The model has the real `termloom ai serve`, for the same vocabulary in three ways:

| | What is in the files |
| --- | --- |
| `words` | Names, definitions and usage rules |
| `terms` | Also the broader term of each term |
| `classes` | Also classes, properties and their rules |

Every answer is a number, so it is right or wrong without anybody judging it. A model may also say that it doesn't know; the report counts
that separately. The questions are of four kinds:

| Kind | Questions | What leads to the answer |
| --- | --- | --- |
| words | 8 | A definition or a usage rule is enough |
| named | 8 | The hierarchy, and each definition on the way names its broader term: *a compactor with a flat plate* |
| unnamed | 8 | The hierarchy, and a definition on the way doesn't name it: *cuts a narrow ditch for cables and pipes* |
| classes | 6 | Only a class or its rule says it: *exactly 2 signatures* |

**Look at each kind by itself.** The total depends on how many questions of each kind there are, which is a choice. For *classes* the answer
is only in the way `classes`, so the other two can't know it. *Named* and *unnamed* say most about a real vocabulary. How often a
definition names its broader term differs much:

| Vocabulary | Terms with a broader term and a definition | The definition names the broader term |
| --- | --- | --- |
| Dutch tenders | 26 | 24 (92%) |
| Space objects | 18 | 16 (89%) |
| Acme Logistics, the example | 27 | 14 (52%) |
| Dutch trains | 111 | 19 (17%) |

```bash
uv run python bench/hierarchy.py                                  # how many answers it takes; nothing is asked
uv run python bench/hierarchy.py --run --model claude-haiku-5-5     # asks, through Claude Code
uv run python bench/hierarchy.py --report
```

`--run` works as in [the other measurement](../README.md): on your Claude plan, until 50% of a limit is used (`--most`).

Know this when you read a result:

- **Who made the tool wrote the vocabulary and the questions.** They were fixed before any model saw them, and a test works most answers out
  from the vocabulary.
- **Some places in the hierarchy are the company's own choice.** *Cleaning* is a penalty and a *generator* isn't a powered machine. Who
  reads only the definitions has to guess there.
- **The vocabulary is small.** The context packs of its two modules hold all of it. In a large vocabulary, finding the narrower terms
  without a hierarchy is harder.

## Results

2 January 2027, medium effort, through Claude Code, each question three times in each way: 270 answers from each model.

| Right answers | | `words` | `terms` | `classes` |
| --- | --- | --- | --- | --- |
| words | Haiku 5.5 | 24 of 24 | 24 of 24 | 24 of 24 |
| | Opus 5.6 | 24 of 24 | 24 of 24 | 24 of 24 |
| named | Haiku 5.5 | 22 of 24 | 24 of 24 | 21 of 24 |
| | Opus 5.6 | 24 of 24 | 24 of 24 | 24 of 24 |
| unnamed | Haiku 5.5 | 1 of 24 | 24 of 24 | 24 of 24 |
| | Opus 5.6 | 14 of 24 | 24 of 24 | 24 of 24 |
| classes | Haiku 5.5 | 3 of 18 | 3 of 18 | 18 of 18 |
| | Opus 5.6 | 3 of 18 | 3 of 18 | 18 of 18 |

| For all questions | | `words` | `terms` | `classes` |
| --- | --- | --- | --- | --- |
| Said it didn't know | Haiku 5.5 | 28 | 9 | 3 |
| | Opus 5.6 | 21 | 9 | 0 |
| Gave a wrong number | Haiku 5.5 | 12 | 6 | 0 |
| | Opus 5.6 | 4 | 6 | 0 |
| Tool calls for each answer | Haiku 5.5 | 8.0 | 5.3 | 5.3 |
| | Opus 5.6 | 7.1 | 5.9 | 5.8 |
| Dollars for each answer, at the prices of the API | Haiku 5.5 | 0.0017 | 0.0013 | 0.0013 |
| | Opus 5.6 | 0.0568 | 0.0530 | 0.0600 |

**The hierarchy helps where the definitions don't name the broader term.** Then both models were right every time with it, and without it 1 and
14 times of 24. Where the definitions name the broader term, it made no difference that this measurement can show.

**A strong model fills in part of a missing hierarchy.** Opus worked out that a generator isn't a powered machine, as nobody operates it. It
couldn't know which damage the customer pays for, or whether a housing association is a public customer, and said so.

**The classes help only with what no definition says.** There they made all the difference, and elsewhere none.

**A rule that is missing gives a wrong answer, not a doubt.** Without the class that allows at most 6 lines on a rental, both models said
each time that 20 pieces fit on one rental. Nothing told them that there was a limit.

**Haiku's three misses with `classes` are about searching.** It looked for *inspection* and *height insurance*, which are only in usage
rules. `search_terms` didn't look there, and Haiku didn't read the context pack that has them. After search was made to look in usage rules, the same day,
Haiku had these two questions right 12 of 12 times. The tables above are from before that.

One question, `same-maker-number`, was right in every way: a model guesses it. It is the 3 of 18.
