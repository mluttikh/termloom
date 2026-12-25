# Build on other ontologies

Most ontologies reuse well-known ones instead of starting from nothing: a *Shipper* is a kind of
`schema:Organization`, a *Delivery* is a `prov:Activity`. termloom can keep a copy of such an
ontology or vocabulary in the project, read-only. The forms then offer its classes, the website shows
their names, `validate` notices typos, and terms can be mapped to it.

## Add one

```bash
termloom external add schema      # Schema.org
termloom external add prov        # PROV-O
termloom external list
```

!!! note "termloom can't take over an existing ontology"

    An ontology that was made with another tool can be used read-only, as this page describes. It can't be
    imported to go on with it in termloom: only terms can, from [a spreadsheet](spreadsheet.md). Large
    ontologies say many things that termloom has no place for yet.

Known names: `schema` (Schema.org), `prov` (PROV-O), `org` (the Organization ontology), `dcat`, `foaf`,
`locn` (ISA Core Location), and the vocabularies data binds to most: `rdfs` (RDF Schema), `skos`,
`dcterms` (DCMI Metadata Terms) and `qudt` (QUDT, for quantities and units). For any other ontology or
SKOS vocabulary, give a file or a web address, its prefix and its namespace:

```bash
termloom external add ~/Downloads/partner-terms.ttl \
  --prefix partner --namespace https://partner.example.com/def/ --title "Partner terms"
```

Each one becomes a file `external/<prefix>.ttl` and an entry under `external` in `ontology.yaml`.
Commit both. The file is a compact copy. It keeps the classes, properties and SKOS concepts in the
namespace, with their names and definitions in the project's languages, and how they link:
broader class, domain and range, which classes never overlap, broader concept. Other rules, such as
"at least one", aren't in the copy. Schema.org, with about 2,500 classes and
properties, takes about 800 KB; PROV-O about 30 KB.

To update it to a newer version, run `termloom external add` again. Do that too for a copy made before
termloom 0.16: it doesn't say yet which classes never overlap. `termloom external remove schema`
takes it away.

termloom never changes these files (`termloom fmt` skips them). They aren't part of your vocabulary either: they aren't
published, and their terms don't appear on the website or in the editor's term lists.

## What it gives you

- **In the editor**, the pickers for *Subclass of*, *Disjoint with*, a property's classes and
  a rule's class also offer the external classes. They come after the project's own, with the
  ontology's name next to them.
- **On the command line**, `termloom add-class --subclass-of prov:Agent` knows the prefix without
  an entry under `prefixes`.
- **On the website**, a link to `schema:Organization` says *Organization*, with its definition as a
  tooltip, instead of the bare web address.
- **In the Connections picture** of a class's page, external classes are drawn with dotted borders.
- **`validate`** warns about a class or property that refers to something the external ontology
  doesn't have, such as `schema:Organisation` (rule `unknown-external`). It also finds a class that can
  never have members, because it is a kind of two classes that never overlap in the external ontology.
- **The [reasoner](reasoner.md)** draws conclusions from it, together with your own rules.
- **Mapping**: the editor's *Match with other vocabularies* shows each term next to similar names in the
  external ontology. See [Link terms to other vocabularies](../stewards/editor.md#link-terms-to-other-vocabularies).

## Looking terms up outside the project

The editor can also look a term's name up in Wikidata, or in a vocabulary published with
[Skosmos](https://skosmos.org/) (such as Finto's YSO). It then suggests a definition to start from
and a link to the same thing. This is **off by default**, because it sends the term's name to that
service when someone clicks *Look up*. Switch it on per project in `ontology.yaml`:

```yaml
lookups:
  wikidata: true
  vocabularies:
    - title: YSO
      url: https://finto.fi/rest/v1/
      vocab: yso
      lang: fi
```

Nothing is sent until someone clicks. The editor says what will be sent next to the button. Lookups
in the external ontologies above happen in the browser and send nothing anywhere.
