# Use the terms in other tools: the term picker

*For web developers.*

A data-entry tool, an intranet form or a ticket system often asks for something the vocabulary already
names: a shipping unit, a transport mode, a party. With the term picker, that field lets people choose a
term of the vocabulary as they type, as the website's search does, and the form records the term's IRI.
That is the same value every time, not words spelled a little differently by each person.

The picker comes with the website: every build publishes it, with its data. No server or account is needed.
The website's page **Use these terms in your forms** (linked at the bottom of every page) shows it working,
with the snippet to copy for your vocabulary.

## Add it to a page

Put the script on the page once, from your published website:

```html
<script src="https://vocab.example.org/assets/picker.js" defer></script>
```

Then add `data-termloom-picker` to each field that should be a term:

```html
<form method="post" action="/shipments">
  <label>Unit <input name="unit" data-termloom-picker="shipping" data-under="shipping-unit"></label>
  <button>Save</button>
</form>
```

The form sends `unit=https://example.org/acme/def/pallet`: the field shows the term's name, and a hidden
field with the same `name` holds its IRI. The script loads the terms the first time someone types in a
field, so the page doesn't wait for it.

## Options

| On the field | What it does |
| --- | --- |
| `data-termloom-picker="shipping,party"` | The modules to choose from, by identifier. Leave it empty for all. |
| `data-under="shipping-unit"` | Only terms below this one (its identifier or IRI). |
| `data-group="load-carriers"` | Only the terms of this [group of terms](../stewards/groups.md) (its identifier or IRI): the choices a system offers, kept in the vocabulary. With nothing typed, the down arrow lists them, an ordered group's in its order. The terms of a group inside it count too. |
| `data-lang="nl"` | The language of the names shown. Without it, the page's `lang`, else the vocabulary's main language. A term with no name in that language shows its name in the main language. |
| `data-store="id"` | Send the identifier (`id`) or the name (`name`) instead of the IRI. |
| `data-retired` | Offer deprecated and withdrawn terms too. |
| `value="pallet"` | A term chosen already, by IRI or identifier: it shows by its name. |

## How it finds terms

As the editor's Finder: by name, start of a word, other names (synonyms), names in other languages, a
typo, and last the definition. Each suggestion shows where the term sits (its broader term) and the start
of its definition, so people choose the right one of two similar names.

Deprecated and withdrawn terms aren't offered. Typing the name of one that was replaced offers the term
that replaces it, saying so: "Shipping unit · instead of Package unit". So an old name people still use
leads to the right term.

If someone types a term's full name without choosing it, the field takes it. Text that isn't a term
makes the field invalid ("Choose a term from the list."), so the form doesn't send it.

The picker works with the keyboard (arrows, Enter, Escape) and with screen readers: it is an ARIA combobox.

## From a script

```js
// A field added by your own code: made a picker, with options as the data- attributes.
termloom.picker(document.querySelector("#unit"), { modules: ["shipping"], lang: "nl" });

// When a term is chosen: the field fires "termloom-pick".
document.addEventListener("termloom-pick", (e) => console.log(e.detail.iri, e.detail.name, e.detail.page));

// The terms for a text, as the picker finds them.
const terms = await termloom.find("pallet", { modules: ["shipping"] });

// A group's terms, in its order: an empty text lists them all.
const carriers = await termloom.find("", { group: "load-carriers" });

// The name of a stored value, to show it elsewhere on a page.
const name = await termloom.name("https://example.org/acme/def/pallet", { lang: "nl" });
```

Fields added to the page later, for example by a framework, are made pickers when they appear.

To match your page's look, set these CSS properties on the field or a container: `--tl-picker-bg`,
`--tl-picker-fg`, `--tl-picker-border`, `--tl-picker-active` (the highlighted suggestion) and
`--tl-picker-muted`.

## The data

The picker reads `api/picker/<module>.json` on the website (listed in `api/index.json` under `picker`).
Other tools can read it too: for each term its IRI, identifier, names and other names per language,
search-only names per language (`searchOnly`: words to find it by, not to show), definition, broader terms (`up`), status, the term that replaces it (`replacedBy`), and its page.

A page on another website may read these files only if the host allows it (CORS). GitHub Pages does.
The build also writes `_headers` (read by Cloudflare Pages and Netlify) and lines in `.htaccess` (Apache)
that allow it. On another host, send `Access-Control-Allow-Origin: *` for `/api/`.

At 20,000 terms, a module's file is a few megabytes (much less compressed, as hosts send it); the first
search takes about 40 ms after it loads, and each key typed after that a few milliseconds.
