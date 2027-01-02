---
search:
  exclude: true
---

# How termloom looks and speaks

The colours, the parts, the places and the words of the website and the editor. The pull-request template has a checklist for changes people will see.

## Colours, radii and fonts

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

## Components

Each kind of control has one look, in the *Components* block at the top of `style.css`, which the editor
loads too. Use these classes; a rule elsewhere says only where a thing goes and how wide it is.

| Kind | Classes | Use |
|---|---|---|
| Buttons | `.btn` (website), `.ed-btn` (editor); `.primary`, `.ghost` (editor: `.link`), `.danger`, `.small`; `.ed-tool`, `.copy` | Secondary by default. One `.primary` per view, for its main action; `.ghost` for a quiet one; `.danger` for what destroys |
| Inputs | `<input>`, `<select>`, `<textarea>` in a form, `.input`, `.ed-input`, `.ed-chips` | A clear edge (`--control-line`, 3:1 or more), the card behind |
| Badges | `.badge` with `.s-approved` and the other statuses, `.added`, `.removed`, `.changed`; `.ed-tag`, `.ed-sev` | A word about a thing; never clickable, so square-ish, without an edge, in sentence case |
| Counts | `.ed-count`, `.ed-badge` (asks for attention), `.nav-review .count` | A number beside a name |
| Chips | `.chip`, `.ed-chip` (values); `.lens-chip` (toggles, with `aria-pressed`) | Values someone added, or what a picture shows |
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

## The design kit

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

## Where things go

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

There is one form for everybody, with no simple and full view. A new field says in `ADD_FIELDS` (`termview.js`, `ontologyview.js`) that it
waits under *Add* while it is empty, and whether most people need it (`often`: a button). Used less often, it goes at the end of its list.

A problem with a field is said beside the field; a message that must be answered is a notice at the top of the
content; a short confirmation (with Undo) is a toast. `scripts/screens.py --check` runs a trunk test on every
editor screen, in both layouts: the vocabulary's name, the page's title, where you are and search are in view.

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
| Table view (a module's *Table*, beside *Overview* and *Board*) | Table of all terms |
| Board | Board by status |
| Match with other vocabularies | Map to another vocabulary |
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
