# What termloom does with data

What the website shows, what `termloom check` looks at and how it all is written in RDF, once a project has [data that uses the vocabulary](../guides/engineers/data.md).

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
[digest](ontology-digest.md#relationship) carries them, so the data's website can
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

## What the checks say

With the manifests pinned, `termloom check` adds these checks:

| Check | Severity | When |
| --- | --- | --- |
| `data-retired` | warning | A deprecated or withdrawn entity is still used by a data source. The message names the tables, columns and codes, so the reviewers of a deprecation see who follows it. |
| `data-missing` | error | A data source uses an identifier that is no longer in the vocabulary. Deprecate instead of deleting, or use `termloom rename`, which leaves the old identifier. |
| `data-manifest` | error | A pinned manifest can't be read. |
| `data-answers` | warning | An answer to a request names a term that is gone, or the file of answers can't be read (an error). |
| `data-not-pulled` | warning | A source is listed but not pulled yet. |
| `data-relationship` | warning | A foreign key is bound to a relationship whose classes don't fit the two tables, or that runs the other way. See [Relationships and foreign keys](#relationships-and-foreign-keys). |
| `data-cardinality` | info | A foreign key keeps one value per row, but the relationship it is bound to lets a thing have any number. See the same part. |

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

The format of the manifest is in the [reference](binding-manifest.md).

## Both files as RDF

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
[digest](ontology-digest.md#as-rdf), [manifest](binding-manifest.md#as-rdf).

## For another tool that wants to join in

`termloom edit` serves the [digest](ontology-digest.md) of the files as they are now at
`/api/digest.json`. The header `Link-Template` ([RFC 9652](https://www.rfc-editor.org/rfc/rfc9652)) of
the answer says how to open something, with the relations `edit-form` and `create-form`
([RFC 6861](https://www.rfc-editor.org/rfc/rfc6861)):

| Relation | Variables |
|---|---|
| `edit-form` | `iri`: any term, class, property or individual |
| `create-form` | `name`, `definition`, `request` (source and request, as in `logistics-mart/Party.country_code`) and `near` (the IRI of something in the module it belongs in) |

An editor of data does the same: it serves its [binding manifest](binding-manifest.md) at
`/bindings.json`, with an `edit-form` that has the variable `place`, the name of a table or column as in the
manifest (`mart.dim_party.country_code`).

A website can't send such a header, so the files have the same templates in `ontology.links` and `source.links`,
relative to the website's address.
