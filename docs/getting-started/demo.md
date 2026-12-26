# Try the demo

The demo is the vocabulary of **Acme Logistics**, a fictional company: 39 terms about shipping,
warehousing and the fleet, in English and Dutch, with stewards, a review campaign and real feedback.
The Shipping module has also grown into an ontology: classes such as
[Shipment](https://mluttikh.github.io/acme-logistics-demo/o/Shipment.html), with properties and rules.

- **Website:** <https://mluttikh.github.io/acme-logistics-demo/>. Browse the tree, open a term and
  try the buttons. The editor is at [`/edit/`](https://mluttikh.github.io/acme-logistics-demo/edit/).
- **Repository:** <https://github.com/mluttikh/acme-logistics-demo>. Look at
  [the issues](https://github.com/mluttikh/acme-logistics-demo/issues?q=is%3Aissue) (feedback, as the
  triage workflow labelled and answered it) and
  [the pull requests](https://github.com/mluttikh/acme-logistics-demo/pulls?q=is%3Apr) (each with a
  change summary and a link to its preview).

## On your computer

The same project is in termloom's repository, in `examples/acme-logistics`:

```bash
git clone https://github.com/mluttikh/termloom && cd termloom
uv sync
cd examples/acme-logistics
uv run termloom check        # no problems
uv run termloom serve        # the website, on http://127.0.0.1:8000
uv run termloom edit         # the editor, saving into the files
```

Things to try:

- Run `termloom guide shipping`: how far the module is in [five steps](../concepts/pipeline.md), and what to do next. `termloom guide warehousing` shows
  one with only shared words.
- Open `vocab/warehousing/picking.ttl`: this is a whole term.
- Open `vocab/shipping/_ontology/Shipment.ttl`: a class, with rules, that models the term
  `vocab/shipping/shipment.ttl`.
- Remove the definition from a term and run `termloom validate`.
- Run `termloom edit picking`, change the definition, and see the file change with `git diff`.
- In the editor, click **Map** and colour it by *Status*: the drafts stand out. Click *Shipping unit*
  to zoom in.
- In the editor, open *Shipment* and look at **Connections**: select *Delivery* and click **Show its
  connections**, then try the arrow keys.
- On the website, open **Network** (the demo has `site.network: true`): click *Shipment* and see what
  it is connected to, then colour it by *Module*.
- On the website, open **Pictures**: *Pallets and where they are stored* is a saved picture
  (`views/pallets-and-where-they-are-stored.json`), and *Warehousing, by status* a saved map.
- Open `questions/shipping.yaml`: its test cards, such as *No Pallet is a Container*, are checked on
  every change. Add `- test: Every Pallet is a Container` and run `termloom validate`: it contradicts
  the ontology, and the website's *Shipping* page says why.
- Add another name to a term and run `termloom route --base HEAD`: a minor change. Change its definition
  and run it again: now it is major, and needs the approval of the steward of its module.

Put everything back with `git checkout .` afterwards.
