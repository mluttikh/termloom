---
search:
  exclude: true
---

# Releasing termloom

From a version number to PyPI, the GitHub release and the website. Ask yourself first what people have to do when they upgrade.

termloom is published on PyPI by `.github/workflows/publish.yml`, with PyPI's trusted publishing: no
token is stored anywhere. Once, a maintainer:

1. adds a pending publisher on pypi.org (*Your account → Publishing*): project `termloom`, this
   repository, workflow `publish.yml`, environment `pypi`;
2. creates the environment `pypi` in this repository (*Settings → Environments*), ideally with a
   required reviewer.

## For each release

1. set `version` in `pyproject.toml` and `__version__` in `src/termloom/__init__.py`, move the
   *Unreleased* part of `docs/changelog.md` under a heading with the version and date, and run `scripts/screens.py` (see [Screenshots](documentation.md#screenshots)),
   in a pull request;
2. try it on a Mac, which CI doesn't do because GitHub's free Macs are often all in use. In an empty environment
   (`uv venv /tmp/try && uv pip install -p /tmp/try .`), run `/tmp/try/bin/termloom check` and
   `/tmp/try/bin/termloom build --out /tmp/site` in `examples/acme-logistics`;
3. tag the merge and push the tag: `git tag v0.2.0 && git push origin v0.2.0`.

The workflow checks that the tag matches the version and that the changelog has it, runs the tests,
builds, and publishes on PyPI once the environment `pypi` is approved. Then it makes the GitHub release,
and the documentation website changes to the new version.
Its notes come from the changelog (`scripts/release_notes.py`): the paragraphs under the version's
heading, the names of what it adds and changes, and links. So write a short summary under the heading;
it is what people read on GitHub. To check the notes first: `python scripts/release_notes.py 0.25.0`. A project's
workflows install the minor release their templates came from (`termloom~=0.1.0` for projects made with
0.1.x); `TERMLOOM_SPEC` overrides it.

`termloom upgrade` (`upgrade.py`) brings a project's files to a newer version. It recognises a file nobody changed by the
texts that released versions gave it, in `templates/history.json`. After changing a file in `templates/project`, run
`python scripts/template_history.py`, which reads them from the version tags; CI checks it. So *Upgrading from* in the
changelog only needs to say `termloom upgrade`, and what else people have to do.
