# Set up termloom on company GitHub

*For GitHub administrators, and for those who set up the project with them.*

termloom works on every kind of GitHub a company may use, as long as **GitHub Pages** is available:

| | Host to use in `ontology.yaml` |
| --- | --- |
| GitHub.com, including GitHub Enterprise Cloud (also with Enterprise Managed Users) | `github.com` |
| GitHub Enterprise Cloud with data residency | `<company>.ghe.com` |
| GitHub Enterprise Server (your own server) | the server's address, e.g. `github.example.com` |

## Setting up

```bash
termloom init my-vocabulary --title "..." --base-iri https://data.example.com/def/ --prefix ex \
    --repo data-office/vocabulary --host github.example.com
# create the repository on that server and push the folder, then:
gh auth login --hostname github.example.com   # once, if you haven't already
termloom github setup                         # labels, GitHub Pages, and the site's real address
git commit -am "Set the site address" && git push
termloom doctor                               # checks everything below and says what to change
```

`termloom doctor` reads the repository's settings and reports, in plain words, what works, what
doesn't, and which fixes need the GitHub administrators: GitHub Pages, every branch rule that applies
to `gh-pages` (including organisation rulesets), the Actions policy, variables and runners, recent
workflow runs, the website and the feedback bot. Without admin rights on the repository some settings
can't be read; those checks are marked as skipped. See [Read the doctor report](doctor.md).

`github setup` writes the site's address into `site.url`. On github.com a public site is at
`https://<owner>.github.io/<repo>/`, but a **privately published** site gets a random address, and
Enterprise Server uses `pages.<server>/...` or `<server>/pages/...`, so termloom asks GitHub instead
of guessing.

## Who can see the website

| | Public site | Private site |
| --- | --- | --- |
| Enterprise Cloud | if the organisation allows it | everyone with read access to the repository; with an *internal* repository that is everyone in the enterprise |
| Enterprise Managed Users, data residency | not possible | always private, enterprise members only |
| Enterprise Server | only if the admin makes Pages public for the whole server | everyone who can sign in |

With a private site, people need a GitHub account (in a company, usually a licence) to read the
vocabulary. Those people can also use the feedback buttons directly; the feedback bot is mainly
useful for public sites.

## Branch rules (rulesets)

Companies often apply rules to *all* branches. Inside GitHub Actions, termloom publishes the website
through the GitHub API: commits are **signed by GitHub** and the `gh-pages` branch only moves
forward. So these common rules are fine:

- block force pushes
- require signed commits
- require linear history

These rules on `gh-pages` make automated publishing impossible:

- require a pull request before merging
- restrict updates / restrict who can push

Then either ask for `gh-pages` to be excluded from that ruleset, or set
`site.publishing: actions` in `ontology.yaml` and run `termloom github setup` again. GitHub's own
Pages deployment then publishes the official site; pull requests get no preview website (the change
summary comment still works).

## GitHub Actions

**Actions policy.** The workflows only use GitHub's own actions: `actions/checkout`,
`actions/setup-python`, and for `site.publishing: actions` also `actions/upload-pages-artifact` and
`actions/deploy-pages`. They are allowed under the strictest common policy ("allow actions created by
GitHub"). Enterprise Server includes them; if they are missing or outdated, the admin can update them
with `actions-sync` or GitHub Connect.

**No GitHub CLI needed.** Workflows talk to the API through termloom itself, using the workflow's
own `GITHUB_API_URL` and `GITHUB_TOKEN`, so they work unchanged on every host. The permissions each
workflow needs are declared in the workflow, so a read-only default for `GITHUB_TOKEN` is fine.

**Company settings** are repository or organisation *variables* (Settings → Secrets and variables →
Actions → Variables); no workflow file needs editing:

| Variable | Use | Example |
| --- | --- | --- |
| `TERMLOOM_SPEC` | what to install; pin a version | `termloom==0.2.0` |
| `PIP_INDEX_URL` | internal package index (Artifactory, Nexus, ...) | `https://artifactory.example.com/api/pypi/pypi/simple` |
| `TERMLOOM_RUNS_ON` | runner, as JSON | `["self-hosted", "linux"]` |
| `TERMLOOM_SETUP_PYTHON` | `false` on runners that already have Python 3.11+ | `false` |

All of them are in [Company variables](../../reference/variables.md); what each workflow does and needs is
in [Workflows](../../reference/workflows.md).

**Self-hosted runners** need bash, git and Python 3.11+ with `venv`, on 64-bit Linux, macOS or Windows
(Intel or ARM); on other systems also Node.js 20+ (see [Install](../../getting-started/install.md)).
termloom's packages, the `mini-racer` wheel included, come from `PIP_INDEX_URL` like any other. Runners
without internet access can't use `actions/setup-python` unless the admin has filled the runner's tool
cache; set `TERMLOOM_SETUP_PYTHON` to `false` and install Python on the runner instead. Behind a proxy,
the usual
`HTTPS_PROXY` and `NO_PROXY` variables work; for a company certificate authority set `SSL_CERT_FILE`
and `PIP_CERT` on the runner.

**The Reasoner workflow**, if a project switches it on, also needs Java 11+ and ROBOT's `robot.jar`,
which it downloads from GitHub and checks against its checksum. Runners without internet access: set
`TERMLOOM_SETUP_JAVA` to `false` and install Java on the runner, and put `robot.jar` on an internal server,
with `ROBOT_JAR_URL` and its `ROBOT_JAR_SHA256`.

**IP allow lists.** If the enterprise restricts access by IP address, GitHub's standard hosted
runners can't reach the repository. Use self-hosted runners or larger runners with static IP
addresses, and set `TERMLOOM_RUNS_ON`.

**Accepted suggestions** become pull requests opened by the `accept-suggestion` workflow. That needs
*Allow GitHub Actions to create and approve pull requests* (Settings → Actions → General → Workflow
permissions; organisations can switch it off for all repositories). Some companies keep it off, because
it also lets workflows approve pull requests; then the issue gets a link that opens the pull request
with one click, and the person who clicks it becomes its author. The workflow starts the checks and
the preview itself (`workflow_dispatch`), because GitHub doesn't run workflows for pull requests opened
with a workflow's token; those runs still count as the required status checks.

**Pull requests from forks** get the checks but no preview, because their workflows may not write
to the repository. Within a company, contributors normally work on branches, where previews work.

## The feedback bot

Set `GITHUB_API_URL` in `feedback-bot/wrangler.toml` (`termloom upgrade --add feedback-bot` does this, with the host in `ontology.yaml`) and
`ALLOWED_ORIGINS` to the origin of `site.url`.

Let the bot log in as a **GitHub App** rather than with a personal access token: companies often
restrict personal tokens (fine-grained tokens need approval by default; some organisations block
them), and a token belongs to one person. The app gets only *Issues: read and write* on the one
repository, the bot asks for short-lived tokens limited to that, and issues appear as created by the
app. With an IP allow list, enable *IP allow list configuration for installed GitHub Apps* and add the
bot's outgoing addresses to the app. Step-by-step instructions are in [Deploy the feedback bot](feedback-bot.md). The bot
runs on Cloudflare Workers, but is a standard web request handler that also runs on platforms your
company allows (a container with Node.js, Deno, Bun).

## The editor on the website

The editor at `<site>/edit/` talks to the GitHub API from the browser with the signed-in person's
own token, so it works on every host (including Enterprise Server, whose API allows this) and needs
no server of its own. People need write access to the repository; their saves go to their own
`edit/<user>-<time>` branch, never to `main`. Saves are commits signed by GitHub, so a ruleset that
requires signed commits on all branches is fine; one that requires pull requests for *every* branch
would block the editor's branches, so exclude `edit/**` from it. With an IP allow list, the editor only works from
allowed networks, like GitHub itself. If personal access tokens are restricted, offer
*Sign in with GitHub* through the feedback bot's GitHub App (see [Deploy the feedback bot](feedback-bot.md#sign-in-with-github-for-the-editor-optional)).

## Checklist for the GitHub administrators

`termloom doctor` checks most of these.

- GitHub Pages is enabled for the organisation, with the visibility you need.
- Rulesets that cover all branches don't require pull requests for `gh-pages` (or use
  `site.publishing: actions`).
- GitHub's own actions are allowed (and, on Enterprise Server, available).
- With module stewards: a ruleset on `main` that requires the status check *Steward approval*, and,
  for stewards that are teams, a secret `TERMLOOM_ORG_TOKEN` that can read the organisation's teams.
  See [Approve major changes](../stewards/approval.md).
- Optional: *Allow GitHub Actions to create and approve pull requests*, so accepted suggestions are
  opened as pull requests automatically (otherwise the steward opens them with one click).
- Runners: GitHub-hosted, or self-hosted with bash, git and Python 3.11+; with an IP allow list,
  runners whose addresses are on the list.
- If installing from the internet is blocked: termloom in the internal package index, and
  `PIP_INDEX_URL` and `TERMLOOM_SPEC` set as organisation variables.
- For the feedback bot: a GitHub App with *Issues: read and write*, installed on the repository; for
  *Sign in with GitHub* in the editor also *Contents* and *Pull requests: read and write*.
