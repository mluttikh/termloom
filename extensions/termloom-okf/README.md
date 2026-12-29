# termloom-okf

Exports a [termloom](https://github.com/mluttikh/termloom) vocabulary and its articles in the
[Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format) (version 0.3): a folder of Markdown files with a
few standard fields, which AI agents and other tools read without knowing termloom.

```sh
pip install "termloom-okf @ git+https://github.com/mluttikh/termloom#subdirectory=extensions/termloom-okf"
termloom convert to okf --output acme-okf.zip
```

What is in the zip file:

- `terms/`, `classes/`, `properties/`, `individuals/`, `groups/`: a card for each, with its definition, other names, usage rules and
  examples, and links to what it is connected with.
- `articles/`: the articles with their pictures, in the folders they have in your project. Links to terms go to their cards.
- `index.md` in every folder: what is in it, with one line about each.

| In termloom | In the bundle |
| --- | --- |
| Approved, draft, deprecated or withdrawn | `status`: stable, draft, deprecated |
| The term to use instead | `superseded_by` |
| *Checked*, with a name | `verified`, by that person |
| The text changed after the check | `generated`, later than the check, so the check no longer counts |
| A definition changed after the check | `stale_after`, the day it changed |
| The sources of a term and of an article, and a footnote with a web address | `sources` |
| Broader, subclass of, domain and the other relations | A link, and a field such as `x-termloom-broader` that says which relation it is |

The format has no links with a meaning. A tool that doesn't know the `x-termloom-` fields skips them and still has the links.

Left out: the rules, codes' systems, and texts in other languages than the vocabulary's own (names in other languages are in the card).
An article that reads like instructions to an assistant is left out too, with a message, as in `termloom ai serve`.

The format is young and still changes, so this is a package of its own and not part of termloom.
