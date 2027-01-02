# Guides

One task per page, sorted by what you want to do. The guides assume that a project exists; if not, start with the
[tutorial](../getting-started/tutorial/1-create.md). The first line of each guide says who it is for, and where you do it.

What comes next in your project? `termloom guide` says it, and so does the Workspace in the editor.

## Take part

For the people who know the subject. Send one of these pages to whom you ask for help.

- [Your first five minutes](first-five-minutes.md): five steps on the website, for someone who has never seen it
- [Taking part](domain-experts.md): comment, suggest a change, review

## Write terms

One word at a time in the editor, or a whole list from a spreadsheet.

- [Use the editor](stewards/editor.md): one change from start to finish. Start here
- [Add a term](editor/add-a-term.md), and write a good definition
- [Add codes, notes and sources](editor/describe-a-term.md)
- [Rename, move, merge or retire a term](editor/retire-a-term.md)
- [Work on a whole module](editor/whole-module.md): many terms at once, and a new module
- [Work in a spreadsheet](stewards/spreadsheets.md): start from a list you have, or change a module in Excel
- [Bring a vocabulary you have](stewards/bring-a-vocabulary.md): import a SKOS file from another tool, with every address kept
- [Work at the command line](engineers/command-line.md): find, show, change and propose terms
- [Groups of terms](stewards/groups.md): a choice or a purpose, such as the load carriers in a dropdown
- [Write usage rules](stewards/usage-rules.md): how your organisation uses a term, for people and AI assistants
- [Guidance for a module, and experts](stewards/module-guidance.md): what holds for all its terms, and whom to ask
- [AI suggestions](engineers/ai.md): drafts of definitions, names and translations, to review

## Articles and sources

What doesn't fit in a definition, and where definitions come from.

- [Write articles](stewards/articles.md): Markdown pages that explain terms at more length
- [Pictures, formulas and live parts](stewards/articles-pictures.md): also diagrams, and definitions that stay the same as in the vocabulary
- [Keep articles right](stewards/articles-keep-right.md): what to read again when a term changed, and corrections from readers
- [Write articles in Obsidian](stewards/obsidian.md): the articles folder as a vault, with a card per term
- [Add a source](stewards/sources.md): what a definition or an article rests on, from a standard to what a colleague knows
- [Keep sources up to date](stewards/sources-up-to-date.md): a new edition, or a web page that is gone
- [Import and export sources](stewards/sources-import.md): from Zotero, a `.bib` file or your own terms, and back

## Decide together

From a comment to an approved change.

- [Handle feedback](stewards/feedback.md)
- [Accept suggestions](stewards/suggestions.md): without typing them again
- [Run a review campaign](stewards/reviews.md): ask experts to look at a set of terms
- [Save, submit and undo](editor/save-and-submit.md): propose your changes, on the website or on your own computer
- [Review proposals in the Review room](stewards/review-room.md): see what a proposal changes, term by term, and decide
- [Approve major changes](stewards/approval.md): minor changes need one approval, major ones the module's steward

## Make an ontology

New to this? First read [From words to an ontology](../concepts/pipeline.md). It also has [the guides for each step](../concepts/pipeline.md#the-guides-for-each-step).

- [Make classes and properties](editor/classes-and-properties.md)
- [Write rules and full definitions](editor/rules-and-definitions.md)
- [Build an ontology on top of the vocabulary](engineers/ontology.md): classes and properties, with commands and in the files
- [Rules and individuals](engineers/ontology-rules.md): the same for rules, full definitions, keys and individuals
- [Competency questions](engineers/competency-questions.md): what the ontology must answer, checked on every change
- [Test cards](engineers/test-cards.md): what the ontology must say, in plain sentences, checked on every change
- [Run a reasoner](engineers/reasoner.md): what follows from your rules, and what contradicts them
- [Build on other ontologies](engineers/external.md): reuse well-known classes and code lists
- [Build on a foundation](engineers/foundation.md): start from BFO, Common Core or IOF Core, if you want to
- [Create many terms from a pattern](engineers/patterns.md): terms or classes of the same shape, from a table
- [Work in Protégé or another ontology tool](engineers/protege.md)

## Keep it good

Rules of your own, and files in order.

- [Rules for terms](stewards/rules-for-terms.md): what every term must have, such as a definition
- [Write SHACL rules](engineers/shacl.md): any other rule, in the standard language for it
- [Ready for data and AI](stewards/ready-for-ai.md): a checklist per term and a score per module
- [Tidy hand-written files](engineers/tidy.md)
- [Grow a large module](engineers/large-modules.md)

## Connect it

To what others have, and to the places where the words are used.

- [Link to other vocabularies](editor/link-vocabularies.md)
- [Data that uses the vocabulary](engineers/data.md): tables and columns that say which term they mean
- [Work with a data team](engineers/data-together.md): what a change does to the data, and terms that the data asks for
- [Give AI assistants the vocabulary](engineers/agents.md): so that they look terms up before they write
- [Let an assistant propose changes](engineers/agents-changes.md): on a branch of its own, for you to review
- [Use the terms in other tools](engineers/term-picker.md): a field in any web form that lets people choose a term

## Publish and run it

The website, versions, and GitHub.

- [Publish and preview](stewards/publishing.md): what happens after a change, and what you can set
- [Make a release](engineers/releases.md): a version with a number that others can rely on
- [Set up termloom on company GitHub](admins/company-github.md)
- [Read the doctor report](admins/doctor.md): which settings are right, and who can change the others
- [Upgrade a project](admins/upgrade.md): bring the workflows and the website to a newer termloom
- [Deploy the feedback bot](admins/feedback-bot.md): feedback without a GitHub account

## The editor's screen

Where everything is.

- [The Workspace](editor/workspace.md): what needs you
- [Find terms](editor/find.md)
- [See how terms are connected](editor/connections.md)
- [Find your way on the screen](editor/screen.md)

## Where to begin, by role

You may have more than one of these.

- **Steward.** You look after one or more modules. You need no command line:
  [use the editor](stewards/editor.md), [handle feedback](stewards/feedback.md), [accept suggestions](stewards/suggestions.md),
  [run a review campaign](stewards/reviews.md), [approve major changes](stewards/approval.md).
- **Ontology engineer.** You set up the vocabulary and model it:
  [start from a list](stewards/spreadsheets.md), [work at the command line](engineers/command-line.md),
  [make classes and properties](editor/classes-and-properties.md), [write SHACL rules](engineers/shacl.md), [make a release](engineers/releases.md).
- **GitHub administrator.** You decide what may run in your organisation:
  [set up termloom on company GitHub](admins/company-github.md), [read the doctor report](admins/doctor.md),
  [upgrade a project](admins/upgrade.md).
- **Domain expert.** You know the subject: [your first five minutes](first-five-minutes.md), and [taking part](domain-experts.md).
