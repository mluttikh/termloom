// The board: a module's terms by status, dragged from one to the other.

import { ConflictError } from "./backends.js";
import { E } from "./shared.js";
import { $, failed, h, notice, toast } from "./ui.js";

const BOARD_PAGE = 50; // cards per board column drawn at a time

// -- the board: terms by status -----------------------------------------------------------------------

const STATUS_HELP = { draft: "Still being worked on.", approved: "Agreed and ready to use.", deprecated: "No longer to be used.", withdrawn: "Taken back; it was never right." };

export function renderBoard(moduleId) {
  E.renderTree();
  E.editor = null;
  const m = E.moduleOf(moduleId);
  const terms = E.V.sortByLabel([...E.V.terms.values()].filter((t) => t.module === moduleId).map((t) => t.iri));
  const statuses = Object.keys(E.S.statuses);
  const other = terms.filter((i) => !statuses.includes(E.V.terms.get(i).status));
  const card = (i) => {
    const t = E.V.terms.get(i);
    const ro = !E.canWrite || !t.editable;
    const move = ro ? null : h("select", { class: "ed-card-move", "aria-label": `Status of ${E.V.label(i)}`,
      onchange: (e) => setStatus(i, e.target.value) },
      statuses.map((k) => h("option", { value: k, selected: k === t.status }, k[0].toUpperCase() + k.slice(1))));
    return h("li", { class: "ed-card", draggable: ro ? null : "true", dataset: { iri: i },
      ondragstart: (e) => { e.dataTransfer.setData("text/plain", i); e.dataTransfer.effectAllowed = "move"; } },
      h("a", { href: `#term=${encodeURIComponent(t.id)}` }, E.V.label(i)), E.feedbackBadge(i),
      t.definition ? h("p", { class: "small muted" }, t.definition.length > 110 ? t.definition.slice(0, 108) + "…" : t.definition)
        : h("p", { class: "small muted" }, h("em", {}, "No definition yet.")),
      E.changed.has(t.path) ? h("span", { class: "ed-tag" }, "changed") : null, move);
  };
  const column = (k, title, list) => h("section", { class: "ed-col", dataset: { status: k },
    ondragover: (e) => { if (E.canWrite && k) { e.preventDefault(); e.currentTarget.classList.add("over"); } },
    ondragleave: (e) => e.currentTarget.classList.remove("over"),
    ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove("over"); const i = e.dataTransfer.getData("text/plain"); if (i && E.V.terms.get(i)?.status !== k) setStatus(i, k); } },
    h("h2", {}, title, " ", h("span", { class: "muted small" }, String(list.length))),
    h("p", { class: "small muted" }, STATUS_HELP[k] || "Without a status."),
    pagedCards(list));
  // A column shows 50 cards at a time; dragging onto a column works whatever it shows.
  const pagedCards = (list) => {
    const ul = h("ul", {});
    const more = h("p", { class: "ed-more" });
    let shown = 0;
    const step = () => {
      ul.append(...list.slice(shown, shown + BOARD_PAGE).map(card));
      shown = Math.min(list.length, shown + BOARD_PAGE);
      more.replaceChildren(...(shown < list.length ? [h("button", { class: "ed-btn", type: "button", onclick: step }, `Show ${Math.min(BOARD_PAGE, list.length - shown)} more of ${list.length.toLocaleString("en")}`)] : []));
    };
    step();
    return h("div", {}, ul, more);
  };
  $("#ed-content").replaceChildren(
    E.moduleHead(moduleId, "board", E.canWrite ? "The terms by status. Drag a term to another column, or choose its status on the card, to change it; each change is saved at once." : "The terms by status."),
    h("div", { class: "ed-board" },
      statuses.map((k) => column(k, k[0].toUpperCase() + k.slice(1), terms.filter((i) => E.V.terms.get(i).status === k))),
      other.length ? column("", "No status", other) : null));
}

/** Change a term's status (the board): read the file as it is now, change only the status, save. */
async function setStatus(iriValue, status) {
  const t = E.V.terms.get(iriValue);
  const name = E.V.label(iriValue);
  try {
    const live = await E.B.read(t.path);
    if (live && live.text !== E.V.files.get(t.path)?.text) E.V.setFile(t.path, live.text);
    const f = E.V.files.get(t.path);
    const form = E.V.toForm(iriValue, f.triples, t.module);
    if (form.status === status) return E.route();
    const before = form.status;
    form.status = status;
    const text = E.V.write(E.V.applyForm(f.triples, form), f.prefixes);
    await E.B.write(t.path, text, live ? live.sha : null, `Change status of "${name}" from ${before || "none"} to ${status}`);
    E.V.setFile(t.path, text);
    await E.refreshChanges();
    const undo = before ? { label: "Undo", run: () => setStatus(iriValue, before) } : null; // a move is quickly made by mistake
    toast(status === "deprecated" ? `"${name}" is deprecated. Say on its form which term replaces it.` : `"${name}" is now ${status}.`, { action: undo });
    E.reportChecks([t.path]);
  } catch (e) {
    e instanceof ConflictError ? notice(`"${name}" was changed elsewhere in the meantime; try again.`, true) : failed("Could not change the status", e);
  }
  E.route();
}
