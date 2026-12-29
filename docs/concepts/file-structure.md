# File structure

termloom has a **standard structure** for a project's files. Everything termloom writes follows it,
and it is what makes changes small and reviewable. It is a recommendation, not a requirement: files
you write by hand, with several terms in one file, work too.

## The rule: one home file per resource

Every named resource of the vocabulary has exactly one home file.

| Resource | Home file |
| --- | --- |
| A module (its `skos:ConceptScheme`) | `<module>/_scheme.ttl` |
| A code system (an `rdfs:Datatype` with a name) | `<module>/_scheme.ttl`, with its module |
| A term (`skos:Concept`) | `<module>/<id>.ttl`, or `<module>/<first letter>/<id>.ttl` with [`layout: by-letter`](../guides/engineers/large-modules.md) (a folder in a folder when one letter isn't enough) |
| A group of terms (`skos:Collection`, `skos:OrderedCollection`) | `<module>/_groups/<id>.ttl` ([Groups of terms](../guides/stewards/groups.md)) |
| An OWL class or property | `<module>/_ontology/<Id>.ttl` ([below](#classes-and-properties)) |
| Axioms about several classes (`owl:AllDisjointClasses`, …) | `<module>/_ontology.ttl` |

`<module>` is the module's folder (`path` in `ontology.yaml`, by default `vocab/<module id>`); a term's
module is its `skos:inScheme`; a group's is the module whose folder holds it, and its members may come from
any module. A term's file holds its statements and the blank nodes they lead to, and
nothing else. Links between terms are stored once: `skos:broader` on the narrower term, and
`skos:topConceptOf` on top terms. See [One term per file](one-term-per-file.md) for why.

### Reserved names

Names starting with `_`, directly in a module folder, are **module-level**: `_scheme.ttl`,
`_ontology.ttl` and the folders `_ontology/` (below) and `_groups/`. They never hold terms,
so term identifiers can't start with `_`. The one exception is the folder named just `_`, which
`layout: by-letter` uses for identifiers that don't start with a letter or digit.

Term identifiers also can't contain `/`: letters, digits, dashes, dots and underscores only.
`termloom add term`, `sheet import` and the editor refuse other identifiers.

## Free structure

You may also write files your own way: several terms in one file, a term spread over two files, files
named after a topic. termloom reads every `.ttl` file in the project (except `shapes/` and `dist/`), so
the website, `check`, `diff`, `convert to protege` and the editor work with them:

| | With files that hold several terms |
| --- | --- |
| Website, `check`, `diff`, `convert to protege` | Work as usual. |
| Editor (website and `termloom edit`) | Changes a term inside the file and keeps the other terms as they are. |
| Accepting a suggestion | Changes the term inside the file. |
| `termloom add term`, `sheet import`, the editor's *new term*, a proposed new term | Find terms in any file, so they never add a term twice. They never overwrite a file that holds other terms. |
| `termloom set --layout` | Moves only files that hold one term; it leaves the others and says so. |
| `termloom convert from` | Puts each term back in the file it came from. |

What you lose is what the standard structure gives: a change to one term shows up as a change to a
file with other terms in it, two people editing different terms in the same file can get merge
conflicts, and a file's history mixes the histories of its terms.

## Moving to the standard structure

[`termloom check --only tidy --fix`](../guides/engineers/tidy.md) puts every term and module in its home file, keeping
history where it can. It is optional, never runs by itself, and changes only *where* statements are
stored, not what they say. Teams that want the standard structure enforced can run
`termloom check --only tidy` in their pull-request checks.

## Classes and properties

A module can grow into an ontology without anything in the vocabulary moving or being renamed:
classes and properties get their own namespace and folder, next to the terms.

```text
vocab/<module>/_scheme.ttl            the module (a concept scheme), and its code systems
vocab/<module>/<id>.ttl               terms (concepts)
vocab/<module>/_ontology/<Id>.ttl     one class or property per file, with its rules (blank nodes)
vocab/<module>/_ontology.ttl          axioms about several classes, such as owl:AllDisjointClasses
```

| Resource | IRI | Home file |
| --- | --- | --- |
| A term (concept) | `<base_iri><id>`, e.g. `…/def/pallet` | `<module>/<id>.ttl` |
| An OWL class or property | `<ontology.iri><Id>`, by default `<base_iri>ontology/<Id>`, e.g. `…/def/ontology/Pallet` | `<module>/_ontology/<Id>.ttl` |
| An axiom about several classes | | `<module>/_ontology.ttl` |
| The ontology header (`owl:Ontology`, imports) | `ontology.iri` without its last `/` or `#` | none: made from `ontology` in `ontology.yaml` |

A class or property's module is its `rdfs:isDefinedBy`. Why the namespace is separate:

- **A concept and a class are different things.** See [Terms and classes](terms-and-classes.md).
- **Nothing in the vocabulary changes.** Term ids can't contain `/`, so `<base_iri>ontology/…` can
  never clash with a term.
- **`pallet` and `Pallet` can both exist.** They are in different folders, so their files don't clash
  on Windows and macOS. Ids that differ only in upper/lower case are refused within each namespace.
- **Different people, different parts.** A `CODEOWNERS` file can give the `_ontology/` folders to
  ontology engineers while stewards keep the terms.

`termloom check --only tidy --fix` puts classes, properties and axioms in these places too; `termloom set --layout` only moves
term files.
