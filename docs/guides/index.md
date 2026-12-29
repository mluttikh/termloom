# Guides

Step-by-step instructions for one task each. They assume a project exists; if not, start with the
[tutorial](../getting-started/tutorial/1-create.md).

## By step

The guides that take a module [from words to an ontology](../concepts/pipeline.md), in a good order of work. `termloom guide`
says which step is next in your project.

| Step | Guides |
| --- | --- |
| **1. Purpose** | [Add a module](editor/whole-module.md#add-a-module) · [say what it covers](stewards/usage-rules.md#module-guidance) · [write its questions](engineers/competency-questions.md) |
| **2. Words** | [Import a spreadsheet](engineers/spreadsheet.md) · [add a term](editor/add-a-term.md) · [translations and drafts by AI](engineers/ai.md) |
| **3. Order** | [Change many terms at once](editor/whole-module.md#many-terms-at-once) · [see how terms are connected](editor/connections.md) · [link to other vocabularies](editor/link-vocabularies.md) |
| **4. Classes and rules** | [Make classes and properties](editor/classes-and-properties.md) · [write rules](editor/rules-and-definitions.md) · [build an ontology with commands](engineers/ontology.md) · [build on other ontologies](engineers/external.md) |
| **5. Try it** | [Make the questions checkable](engineers/competency-questions.md#make-them-checkable) · [test cards](engineers/test-cards.md) · [run a reasoner](engineers/reasoner.md) · [link it to data](engineers/data.md) |

At any step you can ask people for [a review](stewards/reviews.md). Below are all guides, by what you do.

## The editor

[Use the editor](stewards/editor.md) takes you through your first change. The other pages are about one task each:

- [Add a term](editor/add-a-term.md), and write a good definition
- [Add codes, notes and sources](editor/describe-a-term.md)
- [Link to other vocabularies](editor/link-vocabularies.md)
- [Rename, move, merge or retire a term](editor/retire-a-term.md)
- [Work on a whole module](editor/whole-module.md): many terms at once
- [Make classes and properties](editor/classes-and-properties.md)
- [Write rules and full definitions](editor/rules-and-definitions.md)
- [Save, submit and undo](editor/save-and-submit.md), also on your own computer

And about the screen: [the Workspace](editor/workspace.md), [find terms](editor/find.md),
[see how terms are connected](editor/connections.md) and [find your way](editor/screen.md).

## Stewards

A steward looks after one or more modules: answering feedback, deciding on changes and keeping the
terms healthy. Stewards work on GitHub and on the website; no command line needed.

- [Handle feedback](stewards/feedback.md)
- [Accept suggestions](stewards/suggestions.md)
- [Run a review campaign](stewards/reviews.md)
- [Approve major changes](stewards/approval.md): minor changes need one approval, major ones the module's steward; and what waited too long
- [Review proposals in the Review room](stewards/review-room.md): see what a proposal changes, term by term, and decide
- [Write usage rules](stewards/usage-rules.md): how your organisation uses a term, for people and AI assistants
- [Groups of terms](stewards/groups.md): a choice or a purpose, such as the load carriers in a dropdown
- [Rules for terms](stewards/rules-for-terms.md): what every term must have, such as a definition
- [Ready for data and AI](stewards/ready-for-ai.md): a checklist per term (definition, names without abbreviations, unique other names, owner, approved) and a score per module
- [Write articles](stewards/articles.md): Markdown pages that explain terms at more length, with pictures, formulas and diagrams
- [Sources](stewards/sources.md): what definitions and articles rest on, from a standard to what a colleague knows
- [Write articles in Obsidian](stewards/obsidian.md): the articles folder as a vault, with a card per term
- [Work in a spreadsheet](stewards/spreadsheets.md): export a module, change it in Excel, import the changes
- [Publish and preview](stewards/publishing.md)

## Ontology engineers

- [Work at the command line](engineers/command-line.md): find, show, change and propose terms
- [Import a spreadsheet](engineers/spreadsheet.md)
- [Work in Protégé or another ontology tool](engineers/protege.md)
- [Write SHACL rules](engineers/shacl.md)
- [Grow a large module](engineers/large-modules.md)
- [Tidy hand-written files](engineers/tidy.md)
- [Build an ontology on top of the vocabulary](engineers/ontology.md)
- [Competency questions](engineers/competency-questions.md): what the ontology must answer, checked on every change
- [Create many terms from a pattern](engineers/patterns.md): terms or classes of the same shape, from a table
- [Build on other ontologies](engineers/external.md): reuse well-known classes and code lists
- [Build on a foundation](engineers/foundation.md): start from BFO, Common Core or IOF Core, if you want to.
- [Run a reasoner](engineers/reasoner.md): what follows from your rules, and what contradicts them
- [Data that uses the vocabulary](engineers/data.md): tables and columns that say which term they mean
- [AI suggestions](engineers/ai.md): drafts of definitions, names and translations, to review
- [Make a release](engineers/releases.md): a version with a number that others can rely on
- [Test cards](engineers/test-cards.md): what the ontology must say, in plain sentences, checked on every change
- [Use the terms in other tools](engineers/term-picker.md): a field in any web form that lets people choose a term
- [Give AI assistants the vocabulary](engineers/agents.md): `termloom ai serve`, so Claude Code and other assistants look terms and tables up before they write

## GitHub administrators

- [Set up termloom on company GitHub](admins/company-github.md)
- [Read the doctor report](admins/doctor.md)
- [Upgrade a project](admins/upgrade.md): bring the workflows and the website to a newer termloom
- [Deploy the feedback bot](admins/feedback-bot.md)

## Domain experts

- [Your first five minutes](first-five-minutes.md): five steps on the website, for someone who has
  never seen it.
- [Taking part](domain-experts.md): the page to send to the people you ask for feedback.
