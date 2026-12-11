# Data that uses the vocabulary

A data team can bind its database to the vocabulary: a table's rows are *Shipments*, a column is
*gross weight*, the code `ROAD` means *Road transport*. [varda](https://github.com/mluttikh/varda)
does this for a LinkML data model, and checks the bindings against the vocabulary's
[digest](../../reference/ontology-digest.md). It then publishes what it bound as a **binding
manifest**, `bindings.json`, with every release of the data.

termloom reads those manifests. Then `termloom validate` knows which terms the data uses, so it can
warn when a change would leave the data behind.

The data team doesn't have to bind every table and column by hand. `varda bind suggest` proposes
bindings from the vocabulary: by name and synonym, by the relationship a foreign key's join
follows, and by the codes a column holds. Each proposal comes with its reason, and nothing is
written until the team accepts it. See
[Have bindings proposed](https://mluttikh.github.io/varda/binding/#have-bindings-proposed) in
varda's guide.

## List the data sources

Add each source to `ontology.yaml`:

```yaml
data:
  - name: logistics-mart
    title: Logistics data mart
    manifest: https://github.com/acme/logistics-mart/releases/latest/download/bindings.json
    publish: full
```

`manifest` is where the source publishes its `bindings.json`: a web address, or a file in the
project. `publish` says how much of it the website may show, from `full` down to `impact-only` for
a private source; see [Settings](../../reference/settings.md).

## Pull the manifests

```bash
termloom data pull                  # every source
termloom data pull logistics-mart   # one
termloom data list
```

`pull` downloads each manifest and pins it as `data/<name>.bindings.json`. Commit the file. The
checks then work offline, and a new release of the data arrives as a diff, with a summary:

```text
logistics-mart: 2.2.0 → 2.3.0, pinned in data/logistics-mart.bindings.json.
  1 new table: mart.dim_warehouse
  now used: Distribution centre (acme:distribution-centre), by 3 places
  1 new request for a term: mart.fct_shipment.temp_c
```

A request for a term is a column the data team marked as needing one that the vocabulary doesn't
have yet, with its description.

To pull new releases without anyone remembering to, run `termloom data pull` on a schedule in a
workflow that opens a pull request when a file changed, just as the data side pulls the digest.

## On the website

Once a manifest is pinned, the website shows the data:

- **In the data**, on the page of every term, class, property and individual that data uses: each
  table, column and code, and how it uses it ("holds the code `ROAD` for it", "is close to it"). A
  term's page includes what uses the classes that model it, and a class's page what uses its terms.
- **Data**, in the menu: a page per source, listing its tables, and a page per table, with each
  column, what it holds and means, its codes, its unit, what it joins and what not to sum.
- **Search** finds tables and columns, by their names and by the names of what they mean, so
  *gross weight* finds `mart.fct_shipment.weight`.
- **`api/data.json`** lists, for every entity, where data uses it, for programs; `llms.txt` links to
  it and to the source pages.

How much of a source is shown is its `publish` setting:

| `publish` | Shows |
| --- | --- |
| `full` | Tables and columns, with their descriptions. The default. |
| `names` | Tables and columns, without descriptions. |
| `counts` | Only how often a source uses each entity: no tables or columns by name. |
| `impact-only` | Nothing. Only the checks and the editor know about the source. |

The editor published with the website follows the same setting: for a `counts` or `impact-only`
source it knows only how many places use each entity. The editor on your own computer
(`termloom edit`) shows everything.

## In the editor and on pull requests

Before a change is saved, the editor says what it does to the data that uses it, in the same words
as the pull request's comment (`termloom diff`, under *What this change does*):

- **Deprecating or withdrawing** an entity data uses: "1 column in logistics-mart 1.0.0:
  mart.dim_warehouse.warehouse_type (code XD) still uses Cross-dock. The data team is told to use
  Distribution centre when it next pulls the digest." Without a replacement, it asks for one. The
  Deprecate, Merge and Change identifier dialogs say the same.
- **Changing a code** the data holds for a term: its checks fail at its next pull of the digest,
  until the data team changes the code too.
- **Rewording a name or definition**: the descriptions the data generates from it (database
  comments, table cards) change at its next pull.
- **Deleting** an entity data uses is refused: deprecate it instead.

A term's form lists where data uses it under *Used by*. The *Review room* lists the **requests from
data**: the columns and tables a data team marked as waiting for a term (`wanted` in the manifest),
each with its description and a button that starts the term from it.

## What the checks say

With the manifests pinned, `termloom validate` adds four checks:

| Check | Severity | When |
| --- | --- | --- |
| `data-retired` | warning | A deprecated or withdrawn entity is still used by a data source. The message names the tables, columns and codes, so the reviewers of a deprecation see who follows it. |
| `data-missing` | error | A data source uses an identifier that is no longer in the vocabulary. Deprecate instead of deleting, or use `termloom rename`, which leaves the old identifier. |
| `data-manifest` | error | A pinned manifest can't be read. |
| `data-not-pulled` | warning | A source is listed but not pulled yet. |

Deprecating a term data uses is fine: the warning tells the reviewers what follows, and the data
team learns the replacement when they next pull the digest, because the digest says what replaces
it. Deleting a term leaves them with nothing to go on, so that's an error.

The format of the manifest is in the [reference](../../reference/binding-manifest.md).
