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
[below](#dbt-projects).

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
shows in the Review room. See [Answer what data asks for](#answer-what-data-asks-for).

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

## On the website

Once a manifest is pinned, the website shows the data:

- **In the data**, on the page of every term, class, property and individual that data uses: each
  table, column and code, how it uses it ("holds the code `ROAD` for it", "is close to it") and who
  owns the table. A term's page includes what uses the classes that model it, and a class's page what
  uses its terms.
- **A card** on every link to a table or column: point at it, or move to it with the keyboard, to see
  what it holds, what one row is and who owns it.
- **Data**, in the top bar: a page per source, listing its tables, and a page per table that has none on
  [a website of its own](#link-to-the-datas-own-website). A table's page has
  each column, what it holds and means, its codes, its unit, what it joins and what not to sum. Beside
  a join bound to a relationship, how many each side has.
- **Search** finds tables and columns, by their names and by all the names of what they mean. *Gross
  weight* finds `mart.fct_shipment.weight`, and *consignment*, another name of Shipment, finds the
  table of shipments.
- **`api/data.json`** lists, for every entity, where data uses it, for programs; `llms.txt` links to
  it and to the source pages.

### Link to the data's own website

A table is best described by the team that made it. When the data has a website of its own, a table's
page there is its only one. *In the data*, the source's page and the search all link to it, and to the
line of the column. The page that the table had here sends readers on, so old links keep working.

The manifest says where that is: `site` for the source, `page` for each table and column. With varda,
set `site` in `varda.yaml` to the address where you publish the output of `varda site`; see
[Link to your site](https://mluttikh.github.io/varda/binding/#link-to-your-site). A source without a
website, such as many dbt projects, keeps its table pages here, and so does a table that has no page
on the source's website.

The top bar has a switch between *Vocabulary* and *Data*. With one source that has a website, *Data*
goes straight there, and the list of sources is under *Explore*. varda's website has the same switch and
the same frame, so the two read as one. With more sources, or without such a website, *Data* goes to
the list.

A join bound to a relationship is explained on both sides, in the same words: "Many-to-one: exactly
one Shipper per Shipment; any number of Shipments per Shipper". The
[digest](../../reference/ontology-digest.md#relationship) carries them, so the data's website can
show them.

The two example websites show this:
[Transport mode](https://mluttikh.github.io/acme-logistics-demo/c/transport-mode.html) in the vocabulary
links to [its table](https://mluttikh.github.io/acme-logistics-mart-demo/tables/transport-mode.html) in the
data mart, and the table links back to the term.

### What a source shows

How much of a source is shown is its `publish` setting:

| `publish` | Shows |
| --- | --- |
| `full` | Tables and columns, with their descriptions and owners. The default. |
| `names` | Tables and columns, without descriptions and owners. |
| `counts` | Only how often a source uses each entity: no tables or columns by name. |
| `impact-only` | Nothing. Only the checks and the editor know about the source. |

The editor published with the website follows the same setting: for a `counts` or `impact-only`
source it knows only how many places use each entity. The editor on your own computer
(`termloom edit`) shows everything.

### Both files as RDF

The digest and the manifest are JSON, and also JSON-LD: their `@context` says what each field is in SKOS,
OWL, Dublin Core, CSVW and R2RML. So a triple store or an RDF library can load both and join them. This
asks which tables and columns hold which term or property, with rdflib in Python:

```python
from rdflib import Graph

graph = Graph()
for file in ("https://mluttikh.github.io/acme-logistics-demo/api/digest.json",
             "https://mluttikh.github.io/acme-logistics-mart-demo/bindings.json"):
    graph.parse(file, format="json-ld")

for row in graph.query("""
    PREFIX csvw: <http://www.w3.org/ns/csvw#>
    PREFIX rdf:  <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    PREFIX rr:   <http://www.w3.org/ns/r2rml#>
    SELECT ?table ?column ?property WHERE {
      ?t rr:tableName ?table ; csvw:column/rdf:rest*/rdf:first ?c .
      ?c csvw:name ?column ; rr:predicate/rdfs:label ?property .
    }"""):
    print(*row)
```

The library fetches the contexts from termloom's documentation, so this needs a connection. Nothing in
termloom or varda does: they read the files as plain JSON. The reference says what each field becomes:
[digest](../../reference/ontology-digest.md#as-rdf), [manifest](../../reference/binding-manifest.md#as-rdf).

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
data**, to answer there.

## Answer what data asks for

A data team marks a column or table that needs a term the vocabulary doesn't have, and says what the
term should mean. The *Review room* lists these requests. Answer each one in one of three ways:

- **Start a term…** opens a new term with that text as its definition. Saving the term also saves the
  answer.
- **Use a term that is there…** picks a term, class or property that means it already.
- **No term…** says why there will be none.

On the command line:

```bash
termloom data requests                                         # what is asked, and the answers
termloom add term "Quantity on hand" --module warehousing \
    --answers logistics-mart/InventorySnapshot.quantity_on_hand  # a new term
termloom data answer InventorySnapshot.quantity_on_hand acmeo:grossWeight  # a term that is there
termloom data answer Party.country_code --no "Use the ISO country codes."  # no term
```

The answers to a source are in `data/<source>.answers.json`, beside its manifest, and are reviewed with
your other changes. An answer by itself is a [minor change](../../concepts/how-changes-flow.md).

The data team gets the answers with the vocabulary: the [digest](../../reference/ontology-digest.md)
lists them under `requests`. varda then offers the term in the place that asked for it, and one command
writes it in the table's file; see
[Get an answer to a request](https://mluttikh.github.io/varda/binding/#get-an-answer-to-a-request). In a
dbt project you write it in `meta` yourself.

When the column uses the term, the request is gone from the next manifest, and `termloom data pull` takes
the answer out of the file. An answer is to the words of a request: if the data team asks something else
for the column, or the term is deleted, the request is open again.

The digest and the website are public when your website is. Only a source with `publish: full` or `names`
has its requests and answers in the digest, and only `full` shows them on its page.

## Work beside the data's editor

When you keep the vocabulary and the data on one computer, run both editors:

```bash
termloom edit          # in the vocabulary's project
varda edit             # in the data's project
```

They find each other, without any settings:

- *In data* on a term's page, and *Used by* on its form, have a link **Open** beside each table and
  column. It opens that column in varda. So does each request in the *Review room*.
- In varda, **Start this term** beside a column that wants one opens a new term here, with the name,
  the definition and the module filled in. Saving it answers the request, also when the data team
  hasn't published the request yet.
- varda offers the new term at once, and says that it is newer than the release the data uses.

The pinned files remain what counts: `termloom check` and `varda check` don't look at the other
project. The data team can use the new term once you release the vocabulary and they pull that release.

termloom looks for varda at its usual address, `http://127.0.0.1:8765/`. For another address, or to stop
looking, write a file `ontology.local.yaml` beside `ontology.yaml`. It is for your computer only, so keep it
out of Git (a new project's `.gitignore` has it), and start the editor again:

```yaml title="ontology.local.yaml"
data:
  logistics-mart: http://127.0.0.1:9000/
  finance-mart: false
```

### On the websites

The two editors on the websites know each other as well. A digest and a manifest say in `links` how to open something in the
editor on their website, when it has one:

- **Open** beside a table or column opens it in varda's editor on the data's website, once you pulled a manifest that says so.
  varda writes it when `varda.yaml` has `site` and `web_editor`.
- In varda's editor, **Open the term** and **Start this term** go to the editor on your vocabulary's website, once the data
  project pinned a release that says so.

An editor that runs on your own computer goes first.

??? info "For another tool that wants to join in"

    `termloom edit` serves the [digest](../../reference/ontology-digest.md) of the files as they are now at
    `/api/digest.json`. The header `Link-Template` ([RFC 9652](https://www.rfc-editor.org/rfc/rfc9652)) of
    the answer says how to open something, with the relations `edit-form` and `create-form`
    ([RFC 6861](https://www.rfc-editor.org/rfc/rfc6861)):

    | Relation | Variables |
    |---|---|
    | `edit-form` | `iri`: any term, class, property or individual |
    | `create-form` | `name`, `definition`, `request` (source and request, as in `logistics-mart/Party.country_code`) and `near` (the IRI of something in the module it belongs in) |

    An editor of data does the same: it serves its [binding manifest](../../reference/binding-manifest.md) at
    `/bindings.json`, with an `edit-form` that has the variable `place`, the name of a table or column as in the
    manifest (`mart.dim_party.country_code`).

    A website can't send such a header, so the files have the same templates in `ontology.links` and `source.links`,
    relative to the website's address.

## What the checks say

With the manifests pinned, `termloom check` adds these checks:

| Check | Severity | When |
| --- | --- | --- |
| `data-retired` | warning | A deprecated or withdrawn entity is still used by a data source. The message names the tables, columns and codes, so the reviewers of a deprecation see who follows it. |
| `data-missing` | error | A data source uses an identifier that is no longer in the vocabulary. Deprecate instead of deleting, or use `termloom rename`, which leaves the old identifier. |
| `data-manifest` | error | A pinned manifest can't be read. |
| `data-answers` | warning | An answer to a request names a term that is gone, or the file of answers can't be read (an error). |
| `data-not-pulled` | warning | A source is listed but not pulled yet. |
| `data-relationship` | warning | A foreign key is bound to a relationship whose classes don't fit the two tables, or that runs the other way. See below. |
| `data-cardinality` | info | A foreign key keeps one value per row, but the relationship it is bound to lets a thing have any number. See below. |

Deprecating a term data uses is fine: the warning tells the reviewers what follows, and the data
team learns the replacement when they next pull the digest, because the digest says what replaces
it. Deleting a term leaves them with nothing to go on, so that's an error.

### Relationships and foreign keys

A foreign key is a column that holds a key of another table: `mart.fct_shipment.carrier_key` holds
the key of a row of `mart.dim_carrier`. Bound to a relationship (`is: acmeo:hasCarrier`), it says
which relationship a join stands for, and it says how many: a shipment's row has one carrier key, so
each shipment has at most one carrier. The data is many-to-one.

termloom compares that with what the ontology says about the relationship: whether it is functional
(`owl:FunctionalProperty`) or inverse functional, what its inverse says, and the rules of the
class on each side and of their broader classes, such as Shipment's "has shipper: exactly 1 Shipper".
When the ontology lets a shipment have any number of carriers, `data-cardinality` says so:

```text
INFO  has carrier (acmeo:hasCarrier): logistics-mart 1.0.0 keeps at most one Carrier for each Shipment,
      in mart.fct_shipment.carrier_key → mart.dim_carrier, but the ontology lets a Shipment have any
      number. If a Shipment never has more than one, make it functional (under How many: at most one)
      and give Shipment the rule "has carrier: exactly 1 Carrier"; if it can, the data keeps only one of them: tell the data team.
```

Either answer is fine, as long as it is said: a shipment that really has one carrier makes the
relationship many-to-one, and agents and the website then say so; a shipment that can have several
is a question for the data team. `data-relationship` is a warning: the rows of the two tables are of
other classes than its domain and range (a class and its broader or narrower
classes fit), or they fit the other way round, and the column should be bound to its inverse. A foreign key bound to nothing, or to a value property (a date key), isn't checked.

The checks run in the editor too, on the Workspace, and the relationship's form shows the foreign
keys bound to it under *How many*.

A foreign key isn't always about the row. In a table of shipping units, the shipper is the shipper of the
shipment, whose number is in each unit. A manifest says that with `of`, and the checks then look at the shipment
and not at the unit. In varda you write it as `determines:` at the number (since varda 0.8).

An amount can have another currency in each row. A manifest then names the column with the currency in
`unit_from`, and the website and the MCP server say to add up or compare only rows with the same one. In varda you
write it as `unit: {from: currency}` (since varda 0.9).

A unit such as `kg` is a label for people. A manifest can also have its code in [UCUM](https://ucum.org) as
`unit_code`, its term in QUDT as `unit_is`, and what it measures as `quantity_kind`. The MCP server gives them to
an assistant, and they are in the RDF (since varda 0.10).

The format of the manifest is in the [reference](../../reference/binding-manifest.md).
