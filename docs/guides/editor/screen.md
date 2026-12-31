# Find your way on the screen

The editor has fixed places:

| Where | What |
| --- | --- |
| **Top** | The [Workspace](workspace.md), *Reviews* (how many proposals wait), *Changes*, and the search box |
| **Left** | The module, and the tree with its terms or classes |
| **Middle** | The term: its page, or the form |
| **Right** | What is *about* the term: the preview, problems, feedback, history |
| **Bottom** | The status bar: where your changes are, whether the form is saved, how many problems the module has, and [Settings](#settings) |

In a narrow window, the tree is behind the button with the module's name, and the panel is below the term.

## Read and Edit

A term opens on its **page**, the same as on the website, with your saved changes in it. **Edit** (or `E`)
opens the form, and **Read** goes back. The editor remembers which of the two you used last. If you can only
view, you always see the page.

**For a quick change**, click a pencil on the page: on the card (name, definition, other names), on *How to
use*, or on *Examples*. Only that part opens, with **Save** and **Cancel**. **All fields** opens the whole
form.

## What the form shows

It has the order of the page. *Name and definition*, *Connections* and *Status* are open. Each other section
is one line that says what it holds, such as *Codes · 1 code*. Click it to open it; it stays open next time. A
section with a problem opens by itself.

The list of parts goes to a part in one click, and says how much is in it, such as *Rules 3*. It is one line below the name, which you can
scroll sideways, and it stays in view. Hide the page beside the form in a wide window, and the list is beside the form instead.

Not everything is there:

- **Empty fields** are out of the way, on every form; what a definition can't do without, such as *Sources*, stays. **Add**, below the form,
  has a button for the ones used most, such as *Code* or *Rule*, and *Another field…* finds the others, also by
  everyday words. So does ⌘K.
- **The *Ontology* tab** is there when the module's [aim](../../concepts/pipeline.md#the-aim-of-a-module) is an
  ontology, or when it has classes. Every field of a term is there in every module.
- **The *Sources* tab** lists what your definitions and articles rest on. [More about sources](../stewards/sources.md)
- **Essentials or Full.** *Full* has every field and action. *Essentials* has what most people need to
  describe a term, and leaves out *+ The class*, *Used by*, *Technical details*, the module and the *File*
  tab. In that view, **More actions** marks merging, moving a branch, changing the identifier and deleting as
  *Full view*. Choose under *View* on the Workspace. *What's hidden* lists it all, and ⌘K finds every action
  in both.

**The head** stays in view as you scroll. It says whether the term is published, changed or in review, and has
its module, steward and experts. **Pending changes (2)** means that proposals of others change it too.

**Below the form** are *Save*, *Undo changes* and **More actions**: add a narrower term, copy the identifier, see the page on the
website, merge, deprecate and delete.

**Show changes**, at the right of the head, marks each field that differs from the published version, with
what it was.

**A dot beside a linked term** is its status: green for approved, amber for draft, red for deprecated. Click
the term to see its page at the right, without leaving the form. Ctrl-click (⌘-click on a Mac) goes there.

*Used by* lists what else in the project uses the term. Look at it before you change what a term means.

## The panel at the right

| Tab | What it has |
| --- | --- |
| **Page** | Beside a form: the page as the website will show it, as you type |
| **File** | Beside a form: the file as it will be saved, in Turtle, and which other files change with it. The icon in its corner copies it. You can't edit it here |
| **Checks** | The problems that `termloom check` finds in it |
| **Feedback** | What people asked or suggested on the website, with links to answer |
| **Proposals** | Changes to it that wait for a review |
| **History** | Earlier changes: what, when and by whom, with those of your draft marked |

**Hide** folds the panel to a strip at the edge. Click the strip to open it. When the *Page* tab isn't open,
*In short* under the name says what the form now says, in plain words.

The *Articles* tab of a module has its [articles](../stewards/articles.md#write-one-in-the-editor).

## What a word means

Beside sixteen words of the forms, such as *Domain*, *Rules* and *Broader term*, is a question mark. It says
what the word means, what people often miss, and its formal name, such as `rdfs:domain`. *Read more* leads to
[The building blocks](../../concepts/building-blocks.md). `F1` does the same for the field you are in. What
you open stays open, in this browser, until you close it.

## Settings

Open **Settings** at the right of the status bar. The box at the top finds a setting by any word.

**Your own** are kept in this browser, for you alone:

- *Density*: *Compact* shows more rows in the tree, the table and the board.
- *Connections picture*: always, or only when you click **Show the picture**.
- *Form view*, *Layout*, *After Save*, *Show changes*, *Side panel*, and *Show the tips again*.
- *Theme*: light, dark, or as your computer. The website uses the same choice. `termloom edit` on your
  computer has its own.

**The project's** are below them, with what each does. They are for everybody, so they change in the file
`ontology.yaml`. **Open as YAML** shows it. The [settings reference](../../reference/settings.md) explains
each.
