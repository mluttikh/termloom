---
search:
  exclude: true
---

# Decisions

Why termloom is built the way it is: one short record per decision, for whoever wants to change it. A record says
what was decided, why, and what it costs. To go another way, add a record that says which one it replaces, and why;
don't rewrite the old one. Leave out what can be read in the code.

## 1. The files in Git are the vocabulary

*December 2026.* The Turtle files in the project's repository are the only source. There is no server or database: the
website is made from the files, and the editor writes them as commits.

- **Why:** the owners keep their data in an open format and in their own place. History, review and permission are
  Git's and GitHub's, which companies already manage and trust.
- **Cost:** everything that needs a server is left out, such as several people typing in the same form. Changes go
  through a branch and a pull request, so the editor has to explain that in plain words.

## 2. One term per file, always written the same way

*December 2026.* Every term has its own small file, and both writers, in Python and in JavaScript, give the same bytes.

- **Why:** a review shows only what changed, and two people who edit different terms never have a conflict. See
  [One term per file](../concepts/one-term-per-file.md).
- **Cost:** many files, `convert to protege` and `convert from` for tools that expect one, and two writers to keep the same, which the
  tests compare.

## 3. One engine for the checks, in JavaScript

*6 December 2026.* The checks of terms, classes, properties and individuals are written once, in JavaScript. The browser
runs them while someone types; `termloom check`, the website build and CI run the same code in V8.

- **Why:** they were written twice before, and two versions drift apart. The browser can only run JavaScript.
- **Cost:** Python needs a V8 package (`mini-racer`) or Node.js, and the engine's files may use nothing that only a
  browser or Node.js has. See [One engine](code.md#one-engine).

## 4. The editor has no build step and no framework

*5 December 2026.* The browser loads the `.js` files as they are in the repository.

- **Why:** `pip install termloom` is all a project needs, what runs is what you read, and there are no hundreds of
  packages to keep safe and up to date.
- **Cost:** no compiler that finds mistakes. Three checks do that instead: oxlint, a
  [type check](editor.md#types-in-the-editors-javascript) of the plain files, and the tests.

## 5. Records of AI text are kept beside the terms, not in them

*10 December 2026.* Which text AI drafted, with which model, and who accepted it, is in `provenance/`, one file per
term file.

- **Why:** it is about how a text was made, not about what the term means, so it doesn't belong in the vocabulary that
  others load. When a person edits the text, the mark goes away by itself.
- **Cost:** a change writes two files, and someone who takes only the Turtle files doesn't see where the text came from.

## 6. A new name keeps the old one

*23 December 2026.* When a term gets a new name, the old one becomes another name of the term, whichever way the change is
made. The editor has a box to switch it off. A spreadsheet and a module's table list the other names themselves, so there
the old name goes, and they say so.

- **Why:** people keep searching for the old name. One edit had different results depending on where it was made.
- **Cost:** a misspelled name stays too, unless someone clears the box.

## 7. The Python package has layers

*23 December 2026.* Every module is in one of seven layers, each a folder of `src/termloom`, and imports only from its own
layer or one below it: files, model, adapters, changes, services, publishing, apps.

- **Why:** any module could import any other, and thirteen of them formed one circle, so a small change could break
  something far away.
- **Cost:** what two layers need goes into the lower one, so some subjects are in two files: `questions.py` reads the
  competency questions and `pipeline.py` runs them. `tests/test_layers.py` refuses an import that points up. See
  [Layers](code.md#layers).

## 8. New rules are written in JavaScript only

*23 December 2026.* What a change to a term does, and whether it is allowed, is written once, in the editor's JavaScript. Python
runs it in V8, as it runs the checks ([decision 3](#3-one-engine-for-the-checks-in-javascript)). Python keeps what
JavaScript in a browser can't do: files, Git, GitHub, Excel, the website build and the command line.

- **Why:** suggestions had a second version of every edit in Python, and the two gave different results.
- **Cost:** a command that changes terms loads the project's files into V8 too. Python still judges files that
  aren't about terms or classes: settings, SHACL rules, workflows (`routing.py`).

## 9. The editor's state is in one file, and its files have no circle

*23 December 2026.* `state.js` holds the vocabulary, the open form and what changed. A screen imports the parts it uses, which
are always the current ones, and only `setState` changes them. No two of the editor's files import each other, also not
through others.

- **Why:** the screens read everything from one open object that `app.js` filled, so nobody could see what a screen needed,
  and no screen could be loaded or tested without all the others.
- **Cost:** a screen that needs another one asks for it through `nav.js`, or the open form brings the function along.
  `tests/test_layers.py` refuses a circle. See [The editor's files](editor.md#the-editors-files).

## 10. The Python API is small

*23 December 2026.* Other programs may use five names: `load`, `Project`, `ProjectError`, `Issue` and `export_formats`. They load,
check, edit, build and export. Until version 1.0 they can change, and the changelog says so. One thing can be extended from
outside: the export formats.

- **Why:** the package's own modules move, as they did when it got its layers, and that breaks a script that imports them. A
  small API can stay the same while the rest changes. An export is safe to extend: it only reads.
- **Cost:** a script that needs more has to run the command line, or ask for it. See
  [Python API](../reference/python-api.md).

## 11. The first release makes an identifier permanent

*2 January 2027.* Until an identifier was in a release, or a data source uses it, it can change or go without leaving anything behind. From then
on it stays, as a deprecated entry that points to what replaced it. The web address that all identifiers start with can change until the first
release, and not after it. A module can get another identifier, join another module or go until a release has its address.

- **Why:** a prototype changes its names all the time, and each change left a deprecated entry that nobody needed. Approval isn't the
  border: a term is approved by the people who make the vocabulary, and a release is for the others.
- **Cost:** termloom has to know what was released. It reads the files at the tags of the releases (`files/released.py`), so a copy without the
  tags can't say, and then everything stays. A link to a page of the website from before the first release can break.
