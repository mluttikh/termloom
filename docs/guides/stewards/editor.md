# Use the editor

*For everybody who changes terms, on the website or on your own computer.*

The editor changes terms through forms: no Turtle, no Git. It runs on the website and on your own computer.
This page takes you through one change, from start to finish. After it is a
[list of all tasks](#what-do-you-want-to-do).

## Your first change

1. **Open it.** Click **Edit this term** on a term's page, or go to `<website>/edit/`. On your computer, run
   `termloom edit` ([how](../editor/save-and-submit.md#on-your-computer)).
2. **Sign in** (on the website only; see [below](#sign-in)). You need write access to the repository.
3. **Go to a term.** Pick a module and a term in the tree at the left, or press `/` and type a part of its
   name. It opens as a page, the same as on the website.
4. **Edit.** Click **Edit** (or press `E`) for the form. Beside it you see the page as it will be, while you
   type. The form checks what you write, and says below a field what is wrong and often how to repair it.
5. **Save.** What you save is your own **draft**. Only you see it, and nothing changes on the website yet.
6. **Submit for review**, when your draft is ready. Somebody looks at it, and after their approval the
   website is updated ([more](../editor/save-and-submit.md)).

In a project without words, the editor on your computer begins with three choices: write the first words, bring a list from a
spreadsheet, or look at an example.

On your own computer, *Save* changes the project's files, and *Changes* [proposes them](../editor/save-and-submit.md#propose-your-changes) on GitHub.

![The editor's form for a term: the essentials open, the other sections folded to one line](../../assets/screens/editor-form.png)

**1** A section. **2** *Explanations*, for every field. **3** Find a term, a class or an action (⌘K or `/`). **4**
Pick a module; the tree below has its terms, from general to specific. **5** The page as the website will show
it, as you type; the file and the checks are beside it.

**A field that is empty explains itself.** Click **Explanations**, below the name, to see what the filled ones are for as well.
Then each section has *How this works* too, which opens the guide about it. Your browser remembers the choice. Do you wonder
what a word means? Click the question mark beside it.

## What do you want to do?

Not sure? Open a module: [*What to do next*](../../concepts/pipeline.md#what-to-do-next) on its page names the most useful tasks.

**Terms**

- [Add a term](../editor/add-a-term.md): and write a good definition
- [Add codes, notes and sources](../editor/describe-a-term.md): also names that only a search uses, and more
  than one definition
- [Link to other vocabularies](../editor/link-vocabularies.md): the same thing elsewhere
- [Rename, move, merge or retire a term](../editor/retire-a-term.md): without breaking what uses it
- [Work on a whole module](../editor/whole-module.md): many terms at once, or a new module

**Classes and properties**

- [Make classes and properties](../editor/classes-and-properties.md): and individuals
- [Write rules and full definitions](../editor/rules-and-definitions.md): and see what a change does

**Every change**

- [Save, submit and undo](../editor/save-and-submit.md): from draft to website, also from your own computer

**The screen**

- [The Workspace](../editor/workspace.md): what needs your attention
- [Find terms](../editor/find.md): search, filters, saved views and keyboard shortcuts
- [See how terms are connected](../editor/connections.md): the picture of a term and what is around it
- [Find your way on the screen](../editor/screen.md): panels, what the form shows, and settings

## Sign in

Click *Sign in with GitHub* when the [feedback bot](../admins/feedback-bot.md) offers it. There is nothing to
copy or paste, so set the bot up if you can.

Otherwise you use an access token, in three steps:

1. *Create a token on GitHub* opens GitHub's form with the name and the three permissions already filled in:
   *Contents*, *Pull requests* and *Issues* (read and write). With a token that may only read issues, everything works except
   [deciding on a suggestion](suggestions.md).
2. Pick the repository there, and generate the token.
3. Paste it in the editor.

![Signing in to the editor on the website with an access token, in three steps](../../assets/screens/sign-in.png)

**1** *Create a token on GitHub* opens GitHub's form with the name and permissions filled in. **2** What each
permission lets the editor do. **3** Paste the token; it is checked before it is kept.

The editor checks the token before it keeps it, and says what is wrong if it can't be used: not all of it
copied, expired, not for this repository, no write access, or a permission that is missing. In an
organization, a new token may first need an owner's approval, or authorizing for single sign-on: *Configure
SSO* in GitHub's list of your tokens.

## What the editor can't do

Some things you change in the files, or in [Protégé](../engineers/protege.md):

- a module's aim, steward or folder, once the module is made: in `ontology.yaml`
- annotation properties
- statements about several classes at once, such as `owl:AllDisjointClasses` in a module's `_ontology.ttl` (a
  class's form does show them)
- your vocabulary's own SHACL rules, in `shapes/`. The editor does change the
  [rules for terms](rules-for-terms.md) and a class's
  [checks on data](../engineers/shacl.md#checks-on-data-for-a-class).

What the form has no field for, such as a blank node written by hand, is kept as it is when you save. The form
lists it under [Other facts](../editor/describe-a-term.md#other-facts).
