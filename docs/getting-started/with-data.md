# Terms and data together

In this tutorial you build two small projects for a coffee roastery: a **vocabulary** with termloom, that says
what the words mean, and a **data model** with [varda](https://mluttikh.github.io/varda/), that says which tables
there are. Then you link them. A reader of a table sees what it means, and a reader of a term sees which tables
hold it.

It takes about twenty minutes, all on your own computer, and you need no knowledge of either tool. You do need
[Git](https://git-scm.com/) and [uv](https://docs.astral.sh/uv/).

!!! note "Tested"

    The commands and files on this page run in a test, with the newest version of both tools.

## Install both

```bash
uv tool install termloom
uv tool install varda
```

<!-- until 0.25.0 -->
!!! note "0.25 isn't released yet"

    The commands on this website have the names of 0.25 ([the old names](../guides/admins/upgrade.md#commands-with-a-new-name)). Until it is there, install the
    newest version from GitHub: `uv tool install --force "termloom @ git+https://github.com/mluttikh/termloom"`.

This tutorial needs termloom 0.16 and varda 0.7, or newer; `uv tool upgrade termloom varda` gets you there from older ones.
There are [other ways to install termloom](install.md).

Make a folder for the two projects:

<!-- test -->
```bash
mkdir coffee
cd coffee
```

Type every command below in that folder. `-C` says which of the two projects a command is for.

## The vocabulary

<!-- test -->
```bash
termloom init vocabulary --title "Roastery Vocabulary" \
    --base-iri https://data.example.com/def/ --prefix rst
termloom -C vocabulary add module roasting --title "Roasting" \
    --description "What happens to coffee beans in the roastery."
termloom -C vocabulary add term "Roast batch" --module roasting \
    --definition "Coffee beans that are roasted together, in one machine and at one time."
termloom -C vocabulary add term "Roast level" --module roasting \
    --definition "How dark coffee beans are after roasting."
termloom -C vocabulary add term "Green bean" --module roasting \
    --definition "A coffee bean that has been dried but not yet roasted."
```

Each term has a file of its own. `rst:roast-batch` is the short form of its identifier.

The data model will link to the vocabulary's website, so the vocabulary has to say where that is. For now it is on
your own computer. In `vocabulary/ontology.yaml`, find `url: ""` under `site:` and write the address between the
quotes:

<!-- replace: vocabulary/ontology.yaml: url: "" -->
```yaml title="vocabulary/ontology.yaml"
url: "http://127.0.0.1:8000/"
```

Check it, and build the website:

<!-- test -->
```bash
termloom -C vocabulary check
termloom -C vocabulary build
```

## The data model

<!-- test -->
```bash
varda init mart --title "Roastery data mart"
```

The roastery keeps a row for every batch it roasts, and a list of its machines. That is a **fact** table and a
**dimension**. Make a folder `mart/tables` with these two files:

```yaml title="mart/tables/machine.yaml"
dimension: Machine
description: A machine that roasts coffee beans.
scd_type: 1
natural_key: machine_code
attributes:
  machine_code: text(10)
  machine_name: text(60)
```

```yaml title="mart/tables/roast_batch.yaml"
fact: RoastBatch
description: A batch of beans that went through a roasting machine.
fact_type: transaction
grain: one row per batch
grain_columns: [batch_number]
dimensions:
  machine: Machine
degenerate_dimensions:
  batch_number: text(20)
  roast_level: text(10)
measures:
  green_weight:
    type: decimal(8,2)
    unit: kg
    additivity: additive
    description: Weight of the beans before roasting.
```

The *grain* is what one row stands for. *Additive* means that you may add the weights up.
[varda's own tutorial](https://mluttikh.github.io/varda/getting-started/) explains the rest, and makes SQL from it.
You can also fill in a form instead of writing the files: `varda -C mart edit`.

<!-- test -->
```bash
varda -C mart check
```

```text
2 tables checked against 57 rules (varda 0.9.0): 0 errors, 0 warnings
```

## Say what the tables mean

The vocabulary's website has a file with every term in it, the [digest](../reference/ontology-digest.md). Give the
data model a copy, and ask which terms fit:

<!-- test -->
```bash
varda -C mart bind pull rst vocabulary/dist/site/api/digest.json
varda -C mart bind suggest
```

```text
Machine.machine_code: means: dcterms:identifier  "Identifier" (dcterms:identifier)
    the table's natural key: what identifies a row
Machine.machine_name: means: rdfs:label  "label" (rdfs:label)
    the machine's name
RoastBatch: means: rst:roast-batch  "Roast batch" (rst:roast-batch)
    its name is the term's: roast batch; it is still a draft in the ontology
RoastBatch.roast_level: means: rst:roast-level  "Roast level" (rst:roast-level)
    its name is the term's: roast level; it is still a draft in the ontology
```

It found the terms for *RoastBatch* and its *roast_level*, and two properties that every vocabulary shares. These fit, so take them over:

<!-- test -->
```bash
varda -C mart bind suggest --apply
```

That added `means:` to both files. A column can also mean something that only you know. Add the last line
to `mart/tables/roast_batch.yaml`, so that it reads:

```yaml title="mart/tables/roast_batch.yaml" hl_lines="18"
fact: RoastBatch
description: A batch of beans that went through a roasting machine.
fact_type: transaction
grain: one row per batch
grain_columns: [batch_number]
means: rst:roast-batch
dimensions:
  machine: Machine
degenerate_dimensions:
  batch_number: text(20)
  roast_level: {type: text(10), means: rst:roast-level}
measures:
  green_weight:
    type: decimal(8,2)
    unit: kg
    additivity: additive
    description: Weight of the beans before roasting.
    means: {related: rst:green-bean}
```

A term by itself, as at `roast_level`, says that the column holds just what the term describes. `related` says that the two have to do with each
other: a weight isn't a bean. [All the ways to say it](https://mluttikh.github.io/varda/binding/#what-means-can-say)
are in varda's guide.

## Tell the vocabulary

Now the other way around. The data model writes a file too, `bindings.json`, with what each table and column means.
It needs the address of its own website, for the links back. Add this line to `mart/varda.yaml`:

<!-- append: mart/varda.yaml -->
```yaml title="mart/varda.yaml"
site: http://127.0.0.1:8766/
```

And say in `vocabulary/ontology.yaml` where the file is, at the end:

<!-- append: vocabulary/ontology.yaml -->
```yaml title="vocabulary/ontology.yaml"
data:
  - name: mart
    title: Roastery data mart
    manifest: ../mart/out/bindings.json
```

Write the file, and read it on the other side:

<!-- test -->
```bash
varda -C mart generate --only bindings --out mart/out
termloom -C vocabulary data pull
```

## See the two websites

Open two terminals in the folder `coffee`. In the first:

```bash
termloom -C vocabulary serve
```

And in the second:

```bash
varda -C mart serve
```

Both websites open in your browser. Go to the table *RoastBatch* and follow its meaning: you are on the term's page,
in the vocabulary. *In the data* there leads back to the table. At the top of each page, **Vocabulary** and **Data**
switch between the two.

Leave both running.

## Ask for a term

The machines have no term yet. The person who describes the data can ask for one, with `wanted`:

```yaml title="mart/tables/machine.yaml" hl_lines="3"
dimension: Machine
description: A machine that roasts coffee beans.
means: {wanted: A machine that roasts coffee beans.}
scd_type: 1
natural_key: machine_code
attributes:
  machine_code: {type: text(10), means: dcterms:identifier}
  machine_name: {type: text(60), means: rdfs:label}
```

The vocabulary hears of it with the next file:

<!-- test -->
```bash
varda -C mart generate --only bindings --out mart/out
termloom -C vocabulary data pull
```

```text
  1 new request for a term: mart.dim_machine
```

The person who looks after the vocabulary adds the term, and says which request it answers:

<!-- test -->
```bash
termloom -C vocabulary add term "Roasting machine" --module roasting \
    --definition "A machine that roasts coffee beans." --answers Machine
termloom -C vocabulary build
```

In the editor, the *Review room* lists the requests, each with a button that starts the term.

The answer comes back with the vocabulary, to the table that asked:

<!-- test -->
```bash
varda -C mart bind pull rst vocabulary/dist/site/api/digest.json
```

```text
answers to what these files ask for:
  Machine: "Roasting machine" (rst:roasting-machine)
```

Take it over. This writes `means: rst:roasting-machine` where `wanted` was, as *Use it* does in `varda edit`:

<!-- test -->
```bash
varda -C mart bind suggest --accept Machine
varda -C mart check
varda -C mart generate --only bindings --out mart/out
termloom -C vocabulary data pull
termloom -C vocabulary build
```

`check` says that the terms are still drafts. That is right: nobody has approved them yet. Reload the pages in your
browser: the machine has a term, and the term has a table.

!!! tip "The same in two editors"

    Run `termloom -C vocabulary edit` in one terminal and `varda -C mart edit` in another. They find each other: *Start
    this term* in varda opens the new term in termloom, and *Open* on a term's page opens the column in varda. See
    [Work beside the data's editor](../guides/engineers/data.md#work-beside-the-datas-editor).

## With your own team

What you did by hand on one computer goes by itself on GitHub:

- Each project gets a **repository of its own**, with its own people and its own pace. Both `init` commands wrote the
  workflows that check each change and publish the website. In `site.url` and `site:` you write the real addresses.
- The data model takes a **release** of the vocabulary, not a file from your disk:
  `varda bind pull rst 1.0.0`. It says what changed for your tables, and which terms were renamed or retired. See
  [Linking to a vocabulary](https://mluttikh.github.io/varda/binding/).
- The vocabulary reads the published `bindings.json`, and then **warns** when a change would leave the data behind.
  See [Data that uses the vocabulary](../guides/engineers/data.md).

The two Acme Logistics examples work this way: the
[vocabulary](https://mluttikh.github.io/acme-logistics-demo/) and the
[data mart](https://mluttikh.github.io/acme-logistics-mart-demo/).

The vocabulary here has only words. [From words to an ontology](tutorial/5-ontology.md) adds classes and relations, which tables can
link to as well.

Go on with [termloom's tutorial](tutorial/1-create.md), which puts a vocabulary on GitHub, or
[varda's](https://mluttikh.github.io/varda/getting-started/), which makes SQL from a data model.
