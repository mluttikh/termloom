# Reference

Exact descriptions, for looking things up. Most of these pages are
generated from termloom's code and templates, so they match the version they were published with. Written by hand are this one, *What is on the website*, *Sources*, *What termloom does with data*, *What AI assistants get*, *How AI suggestions fare*, *A foundation in the downloads* and the Python API. The examples of the Python
API run as tests.

| Page | What's in it |
| --- | --- |
| [Commands](commands.md) | Every `termloom` command and option. |
| [`ontology.yaml` settings](settings.md) | Every setting of a project, with its default. |
| [Validation rules](validation-rules.md) | Every problem `termloom check` reports, and how to fix it. |
| [Workflows](workflows.md) | The GitHub workflows of a project: when they run and what they may do. |
| [Company variables](variables.md) | Repository and organisation variables the workflows read. |
| [Labels and issue forms](labels-and-forms.md) | The feedback labels and the fields of each form. |
| [What is on the website](website.md) | Each page of the website, and the files for programs next to them. |
| [Sources](sources.md) | Every kind and field of a source, and how it is written in RDF. |
| [What termloom does with data](data.md) | On the website, in the checks and as RDF. |
| [What AI assistants get](ai-server.md) | The tools of `termloom ai serve`, and context packs. |
| [How AI suggestions fare](ai-yield.md) | The columns of `termloom ai record yield`. |
| [A foundation in the downloads](foundation.md) | What others see of BFO, Common Core or IOF. |
| [Ontology digest](ontology-digest.md) | The file tools that bind data to the ontology read: every field. |
| [Binding manifest](binding-manifest.md) | The file a data source publishes to say what its tables and columns mean: every field. |
| [Python API](python-api.md) | Load, check, change, build and export a project from a Python script, and add an export format. |

## Files of a project

| Path | Contents |
| --- | --- |
| `ontology.yaml` | The [settings](settings.md). |
| `vocab/<module>/_scheme.ttl` | The module (a `skos:ConceptScheme`). Names starting with `_` are reserved for module-level files. |
| `vocab/<module>/<id>.ttl` | One term (a `skos:Concept`); with `layout: by-letter`, `vocab/<module>/<letter>/<id>.ttl`. See [File structure](../concepts/file-structure.md); other `.ttl` files work too. |
| `shapes/*.ttl` | [SHACL rules](../guides/engineers/shacl.md). |
| `reviews/<name>.yaml` | [Review campaigns](../guides/stewards/reviews.md). |
| `views/<name>.json` | [Saved views](../guides/editor/find.md#find-and-filter) of the editor's *Find and filter*. |
| `.github/workflows/` | The [workflows](workflows.md). |
| `.github/ISSUE_TEMPLATE/` | The [issue forms](labels-and-forms.md#issue-forms). |
| `feedback-bot/` | The optional [feedback bot](../guides/admins/feedback-bot.md), after `termloom upgrade --add feedback-bot`. |
| `AGENTS.md` | The conventions, for people and AI coding assistants. |
| `dist/` | Built website and merged files; not committed. |

## Vocabularies used

| Prefix | Vocabulary | Used for |
| --- | --- | --- |
| `skos:` | [SKOS](https://www.w3.org/TR/skos-reference/) | Terms, names, definitions, hierarchy, modules. |
| `adms:`, `admsstatus:` | [ADMS](https://www.w3.org/TR/vocab-adms/) | [Statuses](../concepts/statuses.md). |
| `dcterms:` | [DCMI Terms](https://www.dublincore.org/specifications/dublin-core/dcmi-terms/) | Replacements of deprecated terms, module metadata. |
| `rdfs:` | [RDF Schema](https://www.w3.org/TR/rdf-schema/) | Links to other pages (`rdfs:seeAlso`), comments. |
| `sh:` | [SHACL](https://www.w3.org/TR/shacl/) | Rules. |
