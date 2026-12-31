# termloom

**One place for what your words mean.**

termloom keeps the words of your organisation, each with one agreed meaning, and publishes them as a website. The people who
know the subject comment and suggest changes there. Every change is checked, reviewed and kept in your own Git repository.
It can stay a glossary, or grow into a taxonomy, a SKOS thesaurus or an OWL ontology.

[![The page of the term Pallet on the website of a vocabulary](https://raw.githubusercontent.com/mluttikh/termloom/main/docs/assets/screens/website.png)](https://mluttikh.github.io/acme-logistics-demo/c/pallet.html)

**Documentation: <https://mluttikh.github.io/termloom/>**

- [Is termloom for you?](https://mluttikh.github.io/termloom/getting-started/for-you/): when it fits, and when
  another tool is the better choice.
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

termloom init my-vocabulary          # asks for the name and the web address
cd my-vocabulary
termloom edit                        # write the first words in the browser, or bring a list from a spreadsheet
termloom check                       # finds mistakes
termloom serve                       # the website: Ctrl+C stops it
```

Push the folder to GitHub and run `termloom github setup`; the workflows do the rest.

## What's in it

- **Repository conventions:** one term per file, only `skos:broader` stored, ADMS statuses, SHACL rules.
- **Commands:** `edit` (form-based editor), `find`, `show`, `add` and `set` a term, `check` (plain language, and `--fix`),
  `diff` (changes by term name), `propose` (a pull request), `build`/`serve` (static website), `sheet` (Excel and CSV),
  `convert` (other formats, and Protégé), `github setup`, `doctor` and `upgrade`. `termloom` alone lists them all.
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
