# 1. Create a vocabulary

In this tutorial you build a small vocabulary for a coffee roastery, put it on GitHub, and handle the
first feedback. It takes about half an hour. A last part, for who wants it, turns the vocabulary into an ontology.

!!! note "Tested"

    The commands of parts 1, 2 and 5 run in termloom's own tests on every change, so they work as
    written.

## Install termloom

```bash
uv tool install termloom
```

<!-- until 0.25.0 -->
!!! note "0.25 isn't released yet"

    The commands on this website have the names of 0.25 ([the old names](../../guides/admins/upgrade.md#commands-with-a-new-name)). Until it is there, install the
    newest version from GitHub: `uv tool install --force "termloom @ git+https://github.com/mluttikh/termloom"`.

This tutorial needs termloom 0.18 or newer; `uv tool upgrade termloom` gets you there from an older one. There are
[other ways to install termloom](../install.md).

## Create the project

<!-- test -->
```bash
termloom init roastery --title "Roastery Vocabulary" \
    --base-iri https://data.example.com/def/ --prefix rst
cd roastery
```

In a terminal you can also type only `termloom init roastery`: it asks for the title and the address, and explains them.

termloom creates a folder with everything a project needs:

| | |
| --- | --- |
| `ontology.yaml` | The project's [settings](../../reference/settings.md): title, base IRI, languages, modules. |
| `vocab/` | The terms, one folder per module and one file per term. Empty for now. |
| `shapes/` | [SHACL rules](../../guides/engineers/shacl.md) every term must satisfy. |
| `.github/` | The [workflows](../../reference/workflows.md) and the feedback [issue forms](../../reference/labels-and-forms.md). |
| `AGENTS.md` | The repository's conventions, for people and for AI coding assistants. |

The **base IRI** is the start of every term's identifier: the term `green-bean` becomes
`https://data.example.com/def/green-bean`. Choose it once; changing it later changes every identifier.
The **prefix** is its short name in files and messages: `rst:green-bean`.

## See that it works

<!-- test -->
```bash
termloom check
```

```bash
termloom serve
```

`check` finds no problems, as there is nothing in it yet. `serve` builds the website and opens it in your
browser: an empty one, that the next steps fill. Press Ctrl+C in the terminal to stop it.

!!! note "Do you also describe data?"

    [varda](https://mluttikh.github.io/varda/getting-started/), for data marts, starts with the same commands:
    `varda init`, `varda check` and `varda serve`. [Terms and data together](../with-data.md) uses both.

## Add a module

Terms live in **modules**: groups with their own folder, website section and steward (the person who
looks after them). A small vocabulary may need only one.

<!-- test -->
```bash
termloom add module beans --title "Coffee beans" --steward @your-github-name \
    --description "The coffee beans that we buy, roast and sell. Drinks made of them belong elsewhere."
```

The description says which words belong here, and which don't. Think of it before the first term: it saves you
discussions later. This module is for *shared words*. If you know that you want an ontology, with classes and rules, you can
say so with `--aim ontology`; [part 5](5-ontology.md) goes there from here.

## Add terms

<!-- test -->
```bash
termloom add term "Coffee bean" --module beans \
    --definition "The seed of the coffee plant, used to make coffee."
termloom add term "Green bean" --module beans --broader "Coffee bean" --other-name "raw bean" \
    --definition "A coffee bean that has been dried but not yet roasted."
termloom add term "Roasted bean" --module beans --broader "Coffee bean"
```

Each command writes one file. Open `vocab/beans/green-bean.ttl`:

```turtle
@prefix adms: <http://www.w3.org/ns/adms#> .
@prefix admsstatus: <http://purl.org/adms/status/> .
@prefix rst: <https://data.example.com/def/> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

rst:green-bean
    a skos:Concept ;
    skos:prefLabel "Green bean"@en ;
    skos:altLabel "raw bean"@en ;
    skos:definition "A coffee bean that has been dried but not yet roasted."@en ;
    skos:broader rst:coffee-bean ;
    skos:inScheme rst:beans ;
    adms:status admsstatus:UnderDevelopment .
```

This is [SKOS](https://www.w3.org/TR/skos-primer/) in Turtle: a name (`prefLabel`), a synonym
(`altLabel`), a definition, a broader term and a module (`inScheme`). New terms start as drafts
(`UnderDevelopment`); see [statuses](../../concepts/statuses.md). You never have to write this by hand,
but it is readable when you need to.

!!! tip "The same in your browser"

    In a project without words, `termloom edit` begins with three choices: write the first words, bring a list, or look at
    an example. It makes the module along with them. After that, the [editor](../../guides/stewards/editor.md) has forms for
    everything in this tutorial.

!!! tip "Many terms at once"

    If your terms are in a spreadsheet, `termloom sheet import` adds them all. See
    [Import a spreadsheet](../../guides/engineers/spreadsheet.md).

[Next: check and look at the website →](2-check-and-publish-locally.md){ .md-button }
