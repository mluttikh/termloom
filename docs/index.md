# termloom

**Build a shared vocabulary with people who aren't ontology experts, on GitHub.**

termloom keeps a vocabulary (a glossary, taxonomy, SKOS thesaurus or OWL ontology) in a Git repository, one small
Turtle file per term. It checks every change in plain language, publishes the vocabulary as a website,
and lets the people who know the domain comment, suggest changes and review terms with one click,
without learning RDF or Git.

[Try the demo](getting-started/demo.md){ .md-button .md-button--primary }
[Start the tutorial](getting-started/tutorial/1-create.md){ .md-button }

## What do you want to do?

<div class="grid cards" markdown>

-   **I was asked to give feedback on terms**

    ---

    You use the website: read a term, then comment, suggest a change or review it.

    [Taking part as a domain expert](guides/domain-experts.md)

-   **I look after a vocabulary**

    ---

    Handle feedback, accept suggestions, run review campaigns and edit terms in the browser.

    [Guides for stewards](guides/index.md#stewards)

-   **I set it up and model the terms**

    ---

    Create a project, import a spreadsheet, write SHACL rules, work in Protégé.

    [Getting started](getting-started/index.md) · [Guides for engineers](guides/index.md#ontology-engineers)

-   **I want to make an ontology**

    ---

    Go from words to classes, relations and rules in five steps. termloom says what to do next.

    [From words to an ontology](concepts/pipeline.md) · [Tutorial](getting-started/tutorial/5-ontology.md)

-   **I run our company's GitHub**

    ---

    What termloom needs from GitHub Enterprise, and what it never needs.

    [Company GitHub](guides/admins/company-github.md) · [Checklist](guides/admins/company-github.md#checklist-for-the-github-administrators)

</div>

## How it works

```mermaid
flowchart LR
    expert["Domain expert<br>on the website"] -- "feedback" --> issues["Issue"]
    issues -- "steward accepts" --> pr["Pull request<br>checks and preview"]
    editor["Editor"] --> pr
    pr -- "merged" --> site["Website<br>republished"]
```

- **Terms are files.** Each term is one Turtle file, so a change touches one file and every change has a
  history, an author and a review. [Why one term per file](concepts/one-term-per-file.md)
- **Checks speak plainly.** "Roasted bean has no definition yet", not a SHACL report.
  [Validation rules](reference/validation-rules.md)
- **Every change gets a preview.** A pull request gets its own preview website, opening on a
  page that shows what changes. [Previews](concepts/previews.md)
- **Feedback needs no Git.** Buttons on every term page open a form; accepted suggestions become
  pull requests without retyping. [How changes flow](concepts/how-changes-flow.md)
- **It fits company GitHub.** GitHub.com, Enterprise Cloud and Enterprise Server; only GitHub's own
  actions; commits signed by GitHub. [Company GitHub](concepts/company-github.md)

termloom is open source (Apache 2.0) and in early development: see the [changelog](changelog.md).
