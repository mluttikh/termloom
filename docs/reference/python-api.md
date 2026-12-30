# Python API

Use termloom from a Python script: load a project, check it, change its terms, build its website and export it. For example
to take over names from another system every night, or to write the vocabulary in a format your company uses.

The API is small on purpose: only the names on this page are meant for other programs. Until version 1.0 they can still
change; the [changelog](../changelog.md) then says so. Everything else in the package can change with any release.

The examples run on the [demo project](https://github.com/mluttikh/termloom/tree/main/examples/acme-logistics), in its folder.

## Load and check

```python
import termloom

project = termloom.load()

for issue in project.check():
    if issue.severity == "error":
        print(issue.file, issue.message)
```

`termloom.load(path)` takes the project's folder. Without it, termloom looks in the current folder and the ones above it, like
the commands do. A file that can't be read doesn't stop it: `check()` reports it.

`check()` gives what [`termloom check`](commands.md#check) reports, as a list. Each issue has `severity`
(`"error"`, `"warning"` or `"info"`), `rule` (see [Validation rules](validation-rules.md)), `message`, `focus` (the web address of
the term or class, or empty) and `file`.

## Read the sources

```python
for source in project.sources():
    print(source["title"], "-", len(source["articles"]), "articles")
```

```text
EN 13698-1:2003: Pallet production specification - Part 1: Construction specification for 800 mm x 1200 mm flat wooden pallets - 1 articles
European Pallet Association (EPAL) - 1 articles
Dock check-in - 1 articles
How the night shift puts goods away - 1 articles
ISO 6346:2022: Freight containers - Coding, identification and marking - 0 articles
```

Each source of the vocabulary once, as the website shows it: of an internal source only its title and whom to ask, and no restricted ones.

| Key | What it is |
| --- | --- |
| `key`, `iri`, `page` | Its name, its web address in the vocabulary and its page; empty for one without a file of its own |
| `title`, `line`, `kind` | Its name, the same with who made it and when, on one line, and what kind of thing it is |
| `url` | Where it can be read |
| `data`, `text` | The [fields](../guides/stewards/sources.md#fields) and the text of its file |
| `entities` | The terms and classes that name it: `iri`, `name`, `places` in the source, and whether they have its words (`quoted`) |
| `articles` | The articles that name it: `id`, `title`, `places` |
| `modules` | The modules that name it |

## Read the articles

```python
for article in project.articles():
    print(article["title"], "-", len(article["about"]), "subjects")
```

```text
Euro pallets in practice - 2 subjects
Decision: one term per container size - 3 subjects
How goods flow through a warehouse - 2 subjects
```

Each article is a dictionary:

| Key | What it is |
| --- | --- |
| `id`, `path`, `page` | Its name, its file in the project and its page on the website |
| `title`, `summary`, `lang`, `module` | As on its page |
| `about`, `main` | The web addresses of what it is about, and of its main subject |
| `status` | The status of its main subject |
| `updated`, `checked`, `checked_by` | When its file last changed (from Git), and who checked it, when |
| `text_since_check`, `stale`, `stale_since` | That its text, or the meaning of a term, changed after the check |
| `translation_of` | The article it translates |
| `withheld` | Why assistants don't get it: its text reads like instructions to them |
| `pictures` | The files it shows |
| `text` | The text as ordinary Markdown |

In `text`, the live parts are filled in and `[[links]]` are ordinary links: to a term's web address, or to an article or
picture as a path from the project's folder, such as `/articles/shipping/euro-pallet.md`. A key that says nothing isn't there.

## Change terms

```python
project.apply([
    {"edit": "rename", "term": "pallet", "to": "Load pallet"},
    {"edit": "addText", "term": "pallet", "field": "example", "text": "A wooden pallet with 40 boxes."},
    {"edit": "addTerm", "module": "shipping", "name": "Half pallet", "broader": ["Load pallet"]},
])

for issue in project.check():
    if issue.rule == "shape":
        print(issue.message)
```

```text
Half pallet (acme:half-pallet): has no definition yet.
```

`apply` makes the changes in memory, in the order of the list. So you can check the result before you write it:

```python
project.apply([
    {"edit": "setText", "term": "half-pallet", "field": "definition", "to": "A pallet of half the usual size."},
])

for path in project.save():
    print(path.name)
```

```text
pallet.ttl
Pallet.ttl
half-pallet.ttl
```

- An edit does what the same change does in the editor: the old name *Pallet* is now another name of the term, and the class *Pallet*,
  in `Pallet.ttl`, has the new name too.
- When one edit can't be made, none of the list is. You get a `termloom.ProjectError` that says which one and why.
- `apply` returns the edits that changed something, with what they replaced in `from`.
- `save` writes only the files that changed. If one of them was changed on disk since you loaded the project, it writes nothing
  and raises a `ProjectError`.

`save` only writes files. To publish the changes, commit them and open a pull request: it gets the same checks and approvals as
any other.

### The edits

| Edit | Keys | What it does |
| --- | --- | --- |
| `rename` | `term`, `to`, `lang`, `keepOldName` | A new name. The old one stays as another name, unless `keepOldName` is `False`. In another language it stays only when `keepOldName` is `True`, and an empty `to` removes the translation. |
| `setText` | `term`, `field`, `to`, `lang`, `from` | A new `definition` or `scopeNote`; an empty `to` removes it. `from` says which text it replaces, when there are several. |
| `addText`, `removeText` | `term`, `field`, `text`, `lang` | One `otherName`, `searchName`, `example`, `usageRule`, `quotedFrom`, `source`, `note`, `historyNote`, `editorialNote` or `expert`. |
| `addLink`, `removeLink` | `term`, `field`, `to` | One `broader` or `related` term. |
| `move` | `term`, `to` | All its broader terms, as a list. An empty list makes it a top term. |
| `setList` | `term`, `field`, `to`, `lang` | All values of a field, as a list: the fields of `setText` and `addText`, and `related`, `replacement`, `link` and `code`. |
| `setStatus` | `term`, `to` | `draft`, `approved`, `deprecated` or `withdrawn`. |
| `setGroups` | `term`, `to` | All [groups](../guides/stewards/groups.md) it is in, as a list. |
| `addTerm` | `module`, `name`, `id`, `definition`, `otherNames`, `example`, `source`, `broader` | A new draft term. Only `module` and `name` are needed; the identifier comes from the name. `otherNames` and `broader` are lists. |

- A term or group is its identifier, its web address, or one of its names when no other has it.
- `lang` is the project's main language when you leave it out. A `quotedFrom`, `source`, `expert`, `link` or `code` has no language.
- Write a code as in a spreadsheet: `"PAL"`, or `"PAL (Package types)"` with the name of its code system.

## Read the vocabulary

```python
digest = project.digest()
pallet = next(e for e in digest["entities"] if e["iri"].endswith("/pallet"))
print(pallet["name"]["en"], pallet["otherNames"]["en"])
```

```text
Load pallet ['Pallet', 'skid']
```

`digest()` gives every term, class, property and individual as plain data. [Ontology digest](ontology-digest.md) describes each
field. For questions about the RDF itself, `graph()` gives an [rdflib](https://rdflib.readthedocs.io/) graph with the published
data, including the narrower terms that the files leave out.

```python
from rdflib.namespace import SKOS

for term in project.graph().objects(None, SKOS.narrower):
    if term.endswith("half-pallet"):
        print(term)
```

```text
https://example.org/acme/def/half-pallet
```

## Build and export

```python
project.build("dist/site")

with open("acme.ttl", "w", encoding="utf-8") as file:
    file.write(project.export("turtle"))

print(termloom.export_formats())
```

```text
['turtle', 'jsonld', 'shacl', 'csv', 'with-import', 'without-foundation', 'digest']
```

`build` makes the whole website in a new or empty folder, or in place of an earlier one. In a folder that holds something else
it stops with a `ProjectError`. Both work with the changes in memory, also when you haven't saved them, and need files that can
all be read.

The command [`termloom convert to`](commands.md#convert-to) writes the same formats.

## Add an export format

A format is a function that takes the project and returns a text or bytes. This one makes a word list in Markdown:

```python title="acme_formats.py"
def word_list(project):
    lines = [f"# {project.digest()['ontology']['title']}", ""]
    for entity in project.digest()["entities"]:
        if entity["kind"] == "term":
            lines.append(f"- **{entity['name']['en']}**: {entity.get('definition', {}).get('en', '')}")
    return "\n".join(lines) + "\n"
```

Say in the package's `pyproject.toml` what the format is called:

```toml title="pyproject.toml"
[project]
name = "acme-formats"
version = "1.0"

[project.entry-points."termloom.exports"]
word-list = "acme_formats:word_list"
```

After `pip install` of that package, next to termloom, the format works in `project.export("word-list")` and on the command
line:

```sh
termloom convert to word-list --output words.md
```

One such package is in termloom's own repository:
[termloom-okf](https://github.com/mluttikh/termloom/tree/main/extensions/termloom-okf) exports the terms and the articles in the Open
Knowledge Format, a folder of Markdown files that AI agents and other tools read.

termloom loads the package only when someone asks for its format. The website's downloads and the release files stay
termloom's own; to publish yours too, run the command in a workflow.
