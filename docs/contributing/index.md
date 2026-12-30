# Contributing

termloom is developed at <https://github.com/mluttikh/termloom>. Issues and pull requests are welcome.
Why termloom is built the way it is, is in [Decisions](decisions.md).

## Set up

```bash
git clone https://github.com/mluttikh/termloom && cd termloom
uv sync
uv run pytest -n auto -m "not speed"                                # also runs the editor's JavaScript tests
uv run pytest -m speed                                              # time budgets, by itself
uv run ruff check src tests scripts                                 # mistakes and outdated Python (--fix mends most)
uv run ty check                                                     # types
npx --yes oxlint@1.99.0 -c .oxlintrc.json src/termloom/editor       # the same for the editor's JavaScript (needs Node.js)
uv run python scripts/js_types.py                                   # types in the editor's JavaScript (needs Node.js)
(cd src/termloom/templates/project/feedback-bot && node --test)     # the feedback bot
```

## The documentation

The site is built with [Zensical](https://zensical.org/) from `docs/`, configured in `zensical.toml`.

```bash
uv run --group docs zensical serve            # http://localhost:8000, reloads on changes
uv run --group docs zensical build --strict   # as CI does: warnings fail the build
```

The pages in `docs/reference/` (except `index.md`) are **generated** from the code: the command
parser's help texts, `SETTINGS` in `config.py`, `RULES` in `validate.py`, the workflow and issue form
templates, and the labels. Don't edit them; change the source and run:

```bash
uv run python scripts/docs.py
```

The tests fail when a generated page is out of date, when `check` can report a rule that `RULES`
doesn't describe, or when `ontology.yaml` has a setting `SETTINGS` doesn't describe.

Commands in the tutorial marked `<!-- test -->` run in the tests too (`<!-- test: fails -->` must fail),
so keep their output in the page in step.

*Terms and data together* needs varda too, so its test is skipped where varda isn't installed. The workflow *Shared
tutorial* runs it with the newest varda, once a week and when the page changes. On your computer:

```bash
uv pip install "varda @ git+https://github.com/mluttikh/varda"
uv run --no-sync pytest tests/test_shared_tutorial.py
```

While a page needs a version that isn't released yet, it installs termloom from GitHub, under a mark such as
`<!-- until 0.26.0 -->`. A test fails when that version is there and the mark is too.

### Screenshots

The pictures in the guides (`docs/assets/screens/`) are made by a script, from the demo project, so
they show what the current version looks like:

```bash
uv run --group screens python scripts/screens.py              # the pictures, then the check below
uv run --group screens python scripts/screens.py --only board  # one picture
```

Each picture has numbered marks; what they point at is listed in `SHOTS` in `scripts/screens.py`, and
the page under the picture says what each number is. When a screen changes so that a mark points at
nothing, the script stops and says which; update `SHOTS` and the words under the picture together.
It uses Google Chrome when installed, otherwise run `uv run --group screens playwright install
chromium` once. Run it before a release and commit the pictures that changed.

`scripts/github_check.py` goes through the editor on GitHub in a browser: a contributor signs in, edits and
submits; a steward finds the proposal in the Inbox and approves it. GitHub is the tests' `FakeGitHub`, so it
needs no account. CI runs it on every push; `--shots <folder>` keeps a picture of each step.

The same script, with `--check`, opens the website's and the editor's main pages (and the editor's
*+ New term* panel and ⌘K palette) for the demo and for a copy with a module of 5,000 terms, in a
laptop-sized window and, for the website, a 360px phone, in the light and the dark theme. It fails when
text is wider than its box, such as a count running into the words beside it or a line in a Connections
picture, when that picture's text is under 11 pixels or its zoom loses the selected box, when a page is wider
than the window, or when text is too faint on what is behind it (WCAG 2: 4.5:1, 3:1 for large text),
as the browser draws it, so colours set by scripts count too. `tests/test_contrast.py` checks the
stylesheets' colour pairs without a browser.

CI runs the whole script on every push (the `screens` job, on Linux with Playwright's Chromium), with
`--out` so the docs' pictures are left alone: a mark that points at nothing, overflow or faint text
fails the build. Its pictures are kept as the run's `screens` download, to look at a change before it is
merged. The committed pictures are still made on a Mac: run the script when a screen changes and commit
the ones that changed.

### Colours, radii and fonts

The website and the editor take their colours, radii, shadows and fonts from one file,
`src/termloom/design/tokens.tokens.json`, in the [W3C Design Tokens format](https://www.designtokens.org/tr/2025.10/format/).
Each colour has its light value and, in `$extensions.org.termloom.dark`, its dark one. `scripts/tokens.py`
writes them to `templates/site/static/tokens.css`, which every page loads before `style.css`:

```bash
python scripts/tokens.py           # after changing a token
python scripts/tokens.py --check   # what tests/test_tokens.py runs
```

The stylesheets use the tokens (`var(--warn-soft)`, `var(--radius-md)`, `var(--text-sm)`), never a colour,
radius or font size of their own, and have no dark-mode rules: a new colour is a new token, with both
values. The scales are small on purpose:

| Tokens | Steps |
|---|---|
| `--text-*` | `xs` 12px, `sm` 13 (hints, labels), `base` 14 (controls, tables), `md` 16 (body), `lg` 18, `xl` 20, `2xl` 24, `3xl` 32 |
| `--radius-*` | `sm` 4px (inside other things), `md` 6 (buttons, inputs), `--radius` 10 (cards, dialogs), `pill` |
| `--shadow-*` | `menu` (menus, toasts), `dialog`, `panel`; `node` highlights a box in a picture |
| `--space-*` | 1–9: 2, 4, 8, 12, 16, 20, 24, 32, 48px, for new parts |
| `--duration-*`, `--ease` | `fast` 120ms (hover), `popover` 200ms, `panel` 300ms; all 0 when the reader asks for less motion |

The pictures (Connections, the class map) keep their own text sizes (`--text-graph` and others): their boxes
are measured for them.
`tests/test_tokens.py` checks this, and `tests/test_contrast.py` checks every text colour against its
background with the tokens' values, in both themes.

### Components

Each kind of control has one look, in the *Components* block at the top of `style.css`, which the editor
loads too. Use these classes; a rule elsewhere says only where a thing goes and how wide it is.

| Kind | Classes | Use |
|---|---|---|
| Buttons | `.btn` (website), `.ed-btn` (editor); `.primary`, `.ghost` (editor: `.link`), `.danger`, `.small`; `.ed-tool`, `.copy` | Secondary by default. One `.primary` per view, for its main action; `.ghost` for a quiet one; `.danger` for what destroys |
| Inputs | `<input>`, `<select>`, `<textarea>` in a form, `.input`, `.ed-input`, `.ed-chips` | A clear edge (`--control-line`, 3:1 or more), the card behind |
| Badges | `.badge` with `.s-approved` and the other statuses, `.added`, `.removed`, `.changed`; `.ed-tag`, `.ed-sev` | A word about a thing; never clickable, so square-ish, without an edge, in sentence case |
| Counts | `.ed-count`, `.ed-badge` (asks for attention), `.nav-review .count` | A number beside a name |
| Chips | `.chip`, `.ed-chip` (values); `.lens-chip`, `.map-key` (toggles, with `aria-pressed`) | Values someone added, or what a picture shows |
| Cards and dialogs | `.card`, `.panel`, `.ed-section`, `.ed-card`; `<dialog>` with `.ed-dialog`, `.fb-dialog`, `.ed-palette`, `.ed-panel` | What sits on the page, and what opens over it |
| Labels | `.label`, `.kind`, `.part-head` | The small name before a value: sentence case, never capitals |

**Icons.** A few of [Lucide](https://lucide.dev)'s icons (ISC licence), for recognising a control or a kind of
page at a glance: the header and sidebar buttons, *Edit*, a term's status and what a page is about. An icon
always goes beside words, which name the control: `icon("pencil")` in the editor (`ui.js`), `data-icon="pencil"`
in `editor/index.html`, `{{ icon("pencil") }}` in the website's templates, and `iconSvg` in `page.js`, which the
engine runs too. They are drawn inline, so a page opened from a file shows them. To add one, add its name to
`ICONS` in `scripts/vendor_js.py` and run the script; `tests/test_icons.py` checks that every icon used is
there, and `scripts/screens.py --check` that no control in the running pages is without a name. The one icon alone is the
copy icon in the corner of a box (`sourceHtml` in `page.js`): people know it, and its name is in its
`title` and `aria-label`.

The pull-request template has a checklist for changes people will see.

### The design kit

[varda](https://mluttikh.github.io/varda/) documents data, and its pages look like termloom's: a table and the
term it links to should read as one piece of documentation. Neither needs the other installed: termloom publishes a
**design kit**, and varda keeps a copy of it. The kit is the folder `docs/design-kit`, served at
`https://mluttikh.github.io/termloom/design-kit/`:

| File | What it is |
|---|---|
| `tokens.css` | The tokens, as termloom's own pages load them |
| `parts.css` | The look of the parts both have: `.btn`, `.input`, `.badge` with a status, `.chip`, `.card`, `.icon`, `.label`, `.hovercard` |
| `frame.css` | What is around a page: the top bar, the switch between Vocabulary and Data, the search, where you are, the fact box, *On this page*, the theme and the footer |
| `theme.js` | Light, dark or as the computer is set, with the button and the switch for it |
| `icons.json` | The icons with their licence, and which one goes beside which status |
| `github.js` | What an editor in a browser needs to save on GitHub: sign in with a token, a draft on a branch of one's own, several files in one commit unless somebody else changed one, and a pull request. It is the editor's own file, and imports nothing |
| `kit.json` | A version, and a checksum of each file |

It is generated, so don't edit it. `parts.css` and `frame.css` are taken from the blocks *Components* and *The
frame* of `style.css`: the rules for the classes listed in `PARTS` and `FRAME`, in `scripts/design_kit.py`.

```bash
python scripts/tokens.py       # after changing a token: writes the kit too
python scripts/design_kit.py   # after changing the Components or Frame block, the theme's script, the icons or github.js
```

In varda, `python scripts/design_kit.py` then brings the published kit. Give it a folder to try a change that
isn't published yet: `python scripts/design_kit.py ../termloom/docs/design-kit`. A token that only varda needs,
such as `--bridge` for a bridge table, is here as well, so that there is one list. Changing a class in the kit or
removing one can change varda's pages, so look at those too:

```bash
uv run --group screens python scripts/same_frame.py --out /tmp/frame                # as published
uv run --group screens python scripts/same_frame.py --out /tmp/frame --from FOLDER  # as built on your computer
```

It opens a term and its table in light, dark and on a phone, says each size, colour or place in the frame that
differs, and keeps pictures of the two side by side. A workflow runs it every week on the two example websites.

### Where things go

The editor has a few fixed places, and every feature uses one of them. A new feature says in its pull
request which place it uses; it doesn't get a button, sidebar entry, Workspace card or page section of its
own.

| Place | What goes there | Not there |
|---|---|---|
| **Top bar** | The vocabulary's name, Workspace, search (⌘K), Reviews, Changes, who is signed in | Actions on one term or module |
| **Navigator** (left; behind the module's name in the top bar in a narrow window) | The module, one switch between Terms, Ontology, Articles and Sources, the filter, the tree, *+ New* | Views of a module (they belong in its header) |
| **Content header** | Where you are (the path down), the title, its status, a view switch where there are views, at most three actions and *More actions* | A fourth button: it goes in *More actions* |
| **Content** | One thing: a term, class, article, module, view or the Workspace | What's about the thing rather than the thing (checks, feedback, history: the inspector) |
| **Inspector** (right; below the item in a narrow window) | About the open term, class or individual: its checks, open feedback, proposals and history; beside a form, first its page and its file as saving would make them | Anything you need to finish a task |
| **Status bar** (bottom) | Where your changes are, the save state, the module's problems, progress of slow steps | Messages that need an answer (those go beside what they're about) |
| **Palette** (⌘K) | Everything, including what has no button | — |
| **Inbox** (the Workspace) | Asks of people that need someone's decision, fix or answer, each with why it's there; the checks' findings as Suggestions, a card per kind | Each finding as an item of its own; counts of findings on the Workspace button (it counts only the asks of people) |

A new field or action also says whether **Essentials** shows it. Most do; one that is about the ontology, the
files or the structure of the vocabulary goes in `ESSENTIALS_HIDES` (`prefs.js`), which is what *What's hidden*
lists, and an action is marked *Full view* in Essentials rather than left out.

A problem with a field is said beside the field; a message that must be answered is a notice at the top of the
content; a short confirmation (with Undo) is a toast. `scripts/screens.py --check` runs a trunk test on every
editor screen, in both layouts: the vocabulary's name, the page's title, where you are and search are in view.

### Speed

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

### Layers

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
files next to the pages (map, network, search, downloads, `api/`) are in `site_files.py`, and `site_cache.py` says which pages
to make again.

Each command of `termloom` has two functions next to each other in `apps/commands/`, in the file of its subject:
`options_check` adds its options and help, and `cmd_check` does it. `COMMANDS` in `cli.py` lists them in the order of
`termloom --help`. After changing a command's options, run `python scripts/docs.py`.

What every command does the same way is in `apps/conduct.py`: `--json`, `--dry-run`, suggestions after a typing mistake and the exit codes. A
new command needs a line in `apps/about.py`, which says whether it changes something and gives examples. It gets the two options from that.
`tell(args, ...)` adds to the result for `--json`, and `raise Stop("...")` ends a command that can't start. A `--dry-run` runs the command on a
temporary copy of the project and compares the files; a command that can say more about it handles `args.dry_run` itself (`previews=True`).

### One engine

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

### The project's data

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

### The Python API

`import termloom` offers what `__all__` in `__init__.py` lists, from `apps/api.py`. That is all we promise to other programs, so
think twice before you add a name ([decision 10](decisions.md#10-the-python-api-is-small)). termloom's own code doesn't use it.
The edits of `Project.apply` are those of `edits.js`; `scriptedits.js` checks their form first, because a program wrote
them. A new edit or field needs a line in its table and in the [Python API](../reference/python-api.md) page. `tests/test_api.py` runs that page's
examples in order and compares what they print.

A format that everyone needs goes in `DOWNLOADS` in `site_files.py`; the website, the releases and `termloom convert to` then have it.

### What fields are called

`src/termloom/editor/fields.js` says once, for each field, its name in a sentence, in a list and above its box, its RDF
property, its column in a spreadsheet, and whether a change of it is minor or major. The form, the commit messages, the
checks, the Review room and the spreadsheet take the words from it, and so do the change summaries, release notes and
approvals in Python (`fields.py`). The list in the file is plain JSON, so that Python can read it. Don't write a field's
name in a list of your own: import it. `tests/test_fields.py` checks that one change has one name everywhere.

### One edit, one result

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

### One description of a change

`src/termloom/editor/changes.js` compares two versions of a project, statement by statement, and says for each term, class,
group or rule what changed, in words, and why that is minor or major. The pull request's summary, the approvals, the release
notes and a proposal's preview all read its answer (`diff.py` asks for it). It compares what the files say, never the words:
a rule that reads the same can still have changed. A field says whether its change is minor in `fields.js`.

What another version of an outside ontology means for a project is in `outside.js`: for `termloom external update`, the pull request's
summary (both through `changes/outside.py`) and the Review room.

The Review room (`reviewroom.js`) asks for the same, with `items`: what a reviewer can accept or leave out on its own, each
with the statements it takes away and adds and its own reasons. *Leave out* finds those statements in the proposal's files by
all they say, as a rule has no name to find it by.

### One page

A term's, class's, property's or individual's page is made once, in JavaScript: `editor/page.js`.
`entity(V, O, key)` collects what the page shows (plain data: texts per language, other entities as
keys) and `pageHtml(data, ctx)` makes the HTML, without the DOM. The editor shows it in Read mode;
`termloom build` renders every page with it through `editor/sitepages.js` (in V8, like the checks) and
adds what only the website has in `templates/site/entity.html`: the feedback panel, review campaigns
and proposal previews. Add a section to the page in `page.js`, never in a template, so the website and
the editor keep showing the same page. `tests/js/page.test.mjs` tests the page;
`tests/test_engine.py` checks that V8 and Node.js render the same website.

### Map

`editor/map.js` makes the Map's data without the DOM: `mapTree` (the project, its modules and their
terms or classes as flat arrays, parents before children; a term with several broader ones goes under
the first by name, flagged), `mapLayout` (an icicle: depth across, the share of the branch ends down)
and `mapColours` (a category per node for a colour mode). `termloom build` writes it as
`map/terms.js` and `map/classes.js` (each calls `TermloomMap(data)`, so the map works from disk), when
a file changed. `editor/mapview.js` draws it: every segment in one WebGL instanced draw call, moving
around changes only the camera; names on a 2D canvas over it, only where there is room; a 2D canvas
alone without WebGL. Measured at 20,000 terms: 120 frames a second (111 with all ten depths on
screen), 64 with the 2D canvas. `tests/js/map.test.mjs` tests it; its budget in `tests/js/perf.test.mjs`
is 150 ms (about 40 ms at 20,000 terms).

### The editor's files

`editor/app.js` starts the editor, signs in, and draws the screen for an address. Each screen is a file of its own, called
after it: `termview.js` (a term's form), `ontologyview.js`, `moduleview.js`, `reviewroomview.js`, `workspaceview.js` and so
on. What a screen shows is worked out in files without a page, which the engine and the tests can run too, such as
`reviewroom.js`, `inbox.js` and `facets.js`.

The state is in `state.js`: the vocabulary (`V`), its ontology (`O`), the settings (`S`), the backend (`B`), the open form
(`editor`), what changed. A screen imports the parts it uses. An import is live, so `V` is always the vocabulary as it is
now; only `setState({ editor: null })` changes which one it is. What several screens use is in files by subject:

| File | What it has |
| --- | --- |
| `nav.js` | The address of each page, and going there (`go`). `route()` draws the page again, `renderTree()` the sidebar |
| `parts.js` | The dialog, menus, help links, the sections of a form |
| `prefs.js` | Each person's choices: Essentials or Full view, density, pictures |
| `saving.js` | The save state of the open form, your changes compared with the official version |
| `checking.js` | Running the checks, and what they found |
| `formview.js` | What the forms of a term and a class share: whether they changed, their problems, the preview while typing |
| `widgets.js`, `chips.js` | The controls of a form: a picker, a list of texts, a chip for each value |
| `inspectorview.js` | The panel beside a form: its page and file while typing, checks, feedback, proposals, history |
| `bulkview.js` | The actions on a term: merge, deprecate, move, change the identifier, delete |
| `treeview.js` | The sidebar |

Nothing imports `app.js`: it is the page's script, and importing it would start a second editor. It tells `nav.js` what to
draw with, so a screen can ask for a page without knowing the others. The open form brings what differs between a term and a
class: `editor.save()`, `editor.draw()`, `editor.reopen()` and `editor.problems()`.

No two files import each other, also not through others: `tests/test_layers.py` checks it, and that the files every screen
uses know no screen. When two screens need each other, move what both use to a file below them. `tests/js/screens.test.mjs`
loads each file on its own. `editor_site.py` serves every file in the folder, so a new one needs no list.

Most screens load when they are first opened: `load("ontology")` in `loading.js` gives the file's functions, and nothing
else in the editor uses `import()`. So do Markdown and formulas for articles (`articles.js`; what an article is called and
links to is in `articleindex.js`), and the spreadsheet files. Once the first screen is there, the editor loads the other
screens too, one at a time, so they open at once. `editor_site.py` puts the files of the first screen in the page, so
that the browser asks for them together. `tests/test_editor_loading.py` keeps them under 340 KB compressed: when it fails,
look first for an import at the top of a file that could be a `load()`.

### Types in the editor's JavaScript

`scripts/js_types.py` lets TypeScript read the plain `.js` files, with the settings in `jsconfig.json`, which VS Code uses
too. Nothing is compiled. `scripts/js-types.json` counts the reports there were when the check began (225), per file and
kind; CI fails when there is a new one. Most come from a parameter's default value, `{ lang = "" } = {}`, which TypeScript
takes to be everything the function accepts; a comment says what else it takes:

```js
/** @param {{ lang?: string, name?: (iri: string) => string }} [options] */
```

When you solve some, run `python scripts/js_types.py --update`, so that they don't come back.

### Lens: the Connections picture

`editor/lens.js` draws an entity's neighbourhood, for the website and the editor alike, without the DOM:
`lensModel` chooses what to show (the entity's broader ones up to the top, its narrower ones, its direct
connections; a group of more than 12 of one kind folds into one node; at most 120 nodes), `lensLayout`
places it (its own hierarchy in layers in the middle, Sugiyama-style: longest-path ranks, barycentre ordering; the
other neighbours, with their own hierarchy, in columns as near beside it as they can be, what it points to on the
right; a picture wider than 650 pixels gets its long rows stacked, never where a line would run through a box, and
its names on narrower lines) and `lensSvg` and `lensList` draw it
and say it in words. Only the edges at the entity and at the nodes opened are drawn, not every edge
between neighbours: that is what makes pictures of whole graphs unreadable. Its layout is
deterministic, so a page doesn't change when nothing it shows changed. The build has no browser to measure
text with, so `textWidth` reckons it by kind of letter; `scripts/screens.py --check` compares each box with
its text in a browser. On the website, `editor/lenspage.js` adds the same picture in one column, and a container
query shows that one where the wide picture would get text under 11 pixels: no page scrolls sideways, which
`tests/test_views.py` measures for every page of the demo. The editor doesn't load it. `editor/lensview.js` makes it
something to explore in the editor (selecting, opening, filters, zoom, the keyboard and an aria-live
region). The picture is `aria-hidden` and its links are out of the Tab order; the list in words is what
screen readers and keyboards use on the website. `tests/js/lens.test.mjs` tests it; its budget in
`tests/js/perf.test.mjs` is 100 ms (it takes under 1 ms at 20,000 terms).

### Diff mode

`editor/compare.js` is what Lens and the Map show of a change: `beforeModel` makes the project with the
changed files as they were, `changesBetween` says per entity whether it is added, removed or changed
(what the changed files say about it differs; blank nodes, such as rules, are compared by what they
say). `lensModel` and `mapTree` take them as options and mark nodes and edges with `diff`. In the
editor, `changesNow` in `saving.js` compares with `B.original` of each changed file; a preview build passes
`Preview.before` (the changed files at the base revision) to `sitepages.load`. Making the project before
takes about 370 ms at 20,000 terms and happens once per set of changed files; the rest under 15 ms.
`tests/js/compare.test.mjs` tests it.

### Network

`editor/network.js` (pure, without imports, so the website's bundle stays small) makes the Network:
`networkGraph` takes the links from lens.js `edgesOf`, so they are the Connections picture's;
`networkLayout` is ForceAtlas2 with a Barnes–Hut quadtree, started from a circle of modules with a seeded
random generator, so a build gives the same picture every time; `networkColours` colours it.
`editor/networkview.js` draws it with WebGL (one draw call for the links, one for the dots) and names on a
2D canvas. `site_files.py` `write_network_data` runs it with the map's data, when `site.network` is on.
`tests/js/network.test.mjs` tests it; its budget in `tests/js/perf.test.mjs` is 4 s at 20,000 terms
(about 2.4 s).

### The reasoner

`editor/el.js` is an OWL EL reasoner: it reads the graph into the normal forms of EL++ (expressions get
classes of their own, made once by key; a class's own "is a kind of" statements are read when it is
first reached), and saturates with the completion rules, first in, first out, so the first derivation
found, which `why` gives, is a short one. Each fact keeps the rule and the statements it came from.
Ranges are folded into the fillers of "some"; individuals are classes of one. `checks.js`
`reasonerChecks` adds what only it finds. `tests/js/el.test.mjs` tests it; its budget in
`tests/js/perf.test.mjs` is 500 ms for every class at 20,000 terms (about 150 ms).

### Test cards and the Consequence panel

`editor/testcards.js` reads a test card's sentence (`readTest`: the longest names first, plurals as
their singular) and checks it on the engine's graph (`runTests`), with `classIndex` and `ownRules` from
ontology.js; `checks.js` `checkProject` runs the cards it is given (`pipeline.load_tests`, the editor's
`snapshot.json`), so validate, readiness, the editor and the website agree. `editor/consequences.js`
compares the graph with `Ontology.afterSave`'s view of it after the form is saved, and runs the test cards
on both. `tests/js/testcards.test.mjs` and `consequences.test.mjs` test them; the panel's budget in
`tests/js/perf.test.mjs` is 100 ms at 20,000 terms, with 50 test cards (about 40 ms).

A property's domain and range are there too (`propertyLines`): what counts as a member because of them, and the classes
and individuals for which that changes.

### What a word of the forms means

`editor/words.js` has the texts behind the question marks: what the word means, in at most 160 characters that need no
knowledge of anything else, and its formal name. `formhelp.js` `addWords` puts them on a form that is ready, as `addHelp` does
with *How this works*, so the forms' own code has none of it. All are closed until somebody opens them, which keeps the form calm.

[The building blocks of an ontology](../concepts/building-blocks.md) starts each word with the same sentences (a test keeps them
equal) and then has the room to explain: an example, when to use it and when not, the mistake to watch for and its repair, the formal
definition with a link to the standard, and a comparison with databases for who wants it.

### Saved pictures

A saved view (`views/<name>.json`) is a table filter, a picture (`connections`) or a map (`map`):
`facets.js` `viewText` and `readView` write and read them, `views.py` checks them (its `RELATIONS` and
`COLOURS` are lens.js's and map.js's; `tests/test_views.py` compares them). The website draws the pictures
with `sitepages.js` `pictureFiles` (`site_files.py` `write_picture_views`, with the map's data: a changed view
changes the build's fingerprint, so it builds everything). `lens.js` `lensSvgFile` is the SVG file, with
a copy of the website's Lens styles (`tests/js/views.test.mjs` checks it is the same), and `lensMermaid`
the Mermaid text.

Edit mode draws the page's sections with the same code: `summaryHtml` for *In short* (drawn from the
form as it is, by putting the form's file in the model for a moment: see `withPreview` in `formview.js`) and
`usedByHtml`. A term's broader, narrower and related sentences are marked `listed` in `d.summary`: the page
leaves them out of *In short*, as its lists show them, while the form's read-back (`{ all: true }`), the JSON
and `llms-full.txt` keep them. Every term page has the Connections picture: `lensModel(…, { context: true })` gives a small term (fewer
than `SMALL` boxes) its siblings, marked `context`, and each term box the number of narrower terms not shown
(`below`); saved views and the Map's side picture leave `context` off. The definition assistant is `editor/define.js`: plain functions over the model, tested in
`tests/js/define.test.mjs`. `scripts/bench.mjs` and `tests/js/perf.test.mjs` time the page, the preview
and the assistant at 20,000 terms.

The page for machines comes from the same data: `entityJson` (the site's `<page>.json`),
`entityText` (`llms-full.txt`) and `toJsonLd` in `turtle.js` (`<page>.jsonld`); `sitepages.js` returns
them with the page.

The website's search is `editor/sitesearch.js`, with the editor's `find.js`: `indexFiles` writes the
index in small files when the site is built (through the engine, like the pages) and `search` finds in
them in the browser, loading only the files a search needs. The articles' texts are in it by section
(`renderArticle` with `sections`); their files load only when someone searches. `assets/search.js` is that module bundled
(`engine.bundle`) with `templates/site/search/loader.js`, which loads the files with `<script>` tags so
the search also works from disk. Tested in `tests/js/sitesearch.test.mjs`, including that it ranks as
the Finder does.

The website must work without JavaScript and be accessible. A short script in `base.html` (the same in the
editor's `index.html`: `INLINE_SCRIPT` in `article_site.py`) adds the class `js` to the page; controls that
need JavaScript have the class `js-only` (hidden without it), and their fallbacks `no-js` (links to GitHub's
forms instead of the feedback form). The same script applies the theme chosen with the switch, before the
page is drawn, by turning the stylesheets' `@media (prefers-color-scheme: dark)` blocks on or off: write dark
colours in such blocks, and a picture drawn in a canvas listens for the `termloom-theme` event.
`tests/test_site_access.py` checks every page of the demo's website: what a browser without JavaScript would
show, and the checks of Lighthouse's accessibility audit that can be made on HTML (names for links, buttons
and fields, a language and title, unique ids, headings in order, lists, images). `tests/test_contrast.py`
checks the contrast of every colour in `style.css` and `editor.css`, in light and dark mode, with the
values in `tokens.css`.

### Style

- Write for the reader's role and task. Domain experts never need to see Turtle or Git.
- Plain words and short sentences; say what to do, not only what is wrong.
- [Diátaxis](https://diataxis.fr/): a tutorial teaches, a guide does one task, a concept explains, the
  reference describes. Don't mix them on one page; link instead.
- Changes to the website or the editor get a [usability test](usability-tests.md) with five new people.
- A change that people notice comes with a line in the [changelog](../changelog.md) and an update to the
  pages it affects.

## Voice

The editor and the website speak to two groups: domain experts, who know the business and not RDF, and
stewards and modellers, who know both. Four rules keep the words the same everywhere:

| Rule | Means | For example |
| --- | --- | --- |
| Calm | Say a state once, in its place; raise your voice only when something needs doing. | *Your files* in the top bar, not a banner on every page |
| Plain for domain experts | Everyday words on the website, the Workspace and the term form; no in-house names. | *Not linked to other terms*, not *orphans* |
| Precise where it matters | On the class and property forms, the standard word, explained in a sentence under it. | *Domain*, *Range*, *Transitive*, *Full definition (equivalent class)* |
| Honest about what is published | Say whether a change is saved, a draft, in review or published, and what happens next. | *Your files · 3 not committed* |

The third rule comes from both groups. Someone who knows ontologies looks for *Domain* and doesn't find *Used for*; someone
who doesn't learns the word from the sentence under it, and finds it again in Protégé, in the file and in every book. So
the standard word is the label and the explanation stays visible, not behind a question mark. The page of a class and the
sentence at the top of a property's page say the same in everyday words. ⌘K finds a field by either.

Write labels in sentence case, headings that say what is below them, and messages that say what
happened and what to do: *Could not save: the file was changed elsewhere. Reload and try again.*

## One name per thing

The editor and the website call each thing by one name, so people learn it once. Use these names in
buttons, headings, messages and the guides; `tests/test_words.py` fails when an old name comes back.

| Say | Not |
| --- | --- |
| Other names (a term's synonyms) | Also called, Synonyms (in headings) |
| Table view (a module's *Table*, beside *Overview*, *Board* and *Map*) | Table of all terms |
| Board | Board by status |
| Match with other vocabularies | Map to another vocabulary |
| Map (of the terms or of the classes) | Graph of the classes |
| Suggest a change | Suggest an edit, Propose a change |
| Ask or comment | Give feedback, Leave feedback |
| More actions | More…, Other actions |
| Not linked to other terms (a Workspace queue) | On their own |
| Missing details for data and AI (a Workspace queue) | Not ready for AI |
| Problems, by kind | Problems by rule |
| Other facts (what a file says that a form has no field for) | Also in the file |
| Keys (on a class's form) | Identity |
| Domain, Range (on a property's form and page) | Used for, Used on, Links to, Kind of value, Value |
| Subclass of, Subproperty of, Inverse of, Equivalent to, Disjoint with (on the forms of classes and properties) | Is a kind of, Other direction, Exactly the same as, Never overlaps with, Never together with |
| Property chain, Disjoint union of, Key | Follows from, Is divided into, Identified by |
| Functional, Inverse functional, Transitive, Symmetric, Asymmetric, Irreflexive, Reflexive | At most one value, Identifies, Passes along, Both ways, Never both ways, Never to itself, Always to itself |
| Group of terms, group (`skos:Collection` only in technical details and steward docs) | Collection, Array, Term set |

## Releasing termloom

termloom is published on PyPI by `.github/workflows/publish.yml`, with PyPI's trusted publishing: no
token is stored anywhere. Once, a maintainer:

1. adds a pending publisher on pypi.org (*Your account → Publishing*): project `termloom`, this
   repository, workflow `publish.yml`, environment `pypi`;
2. creates the environment `pypi` in this repository (*Settings → Environments*), ideally with a
   required reviewer.

Then, for each release:

1. set `version` in `pyproject.toml` and `__version__` in `src/termloom/__init__.py`, move the
   *Unreleased* part of `docs/changelog.md` under a heading with the version and date, and run `scripts/screens.py` (see [Screenshots](#screenshots)),
   in a pull request;
2. try it on a Mac, which CI doesn't do because GitHub's free Macs are often all in use. In an empty environment
   (`uv venv /tmp/try && uv pip install -p /tmp/try .`), run `/tmp/try/bin/termloom check` and
   `/tmp/try/bin/termloom build --out /tmp/site` in `examples/acme-logistics`;
3. tag the merge and push the tag: `git tag v0.2.0 && git push origin v0.2.0`.

The workflow checks that the tag matches the version and that the changelog has it, runs the tests,
builds, and publishes on PyPI once the environment `pypi` is approved. Then it makes the GitHub release.
Its notes come from the changelog (`scripts/release_notes.py`): the paragraphs under the version's
heading, the names of what it adds and changes, and links. So write a short summary under the heading;
it is what people read on GitHub. To check the notes first: `python scripts/release_notes.py 0.25.0`. A project's
workflows install the minor release their templates came from (`termloom~=0.1.0` for projects made with
0.1.x); `TERMLOOM_SPEC` overrides it.

`termloom upgrade` (`upgrade.py`) brings a project's files to a newer version. It recognises a file nobody changed by the
texts that released versions gave it, in `templates/history.json`. After changing a file in `templates/project`, run
`python scripts/template_history.py`, which reads them from the version tags; CI checks it. So *Upgrading from* in the
changelog only needs to say `termloom upgrade`, and what else people have to do.
