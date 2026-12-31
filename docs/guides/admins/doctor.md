# Read the doctor report

*For those who look after the repository, at the command line.*

`termloom doctor` reads a repository's GitHub settings and explains, in plain words, what works,
what doesn't, and whom to ask. It changes nothing.

```bash
termloom doctor
```

It needs a GitHub login: `gh auth login`, or a token in `GITHUB_TOKEN`. Run it from the project
folder, or anywhere with `-C <folder>`.

## Example

```text
termloom doctor: mluttikh/acme-logistics-demo on github.com

Settings
  ✓ Repository mluttikh/acme-logistics-demo on github.com; publishing: branch.
Repository
  ✓ Found mluttikh/acme-logistics-demo (public).
Labels
  ✓ The feedback labels exist.
GitHub Pages
  ✓ Published from the gh-pages branch.
Branch rules
  ✓ Nothing stops the workflows from publishing to gh-pages.
Editor
  ✓ The website's editor can save to its own branches (edit/...).
GitHub Actions
  ✓ Actions is on and GitHub's own actions are allowed.
  ! Workflows may not open pull requests. Accepting a suggestion (label 'accepted') then posts a link on the issue to open the pull request by hand, instead of opening it.
      Fix: Settings → Actions → General → Workflow permissions → 'Allow GitHub Actions to create and approve pull requests' (if it is greyed out, the organisation has switched it off).
Recent runs
  ✓ 'Accept suggestion' last ran fine.
  ✓ 'Feedback triage' last ran fine.
  ...
Website
  ✓ https://mluttikh.github.io/acme-logistics-demo/ is online.

0 problem(s), 1 warning(s).
```

## Symbols

| | Meaning |
| --- | --- |
| ✓ | Works. |
| i | Information; nothing to do. |
| ! | Warning: something works differently or less well than it could. termloom still works. |
| ✗ | Problem: something doesn't work. `doctor` exits with code 1. |
| – | Skipped: your account can't read this setting. The line says which right is needed. |

A line starting with **Fix:** is something you can change yourself. **Ask your GitHub
administrators:** means it needs an organisation or enterprise owner; send them the line, and the
[checklist](company-github.md#checklist-for-the-github-administrators).

## The checks

| Section | What it checks |
| --- | --- |
| Settings | `github.repo`, `github.host` and `site.publishing` in `ontology.yaml`; whether the workflows install an older termloom than yours, and whether files that termloom made are from an older version ([Upgrade a project](upgrade.md)). |
| Repository | The repository exists and your login can read it; whether you are an admin. |
| Labels | The [feedback labels](../../reference/labels-and-forms.md) exist (`termloom github setup` creates them). |
| GitHub Pages | Pages is on, and publishes from where `site.publishing` says. |
| Branch rules | Every branch protection rule and ruleset that applies to `gh-pages`, including organisation rulesets: only *require a pull request* and *restrict updates* stop the workflows. |
| Editor | Rules on `edit/...` branches that would stop the website's editor from saving. |
| GitHub Actions | Actions is on; GitHub's own actions are allowed; the [company variables](../../reference/variables.md) and runners; whether workflows may open pull requests. |
| Recent runs | The last run of each termloom workflow, and why it failed. |
| Website | The website answers at `site.url`. |
| Feedback bot | When `feedback.endpoint` is set: the bot answers and accepts the website's address. |

Without admin rights on the repository, *Branch rules*, the Actions policy and the variables are partly
skipped. Ask a repository admin to run `doctor` for the full report.
