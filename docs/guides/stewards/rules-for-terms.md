# Rules for terms

*For stewards, together with somebody who changes the project's files.*

How many definitions may a term have in one language? Does every term need a scope note? May a term have
two broader terms? A vocabulary answers these questions in its **rules for terms**. They are SHACL rules
in `shapes/vocabulary.ttl`, the same file that already says every term needs a definition. termloom reads
them in three places:

- **The editor's form** takes its shape from them. A field that allows one text per language has one box;
  a field that allows several has a list. A required field says *required* beside its name, and *+ Add*
  stops at the most a field may have.
- **The editor's checks** follow them while you work, as warnings or errors.
- **`termloom check`**, and so the checks on every pull request, reports any term that breaks them.

Because they are standard SHACL, other tools read them too: a published vocabulary carries its own rules.

You can change them without writing SHACL, on the editor's [Rules for terms screen](#the-rules-for-terms-screen),
or by hand in the file, as [Common changes](#common-changes) shows.

## The Rules for terms screen

The editor's **Rules for terms** screen (on the Workspace, under the modules, or `Ctrl+K` and *Rules for
terms*) shows the rules as a table, one row per field:

| Column | What it says |
| --- | --- |
| How many | *one per language*, *several* (or *any number*), or *at most …* a number |
| If more | how bad more than that is: an error, a warning or a note |
| Required | whether every term needs one |
| If missing | how bad a term without one is |

Under the table, **What this changes** says what your change means for the terms as they are now: for
example *Scope note: 3 terms have more than one scope note in a language: that's fine now*, or *Broader
terms: 2 terms have more than 1: they get an error*. A field you make required starts as a warning, so
that the terms without one don't fail the checks at once; make it an error once they are filled in.

**Save the rules** writes them into `shapes/vocabulary.ttl`. On GitHub the change goes into your changes,
for review like any other: a maintainer accepts it, and from then on the form and the checks follow it.

The screen changes only rules it can read in full, those that say how many and how bad (`sh:minCount`,
`sh:maxCount`, `sh:uniqueLang`, `sh:severity`, `sh:message`, `sh:deactivated`), and only those of the
fields you change. It keeps their names and messages where they still fit. A rule that says more (a
length, a pattern, a class) is left as it is, and its field can't be changed on the screen; such rules are
listed in words under *Other rules for terms*. The name is always one per language: SKOS allows no more.

## The rules of a new project

`termloom init` writes these, besides the rules that every term has a name, a module and a status:

| Field | How many | Required | If not |
|---|---|---|---|
| Name (`skos:prefLabel`) | one per language | yes | error |
| Definition (`skos:definition`) | one per language | yes | missing: error; a second: warning |
| Scope note (`skos:scopeNote`) | one per language | no | warning |
| Everything else | any number | no | — |

```turtle
shapes:ConceptDefinition
    sh:path skos:definition ;
    sh:message "has no definition yet." ;
    sh:minCount 1 .

shapes:OneDefinitionPerLanguage
    sh:path skos:definition ;
    sh:message "has more than one definition in a language. Join them into one." ;
    sh:severity sh:Warning ;
    sh:uniqueLang true .

shapes:OneScopeNotePerLanguage
    sh:path skos:scopeNote ;
    sh:message "has more than one scope note in a language. Join them into one." ;
    sh:severity sh:Warning ;
    sh:uniqueLang true .

shapes:ConceptShape
    a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    sh:property shapes:ConceptDefinition,
        shapes:ConceptModule,
        shapes:ConceptName,
        shapes:ConceptStatus,
        shapes:OneDefinitionPerLanguage,
        shapes:OneScopeNotePerLanguage .
```

A second definition is a warning, not an error. A vocabulary brought in from elsewhere often has two, and
a warning lets the import pass its checks, so it can be tidied up in the editor with
[*Join into one*](../editor/describe-a-term.md#more-than-one-in-a-language).

## What each part of a rule does

The editor reads the property shapes of the node shapes whose target is `skos:Concept`, for each property
the form has a field for:

| In the rule | In the form | In the checks |
|---|---|---|
| `sh:uniqueLang true`, or `sh:maxCount 1` | one box per language; more from a file are shown under it, with what to do | more than one in a language |
| neither | a list: one box per text, *+ Add* | — |
| `sh:minCount 1` (or more) | *required* beside the name | fewer than that |
| `sh:maxCount 5` | *+ Add* goes at 5, counting all languages | more than 5 |
| `sh:severity sh:Warning` or `sh:Info` | a warning or a note | the same |
| no `sh:severity` | an error, as in SHACL | an error |
| `sh:deactivated true` | the rule is off | the rule is off |

Three things hold whatever the rules say:

- **A term has one name per language.** SKOS requires it.
- **A draft may wait for its definition.** Then it is a warning, and an error once the term is approved. To ask it of
  drafts too, give the rule its own `sh:severity sh:Violation`.
- **The form never refuses to save a term because something is missing.** A term is often saved before
  it is complete. The form warns, and the checks on the pull request hold the line. Other broken rules
  that are errors must be fixed before saving.

Everything else in your shapes (lengths, patterns, classes, SPARQL) is checked by `termloom check` only.

## Common changes

**Allow several scope notes**, one point each (*Includes …*, *Excludes …*), as ISO 25964 does: turn the
rule off.

```turtle
shapes:OneScopeNotePerLanguage
    sh:path skos:scopeNote ;
    sh:deactivated true ;
    ...
```

The form then shows scope notes as a list, with *+ Add scope note*, and spreadsheets have them one per
line in the cell. Leave the rule in the file rather than deleting it. Without any rule about scope notes,
termloom's built-in rule ([`one-scope-note-per-language`](../../reference/validation-rules.md)) warns
about a second one.

**Make a second definition an error**, as the VocPub and SkoHub profiles do: delete
`sh:severity sh:Warning ;` from `shapes:OneDefinitionPerLanguage`.

**A strict tree**, as a classification needs: at most one broader term.

```turtle
shapes:OneBroaderTerm
    sh:path skos:broader ;
    sh:maxCount 1 ;
    sh:message "has more than one broader term; this vocabulary is a strict tree." .
```

Add it to `sh:property` of `shapes:ConceptShape`. The form's *Broader term* then takes one term.

**At most five examples**: `sh:path skos:example ; sh:maxCount 5 ; sh:severity sh:Warning`.

**Every term needs a scope note**: add `sh:minCount 1` to a rule on `skos:scopeNote`.

The rules apply to every module. Rules for one module only are not supported yet.

## Projects made before termloom 0.6

Older projects have one rule for "has a definition" and "one per language", which makes a second
definition an error. They have no rule about scope notes, so termloom's built-in rule warns about a
second one. Nothing changes until you change the file. `termloom doctor` mentions it. To get the rules of a
new project, replace `shapes:ConceptDefinition` and `shapes:ConceptShape` in `shapes/vocabulary.ttl` with
[the ones above](#the-rules-of-a-new-project), and add the two new rules.

See also [Write SHACL rules](../engineers/shacl.md) for rules of your own.
