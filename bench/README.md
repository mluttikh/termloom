# Does it help an assistant to see what changed?

The other measurement, about the hierarchy and the classes, is in [hierarchy/](hierarchy/README.md).

When a term changed that an article explains, `termloom ai serve` gives an AI assistant the old and the new definition with the article. This
measures whether that leads to fewer wrong answers. There are 16 questions about made-up terms of a transport company. Each article was
written before the definition of its term changed, and still follows the old one.

The model has the real `termloom ai serve`, in three ways:

| | What `get_article` says |
| --- | --- |
| `nothing` | Only the article |
| `warning` | Also that a definition changed, and when |
| `texts` | Also the definition before and after: what termloom does |

Every answer is a number, so it is right or wrong without anybody judging it. For 12 questions the change matters: who follows the article
gets another number than who follows the definition. The other 4 are controls, where the definition changed and the answer didn't. They show
whether a warning makes a model doubt what is right.

```bash
uv run python bench/ask.py                                  # how many answers it takes; nothing is asked
uv run python bench/ask.py --run --model claude-haiku-5-5     # asks, through Claude Code
uv run python bench/ask.py --report
```

`--run` counts towards the limits of your Claude plan. It stops when 50% of a limit is used (`--most`), never uses an API key, and goes on
where it was when you start it again. The answers are in `bench/results/`, which Git ignores.

Know this when you read a result:

- **The model can find the right definition by itself.** In all three ways it has `get_term`. So a careful model may do well without any
  warning, and the difference is then small.
- **Who made the tool wrote the questions.** They were fixed before any model saw them.
- **The articles are short,** and each has one thing wrong. In a long article an outdated sentence is harder to see.
- **A difference smaller than the ranges in the report is no difference.** Three answers to one question are more alike than answers to
  three questions, so the true ranges are wider still.

## Results

On 2026-12-27, Haiku 5.5 with medium effort, through Claude Code, each question three times in each way: 144 answers.

| | Right, the change matters | Followed the old text | Right, controls | Tool calls for each answer |
| --- | --- | --- | --- | --- |
| `nothing` | 34 of 36 (94%, 82% to 98%) | 0 of 36 (0%, 0% to 10%) | 10 of 12 (83%, 55% to 95%) | 7.9 |
| `warning` | 33 of 36 (92%, 78% to 97%) | 0 of 36 (0%, 0% to 10%) | 11 of 12 (92%, 65% to 99%) | 8.1 |
| `texts` | 34 of 36 (94%, 82% to 98%) | 0 of 36 (0%, 0% to 10%) | 11 of 12 (92%, 65% to 99%) | 8.0 |

**No difference in right answers.** The model never followed the outdated text, in none of the three ways. It looked the term up itself, and
`termloom ai serve` says with every article that the definition holds where the two differ. So these questions don't show that the old and new
texts help, and they were too easy to show it: there was nearly nothing left to improve.

**Ten of the eleven wrong answers are the fault of the questions.** `full-truckload`, `night-delivery` and `heavy-parcel` don't say in which
month the shipment is. The model saw that it was December, and added the peak season surcharge of another article. The one mistake of its own
was a count, in `active-carrier` (`texts`). The table counts all eleven as wrong, because the questions were fixed beforehand.

**The warning does change what the person is told.** This wasn't planned, and is counted by words such as *changed* and *still says* in the
36 answers where the change matters. Nearly all answers said that the article and the definition disagree (35, 36 and 36). That the
definition *changed*, so that the article is the one that is behind, was said in 1 answer with `nothing`, and in all 36 with `warning` and
with `texts`.

Not measured: long articles, a weaker model, a model that can't look the term up, and whether the texts lead to better repairs with
`propose_change`.
