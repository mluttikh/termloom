---
search:
  exclude: true
---

# How the code is put together

The layers of the Python code, and what is written once for the command line, the website and the editor. [The editor and the pages](editor.md) goes on with the JavaScript.

## Layers

The Python code is in seven folders of `src/termloom`, one per layer. A module imports only from its own layer or one below
it. From the bottom:

| Folder | What is in it |
| --- | --- |
| `files` | settings, Turtle, reading a project and its Git history |
| `model` | terms, classes, groups, articles, data sources, the engine |
| `adapters` | the connection to GitHub |
| `changes` | adding and renaming terms, spreadsheets, comparing versions |
| `services` | checks, reviews, suggestions, AI drafts |
| `publishing` | the website, releases, the digest |
| `apps` | the command line, the local editor, the MCP server |

`tests/test_layers.py` refuses an import that points up, also one inside a function. When you need something from a higher
layer, move what both need down, or pass it in as an argument. A file name is used once, so these pages and the comments in
the code name a module by its file alone: `site.py` is `publishing/site.py`. The editor's JavaScript is in `editor/`, the
website's templates and a new project's files in `templates/`.

The website is made by `SiteBuilder.build` in `site.py`, a list of named steps. What a page shows about a term, class or
group is worked out in `site_views.py`, which writes nothing: `termloom ai serve`, the digest and Obsidian's cards use it too. The
files next to the pages (search, downloads, `api/`) are in `site_files.py`, and `site_cache.py` says which pages
to make again.

Each command of `termloom` has two functions next to each other in `apps/commands/`, in the file of its subject:
`options_check` adds its options and help, and `cmd_check` does it. `COMMANDS` in `cli.py` lists them in the order of
`termloom --help`. After changing a command's options, run `python scripts/docs.py`.

What every command does the same way is in `apps/conduct.py`: `--json`, `--dry-run`, suggestions after a typing mistake and the exit codes. A
new command needs a line in `apps/about.py`, which says whether it changes something and gives examples. It gets the two options from that.
`tell(args, ...)` adds to the result for `--json`, and `raise Stop("...")` ends a command that can't start. A `--dry-run` runs the command on a
temporary copy of the project and compares the files; a command that can say more about it handles `args.dry_run` itself (`previews=True`).

## One engine

The checks of terms, classes, properties and individuals, and the guide that says what comes next,
are written once, in JavaScript: `src/termloom/editor/checks.js`, with the rules described in
`editor/rules.json`. The editor runs them in the browser; `termloom check`, the website build and CI
run them through `engine.py`, in V8 from the `mini-racer` package (no Node.js needed), or with Node.js
(`editor/run.mjs`) where mini-racer has no build, or when `TERMLOOM_ENGINE=node`. V8 can't load ES
modules from files, so `engine.bundle()` joins the modules `checks.js` imports into one script, each in
its own scope. Keep the engine's modules plain: `import { ... } from "./x.js"`, `export function|class|const|let`
and `export { ... }`, and no browser or Node.js APIs (`document`, `fetch`, `process`, `TextEncoder`...). Don't add such a check in Python. Only checks that need other
tools are Python: SHACL shapes (pyshacl), competency questions (SPARQL), review campaigns and the
layout of the files (rules marked `"where": "python"` in `rules.json`).

The editor runs the same engine in a worker (`checks-worker.js`) on the files as they are, for the
Workspace, *Find and filter* (`facets.js`), a module's readiness and the problems reported after a
save. That is why `snapshot.json` carries the external ontologies' Turtle, and why the local server no
longer validates after each write. `tests/test_engine.py` checks that the editor, given its own
`settings.json` and `snapshot.json`, finds what `termloom check` finds. `tests/js/engine.test.mjs` checks that the patched indexes always equal a
full rebuild.

## The project's data

The JavaScript gets a project's settings from one function, `project_settings` in `project_data.py`: for the checks, the
edits and the website's pages in Python's engine, and for the browser editor. The editor's screens need some more, such as
the website's address; `editor_settings` adds those and makes `settings.json`. `snapshot` makes `snapshot.json`, the files
the editor opens with. `engine.with_files` gives a loaded project to the engine, and gives a file again, as termloom writes
it, when the engine can't read it.

Both files have a schema that describes every field: `project-settings-1.schema.json` and `project-snapshot-1.schema.json` in
`src/termloom/schemas/`. The required settings are the ones every part gets. To add a setting, add it to the function and to
the schema, then run `python scripts/js_types.py --update`: it makes the types in `editor/project-data.d.ts`, and TypeScript
then finds a setting that doesn't exist, or one that the engine reads and only the editor has. `tests/test_project_data.py`
fails when the function and the schema differ.

A new field keeps the version in `format`. When a field goes or means something else, raise the version: an editor whose
scripts are older then asks to load the page again. Both files are for termloom's own parts and can change with any release;
other tools read the [ontology digest](../reference/ontology-digest.md).

## The Python API

`import termloom` offers what `__all__` in `__init__.py` lists, from `apps/api.py`. That is all we promise to other programs, so
think twice before you add a name ([decision 10](decisions.md#10-the-python-api-is-small)). termloom's own code doesn't use it.
The edits of `Project.apply` are those of `edits.js`; `scriptedits.js` checks their form first, because a program wrote
them. A new edit or field needs a line in its table and in the [Python API](../reference/python-api.md) page. `tests/test_api.py` runs that page's
examples in order and compares what they print.

A format that everyone needs goes in `DOWNLOADS` in `site_files.py`; the website, the releases and `termloom convert to` then have it.

## What fields are called

`src/termloom/editor/fields.js` says once, for each field, its name in a sentence, in a list and above its box, its RDF
property, its column in a spreadsheet, and whether a change of it is minor or major. The form, the commit messages, the
checks, the Review room and the spreadsheet take the words from it, and so do the change summaries, release notes and
approvals in Python (`fields.py`). The list in the file is plain JSON, so that Python can read it. Don't write a field's
name in a list of your own: import it. `tests/test_fields.py` checks that one change has one name everywhere.

## One edit, one result

A term can be changed in many ways: the editor's form, *Find and replace*, a spreadsheet, a suggestion, *Suggest* mode, an
assistant's proposal. `tests/edit-cases.json` lists edits, each with the statements it removes and adds, and
`tests/test_edit_routes.py` makes each edit in every way that can make it: the files must be the same, to the letter. When
you add a field, or a way to change terms, add it there.

`src/termloom/editor/edits.js` makes named edits, such as `{edit: "rename", term, lang, to}`; the top of the file lists
them. `Edits.apply` changes the term's form, as the editor does, and writes the file from it. A suggestion on the website or
in an issue, an AI draft in an issue and an assistant's proposal all go that way: `suggestions.py` reads the issue and opens
the pull request, and `edits.js` finds the term, makes the change and words it. A spreadsheet's cells become named
edits too, in `sheet.js`, for the editor and for `termloom sheet import`. *Find and replace*, *Merge* and *Deprecate*
(`bulk.js`) make their changes to a term with them, and update what points to the term themselves. `forpython.js`
has the functions that Python calls, for a project that is loaded once. A new rule about changing terms belongs in
JavaScript ([decision 8](decisions.md#8-new-rules-are-written-in-javascript-only)).

## One description of a change

`src/termloom/editor/changes.js` compares two versions of a project, statement by statement, and says for each term, class,
group or rule what changed, in words, and why that is minor or major. The pull request's summary, the approvals, the release
notes and a proposal's preview all read its answer (`diff.py` asks for it). It compares what the files say, never the words:
a rule that reads the same can still have changed. A field says whether its change is minor in `fields.js`.

What another version of an outside ontology means for a project is in `outside.js`: for `termloom external update`, the pull request's
summary (both through `changes/outside.py`) and the Review room.

The Review room (`reviewroom.js`) asks for the same, with `items`: what a reviewer can accept or leave out on its own, each
with the statements it takes away and adds and its own reasons. *Leave out* finds those statements in the proposal's files by
all they say, as a rule has no name to find it by.

## Speed

The editor must stay fast on big vocabularies. `tests/js/perf.test.mjs` times its model on a synthetic
project of 20,000 terms, 8,000 classes and 3,000 properties and fails when an operation goes over its
budget: 16 ms to check a form while someone types, 100 ms after a structural change, 30 ms to save,
175 MB of memory (it uses about 160). To see the timings for other sizes:

```bash
node --expose-gc scripts/bench.mjs                 # 500, 5,000 and 20,000 terms
node --expose-gc scripts/bench.mjs huge            # 50,000 terms
```

The model keeps its indexes up to date file by file (`setFile`); nothing on the typing path may look at
every term or every file.

`termloom build` has a budget too: under 30 seconds after one term changed, at 20,000 terms. Two
things make that possible. `project.ParseCache` keeps what each file parsed into, by the hash of its
text, in `.termloom/cache/parsed.json` (JSON, not pickle: a cache that came with a cloned repository
must not be able to run code). And `site_cache.py` keeps a record of the build (`build.json`): each file's
hash and last commit, the entities each file is about and mentions, and each page's dependencies
(`deps`, the entities it shows, from `sitepages.js`). The next build makes again only the pages
`affected` gives; everything else (module pages, search, downloads, API) is made whole. When something
every page shows changes (`fingerprint`: termloom, its templates, `ontology.yaml`, external
ontologies, review campaigns) it builds everything. `tests/test_incremental.py` checks that a rebuild
gives the same site as a full build, for several kinds of change. To time it:

```bash
python scripts/bench_build.py                   # first build, nothing changed, one term changed
```

A pull request's preview has only the pages it may change (`preview.py`, with `affected`); `tests/test_preview.py`
checks that the pages it leaves out are the same on the website. What publishing takes is counted by
`scripts/bench_publish.py`: files, megabytes and requests, at 5,000 terms, with a budget for each. CI runs it.

```bash
python scripts/bench_publish.py                 # the website, one definition changed, a preview
```

Paths: use `Config.rel` for a path relative to the project, not `Path.resolve()`, which is slow on
tens of thousands of files.
