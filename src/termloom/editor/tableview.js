// The table: a module's terms in rows to edit, and the round trip through a spreadsheet (sheet.js).

import { blobSha } from "./backends.js";
import { followDefinitions } from "./follow.js";
import { Vocabulary } from "./model.js";
import { moduleHead } from "./modulehead.js";
import { facetHash, renderTree } from "./nav.js";
import { NOTHING_TO_SAVE, refreshChanges } from "./saving.js";
import { sheetSection } from "./sheetview.js";
import { B, canWrite, S, setState, V } from "./state.js";
import { $, clone, h } from "./ui.js";

// -- the table ---------------------------------------------------------------------------------------

const TABLE_PAGE = 200; // rows of the table view drawn at a time

export function renderTable(moduleId) {
  renderTree();
  const m = S.modules.find((x) => x.id === moduleId);
  const lang = S.defaultLanguage;
  const order = [];
  const walk = (i, depth) => {
    if (order.some((o) => o.iri === i)) return;
    order.push({ iri: i, depth });
    for (const k of V.childrenOf(i)) if (V.terms.get(k).module === moduleId) walk(k, depth + 1);
  };
  V.roots(moduleId).forEach((r) => walk(r, 0));
  const names = [...V.terms.values()].map((t) => V.label(t.iri));
  const datalist = h("datalist", { id: "ed-term-names" }, [...new Set(names)].sort().map((n) => h("option", { value: n })));
  const rows = [];
  const ro = !canWrite;
  const saveBtn = h("button", { class: "ed-btn primary", type: "button", onclick: saveRows }, "Save changes");
  const status = h("span", { class: "ed-status", role: "status" });
  const updateBtn = () => {
    const n = rows.filter((r) => r.dirty).length;
    if (n && status.textContent === NOTHING_TO_SAVE) status.textContent = "";
    saveBtn.textContent = n ? `Save ${n} change${n > 1 ? "s" : ""}` : "Save changes";
    setState({ editor: n ? { dirty: true, form: { labels: { [lang]: `${n} row(s) in the table` } } } : null });
  };
  // The table lists the other names itself, so a rename here doesn't add the old one: say that it goes.
  const sayOldName = (row) => {
    const was = row.start.label.trim();
    const names = [row.values.label, ...row.values.synonyms.split(";")].map((x) => x.trim().toLowerCase());
    row.msg.classList.add("note"); // no error: a consequence
    row.msg.textContent = was && row.values.label.trim() && !names.includes(was.toLowerCase()) ? `“${was}” goes. To keep it, add it to Other names.` : "";
  };
  // A big module's rows are drawn 200 at a time (5,000 at once took seconds): rows that were never
  // shown can't have changed, so saving only looks at the drawn ones.
  const makeRow = ({ iri: i, depth }) => {
    const t = V.terms.get(i);
    const values = {
      label: t.labels[lang] || "",
      synonyms: V.toForm(i, V.files.get(t.path).triples, moduleId).synonyms[lang]?.join("; ") || "",
      definition: t.definition,
      broader: t.broader.map((b) => V.label(b)).join("; "),
      status: t.status,
    };
    const row = { iri: i, t, values: { ...values }, start: values, dirty: false, tr: null, msg: h("div", { class: "ed-row-msg" }) };
    const edit = (k) => (e) => { row.values[k] = e.target.value; row.dirty = JSON.stringify(row.values) !== JSON.stringify(row.start); row.tr.classList.toggle("dirty", row.dirty); if (k === "label" || k === "synonyms") sayOldName(row); updateBtn(); };
    const cell = (k, opts = {}) => opts.long
      ? h("textarea", { rows: 2, disabled: ro || !t.editable, oninput: edit(k), "aria-label": `${k} of ${V.label(i)}` }, values[k])
      : h("input", { value: values[k], disabled: ro || !t.editable, oninput: edit(k), list: opts.list || null, "aria-label": `${k} of ${V.label(i)}` });
    row.tr = h("tr", {},
      h("td", { style: `padding-left:${6 + depth * 16}px` }, h("a", { href: `#term=${encodeURIComponent(t.id)}`, title: "Open in the form" }, "✎"), " ", cell("label")),
      h("td", {}, cell("synonyms")),
      h("td", { style: "width:36%" }, cell("definition", { long: true })),
      h("td", {}, cell("broader", { list: "ed-term-names" })),
      h("td", {}, h("select", { disabled: ro || !t.editable, onchange: edit("status"), "aria-label": `status of ${V.label(i)}` }, Object.keys(S.statuses).map((k) => h("option", { value: k, selected: k === values.status }, k)))),
      );
    row.tr.lastChild.append(row.msg);
    rows.push(row);
    return row.tr;
  };
  const tbody = h("tbody", {});
  const moreBox = h("p", { class: "ed-more" });
  const showMore = (n = TABLE_PAGE) => {
    tbody.append(...order.slice(rows.length, rows.length + n).map(makeRow));
    const left = order.length - rows.length;
    moreBox.replaceChildren(...(left ? [
      h("span", { class: "muted" }, `Showing ${rows.length.toLocaleString("en")} of ${order.length.toLocaleString("en")} terms. `),
      h("button", { class: "ed-btn", type: "button", onclick: () => showMore() }, `Show ${Math.min(left, TABLE_PAGE)} more`), " ",
      h("a", { href: "#" + facetHash({ title: `${m.title}: all terms`, filters: { module: [moduleId] } }) }, "Find and filter instead")] : []));
  };
  showMore();

  async function saveRows() {
    const todo = rows.filter((r) => r.dirty);
    if (!todo.length) { status.textContent = NOTHING_TO_SAVE; return; }
    saveBtn.disabled = true;
    let ok = 0;
    for (const [n, r] of todo.entries()) {
      status.textContent = `Saving ${n + 1} of ${todo.length}…`;
      r.msg.textContent = "";
      r.msg.classList.remove("note");
      r.tr.classList.remove("failed");
      try {
        const live = await B.read(r.t.path);
        const file = live ? live.text : V.files.get(r.t.path).text;
        V.setFile(r.t.path, file);
        const parsed = V.files.get(r.t.path);
        const form = V.toForm(r.iri, parsed.triples, moduleId);
        const before = clone(form);
        form.labels[lang] = r.values.label.trim();
        form.synonyms[lang] = r.values.synonyms.split(";").map((x) => x.trim()).filter(Boolean);
        form.definitions[lang] = r.values.definition.trim();
        form.status = r.values.status;
        const broader = [];
        for (const name of r.values.broader.split(";").map((x) => x.trim()).filter(Boolean)) {
          const hit = [...V.terms.values()].find((t) => V.label(t.iri).toLowerCase() === name.toLowerCase());
          if (!hit) throw new Error(`Unknown broader term "${name}".`);
          broader.push(hit.iri);
        }
        form.broader = broader;
        const errors = V.check(form, r.t.id).filter((p) => p.level === "error");
        if (errors.length) throw new Error(errors.map((p) => p.message).join(" "));
        const text = V.write(V.applyForm(parsed.triples, form), parsed.prefixes);
        if (text !== file) {
          const changes = await Promise.all(followDefinitions(V, [{ path: r.t.path, text, sha: live ? live.sha : null }])
            .map(async (c) => (c.sha !== undefined ? c : { ...c, sha: await blobSha(V.files.get(c.path).text) })));
          await B.commit(changes, `Change ${Vocabulary.describe(before, form) || "details"} of "${form.labels[lang]}"`);
          for (const c of changes) V.setFile(c.path, c.text);
        }
        r.dirty = false;
        r.start = { ...r.values };
        r.tr.classList.remove("dirty");
        ok++;
      } catch (e) {
        r.tr.classList.add("failed");
        r.msg.textContent = e.message;
      }
    }
    status.textContent = ok === todo.length ? `Saved ${ok} change${ok === 1 ? "" : "s"}.` : `Saved ${ok} of ${todo.length}; see the rows marked red.`;
    saveBtn.disabled = false;
    updateBtn();
    await refreshChanges();
  }

  setState({ editor: null });
  $("#ed-content").replaceChildren(
    moduleHead(moduleId, "table", "Edit several terms at once. Separate several other names or broader terms with semicolons."),
    datalist,
    h("div", { class: "ed-table-wrap" }, h("table", { class: "ed-table" },
      h("thead", {}, h("tr", {}, ["Name", "Other names", "Definition", "Broader term", "Status"].map((x) => h("th", {}, x)))), tbody)),
    moreBox,
    ro ? h("p", { class: "muted" }, "Viewing only.") : h("div", { class: "ed-actions" }, saveBtn, status),
    sheetSection(moduleId));
}
