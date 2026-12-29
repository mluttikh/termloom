# Company GitHub

termloom is built to run in organisations whose GitHub is locked down: GitHub Enterprise Cloud (also
with managed users and data residency on `ghe.com`) and GitHub Enterprise Server. These are the rules it
follows, so that it doesn't need exceptions.

**Only GitHub's own actions.** The workflows use `actions/checkout`, `actions/setup-python` and, for
`site.publishing: actions`, GitHub's Pages actions. Those are allowed under the strictest common policy.

**No GitHub CLI in workflows.** termloom talks to the API itself, using the workflow's own
`GITHUB_API_URL` and `GITHUB_TOKEN`, so the same workflows work on every host.

**Least privilege.** Each workflow declares the permissions it needs; a read-only default token is
fine. The feedback bot can be a GitHub App limited to creating issues in one repository.

**Signed commits, no force pushes.** Everything termloom commits from a workflow or the website's editor
goes through GitHub's API, so GitHub signs it; the `gh-pages` branch only moves forward. Rulesets that
require signed commits or linear history, or block force pushes, are fine.

**Settings, not edits.** Runners, the package index and the termloom version are
[variables](../reference/variables.md); nobody has to change a workflow file.

**Ask, don't guess.** `termloom github setup` asks GitHub for the website's address (private sites and
Enterprise Server use other addresses), and `termloom doctor` reads the settings and says which fixes
need the administrators.

**Degrade, don't break.** When a setting is off (workflows may not open pull requests, no previews
allowed), termloom falls back to something that still works and says so.

Setting it up: [Set up termloom on company GitHub](../guides/admins/company-github.md).
