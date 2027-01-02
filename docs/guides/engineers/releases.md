# Make a release

*For those who look after the repository, at the command line and on GitHub.*

The website always shows the latest version of the vocabulary. A **release** is a version that others
can rely on, cite and download: it has a number, release notes, and files that don't change any more.

## Prepare it

```bash
termloom release prepare 1.0.0
```

This changes two files, and nothing else:

- `ontology.yaml` gets `version: 1.0.0`;
- `CHANGELOG.md` gets the release notes at the top: what changed since the last release, in
  sentences.

```markdown
## 1.1.0 (2026-12-06)

3 changes since 1.0.0: 1 new, 1 changed, 1 removed.

### New

- New term **Euro pallet** (`acme:euro-pallet`), a kind of *Pallet*: A pallet of 1200 × 800 mm.

### Changed

- **Container** (`acme:container`): the definition changed from "…" to "…"; is now approved (was draft).

### Removed

- The term **Crate** (`acme:crate`) was removed.
```

Read the notes, improve them if you like (they are yours now), and open a pull request with the two
files, like any change. The first release has a summary instead: how many terms, classes and
properties there are, in which modules.

The number must be higher than the last one. termloom compares the content with the last release's
Git tag, so fetch the tags first if you work in a fresh copy (`git fetch --tags`).

## Publish it

When the pull request is merged, the **Release** workflow (`.github/workflows/release.yml`) creates the
Git tag (`v1.0.0`), and a GitHub release with the notes and these files:

| File | What it is |
|---|---|
| `<prefix>-1.0.0.ttl` | Everything in one Turtle file: terms, ontology, individuals. |
| `<prefix>-1.0.0.jsonld` | The same, as JSON-LD. |
| `<prefix>-1.0.0.csv` | The terms as a table. |
| `<prefix>-1.0.0-shapes.ttl` | The SHACL rules, if there are any. |
| `<prefix>-1.0.0-digest.json` | The [ontology digest](../../reference/ontology-digest.md): what tools that bind data to the vocabulary read, one entity a line. Pin it in the data's repository. It is also [JSON-LD](../../reference/ontology-digest.md#as-rdf). |

The workflow runs whenever `ontology.yaml` changes on the main branch, and does nothing if the release
for its version exists already. You can also start it by hand from the *Actions* tab. It needs no
secrets: the repository's own token may create releases. Projects made before this workflow existed
can copy it from a new project (`termloom init`); `termloom doctor` says when it is missing.

To make the files yourself:

```bash
termloom release files --out dist/
```

## The version in the data

The version is part of the published data, so people can tell which one they have:

- the ontology header gets `owl:versionInfo "1.0.0"` and `owl:versionIRI <ontology IRI>/1.0.0`, and from the second release on
  `owl:priorVersion`. When [identifiers open](../stewards/publishing.md#identifiers-that-open), the address of a version leads to its release;
- every module's concept scheme gets `owl:versionInfo "1.0.0"`;
- the website's footer and home page show it, with a link to the releases.

Identifiers don't change between versions: a term keeps its web address. Only the version IRI is new.

## Which number?

termloom doesn't decide, but a common rule is:

- **1.0.0 → 2.0.0** when terms or classes were removed, or their meaning changed, so that data made for
  the old version may now be wrong;
- **1.0.0 → 1.1.0** when there are new terms, classes or translations;
- **1.0.0 → 1.0.1** for corrections of typos and wording.

Deprecating a term instead of removing it keeps data valid: see [Delete a term](../editor/retire-a-term.md#delete-a-term).
