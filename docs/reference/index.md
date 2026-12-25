# Reference

Exact descriptions, for looking things up. Except for this one and the Python API, these pages are
generated from termloom's code and templates, so they match the version they were published with. The examples of the Python
API run as tests.

| Page | What's in it |
| --- | --- |
| [If you know databases](if-you-know-databases.md) | What each part of a vocabulary and an ontology looks like in a database, and the difference. |
| [Commands](commands.md) | Every `termloom` command and option. |
| [`ontology.yaml` settings](settings.md) | Every setting of a project, with its default. |
| [Validation rules](validation-rules.md) | Every problem `termloom validate` reports, and how to fix it. |
| [Workflows](workflows.md) | The GitHub workflows of a project: when they run and what they may do. |
| [Company variables](variables.md) | Repository and organisation variables the workflows read. |
| [Labels and issue forms](labels-and-forms.md) | The feedback labels and the fields of each form. |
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
| `views/<name>.json` | [Saved views](../guides/stewards/editor.md#find-and-filter) of the editor's *Find and filter*. |
| `.github/workflows/` | The [workflows](workflows.md). |
| `.github/ISSUE_TEMPLATE/` | The [issue forms](labels-and-forms.md#issue-forms). |
| `feedback-bot/` | The optional [feedback bot](../guides/admins/feedback-bot.md). |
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
