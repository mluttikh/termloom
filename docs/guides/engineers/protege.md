# Work in Protégé or another ontology tool

Tools like [Protégé](https://protege.stanford.edu/), TopBraid and VocBench edit one file, not a
folder of term files. `merge` makes that file, and `split` puts your changes back.

```bash
termloom merge -o ~/beans.ttl --module beans        # the module's terms, classes and properties in one file
# ... open ~/beans.ttl in the tool, edit, save as Turtle or RDF/XML ...
termloom split ~/beans.ttl --module beans --dry-run  # what would change
termloom split ~/beans.ttl --module beans            # write the changed terms
termloom validate
```

Leave out `--module` to merge every module. Commit the result and open a pull request as usual.

## What `split` does

- It rewrites only the terms that changed; files of unchanged terms are left alone, byte for byte. Ontology
  tools write some things in another order, such as the classes of a division, or say on the other class that
  two classes never overlap. That says the same, so the file stays as it is.
- A new term gets its own file, in the module of its `skos:inScheme`. A new class or property goes
  to `_ontology/<Id>.ttl` of the module of its `rdfs:isDefinedBy`, and a new axiom about several
  classes to the module's `_ontology.ttl`. See [Build an ontology](ontology.md).
- `skos:narrower` links become `skos:broader` on the narrower term, because termloom
  [stores only broader links](../../concepts/one-term-per-file.md#only-broader-links-are-stored).
- What the tool adds by itself is left out: the ontology header (`merge` adds one made from
  `ontology.yaml`, so the tool shows the right IRI and imports), `owl:NamedIndividual` on terms,
  declarations of SKOS's own properties.
- What the file says about names of others, such as `prov:Agent`, has no file here to go to. `split` lists
  those names and what was said. Say it about your own classes instead: *Carrier* is a kind of `prov:Agent`.
- When the project has a [foundation](foundation.md#what-others-get), the merged file has the names of its classes that you use, and `split` leaves those out again.
- In the merged file, a [source](../stewards/sources.md#for-other-tools) has its own address, and `dc:source` has it in words. `split` turns both back
  into the name of the source here. Take both away to remove a source from a term. To name another place in it, change the end of the words:
  *…, clause 3.1* becomes *…, clause 4*.
- The merged file also says what those sources are. Change a source itself in the editor or in its own file: `split` leaves out what the file says
  about it, and tells you when that is something else.
- Terms you removed in the tool keep their file, unless you pass `--allow-delete`. Approved terms are
  better deprecated than deleted: see [Statuses](../../concepts/statuses.md).
- If anything can't be placed (a term or class without a module, a term outside the base IRI), it
  changes nothing and says why.

`split` reads Turtle (`.ttl`), RDF/XML (`.owl`, `.rdf`), N-Triples (`.nt`) and JSON-LD (`.jsonld`).

!!! warning "Save the merged file outside the project"

    termloom reads every `.ttl` file in the project as part of the vocabulary. Save the merged file
    elsewhere, or in `dist/`, which is ignored. The default without `-o` is `dist/edit/<prefix>.ttl`.

## Comments

The term files are rewritten from the graph, so `#` comments in Turtle are lost. Put notes in
`skos:editorialNote` or `rdfs:comment`, which tools show and termloom keeps.
