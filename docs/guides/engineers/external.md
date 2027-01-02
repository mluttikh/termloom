# Build on other ontologies

*For ontology engineers, at the command line and in the editor.*

Most ontologies reuse well-known ones instead of starting from nothing: a *Shipper* is a kind of
`schema:Organization`, a *Delivery* is a `prov:Activity`. termloom can keep a copy of such an
ontology or vocabulary in the project, read-only. The forms then offer its classes, the website shows
their names, `check` notices typos, and terms can be mapped to it.

Do you want one ontology under all of your classes, such as BFO or Common Core? That is a
[foundation](foundation.md), and one command sets it up.

## Add one

```bash
termloom external add schema      # Schema.org
termloom external add prov        # PROV-O
termloom external list
```

!!! note "termloom can't take over an existing ontology"

    An ontology that was made with another tool can be used read-only, as this page describes. It can't be
    imported to go on with it in termloom: only terms can, from [a spreadsheet](../stewards/spreadsheets.md) or
    [a SKOS vocabulary](../stewards/bring-a-vocabulary.md). Large ontologies say many things that termloom has no place for yet.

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
namespace, with their codes, and their names, definitions, examples and notes in the project's languages, and how they link:
broader class, domain and range, which classes never overlap, broader concept. Other rules, such as
"at least one", aren't in the copy. Schema.org, with about 2,500 classes and
properties, takes about 800 KB; PROV-O about 30 KB.

`termloom external remove schema` takes it away. With `--dry-run`, `add` and `remove` only say what they would do.

termloom never changes these files (`termloom check --fix` skips them). They aren't part of your vocabulary either: they aren't
published, and their terms don't appear on the website or in the editor's term lists.

## Move to another version { #another-version }

Your project keeps its copy until you decide otherwise. See first what another version would change for you:

```bash
termloom external update schema --dry-run
```

You get what this project uses and is different there: what is gone, retired, renamed or has another definition, where it has
another place among the broader classes, and which of your own classes and terms use it. For example:

```text
Partner terms 1.0 → 2.0: 2 new, 1 gone.
What this project uses, and is different (2):

- Lorry (partner:Lorry) is gone; another one has that name now, partner:L2: check that it means the same. Used by: Tipper.
- Vehicle (partner:Vehicle) has another definition. Used by: Truck.
  Before: Anything that moves goods.
  Now: Anything with wheels that moves goods.
```

Without `--dry-run` the command shows the same list, and asks before it changes the copy. The new version comes from where the
copy came from. Give another file or web address with `--source`. The version is the one that the ontology gives itself; when it
doesn't, give it with `--version`.

Then:

1. Run `termloom check`. It warns about each link to something that is gone (`unknown-external`) or retired
   (`retired-external`), with its name and, when there is one, what to use instead.
2. Repair those links, and reread your definitions that build on a changed one.
3. Open a pull request. Its summary has the same list for the reviewers, and says which [test cards](test-cards.md) come out differently. In the
   [Review room](../stewards/review-room.md) the other ontology is one change, with that list below it.

Ontologies sometimes move classes to a separate file under the same identifiers. Add that file as well, under a prefix of its own
and with the same `--namespace`: your links work again as they are.

Do you have a copy made before termloom 0.16? Update it too: it doesn't say yet which classes never overlap.

## When the license doesn't allow a copy

A copy holds the definitions of the other ontology, so its license must allow you to share them under yours. When it
doesn't, or when you aren't sure, keep only the names and codes:

```bash
termloom external add ~/Downloads/partner-terms.ttl --names-only \
  --prefix partner --namespace https://partner.example.com/def/ --title "Partner terms"
```

Your links still show a name instead of a web address, the forms still offer its classes, and `check` still finds typos. What
you miss are its definitions, and what follows from how its classes link. The setting `names_only` in `ontology.yaml`
remembers the choice for the next update. To get the full copy after all, remove the ontology and add it again. The
names are theirs too: name the source where your license asks for it.

## A code list of others

Your data may use a list that somebody else maintains, such as country codes, or CPV, the 9,454 product codes for
public tenders in the European Union. Don't import such a list as terms: you would have to write its definitions and
follow every change. Read it instead:

```bash
termloom external add ~/Downloads/cpv.ttl \
  --prefix cpv --namespace http://data.europa.eu/cpv/cpv/ --title "CPV 2008"
```

The copy keeps each code (`skos:notation`), its name and the code above it. Then link your own terms to it, under
[Links to other vocabularies](../editor/link-vocabularies.md): your *Office furniture* is the same as
`http://data.europa.eu/cpv/cpv/39130000`. The website shows the name, the code and the list. `termloom check` warns
when the list doesn't have the code, which is also how you notice that a new version dropped one.

A short list that you decide about yourself is different: make those codes
[terms of your own](../editor/describe-a-term.md).

## What it gives you

- **In the editor**, the pickers for *Subclass of*, *Disjoint with*, a property's classes and
  a rule's class also offer the external classes. They come after the project's own, with the
  ontology's name next to them.
- **On the command line**, `termloom add class --subclass-of prov:Agent` knows the prefix without
  an entry under `prefixes`.
- **On the website**, a link to `schema:Organization` says *Organization*, with its definition as a
  tooltip, instead of the bare web address. A term's links to other vocabularies do so too.
- **In the Connections picture** of a class's page, external classes are drawn with dotted borders.
- **`check`** warns about a class or property that refers to something the external ontology
  doesn't have, such as `schema:Organisation`, and about a term that is linked to it (rule `unknown-external`). It also finds a class that can
  never have members, because it is a kind of two classes that never overlap in the external ontology.
- **The [reasoner](reasoner.md)** draws conclusions from it, together with your own rules.
- **Mapping**: the editor's *Match with other vocabularies* shows each term next to similar names in the
  external ontology. See [Link terms to other vocabularies](../editor/link-vocabularies.md).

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
