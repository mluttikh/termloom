# Find terms

*For everybody who uses the editor.*

There are three ways: the search box when you know a word, the tree when you know where it is, and *Find and
filter* for a list, such as all drafts without a definition.

## Search

Press **⌘K** (Ctrl+K on Windows and Linux) or `/`, or click the box in the top bar. Type a few letters, choose
with the arrow keys, and press Enter.

- It finds terms, classes, properties, individuals and modules: by name, other name, identifier, code and
  definition. It forgives a typo: *palet* finds *Pallet*. When something other than the name matched, it says
  what.
- It also finds **actions**, in your own words. *Retire* finds *Deprecate this term…*, *synonym* opens the
  form at *Other names*, and *export* finds the download for Excel. Start with `/` to see only actions.
- The last line, *See all n in Find and filter*, opens all results as a list.

## The tree

At the left are the module's terms or classes, from general to specific. A term with several broader terms is
under each of them, in italics after the first. *Filter this tree* makes it shorter. With the arrow keys: up
and down move, right opens a branch, and left closes it or goes to the broader term.

The grey number beside a term says how many terms are below it, at every level. The number in a coloured mark is how much
open feedback it has.

## Find and filter

This is a table of every term, class, property and individual, which you narrow down. Open it from ⌘K, or by
clicking a card on the Workspace.

Tick values at the left, such as kind, module, status, rule or missing language. Two values of one filter add
up: *draft* or *approved*. Different filters narrow down: *draft* and *class*. The number beside a value is
how many you would see. The box above the table searches in what is left.

**Copy link** gives a link to exactly this list, for an email or chat.

## Save a view

**Save as a view…** keeps the filters under a name, for everybody who works on the project. It is a file,
`views/<name>.json`, so it is a part of your changes and is reviewed with them. You find it on the Workspace
and in ⌘K. To change it, open it, change the filters, and choose **Update this view**.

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

A view can also keep [a picture](connections.md#save-a-picture).

## Keyboard shortcuts

| Key | Does |
| --- | --- |
| ⌘K / Ctrl+K, or `/` | Find a term, class or action |
| ⌘S / Ctrl+S | Save the open form |
| `N` | New term in this module |
| `E` | Edit the page you're reading |
| `F1` | Explain the field you are in |
| `J` / `K` | The next or previous item in the Inbox |
| `?` | Show the shortcuts |
