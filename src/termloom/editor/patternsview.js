// Pattern forms: many similar terms or classes at once (patterns.js).

import { fillPattern } from "./patterns.js";
import { E } from "./shared.js";
import { $, failed, h, toast } from "./ui.js";

/** On a module's page: the patterns to make many similar terms or classes with. */
export function patternSection(id) {
  const list = [...E.patterns.values()].filter((x) => x.pattern && (x.pattern.creates === "term" || E.hasOntology(id)));
  if (!list.length || !E.canWrite) return "";
  return h("section", { class: "ed-section" }, h("h2", {}, "Many similar ones at once"),
    h("p", { class: "muted small" }, "Fill in a row per term or class, or paste the rows from a spreadsheet; each is checked before anything is made."),
    h("ul", {}, list.map(({ pattern: pt }) => h("li", {}, h("a", { href: `#pattern=${encodeURIComponent(pt.id)}&in=${id}` }, pt.title),
      pt.description ? h("small", { class: "muted" }, ` · ${pt.description}`) : ""))));
}

// -- pattern forms: many similar terms or classes at once ----------------------------------------------

/** A pattern's form: a row per term or class to make, a column per field; rows can be pasted from a
 * spreadsheet. Every row is checked as you type, as the New form checks it. */
export function renderPattern(id, moduleId) {
  E.renderTree();
  const found = [...E.patterns.values()].find((x) => x.pattern && x.pattern.id === id);
  if (!id || !found) {
    const list = [...E.patterns.values()].filter((x) => x.pattern);
    return $("#ed-content").replaceChildren(h("div", { class: "ed-pattern" }, h("h1", {}, "New from a pattern"),
      list.length ? h("ul", {}, list.map(({ pattern: pt }) => h("li", {}, h("a", { href: `#pattern=${encodeURIComponent(pt.id)}&in=${E.module}` }, pt.title), pt.description ? h("small", { class: "muted" }, ` · ${pt.description}`) : "")))
        : h("p", { class: "muted" }, "The project has no patterns. An engineer adds them as files in patterns/; see Create many terms from a pattern.")));
  }
  const { pattern, problems: broken } = found;
  if (broken.length) return E.renderMessage(pattern.title, `The pattern can't be used: ${broken.join(" ")} (${pattern.path})`);
  const what = pattern.creates === "class" ? "class" : "term";
  const mods = E.S.modules.filter((m) => what === "term" || E.hasOntology(m.id));
  let mod = [moduleId, pattern.module, E.module].find((m) => mods.some((x) => x.id === m)) || (mods[0] && mods[0].id) || "";
  E.setModule(mod);
  const rows = [];
  const body = h("tbody", {});
  const results = h("ol", { class: "ed-pattern-results", "aria-live": "polite" });
  const create = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Create");
  const status = h("p", { class: "ed-review-count", role: "status" });
  // Names to pick from, for the fields that name a term, class, individual or property.
  const choices = {};
  for (const f of pattern.fields) {
    if (f.kind === "text" || choices[f.kind]) continue;
    const names = f.kind === "term" ? [...E.V.terms.values()].map((t) => E.V.label(t.iri))
      : [...E.O.items.values()].filter((i) => (f.kind === "property" ? !["class", "individual"].includes(i.kind) : i.kind === f.kind)).map((i) => E.O.name(i.iri));
    choices[f.kind] = h("datalist", { id: `ed-pattern-${f.kind}` }, [...new Set(names)].sort().map((n) => h("option", { value: n })));
  }
  let plan = { items: [], changes: [] };
  const memo = new Map(); // rows already checked: typing in one row checks only that row again
  const filled = () => rows.map((r) => Object.fromEntries(pattern.fields.map((f) => [f.id, r.inputs[f.id].value]))).map((v, k) => [k, v])
    .filter(([, v]) => Object.values(v).some((x) => x.trim()));
  const update = () => {
    const used = filled();
    plan = fillPattern(E.V, E.O, pattern, used.map(([, v]) => v), { module: mod, memo });
    const bad = plan.items.filter((i) => i.problems.length);
    results.replaceChildren(...plan.items.map((i, k) => h("li", { class: i.problems.length ? "bad" : "ok", value: used[k][0] + 1 },
      h("strong", {}, i.label || "(no name yet)"), i.id ? h("small", { class: "muted" }, ` ${i.id}`) : "",
      i.problems.length ? h("ul", {}, i.problems.map((x) => h("li", {}, x))) : i.notes.length ? h("small", { class: "muted" }, ` · ${i.notes[0]}`) : "")));
    for (const [k, r] of rows.entries()) {
      const at = used.findIndex(([n]) => n === k);
      r.tr.classList.toggle("bad", at >= 0 && plan.items[at].problems.length > 0);
    }
    const n = plan.changes.length;
    create.disabled = !E.canWrite || !n || bad.length > 0;
    create.textContent = `Create ${E.plural(n, what).replace("classs", "classes")}`;
    status.textContent = !used.length ? "Fill in a row for each one to make." : bad.length ? `${E.plural(bad.length, "row")} to fix; nothing is created until every row is right.` : `${E.plural(n, what).replace("classs", "classes")} ready.`;
  };
  const addRow = (values = {}) => {
    const inputs = {};
    const tr = h("tr", {}, h("th", { scope: "row", class: "muted" }, String(rows.length + 1)), pattern.fields.map((f) => {
      const input = h("input", { type: "text", value: values[f.id] || "", "aria-label": `${f.title}, row ${rows.length + 1}`, list: f.kind === "text" ? null : `ed-pattern-${f.kind}`,
        placeholder: f.optional ? "(optional)" : "", oninput: update, onpaste: (e) => paste(e, rows.length, f.id) });
      inputs[f.id] = input;
      return h("td", {}, input);
    }));
    const r = { tr, inputs };
    tr.querySelectorAll("input").forEach((input, c) => { input.onpaste = (e) => paste(e, rows.indexOf(r), pattern.fields[c].id); });
    rows.push(r);
    body.append(tr);
    return r;
  };
  // Rows copied from a spreadsheet: tab-separated, one per line, from the cell pasted into.
  function paste(e, at, fieldId) {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const start = pattern.fields.findIndex((f) => f.id === fieldId);
    text.replace(/\r/g, "").split("\n").filter((l, k, all) => l || k < all.length - 1).forEach((line, k) => {
      const r = rows[at + k] || addRow();
      line.split("\t").forEach((cell, c) => { const f = pattern.fields[start + c]; if (f) r.inputs[f.id].value = cell.trim(); });
    });
    update();
  }
  for (let k = 0; k < 3; k++) addRow();
  create.onclick = async () => {
    if (create.disabled) return;
    E.busy(create, "Creating…");
    const n = plan.changes.length;
    try {
      await E.B.commit(plan.changes, `Add ${E.plural(n, what).replace("classs", "classes")} from the pattern "${pattern.title}"`);
      for (const c of plan.changes) E.V.setFile(c.path, c.text);
      await E.refreshChanges();
      E.reportChecks(plan.changes.map((c) => c.path));
      toast(`Created ${E.plural(n, what).replace("classs", "classes")}.`);
      E.go(what === "class" ? `onto=${mod}` : `module=${mod}`);
    } catch (e) { failed("Nothing was created", e); update(); }
  };
  const moduleSel = h("select", { onchange: () => { mod = moduleSel.value; E.setModule(mod); update(); } }, mods.map((m) => h("option", { value: m.id, selected: m.id === mod }, m.title)));
  $("#ed-content").replaceChildren(h("div", { class: "ed-pattern" },
    h("p", { class: "ed-crumbs" }, h("a", { href: "#pattern" }, "Patterns")),
    h("h1", {}, pattern.title),
    pattern.description ? h("p", { class: "ed-sub" }, pattern.description) : "",
    h("p", { class: "muted small" }, `Each row makes one ${what}: `, h("em", {}, Object.values(pattern.name)[0]),
      `. Type the rows, or copy them from a spreadsheet and paste them into the first cell.`),
    h("label", { class: "ed-inline" }, "Module ", moduleSel),
    ...Object.values(choices),
    h("table", { class: "ed-pattern-table" }, h("thead", {}, h("tr", {}, h("th", {}, ""), pattern.fields.map((f) => h("th", { scope: "col" }, f.title,
      f.hint ? h("small", { class: "muted" }, h("br"), f.hint) : "")))), body),
    h("p", {}, h("button", { class: "ed-btn", type: "button", onclick: () => { addRow().inputs[pattern.fields[0].id].focus(); update(); } }, "Add a row")),
    h("h2", {}, `The ${what === "class" ? "classes" : "terms"}`), status, results,
    h("p", {}, create, E.canWrite ? "" : h("small", { class: "muted" }, " Sign in with write access to create them."))));
  update();
  rows[0].inputs[pattern.fields[0].id].focus();
}
