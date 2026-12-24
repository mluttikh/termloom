# Logistics data mart

An example data source: a star schema of shipments and stock, described with
[varda](https://mluttikh.github.io/varda/) and bound to this vocabulary. `means:` in its files says
which class a table's rows are, which property a column holds, and which term a code stands for.

- `varda.yaml` has the settings, such as the vocabulary release that is pinned.
- `tables/` has a file for each fact and dimension, in a folder for each subject.
- `codes/` has the code lists, and `fields/` the metadata this team keeps itself: who owns a table,
  and which system fills it.
- `meaning/` holds the pinned release of the vocabulary (`varda bind pull acme 1.0.0`).
- `bindings.json` is what varda writes from all that: the binding manifest the data team publishes
  with each release. Don't edit it.

After a change, in this folder (`pip install "varda>=0.5"`):

```bash
varda check . --strict
varda generate . --out . --only bindings
```

Then run `termloom data pull` in the vocabulary's folder. It pins the manifest as
`data/logistics-mart.bindings.json`. The website shows the tables on its Data pages. The page of each
term says where they use it, with a link to the table's own page on the
[data mart's website](https://mluttikh.github.io/acme-logistics-mart-demo/).

In a real setup the data model lives in the data team's own repository, and `manifest` in
`ontology.yaml` is the address of their latest `bindings.json`. Here both are in the example, so it
works offline. The data mart also has
[a repository of its own](https://github.com/mluttikh/acme-logistics-mart-demo), which shows how that
looks.
