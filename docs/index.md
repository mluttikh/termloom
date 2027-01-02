---
hide:
  - toc
---

# One place for what your words mean

termloom keeps the words of your organisation, each with one agreed meaning, and publishes them as a website. The people who
know the subject comment and suggest changes there. Every change is checked, reviewed and kept in your own Git repository.

```bash
uv tool install termloom
termloom init my-vocabulary
```

[Make your first vocabulary](getting-started/tutorial/1-create.md){ .md-button .md-button--primary }
[Is termloom for you?](getting-started/for-you.md){ .md-button }

[![The page of the term Pallet on the website of a vocabulary: its definition and other names, its place among the other terms, and who looks after it](assets/screens/website.png)](https://mluttikh.github.io/acme-logistics-demo/c/pallet.html)

A term on the website of the [demo](getting-started/demo.md), the vocabulary of a fictional logistics company. Click the picture to
open the page. Other ways to install termloom are on the page [Install](getting-started/install.md).

## What do you want to do?

- **Take part as an expert:** [Your first five minutes](guides/first-five-minutes.md) · [Taking part](guides/domain-experts.md)
- **Write terms:** [Add a term](guides/editor/add-a-term.md) · [Start from a spreadsheet](guides/stewards/spreadsheets.md) · [Import SKOS](guides/stewards/bring-a-vocabulary.md) · [Rename or retire a term](guides/editor/retire-a-term.md)
- **Decide together:** [Handle feedback](guides/stewards/feedback.md) · [Ask for a review](guides/stewards/reviews.md) · [Approve changes](guides/stewards/approval.md)
- **Make an ontology:** [From words to an ontology](concepts/pipeline.md) · [Classes and properties](guides/editor/classes-and-properties.md) · [Rules](guides/editor/rules-and-definitions.md)
- **Connect it:** [To your data](guides/engineers/data.md) · [To AI assistants](guides/engineers/agents.md) · [To other vocabularies](guides/editor/link-vocabularies.md)
- **Publish and run it:** [The website](guides/stewards/publishing.md) · [Company GitHub](guides/admins/company-github.md) · [Upgrade](guides/admins/upgrade.md)

[All guides](guides/index.md)

## How it works

- **Each term is a small file** in an open standard (SKOS, and OWL for an ontology), in a Git repository of your own. [Why one term per file](concepts/one-term-per-file.md)
- **Feedback needs no Git.** Buttons on every term's page open a form. An accepted suggestion becomes a change without
  typing it again. [How changes flow](concepts/how-changes-flow.md)
- **Checks speak plainly**: *Roasted bean has no definition yet*. And every proposed change gets a website of its own to look at. [Previews](concepts/previews.md)

termloom is open source (Apache 2.0) and in early development: the [changelog](changelog.md) says what changes.
