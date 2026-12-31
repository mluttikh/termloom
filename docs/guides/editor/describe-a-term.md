# Add codes, notes and sources

*For everybody who writes terms, in the editor.*

A name, a definition and a broader term are enough for most terms. This page is about what else you can say.
An empty field is out of the way, but for *Sources*. Click its name beside **Add**, below the form, or *Another field…* and type a part of its name.

## Codes

A **code** is what systems and data store for a term: `ROAD` for *Road transport*, `XD` for a cross-dock. Each
code belongs to a **code system**, such as *Transport codes*, and means one term in it. Data tools take their
code lists from here: the codes of the terms below *Transport mode* are the transport codes that a database
may hold.

1. Click **+ Add code** and type the code.
2. Choose its system. The form starts with the one that the terms beside it use. For a new one, choose
   **New code system…** and give it a name. It is declared in the module's `_scheme.ttl` in the same change.

You can't save a code that another term has in the same system. The form also says when the terms beside this
one, or its broader term, have a code in a system and this one doesn't yet.

The term's page shows its codes, and those of its narrower terms behind their names. So the page of *Transport
mode* reads as its code list. A search finds a term by its code.

From the command line: `termloom set "Road transport" --add code "ROAD (Transport codes)"`.

**What can go wrong:** old data may still hold a code. So changing or removing one is a major change. Never
give the code of a term to another term; [deprecate](retire-a-term.md#deprecate-a-term) the old one, and let
it keep its code.

## Notes

Under **Notes** is what doesn't fit the definition, the scope or the usage rules. Choose by who should read
it:

| Note | For | Example |
| --- | --- | --- |
| **History** (`skos:historyNote`) | Readers: what the term used to mean or be called, and when that changed. It is on the page above the latest changes | *Called skid in the 2019 glossary.* |
| **Notes** (`skos:note`) | Readers: anything else they should know | |
| **Notes for editors** (`skos:editorialNote`) | The people who keep the vocabulary: questions and things to do | *Check with the warehouse team whether a half pallet counts.* |

Deprecating or renaming a term writes a history note for you.

**Notes for editors are not secret.** The website doesn't show them: not on the page, in its `.json`, in
search or to AI assistants. But they are in the term's file, which the website offers for download.

Each language has its own notes, in its part of *Other languages*. Every change to a note is a minor change.
**Change notes** (`skos:changeNote`) from older files are shown and can't be edited, as Git already records
who changed what, and why.

## Sources

**Sources** (`dcterms:source`), under the definition, say where it comes from: a standard (*EN 13698-1:2003*),
a contract, a policy or a web page. Readers can then check it. Type one per box. A web address that starts
with `https://` becomes a link, and so does one of the project's [own sources](../stewards/sources.md): type a part of its title to
find it, and then fill in the place in it when that helps, such as *clause 3.1*. The page shows the sources right under the definition. Adding or
changing one is a minor change.

**Quoted from** (`cmns-av:directSource`) is for a definition that has the *words* of a source, such as a definition that you copied from a
standard. When you wrote it yourself with a source beside you, use *Sources*. A definition doesn't need either: many
are simply how your organisation uses the word.

## Search-only names

People also search with words that aren't right as a name: *palet* for *Pallet*, an old spelling, or a word
that is close but not quite the same. Put those in **Search-only names**, under *Other names*
(`skos:hiddenLabel`).

Every search finds the term by them: on the website, in the editor, in the term picker and by AI assistants.
The page doesn't show them. A search does say why it found the term: *found by "palet"*.

- You can't save one that is already the name or another name of this term, as a search finds those anyway.
- One that is the name of another term gives a warning: a search would offer both.
- When you merge terms, they stay search-only names.

Adding or changing one is a minor change.

## More than one in a language

A term can have several definitions or scope notes in one language. That often happens in files from
elsewhere, when an import split a text in two. The first in alphabetical order is in the usual field. Each
other one has a box under it, marked *More scope notes (English)* or the like, where you choose what to do:

- **Join into one** puts them together in the field, for you to tidy up.
- **Use as the scope note** (or definition) swaps it with the one in the field.
- **Move to notes** makes it a [note](#notes), for a text that is no scope note.
- **Delete** removes it.

Until there is one, the form warns. Your [rules for terms](../stewards/rules-for-terms.md) can allow more, or
make it an error. Some vocabularies want several scope notes, for *Includes …* and *Excludes …*. Then the form
shows a list with *+ Add*, without a warning.

Two **names** in one language are always an error. Choose **Make it another name** or **Use as the name**.

You can give a scope note in every language, under *Other languages*. The page shows all definitions and scope
notes there are.

## Other facts

A file can say things that the form has no field for, such as a definition with a source of its own. You find
them in words under **Other facts**, in *Technical details*. Saving keeps them as they are. To change them,
change the file. The term's page [shows them too](../../reference/website.md#other-facts).
