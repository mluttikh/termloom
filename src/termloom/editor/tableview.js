// The table: a module's terms in rows to edit, and the round trip through a spreadsheet (sheet.js).

import { Vocabulary } from "./model.js";
import { moduleHead } from "./moduleview.js";
import { facetHash, renderTree } from "./nav.js";
import { busy } from "./parts.js";
import { commitAll, NOTHING_TO_SAVE, refreshChanges, saveFirst } from "./saving.js";
import { columnHelp, exportSheet, planImport, sentence } from "./sheet.js";
import { B, canWrite, isDirty, S, setState, V } from "./state.js";
import { $, clone, h, icon, notice } from "./ui.js";
import { readTable, toCsv, writeXlsx } from "./workbook.js";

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
          await B.write(r.t.path, text, live ? live.sha : null, `Change ${Vocabulary.describe(before, form) || "details"} of "${form.labels[lang]}"`);
          V.setFile(r.t.path, text);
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

// -- the spreadsheet round trip -------------------------------------------------------------------------

export function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h("a", { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "Work in a spreadsheet": download the module's terms, and import a changed sheet. */
export function sheetSection(moduleId) {
  const xlsx = () => download(`${moduleId}.xlsx`, writeXlsx(exportSheet(V, [moduleId]), columnHelp(S)),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const csv = () => download(`${moduleId}.csv`, toCsv(exportSheet(V, [moduleId])), "text/csv;charset=utf-8");
  const input = h("input", { type: "file", accept: ".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hidden: true,
    onchange: () => { const f = input.files[0]; input.value = ""; if (f) importSheet(moduleId, f); } });
  return h("section", { class: "ed-section ed-sheet" }, h("h2", {}, "Work in a spreadsheet"),
    h("p", { class: "ed-hint" }, "Download the terms, change them in Excel (or give the file to someone who knows the subject), add rows for new terms, and import the file again. Only the cells that changed change the terms."),
    h("div", { class: "ed-actions" },
      h("button", { class: "ed-btn", type: "button", onclick: xlsx }, icon("download"), "Download for Excel"),
      h("button", { class: "ed-btn link", type: "button", onclick: csv }, "or as CSV"),
      canWrite ? h("button", { class: "ed-btn", type: "button", onclick: () => input.click() }, icon("upload"), "Import a spreadsheet…") : null, input));
}

async function importSheet(moduleId, file) {
  if (isDirty()) return saveFirst();
  let plan;
  try {
    plan = planImport(V, await readTable(new Uint8Array(await file.arrayBuffer())), moduleId);
  } catch (e) {
    return notice(`Could not read ${file.name}: ${e.message}`, true);
  }
  const dlg = $("#ed-dialog");
  const close = h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, plan.problems.length || !plan.items.length ? "Close" : "Cancel");
  const parts = [h("h2", {}, `Import ${file.name}`)];
  if (plan.notes.length) parts.push(h("ul", { class: "small muted" }, plan.notes.map((n) => h("li", {}, n))));
  const list = (xs) => h("ul", { class: "ed-import" }, xs.slice(0, 60).map((x) => h("li", {}, x)), xs.length > 60 ? h("li", { class: "muted" }, `and ${xs.length - 60} more`) : null);
  if (plan.problems.length) {
    parts.push(h("p", {}, "Nothing was imported. Fix these rows in the sheet and import it again:"), list(plan.problems), h("div", { class: "ed-actions" }, close));
  } else if (!plan.items.length) {
    parts.push(h("p", {}, `No changes: the sheet's ${plan.unchanged} terms are as they are now.`), h("div", { class: "ed-actions" }, close));
  } else {
    const what = plan.message.replace(/^Import a spreadsheet: /, "");
    const apply = h("button", { class: "ed-btn primary", type: "button", onclick: async () => {
      busy(apply, "Saving…");
      await commitAll(plan.changes, plan.message, `Imported: ${what}.`);
    } }, `Import: ${what}`);
    parts.push(h("p", {}, `${what[0].toUpperCase()}${what.slice(1)}:`), list(plan.items.map(sentence)),
      h("p", { class: "small muted" }, B.kind === "github"
        ? "This is saved as one change in your draft. Submit your changes for review when you're done; reviewers see each term's changes."
        : "The terms' files in your project folder are changed. Commit them on a branch and open a pull request, as usual."),
      h("div", { class: "ed-actions" }, apply, close));
  }
  dlg.replaceChildren(...parts);
  if (!dlg.open) dlg.showModal();
}
