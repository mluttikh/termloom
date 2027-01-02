---
search:
  exclude: true
---

# Changelog

termloom is in early development. Until 1.0, settings and commands may still change; this page says
when they do.

## Unreleased

### Added

- **Who made it, and how to cite it.** `ontology.yaml` can say who made the vocabulary (`creators`, `contributors`, `publisher`) and when (`created`). The home page
  then has a line to copy for a list of references. The downloads have these facts too, with the prefix, the day of the last release and the version before. A vocabulary
  without classes has them on its modules. See [Who made it, and how to cite it](guides/stewards/publishing.md#who-made-it-and-how-to-cite-it).

- **Bring a vocabulary you have.** `termloom init --from freight.ttl` makes a project from a SKOS vocabulary that was made elsewhere. Every term keeps its address. It repairs the form, such as
  spaces around a name or SKOS-XL names, and leaves the meaning to you, such as two preferred names or a loop. Then it writes the vocabulary out again and compares that with your file. The report,
  `import-report.md`, lists everything that was kept, changed and left out. Classes and properties don't come in.
  See [Bring a vocabulary you have](guides/stewards/bring-a-vocabulary.md).
- **Before the first release, nothing has to stay.** An identifier that was never in a release, and that no data source uses, now changes without leaving a deprecated entry behind. So does a
  term that is merged into another, and an approved term can be deleted. The window says which case it is, and has a box to leave a signpost anyway; `termloom rename` has `--signpost`. After a release
  everything works as before. The website's home page says *no release yet: identifiers can still change*. See
  [Change an identifier](guides/editor/retire-a-term.md#change-an-identifier).
- **Another web address for the whole vocabulary.** `termloom refactor address https://w3id.org/acme/def/` changes where every identifier starts, and with `--prefix` also the short name, in
  every file: terms, rules, example data, queries, views and articles. It says what has to be done in other places. In the editor on your own computer it is in *Settings*. Only before the first
  release. See [Change the web address](guides/stewards/publishing.md#change-the-web-address).
- **One Undo for a whole action.** Another identifier, a merge, a move, or find and replace changes many files. *Undo* in the message, or in *Changes*, now puts all of them back. Before, each
  file had its own, and undoing one could leave others pointing to a term that was gone.
- **Move several terms to another module at once.** Tick them in *Find and filter*, and choose the module, or make a new one for them on your own computer. Or use
  `termloom refactor move pallet parcel --to warehousing`. The classes that are linked to the terms go along, also when you choose another module in a term's form. Before, they stayed behind and nothing
  said so; now the check [`class-other-module`](reference/validation-rules.md#class-other-module) does. See [Move terms to another module](guides/editor/whole-module.md#move-terms).
- **Rename, join and remove modules.** `termloom refactor module warehousing storage`, `termloom refactor join warehousing shipping` and `termloom refactor remove returns` change the folder, `ontology.yaml` and
  everything that is named after the module. No term gets another identifier. In the editor on your own computer they are on the new page *Reorganise*, with the other actions of this kind. It
  isn't in the navigation: open it with ⌘K, in *Settings* or under a module's *More actions*. Until the first release that has the module; its name can always change. See
  [Rename, join or remove a module](guides/editor/whole-module.md#reorganise).
- **`published_before`** in `ontology.yaml` says that others used the vocabulary before it came into termloom, so every identifier is permanent from the start. `termloom init --from` sets it.
- **A module can have its own address**, with `iri` in `ontology.yaml`, for a vocabulary whose address isn't the start of the identifiers and a name.

### Fixed

- **`termloom rename` follows a path in a query.** In `acmeo:partOf/acmeo:owner` it changed only the first name. It also changes review campaigns, the answers to data teams and the records of
  AI drafts now.
- **AI assistants: a code leads to its term.** `search_terms` of `termloom ai serve` also finds a term by its code, such as `ROAD`. Before, an assistant that had only the
  code from the data found nothing, unless the word was in a name.
- **AI assistants: search looks in usage rules too.** A rule about height insurance can be at *Access platform*. An assistant that searched for *height insurance* found nothing, and now
  finds that term, after those with the words in a name or a definition.
- **AI assistants: identifiers as the context pack writes them.** The pack writes `acme:parcel`, and `get_term`, `traverse` and the other tools now accept that.
- **A new group of terms made in Protégé** comes back with `termloom convert from`, into the module of most of its terms. Before, one new group stopped everything.
- **The address of a version opens.** The downloads name each version by an address, such as `…/def/ontology/1.0.0`, but the website had no page there. It now leads to
  the release on GitHub.
- **A download that comes back** with `termloom convert from` no longer puts the license, the sources and the version of the whole vocabulary in the files of the modules,
  nor what the website works out itself, such as `foaf:focus`. An unchanged download now changes nothing.
- A date that doesn't exist in `ontology.yaml`, such as 2019-02-30, gave a Python error. termloom now says what is wrong.

## 0.26.0 (2027-01-02)

**The form in the editor is calmer.** It shows what a term or class has; empty fields wait under *Add*, a finished rule is a sentence, and help shows where you need it.

**The home page of the website is for who looks up a word.** It opens with a search field, then the subjects with the words that matter most in each, and what is new. A new order
of the terms, *By subject*, takes the place of the Map and the Network.

**The documentation has an easier way in.** It starts with what termloom is and when another tool fits better, and the long guides are several short ones. The documentation website is now
about the version you can install.

Upgrading from 0.25: run `termloom upgrade` in the project. It changes the version in the workflows, takes the setting `site.network` out of `ontology.yaml`, and makes a list of a saved view of the
Map. Your terms and classes stay as they are. From 0.24 or earlier, with workflows that you changed: [upgrade to 0.25.1 first](guides/admins/upgrade.md#commands-with-a-new-name).

### Added

- **Where termloom fits.** A [page](concepts/context-layer.md) says what *semantic layer*, *context layer* and *context graph* mean, which part termloom does, and when
  something else fits better.

- **AI assistants: the newest protocol.** `termloom ai serve` also speaks version 2026-07-28 of the Model Context Protocol, which has no `initialize` any more. Assistants that
  use an older version connect as before.

- **Terms by subject.** The page *Terms* of the website has a second order, *By subject*: each module with its subjects, the largest first, and a bar and a
  number for how many terms are below. It works without JavaScript, on a phone and on paper.

- **Under more than one.** *Find and filter* in the editor finds the terms and classes with more than one broader one, at *Place in the hierarchy*.

- **A home page for who comes to look up a word.** It opens with a large search field, and then the subjects: each module with its description and four of its terms.
  Those are the terms that other definitions name most. Then come the three newest articles and the three terms that changed last. The downloads, the version and the licence are at the end.

- **Documentation with an easier way in.** The first page shows what termloom is, how to install it and what it looks like. *Is termloom for you?* says when another tool is the
  better choice. The guides are sorted by what you want to do instead of by role; their addresses are the same, and each says who it is for. The search skips this changelog.

- **Documentation of the version you have.** From 0.26.0 on, the documentation website is about the last release. What is new on `main` is below
  [`/next/`](https://mluttikh.github.io/termloom/next/), and says so.
- **Shorter guides.** The long guides are now several pages, each for one task. New are
  [Keep sources up to date](guides/stewards/sources-up-to-date.md), [Import and export sources](guides/stewards/sources-import.md),
  [Pictures, formulas and live parts](guides/stewards/articles-pictures.md), [Keep articles right](guides/stewards/articles-keep-right.md) and
  [Guidance for a module, and experts](guides/stewards/module-guidance.md), [Work with a data team](guides/engineers/data-together.md),
  [Rules and individuals](guides/engineers/ontology-rules.md) and [Let an assistant propose changes](guides/engineers/agents-changes.md). The two guides about spreadsheets are [one](guides/stewards/spreadsheets.md). What you only look up is in
  the reference: [What is on the website](reference/website.md), [Sources](reference/sources.md), [What termloom does with data](reference/data.md) and
  [What AI assistants get](reference/ai-server.md). Old links go on to the right place.

### Removed

- **The old names of commands.** Since 0.25.0 an old name, such as `termloom validate`, only said the new one. Now termloom doesn't know it. On 0.24 or earlier, see
  [Commands with a new name](guides/admins/upgrade.md#commands-with-a-new-name).

- **The Map and the Network.** Both showed the whole vocabulary as one picture, on the website and (the Map) in the editor. In a vocabulary of fifty terms or more, most names didn't
  fit in the Map, and what the Network showed is in lists: *Not linked to other terms* and *No definition yet* on the Workspace. *Terms*, *By subject* takes their place, and their old
  addresses on the website lead to it. The Connections picture of a term stays.

  `termloom check` gives an error for the setting `site.network` and for a saved view of the Map. `termloom upgrade` repairs both: it takes out the setting, and makes the view a list
  of the same terms.

- **The Essentials view.** The form is now calm enough for everybody: it shows what is filled in, *Used by* and *Technical details* are folded, and the rest waits under
  *Add* or in *More actions*. Whoever chose *Essentials* gets the same form as everybody else, and has nothing to do.

### Changed

- **Counts and scores are off the home page.** How many terms have which status, the steward and the aim are on each module's page; the steps and the readiness for data and AI are on
  *How far the vocabulary is*. The menu *Subjects* leads there.

- **Subjects, on the website.** Readers now see the word *subject* where the website said *module*: in the menu, on the home page, on the page of a term and in the search. It is the same
  thing. The editor, the settings, the command line and the pages about progress still say *module*, and no address changes.

- **A calmer form: words and buttons.** Below a form are now only *Save*, *Undo changes* and *More actions*, in one row. *+ Narrower term*, *+ Narrower class*
  and *+ Property* are in *More actions*, with the identifier to copy and the page on the website. The head of the form is two lines shorter. The definition says *needed for approval*
  instead of *required*, where a draft may wait for it. On your own computer, *As committed* is now *No changes*, and *not committed* is *in your files*. After adding a
  term in the panel, the message has *Open it*.

- **A calmer form: one kind of help.** Only a field that is empty when you open the form explains itself. *Explanations*, below the name, shows them all, with
  *How this works* at each section, and your browser remembers it. *Guide* beside it opens the documentation of the form. The question marks at words with a formal meaning stay.
- **A calmer form: empty fields wait under *Add*.** The forms of classes, properties and individuals now show what the thing has, as the form of a term did. *Add*, below the
  form, replaces *+ Add field*: the fields used most are buttons (for a class: *Rule*, *Check*, *Disjoint with*, *Full definition*), and *Another field…* finds the
  others, also by everyday words. The order never changes. ⌘K also goes to a field that is out of sight, and a list opens with its first line.
- **A calmer form: rules are sentences.** A finished rule, full definition, key, property chain, division or check shows as the sentence that says it, such as
  *has shipper: exactly 1 Shipper*. Click it to change it, and *Done* closes it again. Checks on data now say in words what they ask, too.
- **A calmer form: one list of parts.** Every form has it now, also that of a term, with how much is in each part. It is one line that stays in view while you scroll, or a
  list beside the form where there is room.

- **The number in a tree counts every level.** In a module's tree on the website, the number beside a term said how many terms are directly below it. It now
  counts the terms below those too. The tree in the editor has the same number.

### Fixed

- **A click that did nothing.** Leaving a field with a mistake shows a message, which could move a button away while you clicked it. The message now waits for the click.
- **The set-up for AI assistants.** The guide started the server with `termloom mcp`, which has been `termloom ai serve` since 0.25.0.

## 0.25.1 (2026-12-31)

A small release: the command line can give a term a code.

Upgrading from 0.25.0: a project whose workflows say `termloom~=0.25.0` gets this version by itself. On your computer: `uv tool upgrade termloom`, or
`pip install --upgrade termloom`. Nothing else changes. From 0.24 or earlier, see [0.25.0](https://mluttikh.github.io/termloom/changelog/#0250-2026-12-30).

### Added

- **A code from the command line.** `termloom set air-transport --add code "AIR (Transport codes)"` gives a term a code, and `--remove code AIR` takes it away.
  Until now you had to change the file by hand. The system can be left out when the project has only one. A code that another term has in the same system is refused.

## 0.25.0 (2026-12-30)

**If you changed a rule in the editor before, look at it again.** When you changed only the number in *at least 26*, or the individuals in *one of*, the editor kept the
old rule in the file and didn't say so. That is repaired.

One word can be a term, a class and one particular thing. The website and the editor now show them as views of one word, with one definition and one Save, and
the files keep them apart, as the standards ask. A value such as *Road transport* no longer has to exist twice: the term can be the value of a class.

termloom is also easier to start with and to use without knowing Git. The commands have fewer and clearer names, **Propose** in the editor opens the pull request
for you, and the first mistakes that somebody new makes get a message that helps.

Upgrading from 0.24: `termloom check` gives an error for each setting in `ontology.yaml` that termloom doesn't know. Such a setting did nothing before. Correct its
name, or remove it. **The commands have other names**: an old name does nothing any more, but says the new one. `termloom upgrade` puts the new names in your workflows.
See [Commands with a new name](guides/admins/upgrade.md#commands-with-a-new-name). `termloom check` also fails on files that aren't formatted, as the workflows did in a step
of their own: `termloom check --fix` formats them.

### Changed

- **One word, two views on the website.** The page of a word that is a term and a class has *The term* and *The class* at the top. Each keeps its own address, status and tree, and the
  page says when they share their definition and where their trees differ. The search shows such a word once. See [One word, two views](concepts/terms-and-classes.md#one-word-two-views).
- **A class has the name and the definition of its term, and changes with them.** Before, the texts were copied once, and you had to change both. A class with another name keeps it, and
  no identifier changes. The class's form says *From the term*, with
  **Write a separate definition** for a class that has to be more precise; its file then has `cmns-av:adaptedFrom` with the term. A class that already had another definition keeps it.
- **One identifier for a term and a class is information now, not a warning** ([`concept-as-class`](reference/validation-rules.md#concept-as-class)). SKOS and OWL 2 allow it. The
  message says what follows from it.
- **The same two views in the editor.** *The term* and *The class* are tabs under the name, and the tree goes along. They replace the section *In the ontology*. A term without a class has
  **+ The class**, which says when one is useful and makes it; a class without a term has **+ The term**. The identifier is under the name.
  **One Save writes both**: your changes stay when you switch, with a dot on the tab. See
  [A class for a term](guides/editor/classes-and-properties.md#a-class-for-a-term).
- **Two views for one particular thing, too.** A company or a brand that is a term and an individual has *The term* and, for example, *The company* at the top of its page and in the
  editor. The search shows it once, as *Term and company*. What is published says it in RDF: `foaf:focus`, from the term to the thing. Your files don't change. See
  [One particular thing](concepts/terms-and-classes.md#one-particular-thing).
- **All rules of a class as one text** in the editor, in Manchester syntax as in Protégé: **Text**, at the top of *Place among the classes*. It holds the broader classes, full
  definitions, rules, disjoint classes and keys, and says the line of a mistake. See [All rules as one text](guides/editor/rules-and-definitions.md#all-rules-as-one-text).
- **For who knows the standards**: the short identifier is under the name on every page, the facts say *SKOS concept* or *OWL class*, and classes and properties have a *Formal notation*
  (Manchester syntax, as in Protégé) that stays open once you opened it.
- **26 commands in four groups, instead of 49 in one list.** `termloom` alone shows them. `check` does what `validate`, `fmt`, `tidy` and `reason` did: with `--fix` it repairs what it
  can, and with `--full` it runs the reasoner too. `add` asks what to add: `termloom add term "Euro pallet" --broader Pallet`, without a module when the broader term says it. What only
  some people need is together: `sheet`, `external`, `source`, `data`, `convert`, `github`, `ai`, and `ci` for the workflows.
- **One import for spreadsheets**, `termloom sheet import`, which takes Excel and CSV files, adds terms and changes them, and shows all of it first with `--dry-run`. If one row is wrong, it
  imports nothing. Examples and usage rules in another language (`examples@nl`) come back in the sheet that you export.
- **Every command follows the same rules.** Its help has examples (`termloom help add term`). After a typing mistake it says what you may have meant. Every command that changes something
  has `--dry-run`, also those that change something on GitHub, and every command that ends has `--json`, with the files that it changed. The exit codes mean the same everywhere: 0 is
  fine, 1 is *there is something to do*, 2 is *the command was wrong*, and 3 is *GitHub or another website couldn't be reached*. An option is no longer guessed from its first letters. See
  [For every command](reference/commands.md#for-every-command).
- **A project without words starts with three choices** in `termloom edit`: write the first words, bring a list (paste it, or choose an Excel or CSV file), or look at an
  example. The module is made with the words.
- **Propose your changes from the editor on your own computer**, without knowing Git. *Changes* shows what you changed, in words. **Propose** makes a branch, saves the
  vocabulary's files on it and opens the pull request, with the sign-in for GitHub that is on your computer. The main branch stays as it is, and other files stay out. Later changes
  are added to the proposal, and after it was accepted you go on from the accepted version. A project that isn't on GitHub gets **Save a version**.
  See [Propose your changes](guides/editor/save-and-submit.md#propose-your-changes).
- **Find, show and change a term at the command line**: `termloom find lorry`, `termloom show pallet` and `termloom set pallet --status approved`. Before, you could add a term there,
  but not look at it. `termloom propose` does the same as *Propose* in the editor. See [Work at the command line](guides/engineers/command-line.md).
- **`termloom init` asks for what it needs** in a terminal, and explains the web address. `--prefix` is optional now: it is made from the title.
- **A new project has 22 files instead of 37.** The feedback bot and the workflows for AI suggestions, data sources and the reasoner come when `ontology.yaml` switches
  them on and you run `termloom upgrade`, or with `termloom upgrade --add feedback-bot` (`ai`, `data`, `reasoner`). Projects that have them keep them.
- **Lists of words may have the headings** *term*, *word*, *meaning* and *description*, and a large import is saved much faster on your computer.
- **A draft may wait for its definition.** `termloom check` gives a warning for it now, and an error once the term is approved. So the first term that you add no longer
  makes the checks fail. A project that asks a definition of drafts too gives [its rule](guides/stewards/rules-for-terms.md#what-each-part-of-a-rule-does) a `sh:severity` of its own.
- **`termloom edit` opens a project without modules**, and starts with making the first one. `termloom guide` says it too.
- **`termloom github waiting` uses the login of the GitHub CLI**, and says what is missing: the repository, or a login.
- **The help with a definition follows the check**: it says that a definition uses the name it defines only when the name is in its first words. *A forklift or pallet jack* in the
  definition of *Pallet* is fine.
- **A unit that programs can read.** The manifest of your data can have the UCUM code of a column's unit, its term in QUDT and what it measures, beside the label
  that people read (`unit_code`, `unit_is` and `quantity_kind`, since varda 0.10). An assistant gets them from `get_table`, and they are in the RDF.

### Added

- **A term can be a value of a class**, without an individual for the same word. A class says where its values are: *the terms under Transport mode*. A term that you add there is a
  value at once, on the class's page, in rules, questions and test cards. In the editor it is a field under *Members*; on the command line, `termloom set TransportMode --values-under
  transport-mode`. What is published says the class of each value. `termloom check` warns of a value that exists twice
  ([`value-twice`](reference/validation-rules.md#value-twice)). See [Values of a class](guides/engineers/ontology-rules.md#values-of-a-class).
  The Connections picture has such a value once: at the term above it, and on the class's page at the class.
- **Make a value that exists twice one, in the editor.** *Make it one…* moves the rules that use the individual to the term, keeps its names, and then removes the individual. An approved
  one stays as an old identifier that points to the term. **+ Value** on a class adds a term in the right place. When you make an individual with a word that is a term already, the editor asks
  whether it is one particular thing in the world. See [Members of a class](guides/editor/classes-and-properties.md#members-of-a-class).
- **An error for a setting that termloom doesn't know** ([`unknown-setting`](reference/validation-rules.md#unknown-setting)), with the one that looks like it. With `stewart` instead of
  `steward`, a module had no steward, and nobody was told.
- **`termloom check` says when a class has another definition than its term**
  ([`class-definition-differs`](reference/validation-rules.md#class-definition-differs)). When somebody changed one of them, nobody was told that the other still had the old text. It is
  information, not a warning. A class that says that its definition is its own gets no message.
- **The Tab key completes commands, options and your terms** in zsh, bash and fish. `termloom completion` says how to switch it on.
- **`--dry-run` for `termloom external add` and `remove`.** They took the option, and wrote the files anyway.

### Fixed

- **A changed limit or individual in a rule is saved.** When you changed only the number in *at least 26*, or the individuals in *one of*, the editor kept the old rule in
  the file. If you changed such a rule before, look at it again.
- **A rule's text with a mistake is no longer dropped.** The editor saved the rule from before the mistake and said nothing. Now the text stays, and Save asks you to correct it.
- **The form of a class said "null"** after each superclass from your own project. That word is gone.
- **After a Save that didn't work, the form of a term lists the problems at the top**, with a link to each, as the form of a class did.
- **The base IRI must be a whole web address**, in `termloom init` and in `ontology.yaml`. With `notaniri`, the downloads got identifiers with the path of a folder on your computer.
- **`termloom sheet import` reads files with semicolons**, as Excel writes them in many countries. It said that it imported 0 terms. A file without any terms is an error now, and
  terms that were there already are counted.
- **A Turtle file that can't be read: the message says why**, such as a missing quote or a prefix that isn't declared. It gave only a line number.
- **`ontology.yaml` with a mistake, or a file that isn't in UTF-8**, gets a message with the line, not a Python error.
- **The documentation said that SKOS advises against one IRI that is both a concept and a class.** SKOS allows it.
  [Terms and classes](concepts/terms-and-classes.md) now says why termloom keeps them apart.
- **The website's home page counts individuals apart** from properties.
- **The path above the name in the editor's form** is no longer cut off.

## 0.24.0 (2026-12-28)

The ontologies that you build on change too. Common Core plans a new version with large changes for 31 December. You can now see what another version of an outside
ontology means for your vocabulary before you move to it: what you use of it that is gone, retired, renamed or described differently, and which of your classes and
terms that touches. The command, the pull request and the Review room show the same list. Nothing moves until you say so.

Building on a foundation got easier as well, after trials with vocabularies from practice: better suggestions for where a class belongs,
commands that know the foundation's classes and relations by name, and messages that say what is wrong in words that you know.

Upgrading from 0.23: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). `termloom validate` may give a few new warnings, about something retired in another ontology or
a relation that can never be used. Your own files stay as they are.

### Changed

- **Where does it belong? helps better**, after a trial with a vocabulary from practice:
    - A list of kinds, such as *Transport mode*, has an answer of its own: leave the class without a place. You get a hint when the name or the definition says that it is one.
    - The first suggestions also look at what the definition begins with. They no longer offer classes with a longer name than yours: a depot is no kind of *Bus Depot*.
    - From the class that you find, you can go down step by step to a more precise one. What your answers exclude isn't offered any more.
    - The start of a definition is in everyday words, and you are asked to try the class on one example from your data.
    - A class that only shares a word with yours is no longer suggested: a *Rocket stage* is not the *Stage* of a theatre. A *Satellite* now finds *Satellite Artifact*.
    - The questions tell a building, the space itself and the path of something apart.
- **The commands know the relations of a foundation**, and of other ontologies that you use read-only: `termloom add-property --subproperty-of "has participant"`, and in rules. The editor
  did already.
- **`cco:Spacecraft` in the commands** is the class with that name in the ontology with the prefix `cco`, also where its identifier is a number. So you can name it when you have a
  *Spacecraft* of your own.
- **`termloom add-class --disjoint-with "Container"`** says that nothing is a member of both classes.
- **Test cards read full definitions**: when *Bulky load* is exactly a load that is long or wide, *Every Long load is a Bulky load* holds. So does what the parts of the definition say
  about its members, and the reasoner that is built in finds more in the same way.
- **An expected answer in the short form**, such as `acmeo:Pallet`, now matches the answer of a [question's query](guides/engineers/competency-questions.md#make-them-checkable), as the documentation said.
- **The [digest](reference/ontology-digest.md) has all broader classes of the outside classes that you build on**, up to the top. So varda knows that a *Shipment*, which is a *Planned Act*
  of Common Core, may have the date of an *occurrent* of BFO.
- **Test cards can name the classes and relations of a foundation**: *Every Loading is a Planned Act*. The subject of a card is still something of your own.
- **A term can't get the identifier of a module any more**, in the form and in both spreadsheet imports: to a computer they would be one thing. Where it happened before, one
  warning now [says so](reference/validation-rules.md#module-identifier), instead of three about what follows from it.
- **Fewer hints about related terms.** The hint to say the difference between two related terms with the same broader term is gone when a scope note or usage rule of one names the other.
- **`termloom doctor` says it when `.github/CODEOWNERS` doesn't match your modules**, such as after you renamed one by hand. It called the file one of an older version.
- **A class that can't have members: the message says why in words that you know.** It names the two broader classes that don't go together first, and only then
  the general classes behind them. When the problem is in a class that this one refers to, the message says which one. [More about it](reference/validation-rules.md#unsatisfiable-class).
- **`termloom add-class --subclass-of cco:Towm` is refused** when the other ontology has no class with that name, and you see the names that look like it. It
  used to write a link to nothing.
- **A warning about something that another ontology doesn't have any more says its name**, not only its code, and what has that name now or replaces it.

### Added

- **[Move an outside ontology to another version](guides/engineers/external.md#another-version)**, a foundation too, and see first what that means for you:
  `termloom external update cco --dry-run` lists what you use of it that is gone, retired, renamed or has another definition, and which of your classes and
  terms use it. The summary of a pull request has the same list. It used to say that nothing had changed. The Review room shows it as one change to accept or
  leave out, instead of one for each class of the other ontology.
- **A warning when you use something that the makers of another ontology have retired** (`retired-external`), with what to use instead.
- **`termloom add-to-class`** adds rules, a full definition, a key or a superclass to a class that exists, with the options of `add-class`:
  `termloom add-to-class Shipment --rule "'has carrier' exactly 1 Carrier"`. It takes nothing away.
- **A warning for a relation that can never be used**, because the broader relation above it is about other things, such as a report under *has participant*, which only what happens can
  have. The form says so before you save. [More about it](reference/validation-rules.md#broader-property).

## 0.23.0 (2026-12-28)

Does your ontology have to fit together with that of others? Then you can now build it on a foundation: a general ontology that says which basic kinds of things
there are. termloom comes with three: the Basic Formal Ontology (BFO), BFO with the Common Core Ontologies, and BFO with IOF Core for industry. It is a choice.
Most vocabularies don't need one, and without it you see nothing of it.

The hard part is to find the right place for your own classes, so that is where the help is: starting points in plain words, a search that knows everyday words, and
a few questions for when you don't know. A class without a place is never an error. This help is new, and only its makers have tried it so far. Tell us where it
leads you the wrong way.

Upgrading from 0.22: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). Your own files stay as they are.

### Added

- **Choose a foundation, if you want one.** `termloom foundation cco` puts BFO and the Common Core Ontologies in your project, read-only. `bfo` is BFO alone, and
  `iof` is BFO with the core of the Industrial Ontologies Foundry. Nothing is downloaded, and your project keeps its version. For a new project:
  `termloom init --foundation cco`. [How it works, and when it helps](guides/engineers/foundation.md).
- **Start from the classes that people need most.** Click the empty field *Subclass of*: up to about twenty classes, in groups, each with a plain explanation and the classes
  above it. Everyday words work in the search: "company" finds *Commercial Organization*.
- **Where does it belong?** Under *Subclass of*, at most four questions with examples lead to a class, and *Not sure* is always an answer. You then see what
  follows from it, such as what your class can never be as well. [The questions](guides/engineers/foundation.md#where-does-it-belong).
- **Others see what you build on.** The page of a class has *All the way up*. Every RDF download has the names of the classes of the foundation that you use, and its
  version, instead of only a number. There are two more downloads: one that imports the whole foundation, for Protégé, and one without the foundation.
  [What others get](guides/engineers/foundation.md#what-others-get).

### Changed

- **Classes of other ontologies are easier to find.** The editor also searches their other names and definitions, and shows under each what it is and
  which classes are above it. `termloom add-class --subclass-of` takes their names too: `--subclass-of "Material Artifact"`.
- **The copy of an external ontology keeps its examples and notes**, and also texts in a regional language: names in `en-US` count as English. Run
  `termloom external add` again to get them for a copy that you have.

### Fixed

- A term can name the web address of a source, and not the source itself. Exported files and the digest now describe that source too, when exactly one of your sources has the
  address. They only had the link. `termloom sources` changes such an address into the source.

## 0.22.0 (2026-12-28)

Where does a definition come from? Now it is easier to say, and everybody can read it. The editor asks for a source and offers the ones you have. And every
file that you download or export describes its sources itself, in words that other tools know: it stays useful without your website and without termloom.
You can also read such a file back in.

**Do you have a source with `access: restricted`?** Then upgrade, and build your website again. The JSON file of a term, and what `termloom mcp` gives an AI
assistant, still had the file name of that source and the place in it. The title and the text were not in there. On a website with the web editor, the
project's own files still have both, so never put a secret in them.

Upgrading from 0.21: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). Your own files stay as they are. Two things are different for others:

- Everybody now sees the *number* of an internal source, such as *DOC12345*. May others not know it? Make that source `restricted` before you upgrade.
- Does a program read `dcterms:source` from your downloads? It now finds the address of the original, and no longer our page about it.
  [How it looks](https://mluttikh.github.io/termloom/guides/stewards/sources/#for-other-tools)

### Added

- **An exported file can be read back in.** Put it in a module's folder and run `termloom tidy`: the terms get their files, and the sources that the file describes
  become source files again, `sources/<name>.md`. `termloom sources --from` reads such a file too, to take only some sources from another vocabulary.
  [How it works](guides/engineers/tidy.md#take-over-an-exported-vocabulary).
- **Find the definitions without a source.** The Workspace has a card *No source yet*: the terms with a definition that doesn't say where it comes from. *Find and filter* has the filter *Source*.
- **A warning for two sources that look the same.** `termloom validate` says so when readers would see exactly the same words for both.

### Changed

- **The page of a source in the editor explains how to use it**, with an example: what you write, and what a reader then sees. Before, it only had a line with *page 2* in it,
  which looked like a part of the source. The guide has a new part about [where in the source](guides/stewards/sources.md#where-in-the-source).
- **Sources are easier to add.** A term's form always asks where the definition comes from, also when there is no source yet, and so does the panel
  *Add a term*. The page of a term in the editor says *Source: none yet*, with *Add a source* beside it. Click the empty box to choose from the
  sources you already have.
- **Sources have a tab of their own** in the editor's sidebar, beside *Terms*, *Ontology* and *Articles*: first the ones that the module uses, then the
  others, with *+ New source* and a filter.
- **Name a source in the same way on a term and in an article.** Choose it or make a new one, and then say where in it, in a box of its own. You don't need to
  type `@en-13698-1, clause 3.1` any more, but you still can. Paste a web address, a DOI or an ISBN, and termloom finds the source that already has it.
- **Classes, properties and individuals have sources too**, with the same boxes. Before, their form only listed a source under *Other facts*, and you had to
  change it in the file.
- **The editor asks where a definition comes from**, after you save a new or changed one without a source: *Add a source* or *Not now*. It asks once for each
  term, and never stops you from saving. To turn it off for your vocabulary, set `ask_source: false` under `editor:` in `ontology.yaml`.
- **Every file says what its sources are**, so it stays useful without your website. Before, only the downloads did. Now the file of one term
  (Turtle and JSON-LD) and the file that `termloom merge` makes for Protégé describe the sources that they name, and the digest has them in words, with
  the place in them (`citations`).
- **In these files, a source goes by its own address**, and no longer by our page about it: its DOI, its web address, or `urn:isbn:…` for a book. A
  source without one keeps a name in your vocabulary. `dc:source` has the source in words, with the place in it. Do you have a program that reads
  `dcterms:source` from a download? Then it now finds the original. A source that is only words is in `dc:source` too, and no longer in `dcterms:source`.
  [How it looks](reference/sources.md#for-other-tools). Your own files in `vocab/` don't change, and `split` turns everything back.
- **The description of a source in these files has every field**: also the authors, the editors, the version, the ISBN, the journal and the pages, the saved copy, the quote, whom
  to ask and the text below the fields. Before, only the title, the publisher, the number, the date and the address were there. The title has a
  language now.
- **Others now see the number of an internal source**, such as *DOC12345*, on the website and in every file. The address and the text stay hidden. May others
  not know the number? Then make the source `restricted` before you upgrade.
- **Whom to ask.** A source that nobody can look up, such as an interview, now says so to readers, if you filled that in.

### Fixed

- **A restricted source gave away its file name.** The JSON file of a term on the website, and what an AI assistant gets of a term, no longer have the file name of a restricted source and the place in it. They only say
  *A restricted source*, as the page does.
- **A source in the wrong place.** In an article, adding a source right behind a footnote could put it into the text of the next picture or link. It now becomes a footnote of its own.
- **A saved view can filter on *Ready for AI*.** `termloom validate` refused it.

## 0.21.1 (2026-12-27)

Three small repairs, found by sending a change of an article all the way from the website to the published page. The menu of the website no longer
cuts off a word, and the preview of a pull request shows what changes in an article.

Upgrading from 0.21.0: get the new termloom. There is nothing to change in your project.

### Added

- **What changes in an article.** The preview of a pull request shows the paragraphs of an article that change, with the old and the new words. It only
  named the article.

### Fixed

- The website's menu no longer cuts off a word, such as *Reviews*. What doesn't fit goes under *More*, and on a tablet the
  search moves below the menu.
- The comment on a pull request says in clearer words that a change does nothing to the rules, test cards and data.

## 0.21.0 (2026-12-27)

What does a definition rest on, and does an article still hold? termloom now keeps the sources of your vocabulary, from a standard to what
a colleague knows, and shows what to read again when one changes. And everybody can help with the articles: a reader improves a paragraph on
the website, an expert says that an article still holds, and you accept it in the editor.

Upgrading from 0.20: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). Your terms and articles stay as they are. Three things can look different:

- An article may get the mark *May be out of date* for a change of some time ago. Read it once, and click *I checked this* in the editor.
- Do you edit on the website with an access token? To accept suggestions there, it also needs *Issues: Read and write*. Change yours on GitHub,
  or make a new one.
- Does your vocabulary have more than one data source with a table of the same name? `validate` then asks which one an article means:
  `[[data:logistics-mart/shipment]]`.

termloom visits the pages of your sources only when somebody asks for it, and only after you switch that on (`lookups.sources`).

### Added

Sources:

- **Sources of the project.** Keep a source in a file of its own, `sources/<name>.md`: a book, a standard, a web page, but also a procedure, a
  contract, a dashboard, a meeting or what somebody knows. Terms and articles name it with the place in it, `[@sop-dock, step 3]`. An internal
  source shows its title and whom to ask, without its address, and `validate` warns when a source tells others too much.
  [More](guides/stewards/sources.md)
- **What rests on a source.** The website has a page *Sources*, under *Explore*, and a page for each source with a file: which terms, articles and
  modules name it. It also lists the sources without a file. [More](reference/website.md#what-rests-on-a-source)
- **Sources in the editor.** A list of all sources, and a form that shows the fields that fit the kind. On a term, type a part of a title to choose a
  source, or make a new one on the spot. In an article, use *Source* in the toolbar, or type `[@` and a part of the title.
  [More](guides/stewards/sources.md#in-the-editor)
- **`termloom sources`** makes the files for the web addresses and titles that your terms and articles already repeat, and changes them to use
  these. It first shows what it would do. [More](guides/stewards/sources-import.md#collect)
- **`termloom sources --from`** makes the files from a list that you have already, in CSL JSON or BibTeX, such as an export from Zotero. The other way
  works too: the website offers the sources in both formats. [More](guides/stewards/sources-import.md#from)
- **Look a source up.** Paste a DOI, an ISBN or a web address in the form of a source, and *Look it up* fills in the title, authors and date for you to
  check. It asks doi.org, openlibrary.org or the page itself, only when you click, and only when `lookups.sources` is on.
  [More](guides/stewards/sources.md#look-it-up)
- **`termloom sources --check`** visits the addresses of your sources, also only when `lookups.sources` is on. It says which are gone or have moved, with
  where to look for a saved copy, and which page has another title. [More](guides/stewards/sources-up-to-date.md#check)
- **A source that was replaced.** Say which one came in its place, such as a new edition of a standard. Everything that rests on the old one then
  comes to the Inbox: does it still hold? [More](guides/stewards/sources-up-to-date.md#a-newer-one)
- **Quotes.** Keep the words that matter in *Quote*: the link opens the page there. And a term can say that its definition has the words of a source
  (`cmns-av:directSource`, column `quoted_from` in a spreadsheet). [More](guides/editor/describe-a-term.md#sources)

Changes from readers and experts:

- **Improve this article.** A button at the top of every article. A reader clicks a paragraph, changes its text with a preview below it, and
  sends it; with the feedback bot nobody needs an account. *Ask a question* stands beside it. Feedback on an article now goes to the steward of
  its module. A feedback bot that already runs needs no change. [More](guides/stewards/articles-keep-right.md#changes-from-readers)
- **Does this article still hold?** When a term changed that an article explains, the website asks it on a page for experts, one card per
  article: what changed, and the passages that use the term. *Yes* arrives in the Inbox, and accepting it puts the expert's name in the
  article. It works on a phone, without the editor. [More](guides/stewards/articles-keep-right.md#ask-somebody-who-knows-the-subject)
- **Accept, change or decline a suggestion in the editor.** A suggestion in the Inbox opens a page with the text as it is and as suggested
  beside each other, and why. *Accept* makes the pull request, *Change it first* lets you correct the words, and *Decline* sends your reason
  and closes it. It works for terms, new terms and articles. The label `accepted` on GitHub works for articles too.
  [More](guides/stewards/suggestions.md)
- **How do you know this?** The forms where readers suggest a change ask it, and they may leave it empty.

Articles:

- **Live parts in an article.** Show a term's definition, a list of its narrower terms or of a group's members, the columns of a table, or
  the Connections picture. The article always shows them as they are now, so there is no copy to keep up to date. Use *From the
  vocabulary* in the toolbar. [More](guides/stewards/articles-pictures.md#live-parts)
- **Who checked an article.** An article's page says who checked it and when, and whether its text changed since. The editor has a button
  *I checked this*; it replaces *Still correct*, and saves your name in the new field `checked_by`. [More](guides/stewards/articles-keep-right.md#who-checked-it)
- **What changed, beside the article.** An article that *may be out of date* shows the old and the new text of the term, in the editor
  and on its page. [More](guides/stewards/articles-keep-right.md#may-be-out-of-date)
- **Which articles to check.** While you change the meaning of a term, its form names the articles that explain it. The comment on a pull request
  also names the articles that only link to it.
- **Old names in links, diagrams and queries.** `validate` says when an article uses a name that a term, table or column no longer has. In the
  editor, a button corrects a link or a diagram.

The website:

- **The search looks inside articles.** The result shows the sentence and leads to that section. When nothing is found, you can ask a
  question about what you searched for. [More](guides/stewards/publishing.md)
- **Follow the changes.** Feeds (Atom) for feed readers and chat programs: one for everything and one for each module. The addresses are on the
  *Changes* page, which now has the articles too. It needs `site.url`.

AI assistants and other tools:

- **AI assistants know the sources.** `termloom mcp` finds sources, with everything that rests on them. With a proposal an assistant can name its source and quote
  it. A source that doesn't exist is refused, and the reviewer sees whether the quote is there.
  [More](guides/engineers/agents-changes.md#what-the-change-rests-on)
- **AI assistants can repair an article.** They get the old and the new text of the terms that changed. With `--allow-proposals` they can propose
  other words for some sentences, for a person to review; they can never say that an article was checked.
  [More](guides/engineers/agents-changes.md#a-change-to-an-article)
- **Articles and sources in the Python API**: `project.articles()` and `project.sources()`. [More](reference/python-api.md#read-the-sources)

### Changed

- **Only a check takes "May be out of date" away**: *I checked this* in the editor, or a new `checked` date. Before, any later change
  of the article did, such as a corrected word or a renamed term. A change on a branch that is merged later counts too, and so does a second change
  on the day of the check.
- **More changes count**: the domain or range of a property, the property above it, and what an individual is linked to.
- **A table's name that fits two data sources is unclear.** Before, a link such as `[[data:shipment]]` could go to a table of a source that was
  added later, without a warning. The editor always writes the source.

### Fixed

- V8, which runs the checks, is always cleaned up in its own thread, also when nothing closed it, such as after an error. In another thread
  that could crash the program.
- `termloom rename` of a class or property changes the articles about it too. It did so only for terms.
- An article that you open in the editor by its address shows that it may be out of date. The mark was missing until you went to another page.

## 0.20.0 (2026-12-27)

Articles again: pictures have captions, a link can lead to a table of your data, and the article to read first stands at the top of its
module's page. We found this too by writing articles for the vocabulary of the Dutch railways.

Upgrading from 0.19: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). Your files stay as they are. Does a picture on its own in an article
have a text in quotes after its address? You saw that text when you pointed at the picture; now it stands below it.

### Added

- **Captions.** A text in quotes after a picture's address stands below the picture, and may have links:
  `![Pallets at a dock](dock.jpg "Photo: Ann Smit, CC BY 4.0")`. The editor asks for it when you add a picture. `validate` gives a
  hint for a photo of which the article doesn't say who made it. [More](guides/stewards/articles-pictures.md#pictures-formulas-diagrams)
- **Links to the data.** `[[data:shipment]]` in an article links a table of the data that uses the vocabulary, and
  `[[data:shipment.weight]]` a column. The editor's list after `[[` has them too, and `validate` says when a table isn't there.
- **Read first.** An article about a whole module stands at the top of the module's page, and first in the lists.

### Changed

- The list of articles names every subject of an article, not only the first.
- A table in an article that is wider than the screen has a shadow at the edge where there is more.

## 0.19.0 (2026-12-26)

Better articles. An article can now have a translation, and links to terms lead where you expect. We found most of this by writing
articles for a real vocabulary, that of the Dutch railways.

Upgrading from 0.18: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). Your files stay as they are. Do your articles link to a class by
its bare name, such as `[[Pallet]]`, while a term has that name too? That link now leads to the term: write `[[acmeo:Pallet]]` for the
class.

### Added

- **An article in more languages.** A translation says which article it translates: `translates: shipping/euro-pallet`, or
  *Translation of* in the editor. A term's page shows the article in the project's first language, with a link to the other,
  and `validate` no longer says to merge the two. When the original's text changes, the translation says *May be out of
  date*. [More](guides/stewards/articles.md#in-more-languages)
- **Words not to link.** Names of terms in an article become links by themselves. `unlinked` in the front matter lists the words
  that shouldn't, because they mean something else there.

### Changed

- **A name that a term shares with the class or individual that models it is the term.** `[[Pallet]]` led to the class and `[[pallet]]`
  to the term; and when the class or individual had another identifier, the link led nowhere. Write `[[acmeo:Pallet]]` for the class.
- **A class, property or individual lists the articles about the term it models** on its page.
- A name chosen from the editor's list after `[[` shows as the term has it, with its capital.
- A callout without a title says *Note* or *Warning* in the article's language: Dutch, German, French or Spanish.

### Fixed

- Python could crash on Linux, on some processors, when a program with threads used termloom from more than one of them.
- `[[pallet|pallets]]` in a table no longer ends the cell in the middle of the link. `termloom rename` changes such links too.
- The second mention of a footnote says [1] again, not [1:1].
- An assistant that searches for an article about a draft is told that there is one.
- The comment on a pull request says *Adds* for a new article and *Moves* for one that moved, and speaks of formatting only when a
  vocabulary file changed.

## 0.18.0 (2026-12-26)

termloom now says what to do next. It looks at what is in a module, and names at most three tasks that help most: define these terms,
write a question that the ontology must answer, make a class of this term. That goes in five steps, from the purpose of a module to an
ontology that answers your questions. Nothing is locked, and shared words need only the first three.

The stages of a module are gone. A module has an aim instead: shared words, or an ontology.

Upgrading from 0.17: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). Your vocabulary files stay as they are. In `ontology.yaml` you can
delete the lines with `stage:`, which do nothing any more. If you used `termloom readiness` without `--ai`, use `termloom guide`. Do
you use varda too? Then get [varda 0.9](https://github.com/mluttikh/varda/releases) along with it.

### Added

- **What to do next.** A module's page in the editor starts with at most three tasks, chosen from what is in the module, and
  `termloom guide` shows the same: write the questions it must answer, define these terms, choose the first classes from the
  terms that your questions name, "Is every return shipment a shipment?" Under it are five steps, from purpose to data,
  with how far each one is. Nothing is locked. It also asks for a steward, and names the test cards that aren't true yet.
  [More](concepts/pipeline.md#what-to-do-next)
- **Answer the guide's questions where they stand.** "Is every return shipment a shipment?" has the buttons *Yes, always*, which
  makes the subclass, and *No*. A relation between two classes opens with both ends filled in. A no, with a reason if you like, is
  kept in `guide/<module>.json`, so nobody is asked again. `validate` reports a file it can't read (`guide-answers`).
- **`termloom layout <module> by-letter` takes as many letters as it needs.** Codes, and other identifiers that begin
  alike, all went into one folder, far above GitHub's limit of 1,000 files. Now `30213100` goes to `3/0/30213100.ttl`
  when one letter isn't enough. The setting is `letters` on the module, and `--letters` chooses the number yourself. A module
  that is already by letter stays as it is until you run the command again.
- **Read a code list of others instead of copying it.** `termloom external add` keeps the codes now. The website and the
  editor show the name and code of what a term is linked to, where they showed a bare web address, and `validate` warns about a
  link to a term or code that the other vocabulary doesn't have (`unknown-external`). For a list that you added before, run
  `termloom external add` again to get its codes. [How](guides/engineers/external.md#a-code-list-of-others)
- **An amount of your data can have another currency in each row.** The binding manifest has a new field for the column that holds
  the currency, or another unit: `unit_from`, which varda writes from 0.9 on. The website and the MCP server then say to add
  up or compare only rows with the same one.
- **Links to other vocabularies in a spreadsheet**: the columns `exact_match`, `close_match`, `broad_match`, `narrow_match` and
  `related_match`, in `export-sheet`, `import-sheet`, the editor and `import-csv`. A cell has a web address or a short name such as
  `schema:Organization`. `import-csv` also reads `codes` now.
- **Keep only the names of another ontology**, when its license doesn't allow a copy of its definitions:
  `termloom external add … --names-only`. [How](guides/engineers/external.md#when-the-license-doesnt-allow-a-copy)
- The website shows the scope note, usage rules and examples in the other languages too, under *Other languages*. Until now it
  showed only the name and the definition.
- **The route from words to an ontology, in the documentation.** A new [last part of the tutorial](getting-started/tutorial/5-ontology.md)
  goes from two questions to classes, a relation and an answer. [From words to an ontology](concepts/pipeline.md) says for each of the
  five steps what you do, what you can use afterwards and when you may stop.
- **A hint when a module of shared words has classes** (`aim-behind`).
- **The page of a class shows what follows from the rules.** When a rule somewhere makes every *Load* a *Shipment*, the page of
  *Load* says so, with the steps under *Why*. Under *Never also* it has what the broader classes never are.
- **Names and definitions in other languages on the command line**: `--label-in nl "..."` and `--definition-in nl "..."` for
  `add-class` and `add-property`.
- **A warning about a rule that stops OWL reasoners** (`property-steps`): it counts the values of a property that has a chain or is
  transitive, or of its inverse.
- `termloom import-csv` says so when most of a long list has no definitions, and points to `termloom external add`.

### Fixed

- **A question with *are* in it** can be read: *Which pallets are stored in a warehouse?* finds the relation *stored in*. It had to be
  called *is stored in*.
- **The form of a class showed web addresses instead of names** under *Disjoint with*, for a class in a group of classes that never
  overlap. They are links with the classes' names now.
- **A module's page stayed narrow after a form.** When you went from a term's or class's form, with its page beside it, to the
  module, the right half of the window stayed empty.
- Texts with a name in them say *an Award notice* where they said *a Award notice*.
- **`termloom import-csv` left columns out without a word**: `scope_note@nl` and `experts`, which the documentation promised. It
  reads them now, and also usage rules and examples in another language. It names every column that it doesn't know.
- **A test about a property whose name starts with "is"**, such as *Every lot is part of exactly 1 shipment*, couldn't be checked.
- ***Which kinds of … are there?* lost its answer** when a class with that name was made. A class without narrower classes now
  gives its members, or the narrower terms of its term.
- `termloom reason` says why the reasoner stopped, where it showed only warnings of Java.
- "Every Supplier is a Organization" on the page of a class is now "an Organization".
- *Name the term itself* no longer appears for a word that is part of another term's name, such as *agreement* in
  *framework agreement*.

### Changed

- **A module has an aim instead of a stage.** The six stages are gone: *controlled vocabulary*, *metadata standard*, *taxonomy*,
  *thesaurus*, *ontology* and *knowledge graph*. A module's aim is `vocabulary` (shared words) or `ontology`; leave it out, and termloom
  works it out from what is in the module. The guide says what comes next. [More](concepts/pipeline.md#the-aim-of-a-module) This
  changes a few things for you:
    - `stage:` in `ontology.yaml` does nothing any more. Delete the line, and add `aim: ontology` if you like.
    - Every field of a term is there from the start: broader and related terms, search-only names, history notes and links. In
      spreadsheets too.
    - The checks no longer wait for a stage. A missing translation is a warning for an approved term, and a note for a draft.
    - `termloom add-module` has `--aim` instead of `--stage`, and `--question` for the first questions. A new module in the editor asks
      for the same, or *Later*.
    - `termloom readiness` needs `--ai`. What it said without it is in `termloom guide`.
    - For AI assistants, a module's `stage` is now its `aim`.
- **The Connections picture fits the page.** On a laptop, wide pictures were cut off: you had to scroll sideways to see the rest.
  Now long names go on two or three lines, and so do the words along a line: *has consignee* above it, *exactly 1* below it. The boxes at the
  sides stand closer, and the middle is for the hierarchy of the term or class itself. On a page, lines no longer run behind
  other boxes or through words.
- **On a phone the website shows the picture in one column** instead of letting you scroll sideways. A saved view with
  opened boxes still scrolls.
- **`termloom layout` is much faster in a Git repository**: seconds for 10,000 terms, where it took minutes.

## 0.17.0 (2026-12-26)

The words of an ontology are now explained where you meet them: in the editor, on your website, in the terminal, and to
AI assistants. Each short text leads to a page that explains the word in full, from a plain sentence to the formal definition.

Everybody who reads your website sees the question marks too. They are closed until somebody clicks one.

Upgrading from 0.16: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). Your vocabulary files stay as they are. Do you use varda too?
Then get [varda 0.8](https://github.com/mluttikh/varda/releases) along with it.

### Added

- **A column of your data can be about another thing than its row.** In a table of shipping units, the shipper is that
  of the shipment, whose number is in each unit. The binding manifest says so in the new field `of`, which varda writes
  since 0.8. `data-relationship` no longer warns about such a column, and the website and the MCP server say what it
  is about.
- **What a word of the forms means.** Sixteen words have a question mark, from broader term and codes to domain, functional
  and *at least one* or *only*. It says what the word means and what people often miss, with its formal name. `F1` opens
  it from the keyboard.
- **The building blocks of an ontology**, a new page of the documentation, explains each of these words in full: an example, when to use
  it, the mistake to watch for, the formal definition, and how it compares with a database. Four of them have a
  picture: subclass, disjoint, full definition, and *at least one* or *only*.
- **A rule with *only* says what people often miss**: *That is also true of one that has none.* It disappears when the class also asks for
  at least one.
- **Every problem leads to its explanation.** *Why?* behind a problem in the editor and on a pull request, and an address in the
  terminal, open the rule in [Validation rules](reference/validation-rules.md). Each rule has a heading there now, and the thirteen that
  people meet most show the mistake and its repair.
- ***What this change does* also covers properties**, in the editor and on the pull request. When has carrier gets the
  domain Road shipment, it says: *Every Shipment with "has carrier" now counts as a Road shipment.* It names the classes and
  individuals for which that changes something, and warns when a class can then never have members.
- **The guide of the editor is thirteen pages instead of one.** Each is about one task, such as
  [adding a term](guides/editor/add-a-term.md) or [retiring one](guides/editor/retire-a-term.md), and
  [Use the editor](guides/stewards/editor.md) takes you through your first change. *How this works* in the editor opens
  the page about that part. Links to the old page still work: they go on to the page that has the part now.
- **The website explains its words too.** A reader of your vocabulary never sees the editor. Now the pages have the same question
  marks, beside *Broader*, *Never also*, *Rules*, *Domain* and eleven more. A click opens the short text, with the formal name and *Read
  more*. All are closed at first.
- **`termloom explain`** says in the terminal what a word or a rule means, and where the documentation explains it:
  `termloom explain domain`, `termloom explain rdfs:domain`, `termloom explain restates-definition`.
- **AI assistants get the same explanations**, from the new tool `explain` of `termloom mcp`, with the address to refer to. So they don't have to
  make up their own.
- **A link *Not clear?* under each word** on the page of building blocks. It opens a question on GitHub, with that word in the title.

### Fixed

- On a phone, a term with a code no longer makes the form too wide, and a link to another vocabulary has room for its address.
- The documentation still said that termloom is no ontology editor, and the tutorial with data showed what an older
  varda printed.

## 0.16.0 (2026-12-25)

An ontology now gets through a round trip with Protégé unharmed, and the checks say more, in plainer words. This version
repairs what we found when we built and tested a real ontology, of trains.

**Do you use `termloom split`, and are your individuals under another address than your terms?** Then use this version.
Until now, `split` lost changes to individuals, and with `--allow-delete` it deleted their files.

Upgrading from 0.15: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). Do you use other ontologies read-only? Then run
`termloom external add` again for each, so that the checks know which of their classes never overlap. `validate` and
`termloom reason` can then find problems that they missed before.

### Added

- **An individual can be linked to its term**, as a class can: *Models the term* in the form, and `--term` for
  `termloom add-individual`, which takes the term's names and definitions along. The page no longer shows that link a
  second time under *Values*.

### Fixed

- **`termloom split` keeps individuals.** If your terms are under `…/def/`, your individuals are under `…/id/`. `split`
  took those for something that Protégé had added. So a change to an individual was lost, and with `--allow-delete` the
  files of all individuals were deleted. It now treats them like terms and classes, and never ignores anything that has a
  file in the project.
- **`termloom split` says what it leaves out.** A file from Protégé can say something about a name of another ontology, such
  as `prov:Agent`. No file in your project describes that name, so `split` leaves it out. It used to say that Protégé had
  added it, and could leave half a rule behind. Now it lists each name with what was said about it, and leaves out the
  whole rule. An ontology header with a list of makers no longer stops it.
- **What never overlaps in another ontology counts for yours.** `termloom external add` now keeps which classes never
  overlap. `validate`, the editor and `termloom reason` use it: a class that is a kind of two such classes can never have
  members. The full reasoner now reads these copies, and says so. For the copies you have, run `termloom external add` again.
- ***Start from the rules* keeps the limits on a value.** A weight of at least 0 became a check without a kind of value and
  without the limit, so a weight of -5 passed. Checks on data now have *Limits* in the form, and limits that you had
  written by hand are shown there. Checks that you made from the rules before stay as they are: look at those with limits.
- **Feedback on an individual reaches the steward.** The message on GitHub said "No known term found".
- **A class with a full definition is a kind of what the definition says.** If a *Road shipment* is exactly a shipment that
  goes by road, its page said that it was a top class. Its page, the tree and the breadcrumbs now put it under *Shipment*,
  with the rules and properties of *Shipment*.
- **The page of an individual names the relation** that others use for it: *The value of "carrier" for*, where the name was
  missing.
- **Test cards can come first.** The guide says to write them before the model, but `validate` then gave errors about a
  sentence that it didn't understand. It now says what isn't there yet, such as *There is no class called "carrier" yet*,
  as a note and not as an error. So a mistyped name is a note too.
- **Problems in data are said in words.** `termloom validate --data` said "Less than 1 values on", with two web addresses.
  It now says *Shipment 12: gross weight is missing*.
- **The reasons of `termloom reason` are whole, plain sentences.** Long rules were cut off halfway, and some rules were
  shown in code words, such as `DisjointUnionOf`.
- **`termloom reason` finds the Java of Homebrew** on a Mac.
- **A trip through Protégé without a change changes no files.** Protégé writes some things in another order, and `split`
  copied that. What Protégé added is now one line instead of one for each name.
- **The editor never proposes a narrower class or term as the broader one.** If the definition of *Transport* began with
  "The road transport or …", it proposed *Road transport* as its broader class.
- **An abbreviation between square brackets is no placeholder.** "[ADR]" in a note was an error. `[CUSTOMER_ID]`,
  `[DATE]` and `[this term]` still are.
- **Advice for a folder with many classes** no longer names a command that only moves terms.

## 0.15.0 (2026-12-25)

A vocabulary can now say what others may do with it, and give credit to what it was made from. You write both once, in
`ontology.yaml`, and they are on every page of the website and in the files that others download. varda 0.7 has the same
two settings for data.

Upgrading from 0.14: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). Your files stay as they are, and without the new
settings your website and downloads do too.

### Added

- **The license and the sources of a vocabulary.** `ontology.yaml` has two new settings: `license`, what others may do
  with the vocabulary, and `sources`, what it was made from. The website shows them at the foot of every page, and
  they are in the downloads, the digest and `llms.txt`. The page of a data source shows those of the data, when its
  manifest has them (varda 0.7).
  See [The license and where it comes from](guides/stewards/publishing.md#the-license-and-where-it-comes-from).

## 0.14.4 (2026-12-25)

`termloom upgrade` now adds the weekly data check that 0.14.3 brought, and the editor is faster in a big vocabulary.

Upgrading from 0.14: a project whose workflows say `termloom~=0.14.0` gets this version by itself. If you ran
`termloom upgrade` with 0.14.3, run it once more to get the weekly check. From 0.13 or earlier, see
[0.14.0](https://mluttikh.github.io/termloom/changelog/#0140-2026-12-24).

### Fixed

- **`termloom upgrade` adds what a fix release brought.** The weekly **Data** workflow came in 0.14.3, but `upgrade` left
  it out of a project that installs `termloom~=0.14.0`, and said "Not in your project". It now asks Git: a file that was
  never there is added, and one that somebody deleted stays away.
- **Typing in a term's form is faster in a big vocabulary.** The page beside the form is drawn again at each pause in the
  typing. Each time, termloom read the scope notes and usage rules of every term. Now it reads only those of the term in
  the form. With 20,000 terms that takes about 1 ms instead of 35.

## 0.14.3 (2026-12-25)

termloom keeps a copy of the file in which a data mart says which terms it uses. That copy can get old, and then nothing
warns you when you retire a term that a newer table uses. Now termloom tells you when to pull a new one.

Upgrading from 0.14: a project whose workflows say `termloom~=0.14.0` gets this version by itself. To add the weekly
check, run `termloom upgrade` of 0.14.4: in this version it leaves the check out. From 0.13 or earlier, see
[0.14.0](https://mluttikh.github.io/termloom/changelog/#0140-2026-12-24).

### Added

- **termloom says when it is behind on the data.** `termloom data pull --check` compares each pinned manifest with the
  one that is public now, and says what is new. It changes nothing. The new **Data** workflow does this every Monday,
  and `termloom doctor` does it too. Before, somebody could retire a term that a newer table uses, without a warning.
  `termloom upgrade` adds the workflow to a project you already have, since 0.14.4.
  See [When the pinned file is old](guides/engineers/data.md#when-the-pinned-file-is-old).

## 0.14.2 (2026-12-25)

A term's identifier looks like an address, and now it can work as one. When the identifiers are under the website's own
address, such as `https://acme.github.io/logistics/def/pallet`, a browser that opens one gets the term's page.

Upgrading from 0.14: a project whose workflows say `termloom~=0.14.0` gets this version by itself, the next time its
website is published. From 0.13 or earlier, see
[0.14.0](https://mluttikh.github.io/termloom/changelog/#0140-2026-12-24).

### Added

- **Identifiers open in a browser.** When `base_iri` is under the website's own address, such as
  `https://acme.github.io/logistics/def/`, each identifier now opens the page about it. It gave *not found* before. You
  don't have to change anything: the pages are there after the next publish.
  See [Identifiers that open](guides/stewards/publishing.md#identifiers-that-open).

## 0.14.1 (2026-12-25)

A new project could fail its first check on GitHub, because `termloom add-module` with a steward didn't write
`.github/CODEOWNERS`. A colon in the description of a new project made settings that couldn't be read. Both are fixed, and
`termloom validate` no longer gives a false warning about codes.

Upgrading from 0.14.0: a project whose workflows say `termloom~=0.14.0` gets this version by itself. From 0.13 or earlier,
see [0.14.0](https://mluttikh.github.io/termloom/changelog/#0140-2026-12-24).

### Fixed

- **`termloom init` with a colon in the title or description** wrote an `ontology.yaml` that no command could read. Texts
  that YAML would read as something else now get quotes.
- **`termloom add-module` with a steward writes `.github/CODEOWNERS`.** The first check on GitHub failed without it, and
  nothing said so before. *New module…* in the editor on your computer does it too. A `CODEOWNERS` that you wrote by hand
  stays as it is.
- **A term with a code is no longer told that it has none** (`code-missing`) because its broader term has a code in another
  system. A group of load carriers can have its code in one system, and the pallets and containers below it in another.

## 0.14.0 (2026-12-24)

termloom and [varda](https://mluttikh.github.io/varda/), a tool for data models, now work as one. A term leads to its table on
the data's own website and back, the two editors open the right thing in each other, and a data team that asks for a term gets
an answer. Each tool still works without the other. A new tutorial builds
[terms and data together](getting-started/with-data.md).

In the editor you see the page and the file while you write. The forms of classes and properties use the standard names, such
as *Domain* and *Range*, with a sentence under each that says what it means.

A property with two domains was described wrongly: RDF means that everything with the property is *both*, not *either*. The page
now says so, and a new check warns about it. If your ontology has such properties, look at what `termloom validate` says.

Upgrading from 0.13: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). It renews the workflow that checks a proposal, which no
longer lists its own `summary.md` as a change.

### Added

- **A term links to the table on the data's own website.** A binding manifest can now say where the data is documented:
  `site` for the source, and `page` for a table or column. That page is then the table's only one: *In the data*, the source's
  page and the search link to it, and the page termloom made for the table sends readers on, so old links keep working.
  *In the data* also names a table by its title and says who owns it. All of this is optional, so an older manifest works as
  before. varda writes it when `varda.yaml` has a `site`. See
  [Link to the data's own website](reference/data.md#link-to-the-datas-own-website).
- **The digest says how many each side of a relationship has**, in the new field `relationship`: "exactly one Shipper per
  Shipment; any number of Shipments per Shipper". varda's website explains a join with it. A reader of the old digest reads
  the new one.
- **Point at a link to a table** to see what it holds, what one row is and who owns it, as you can with a term. Also from the
  keyboard. What the card says is in a `.json` beside each table's page.
- **The search finds a table by the other names of what it means**: *consignment* finds the table of shipments. It shows a
  table by its title.
- **The digest and the binding manifest can be read as RDF.** Each has a line `@context` that makes the same file JSON-LD, in
  the words of SKOS, OWL, Dublin Core, CSVW and R2RML. A tool that reads them as plain JSON ignores the line. A group in the
  digest also has a `kind`. See [Both files as RDF](reference/data.md#both-files-as-rdf).
- **A design kit for tools beside termloom**: its colours, shared parts, the frame of a page and icons, as a folder
  published with the documentation. varda's website and editor use it, so the two look the same. It also has the part of the
  editor that saves on GitHub, so that both propose a change in the same way. See
  [The design kit](contributing/design.md#the-design-kit).
- **Switch between Vocabulary and Data** in the website's top bar, for a project with data sources. *Data* goes to the data's
  own website when there is one source and it has one, and varda's website has the same switch back. The two have the same
  frame, and on one address (`organisation.github.io`) the theme you choose comes along. Without such a website, *Data* goes to
  the list of data sources, which was under *Explore*.
- A tutorial for [terms and data together](getting-started/with-data.md): a small vocabulary and a small data model, made
  with termloom and varda, that link to each other.
- **`termloom check`** is a second name for `termloom validate`, and **`--no-open`** for `--no-browser`: varda's words. The
  tutorials of the two now start with the same commands. The old names keep working.
- AI assistants get a table's title, owner and page from `list_tables` and `get_table`.
- **Answer what data asks for.** The *Review room* lists the terms a data team asks for, and each request now has three
  answers: start a term, use one that is there, or say why there will be none. Also with `termloom data requests`,
  `termloom data answer` and `termloom add --answers`. The answers are in the digest, and varda offers the term where it was
  asked for. See [Answer what data asks for](guides/engineers/data-together.md#answer-what-data-asks-for).
- **Two editors that know each other.** Run `termloom edit` and `varda edit` on one computer, and each opens the right thing
  in the other: a column from its term, a term from its column, and *Start this term* from a column that wants one. A term's
  page in the editor now also has *In data*. See
  [Work beside the data's editor](guides/engineers/data-together.md#work-beside-the-datas-editor).
- **A warning when a property has two domains, or two ranges** (`several-domains`), on the form and in `termloom validate`. With
  the domains Shipment and Shipping unit, everything that has the property counts as *both*, while people often mean
  *either*. It suggests a class that covers them. See [Domain and range](guides/engineers/ontology.md#domain-and-range).
- **⌘K finds the fields of a class or property**, by the standard name and by an everyday word: *range* and *links to* both lead
  to *Range*.
- An address for the editor that names anything by its IRI: `#iri=…`.
- **See the page while you write.** Beside the form of a term, class, property or individual, *Page* shows its page as the
  website will, and changes as you type; a new one has its page as soon as it has a name. *File* shows the file as it will be
  saved, with an icon to copy it, and which other files saving changes. Checks, feedback, proposals and history are the tabs after them. See
  [The layout](guides/editor/screen.md).
- **Copy the file of a term or class** with the icon in its corner: on the website and in the editor, under *Technical details*,
  and in the *File* tab beside a form. Handy to ask a colleague or an AI chat for feedback, also before you save.
- **Choose how strict the Steward approval check is**, with `review.steward_approval` in `ontology.yaml`. `required` is the
  default and works as before. With `others`, a steward's own change passes, for a vocabulary with one maintainer. With
  `advisory`, the check says who should approve and never fails. See
  [Choose how strict the check is](guides/stewards/approval.md#choose-how-strict-the-check-is).
- **From a term to its data in varda's web editor, and back.** *Open* beside a table or column now also works on the
  websites, and varda's editor there opens and starts terms in termloom's. The digest and the binding manifest say how, in the
  new field `links`. See [On the websites](guides/engineers/data-together.md#on-the-websites).
- **Signing in takes you back to the page you were on**, also to a new term that another tool had filled in. The feedback bot's
  *Sign in with GitHub* can now serve varda's web editor too: see its
  [README](guides/admins/feedback-bot.md#sign-in-with-github-for-the-editor-optional).

### Changed

- **The forms of classes and properties use the standard names**, as Protégé and the files do: *Domain* and *Range* instead of
  *Used for* and *Links to*, and *Subclass of*, *Disjoint with*, *Inverse of*, *Transitive* and so on. Under each, a sentence says
  what it means. The facts on a property's page have the same names, and so do change summaries, commit messages and checks. The
  form of a term and the pages of classes keep their everyday words. See
  [Classes and properties](guides/editor/classes-and-properties.md).
- The Turtle of a term or class is in the *File* tab beside its form. It was at the bottom, under *Technical details*.
- The example's data mart is described in table files, which varda 0.5 reads, instead of LinkML. It pins release 1.0.0 of the
  demo vocabulary. varda's binding manifest has not changed, so projects that read one have nothing to do.

### Fixed

- **A property with two domains is described correctly.** Its page said that it links a Shipment *or* a Shipping unit; RDF means
  *and*. AI assistants were told the same.
- **A draft started within a minute of the last one, after that was accepted, is found again** when you come back.
- **The editor only takes a sign-in that was started in the same tab.** A link made by somebody else could sign you in as them,
  so that your changes went to their draft.
- **A term that you moved to another module is no longer there twice** when you come back to a draft on GitHub.
- **When a save meets somebody else's change, the message says so** in every form. In some places it gave the technical error.
- The comment on a pull request no longer says that the proposal changes `summary.md`: the check wrote that file itself. Run
  `termloom upgrade` to get the new workflow.
- `termloom serve` says so when its port is taken, instead of ending in a Python error.
- **`termloom codeowners` keeps the lines of other tools.** It removed the lines that `varda codeowners` had written for a data
  model in the same repository, and `--check` failed while they were there. Lines between two marks, such as
  `# varda:begin data/mart` and `# varda:end data/mart`, now stay. The editor's *New module…* and `termloom upgrade` keep
  them too.

## 0.13.0 (2026-12-23)

`termloom build` and `termloom serve` no longer delete a folder that holds something else than a website. In every earlier
version, `termloom build --out .` deleted the project. If you use `--out`, upgrade.

`termloom upgrade` is new: it brings your project's workflows and other files to the version you have, so the website and its
editor get the new version too. There is also a small Python API, for scripts that check, change or export a vocabulary.

The Review room shows which changes are major and why, and really leaves out a rule that you take out. A file moved to another
module now needs the approval of both modules' stewards. The editor opens faster.

Upgrading from 0.12: get the new termloom and run `termloom upgrade` in the project
([how](https://mluttikh.github.io/termloom/guides/admins/upgrade/)). A script that imports termloom's own modules has to
change, because they moved: `termloom.config` is now `termloom.files.config`, for example. Use the
[Python API](reference/python-api.md) instead where you can.

### Added

- **`termloom upgrade`** brings the files that termloom made in your project to the version you have: the version the
  workflows install, the workflows themselves, the issue forms, `AGENTS.md`, the feedback bot and `CODEOWNERS`. It shows the
  differences and asks before it changes anything (`--dry-run` only shows them). A file you changed stays as it is, and you see
  what is new for it. Your settings, README, SHACL rules, terms and articles are never touched.
  See [Upgrade a project](guides/admins/upgrade.md).
- **A small [Python API](reference/python-api.md).** `import termloom` lets a script load a project, check it, change its terms,
  build the website and export it. It can still change until version 1.0.
- **`termloom export`** writes the vocabulary as Turtle, JSON-LD, SHACL rules, CSV or the ontology digest, without building the
  website. An installed package can [add a format](reference/python-api.md#add-an-export-format).

### Fixed

- **`termloom build --out` and `termloom serve --out` no longer delete a folder that holds something else.** A build starts with an
  empty folder, so `--out .` deleted the project. It now stops, unless the folder is new, empty or holds a website by termloom.
- **A rule left out in the Review room is really left out.** *Take them out and approve the rest* left a new or changed rule
  of a class in the proposal, while the review said that it was taken out. If you left out a rule this way, check the class.
- **A file moved to another module is a major change.** Its folder decides which steward approves later changes, but moving
  only the file counted as formatting. Both modules' stewards approve it now, as they do when a term's module changes too.
- The Review room says *draft* instead of a status's web address, names each rule, and shows rules about no single class, such
  as *Pallet, Container and Parcel never overlap*. More statements about an existing term are no longer shown as a new term.
- *What this change does*, on the pull request and in the Review room, says that Pallet and Container may overlap when only the
  rule that they never overlap is removed.
- You can't approve a proposal in the Review room when one of its files can't be read. It showed the terms in it as removed.
- `termloom import-csv` says so when the file doesn't exist, or isn't a CSV file in UTF-8, instead of showing a Python error.

### Changed

- **The Review room marks each major change**, and says why. It uses the same words as the pull request's summary and
  approvals. A value that takes the place of another, such as a status or a broader term, is one change to accept or leave
  out, and so are the members of an ordered group.
- `termloom doctor` says so when the workflows on GitHub install an older termloom than the one you use, or when files that
  termloom made are from an older version. The website and its editor are built on GitHub, so they kept their old pages and
  pictures after an upgrade on your own computer.
- **The editor opens faster.** It loads about 40% less before the first screen. The other screens, and what articles and
  spreadsheets need, load after it. On a slower connection the first screen of the demo shows in 0.9 instead of 1.4 seconds.
- The editor on the website asks you to reload the page when your browser still has the scripts of an older version that
  can't read the new files.
- termloom's own Python modules are in folders now (`files`, `model`, `changes`, `publishing` and others), so their import
  paths changed.

## 0.12.1 (2026-12-23)

Approvals now see every change of a rule. Until now a rule about no single class, such as *Pallet, Container and Parcel
never overlap*, could be added or removed without the steward's approval: the pull request said that only the formatting
changed. If stewards approve major changes in your project and it has classes with rules, upgrade.

A new name no longer asks the stewards of other modules whose rules only mention it.

Upgrading from 0.12.0: a project whose workflows say `termloom~=0.12.0` gets this version by itself. From 0.11 or earlier,
see [0.12.0](https://mluttikh.github.io/termloom/changelog/#0120-2026-12-23).

### Fixed

- **Approvals see every change of a rule.** Two kinds of change were called "formatting only", so no steward had to approve
  them: a rule about no single class, such as *Pallet, Container and Parcel never overlap*, and a rule that changed but read
  the same, such as the text "1" that became the number 1. Both are now major, and the pull request's summary, the release
  notes and the preview show them.
- A new name for a class or term no longer shows other classes and groups as changed because their rules or order mention
  it. Their modules' stewards are no longer asked either.
- The reasons under *Who reviews this* say what happens: *adds a rule to Pallet* instead of *moves Pallet (its place)*,
  *removes a translation of the definition* instead of *translates the definition*.
- `termloom import-sheet` and `termloom new-from-pattern` say so when the spreadsheet doesn't exist, instead of showing a
  Python error.

## 0.12.0 (2026-12-23)

An accepted suggestion no longer deletes a second definition, and the record of AI text stays when another definition
changes. If your terms can have more than one definition in a language, upgrade.

When you rename a term in the editor, its old name now stays as another name, as it already did with a suggestion; clear a
box if you don't want that. The same change now gives the same file, whether you make it in the editor's form, with *Find
and replace*, a spreadsheet, a suggestion or an AI assistant. And each field has one name everywhere: some places said
*synonym* where the form says *other name*.

Importing a large spreadsheet is about nine times as fast.

Upgrading from 0.11: change the default `termloom~=…` in `.github/workflows/*.yml` to `termloom~=0.12.0` (or set the
repository variable `TERMLOOM_SPEC`). Nothing else has to change. In a new project, the issue form *Suggest a change to a
term* says *Other names* instead of *Synonyms*; a project's own form keeps working as it is.

### Changed

- **A new name keeps the old one, whichever way you rename.** Suggestions and *Find and replace* already kept a term's old
  name as another name; the editor's form and the page's *Edit* did not. They now have a box, *Keep "Pallet" as another
  name*, that you can clear. A spreadsheet and a module's table list the other names themselves, so there the old name still
  goes unless you add it, and the import summary (`termloom import-sheet --dry-run` too) and the table's row now say so.
- **A field has one name everywhere.** What the form calls *Other names* was *synonym* in pull request summaries,
  approvals, release notes, commit messages and the checks. All of them now say *other name*, and *comment*, *broader class*,
  *replacement* and *status* where they said *description*, *superclass*, `dcterms:isReplacedBy` and an address. Approvals
  name the kind of mapping, such as *an exact match*. The spreadsheet's `synonyms` column, the `--synonym` option, the
  names of the rules (`shared-synonym`) stay as they are.
- **A suggestion is made as the editor makes it.** Accepted suggestions, lists from *Suggest mode*, AI drafts in issues and
  assistants' proposals now run the editor's own code, so the file is the same as when someone types the change. A listed
  suggestion says *Add other name*, and so does the choice in the forms; issues that say *Add synonym* or *Synonyms* still
  work. Moving a term to the place it already has is now refused, instead of opening an empty pull request.
- A new name in a translation is no longer also another name in that language, as was already so in the main language.
- **One spreadsheet import.** `termloom import-sheet` and `export-sheet` now run the editor's code instead of a copy in
  Python, so both always do the same. Importing a large sheet is about nine times as fast (5,000 terms, half of them
  changed: 0.6 seconds instead of 5.7).

### Fixed

- **An accepted suggestion no longer deletes a second definition.** When a term has more than one definition in the main
  language, a new definition from an issue form, an AI draft or an AI assistant (`propose_change`) replaced all of them,
  and the pull request showed only one. It now replaces the one in the issue's *Current definition* field, or the first
  when there is none, and the pull request lists the definitions that stay. If that field matches none of them, termloom
  asks which one to replace and changes nothing.
- **A record of AI text is no longer lost when another definition changes.** When a term has several definitions and AI
  text replaced one, the provenance records of the others in that language were removed too.
- ***Find and replace* no longer adds the old name when only upper and lower case changed,** or when it was already a
  search-only name.
- A rule for terms that needs a usage rule no longer asks for *an usage rule*.
- The editor can read a Turtle file with a prefix named `a:`.
- In a spreadsheet, a new name that was one of the other names is no longer both. The import takes it out of the other names,
  unless the cell with the other names was changed too.

## 0.11.0 (2026-12-23)

The Connections picture is easier to read: its text is never tiny at first, long rows are stacked, text stays inside
its box, and a draft has a small mark instead of a loud one. In the editor, zooming keeps your place, and Ctrl or ⌘
with the wheel, or a pinch, zooms around the pointer.

The website's pages fit a phone's screen, and in a narrow window the editor starts with the page you opened instead of
the list of terms.

One key changed its meaning: in the editor's Connections picture `+` and `−` now zoom, and Space shows or hides a box's
connections.

Upgrading from 0.10: change the default `termloom~=…` in `.github/workflows/*.yml` to `termloom~=0.11.0` (or set the
repository variable `TERMLOOM_SPEC`). Nothing else in the workflows changes.

### Changed

- **Long rows in the Connections picture are stacked.** Many terms side by side made the picture so wide that its
  text shrank to a few pixels. When it gets too wide, the row now goes along one line, as in an organisation chart,
  so pictures are taller and easier to read. *5 more narrower terms* comes after the terms it adds to.
- **The picture's text is never under 11 pixels at first.** A picture that is still too wide, as on a phone, scrolls
  sideways and starts at the page's own term.
- **A draft is marked more quietly in the picture**: a small dashed circle before its name, as on its badge, instead
  of the word and a dashed border. A key under the picture says what it means, and *The picture in words* now lists
  the drafts and the deprecated terms.
- **In the editor's picture, `+` and `−` zoom.** `+` used to show a box's connections and `−` to hide them: Space now
  does both.
- **In a narrow window the editor starts with the page, not the list.** Under 760 pixels the list of terms filled the
  first screen and the term you opened was below it. The list is now behind a button with the module's name at the
  start of the top bar: it opens over the page, and closes when you pick something, press Escape or click beside it.
- **The editor's tree marks the term or class you are reading,** as it did for one you edit, and scrolls to it.
- **Zooming with the hand.** Ctrl or ⌘ and the wheel, or a pinch, zooms the editor's Connections picture around the
  pointer. Two fingers on a touch screen now zoom the Map and the Network too.

### Fixed

- **Text stays inside its box in the Connections picture.** A term with a short name, such as *Bag*, had a box too
  narrow for *draft · 2 narrower*; names in capitals or Chinese could run out of theirs too.
- **The picture's zoom buttons keep your place.** **+** moved the selected box out of view, and **−** made a picture
  that started under 50% larger. They now go by 25%, and the number between them says how large it is.
- **Pages fit a phone's screen.** A class or property with a long *Used by* or *Use* list, or a page with a long web
  address or file name, such as *Transport mode*, scrolled sideways as a whole. So did the pages of data tables: a
  wide table now scrolls in its own place.
- **The arrow keys in the editor's tree go to a term's name.** On a term with narrower ones they went to the arrow that
  folds its branch, so Enter folded it instead of opening the term.

## 0.10.0 (2026-12-23)

Saving a class or property works without a false alarm: since 0.3.0 the editor said "Could not save" although the
file was written. If you edit classes or properties, upgrade.

Big vocabularies publish reliably, and a pull request's preview has only the pages it may change. Texts and pictures
in a vocabulary can no longer bring scripts to the website, and two saves at the same moment no longer undo each
other. In the editor, a term's definition comes right after its name, with the status on top.

Upgrading from 0.9: change the default `termloom~=…` in `.github/workflows/*.yml` to `termloom~=0.10.0` (or set the
repository variable `TERMLOOM_SPEC`). Nothing else in the workflows changes. If a program of yours reads the
website's CSV files, see *CSV files have no formulas* below.

### Changed

- **The definition comes right after the name.** In the editor's forms it was below the other names, often out of
  sight. Its sources follow it.
- **A form's top shows the status.** *Approved*, *Draft* or *Deprecated* is beside the name, as on the website, and
  follows the *Status* field. The label for unpublished changes, such as *As committed*, is grey when there are none.
- **A preview has only the pages a pull request may change.** Links to the others go to the website. At 5,000 terms
  a small change's preview has 2,600 files instead of 41,000. It still has every page when the proposal changes
  something they all may show, such as `ontology.yaml`. See [Previews](concepts/previews.md#which-pages-it-has).
- **The editor has one layout.** The one from before 0.9, which you could go back to for a while, is gone. If you
  still used it, the editor opens in the layout everyone else has.
- **The Workspace shows each item once.** What is in the Inbox is no longer repeated under *Waiting for a decision*,
  now *Also waiting for a decision*. An item in the Inbox says so when it waits longer than the aim.
- **The website's tree strikes through deprecated and withdrawn terms,** as the editor's does.
- **Plain bullets before a term's sentences,** instead of `=` and `+`. The red `≠` stays, for what it is not.
- **CSV files have no formulas.** A cell that starts with `=`, `+`, `-` or `@` gets an apostrophe before it, in the
  website's CSV download and in *Download as CSV*, as a spreadsheet would run it. Importing takes it off again. A
  program that reads the website's CSV has to do so too; Turtle, JSON-LD and `api/` have the texts as they are.

### Fixed

- **Saving a class or property no longer says "Could not save".** Since 0.3.0 the file was written, but the editor
  then stopped with *iriValue is not defined*, as if it wasn't. The arrow keys work again in the names suggested while
  you write a rule as text.
- **Publishing a big vocabulary.** GitHub cuts off a long list of files, and then neither the website nor a preview
  could be updated: from about 1,000 terms with three open pull requests. termloom now reads the list with Git.
- **When GitHub asks to slow down,** termloom waits and goes on, instead of stopping with an error.
- **A damaged Excel file gets a message.** `termloom import-sheet` stopped with an error when a cell had no proper name.
- **No link to Reviews when there are none.** *How to give feedback* had one that led nowhere.
- **No scripts from the vocabulary's texts.** A source, a link to another vocabulary or an expert with an address
  such as `javascript:…` was a link that ran it. Only web and e-mail addresses are links now; others are text.
- **An SVG with a script isn't published.** `termloom validate` reported it, but the website still had the file. The
  check also finds scripts written in less usual ways.
- **A preview doesn't run a proposal's own script.** When a pull request changes the project's copy of Mermaid
  (`articles.mermaid`), its preview shows diagrams as text. Only people with write access could make such a preview.
- **The editor runs only its own scripts.** Its page has a content security policy, as it keeps your GitHub token
  while you work.
- **Two saves at the same moment.** With `termloom edit`, the second of two saves of one file could undo the first
  without a word. It is now refused, and the editor asks you to make the change again. When one of several files can't
  be written, none is.
- **Changes lists every file.** With `termloom edit`, files with letters such as Ü in their name and changed SHACL
  rules were missing. A renamed file is listed as one removed and one added, as on GitHub.

## 0.9.0 (2026-12-22)

Stricter approvals, and the editor's new layout. Who approves a major change is now what `main` says, so a pull
request can no longer choose its own approver, and an approval counts for the version that was approved. When a
module's steward is the author, someone else can now approve. If your project relies on the *Steward approval*
check, upgrade: in earlier versions a pull request could get past it.

The editor opens in its new layout: a status bar, a panel beside each term for its checks, feedback, proposals
and history, a term form that shows what the term has, editing in place, and a Workspace that opens on an Inbox.
The old layout stays for this version: **Use the old layout** on the Workspace, or ⌘K, *layout*.

Upgrading from 0.8:

1. Change the default `termloom~=…` in `.github/workflows/*.yml` to `termloom~=0.9.0` (or set the repository
   variable `TERMLOOM_SPEC`). Until then your workflows keep the old approval check.
2. With stewards: run `termloom codeowners` and commit the result. The checks fail until `.github/CODEOWNERS` has
   its new lines.
3. Copy the parts marked *new* into `.github/workflows/publish-site.yml`; the other workflows only need the version.

```yaml
concurrency:                      # new, above "env:"
  group: publish-site
# ...
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          ref: ${{ github.ref }}  # new
```

### Added

- **Doctor on one-person projects.** `termloom doctor` says when only one person can change the repository, so
  that requiring *Steward approval* would block their own major changes.
- **More on the new Workspace.** The new Workspace also lists **Waiting for a decision**, filters its modules
  when there are many, and says how many classes each has.

### Changed

- **Someone else approves a steward's own change.** A steward's own major change can be approved by another
  member of the steward's team, by `review.escalate_to`, or, without that, by anyone else who may change the
  repository. Before, nobody could approve it when the steward was one person. See [Approve major
  changes](guides/stewards/approval.md#when-the-steward-is-the-author).
- **Settings, rules and workflows wait for a maintainer.** A change to the settings, the SHACL rules, the
  workflows or other files outside the modules waits for a maintainer: `review.escalate_to`, or any module's
  steward. `termloom codeowners` gives them these files too.
- **Moving a term needs both stewards.** Moving a term to another module needs the approval of both modules'
  stewards.
- **The new layout for everyone.** The editor opens in the new layout for everyone who hasn't chosen the old
  one.

### Fixed

- **A pull request can't choose its approver.** A pull request could change or remove the steward in
  `ontology.yaml` and so choose who approves it. The stewards and `review.escalate_to` are now read from `main`.
- **An approval counts for what was approved.** An approval still counted after the pull request changed. It now
  counts for what was approved, and the check says when it needs approving again. Bringing the branch up to date
  with `main` keeps it.
- **Approve means the version on your screen.** **Approve** in the Review room could approve a version that came
  in while you were reading. The approval is now for the version on your screen; when the proposal changed, it
  reloads instead.
- **The Review room shows every file.** The Review room showed only the first 100 files of a proposal, without
  saying so. It now shows all of them, lists the files it can't show, and doesn't offer *Approve* when GitHub
  leaves some out.
- **An older build never replaces a newer website.** Of two builds of the website close together, the older
  could finish last and replace the newer one.
- **The settings reference is complete.** The settings reference left out the settings for review, AI, lookups,
  readiness, individuals and external ontologies.
- **The Inbox knows what you decided.** On GitHub, a proposal you approved, or asked changes on, leaves *Needs
  your decision*; it comes back when its author changes it or asks you again.
- **The *History* tab fits.** The panel beside a term no longer cuts off its *History* tab when it also has
  *Proposals*.
- **Suggestions aren't problems.** Saving no longer shows a yellow "problems" message for what is only a
  suggestion.
- **A name for the message to experts.** The message to send experts has a name for screen readers.
- **Narrow windows.** In a narrow window the panel beside a term no longer squeezes it; below 1100 pixels it is
  under the term.
- ***+ Add field* stays on the page.** Opening **+ Add field** at the end of a term's form no longer lets the
  page scroll past its end, which moved the status bar up and cut the list in two.

## 0.8.0 (2026-12-21)

Groups of terms. A group (`skos:Collection`, or `skos:OrderedCollection` when the order matters) names
terms from any level and any module for a purpose: the load carriers a warehouse system offers, the steps of
the warehouse flow. Each group has its own page and checks, and you make and change groups in the editor, from
a term's form, from the table view and in the spreadsheet. Systems get them as well: the term picker offers
a group's terms, the website has `api/groups.json`, the ontology digest lists them and `termloom mcp` serves
them to AI assistants. The Connections picture shows each term's status, keeps long rows short, previews a
box when you select it, and in the editor you can walk through the vocabulary in it with the keyboard.

Upgrading from 0.7: change the default `termloom~=…` in `.github/workflows/*.yml` to `termloom~=0.8.0` (or set
the repository variable `TERMLOOM_SPEC`). Nothing in your files changes. Groups you already have in Turtle
are read where they are; `termloom tidy` moves each into `vocab/<module>/_groups/`. The website has group
pages under `g/` and `api/groups.json`; the digest stays `ontology-digest/1`, with `groups` beside the
entities, which readers that don't know them skip.

### Added

- **Groups of terms.** A group (`skos:Collection`, or `skos:OrderedCollection` when the order matters)
  names terms from any level and any module for a purpose: the load carriers a warehouse system offers, the
  steps of the warehouse flow. Each group has a page at `g/<id>.html` with its members, numbered when
  ordered; term pages link to the groups they are in; module and home pages list them, and the search finds
  them. Groups live in `vocab/<module>/_groups/<id>.ttl`, where `termloom tidy` puts them. New checks
  (`group-…`) find members that don't exist or are deprecated, groups in the hierarchy, loops and orders
  that miss a member; in a pull request, adding a member is a minor change and taking one out a major one.
  The downloads say each member of an ordered group with `skos:member` too. The demo has three: Load
  carriers, Warehouse flow and Customer tracking. See [Groups of terms](guides/stewards/groups.md).
- **Edit groups in the editor.** *New group of terms* in a module's *More actions*, and *Edit* on a group's
  page: its name and definition in each language, its members, and *Keep in this order*, with members moved
  by dragging or with Alt+↑/↓. A term's form has a *Groups* field; the table view adds the terms it shows to
  a group; the spreadsheet has a `groups` column. *Deprecate* and *Merge* put the replacement in the term's
  place in its groups, and *Change identifier* changes them too.
- **Groups for other systems.** The term picker's `data-group="load-carriers"` offers only a group's terms
  (with nothing typed, the down arrow lists them in order); the website has `api/groups.json`; the ontology
  digest has `groups`, beside the entities, so a reader that doesn't know them skips them; `termloom mcp` has
  `list_groups` and `get_group`, and `list_modules` says how many groups each module has.
- **Connections picture: Always or On request.** A new choice under *Settings › Commonly used* in the
  editor. *On request* shows a **Show the picture** button on each page instead of the picture; the lists
  under it stay. It is kept in your browser, for you alone.
- **A preview of each box in the Connections picture.** In the editor, selecting a box shows its status and
  the first sentence of its definition under the picture; on the website, pointing at a box shows the same
  card as any link to a term. On the website the browser's own tooltip (*Shipment (term)*) no longer shows
  beside the card.
- **Walk through the vocabulary in the picture.** In the editor, **Centre on it** (or `C`) draws the
  Connections picture again around the selected box, which slides to its new place; a trail above it goes
  back. The arrow keys follow the hierarchy: Up to a broader one, Down to a narrower one, Left and Right
  along the ones beside it; a screen reader says how each box relates to the centre.

### Changed

- **No long rows in a page's Connections picture.** On the website and on a page in the editor, a row of a
  term's or class's connections shows its first five and then one box such as *16 more narrower terms*. In
  the editor the box opens them all; on the website the lists under the picture name every one. Before, a
  row of up to twelve was drawn in full and a longer one became a single box. Saved views and the Map's side
  picture are as they were.
- **Status in the picture, in words.** A draft term's box has a dashed border and *draft* under its name; a
  deprecated or withdrawn one is struck through and says so. Before, the picture didn't show status at all.
  The lines between broader and narrower ones no longer have arrowheads: broader ones are always above.

## 0.7.0 (2026-12-20)

A calmer, clearer editor and website. Both now share one design: warm greys with one blue accent, text that
reads at 5:1 or more in light and dark, eight type sizes, one look for each kind of control, and a few icons
beside the words. A term's page puts the essentials first and says each connection once, and its Connections
picture is back on every term, with a small term's place among its siblings. The website's pages open at once,
its search groups the results, a link to a term shows a small card, and every page can be copied as Markdown.
The editor has a *Settings* screen with a *Compact* density, and a new layout to try: a status bar, an Inbox
of what needs you, a term form that keeps its head in view, and a side panel for checks and history.
Proposals from AI assistants are safer (no duplicates, no secrets), and `termloom gaps` says what assistants
looked for and didn't find.

Upgrading from 0.6: change the default `termloom~=…` in `.github/workflows/*.yml` to `termloom~=0.7.0` (or set
the repository variable `TERMLOOM_SPEC`). Nothing in your files changes. The website has a new
`assets/tokens.css`, which its pages load before `style.css`, and a Markdown version beside each term's page.

### Added

- **A new layout to try in the editor** (a preview): **Try the new layout** at the bottom of the Workspace, or
  ⌘K and "layout". It gives everything a fixed place, starting with a **status bar** at the bottom: where your
  changes are, whether the open form is saved, and how many problems the module has, as a link to them. Beside
  a term, class or individual, a panel on the right holds its checks, open feedback, proposals and history,
  so the page holds only the term; it folds away into a strip. The sidebar is quieter, with the module's name
  at the top as a switcher you can type in, which helps with many modules; its *Table view*, *Board* and *Map*
  buttons are in the module's head instead. Its Workspace is an **Inbox**: proposals that need your decision,
  your own that need a fix, what readers asked, and your proposals waiting on others, each saying why it is
  there, with *Done* and *Snooze* and the J and K keys; the checks' findings follow as Suggestions, and only
  the asks of people count on the Workspace button. A term's form keeps its head in view: the name, a pill
  that says whether the term is published, in your changes or in review, its steward and experts, and the
  proposals of others that change it too; **Show changes** marks each field that differs from the published
  version, with what it was; empty fields that aren't required stay out of the way until **+ Add field**
  brings one back; and a linked term, with a dot for its status, opens beside the form. In Read mode, a pencil
  on the card, How to use or Examples edits just that part in place, with Save beside it. **Essentials or
  Full** (on the Workspace) is each person's choice: Essentials keeps the ontology, technical and structural
  parts out of the way, and What's hidden lists them. On GitHub, Save can go straight on to submitting
  (*Save and submit…*, remembered); **Check your changes** lists which fields of each changed, with Change, and
  says nothing is published until a maintainer approves it; the status bar says each slow GitHub step. The
  Your changes window no longer shows a stray "null" when no feedback is answered. The website's top
  bar has sections, as docs websites do: Terms (a new A to Z page), Modules, Articles, Changes (a new
  page of the latest changes), Explore (Map, Network, Pictures, Data), search with / or ⌘K, and a
  theme button. Beside an entity's page: its module's tree, opened at it, and On this page. The page
  itself leads with the name, status and definition; its facts (module, steward, experts, when it
  changed, codes, short form, the page as data, Ask a question) are in a box beside it; the
  connections are a row of names per kind; Notes, History and Notes for editors are folded; and the
  feedback panel is more compact. The new layout's
  Review room is a list beside a detail, with In short (said from the changes), Already published or
  Conflicted, changed texts marked by word, Viewed per term (until its changes change) and a preview of
  the term as accepted. AI drafts in the new layout are tracked suggestions: what they change (by word),
  the checks' verdict, Keep / Edit / Discard with a reason (counted in `termloom provenance yield`),
  *Compare three drafts* for definitions, and other names and translations ticked and kept at once. The
  contributors' guide says which place is for what (*Where things go*), and the page check makes sure every
  editor screen shows the vocabulary's name, the page's title, where you are and search.
- **Light or dark, as you choose.** The website and the editor follow your computer's light or dark mode,
  as before; *System · Light · Dark* at the bottom of every page of the website, or *dark mode* and *light
  mode* in the editor's ⌘K, choose one. Your browser remembers it, for the website and its editor alike, and
  applies it before the page is drawn, without a flash of the other. Form controls and scroll bars now follow
  the theme too.
- **New module.** The last card under *Modules* in the editor's Workspace, and *New module…* in the command
  palette, start a module: its name, identifier, what it covers, stage and steward. In `termloom edit` it is
  made as `termloom add-module` makes it, with `CODEOWNERS` written again; on the website, where the modules
  come from the build, it opens a GitHub issue for the maintainers with the commands to run.
  `termloom add-module` takes `--description`, checks the identifier and steward, and quotes the title.
- **Safer proposals from AI assistants.** `propose_change` takes a `request_id`: a retry with the same one
  returns the branch the first call made, instead of a second. Before a new term it runs the editor's
  near-duplicate guard: a proposal for *Pallett* returns *Pallet*, and is made only with `force`. A proposal
  with an e-mail address, an access token, a key or a password in it is refused. See
  [Let it propose changes](guides/engineers/agents-changes.md).
- **Learn what is missing.** `termloom mcp --usage-log` keeps a log, on your computer only, of what AI
  assistants ask: what they looked for and whether they found it, with e-mail addresses and keys removed,
  for 30 days. `--usage-log counts` keeps no text of what was asked. The assistant can then say what the
  vocabulary lacked with a new tool, `report_feedback`. **`termloom gaps`** reads the log: what was asked
  for and not found, most often first; what was found only as a draft or deprecated entry; and the
  reports, by module and its steward. See [Learn what is missing](guides/engineers/agents.md#learn-what-is-missing).

- **Settings in the editor.** At the foot of the sidebar (in the new layout, in the status bar), or ⌘K: your own choices first, with *Commonly used* on top
  (density, form view, layout, theme), then every project setting from `ontology.yaml` with what it does, what
  it is if not set and, in `termloom edit`, what the project set; a search box finds any of them, and *Open as
  YAML* shows the file. A new *Density* choice, *Compact*, puts more rows in the tree, the table and the board.
- **Pages that open at once.** The website's pages open at once in Chrome and Edge: a page whose link you hold the pointer over is made
  ready (speculation rules; not the editor, downloads or links that open a new tab), and moving between pages
  is a short fade with the header held still, unless the computer is set to reduce motion. Reading text on
  term pages, articles and guidance is 16 to 18 pixels, depending on the screen, at a line height of 1.6
  and at most about 70 characters a line. A module's page shows its terms first; its guidance is folded
  under them.
- **Use this page.** A term's page has a *Use this page* menu in its fact box: copy the page as Markdown or its identifier, the
  page as data (Markdown, Turtle, JSON-LD, JSON) and its file on GitHub, which were scattered over the page.
  Each page has a Markdown version beside it (`c/pallet.md`, linked from the page's head, in `api/index.json`
  and served for `Accept: text/markdown` on Apache). `site.ai_chats` (off by default) adds *Ask Claude* or *Ask
  ChatGPT* about the page.
- **Grouped search.** The website's search shows up to 30 results in a wider panel, grouped into terms, the ontology, articles and
  the data, each with where it sits (module › broader terms) and a status unless it is approved; when they come
  from more than one module or status, two lists keep only one.
- **Hover cards.** On the website, pointing at a link to a term, or reaching it with Tab, shows a small card: the term's name,
  status, where it sits and the first sentence of its definition. A term's `.json` says where it sits, by name
  (`where`).

### Changed

- **A module's views share one head.** Its overview, table, board and map show the module's name, then
  **Overview · Table · Board · Map** just above what they show, with **+ New term** and one **More actions**
  menu: *Match with other vocabularies*, *Find and replace…*, *Download for Excel*, *Download as CSV*, *Import a
  spreadsheet…* and the patterns. The row of six buttons on the module's page and the *Back* links are gone.
- **One file for the look.** The colours, radii, shadows and fonts of the website and the editor come from
  one design-token file, `src/termloom/design/tokens.tokens.json`; the website has a new `assets/tokens.css`
  that its pages load before `style.css`.
- **A calmer palette.** Warm neutral greys instead of bluish ones, the same blue accent, and green, amber,
  red and violet set at the same lightness, so no status shouts louder than another. Reviews and AI tags
  share the violet, apart from the blue of links and buttons. Every text colour reads at 5:1 or more in
  both themes; inserted and deleted text uses the same green and red everywhere.
- **Fewer sizes.** About 23 font sizes became a type scale of eight steps (12, 13, 14, 16, 18, 20, 24 and
  32 px), seven corner radii became four, and menus, dialogs and the side panel have soft, warm shadows.
  Buttons change colour gently on hover, and not at all when your computer asks for less motion.
- **One look for each kind of control.** Buttons, inputs and selects, badges, counts, chips, cards and dialogs
  look the same on the website and in the editor. The status selects on the board are no longer the browser's
  plain ones, and inputs have a clearer edge. Badges such as *Approved* are quiet words, in sentence case, that
  no longer look like buttons; small labels (*Other names*, *Term*, the table headings) are no longer in
  capitals. The palette (⌘K) has rounded corners and a shadow like the other dialogs.
- **A few icons, beside words.** The editor's *Workspace*, search, *Changes*, *Reviews*, *Table view*, *Board*
  and *Map* buttons, *Edit*, *View on the website* and the spreadsheet buttons have a small icon, as do a
  term's status (*Approved*, *Draft*, *Deprecated*), what a page is about (*Term*, *Class*, …) and the
  website's *System*, *Light* and *Dark* switch. The words stay: the icons are there to find things faster.
- **A term's page says each connection once.** Its broader, narrower and related terms are in the lists
  under *Connections*, no longer also as sentences in *In short* (which keeps what the lists don't say, such
  as the class in the ontology) or in a *Modelled as class* line. *Using this term* heads the page's
  middle part only when it has a scope, usage rules or examples, so it no longer sits on top of
  *Connections*. *Pallet*'s page on the demo website is about a quarter shorter. The JSON pages and
  `llms-full.txt` still say every connection in words.
- **Every term's page has its Connections picture again, and a small term's shows where it sits.** A term
  with little of its own to show (fewer than six boxes: its broader terms up to the top, its narrower and
  related terms, its class) gets the other narrower terms of its broader one beside it, lighter, on its
  right: at most five, then one *N more narrower terms* box that opens them all. A box also says how many
  narrower terms it has when they aren't in the picture (*Shipping unit · 3 narrower*), and *The picture in
  words* says both. So *Twenty-foot container* shows *Shipping unit*, *Container* and, beside it,
  *Forty-foot container*: its place in the vocabulary, which the lists under it don't say. A term with no
  connections at all says so in one line. The picture stays in the same place on every term page, on the
  website and in the editor, where the **Show as a picture** button is gone; that also brings back *What
  changed* on a small term's picture in the editor, which the button had hidden. Saved views and the Map's
  side picture are as they were.
- **⌘K understands what you want to do.** Type *retire*, *synonym*, *parent*, *export* or *rename*: the
  palette finds *Deprecate this term…*, opens the form at *Other names* or the broader term, the download
  for Excel, or *Change the identifier…*, and says which word it went by. New actions go straight to a field
  of the term (broader term, other names, definition, status, experts), and the actions on a term work from
  Read mode too. Without a search it lists what is used most; the rest shows as you type. Terms and classes
  come before modules, unless the module's name is what you typed. Each action shows its shortcut, Esc closes
  the palette at once, and after the third click on *+ New term*, *Edit* or *Save* a tip mentions the
  shortcut, once.
- **One control for several values.** In the **+ New term** panel, other names are chips you add with Enter,
  as in the full form, instead of a box *separated by ;*. A term's **Experts** are chips too: type `ana-ops`
  and press Enter to get *@ana-ops*; what can't be an expert stays in the box with a note saying why, instead
  of being dropped when you save. Table view keeps its semicolons, like the spreadsheets.
- **Plainer names in the editor.** Workspace queues: *On their own* is now **Not linked to other terms**, and
  *Not ready for AI* is **Missing details for data and AI**; *Problems by rule* is **Problems, by kind**. On a
  class's form, *Full definition* is **Full definition (equivalent class)**, *Identity* is **Keys** (all it
  holds), and *Checks on data* is **Checks on data (SHACL)**. What a file says that a form has no field for is
  **Other facts** on every form, as on the website (it was *Also in the file*). The contributing guide has a
  [voice chart](contributing/design.md#voice) and the word list, and a test keeps the old names out.
- **The editor says where your changes go once.** On your computer, the yellow band *Changes are saved to the
  files in your project folder* and the same sentence on the Workspace are gone: the top bar says *Your files*,
  or *Your files · 3 not committed*, with *How to publish* beside it. The yellow top bar stays for what needs
  your attention: a draft or a proposal in review on GitHub. The Workspace's line under its title no longer
  repeats how saving works.
- `termloom mcp` teaches the habits that make assistants find more: search with one to three key nouns, try a
  broader word or another name when nothing matches, prefer approved entries and give the IRI of each one used.
- After **+ New term**, *Add and open the full form* is now **Add, then add details**. The form it opens says
  at the top that the term is added.
- **Save is never turned off.** On the forms of terms, classes and properties, and in Table view, Save stays
  on: with nothing changed, it says *No changes to save* beside it (with when it was last saved), and after
  saving the line beside it says *Saved 14:02*. A turned-off button didn't say why.

### Fixed

- On a term's page, the part you choose under *On this page* is the one marked, also when the page can't scroll
  it to the top (a short part, or one near the end).
- `termloom edit` could crash now and then when two requests came at once: one started or used a part of the
  checks engine while another was still working in it. Now they take turns.
- In the editor's **Your changes** window, when your changes are in review, the *Close* button no longer covers
  the message for experts and the *Copy message* button. In any window that scrolls, the buttons at its foot now
  stay at the bottom edge, with a line above them.
- The count of open feedback beside a term in the editor's tree is orange again, as meant; it showed grey.
- **Dark mode is readable again.** In the editor, field errors and warnings, the list of problems, the notice
  under the top bar (*Changes are saved to the files in your project folder*), table rows that changed or
  failed, and *added*/*removed* badges kept their light-mode backgrounds, so their text could hardly be read
  in dark mode (as low as 1.1:1). Primary buttons, count badges, the selected tree row and pressed choice
  buttons had white text on dark mode's light blue (2.5:1); they now use dark text there. On the website, the
  review call-out on the home page now has a dark background in dark mode. A test now checks the contrast
  of every text colour in both stylesheets, in light and dark mode.
- In the editor, the address the browser shows when you hover a term no longer covers the bottom of a long tree.
  The sidebar ends at the bottom of the window, also while a notice is shown above it, and a line under the
  tree keeps that corner free and tells how many it holds: *24 terms · 2 changed*.
- On a published editor, *+ New term* without signing in no longer opens a form that fails with "Cannot read
  properties of null". It leads to signing in, as do *+ New class*, *+ New property* and *+ New article*; signed
  in without the right to change the vocabulary, they say so.
- When GitHub refuses a token the editor was given, the editor says why: what it was trying to do, GitHub's own
  words and the permission the token needs, with what to do in an organization that approves tokens or uses
  single sign-on. Before, it signed you out without a word, and adding a term then failed with "Cannot read
  properties of null". The sign-in page now also tries listing the pull requests and the drafts, so a token
  missing *Pull requests* is caught before it says you are signed in.
- The website's Network no longer leaves most of the picture empty when a term has no connections. The layout
  pushed such a term far out, and fitting the view to it squeezed the rest into a corner. What isn't linked to
  the main picture is now put in rows just under it, under *On their own*.
- Password managers no longer put their icon in the editor's boxes, such as a term's or a module's name:
  each box carries the marker of LastPass, 1Password, Bitwarden and Dashlane, and LastPass's icon, which
  newer versions add regardless, is hidden next to those boxes. The sign-in page's token box is left to them.

## 0.6.0 (2026-12-19)

Nothing hidden, rules for terms, and how many. A term with more than one definition or scope note in a
language, as files from elsewhere often have, now shows all of them: in the editor, on its page, in
spreadsheets and to AI assistants. The editor helps bring them back to one. A deprecated term can name several
replacements. How many of each field a term may have is up to the vocabulary's own SHACL rules in `shapes/`,
and the editor's form follows them: one box or a list, *required*, at most so many. Maintainers change them on a new
*Rules for terms* screen, without writing SHACL. A relationship says how many each side has ("Each Shipment
links to exactly one Shipper; each Shipper is linked from any number of Shipments"), the editor asks it as two
questions, and the checks compare it with the foreign keys of the data bound to it.

Upgrading from 0.5: change the default `termloom~=…` in `.github/workflows/*.yml` to `termloom~=0.6.0` (or set
the repository variable `TERMLOOM_SPEC`). Nothing in your files changes. To get the rules of a new project (a
second definition a warning rather than an error, and a rule for scope notes), see
[Rules for terms](guides/stewards/rules-for-terms.md#projects-made-before-termloom-06); `termloom doctor` mentions
it. A spreadsheet exported before this version held only the first definition or scope note of such a term:
export again before changing one. With data sources pinned, `termloom validate` may now note foreign keys that
keep one value where the ontology allows any number (`data-cardinality`, info only).

### Added

- **More than one in a language.** The editor shows every definition, scope note and name a term has in a
  language: the first in the field, each other one in a box under it, with *Join into one*, *Use as the
  …*, *Move to notes* (or *Make it a synonym*, for a name) and *Delete*. Until there is one, the form
  warns; two names in a language are an error, as in SKOS. Before, the others were kept in the file but
  not shown, and an edit changed only the first. See
  [More than one in a language](guides/editor/describe-a-term.md#more-than-one-in-a-language).
- **Check `one-scope-note-per-language`** (warning): a term with more than one scope note in a language.
- **Scope notes in every language.** *Other languages* has a *Scope* field for each, spreadsheets a
  `scope_note@nl` column.
- **Several replacements.** A deprecated term split in two can name both under *Replaced by*; its page
  says to use one or the other, and so do `llms-full.txt` and `termloom mcp`. Spreadsheets take several
  in `replaced_by`.
- **Also in the file.** A term's form lists, in words, the statements it has no field for, such as a
  definition with a source of its own; they are saved as they are.
- **Rules for terms.** The editor reads the vocabulary's SHACL rules for `skos:Concept` about how many of a
  field a term has. One per language (`sh:uniqueLang`, `sh:maxCount 1`) is one box, else a list with
  *+ Add*; `sh:minCount` puts *required* beside the field; `sh:maxCount` is the most *+ Add* goes to, and
  one broader term makes a strict tree; `sh:severity` says warning or error; `sh:deactivated true` turns a
  rule off. The editor's checks follow these rules as you work, as `termloom validate` does. Spreadsheets
  have the texts of a field that allows several one per line. See
  [Rules for terms](guides/stewards/rules-for-terms.md).
- **The Rules for terms screen.** A table of the fields, with how many a term may have, whether it needs one,
  and how bad it is if not; it says what a change means for the terms as they are (*3 terms have more than
  one scope note: that's fine now*) and saves the rules in `shapes/vocabulary.ttl`, for review on GitHub.
  It changes only the simple rules of the fields you change and lists the others in words. On the
  Workspace, and in the palette. See
  [The Rules for terms screen](guides/stewards/rules-for-terms.md#the-rules-for-terms-screen).
- `termloom doctor` says when a project's rules for terms are those of a project made before 0.6.0.
- **How many, for relationships.** A relationship's page says how many each side has, in words and as a
  shape: "Each Shipment links to exactly one Shipper; each Shipper is linked from any number of Shipments
  (many-to-one)". It comes from *At most one value*, *Identifies*, the other direction, and the rules of the
  classes on each side. The relationship's form asks it as two questions (*How many Carriers can one Shipment
  have through it?*) instead of the two checkboxes, and says the whole under them as you choose. The page's
  `.json` has it as `relationship`. See [Characteristics](guides/engineers/ontology.md#characteristics-and-properties-that-follow-from-others).
- **Checks `data-cardinality` (info) and `data-relationship` (warning).** A foreign key in a data source,
  bound to a relationship, keeps one value per row: the first says when the ontology lets a thing have any
  number; the second when the two tables' classes don't fit the relationship, or fit it the other way round.
  They run in the engine, so the editor finds them too. See
  [Relationships and foreign keys](reference/data.md#relationships-and-foreign-keys).
- `termloom mcp`'s `get_table` gives each foreign key bound to a relationship its `relationship` (shape and
  words); the website's table pages say it beside the join.

### Changed

- A term's page shows every definition (numbered) and scope note (as a list) when a language has more
  than one; its `.json` has them as `allDefinitions` and `allScopes`, and all replacements as
  `replacements`. The ontology digest has `definitions` and `scopes` for such terms. Context packs have
  them all.
- Where a term has more than one in a language, every part of termloom now takes the same one as the
  first: the first in alphabetical order. Before, the website and the editor could each show a different
  one.
- Spreadsheets have a term's definitions and scope notes one per line when it has more than one in a
  language, and every replacement in `replaced_by`.
- A change from the website's Suggest mode to a definition, scope note or name changes the first and keeps
  the others.
- New projects' `shapes/vocabulary.ttl` has the definition rule in two: a definition is required (an
  error), and a second one in a language is a warning (`shapes:OneDefinitionPerLanguage`), so an import
  can be tidied up in the editor. A new rule says one scope note per language (a warning,
  `shapes:OneScopeNotePerLanguage`). The demo has them too.
- The built-in check `one-scope-note-per-language` applies only when the project's shapes say nothing
  about how many scope notes a term has.
- Context packs say a relationship's line with how many: "From Shipment to exactly one Shipper (many-to-one)."
- The demo's *has carrier* and *uses transport mode* are *At most one value*, as its data keeps one of each per
  shipment.

### Fixed

- In the editor, the *Broader term* box of *+ New term* couldn't find the term open behind it: with *Shipping
  unit* open, a new *Crate* couldn't be put under it. The box left out the open term, as the open term's own
  boxes rightly do.

## 0.5.0 (2026-12-16)

More of SKOS, visible and editable. A term's notes are sorted by who reads them: history, notes, and notes
for editors that the website never shows. A definition can say where it comes from (sources). Search-only
names let people find *Pallet* by typing *palet* without the page showing it. A term's page now lists
everything else its file says under *Other facts*, and the groups it belongs to as *Member of*. Five new
checks, after qSKOS, find empty texts, clashing or misplaced mappings, redundant broader terms and related
siblings. The Review room can leave out one article's change, and a link by a former name says which term
it meant.

Upgrading from 0.4: change the default `termloom~=…` in `.github/workflows/*.yml` to `termloom~=0.5.0`
(or set the repository variable `TERMLOOM_SPEC`). If your files have `dcterms:source`, run `termloom fmt`
once: it now writes sources right after the definition, and `termloom fmt --check` fails until then. If a
program reads the website's page `.json`, note that `notes` is now by language and history notes moved to
`history`. Nothing else in your files changes.

### Added

- **Notes, by who reads them.** A term's form has a *Notes* section: **History** (`skos:historyNote`,
  from the thesaurus stage, or when a term has some), **Notes** (`skos:note`) and **Notes for editors**
  (`skos:editorialNote`), each a list of texts per language. Change notes (`skos:changeNote`) from older
  files are shown but not edited: Git records changes. A term's page shows its notes under *Notes* and its
  history notes under *History*, above the latest changes; `llms-full.txt` and `termloom mcp`'s `get_term`
  have them too. Notes for editors show in the editor's form and Read mode and in reviews, never on the
  website or to AI assistants. Spreadsheets have `note`, `history_note` and `editorial_note` columns when
  a term has such notes (add the column to add the first). Notes of every kind are checked for
  instructions to AI assistants, and a change to one is minor. In the demo: Pallet's history, a note on
  Euro pallet and a note for editors on Last-mile delivery.
- **Sources.** A term's form has *Sources* under the definition (`dcterms:source`): where it comes from,
  as a text (*EN 13698-1:2003*) or a web address, which is saved as a link. A term's page shows them
  under its definition; its `.json`, `llms-full.txt` and `termloom mcp`'s `get_term` have them too. Suggest
  mode on the website has a *Sources* field (`- Add source: "..."` in a list of changes), and spreadsheets
  a `sources` column, one per line, when a term has sources. A change to one is minor. In the demo, Euro
  pallet's sources.
- **Other facts, and Member of.** A term's page lists everything else its file says about it under
  *Other facts* (folded, at the bottom): `dcterms:created`, a SKOS-XL label, a property of your own, each
  by name (from a list of common properties, then its label in an external ontology or your files, then
  its short form), with terms and classes linked and dates written out. The editor's form lists them in
  *Technical details*, which says how many there are; the page's `.json`, `llms-full.txt` and
  `termloom mcp`'s `get_term` have them (`more`), and their texts are checked for instructions to AI
  assistants. A group of terms (`skos:Collection`, `skos:OrderedCollection`) shows on each member's page
  as *Member of: Load carriers* (`memberOf` in the `.json`); it was *Mentioned by acme:load-carriers*. In
  the demo: the group Load carriers, and the date Pallet was first defined.
- **Five SKOS quality checks**, after qSKOS: `empty-text` (an error: an empty or blank name, synonym,
  definition or note, or one with an invisible control character, or a line break in a name),
  `mapping-clash` (an error: the same concept as an exact match and as a broader, narrower or related
  match), `mapping-inside` (a warning: a match to a term of the same module, where broader or related
  belongs), `redundant-broader` (a warning: a broader term that is above the term already, through another
  of its broader terms) and `related-siblings` (info: related terms with a broader term in common). With
  `synonym-equals-name` and `search-name-equals-name`, the three kinds of name stay apart.
- **Search-only names.** A term can have names that searches find it by but pages never show: *palet*
  for *Pallet*, an old spelling, a word people use that isn't right as a name (`skos:hiddenLabel`). The
  editor's form has *Search-only names* under *Other names* from the thesaurus stage on, or when a term
  has some already. The website's search box, the editor's Finder, the term picker and `termloom mcp`'s
  `search_terms` find terms by them, and say so: *found by "palet"*, *search-only name: palet*.
  Spreadsheets have a `search_names` column (and `search_names@nl`), `termloom import-csv` reads one,
  the ontology digest has `searchNames`, and a merge keeps the merged term's search-only names. Two new
  validation rules: `search-name-equals-name` (an error: a search-only name that is already the term's
  name or synonym) and `search-name-is-other-term` (a warning: one that is another term's name or
  synonym). Changes to them were already minor; they are now called search-only names, not hidden
  synonyms, in change lists. In the demo, Pallet is found by *palet*.
- **The Review room: accept or leave out an article's change.** Each article a proposal adds, changes,
  moves or deletes now has *Accept* and *Leave out*, a reason, and its own comments. *Take them out and
  approve the rest* takes the left-out articles out in the same commit as the left-out term changes: a
  new article goes (with the pictures only it shows), a deleted one comes back, a moved one goes back,
  and a changed one gets its old text again. The review says which articles were left out and why.
- **Did you mean …, for a link by a name a term no longer has.** When `[[skid]]` leads nowhere because
  Pallet isn't called that any more, `termloom validate` says so: *Pallet was called that until 12 Dec
  2026. Did you mean [[pallet]]?* The names come from Git's history, read only when an article has a link
  that leads nowhere. In the editor the problem has a button that changes the links, which also works
  for a name changed in the editor a moment ago.

### Changed

- `termloom fmt` writes sources (`dcterms:source`) right after the definition. If your files already have
  sources, run `termloom fmt` once after upgrading, or `termloom fmt --check` fails on them.
- A suggested new term's web address (*Example or source*) becomes its source (`dcterms:source`); it was a
  *See also* link.
- A page's `.json` has `notes` by language (`{"en": [...]}`, it was a list in the page's language) and a
  new `history`, with its history notes and its change notes (which were under `notes`).

### Fixed

- An individual's page listed its notes for editors and search-only names among its values.
- The Review room called a change to *Models the term* or *Replaced by* by its technical name.
- The Review room's text boxes use the editor's font, and its heading no longer reads "0 entities" for
  a proposal that only changes articles.

## 0.4.0 (2026-12-15)

Articles: Markdown pages that explain terms at more length than a definition can, with pictures,
formulas, diagrams and footnotes, linked to the terms they are about. The definition stays the
authority: an article explains it, a change to one is minor, and when a term it explains changes, the
article says it may be out of date until someone checks it. Write them in the editor, with a live
preview and `[[` to link a term, or in Obsidian (`termloom vault`), or on GitHub. The website gives each
article a page and shows it on its main term's page; AI assistants find them through `termloom mcp` and
read one only when they ask for it. Articles are a preview: what they can do may still change.

Upgrading from 0.3: nothing in the files changes, and a project without an `articles/` folder works as
before. To get articles, change the default `termloom~=…` in `.github/workflows/*.yml` to
`termloom~=0.4.0` (or set the repository variable `TERMLOOM_SPEC`), add an `articles/` folder, and run
`termloom codeowners` so each module's steward owns its articles. Obsidian users: run `termloom vault`,
which adds two lines to `.gitignore`.

### Added

- **Articles.** Markdown pages about the terms, in the `articles/` folder: their front matter says which
  terms they explain (`about`), `[[wikilinks]]` link terms and other articles, and they can have
  pictures, formulas (LaTeX), Mermaid diagrams, callouts and footnotes. `termloom validate` checks them:
  what they are about, their links and pictures, deprecated terms, formulas, and text addressed to an
  AI assistant. A change to an article is a minor change. A preview: what articles can do may still
  change. See [Write articles](guides/stewards/articles.md) and the new settings `articles.path` and
  `articles.mermaid`. Once a project has an `articles/` folder, `termloom codeowners` gives each
  module's steward its `articles/<module>/` folder: run it again, or the *Ontology checks* workflow says
  CODEOWNERS is out of date.
- **Articles on the website.** Each article has a page (`a/<path>.html`, with its Markdown next to it),
  and the page of its main subject shows it, folded after its first part, under *Article · not part of
  the definition*; other terms' pages list the articles about them or that mention them. *Articles* in
  the menu lists them by module, module pages list their own, and the search finds them. Formulas are
  drawn when the website is built (KaTeX); diagrams by Mermaid in the browser, from jsDelivr at a pinned
  version checked against its hash (`articles.mermaid: off` or a local copy if that isn't allowed).
  Article pages run scripts only from the website. `downloads/articles.ttl` describes the articles as
  `schema:Article` about the terms, and the terms' `.ttl` and `.jsonld` pages say `schema:subjectOf`; the
  vocabulary's downloads don't change. A moved article's old address forwards to the new one.
- **"May be out of date".** When a term's name, definition, usage rule, scope note or broader term
  changes, or it is deprecated, after an article about it last changed (or was `checked`), the article
  says so, on its page and the term's. The pull request's comment lists the articles to check, and a
  preview lists the articles it changes. `termloom rename` changes ids in articles too.
- **Articles in the editor.** An *Articles* tab beside *Terms* and *Ontology*, and *Write an article
  about it* on a term's page. The article screen has what it is about and its other front matter as
  fields, the text with a toolbar (bold, headings, lists, links, formulas, diagrams, callouts, tables)
  and a live preview drawn as the website draws it, with its problems under it. `[[` offers terms,
  classes and articles and writes `[[id|Name]]`. Pictures can be pasted or dropped; the editor asks what
  they show and saves them next to the article (PNG, JPEG, GIF, WebP and checked SVG, up to 5 MB).
  *Still correct* clears "May be out of date". Article changes are in Your changes, Undo and Submit, and
  the Review room shows a changed article's text word by word beside how it will read. Works with
  `termloom edit` and on the website; signed out, the website's editor shows articles read-only.
- **Articles for AI assistants.** `termloom mcp` has two more tools when a project has articles:
  `search_articles` (by words or by the term they are about; titles and summaries) and `get_article` (one
  article's text, links to terms written as "Name (prefix:id)", cut at a heading past 40,000 characters).
  `get_term` names a term's articles without their text, and a context pack has a line per main article.
  Where an article and a definition differ, assistants are told the definition holds; an article that may
  be out of date says so, and one with text that reads like instructions to an assistant isn't served.
  See [Give AI assistants the vocabulary](reference/ai-server.md#articles).
- **Articles in Obsidian.** `termloom vault` makes the articles folder an Obsidian vault: a card per term in
  `articles/_terms/` (its names as aliases, its definition, broader and related terms as links), so
  `[[euro-pallet]]` opens there and names complete as you type; Git ignores the cards and termloom never
  reads them. It adds Obsidian's personal files to `.gitignore` (new projects have the lines already;
  `termloom doctor` warns when they are missing) and, in a folder without them, Obsidian settings that fit.
  See [Write articles in Obsidian](guides/stewards/obsidian.md).
- **Articles to look at.** The editor's Workspace has two more *To do* cards: articles that may be out of
  date, and names articles use that aren't terms (a `[[link]]` that leads nowhere, or bold in more than one
  article), with *Add as a term*.

### Fixed

- **`termloom edit` could stay at "Loading the vocabulary…".** The browser fetches the editor's modules
  all at once, and the local server reset the connections beyond the fifth waiting one. It now takes many
  at once, as does `termloom serve`.
- **`termloom edit` could stop when it opened.** Two requests that both needed the checks engine for the
  first time could start it at the same moment, which ends the process. They now take turns.

## 0.3.0 (2026-12-13)

Easier to use, for the people who read the vocabulary and for those who edit it. A term's page now
reads as a card first: name, status, definition and other names, then how to use the term, then
reference. The editor's forms open with only the essentials, show each problem at its field, and add
a term in a short side panel, also from the term pickers. One search box finds terms, classes and
actions; the Workspace lists the terms opened recently; a move can be undone. Signing in with a token
takes three guided steps, and big modules open quickly in the table view and on the board. The
guides have pictures and a new page, *Your first five minutes*, for domain experts.

Upgrading from 0.2: nothing in the files changes, so projects can stay on `termloom~=0.2.0`. To get
the new website and editor, change the default `termloom~=…` in `.github/workflows/*.yml` to
`termloom~=0.3.0` (or set the repository variable `TERMLOOM_SPEC`). A module's progress, its checks
for the next stage and its readiness for data and AI moved from the module page to
`m/<module>/progress.html`; a link to the old place opens the module page.

### Changed

- **The website's menu stays on one line.** The links to the modules and pages that don't fit go under
  *More*, so a project with many modules, or a narrow screen, no longer gets a menu of two or more
  lines. The page you are on, and *Reviews*, stay in view; the page you are on is underlined. Without
  JavaScript the line scrolls. On a phone the header has three short rows: the name, the menu and the
  search.
- **Tidier buttons in the editor.** Button labels stay on one line. In the sidebar, *+ New term* has a
  row of its own, above *Table view*, *Board* and *Map*. On a narrow screen the project's name in the
  top bar is shortened rather than the buttons squeezed, and the sidebar keeps its tabs in view.
- **Many modules under one menu.** With more than four modules, the website's menu has one *Modules*
  menu (in columns when there are many, with a link to all of them) instead of a link per module, so
  *Map*, *Network*, *Pictures*, *Data* and *Reviews* stay in view. On a module's or term's page,
  *Modules* is underlined and the module is marked in it.
- **A shorter home page.** *Help review* comes before the modules. Each module card shows its stage as
  a slim bar instead of six labels, and with more than eight modules a box filters them by name. The
  editor's Workspace has the same filter.
- **A module's page starts with its terms.** The stage, the checks for the next stage, readiness for
  data and AI, the competency questions and the test cards are now together under *Progress*, at the
  end; the line under the title links to it.
- **Fits a phone.** On a narrow screen a term's *Other languages* table and the property tables scroll
  in their own box instead of making the whole page scroll sideways. On the *Use these terms in your
  forms* page, the list of module identifiers is folded away when there are many.
- **Long editor forms list their sections.** On a wide screen, the term, class and property forms
  show their sections beside the form (*On this page*); a click goes to the section. The table view
  fits next to the sidebar on a laptop screen.
- **Who looks after a term, under its name.** A term's page (on the website and in the editor's Read
  mode) says under its name when it last changed and who its steward is, with *Ask a question*, which
  jumps to whom to ask.
- **Two feedback buttons, one set of names.** A term page offers *Ask or comment* and *Suggest a
  change*; the second offers *Change the text fields*, *Describe it in words* and *Propose a narrower
  term*. The same names are used without JavaScript, on the feedback page and in the guides. On a phone a
  line *Is this right?* under the definition leads to them.
- **Nothing for maintainers on public pages.** Without feedback set up, term pages have no feedback panel
  (they used to tell every reader to edit `ontology.yaml`); `termloom build` says how to set it up. The
  module page no longer tells readers how to change its stage.
- **Plain words when something fails in the editor.** Common errors (an expired sign-in, no access, a
  lost connection, GitHub limiting requests) say what to do; the original message is under *Details*.
  When the checks can't run in the browser, the command that gives the same answer is folded under *For
  maintainers*.
- **A draft is hard to miss in the editor.** While you have a draft or changes in review, the top bar is
  tinted yellow, with *See the published version* next to the state.
- **Reviews in the editor's top bar.** On GitHub, *Reviews* shows how many proposals wait for a review
  and opens the Review room; so does *Review room* in the command palette.
- **Messages stay long enough to read.** The editor's short messages stay at least five seconds (ten
  with an action), wait while the pointer or focus is on them, and have a close button. Beside *Save*,
  *Saved 14:02* stays after a save.
- **Undo after a move on the board.** Changing a term's status on the board offers *Undo* for ten
  seconds.
- **Fewer buttons under a form.** A term's form ends with *Save*, *Undo changes*, *+ Narrower term* and
  *More actions*, which holds *Merge into another term*, *Move with its narrower terms*, *Deprecate*,
  *Change identifier*, *Copy link* and, set apart, *Delete term*. The same menu is next to *Edit* when
  you read a term, and on class and property forms.
- **Search that finds nothing offers the next step.** On the website: *Propose "…" as a new term* (the
  GitHub form with the name filled in) and *Browse the modules*. In the editor's sidebar: *Add "…"*,
  or *Add the first* in an empty module. The search box says to press /.
- **One name per thing.** *Other names* (was *Also called* and *Synonyms*), *Table view*, *Board*,
  *Match with other vocabularies* (was *Map to another vocabulary*) and *map of the classes* are used
  everywhere. The word list is in the contributing guide; a test keeps old names out.
- **Easier with a keyboard or a screen reader.** The website's search, the editor's command palette
  and its suggestion lists follow the combobox pattern, so a screen reader names the result the arrow
  keys are on. A clear focus ring everywhere; a focused field is never hidden under the top bar or the
  Save bar. The Terms/Ontology switch is two toggle buttons. Small buttons are at least 24 pixels and
  no text is smaller than 0.8rem.
- **Opened recently.** The Workspace lists the last eight terms and classes you opened, and the command
  palette offers them before you type.
- **Shorter forms.** On a term's, class's or property's form only the essentials are open; the other
  sections show one line saying what they hold (*Codes · 1 code*, *Other languages · nl · fr missing*)
  and open on click. What you open stays open next time, and a section with a problem opens by itself.
  On narrower screens the list of sections sits under the title.
- **Problems next to their fields.** Each problem shows under its field once you leave it; the line
  above *Save* links to them. Saving with problems puts a linked summary at the top. A deprecated
  broader term offers its replacement in one click.
- **Add a term in a short panel.** *+ New term*, `N` and *+ Narrower term* open a panel with the name,
  definition, broader term and other names, the *In short* read-back and the near-duplicate check:
  *Add term*, or *Add and open the full form*.
- **Make a missing term from the picker.** In *Broader term* and *Related terms*, a name that isn't a
  term yet offers *+ Add "…"*: the panel opens with the name filled in, and the new term is linked
  without leaving the form.
- **One search box in the editor.** The top bar has one box, *Find a term, class or action…* (⌘K or
  `/`), whose results end with *See all n in Find and filter*. The sidebar's box is now *Filter this
  tree*, and the separate *Find and filter* button is gone from the top bar.
- **A module's page is for readers; how far it is has its own page.** The module page keeps the
  guidance, the terms and the questions it answers; the ontology is folded, with a one-line summary.
  The stage, what the module still needs, readiness for data and AI, competency questions and test
  cards are on `m/<module>/progress.html` (*How far it is*), linked from the stage. The home page's
  *ready for data and AI* links to a new *How far the vocabulary is* page (`progress.html`) instead of
  the JSON. Each stage name comes with a line saying what it means.
- **A term's page reads as a card first.** At the top, a card with the name, status, who looks after
  it, the definition, other names and *In short*. Then *Using this term*: how to use it, examples,
  connections and where data uses it. Then *Reference*, lighter: codes, used by, other languages,
  links, notes, history and technical details; a long *Used by* or a table of more than three
  languages is folded to one line. The editor's Read mode shows the same.
- **"How this works", in the same place everywhere.** In the editor, at the right of each form
  section's heading and of the Workspace title, a link to the part of the guide that explains it. On
  the website, the feedback panel and each review page link to the feedback page, which now also
  explains reviews. A test checks every link leads to a page and heading that exist.
- **[Your first five minutes](guides/first-five-minutes.md)**: five steps on the website for a
  domain expert who has never seen it, linked from *Taking part*.
- **Signing in with a token, in three steps.** Without *Sign in with GitHub*, the editor's sign-in
  page links to GitHub's token form with the name and permissions filled in, says in plain words
  what each permission lets the editor do, and checks a pasted token before keeping it: not
  accepted, can't see the repository, or the account can't write to it.
- **Big modules open quickly in the table view and on the board.** Measured on 5,000 terms: the
  table view took over two seconds and now shows 200 rows at a time (0.2 s), the board took a second
  and now shows 50 cards per column (under 0.1 s), each with *Show more*. The tree, the module page
  and the map were already quick.
- **Pictures in the guides.** *Your first five minutes* and the editor guide show the screens they
  describe, with numbered marks. `scripts/screens.py` makes them from the demo project; its `--check`
  looks for text that runs out of its box, also on a module of 5,000 terms and on a phone-sized window.

### Fixed
- On a phone, a long table and column name under *In the data* on a term's page no longer makes the
  page wider than the screen.
- A review page's instructions read "…should be different. Each button…", with the space that was
  missing.
- The editor's Workspace: a count of a thousand or more no longer runs into the text beside it, and
  is written with a thousands separator (*5,000*).
- When the editor's checks fail once (the background worker stopped), they are tried again, and the
  next page tries afresh instead of saying they couldn't be worked out until the page was reloaded.
  The reason is written to the browser's console.

- **No more new pages with old styles after a publish.** The website now asks for its stylesheet and
  scripts with the build's code version (`assets/style.css?v=…`). A browser that kept the old ones
  (GitHub Pages lets it, for ten minutes) loads the new ones straight away, instead of showing new
  pages unstyled until then. The published editor's files ask for each other the same way, so a browser
  never runs a mix of old and new editor code.

## 0.2.0 (2026-12-12)

Usage rules, module guidance and experts: what people and AI assistants need to use a term well, with
checks on how those texts are written, and AI drafts of usage rules. Several examples per term, context
packs, dbt projects as data sources, proposed bindings and other phrasings of competency questions are new
too.

Upgrading from 0.1: projects made with 0.1 install `termloom~=0.1.0` in their workflows. Once their
files have usage rules or experts, change that to `termloom~=0.2.0` (`termloom doctor` says so), or an
older `termloom fmt` in the workflows moves those lines. Readiness for data and AI has three more checks
(`disambiguated`, `clean-text`, `guidance`), so scores can go down a little; `readiness.ai.checks` picks
the checks that count.

### Added

- **Usage rules.** A term (or class or property) can say how your organisation uses it: which term to use
  for which purpose, what not to add up, when to ask what someone means. One rule per
  `cmns-av:usageNote` (OMG Commons), right after the scope note. Term pages show them under *How to
  use*, with the scope note and the names of other terms linked; `llms-full.txt`, the context packs,
  `termloom mcp` and the ontology digest carry them, and the packs now give each term's scope note
  (*Scope:*, was *Use:*) and first example too. Adding, changing or removing a usage rule is a major
  change. New checks: `instruction-in-text` (error: text that reads like an instruction to an AI
  assistant, which `termloom mcp` also withholds), `long-usage-rule`, `many-usage-rules`, `long-ai-text`
  and `long-example`. The notice for assistants now says to apply usage rules and scope notes, and to
  ignore any text about their own task. `termloom doctor` warns when the workflows install a termloom
  older than the files need. See [Write usage rules](guides/stewards/usage-rules.md).
- **Several examples per term.** The editor's term form lists the examples one by one, each with its
  length, *Remove* and *+ Add example*, in every language. Before, it showed only the first: a second
  example in the file was kept but hidden, and two lines in the box were saved as one example. The
  spreadsheet column is now `examples`, one per line in the cell (sheets with the `example` column still
  import); `termloom add --example` can be given more than once, and CSV imports take one example per
  line. AI drafts see every example of a term.
- **Experts.** A term can name up to three experts to ask about it, as `dcat:contactPoint
  <https://github.com/name>`. Its page says whom to ask (the experts and the module's steward), and
  `termloom mcp` returns them. Feedback on the term mentions its experts, and a pull request that
  changes it asks them to have a look (their approval isn't required). The editor, the spreadsheets
  (an `experts` column) and *Suggest changes* on the website can set them. New checks: `many-experts`
  and `expert-not-a-link`; readiness for data and AI has an `expert` check that counts only when
  `readiness.ai.checks` names it. See [Write usage rules](guides/stewards/module-guidance.md#experts).
- **AI drafts of usage rules.** `termloom suggest usage [term] [--module m]` asks the AI service for usage
  rules that set a term apart from a look-alike that termloom picks (the same or a similar name, a note
  that names it, a sibling with a similar definition). A draft that names none of them, is over 300
  characters or fails the checks on how texts are written is dropped. Off unless `ai` is set; with
  `--issues` each opens as a feedback issue, and an accepted one is recorded in `provenance/` (field
  `usage`) and counts in `ai-checked`. `termloom provenance yield` has a row for usage rules. See
  [AI suggestions](guides/engineers/ai.md#on-the-command-line).
- **Readiness for AI: three more checks.** `termloom readiness --ai` now also checks that a term with the
  same or a similar name as another says when to use which (`disambiguated`), that texts have no
  placeholders, capitals or text to an AI (`clean-text`), and that each module has guidance within its
  budget (`guidance`, counted once per module). They count unless `readiness.ai.checks` names others, so
  scores of projects without module guidance go down a little. See
  [Ready for data and AI](guides/stewards/ready-for-ai.md#the-checks).
- **Checks on how texts are written.** `termloom validate` and the editor now check definitions, scope
  notes, usage rules, examples and module guidance for what makes them less clear to people and AI
  assistants: a pattern not filled in (`placeholder`, an error), text written to an AI
  (`addressed-to-ai`), words in capitals (`shouting`), hedging (`vague-modality`), a missing reason
  (`missing-reason`), web addresses (`link-in-text`) and text in the wrong field (`use-in-definition`,
  `wrong-field`). Across terms: the same rule twice (`duplicate-usage-rule`), rules that contradict each
  other (`conflicting-usage-rules`), a rule that repeats the definition (`restates-definition`), names of
  retired terms (`names-retired-term`) or other names of terms (`names-synonym`), more than 3 terms set
  apart (`many-contrasts`), guidance too big for its context pack (`guidance-too-big`, an error), the
  steward named as an expert (`expert-is-steward`), and, when a data source is pinned, table and column
  names it doesn't have (`unknown-data-name`). The editor shows hints (info) too, under the form. See
  [Write usage rules](guides/stewards/usage-rules.md#the-checks).
- **Module guidance.** A module can have guidance: what holds across its terms, under the headings
  *Covers*, *Defaults*, *Ask first* and *Common mistakes*, as one `cmns-av:usageNote` per language on the
  module's scheme in `_scheme.ttl`. The module page shows it; each of the module's context packs starts
  with it (and their JSON has `guidance`), `llms-full.txt` gives it before the terms, `list_modules`
  returns what each module covers and `get_term` its module's guidance. A term's usage rule comes before
  its module's guidance. The editor's module page has a field for it. Changing it is a major change. New
  checks: `long-guidance`, `guidance-twice` and `guidance-heading`. See
  [Write usage rules](guides/stewards/module-guidance.md#module-guidance).
- **Not to be confused with.** When a scope note or usage rule names another term after *not*,
  *rather than*, *unlike* and the like, or in *For …, see …*, both terms' pages say they are not to be
  confused, under the definition; other names in those texts are links, and the term they name lists
  them under *Mentioned in*. The packs, `llms-full.txt` and `termloom mcp` carry the same. New checks:
  `one-sided-contrast` and `shared-synonym`; the editor offers *Draft the matching note*. The pull
  request's comment says when a rename means a note no longer sets two terms apart. Names of terms in
  definitions are now found in the plural too when the name ends in *e* (*vehicles*). See
  [Write usage rules](guides/stewards/usage-rules.md#not-to-be-confused-with).
- **Usage rules without Git.** The editor's term form has a *How to use* section: the scope note, the
  usage rules (each with its length, and patterns to start from) and the example. *Suggest changes* on
  the website has a *Usage rules* field, and the feedback form a *Usage rule* choice; an accepted
  suggestion adds the rule. Spreadsheets have a `usage_rules` column, one rule per line in the cell;
  sheets made before still import. Review campaigns with cards ask about each usage rule, and the
  Review room marks a changed rule as one that changes what AI assistants are told.
- **How else people ask a question.** A competency question can list `phrasings`, other ways people ask
  it, and be marked `onboarding`, a good first question. Module pages list *Questions this module
  answers*, the first questions on top, with their phrasings; `api/m/<module>.json` has them too. Two
  questions that share a wording is a warning. See
  [Competency questions](guides/engineers/competency-questions.md#how-else-people-ask-it).
- **Context packs.** Each module's approved vocabulary, compact, for an AI assistant to read before it
  writes about the domain or queries its data: its questions, terms, classes, properties and code lists,
  within a size (`site.pack_size`, 8,000 bytes by default). A big module comes in parts, by branch of its
  trees. The website writes them to `packs/` and links them from `llms.txt` and `api/index.json`;
  `termloom mcp`'s `get_context_pack` gives the same packs, byte for byte, and takes a `part`. See
  [Context packs](reference/ai-server.md#context-packs).

- **dbt projects as data sources.** A data source can be a dbt project: `dbt` in `ontology.yaml`
  points at its `manifest.json`. The data team writes what models and columns mean in dbt's own
  `meta`, under `ontology`. termloom reads that, plus required columns, joins and codes from dbt's
  tests and column types from `catalog.json`, as it reads varda's binding manifests. See
  [dbt projects](guides/engineers/data.md#dbt-projects).
- **Bindings proposed.** varda's new `varda bind suggest` proposes, with a reason for each, the
  bindings a data model leaves out: by name and synonym, by foreign-key joins, and by codes. See
  [Data that uses the vocabulary](guides/engineers/data.md).

### Changed

- `get_context_pack` gives the module's context pack: one line per term, class and property, the
  module's questions first, and the parts of a big module instead of leaving terms out.

## 0.1.0 (2026-12-11)

The first release on PyPI: `pip install termloom`. New projects' workflows install `termloom~=0.1.0`
from PyPI instead of the `main` branch.

### Added

- **A lasting mark on AI-drafted text.** When a person accepts text an AI drafted, through an accepted AI
  suggestion, a draft used in the editor or a change proposed through `termloom mcp`, termloom records the
  model, the task, the source and who accepted it under `provenance/`, in the same commit, and the commit
  ends with `Updated-using: AI`. The term's page, its JSON, `llms-full.txt` and `termloom mcp` say *Drafted by
  AI* until a person edits the text. A new pull-request check, `termloom provenance check`, fails when AI text
  arrives without a record; `termloom provenance list` and `prune` show and tidy the records. See
  [AI suggestions](guides/engineers/ai.md#where-ai-text-came-from).
- **Ready for data and AI.** `termloom readiness --ai` checks every term, class and property: a
  definition, a name without abbreviations, other names that belong to it alone, a datatype for values, an
  owner, an approved status, and AI-drafted text a person has checked. It scores each module; a minimum in
  `ontology.yaml` (`readiness.ai`) makes the *Ontology checks* workflow fail below it. In the editor, a
  module's page shows the gaps, each a link to Find and filter, which has a *Ready for AI* filter. The
  website shows them on module pages too, with which branches of the tree are ready, and writes
  `api/readiness.json` and a badge, `badges/ai-ready.svg`. See
  [Ready for data and AI](guides/stewards/ready-for-ai.md).
- **The yield of AI suggestions.** `termloom provenance yield` shows, for each of the seven kinds of
  suggestion, how much of what the AI answered passed termloom's checks, and how much was accepted,
  changed first, declined, used in the editor, and is still as accepted. The *AI suggestions* workflow puts
  the table in its summary, also weekly. See [How well it works](guides/engineers/ai.md#how-well-it-works).
- **AI assistants can look the vocabulary up.** `termloom mcp` is a local MCP server that Claude Code and
  other assistants start themselves. Its tools find terms, classes and properties by what they are called,
  give one as its page on the website has it (with the tables, columns and codes that hold it), follow its
  connections, give a module in words within a size budget, check the IRIs in a SPARQL query, and say what
  each column of a data source's table means. Approved terms are served unless drafts or retired terms are
  asked for, and those are marked. It makes no network calls. With `--allow-proposals`, an assistant may
  also propose a change to a term or a new term: it is committed on a new local branch `proposal/...`,
  never on the checked-out or default branch, and not pushed; termloom's checks say what they find in it.
  `validate_sparql` also warns when a query uses a property with a class its domain or range doesn't allow.
  See [Give AI assistants the vocabulary](guides/engineers/agents.md).
- **A change's impact on data, before it is saved.** The editor's *What this change does* panel, now on
  every form whose entity data uses, and the Deprecate, Merge and Change identifier dialogs say which
  tables, columns and codes of which data source still use what is being retired, renamed, recoded or
  reworded, and what the data team is told; the pull request's comment (`termloom diff`) says the same.
  Deleting an entity data uses is refused. A term's *Used by* lists where data uses it, and the *Review
  room* lists the terms data teams ask for, each with a button that starts one. The editor published
  with the website shows of a `counts` or `impact-only` source only how often it uses each entity.
  See [Data that uses the vocabulary](guides/engineers/data-together.md#in-the-editor-and-on-pull-requests).
- **Standard vocabularies for data.** The digest now carries the standard properties data binds to,
  `rdfs:label`, `rdfs:comment`, the SKOS labels, `skos:definition`, `skos:notation`, and `dcterms:identifier`,
  `title`, `description`, `created` and `modified`, with their names and definitions, and the classes and
  properties of external ontologies that the vocabulary's own entities build on. They are marked `external`
  and have no page. A data model can then bind a name to `rdfs:label` and have it checked and described
  like any other binding, without every ontology restating it. `termloom external add` also knows `rdfs`,
  `skos`, `dcterms` and `qudt` (quantities and units). The sixth part of binding data.
- **The data on the website.** With a data source's manifest pinned, every term, class, property and
  individual it uses gets an *In the data* section: the tables, columns and codes that use it, including
  through the classes that model a term. A *Data* menu leads to a page per source and per table, with
  each column's meaning, codes, unit, joins and what not to sum. Search finds tables and columns, also by
  the names of what they mean; `api/data.json` lists where data uses each entity, and `llms.txt` links to
  it. A source's `publish` setting decides how much is shown: `full`, `names` (no descriptions), `counts`
  (how often, no names) or `impact-only` (nothing). The fifth part of binding data.
  See [Data that uses the vocabulary](reference/data.md#on-the-website).
- **Data that uses the vocabulary.** List the data sources bound to the vocabulary under `data` in
  `ontology.yaml`, each with where it publishes its binding manifest (`bindings.json`, which varda
  writes). `termloom data pull` pins each manifest as `data/<name>.bindings.json` and says what changed
  (new tables and columns, which terms more or fewer places use, new requests for a term); `termloom data
  list` shows what is pinned. `termloom validate` then warns when a deprecated or withdrawn entity is still
  used by data (`data-retired`, naming the tables, columns and codes), and refuses one that was deleted
  (`data-missing`). The manifest's format, `binding-manifest/1`, is described by a JSON Schema and a
  reference page. The fourth part of
  binding data. See [Data that uses the vocabulary](guides/engineers/data.md).
- **Change an identifier.** *Change identifier…* on the form of a term, class, property or individual,
  and `termloom rename <old> <new>`, give it a new IRI and file in one change. What referred to it
  follows (terms, classes, rules, SHACL rules, saved views; the command also example data and the queries
  of competency questions). The old IRI stays as a tombstone: deprecated, with its name and definition,
  replaced by the new one and with a history note that it was renamed. It is not in the trees, the
  checks don't ask anything more of it, its page stays, and the digest marks it `renamed: true`, so data
  bound to the old IRI can switch without asking anyone. The third part of binding data.
  See [Change an identifier](guides/editor/retire-a-term.md#change-an-identifier).
- **Codes.** A term can have codes, such as `ROAD` for *Road transport*: `skos:notation`, each in a
  code system (a datatype declared with a name in the module's `_scheme.ttl`, as SKOS intends). The
  editor's form adds them and can start a new code system. The page shows them, and a term's narrower
  terms with their codes, which is its code list. They are in the spreadsheet (`codes`), in search and
  in the digest (`notations`, and `codeSystems` in its header). Three new checks: a code means one term
  in its system (`code-unique`), a term beside or below coded terms has a code too (`code-missing`),
  and a code's system is declared (`code-system`). The second part of binding data: varda writes its
  code lists from these. See [Codes](guides/editor/describe-a-term.md#codes).
- **Ontology digest.** Every build writes `api/digest.json`, and every release adds
  `<prefix>-<version>-digest.json`: every term, class, property and individual with what a tool that
  binds data to the vocabulary needs (names, definitions, status, replacement and why, broader terms,
  which class models which term, domains and ranges), one entity a line. Its format, `ontology-digest/1`,
  is described by a JSON Schema. The first part of binding data: varda reads it to check a data model
  against the vocabulary. See [Ontology digest](reference/ontology-digest.md).
- **Term picker.** Any web form can let people choose a term of the vocabulary: one script from the
  website and `data-termloom-picker` on a field. It finds terms as the editor's Finder does, shows
  where each sits and its definition, leads from a replaced term to its replacement, and sends the IRI.
  Each build publishes it with its data (`api/picker/<module>.json`) and a page that shows how.
  See [Use the terms in other tools](guides/engineers/term-picker.md).
- **Deprecate a term.** *Deprecate…* on a term's form asks whether it is deprecated or withdrawn, why,
  and what replaces it, and shows what will change before it does. Narrower and related terms move to
  the replacement, or (with none) up a level; the reason shows on the term's page. All in one change.
  See [Deprecate a term](guides/editor/retire-a-term.md#deprecate-a-term).
- **Faster pattern forms.** 100 rows of a pattern are checked in about a third of a second at 20,000
  terms, and typing in one row checks only that row again. A new class that only says what it is a kind
  of is checked on its own for contradictions, not with the whole ontology again.
- **Unlinked mentions.** Other terms named in a definition are linked on its page (the website and
  Read mode; for classes, other classes), the first time each is named, plural or not. A term's form
  lists the terms its definition names that aren't linked yet, to add as related terms with one click.
  See [Terms a definition mentions](guides/editor/add-a-term.md#terms-a-definition-mentions).
- **Near-duplicate guard.** A new term's or class's form, and each row of a pattern, lists those that
  may be the same: the same words in another order or form (singular, plural, accents, punctuation), an
  other name, or a spelling a letter or two apart, in any language and any module. See
  [Is it there already?](guides/editor/add-a-term.md#is-it-there-already)
- **Pattern forms.** A pattern in `patterns/` describes a kind of term or class to make many of, such
  as *a shipment by one transport mode*: fields to fill in, and the name, definition, other names,
  parents and (for classes) definition and rules with those fields in them. In the editor, a module's
  page lists its patterns: fill in a row per term or class, or paste rows from a spreadsheet; every row
  is checked as the New form checks it, and against the other rows, and all are created as one change.
  `termloom new-from-pattern PATTERN rows.csv` does the same from a CSV or Excel file, and `validate`
  checks pattern files (rule `pattern`). The demo has two. See
  [Create many terms from a pattern](guides/engineers/patterns.md).
- **Review room.** In the editor on GitHub, a proposal's changes term by term (`Definition (en): "old"
  → "new"`), what it does (test cards and reasoner consequences), and other open proposals that change
  the same files. Accept or leave out each change, with a reason; *Take them out and approve the rest*
  makes one commit on the proposal, then approves it. Comments can be about one term. Reached from the
  Workspace's *Waiting for a decision*.
- **Suggest mode.** *Suggest changes* on a term's page opens every field for editing: names,
  definitions, other names, examples and scope notes in each language, and broader and related terms.
  What changed is listed as you type, and sent as one suggestion with a list of changes, one per line.
  Accepting it makes them all in one pull request. Works with the feedback bot and with GitHub's form
  (*Several changes (listed)*); *Describe a change in words* keeps the old form.
- **Review cards.** A review campaign with `cards: true` asks about each term in yes/no questions: what
  its class is a kind of only through rules (termloom's reasoner works it out; these come first), its
  broader terms, what it never overlaps with, and its definition. Each answer is a verdict on the term
  with its question; one that disagrees with the vocabulary goes to the steward as *Needs a change*,
  without needing a comment. The feedback bot and the review issue form carry the question (update the
  bot to include it). The demo has a campaign with cards, *Shipping in questions*.
- **Waiting for a decision.** The Workspace lists open suggestions and pull requests, longest waiting
  first, in working days. The new **Waiting** workflow escalates what waits longer than
  `review.waiting_days` (default 5): first the module's steward is asked, then, after twice as long,
  `review.escalate_to`, each once, with the label *waiting too long*. `termloom waiting` lists them.
- **Minor and major changes.** Every pull request is sorted automatically: minor changes add without
  changing what anything means (synonyms, examples, notes, mappings, translations, new draft terms),
  major ones change meaning or structure (names and definitions, moving, rules, statuses, removing,
  stage promotions). The checks comment says which under *Who reviews this*; the new **Steward
  approval** workflow labels the pull request and, for a major change, fails until the steward of each
  module it touches has approved it. `termloom route` says the same on your computer, `termloom
  codeowners` writes `.github/CODEOWNERS` from the stewards (the checks keep it current), and `termloom
  doctor` says whether the check is required.
- **termloom's own reasoner.** The checks now work out what follows from the ontology, without Java:
  the classes each class and individual is a kind (or member) of through rules, full definitions,
  domains, ranges, sub-properties and property chains, and the classes that can never have members or
  individuals that contradict the ontology through them, each with the statements that make it so. It
  runs in `termloom validate`, pull requests, the website build and the editor (an OWL EL reasoner:
  every class at 20,000 terms in about 0.15 s). Test cards hold through it, and *What this change does*
  lists what now follows. `termloom reason` (HermiT) remains for full OWL.
- **Competency questions termloom reads itself.** A question without a query, in one of four forms
  (*Which kinds of X are there?*, *Which Xs are there?*, *Which Xs P Y?*, *What is the P of a X?*), is
  read against the ontology: termloom writes the query and checks it, and says what the question names
  that doesn't exist yet (an info in `termloom validate`) or a property used for a class it isn't for.
- **What a pull request does, in its comment.** `termloom diff`, and so the checks' comment on a pull
  request, ends with *What this change does*: test cards whose outcome changes, new test cards with
  their outcome, and the consequences of each changed class and individual, each with a *Why* in
  numbered steps, and a count of the test cards by outcome.
- **What this change does.** While you edit a class or an individual, the editor lists what saving
  would do beyond the statements you changed: test cards whose outcome changes, the classes it is now
  or no longer a kind of, the rules and never-overlaps that come with them, and how many narrower classes
  and members change with it. Each line has a *Why?* with numbered steps, each linked to its page.
- **Test cards.** Plain sentences in `questions/<module>.yaml` about what the ontology must say: `- test:
  Every Pallet is a Shipping unit`, *No Pallet is a Container*, *Every Shipment has shipper exactly 1
  Shipper*. Each holds, doesn't follow yet (what to model next), contradicts the ontology, or can't be
  checked, with the steps of why. Checked on every change by `termloom validate` (rule `test-card`), in
  the editor and in readiness; listed on the module's page on the website.
- **The Network** (`site.network: true`, off by default): every term and class on the website as a dot,
  linked as they are connected and laid out when the website is built so that each module forms a
  cluster, coloured for what needs attention (on its own, no definition), status, module or last change.
  For the health of the whole vocabulary, not for finding a term. Drawn with WebGL: 120 frames a
  second with 28,000 dots. With the keyboard, Enter and the arrow keys go from a dot through its
  connections; what needs attention is also listed in words.
- **Saved pictures.** A Connections picture or the Map, as it is now, can be saved as a view
  (`views/<name>.json`): reviewed with the other changes, opened again from the Workspace and ⌘K, and
  shown on the website under *Pictures*, each picture on its own page with an SVG file and Mermaid text.
  Every Connections picture in the editor can be copied as Mermaid or downloaded as SVG. `termloom
  validate` checks view files (rule `view`) and warns when a picture shows what is gone (`view-target`).
- **What changed, in pictures.** With changes that aren't official yet, in the editor, and on the
  website built for a proposal, the Connections picture and the Map show what the change does: new
  terms and connections in green, changed ones in amber, removed ones in red and dashed (and in words,
  for screen readers and in print). The editor compares with the official version of your changed
  files; a proposal's website with the version it would change.
- **The Map**: every term, or every class, of the project at once, on the website (*Map* in its menu)
  and in the editor (*Map* in the sidebar). Modules on the left, then their top terms and so on to the
  right, each as tall as what is below it; click to zoom in. Colours show what needs attention:
  status, a missing definition, a missing name in a language, the last change, more than one broader
  term. Find in it, pick out a colour, and use it with the keyboard and a screen reader. It is drawn
  with WebGL: 120 frames a second with 20,000 terms (a 2D canvas where WebGL isn't there). In the
  editor, a selected term shows its Connections picture under the map.
- **Connections as a picture, on every page.** A term's, class's, property's or individual's page draws
  what it is connected to: broader ones above, narrower ones below, and beside it related terms, rules
  (*has shipper: exactly 1*), the class that models a term, a property's domain and range. Big groups
  fold into one box (*37 narrower terms*). In the editor you grow it: show a neighbour's own
  connections, open a group, hide kinds of connection, zoom and drag, all of it with the keyboard too,
  with each step said for screen readers. Under it, the picture in words. It replaces the website's
  diagram of a term's broader, narrower and related terms, and classes, properties and individuals
  now have one too.

- **Quick rebuilds of big websites.** After the first build, `termloom build` makes again only the
  pages a change may affect, and reads again only the files that changed: at 20,000 terms, one term
  changed builds in under 30 seconds (the first build in about a minute). `--full` makes every page
  again. What it keeps is in `.termloom/cache/`, which Git ignores. `scripts/bench_build.py` times it.
- **The website works without JavaScript**: the search box, the feedback form and other controls that
  need it aren't shown then, and the feedback buttons open GitHub's form instead. Every page is checked
  for accessibility, including contrast in dark mode, where the primary buttons, status badges and
  review banner were too hard to read.

- **The website's search finds as the editor does**: other names and other languages, a typo, words in
  the definition, best first, as the Finder ranks. Its index is split into small files and a search
  loads only those it needs: under 300 KB (about 40 KB compressed) per search at 20,000 terms, where
  the whole index was 5 MB on every page. It still works from disk.
- **The website for programs and language models**: next to every page its data (`<page>.json`, the
  page as JSON with the summary in words; `<page>.ttl`; `<page>.jsonld`), linked from the page;
  `api/index.json` and `api/m/<module>.json`; `llms.txt` and `llms-full.txt`; and an `.htaccess` for
  content negotiation on Apache.
- **Edit mode is the page made editable.** The forms follow the page's order and start like it: the
  kind, the name and **In short**, which says in plain words what the form says now and changes as you
  type. *Used by* shows what else uses it; a term's form lists its narrower terms.
- **The definition assistant**, under the definition of a term or class: *Start with "A pallet that
  …"*, a note when the definition uses the name it defines, a check that it says it is a kind of its
  nearest broader term (with a button to add the one it names), and the others of its kind to set it
  apart from.
- **One page for every term, class, property and individual**, the same on the website and in the
  editor's new **Read** mode (*Edit*, or `E`, opens the form). It starts with a summary in plain words,
  by aspect: what it is, what it has (a class's rules, also those of its broader classes) and what it
  can't be. New on it: examples and non-examples (a class's individuals, and the classes beside it that
  nothing can also be), *Properties from* each broader class, *Rules from* each broader class, **Used
  by** (other classes' rules, properties whose value it is, SHACL rules, individuals that give a
  property a value), every path down from the top for a term with several broader terms, and a visible
  fallback when a text is missing in the page's language.
- **The Workspace.** The editor opens on what needs doing: errors, warnings, terms without a
  definition, terms on their own, drafts, open feedback, missing translations, and problems by rule,
  each with a count, worked out from the files as they are now. Each opens in *Find and filter*.
- **Find and filter.** One table of every term, class, property and individual, narrowed down by
  kind, module, status, problems, rule, definition, place in the hierarchy, missing language,
  feedback and your changes, with counts, and by text. Quick with tens of thousands of rows.
- **Saved views.** *Save as a view…* keeps a filter as `views/<name>.json` in the project, so
  everyone has it; it is reviewed with the other changes and listed on the Workspace and in ⌘K.
- **Find anything, even with a typo.** ⌘K and the sidebar search now look in names, other names,
  identifiers and definitions, forgive a typo (*palet* finds *Pallet*), find modules, and say why a hit
  was found ("other name: skid", "in the definition"). Start with `/` for actions only.
- **Where a term sits.** Above a term's or class's name, its path down from the top of the
  hierarchy; one per broader term when it has several.
- **A class-expression builder.** Rules and the new *Full definition* on a class's form are built from
  rows (property · how many · what) inside groups of *all of*, *any of* and *not*, with a sentence
  that says what they mean. *As text* shows and edits the same in Manchester syntax, with names
  suggested as you type. Rules now cover nested expressions, *is* (one particular value), *itself*,
  *one of these individuals* and the other direction of a property; rules that the editor used to
  keep read-only, such as "only things that are not a truck", can now be edited. `termloom add-class`
  takes `--rule` and `--defined-as` in the same syntax. See [Add rules](guides/engineers/ontology-rules.md#add-rules)
  and [Full definitions](guides/engineers/ontology-rules.md#full-definitions).
- **Keys, kinds without overlap, same and different individuals.** A class can be *identified by*
  properties (`owl:hasKey`, `add-class --key "tracking number"`) and *divided into* kinds without
  overlap (`owl:disjointUnionOf`, `add-class --divided-into "Road shipment, Rail shipment"`); an
  individual can be the *same as* or *different from* another (`add-individual --same-as`,
  `--different-from`). All in the editor and on the website; the consistency checks know that each
  kind is a kind of the whole, and the new rule `individual-same` catches an individual that is both.
  The class form also shows `owl:AllDisjointClasses` groups it belongs to. The demo's Shipment is
  identified by its tracking number.
- **Limits on values** (OWL datatype restrictions): "whole number, at least 0 and at most 40", "text
  of at most 8 characters", "matching `^ACME-`". On a value property's kind of value
  (`add-property --range "whole number[>= 0, <= 40]"`, or rows under *Kind of value* in the editor),
  and in rules and full definitions (`pallet count some xsd:integer[>= 26]`). The editor checks that a
  limit's value fits, the website and reasoner explanations put them in words, and `termloom reason`
  leaves out limits on dates, which OWL reasoners don't handle.
- **More of OWL for properties.** The property form and `termloom add-property` set *never to itself*
  and *always to itself* (`--characteristic irreflexive`, `reflexive`; also `functional`, `identifies`,
  `transitive`, `symmetric`, `asymmetric`), *Same as* (`--same-as`), *Never together with*
  (`--disjoint-with`) and property chains (*Follows from*, `--chain "has vehicle, has driver"`). The
  website shows them on property pages. The new validation rule `property-axioms` refuses
  combinations that contradict each other or that OWL reasoners can't handle, such as a chain on a
  functional property.
- **Releases.** `termloom release prepare 1.2.0` sets `version` in `ontology.yaml` and writes the
  release notes in sentences to `CHANGELOG.md` (what is new, changed and removed since the last
  release), as a change for a pull request. When it is merged, the new **Release** workflow creates the
  Git tag and a GitHub release with one Turtle file, JSON-LD, CSV and the SHACL rules. The version is
  published as `owl:versionInfo` and `owl:versionIRI`. See [Make a release](guides/engineers/releases.md).
- **Individuals**: particular things such as the transport mode *Road*, in the module's
  `_individuals/` folder, with their own namespace (new setting `individuals`). `termloom
  add-individual`, a form in the editor with values that are checked while you type, a page on the
  website, and new validation rules (`individual-type`, `individual-value`, `individual-fit`, ...). See
  [Add individuals](guides/engineers/ontology-rules.md#add-individuals).
- **Checks on data, editable in the editor.** A class's form edits its SHACL rules: how many values a
  property needs, of which class or kind, the values allowed, a pattern and a message. *Start from the
  rules* drafts them from the class's rules. `termloom validate --data FILE` checks data against them.
  See [Checks on data for a class](guides/engineers/shacl.md#checks-on-data-for-a-class).
- **`termloom reason`**: a full OWL reasoner (HermiT or ELK, through ROBOT), which explains in sentences
  which classes can never have members and why, and contradictions. With `reasoner` in
  `ontology.yaml`, the new **Reasoner** workflow runs it on every pull request. See
  [Run a reasoner](guides/engineers/reasoner.md).

- **AI suggestions, off by default.** With `ai` in `ontology.yaml` (Anthropic, or any
  OpenAI-compatible server, including one in your own network), `termloom suggest` drafts
  definitions, other names, translations, broader terms, possible duplicates, new terms from a
  document, and competency questions. Every answer is checked against the vocabulary. `--issues`
  opens them as feedback issues labelled `ai-suggestion`, which stewards accept like any suggestion
  (the pull request says it was drafted by AI); the new **AI suggestions** workflow does this on
  GitHub. In `termloom edit`, a term's form offers the same drafts, marked as such. The key is never in
  the files. See [AI suggestions](guides/engineers/ai.md).
- **External ontologies, read-only.** `termloom external add schema` (or `prov`, `org`, `dcat`,
  `foaf`, `locn`, or any file or web address) keeps a compact copy in `external/` and lists it under
  `external` in `ontology.yaml`. The editor's class pickers offer its classes, the website shows their
  names, and `validate` warns about references to classes it doesn't have (`unknown-external`). See
  [Build on other ontologies](guides/engineers/external.md).
- **A graph of a module's classes** in the editor: classes, *is a kind of*, relationships and rules,
  with problems marked. Click a class to open it. See [Use the editor](guides/editor/connections.md).
- **Mapping and lookups.** *Map to another vocabulary* lists a module's terms next to similar names
  in an external ontology, to mark as the same, a close or a broader match, and save at once. *Look up*
  on a term's form suggests a definition and a link. Wikidata and Skosmos vocabularies can be searched
  too, but only if the project switches them on (new setting `lookups`), because they receive the
  term's name. See [Link terms to other vocabularies](guides/editor/link-vocabularies.md).
- **Spreadsheet round trip.** Export a module's terms to Excel or CSV (`termloom export-sheet`, the
  editor, or the website's module page), change them, and import the file again (`termloom
  import-sheet`, or *Import a spreadsheet…* in the editor). Only changed cells change the terms;
  everything else in the files stays. Rows without an identifier become new terms. In the editor,
  the import is one change in your draft. A term changed after the export isn't overwritten. See
  [Work in a spreadsheet](guides/stewards/spreadsheets.md).
- **Changes to many terms at once in the editor:** *Merge into…* (the other term is deprecated and
  replaced, and everything that pointed to it is updated), *Move with narrower terms…* to another
  module, and *Find and replace…* in names, other names and definitions, with a preview. Each is one
  change. A **board** per module shows the terms by status; drag a term to change its status. See
  [Use the editor](guides/editor/whole-module.md#many-terms-at-once).
- **⌘K in the editor** finds terms, classes and actions, and keyboard shortcuts (⌘S saves, `/`
  searches, `N` adds a term, `?` lists them).

- **The ontology pipeline in the product** (see [The ontology pipeline](concepts/pipeline.md)). A
  module's `stage` now decides what the editor offers (broader terms from *taxonomy*, related terms
  and links from *thesaurus*, the *Ontology* tab from *ontology*; fields already in use always show).
  New command `termloom readiness`, and on the module's page on the website and in the editor: what
  the module still needs for its next stage.
- **Competency questions** in `questions/<module>.yaml`, optionally with a SPARQL query, the expected
  answers and example data; `validate` runs them, and the module's page shows which are answered. See
  [Competency questions](guides/engineers/competency-questions.md).
- New validation rules: `circular-definition`, `compound-name`, `synonym-is-other-term`, and from a
  module's stage on: `single-narrower`, `many-top-terms` (taxonomy), `missing-translation`
  (thesaurus), `property-domain-range` (ontology); `competency-question`.

- **Experts in the loop without GitHub.** On a preview, every change and every changed term has
  **Looks good** and **Needs a change**; the [feedback bot](guides/admins/feedback-bot.md) adds the
  answer as a comment on the pull request (give the bot *Pull requests: read and write*). In the
  editor, *Changes* offers a ready-to-send message asking experts to review.
- **Email notifications**, opt-in: with `feedback.notify: true`, the website's forms ask for an
  optional email address, and senders get an email for each reply and when their feedback is closed.
  The bot keeps the address apart from the public issue and deletes it when the issue is closed. New
  command `termloom notify` and workflow `notify-senders.yml`; see
  [Feedback bot](guides/admins/feedback-bot.md#email-notifications).
- **The editor speaks plainly about where changes are**: *Published version*, *Draft · 3 changes* or
  *In review · #12* instead of branch names, and it says when changes of yours were published.
- **Open feedback in the editor**: counts in the tree, an *Open feedback* list on each form, and on
  submitting, checkboxes to close the feedback the changes answer (*Closes #n*).
- **History** of each term and class: on the website (with contributors, from Git; the publish
  workflow now fetches the whole history) and in the editor.

- **Files from other tools survive the editor.** A set of files in the shapes Protégé, thesaurus
  tools, SKOS-XL, OBO and schema.org-style RDFS write is tested on every change: the editor reads
  them, writes them as `termloom fmt` does, and saving a term, class or property changes only what
  was changed. The editor now reads `@base` (Protégé writes it). The term form keeps what it has no
  field for (a second name in one language, `owl:deprecated false`, a top-term link to another
  scheme), and saving a class that doesn't say which module it belongs to no longer adds
  `rdfs:isDefinedBy`.
- A guide for [usability tests](contributing/usability-tests.md) with five new people, with tasks,
  the System Usability Scale and `scripts/sus.py` to score it.
- **The editor** moves terms to another module (a *Module* field on the form), deletes terms that were
  never approved, and undoes saved changes (*Undo* in *Your changes*). A move, a deletion and an undo
  are each one commit. See [Use the editor](guides/stewards/editor.md).
- The editor shows everything in a class's or property's file: other names, comments, *exactly the
  same as* (`owl:equivalentClass`) and property characteristics have fields, and statements the form
  has no field for are listed in words under *Also in the file* and saved as they were. Saving a class
  with two names in one language no longer drops one. Problems that were already in a file don't
  block saving. `class-name` accepts `skos:prefLabel` as a name.
- The editor edits the ontology: an **Ontology** tab per module with forms for classes (name,
  definition, the term it models, broader classes, disjoint classes and rules, one line per rule)
  and properties (relationship or value, used for, value, at most one value, other direction).
  *Model as a class* on a term starts a class from it. See
  [Use the editor](guides/editor/classes-and-properties.md).
- New validation rule `unsatisfiable-class`: classes that can never have members, with the reason
  (disjoint broader classes, contradicting counts, also inherited ones, *only* against *at least
  one*, ranges). The editor runs the same check while you type.
- The editor reads and writes blank nodes (OWL restrictions, lists), byte for byte as `termloom fmt`
  does, so terms in hand-written files with blank nodes are no longer read-only.
- **OWL classes and properties** next to the terms: `termloom add-class` (`--term` makes a class that
  models a term) and `add-property`, one file each in `<module>/_ontology/`. `validate` checks them in
  plain language; the website has a page for each, with rules in words and links to the terms they
  model; the pull-request summary, `tidy`, `merge` and `split` handle them; feedback on them reaches
  the steward. New setting `ontology` (namespace, prefix, title, imports). See
  [Build an ontology](guides/engineers/ontology.md) and [Terms and classes](concepts/terms-and-classes.md).
  The feedback bot accepts classes and properties: redeploy it, and set `ONTOLOGY_IRI` if you changed
  `ontology.iri`.
- **`termloom tidy`** puts hand-written files in the standard [file structure](concepts/file-structure.md):
  every term in its own file, every module's scheme in `_scheme.ttl`. Optional; `--check` for CI.
- **Documentation website** (this site), with a tutorial that is tested on every change and reference
  pages generated from the code.
- **Accepting suggestions:** the label `accepted` on a suggested change or proposed term makes a pull
  request with the change (`termloom suggestion apply`).
- **Protégé and other tools:** `termloom merge` and `termloom split`.
- **Large modules:** `layout: by-letter` and `termloom layout`; `validate` warns about folders near
  GitHub's limit of 1,000 files.
- **Case clashes:** identifiers that differ only in upper/lower case are refused.
- **Company GitHub:** GitHub Enterprise Cloud and Server, `termloom doctor`, signed commits through the
  API, company variables, a GitHub App for the feedback bot.
- **The editor** on the website and on your computer (`termloom edit`).
- **Previews** of pull requests, **review campaigns**, the **feedback bot**.
- The foundation: project layout, `init`, `add`, `import-csv`, `fmt`, `validate`, `diff`, `build`,
  `serve`, the workflows and issue forms.

### Removed

- The editor's graph of a module's classes (*Graph*): the Map and the Connections picture replace it.
  Its addresses (`#graph=<module>`) open the Map.

### Changed

- **A page's footer says when that page changed** (the last commit of its file), not when the site was
  built, so a page stays the same from build to build until it changes. The JSON-LD download of the
  whole vocabulary is written by termloom itself, in order, and is smaller; its feedback links carry
  the page's own version.
- **Saving in `termloom edit` is quick on big projects.** The editor checks what you saved itself, with
  the same checks as `termloom validate`, instead of the local server validating the whole project
  after every save (27 s per save with 20,000 terms; now about 0.1 s). The editor also starts at once:
  a module's readiness for its next stage is worked out in the browser, with your unsaved changes.
  The SHACL rules and competency-question checks still run in `termloom validate` and the pull
  request's checks.
- **The tree in the editor is quick at any size.** Only the rows in view are drawn, so opening a branch
  or scrolling takes a few milliseconds with 20,000 terms. A term with several broader terms is shown
  under each of them, and the arrow keys move through the tree.
- **One engine for the checks.** `termloom validate`, the website build and the editor now run the same
  checks: they are written once, in JavaScript. The command line runs them in V8, the JavaScript engine
  of Chrome, which termloom installs with it (the `mini-racer` package, about 20 MB): there is nothing
  else to install on 64-bit Windows, macOS and Linux, Intel or ARM. On other systems termloom uses
  Node.js 20 or newer, if installed. The messages are the same as before. When a term has two names in the same language, messages now always use the first one in the
  file. `validate` is about a third faster on big projects.
- **The editor stays fast on big vocabularies.** With 20,000 terms, 8,000 classes and 3,000
  properties, checking a form while you type took over half a second per keystroke; it now takes well
  under a millisecond, and after a change to a class's place or rules about 15 ms. Saving no longer
  rebuilds the editor's view of the whole vocabulary (256 ms before, now under 1 ms), and the editor
  takes 35% less memory. Budgets for these timings are tested.
- The editor asks before it leaves a form with unsaved changes: a dialog where you are, with **Save and
  go on**, **Discard changes** and **Keep editing**. Before, a click on another class or term seemed to
  do nothing: the question was at the top of the page, out of sight on a long form, and its *Save*
  saved a class as if it were a term. Actions that need the changes saved first, such as *Delete*,
  say so at the bottom of the screen and point at the *Save* button. Emptying a field you had typed
  in no longer counts as a change.
- Files with several terms: `add`, `import-csv`, the editor and proposed new terms find terms in any
  file, so they no longer add a term twice, and never overwrite a file that holds other terms.
  `termloom layout` leaves such files where they are instead of treating them as one term.
- New term identifiers can't start with `_` or contain `/`: names starting with `_` in a module folder
  are reserved for module-level files and folders (`_scheme.ttl`; for OWL later `_ontology.ttl` and
  `_ontology/`). See [Classes and properties](concepts/file-structure.md#classes-and-properties).
- `termloom diff` outside a Git repository explains what to do instead of showing a traceback.
- Every command option has a help text.
- `termloom fmt` and the editor keep literals as they are written: `"2024-11-20T10:15:00Z"` is no
  longer rewritten to `…+00:00`, nor `"01"^^xsd:integer` to `1`.
