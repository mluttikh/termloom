# See how terms are connected

*For everybody, on the website and in the editor.*

**Connections**, on every page, shows one term and what is around it. Click in it to walk through the vocabulary.
For the whole vocabulary there is a list: *Terms*, *By subject*, on the website.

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

## Save a picture

- **For a document or slide:** **Download as SVG**.
- **For a pull request or wiki:** **Copy as Mermaid** copies it as text that GitHub, GitLab and many wikis
  draw. Put it between ` ```mermaid ` and ` ``` `.
- **For the website:** **Save as a view…** keeps the picture as it is now. The website shows it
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

When the term of a picture is renamed or deleted, `termloom check`
warns (`view-target`).
