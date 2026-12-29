# Install

termloom needs **Python 3.11 or newer** and **Git**, on Windows, macOS or Linux. For the GitHub steps you
also want the [GitHub CLI](https://cli.github.com/) (`gh`), used once by `termloom github setup`.

Installing termloom also installs [mini-racer](https://github.com/bpcreech/PyMiniRacer), about 20 MB:
the JavaScript engine of Chrome, which runs termloom's checks. The editor in your browser and
`termloom check` share one implementation of the checks, so they always agree. mini-racer has builds
for 64-bit Windows, macOS and Linux on Intel and ARM processors. On any other system termloom runs its
checks with [Node.js](https://nodejs.org) 20 or newer instead; install that too.

=== "uv (recommended)"

    ```bash
    uv tool install termloom
    ```

    [uv](https://docs.astral.sh/uv/) installs termloom in its own environment and puts the `termloom`
    command on your path. Update with `uv tool upgrade termloom`.

=== "pipx"

    ```bash
    pipx install termloom
    ```

=== "pip"

    ```bash
    python -m venv .venv && source .venv/bin/activate     # on Windows: .venv\Scripts\activate
    pip install termloom
    ```

<!-- until 0.25.0 -->
!!! note "0.25 isn't released yet"

    The commands on this website have the names of 0.25 ([the old names](../guides/admins/upgrade.md#commands-with-a-new-name)). Until it is there, install the
    newest version from GitHub: `uv tool install --force "termloom @ git+https://github.com/mluttikh/termloom"`.

For AI suggestions with Anthropic's models, add the extra: `uv tool install "termloom[ai]"`.

The newest changes, before they are released, are on GitHub:
`uv tool install "termloom @ git+https://github.com/mluttikh/termloom"`.

Check that it works:

```bash
termloom --version
```

## A newer version

Update termloom on your computer, then run `termloom upgrade` in each project: the website is built on GitHub, with the
version the project's workflows install. See [Upgrade a project](../guides/admins/upgrade.md).

## In a company

If your computer can't install from GitHub or the internet, ask for termloom to be added to your
company's package index (Artifactory, Nexus and the like), then install it from there with
`pip install termloom` as usual. The workflows on GitHub use the same index: see
[Company variables](../reference/variables.md).

## For development

```bash
git clone https://github.com/mluttikh/termloom && cd termloom
uv sync && uv run pytest
```

See [Contributing](../contributing/index.md).
