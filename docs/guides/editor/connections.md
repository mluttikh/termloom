# See how terms are connected

There are two pictures. **Connections**, on every page, shows one term and what is around it. **The map**
shows a whole module or project at once. Click in either to walk through the vocabulary.

## Connections: the picture

Broader terms are above, and narrower ones below. Beside it is what else it is connected to: related terms,
rules (*has shipper: exactly 1*), the class that models it, or a property's domain and range.

A term with few connections also shows where it sits: the other narrower terms of its broader one, lighter, at
its right. A box such as *16 more narrower terms* stands for a long row, and *Shipping unit · 3 narrower* for
what isn't in the picture. A draft has a small dashed circle, and a deprecated term is struck through.

**Walk around in it:**

- Click a box to select it. Under the picture are its status and the start of its definition.
- **Show its connections** adds what is around that one. **Show them all** opens a box that stands for a row.
- **Centre on it** draws the picture around it. A trail above the picture says where you went, and
  **Back to …** goes back.
- **Go to its page**, or a double click, opens its page.
- The buttons above the picture hide kinds of connection, such as *Rules*. **Reset** puts everything back.

**See what your changes do:** with a draft, *What changed* compares the picture with the official version. New
is green, changed is amber, and removed is red with a dashed line.

**Zoom** with **−** and **+**, with Ctrl or ⌘ and the wheel, or with a pinch. **Fit** shows all of it. Drag to
move around. A picture that is wider than its place scrolls sideways at first.

**The picture in words**, under it, says every connection as a sentence.

??? note "With the keyboard or a screen reader"

    Tab to the picture. Then the arrow keys follow the hierarchy: Up to a broader one, Down to a narrower one,
    Left and Right to the one beside it. Where there is none, they go to the nearest box in that direction.
    Enter opens its page, `C` centres the picture on it, Space shows and hides its connections, `+` and `−`
    zoom, and Escape goes back to the centre. A screen reader says each box, how it relates to the centre
    (*Container, term, broader term*) and how it is connected.

The website has the same picture, with a link to a page behind each box. Where it doesn't fit, as on a phone, the website
shows it in one column: broader ones at the top, then everything it connects to, one under the other. An arrow to a box
means that this one points to it, and an arrow from a box that it points to this one. On a
[preview](../../concepts/previews.md) it shows what the proposal does.

## The map

Open a module and choose **Map**. It shows every term of the project, or every class, at once. The modules are
at the left, and each step to the right is narrower. A branch is as tall as what is in it, so you see at once
where most terms are.

- Click one to zoom in, and the one at the left to go back up. A double click opens its page. Dragging moves
  the map.
- Select one to see its status, what it needs, and its [Connections picture](#connections-the-picture).
- **Colour by** shows what needs attention: status, a missing definition, a missing name in a language, or
  more than one broader term. The map shows such a term once, marked with *. Click a colour in the legend to
  pick those out.
- **Find in the map**: type a part of a name. Enter goes to the next one.

With a draft, the map opens on *What changed*, with your new terms in green and changed ones in amber. The
removed ones are listed above it. The website has the same map, at *Map* in its menu.

??? note "With the keyboard or a screen reader"

    Tab to the map. Up and Down go to the one above or below, Right to its first narrower one, and Left to its
    broader one. Enter zooms in, or opens the page of one without narrower ones. Escape zooms out, and Home
    shows everything. A screen reader says each one and where it is.

## Save a picture

- **For a document or slide:** **Download as SVG**.
- **For a pull request or wiki:** **Copy as Mermaid** copies it as text that GitHub, GitLab and many wikis
  draw. Put it between ` ```mermaid ` and ` ``` `.
- **For the website:** **Save as a view…** keeps the picture, or the map, as it is now. The website shows it
  under *Pictures*, on a page of its own. It is a file in the project, so it is reviewed and has versions, as
  terms do. To change it, open it and choose **Update this view**.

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

A view of the map has `"map": {"of": "terms", "at": "warehousing", "colour": "status"}` instead. `at` is a
module's id or the address of a term. When the term of a picture is renamed or deleted, `termloom validate`
warns (`view-target`).
