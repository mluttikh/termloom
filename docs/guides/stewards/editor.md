# Use the editor

The editor changes terms through forms: no Turtle, no Git. It runs on the website and on your own
computer.

## On the website

Open `<website>/edit/`, or click **Edit this term** on a term page.

1. **Sign in.** Click *Sign in with GitHub* when the [feedback bot](../admins/feedback-bot.md) offers
   it: nothing to copy or paste, so set it up if you can. Otherwise the page takes you through an
   access token in three steps: *Create a token on GitHub* opens GitHub's form with the name and the
   three permissions already filled in (*Contents* and *Pull requests: read and write*, *Issues:
   read*), you pick the repository and generate it, and you paste it back. The editor checks the
   token before keeping it and says what is wrong if it can't be used: not all of it copied, expired,
   not given this repository, your account can't write to it, or the token lacks a permission the
   editor needs. Then it names the permission and quotes GitHub. In an organization, a new token may
   first need an owner's approval, or authorizing for single sign-on (*Configure SSO* on GitHub's list
   of your tokens). You need write access to the repository.

    ![Signing in to the editor on the website with an access token, in three steps](../../assets/screens/sign-in.png)

    **1** *Create a token on GitHub* opens GitHub's form with the name and permissions filled in.
    **2** What each permission lets the editor do. **3** Paste the token; it is checked before it is kept.

2. **Edit.** Pick a module and a term in the tree, or search. The form has the name, synonyms,
   [search-only names](#search-only-names), definition, [sources](#sources), scope note, [usage rules](usage-rules.md), examples (one each; *+ Add example* for another), [notes](#notes), broader and related terms (type to search), translations, status
   and links. To change many terms at once, use the **table**, the **board** or the actions in
   [Many terms at once](#many-terms-at-once).
   If you go to another term or class before saving, the editor asks whether to save your changes
   first, discard them, or keep editing.
3. **Save.** What you save is your own **draft**: only you see it, and nothing changes on the
   website yet. (Under the hood, your first save creates a branch, `edit/<you>-<time>`, and every
   save is a commit on it.)
4. **Submit for review.** This opens a pull request with all your saves. It gets the checks and a
   [preview](../../concepts/previews.md); when it is merged, the website is updated.

The status bar, at the bottom, says where your changes are, in words: **Published version** (no changes yet),
**Draft · 3 changes**, or **In review · #12**, with a link to the published version while you have a draft or
changes in review. When changes of yours were
accepted in the last two weeks, the editor says so when you open it. **Reviews** in the top bar says
how many proposals wait for a review and opens the [Review room](review-room.md).

**Ask experts to review.** Once your changes are in review, *Changes* shows a message with a link to
the preview's *What changes* page, ready to copy into an email or chat. The people you send it to
click **Looks good** or **Needs a change** next to each change, without a GitHub account (with the
[feedback bot](../admins/feedback-bot.md)); their answers appear as comments on your pull request.

**Open feedback.** The tree shows how much open feedback each term or class has, and the panel beside it lists
it under *Feedback*, with links to answer on GitHub. When you submit, the feedback about what
you changed is listed with checkboxes: ticked feedback is closed when your changes are accepted (the
pull request says *Closes #n*), and the sender is told.

**History.** *History* in the panel beside a term or class lists the earlier changes to it: when, what and by
whom, with your draft's changes marked.

**What the form shows depends on the module's [stage](../../concepts/pipeline.md).** A vocabulary
has names, synonyms, definitions and status; a taxonomy adds the broader term; a thesaurus adds
related terms, search-only names, history notes and links; an ontology gets the *Ontology* tab. The *Articles* tab has the module's
[articles](articles.md#write-one-in-the-editor). A field that a term already uses is
always shown. Pick a module in the sidebar to see its stage and what it still needs for the next one.

**The top says what you are editing.** Beside the name is the term's status, such as *Approved*, as on the
website, and whether it has changes that aren't published yet. The definition comes right after the name.

**A new name keeps the old one.** When you change a term's name, a box under it says *Keep "Pallet" as
another name*, so that people who search for the old name still find the term. Clear it when the old name
was wrong. This is for the name in the default language, and the same happens when you edit the name on the
term's page. In a module's table, which has its own *Other names* column, the old name goes unless you add it
there; the row says so.

**The essentials are open, the rest folded.** *Name and definition*, *Connections* and *Status* are
open. The other sections show one line that says what they hold, such as *Codes · 1 code* or *Other
languages · nl · fr missing*; click one to open it. A section you open stays open next time (kept in
your browser), and a section with a problem opens by itself. The links under the title, or beside the
form on a wide screen, jump to each section. **How this works**, at the right of a section's heading, opens
the part of this guide (or the ontology guide) that explains it.

![The editor's form for a term: the essentials open, the other sections folded to one line](../../assets/screens/editor-form.png)

**1** A section. **2** *How this works* for it. **3** Find a term, a class or an action (⌘K or `/`).
**4** Pick a module; the tree below has its terms, from general to specific. **5** The page as the website will show it, as you
type; the file and the checks are beside it.

The editor checks while you type: a missing name or definition, a name another term in the module
already has, a loop in the hierarchy, related terms in the same branch, malformed links. Each problem
shows under its field once you leave the field, and the line above *Save* links to them. When an
obvious fix exists, it is one click: a broader term that was deprecated offers the term that replaced
it. The line beside *Save* says what is left to do: *Unsaved changes*, *Saved 14:02*, or, when you
click *Save* with nothing changed, *No changes to save*. If you save with problems, a box at the top
lists them, each linked to its field. *Why?* behind a problem opens its rule in the documentation: what is
wrong with it, how to repair it, and often an example. After you
save, it checks the whole project with the same [rules](../../reference/validation-rules.md) as
`termloom validate` and the pull request's checks, and says when what you saved has a problem. (The
SHACL rules and competency questions run in the pull request's checks.)

## Read and Edit

A term, class, property or individual opens on its **page**: the same page as on the website, made from
the files as they are now, including changes that aren't on the website yet. Click **Edit** (or press `E`)
to change it in the form; **Read**, next to the module's name on the form, goes back to the page. The
editor remembers which of the two you used last. People who can only view always see the page.

Edit mode is the page made editable, in the page's order: the name and definition, examples and scope,
connections, *Used by*, other languages, links, status, history. Beside it is the page itself, as you type (see
[The layout](#the-layout)). With another tab open there, or the panel hidden, **In short** under the name says in
plain words what the form now says (*Euro pallet is a kind of Pallet.*), and changes as you type: change
a broader term or a rule and you see what it means before you save. *Used by* lists what else in the
project uses it, to check when you change what it means.

### Connections: the picture

Every page has a picture of what the term, class, property or individual is connected to: its broader
ones above it, its narrower ones below, and beside it what it is related to, its rules (*has shipper:
exactly 1*), the class that models a term, a property's domain and range. A term with little of its own
to show also shows where it sits: the other narrower terms of its broader one, lighter, on its right (at
most five, then *N more narrower terms*), and its other connections on its left. A box says how many
narrower terms it has when they aren't in the picture, such as *Shipping unit · 3 narrower*. A long row
shows its first five and then one box such as *16 more narrower terms*; when the picture would get too wide,
the row is stacked along one line instead, as in an organisation chart. A draft has a small dashed circle
before its name, as on its badge, and the key under the picture says so; a deprecated one says *deprecated*
and is struck through. Broader ones are always above, so the lines between them have no arrowheads. It starts small, at the page's own entity, and you grow it:

- Click a box to select it: under the picture, its status and the first sentence of its definition. **Show
  its connections** adds that one's own neighbours to the picture; **Go to its page** (or a double click)
  opens its page.
- **Centre on it** draws the picture again around the selected box, which slides to its new place, so you
  can walk through the vocabulary without leaving the page. A trail above the picture says where you went:
  **Back to …**, or click any step. **Reset** goes back to the page's own entity.
- A large group is one box, such as *16 more narrower terms*: **Show them all** opens it.
- The buttons above it hide or show kinds of connection (*Related terms*, *Rules*, …). **Reset** puts the
  picture back as it was.
- **−** and **+** zoom by 25%, around the selected box; the number between them says how large the picture is,
  and pressing it shows it at 100%. **Fit** shows the full width, however small. Ctrl or ⌘ and the wheel, or a
  pinch, zoom around the pointer; drag the picture to move around in it. It starts as large as fits, but never
  with text under 11 pixels: a wider one scrolls sideways, starting at the page's own entity.
- With the keyboard: Tab to the picture, then the arrow keys follow the hierarchy: Up to a broader one,
  Down to a narrower one, Left and Right to the one beside it under the same broader one. Where there is
  none, they move to the nearest box in that direction. Enter opens its page, `C` centres the picture on
  it, Space shows its connections and hides them again, `+` and `−` zoom, Escape goes back to the centre. A screen reader
  says each box, how it relates to the centre (*Container, term, broader term*) and how it is connected.
- **The picture in words**, under it, lists every connection shown as a sentence.
- **What changed** (there when you have changes that aren't official yet) shows what your changes do,
  compared with the official version: new terms and connections in green, changed ones in amber,
  removed ones in red with a dashed line. The picture in words says it too, and a removed box has no
  page to go to.

The website has the same picture, as it first appears, with every box a link to its page (and on a phone it
scrolls sideways rather than shrink); pointing at a
box shows its card, as for any link to a term. On a
[preview of a proposal](../../concepts/previews.md) it shows what the proposal does in the same way.

### The definition assistant

Under the definition of a term or class, the editor helps you write it the way books on ontology design
advise: say what kind of thing it is, by its nearest broader term or class, then what sets it apart
from the others of that kind.

- With an empty definition, **Start with "A pallet that …"** fills in the start for you.
- It notes when the definition **uses the name it defines** (or one of its other names): a definition
  should explain the name, not repeat it.
- It reads what the definition says it is a kind of. When that is the broader term, it says so (✓).
  When it is one further up, it suggests the nearest. When it is something else (*A container that …*
  for a term under *Pallet*), it asks whether it is a kind of that, with a button to add it as broader
  term.
- **What sets it apart from the others of its kind** lists the other narrower terms of the same broader
  term, with their definitions.

These are suggestions: they never stop you saving.

## The layout

The editor has fixed places. A **status bar** is at the bottom of the window. On the left it says where your
changes are (*Your files*, *Draft · 3 changes* or *In review*), in the middle whether the open form is saved (*Unsaved changes*,
*Saved 14:02*), and on the right how many problems the module has, as a link to them.

Beside a term, class or individual, a **panel on the right** holds what is about it rather than part of it. Beside a form
it starts with two tabs that follow what you type:

- **Page**: the page as the website will show it. A new term has one as soon as it has a name.
- **File**: the file as it will be saved, in Turtle, and which other files saving changes, such as those of its groups. It is
  read-only; change the file itself for anything the form can't do. The icon in its corner copies the whole
  file, to paste in a message or an AI chat, also before you save. The *Essentials* view leaves this tab out.

Then, also beside a page you read:

- **Checks**: the problems the checks find in it (as `termloom validate` does), with your saved changes.
- **Feedback**: what people asked or suggested about it on the website, with links to answer.
- **Proposals** (on GitHub): proposed changes to it that wait for a review, linking to the Review room.
- **History**: the earlier changes to its file.

So the page itself holds only the term. While *Page* is open, *In short* isn't repeated under the form's name. **Hide** folds the panel into a narrow strip at the right edge; click
the strip to open it again. The editor remembers which you chose. In a narrow window the panel is below the
term instead.

In a window narrower than 760 pixels the sidebar is behind the button with the module's name, such as
**☰ Shipping**, at the start of the top bar. It opens over the page and closes when you pick something, press Escape
or click beside it.

The sidebar names the module at the top: click it (or Tab to it and press Enter), type part of
a module's name, and press Enter to go there. In Read mode, where a term sits (*Shipping › Shipping unit*) and
its actions (*Edit*, *More actions*) share one row above it.

A term's form keeps its **head** in view as you scroll: the name, a **pill** that says where the term is
(*Published*, *Changed in your changes*, *New in your changes*, *Changed · in review*, *Deprecated*; on your
computer *As committed* or *Changed, not committed*), the module with its steward and the term's experts, and
**Pending changes (2)** when proposals of others change it too, which opens them beside the form.

**Show changes**, at the right of the head, marks each field that differs from the published version, saved or
not, with a line beside it and what it was (*Before: …*). A folded section that holds one says *Changed*, and a
line under the name lists them, each a link to the field. It stays on until you turn it off.

The form shows what the term has. A field or section that is empty, and that the rules for terms don't require,
is out of the way: Search-only names, Sources, How to use, Notes, Codes, Related terms, Links and Experts. **+ Add
field**, below the form, lists them; type part of a name and press Enter, and the field appears with the cursor
in it. The terms a term links to (broader, related, replaced by) have a dot for their status (green approved,
amber draft, red deprecated). Click one to see its page in the panel on the right without leaving the form;
*‹* and *›* go to the others of the same list, **Open** goes there, and **Back** or Esc returns to the checks.
Ctrl-click (⌘-click on a Mac) still goes straight to it.

For a quick change you don't need the whole form. In Read mode, a **pencil** on the card (name, definition, other
names), on *How to use* (scope, usage rules) and on *Examples* opens just that part where it is, with **Save** and
**Cancel** beside it. Save checks the term as the form does and saves only its file; Esc or Cancel leaves it as
it was, and **All fields** opens the whole form. A term's other definitions and its other languages are in the
whole form.

**Save, or save and submit.** On GitHub, Save has a small menu beside it: **Save** keeps the change in your
changes, to submit later; **Save and submit…** saves and goes straight on to submitting. The button shows the
one you chose last. Before you submit, **Check your changes** lists what you changed, which fields of each,
with **Change** and **Undo** beside it, and says that nothing is published until a maintainer approves it. Once
your changes are in review, Save says **Save to proposal #12**: what you save is added to it. While the editor
talks to GitHub, the status bar says what it is doing (*Checking that nobody else changed it…*, *Saving on
GitHub…*).

**Essentials or Full.** Under *Your work* on the Workspace, **View** switches between **Full** (every field and
action, the start) and **Essentials**, which shows what most people need to describe a term: its name and
definition, connections, how to use it, examples and status. Essentials keeps *In the ontology*, *Used by*,
*Technical details* and the module field out of the way, unless they hold something for the term. Merge, moving
a branch, changing the identifier and deleting stay in **More actions**, marked *Full view*, and say where to
find them. **What's hidden** lists all of it. ⌘K finds every action in both views, and the choice is yours,
kept in this browser; the editor never switches it for you.

## The Workspace

The editor opens on the **Workspace**. Its **Inbox** says what needs you, in fixed sections, and why each item
is there.

- **Needs your decision**: proposals you were asked to review, and those that change a module you look after
  (you are its steward), longest waiting first. One you approved, or asked changes on, leaves the list until
  its author changes it or asks you again.
- **Needs your fix**: your own proposals that someone asked to change, or whose checks found problems.
- **New from people**: what readers asked or suggested on the website, about what you look after first.
- **Waiting on others**: your own proposals that wait for a review. Folded; click it to see them.

Each item has **Done**, which hides it until something new happens to it, and **Snooze**, which hides it for
three days; both are kept in this browser and can be undone. Press **J** and **K** to move through the items and
Enter to open one. The count on **Workspace** in the top bar is the number of asks from people still open, not
the checks' findings. Proposals show only when the editor works on GitHub; on your computer, the Inbox has the
feedback from the website.

![The Workspace: the Inbox, what the checks find, and your work beside them](../../assets/screens/workspace.png)

**1** The Inbox. **2** *Your work*. **3** How this works.

An item that waits longer than the aim says so. Under the Inbox, *Also waiting for a decision* lists the open
suggestions and pull requests that aren't in it, longest waiting first, with how many working days each has
waited; those past the aim stand out (see
[Waiting too long](approval.md#waiting-too-long)); a pull request opens in the [Review room](review-room.md).

On the right, **Your work** lists the terms and classes you opened last (kept in your browser; the command
palette offers them too), the project's saved views and its modules; a module's page says what it still needs for its next stage. **+ New module**
under them starts a [new module](#add-a-module).

Then come **Suggestions**: what the checks find, a card per kind with a count, worked out from the files as they
are now, with your changes:

- **Errors to fix** and **Warnings**, and under *Problems, by kind* the same grouped by rule;
- **No definition yet**: terms, classes and properties without a definition;
- **Not linked to other terms**: terms and classes with no broader and no narrower ones;
- **Drafts**, **Open feedback**, **Your changes**;
- **No name in** each other language, when the project has several.

Click a card to see the list in *Find and filter*. *Workspace* in the top bar comes back here.

## A module's views

A module has four views, with the same head: its name, then **Overview · Table · Board · Map** just above
what they show.

- **Overview**: its stage and what it still needs for the next one, its guidance, whether it is ready for data
  and AI, and its spreadsheet.
- **Table**: every term in a row, to change several at once.
- **Board**: the terms in a column per status (see [Many terms at once](#many-terms-at-once)).
- **Map**: the terms (or classes) as a picture, from general to specific.

On the right of the head, **+ New term** adds a term, and **More actions** has the rest: *Match with other
vocabularies*, *Find and replace…*, *Download for Excel*, *Download as CSV*, *Import a spreadsheet…* and a
*New from a pattern* for each [pattern](#many-terms-at-once) the project has.

## Find and filter

**Find and filter** (the last line of a search, a Workspace queue, or *Find and filter* in ⌘K) lists
every term, class, property and individual in a table you can narrow down. Tick values on the left: kind, module, status, problems, rule, definition, place in
the hierarchy, missing language, feedback, your changes. Values of one filter add up (*draft* or
*approved*); different filters narrow down together (*draft* and *class*). The number next to a
value is how many you would see if you ticked it. Type in the box above the table to narrow down by
name, other name, identifier or words of the definition, as in ⌘K. The table stays quick with tens of
thousands of rows.

**Copy link** gives a link to exactly this list, for an email or chat.

**Save as a view…** keeps the filters under a name, as a small file in the project,
`views/<name>.json`, so everyone working on it has the view. It is part of your changes, reviewed
like the others, and listed on the Workspace and in ⌘K. Open a saved view and change its filters to
**Update this view**. A view file looks like this:

```json
{
  "title": "Shipping terms without a definition",
  "filters": {
    "module": [
      "shipping"
    ],
    "definition": [
      "missing"
    ]
  },
  "query": ""
}
```

A view can also keep a picture. Under a [Connections picture](#connections-the-picture), **Save as a
view…** keeps it as it is now: its entity, the ones whose connections you showed, and the kinds of
connection you hid. On the [map](#the-map), **Save as a view…** keeps where it is zoomed in and what it
is coloured by. Opening the view shows the picture or the map again as it was saved; change it and
**Update this view**. The website shows them under *Pictures*, each picture on a page of its own, so a
steward can publish "the pallet picture" as a diagram that is reviewed and versioned like the terms:

```json
{
  "title": "Pallets and where they are stored",
  "connections": {
    "focus": "https://example.org/acme/def/pallet",
    "open": [
      "https://example.org/acme/def/pallet-rack-location"
    ]
  }
}
```

A map view has `"map": {"of": "terms", "at": "warehousing", "colour": "status"}` instead: `at` is a
module's id or an entity's IRI. When a picture's entity is renamed or deleted, `termloom validate`
warns (rule `view-target`).

Under every Connections picture, **Copy as Mermaid** copies it as text that GitHub, GitLab and many
wikis draw as a diagram (put it between ` ```mermaid ` and ` ``` ` in Markdown, such as a pull request),
and **Download as SVG** saves it as a picture for a document or slide.

If someone else changed a term while you were editing it, your save is refused and the form shows the
latest version, so no work is overwritten silently.

## Add a term

**+ New term** (or `N`) and **+ Narrower term** open a short panel at the side with four fields: the
name, the definition, the broader term (filled in when you started from a term) and other names (press
Enter after each, as in the full form). Under
them, *In short* reads the term back as you type ("Block pallet is a kind of Pallet"), and terms that
may be the same one are listed. **Add term** saves it as a draft; **Add, then add details** saves it
too and opens the form with every section, where a line at the top says it is saved. *New term with every field* in the command palette opens the full
form at once.

![Adding a term: a short panel with name, definition and broader term](../../assets/screens/quick-add.png){ width="360" }

**1** The name; the panel says when a term with a close name exists. **2** *In short*: how the term
will read. **3** Add it, or add it and fill in more details.

**A term that doesn't exist yet**, typed in a *Broader term* or *Related terms* field, can be made
from there: the last choice is *+ Add "Pallet wrap"*. It opens the same panel with the name filled in;
after *Add term* the new term is linked, and you are still on the form you were filling in.

## Is it there already?

While you type a new term's name (or a new class's), the form lists terms that may be the same one:
with the same words in another order or form (*Containers, shipping* and *Shipping container*), with
that name among their other names, or spelled a letter or two differently. If one of them is what you
mean, add to it (an other name, a better definition) instead of making a second term. The same names
in another module are listed too; the exact same name in the same module can't be saved at all.
Pattern rows get the same warning.

## Terms a definition mentions

A definition often names other terms: "A flat structure that a forklift or pallet jack lifts". On the
website and in Read mode, those names link to the terms' pages (the first time each is named). While
you edit a term, the form lists the terms its definition names that aren't linked to it yet; click one
to add it to the related terms. Its broader and narrower terms aren't listed: they are linked already.

## Sources

**Sources** (`dcterms:source`), under the definition, say where it comes from: a standard (*EN
13698-1:2003*), a contract, a policy, or a web page. Type a text or a web address, one per box; a web
address (starting with `https://`) is saved as a link. The term's page shows them right under its
definition. A source makes a definition easy to check and to keep in line with what it quotes, and adding
or changing one is a minor change.

## Notes

A term's **Notes** section holds what doesn't fit its definition, scope or usage rules, sorted by who
reads it:

- **History** (`skos:historyNote`): what the term used to mean or be called, and when that changed, such
  as *Called skid in the 2019 glossary.* Its page shows these under *History*, above the latest changes.
  Offered from the thesaurus stage on, or when a term has some. Deprecating or renaming a term writes
  one for you.
- **Notes** (`skos:note`): anything else readers should know. Its page shows them under *Notes*.
- **Notes for editors** (`skos:editorialNote`): questions and to-dos for the people who keep the
  vocabulary, such as *Check with the warehouse team whether a half pallet counts.* The editor shows them
  (in the form and in Read mode), and so do reviews, but the website doesn't: not on the term's page,
  in its `.json`, in search or in what AI assistants are given. They are still in the term's file, which
  the website offers for download, so don't write anything there that mustn't be public.

Each is a list of texts, one per box, in each language; *+ Add* adds one. A term's notes in another
language appear in that language's part of *Other languages*. **Change notes** (`skos:changeNote`) from
older files are shown but can't be edited here: Git records each change, with who made it and why.
Adding or changing a note of any kind is a minor change.

## More than one in a language

SKOS lets a term have several definitions or scope notes in one language, and files from elsewhere often
do: an import that split one note in two, or another kind of note filed as a scope note. The editor
shows all of them. The first, in alphabetical order, is in the usual field, as on the website; each other
one has a box of its own under it, marked *More scope notes (English)* or the like, with what you can do:

- **Join into one** puts them together in the field, one after the other, for you to tidy up.
- **Use as the scope note** (or definition) swaps it with the one in the field.
- **Move to notes** makes it one of the term's [notes](#notes), for a text that is no scope note.
- **Delete** removes it.

Until there is one, the form warns, and so does `termloom validate`. How many of each a term may have,
and whether a second one is a warning or an error, is up to the vocabulary's
[rules for terms](rules-for-terms.md), which maintainers change on the editor's *Rules for terms*
screen. Where they allow several, as some vocabularies do for scope notes
(*Includes …*, *Excludes …*), the form shows a list with *+ Add* instead, and no warning.

Two **names** in one language are an error: SKOS allows one name per language. The other box offers
**Make it another name** and **Use as the name**.

A scope note can be given in every language: *Other languages* has a *Scope* field for each. The term's
page shows every definition and scope note, numbered or as a list when there is more than one.

Statements the form has no field for, such as a definition with a source of its own (a blank node), are
listed in words under **Other facts**. They are saved as they are; change them in the file.

## Search-only names

People search with words that aren't right as a name: *palet* for *Pallet*, an old spelling, a word
that is close but not quite the same thing. Put those in **Search-only names**, under *Other names*
(from the thesaurus stage, or when a term has some already). In the file they are `skos:hiddenLabel`.

Searches find the term by them: the website's search box, the editor's Finder, the term picker on
other pages, and AI assistants (`termloom mcp`). The term's page doesn't show them, and a search hit
says it was found by one: *found by "palet"* on the website, *search-only name: palet* in the editor.

A search-only name that is already the term's name or one of its other names can't be saved: the term is
found by those anyway (SKOS keeps the three kinds of name apart). One that is another term's name is
allowed, but the form and `termloom validate` warn: a search would offer both terms. Adding or changing
a search-only name is a minor change. When terms are merged, the merged term's search-only names stay
search-only names of the term it was merged into.

## Codes

A term's **Codes** are what systems and data store for it: `ROAD` for *Road transport*, `XD` for a
cross-dock. Each code belongs to a **code system**, such as *Transport codes*, and means one term in it.
Data tools take their code lists from here: the codes of the terms below *Transport mode* are the
transport codes a database may hold.

Click **+ Add code**, type the code and choose its system. A new row starts in the system the terms
beside it use. To start a new system, choose **New code system…** and give it a name. Saving then also
declares the system in the module's `_scheme.ttl`, in the same change. The form says when:

- the code is already another term's in that system (it can't be saved);
- the terms beside this one, or its broader term, have a code in a system and this one doesn't yet.

The term's page shows its codes. A term's page also shows the codes of its narrower terms next to
their names, so *Transport mode*'s page reads as its code list. The Finder finds a term by its code.
Changing or removing a code is a major change: data may hold the old one. Deprecate a term rather
than give its code to another one.

## Move a term to another module

Choose another **Module** on the form and save. The term keeps its identifier, so links to it keep
working; its file moves to the other module's folder, in one commit, so Git shows it as a move. Its
narrower terms stay where they are: move them one by one if they should go too. A term whose broader
term is in another module is shown at the top of its own module's tree.

## Add a module

A module is an area of the vocabulary with its own folder, stage and steward; it is part of the
project's setup, in `ontology.yaml`. **+ New module**, the last card under *Modules* in the Workspace
(or *New module…* in the command palette), asks for its name, an identifier, a sentence on what it
covers, its stage and its steward. The identifier is made from the name; it becomes the module's web
address (the project's base address and the identifier, as a term's is) and its folder, so it can't be
the identifier of a term, and it is hard to change later.

- In `termloom edit` on your computer, **Make module** adds it as `termloom add-module` does, writes
  `.github/CODEOWNERS` for its steward, and opens the new module's page. Commit the
  changes with Git as usual.
- On the website, where the modules come from the build, **+ Ask for a new module** opens a new GitHub
  issue for the maintainers, filled in with your answers and the commands to run. Submit it there; the
  module shows in the editor once a maintainer has added it and the website is built again.

## Change an identifier

The identifier is the last part of a term's IRI (`acme:road-transport`) and the name of its file. Others
use it: links to its page, data that stores it, other ontologies. So change it only when it is wrong,
and to change the name people see, edit the **Name** instead.

**Change identifier…** under *More actions* (at the bottom of a term's, class's, property's or individual's
form, or next to *Edit* when you read it) asks for the
new identifier and shows what will change. In one change:

- the term moves to the new identifier and file, with everything it says;
- what referred to it refers to the new identifier: narrower terms, classes, rules, SHACL rules and
  saved views;
- the old identifier stays, in its old file, as a short deprecated entry with the same name, which says
  it was renamed and points to the new one. It isn't in the tree, but its page stays, so links keep
  working, and data that uses it learns where it went: the digest marks it as `renamed`.

Example data and the queries of competency questions aren't changed by the editor. An engineer can
run [`termloom rename`](../../reference/commands.md#rename), which changes those too. A deprecated term
keeps its identifier.

## Deprecate a term

**Deprecate…** under *More actions* retires a term that others may already use. Its page stays,
so links to it keep working, and it says the term is no longer to be used. The dialog asks:

- **Deprecated or withdrawn.** *Deprecated*: it was right, but shouldn't be used any more.
  *Withdrawn*: it was proposed, but rejected before it was approved (see
  [Statuses](../../concepts/statuses.md)).
- **Why**, in a sentence. It shows on the term's page, and is kept in its file as a history note
  (`skos:historyNote`), with the date.
- **Replaced by**, if one term replaces it. Its page then says to use that term instead. For a term
  split in two, choose one here, then add the other under *Replaced by* in the term's form: its page
  then says to use one or the other.

Before you confirm, the dialog lists what happens to what points to the term, all in the same change:

- With a replacement, everything that pointed to it points to the replacement instead: its narrower
  terms go under the replacement, and related terms become related to the replacement.
- Without one, its narrower terms go up to its broader term (or to the top of the module), and
  related links to it go.
- Classes that model it, or links from files the editor can't change, stay as they are: the dialog
  names them so you can decide.

Use **Merge into another term…** instead for two terms that mean the same: it also gives the term's names to the
term you keep.

## Delete a term

**Delete term…** under *More actions* deletes a term that was never approved: one you added, or
one that is still a draft in the official vocabulary. Terms that are approved (or deprecated) can't be
deleted, because others may already use them; deprecate them instead (see
[Deprecate a term](#deprecate-a-term)). A term that other terms or classes refer to can't be deleted
either: the editor says which ones, so you can change them first.

## Classes and properties

If your project has an [ontology](../engineers/ontology.md), **Ontology** at the top of the sidebar
shows the module's classes as a tree and its properties as a list. They have forms like terms:

- **A class**: its name and definition, the term it models, its broader classes (*Subclass of*), the classes it
  never overlaps with (*Disjoint with*), a full definition, and its rules (see [below](#rules-and-full-definitions)).
  Rules of broader classes are listed below the class's own, because they apply too.
- **A property**: a *relationship* (it links to things of a class) or a *value* (text, a number, a
  date, ...). Its *Domain* is the class that has it, and its *Range* what it links to, or the kind of value; see
  [Domain and range](../engineers/ontology.md#domain-and-range). Its characteristics, such as *Transitive* and
  *Symmetric*, each say what they mean. *Inverse of*, *Equivalent to* and *Disjoint with* name other properties. A *Property
  chain* gives properties, one after the other, that imply this one: "has vehicle, then has driver" for a shipment's
  driver. A chain may use the same property twice.
- **An individual**: one particular thing, such as the transport mode *Road*. Its classes (*Is a*),
  and its values, a property and a value per line. A relationship links to another individual; a
  value must fit the property, so a date looks like `2026-12-06`. The properties meant for its
  classes are offered first.

A class's form also has **Checks on data (SHACL)**: what data about its members must contain to be accepted,
such as *tracking number: at least 1, at most 1, text*, with a pattern and a message under *More*.
*Start from the rules* drafts them from the class's rules. They are saved as SHACL rules in `shapes/`;
see [Checks on data for a class](../engineers/shacl.md#checks-on-data-for-a-class).

Both have other names and a comment, besides the name and definition.

The fields have the names of the OWL and RDF standards, as in Protégé, with a sentence under each that says what it means.
⌘K finds a field by that name or by an everyday word: *range* and *links to* both lead to *Range*.

**Files written elsewhere.** Ontologies made in Protégé or another tool often say more than the form
has fields for: a full definition (`owl:equivalentClass` with an expression), keys, property chains,
a second comment. The form lists those under **Other facts**, in words, and saves them as they
are; you can remove them, but change them in the file or in an ontology tool. Saving changes only what
you changed. Names may be `rdfs:label` or, the SKOS way, `skos:prefLabel` with `skos:altLabel`; the
editor keeps whichever the file uses. A problem that was already in the file, such as a reference to a
class that isn't in the project, is shown as a warning and doesn't stop you from saving.

On a term's form, **Model as a class** starts a class with the term's names and definitions. On a
class, **+ Property** starts a property used for that class, and **+ Individual** a member of it. Moving, deleting and undoing work as
for terms.

While you type, the editor checks that the class can still have members. It explains it when not,
for example: *This class can never have members: has shipper must have at least 2 Shipper, and at
most 1.* It also tells you when your change makes another class impossible, such as a narrower
class that inherits a rule. These checks are the same as in `termloom validate` (rule
`unsatisfiable-class`); a full OWL reasoner finds more.

**What does this word mean?** Beside sixteen words of the forms, such as *Domain*, *Rules* and *Broader term*, is a question mark. It
says what the word means and what people often miss, with its formal name, such as `rdfs:domain`. *Read more* leads to
[The building blocks of an ontology](../../concepts/building-blocks.md), which explains each in full. What you open stays open, in this browser,
until you close it. `F1` opens or closes it for the field you are in.

**What this change does.** When you change what a class or an individual is a kind of, its rules, what it never
overlaps with, or the domain or range of a property, the form lists what saving would do beyond the statements you changed,
most important first:

- [test cards](../engineers/test-cards.md) whose outcome changes: *The test "No Pallet is a Container"
  now contradicts the ontology.*
- the classes it is now, or no longer, a kind (or member) of: *Pallet is now also a kind of Asset.*
- the rules that come with them: *Every Pallet now also has a rule from Asset: has owner some Person.*
- the classes it now never overlaps with, or may overlap with again
- how many narrower classes and members change with it
- for a property, what now counts as a member because of its domain or range: *Every Shipment with "has carrier" now
  counts as a Road shipment*, so also a shipment by sea

**Why?** under a line gives the steps, numbered, each linked to what it is about: *1. Pallet is a kind
of Container. 2. Pallet and Container never overlap.* Changing only names, definitions or a status
changes none of this, so then the list isn't shown.

### Rules and full definitions

A **rule** says what is true of every member of the class. It is a line: a property, how many
(*at least one*, *only*, *exactly*, *at least*, *at most*, *is* for one particular value, *itself*),
and what: a class, a kind of value, or an individual. A **full definition** says what makes something
a member, and nothing else, such as "Shipment and uses transport mode: Road" for a road shipment.

**Combine…** next to a class turns it into a group: *all of* (this and that), *any of* (this or
that), *not*, *one of these individuals*, or a rule about a property. Next to a kind of value it adds
*limits*: *at least*, *more than*, *at most*, *less than*, a number of characters, or a pattern, such as
"whole number, at least 26". A value property's *Range* has the same limits. Groups can hold classes, rules
and other groups, so the value of a rule can be "Shipper or Consignee". Below each rule, *Means:* says
in a sentence what it says.

**As text** shows the same rule in Manchester syntax, as in Protégé, such as
`hasShipper some (Shipper or Consignee)`. Type in it: names are suggested as you type (Tab or Enter
picks one), and a mistake is explained when you pause. **In words** goes back to the rows. Both edit the
same rule. Rules and definitions you don't change are saved exactly as they were written; parts the
editor has no rows for are shown in words and kept as they are.

**Key** says how to recognise a member: properties whose values together identify a member, such as
a shipment's tracking number. **Disjoint union of** lists kinds that together make up the class
without overlap: every member is exactly one of them. An individual's form has **Same as**, for the
same thing under another name, and **Different from**, for individuals that are surely not this one.

### The map

A module's **Map** view (or *See them on the map* on the ontology's page) shows every term of the
project, or every class, at once. The modules are on the left, then their top terms, and so on to
the right, each as tall as what is below it, so big branches look big and thousands fit on one screen.
It opens at the module you are in.

- Click one to zoom in: its branch fills the height. Click the one on the left, or a name in the path
  above, to go back up. Double-click opens its page. Ctrl or ⌘ and the wheel (or a pinch) zoom too, and
  dragging moves.
- Select one to see its name, status and what it needs, a link to its page, and its
  [Connections picture](#connections-the-picture) under the map.
- **Colour by** shows what needs attention: status, a missing definition, a missing name in one of the
  project's languages, or more than one broader term (the map shows a term under the first of them,
  marked with *). The legend counts each colour; click an entry to pick those out.
- **Find in the map**: type part of a name; Enter goes to the next one found.
- With the keyboard: Tab to the map, then Up and Down go to the one above or below, Right to its first
  narrower one, Left to its broader one; Enter zooms in (or opens the page of one without narrower
  ones), Escape zooms out and Home shows everything again. A screen reader says each one and where it
  is.

With changes that aren't official yet, the map opens on **What changed**: your new terms in green and
the changed ones in amber, compared with the official version, with the removed ones listed above it.

The map is drawn with WebGL, so it stays smooth with tens of thousands of terms. The website has the
same map, at *Map* in its menu.

## Link terms to other vocabularies

Links to the same thing elsewhere let data described with both vocabularies be joined. You add them
as *Links* on a term's form: *Same as* (`skos:exactMatch`), *Close match*, *Broader match*, and so
on. Two tools help find them.

- **Look up**, below the definition on a term's form, searches for the term's name in an
  [external ontology](../engineers/external.md) kept in the project. If the project switched it on, it
  also searches Wikidata or a Skosmos vocabulary. Each result can be used as a starting definition,
  or added as a *Same as* link. Outside services are off unless the project's `ontology.yaml` lists
  them. When they are on, the editor says what it sends before you click.
- **Match with other vocabularies**, under a module's *More actions*, lists every term with its links and, next to
  it, similar names in the vocabulary you compare with. Mark a suggestion as *Same*, *Close* or
  *Broader*, or remove a link with ×. Save once for all of them. For outside services, *Find* looks
  up one term, and *Find all terms without links* looks up the rest.

### AI drafts

If the project switched on [AI suggestions](../engineers/ai.md), the editor on your computer
(`termloom edit`) offers *Draft a definition*, *Suggest other names*, *Suggest a broader term* and
*Draft translations* on a term's form. A draft is marked *AI draft*, and you check it before saving. Feedback drafted by AI is tagged *AI* under *Feedback*. A
draft shows what it would change and what the checks say about it, with **Keep**, **Edit** and
**Discard**; **Compare three drafts** puts three definitions side by side, and other names come as a list
to tick ([more](../engineers/ai.md#in-the-editor-on-your-computer)).

## Many terms at once

These are each saved as one change, so reviewers see them together.

- **Board.** A module's *Board* view shows the module's terms in a column
  per status. Drag a term to another column, or choose its status on the card, to change it. Use it
  to approve a batch of drafts after a review.

    ![The board: the module's terms by status](../../assets/screens/board.png)

- **Merge into another term…** under a term's *More actions*: for two terms that mean the same thing. Choose the term to keep.
  The other one becomes *deprecated*, replaced by the kept term, so its page and links keep working.
  Its names become other names of the kept term (or its name, in a language the kept term has no
  name in). Everything that pointed to it, such as narrower terms, related terms and classes, now
  points to the kept term. Copy anything worth keeping from its definition first.
- **Move with its narrower terms…** under a term's *More actions*: moves the term and all its narrower terms in the
  module to another module, keeping their identifiers.
- **Find and replace…** under a module's *More actions*: in names, other names or definitions, with a preview
  of every change. By default a renamed term keeps its old name as another name, so people still
  find it. Replacements follow the capitals of what was found (*Shipment* → *Consignment*).
- **Work in a spreadsheet:** download a module for Excel and import changed sheets. See
  [Work in a spreadsheet](spreadsheets.md).

## Find anything, and keyboard shortcuts

The search box in the top bar, *Find a term, class or action…* (or **⌘K**, Ctrl+K on Windows and
Linux, or `/`), opens one search for
modules, terms, classes, properties and individuals, and everything the editor can do from where you
are: *New term*, *Board*, *Merge this term into another…*, *Show the Turtle of this term*, another
module, and so on. Type a few letters, choose with the arrow keys, and press Enter. The last line,
*See all n in Find and filter*, opens every match in a table you can filter.

It finds what you type in names, other names, identifiers and definitions, and forgives a typo
(*palet* finds *Pallet*). Exact names come first, then names that start with what you typed, then
the rest; when a hit was found by another name or its definition, it says so. Start with `/` to see
only actions. The box in the sidebar, *Filter this tree*, narrows down the tree the same way.

It also understands what you want to do, in your own words: *retire* finds *Deprecate this term…*,
*synonym* opens the form at *Other names*, *parent* at the broader term, *export* finds the download for
Excel. Without a search it lists what is used most; the rest (deleting, merging, importing, the theme…)
shows up as you type. Each action shows its shortcut, if it has one. After you click *+ New term*,
*Edit* or *Save* a few times, the editor mentions the shortcut once.

**The tree** shows the module's terms (or classes) by their broader ones. A term with several
broader terms is shown under each of them, in italics after the first place. Use the arrow keys in the
tree: up and down to move, right to open a branch, left to close it or go to the broader term. Above
the name of an open term or class, its place in the hierarchy is shown, with each path when it has
several broader ones. The tree stays quick with tens of thousands of terms.

| Key | Does |
| --- | --- |
| ⌘K / Ctrl+K | Find a term, class or action |
| ⌘S / Ctrl+S | Save the open form |
| `/` | Find a term, class or action |
| `N` | New term in this module |
| `E` | Edit the page you're reading |
| `?` | Show the shortcuts |

**Light or dark.** The editor follows your computer's light or dark mode. Type *dark mode* or
*light mode* in ⌘K to choose one, or choose *System · Light · Dark* at the bottom of a page of the
website; your browser remembers it for both. (`termloom edit` on your computer keeps a choice of its own.)

**The Turtle of a term or class.** The *File* tab beside a form (or *Show the file* in ⌘K) shows its file as it will be
saved: see [The layout](#the-layout). For a term, *Other facts* under *Technical details* lists what the file says
that the form has no field for (as the term's page does: see [Other facts](publishing.md#other-facts));
its line says how many there are. Saving keeps them as they are.

## Settings

**Settings**, at the right of the status bar (or ⌘K, *Settings*), has your own choices first and then the project's,
with a search box that finds a setting by any word of its name or what it does.

- **Commonly used**: *Density* (Comfortable, or Compact for more rows in the tree, the table and the board; the
  table's text boxes are one line until you click in one), *Connections picture* (Always, or On request: a
  **Show the picture** button on each page instead), *Form view* (Full or Essentials), *Layout* and *Theme*.
- **Your editor**: *After Save* (on GitHub), *Show changes*, the *Side panel*, and *Show the tips again*.

These are kept in this browser, for you alone. Below them are the project's settings, from `ontology.yaml`: each
with what it does and what it is if not set, and, in `termloom edit`, what the project has set. They are for
everyone who works on the vocabulary, so they change in the file (in a pull request on GitHub); **Open as YAML**
shows it, with *Edit on GitHub* when the editor works there. The [settings reference](../../reference/settings.md)
explains each one.

## Undo saved changes

**Changes** lists the terms, classes and properties you changed, added, moved or deleted. **Undo** next to one puts back its
official version (on your computer: the version of Git's last commit). For a moved term, it puts back
both files. Undo is itself a save, so it is part of your changes until they are submitted.

## On your computer

```bash
termloom edit              # or: termloom edit green-bean
```

The same editor opens at `http://127.0.0.1:8001` and saves straight into the project's files. The top
bar says so once: *Your files*, or *Your files · 3 not committed* when there are changes Git hasn't
recorded yet, with *How to publish* beside it (a link to this part of the guide). Commit and push as usual. *History* comes from Git. *Open feedback* shows when the GitHub CLI is signed in
(`gh auth login`) or `GITHUB_TOKEN` is set.

## What the editor can't do

Change a module's settings once it is made (its stage, steward or folder: change those in `ontology.yaml`),
or annotation properties and axioms about several classes at once (such as
`owl:AllDisjointClasses` in a module's `_ontology.ttl`, which the class's form shows): change those in the files or in
[Protégé](../engineers/protege.md). Of the SHACL rules, the editor changes only a class's checks on
data; change the vocabulary's own rules in `shapes/`. Statements the form doesn't show, such as notes or blank nodes written by
hand, are kept as they are when you save, and listed under [Other facts](#more-than-one-in-a-language).
