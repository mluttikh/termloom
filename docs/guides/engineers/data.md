# Data that uses the vocabulary

*For those who look after the vocabulary, together with a data team.*

A data team can bind its database to the vocabulary: a table's rows are *Shipments*, a column is
*gross weight*, the code `ROAD` means *Road transport*. [varda](https://github.com/mluttikh/varda)
does this for a star schema, and checks the bindings against the vocabulary's
[digest](../../reference/ontology-digest.md). It then publishes what it bound as a **binding
manifest**, `bindings.json`, with every release of the data.

termloom reads those manifests. Then `termloom check` knows which terms the data uses, so it can
warn when a change would leave the data behind.

The data team doesn't have to bind every table and column by hand. `varda bind suggest` proposes
bindings from the vocabulary: by name and synonym, by the relationship a foreign key's join
follows, and by the codes a column holds. Each proposal comes with its reason, and nothing is
written until the team accepts it. See
[Have terms proposed](https://mluttikh.github.io/varda/binding/#have-terms-proposed) in
varda's guide.

To try both sides yourself, follow [Terms and data together](../../getting-started/with-data.md).

!!! info "Also about data"
    [Work with a data team](data-together.md): what a change does to the data, and terms that the data asks for ·
    [What termloom does with data](../../reference/data.md): on the website, in the checks and as RDF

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
a private source; see [Settings](../../reference/settings.md). A dbt project gives `dbt` instead; see
[dbt projects](#dbt-projects).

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

### When the pinned file is old

Until you pull, the checks only know the old tables. If the data team starts using *Pallet*, and somebody retires
*Pallet* here, nothing warns them. So ask now and then whether there is something newer:

```console
$ termloom data pull --check
logistics-mart: 2.2.0 is pinned, and 2.3.0 is there now.
  1 new table: mart.dim_warehouse
Until it is pulled, the checks don't know what the data uses now. Run 'termloom data pull', and commit the files.
```

It changes nothing, and its exit code is 1 when there is. The **Data** workflow (`.github/workflows/data.yml`) does this
every Monday, and `termloom doctor` does it too. Once `data` is in `ontology.yaml`,
[`termloom upgrade`](../admins/upgrade.md) adds the workflow to the project.

To have it pulled as well, run `termloom data pull` on a schedule in a workflow that opens a pull request when a file
changed, just as the data side pulls the digest.

## dbt projects

A team that models its warehouse in [dbt](https://www.getdbt.com) doesn't need varda. It writes what
its models and columns mean where it already documents them, in dbt's `meta`, under the key
`ontology`:

```yaml
# models/marts/schema.yml, in the data team's dbt project
models:
  - name: fct_shipment
    config:
      meta:
        ontology: acmeo:Shipment                 # each row is a Shipment
    columns:
      - name: tracking_number
        config:
          meta: {ontology: acmeo:trackingNumber} # the column holds this property
      - name: carrier_id
        data_tests:
          - relationships: {to: ref('dim_carrier'), field: carrier_id}
        config:
          meta: {ontology: acmeo:hasCarrier}
      - name: total_gross_weight_kg
        config:
          meta: {ontology: {close: acmeo:grossWeight}}  # about it, not quite it
      - name: transport_mode_code
        data_tests:
          - accepted_values: {values: [ROAD, SEA, AIR, RAIL]}
        config:
          meta: {ontology: {codes: acme:transport-mode}}  # codes of the terms below Transport mode
      - name: pallet_count
        description: How many pallets the shipment holds.
        config:
          meta: {ontology: {unbound: pending}}   # asks the vocabulary for a term
```

`ontology` is an IRI or a CURIE of the vocabulary's prefixes: what each row is, or what the column
holds. Or it's a mapping:

| Key | Says |
|---|---|
| `is` | What it is, as the plain IRI does |
| `exact`, `close`, `related`, `narrow`, `broad` | What it is about, and how closely: one IRI or a list |
| `codes` | A term: the column holds the codes (`skos:notation`) of the terms below it |
| `unbound` | Why it means nothing in the vocabulary: `technical`, `pending`, `external` or `out_of_scope` |

`pending` asks the vocabulary for a term, as `wanted` does in varda: the description is the request, and it
shows in the Review room. See [Answer what data asks for](data-together.md#answer-what-data-asks-for).

In `ontology.yaml`, point `dbt` at the project's `target/manifest.json`, which `dbt parse` (or any
dbt build) writes. Publish it with the project, as a file or a release download:

```yaml
data:
  - name: shipping-dbt
    title: Shipping models
    dbt: https://github.com/acme/shipping-dbt/releases/latest/download/manifest.json
    include: [marts.*]        # optional: the models to read, by name or folder
```

`termloom data pull` reads the project's own models, seeds and snapshots, and turns them into a
binding manifest, pinned as any other. From dbt's tests it reads which columns are required
(`not_null`), what they join (`relationships`) and which codes they hold (`accepted_values`). The
vocabulary's notations give each code its term. If `dbt docs generate` has written `catalog.json`
beside the manifest, every column is read, with its type in the database; otherwise only the columns
schema.yml documents. Anything in `meta` that can't be read is reported, and left out.
