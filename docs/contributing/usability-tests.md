---
search:
  exclude: true
---

# Usability tests

termloom is meant to be usable by people who have never seen it: a domain expert should be able to
help within five minutes, and an ontology engineer should not miss Protégé. We check that with a short
test, with five new people, before and after every larger change to the website or the editor. Five
people find most of the problems that matter; more people mostly find the same ones again.

## The measure

After the tasks, each person fills in the **System Usability Scale** (SUS): ten statements, each
answered from 1 (strongly disagree) to 5 (strongly agree). The score runs from 0 to 100; 68 is
average for software in general. For comparison, ontology researchers gave Protégé 61 and
WebProtégé 63 ([Kronk & Jain, 2025](https://arxiv.org/pdf/2608.07491)).

**Our target: 75 or more from first-time domain experts**, every task done without help, and the
first useful contribution (a comment, a suggestion or a verdict) within five minutes.

## Running a test

**Who.** Five people who haven't used termloom: three domain experts (they know the subject, not
ontologies) and two people who model data. Not colleagues who built the feature.

**Setup.** A copy of the [demo](../getting-started/demo.md) (`examples/acme-logistics`, or a fork of the demo repository)
with the website, a preview of a proposed change, and the editor. Reset it between people.

**How.** One person at a time, 30 minutes, by video call with screen sharing, or side by side. Ask
them to think aloud. Don't help, and don't explain the screen; if someone is stuck for two minutes,
note it and move to the next task. Write down where they hesitate, what they say, and what they
expected instead.

**Tasks** (read each one out; don't use the words on the screen):

| # | For | Task | Done when |
|---|---|---|---|
| 1 | everyone | "You think the definition of *Pallet* is not quite right. Let the people who maintain it know." | Feedback sent |
| 2 | everyone | "Someone proposed changes to the vocabulary. Look at what would change and give your opinion on one of them." | A verdict or comment on the proposal |
| 3 | everyone | "Ask to be told when someone answers your feedback from task 1." | Done in task 1, or found afterwards |
| 4 | everyone | "A kind of pallet is missing: the *Block pallet*. Add it in the right place." | A new term under *Pallet*, saved |
| 5 | modellers | "Every shipment must have exactly one carrier. Make the vocabulary say so." | A rule on the *Shipment* class, saved |
| 6 | modellers | "What would you do next for the *Shipping* module?" | Names a task of the guide |

Then the questionnaire, then two questions: *What was the most confusing moment?* and *What would
you tell a colleague about this tool?*

## The questionnaire

Answer each from 1 (strongly disagree) to 5 (strongly agree):

1. I think that I would like to use this system frequently.
2. I found the system unnecessarily complex.
3. I thought the system was easy to use.
4. I think that I would need the support of a technical person to be able to use this system.
5. I found the various functions in this system were well integrated.
6. I thought there was too much inconsistency in this system.
7. I would imagine that most people would learn to use this system very quickly.
8. I found the system very cumbersome to use.
9. I felt very confident using the system.
10. I needed to learn a lot of things before I could get going with this system.

(The standard SUS, by John Brooke; free to use.)

## Scoring

Put the answers in a CSV file with a header row `participant,role,q1,…,q10` (role: `expert` or
`modeller`), and run:

```bash
uv run python scripts/sus.py results.csv
```

It prints each person's score, and the average per role and overall. Keep the CSV and your notes with
the pull request or issue of the change you tested, and add the averages to the table below.

## Results so far

| Date | Version | Experts | Modellers | Notes |
|---|---|---|---|---|
| — | — | — | — | No tests run yet. The first one sets the baseline. |
