// Read mode: a term, class or individual as on the website (page.js), with a pencil on the parts that can be edited in
// place.

import { articleSection, fillArticleSection, writeAction } from "./articleparts.js";
import { termActions } from "./termactions.js";
import { usedBy, usesOf } from "./datause.js";
import { pictureSaving } from "./facetsview.js";
import { dataPlaces } from "./formview.js";
import { renderInspector } from "./inspectorview.js";
import { BAND } from "./lens.js";
import { lensView } from "./lensview.js";
import { load } from "./loading.js";
import { go, inForm, pageCtx, pageHash, renderTree, setReading, termUrl } from "./nav.js";
import { entity, pageHtml } from "./page.js";
import { copyLink, moreMenu } from "./parts.js";
import { picturesOnRequest, remember, slowWay } from "./prefs.js";
import { changesNow } from "./saving.js";
import { B, canWrite, changed, dataUse, O, provenance, S, setState, V } from "./state.js";
import { $, failed, h, icon, toast, wireCopy } from "./ui.js";

/** Read mode: the entity page (page.js), as the website shows it, built from the files as they are now,
 * with this editor's own additions: Edit, the open feedback and the history of the file. */
export function renderPage(v) {
  setState({ editor: null });
  setReading(v);
  remember(v);
  renderTree();
  const d = entity(V, O, v, { provenance, editorial: true }); // editors read their notes here; the website doesn't show them
  const kind = d.kind;
  const editable = canWrite && (kind === "term" ? V.terms.get(v).editable : kind === "group" ? V.groups.get(v).editable : O.items.get(v).editable && ["class", "object", "datatype", "individual"].includes(kind));
  const inData = usesOf(dataUse, v);
  const article = h("div", { class: "ed-page" });
  article.innerHTML = pageHtml(d, {
    ...pageCtx(), views: true,
    moduleHref: (m) => `#${kind === "term" || kind === "group" ? "module" : "onto"}=${encodeURIComponent(m.id)}`,
    history: null, file: d.path, source: V.files.get(d.path)?.text || "",
    slots: { connections: '<div class="lens-slot"></div>', inData: inData.length ? '<div class="ed-in-data"></div>' : "" },
    articles: articleSection(v),
  });
  fillArticleSection(article, v, { editable });
  article.querySelector(".ed-in-data")?.append(h("h2", {}, "In data"),
    ...inData.map((u) => h("div", {}, u.places.length ? `${u.label}:` : `${usedBy(u)}.`, dataPlaces([u]))));
  const slot = article.querySelector(".lens-slot");
  const lens = slot && lensView(V, O, v, { href: pageCtx().href, go: (k) => go(pageHash(k)), diff: changed.size ? changesNow : null, context: true, band: BAND, ...pictureSaving() });
  if (lens && picturesOnRequest()) slot.replaceWith(h("button", { class: "ed-btn small", type: "button", onclick: (e) => e.currentTarget.replaceWith(lens) }, "Show the picture"));
  else if (lens) slot.replaceWith(lens);
  else if (slot) { if (slot.previousElementSibling?.textContent === "Connections" && kind !== "term") slot.previousElementSibling.remove(); slot.remove(); }
  for (const b of article.querySelectorAll("button.copy")) b.addEventListener("click", () => { navigator.clipboard?.writeText(b.dataset.copy); toast("Copied."); });
  wireCopy(article);
  const site = kind === "term" ? termUrl(d.id) : `${S.siteUrl || "../"}${kind === "individual" ? "i" : kind === "group" ? "g" : "o"}/${encodeURIComponent(d.id)}.html`;
  const bar = h("div", { class: "ed-page-bar" },
    editable ? h("button", { class: "ed-btn primary", type: "button", title: "Edit (E)", onclick: (e) => { slowWay(e, "edit"); go(`${pageHash(v)}&edit`); } }, icon("pencil"), "Edit") : null,
    moreMenu(kind === "term" && editable ? [writeAction(v), ...termActions(v, (run) => inForm(v, run))]
      : kind === "group" ? [editable ? { label: "Delete group…", run: () => load("group").then((x) => x.askDeleteGroup(v), (e) => failed("Could not delete the group", e)) } : null, { label: "Copy link", run: copyLink }]
      : [editable ? writeAction(v) : null, { label: "Copy link", run: copyLink }]),
    h("a", { href: site, target: "_blank", rel: "noopener", class: "small" }, "View on the website", icon("external-link", { end: true })),
    !canWrite && !B ? h("span", { class: "muted small" }, ["Viewing only. ", h("a", { href: "#signin" }, "Sign in"), " to make changes."]) : null);
  const crumbs = article.querySelector(".crumbs");
  if (crumbs) { bar.prepend(crumbs); bar.classList.add("ed-page-head"); } // where you are, then the actions
  $("#ed-content").replaceChildren(bar, article);
  renderInspector(v, d.path);
  if (kind === "term" && editable && B) {
    sectionPencils(article, v);
    if (!d.sources.length && !d.quotedFrom?.length && !d.deprecated) askSource(article, v);
  }
}

// -- editing one part of a term from Read mode (partview.js) ------------------------------

/** The parts of a term's page that a pencil edits in place: where it is on the page, and its name. */
const PAGE_PARTS = [[".card-top", "the name and definition"], ["section.usage", "how to use it"], ["section.examples", "the examples"]];
const edit = (v, name, el) => load("part").then((x) => x.editPart(v, name, el), (e) => failed("Could not open the fields", e));

/** On a term without a source, for who can change it: that there is none, and the way to add one here. */
function askSource(article, v) {
  const line = h("div", { class: "ed-no-source small" }, h("span", { class: "muted" }, "Source: none yet · "),
    h("button", { type: "button", class: "ed-btn link small", onclick: () => edit(v, "the sources", line) }, "Add a source"));
  article.querySelector(".card-lead > .definition")?.after(line);
}

/** A pencil on each part of the page that can be edited in place. */
function sectionPencils(article, v) {
  for (const [at, name] of PAGE_PARTS) {
    const el = article.querySelector(at);
    if (!el) continue;
    const head = el.querySelector(":scope > h2");
    const pencil = h("button", { type: "button", class: "ed-btn small ed-pencil", "aria-label": `Edit ${name}`, title: `Edit ${name} here`,
      onclick: () => edit(v, name, el) }, icon("pencil"), "Edit");
    if (head) head.append(pencil); else el.prepend(pencil);
  }
}
