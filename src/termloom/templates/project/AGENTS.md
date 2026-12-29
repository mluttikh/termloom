# Working on this ontology (guide for AI agents and contributors)

This repository holds a SKOS vocabulary/ontology in Turtle, managed with **termloom**.
Configuration is in `ontology.yaml`; the published website is generated from these files.

## Layout

- `vocab/<module>/_scheme.ttl`: the module (a `skos:ConceptScheme`).
- `vocab/<module>/<id>.ttl`: **one term per file**. The file name is the term's id. A module with
  `layout: by-letter` in `ontology.yaml` keeps its terms in `vocab/<module>/<first letter>/<id>.ttl`, and with
  `letters: 2` in a folder per letter, `<first>/<second>/<id>.ttl`;
  `termloom add term` puts new terms in the right place, and `termloom check` warns about misplaced files.
  Names starting with `_` directly in a module folder are module-level (`_scheme.ttl`, `_ontology.ttl`,
  `_ontology/`), so ids never start with `_` and never contain `/`.
- `vocab/<module>/_ontology/<Id>.ttl`: **one OWL class or property per file**, with its restrictions;
  `vocab/<module>/_ontology.ttl`: axioms about several classes (`owl:AllDisjointClasses`). See
  "Classes and properties" below.
  Hand-written files with several terms also work; `termloom check --only tidy --fix` gives every term its own file
  when the team wants that.
- `shapes/`: SHACL rules every term must satisfy.
- `questions/<module>.yaml`: competency questions (`- question:` with an optional SPARQL `query`) and
  test cards (`- test: Every Pallet is a Shipping unit`), checked by `termloom check`.
- `reviews/<name>.yaml`: review campaigns (title, deadline, reviewers, which terms).
- `views/<name>.json`: saved views, written by the editor: a filter of *Find and filter* (title, filters, query),
  a Connections picture (`connections`: the IRI it is about, those opened, kinds hidden) or the Map (`map`).
- `guide/<module>.json`: questions of `termloom guide` that people answered with a no, written by the editor. Don't
  propose a subclass, relation or class that is in it.
- `patterns/<name>.yaml`: pattern forms, to make many similar terms or classes (fields, and the name,
  definition, parents and rules with `{field}` in them); used by the editor and `termloom sheet fill`.
- `articles/<module>/<name>.md`: articles, longer explanations in Markdown with pictures next to them. The
  front matter's `about` lists the terms one explains (by id; the first is its main subject); link terms in
  the text as `[[id]]` or `[[id|text]]`. An article explains a definition and never replaces it: write the
  definition first. Files and folders starting with `_` or `.` aren't articles (`.obsidian/`).
  Pictures go in an `assets/` folder next to the article, with alt text (`![what it shows](assets/x.png)`).
  When a pull request changes a term's definition, its comment lists the articles that may now be out of
  date: say which ones still hold and which don't. The fields `checked` and `checked_by` say that a person read
  the article: never set or change them yourself; the person clicks *I checked this* in the editor. A change to an article alone is minor.
- `sources/<name>.md`: what definitions and articles rest on, one file each: `type` (book, paper, article, report, media, talk,
  standard, law, document, webpage, dataset, software, system, ticket, message, meeting, person or other) and `title`, and what
  else is known. Name one in an article as `[@name, page 2]`, and on a term as `<…/sources/name#page%202>`: `cmns-av:directSource` when
  the definition has its words, `dcterms:source` when it is based on it. Only name a source that you were given or have read, and
  never yourself: an assistant's answer is no source. `access: internal` or `restricted` for what the public may not see.
- Branches `edit/<user>-<time>` come from the browser editor (one commit per saved term).
- `dist/`: generated output. Never edit it.

## Rules

1. **Never change an existing id**, and don't move or rename term files by hand (`termloom check --only tidy --fix` and
   `termloom set <module> --layout` do that and keep the history). Ids are permanent; rename by changing `skos:prefLabel`.
   When an id is really wrong, `termloom rename <old> <new>` changes it everywhere and keeps the old one
   as a deprecated entry that points to the new one.
   New ids are lowercase words joined by dashes (`bonded-warehouse`), and never differ from an
   existing id only in upper/lower case: on Windows and macOS those are the same file.
2. Store only `skos:broader` (never `skos:narrower`) and `skos:topConceptOf` for terms without a broader
   term. Narrower links and `skos:hasTopConcept` are derived on publish, so a change touches one file.
3. Every term needs: one `skos:prefLabel` per language, a `skos:definition`, `skos:inScheme`, and an
   `adms:status` (draft, approved, deprecated, withdrawn). New terms start as **draft**.
4. Definitions: one or two sentences; start with the broader kind of thing, then what makes it
   different ("A shipping unit that ..."). Do not repeat the term in its own definition.
5. Synonyms go in `skos:altLabel`; they must not equal any `skos:prefLabel` in the same module.
   Codes that data stores go in `skos:notation`, typed by their code system
   (`"ROAD"^^acme:transport-codes`); a system is an `rdfs:Datatype` with an `rdfs:label` in the
   module's `_scheme.ttl`. A code means one term in its system: never reuse a deprecated term's code.
6. Do not delete terms that were ever approved: set status `deprecated`, add `owl:deprecated true`
   and `dcterms:isReplacedBy` pointing at the replacement.
7. Before committing, run:
   ```
   termloom check --fix   # formats the files, and must report no errors
   ```

## Classes and properties

- A class is not a term: the term `acme:pallet` (`skos:Concept`) and the class `acmeo:Pallet`
  (`owl:Class`) are separate resources. Never make a term also a class. A class that models a term
  points to it with `dcterms:subject`.
- Classes and properties live in the ontology namespace (`ontology.iri` in `ontology.yaml`, by default
  `base_iri` + `ontology/`). Class ids are UpperCamelCase (`ShippingUnit`), property ids lowerCamelCase
  (`hasShipper`). The file name is the id.
- Each needs an `rdfs:label` per language, a `skos:definition`, `rdfs:isDefinedBy` with its module's
  IRI, and an `adms:status`. Use `rdfs:subClassOf` for the class hierarchy, not `skos:broader`.
- Don't add an `owl:Ontology` header: termloom makes it from `ontology` in `ontology.yaml`.
- Add them with `termloom add class` and `termloom add property`; write restrictions by hand.

## Useful commands

```
termloom add term "Name" --module <module> --definition "..." --broader <id> --other-name "..."
termloom sheet import glossary.csv --module <module>
termloom add class --module <module> --term <term id> --subclass-of "Broader class"
termloom add property "has owner" --module <module> --domain <Class> --range <Class or datatype>
termloom diff --base origin/main     # plain-language summary of your change
termloom ci route --base origin/main    # minor or major, and whose approval it needs
termloom github owners                  # after changing a steward in ontology.yaml
termloom convert to protege -o ../all.ttl   # one file for Protégé etc.; afterwards: termloom convert from ../all.ttl
termloom check --only tidy              # does every term have a file of its own?
termloom build && open dist/site/index.html
```

## Handling feedback issues

Issues labelled `feedback` come from domain experts via the website. The form fields include the
term's identifier (`Term`), the current definition and the suggestion.

Simple suggestions (a new definition, name, synonyms, broader or related terms, or a new term) don't
need you: when a maintainer adds the label `accepted`, a workflow opens the pull request. Work on
the others (and on pull requests on `suggestion/issue-<n>` branches, if asked) like this:

1. Read the suggestion and the term file (`vocab/<module>/<id>.ttl`).
2. Make the smallest change that addresses it; keep the expert's wording where it is accurate.
3. Open a pull request whose description says, in plain language, what changed and includes
   `Closes #<issue>`. Ask the module steward (see `ontology.yaml`) to review; a major change needs their approval.
4. Never merge your own pull request. If the request is unclear or conflicts with other terms,
   comment on the issue instead of guessing.

Issues labelled `review` are verdicts in a review campaign. A plain *Looks good* is closed
automatically; handle *Needs a change* like any other suggestion. Don't edit the tracking issues
(label `review-campaign`): a workflow rewrites them.
