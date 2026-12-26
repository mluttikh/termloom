# termloom

**Build a shared vocabulary with people who aren't ontology experts, on GitHub.**

termloom keeps a vocabulary (a glossary, taxonomy, SKOS thesaurus or OWL ontology) in a Git repository, one small
Turtle file per term. It checks every change in plain language, publishes the vocabulary as a website,
and lets the people who know the domain comment, suggest changes and review terms with one click,
without learning RDF or Git. Accepted suggestions become pull requests, and every pull request gets a
preview of the website.

**Documentation: <https://mluttikh.github.io/termloom/>**

- [Tutorial](https://mluttikh.github.io/termloom/getting-started/tutorial/1-create/): a vocabulary on
  GitHub, with its website and the first feedback, in half an hour.
- [From words to an ontology](https://mluttikh.github.io/termloom/concepts/pipeline/): five steps, and
  termloom says what to do next.
- [Demo](https://mluttikh.github.io/termloom/getting-started/demo/): a fictional logistics company's
  vocabulary ([website](https://mluttikh.github.io/acme-logistics-demo/),
  [repository](https://github.com/mluttikh/acme-logistics-demo)).
- [Company GitHub](https://mluttikh.github.io/termloom/guides/admins/company-github/): GitHub Enterprise
  Cloud and Server, and a checklist for administrators.
- [Commands](https://mluttikh.github.io/termloom/reference/commands/) and
  [settings](https://mluttikh.github.io/termloom/reference/settings/).

## Quick start

```bash
uv tool install termloom

termloom init my-vocabulary --title "My Vocabulary" --base-iri https://data.example.com/def/ --prefix ex
cd my-vocabulary
termloom check
termloom serve                       # the website, still empty: Ctrl+C stops it
termloom add-module products --title "Products" --steward @your-github-name
termloom add --module products --label "Bundle" --definition "A product sold as a set of other products."
termloom edit                        # or write terms in the browser
```

Push the folder to GitHub and run `termloom setup-github`; the workflows do the rest.

## What's in it

- **Repository conventions:** one term per file, only `skos:broader` stored, ADMS statuses, SHACL rules.
- **Commands:** `init`, `add`, `import-csv`, `fmt` (canonical Turtle), `validate` (plain language),
  `diff` (changes by term name), `build`/`serve` (static website), `edit` (form-based editor),
  `merge`/`split` (for Protégé), `layout`, `doctor`, `setup-github`, `review`, `triage`, `suggestion`.
- **GitHub workflows:** checks and a change summary on every pull request, previews, publishing,
  feedback triage, accepting suggestions, review campaigns.
- **Website:** term pages with feedback buttons, review campaigns, downloads, and an editor that saves
  through the GitHub API.
- **Feedback bot:** optional, for feedback without a GitHub account.

## Development

```bash
uv sync && uv run pytest
(cd src/termloom/templates/project/feedback-bot && node --test)
uv run --group docs zensical serve        # the documentation, on http://localhost:8000
```

See [Contributing](https://mluttikh.github.io/termloom/contributing/). Licence: Apache 2.0.
