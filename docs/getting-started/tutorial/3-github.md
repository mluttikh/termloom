# 3. Put it on GitHub

## Create the repository

Create an empty repository on GitHub, for example `your-name/roastery`, without a README. Then tell
termloom where it is, by setting `github.repo` in `ontology.yaml`:

```yaml
github:
  repo: your-name/roastery
```

(With `termloom init --repo your-name/roastery` this is filled in from the start.) On a company
GitHub server, also set `github.host`: see [Company GitHub](../../guides/admins/company-github.md).

Push the project:

```bash
git init -b main
git add -A
git commit -m "Start the roastery vocabulary"
git remote add origin https://github.com/your-name/roastery.git
git push -u origin main
```

## Set up GitHub

```bash
gh auth login              # once, if you haven't already
termloom github setup
```

`github setup` creates the [labels](../../reference/labels-and-forms.md) the feedback uses, turns on
GitHub Pages, and writes the website's address into `site.url` in `ontology.yaml`. Commit and push
that change:

```bash
git commit -am "Set the website's address" && git push
```

The push starts the **Publish website** workflow. After a minute or two the website is online at
the address `github setup` printed, usually `https://your-name.github.io/roastery/`. You can follow
the workflow under the repository's **Actions** tab.

From now on, you don't need these commands for your words: in `termloom edit`, **Changes** has the button
[Propose](../../guides/editor/save-and-submit.md#propose-your-changes), which makes the branch and the pull request for you.

## Check the setup

```bash
termloom doctor
```

`doctor` reads the repository's settings and says what works and what doesn't. On your own account
everything should be green. In a company, it tells you what to ask the GitHub administrators: see
[Read the doctor report](../../guides/admins/doctor.md).

[Next: handle the first feedback →](4-feedback.md){ .md-button }
