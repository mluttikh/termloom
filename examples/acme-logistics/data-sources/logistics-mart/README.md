# Logistics data mart

An example data source: a star schema of shipments and stock, described in LinkML with
[varda](https://github.com/mluttikh/varda) and bound to this vocabulary. Its tables say which class
their rows are, its columns which property they hold, and its codes which term they mean.

- `logistics.yaml` is the data model, with the bindings.
- `bindings.json` is what varda writes from it (`varda generate`): the binding manifest the data
  team publishes with each release.

In a real setup the data model lives in the data team's own repository, and `manifest` in
`ontology.yaml` is the address of their latest release's `bindings.json`. Here both are in the
example, so it works offline.

`termloom data pull` pins the manifest as `data/logistics-mart.bindings.json`. The website then shows
the tables on its Data pages, and where they use each term on the term's page.
