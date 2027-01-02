// A project without modules: what to do first. Write the first words, bring a list, or look at an example. The words go
// in a module, which is made with them, so nobody has to know what a module is before the first word.

import { slugify } from "./model.js";
import { load } from "./loading.js";
import { mayChange, newModule } from "./nav.js";
import { busy } from "./parts.js";
import { B, canAddModule, canWrite, S, setState, V } from "./state.js";
import { $, h, icon, plainError } from "./ui.js";

const EXAMPLE = "https://mluttikh.github.io/acme-logistics-demo/";
const SHOWN = 8; // rows of a list to look at before it is added

const page = (...parts) => $("#ed-content").replaceChildren(h("div", { class: "ed-welcome ed-start" }, ...parts));

/** The screen for #start=words, #start=list, or the choice between them.
 * @param {string} [how] */
export function renderStart(how) {
  if (S.mode === "local" && canWrite && how === "words") return writeWords();
  if (S.mode === "local" && canWrite && how === "list") return bringList();
  const choice = (title, text, to) => h("li", {}, h("a", to, h("strong", {}, title), h("span", {}, text)));
  const example = choice("Look at an example", "The finished vocabulary of a logistics company, on its website.", { href: EXAMPLE, target: "_blank", rel: "noopener" });
  if (S.mode === "local" && canWrite) return page(
    h("h1", {}, "Which words does your team argue about?"),
    h("p", { class: "ed-sub" }, "Start with those. A name and one sentence each is enough. You can sort, link and improve them later."),
    h("ul", { class: "ed-starts" },
      choice("Write the first words", "A name and what it means, for two or three words.", { href: "#start=words" }),
      choice("Bring a list", "From Excel or another spreadsheet, or a column that you paste.", { href: "#start=list" }), example));
  page(h("h1", {}, "There are no words here yet"),
    h("p", { class: "ed-sub" }, "Words go in a module: a part of the vocabulary with its own subject, such as shipping. So that comes first."),
    canAddModule() ? h("p", {}, h("button", { type: "button", class: "ed-btn primary", onclick: () => { if (mayChange()) newModule(); } }, "Ask for the first module"))
      : h("p", { class: "muted" }, "Someone who may change this vocabulary can make it."),
    h("ul", { class: "ed-starts" }, example));
}

/** What both ways share: the subject, the button, and what is wrong. `rows()` gives the table to import, the number of its
 * first row, and how many words it has.
 * @param {{rows: () => Promise<{table: string[][], firstRow: number}>, count: () => number}} from */
function adder({ rows, count }) {
  const subject = h("input", { class: "ed-input", name: "subject", value: S.title, autocomplete: "off", oninput: () => changed() });
  const notes = h("div", { "aria-live": "polite" });
  const add = h("button", { class: "ed-btn primary", type: "submit" });
  const words = () => { const n = count(); return n ? `Add ${n === 1 ? "this word" : `these ${n} words`}` : "Add these words"; };
  let made = ""; // the module, when saving the words failed after it was made
  const editor = { group: true, dirty: false, subject: () => "this list", save, saveBtn: add };
  setState({ editor });
  function changed() {
    editor.dirty = count() > 0;
    add.textContent = words();
    add.disabled = false;
    notes.replaceChildren();
  }
  const problem = (lead, list = []) => notes.replaceChildren(h("p", { class: "ed-start-problem" }, lead),
    list.length ? h("ul", { class: "ed-import" }, list.slice(0, 20).map((x) => h("li", {}, x)), list.length > 20 ? h("li", { class: "muted" }, `and ${list.length - 20} more`) : null) : "");

  async function save() {
    const title = subject.value.trim();
    if (!title) { problem("Say what these words are about."); subject.focus(); return; }
    if (!count()) { problem("Write or paste at least one word."); return; }
    busy(add, "Adding…");
    let provisional = null;
    try {
      const { listedIds, planImport } = await load("sheet");
      const { table, firstRow } = await rows();
      let id = made || slugify(title);
      if (!made) {
        const taken = listedIds(table);
        while (taken.has(id)) id += "-words"; // a module and a term can't have one web address
        provisional = { id, title, iri: S.baseIri + id, path: `vocab/${id}`, steward: "", layout: "flat", aim: "", description: "" }; // to work out the files before anything is made
        S.modules.push(provisional);
      }
      const plan = planImport(V, table, id, firstRow);
      if (plan.problems.length) return problem("Nothing was added yet. Change this first:", plan.problems);
      if (!made) {
        made = (await B.addModule({ id, title, aim: "", description: "", questions: [], steward: B.login ? `@${B.login}` : "" })).id;
        provisional = null;
      }
      await B.commit(plan.changes.map((c) => ({ ...c, sha: null })), plan.message);
      editor.dirty = false;
      location.hash = `module=${encodeURIComponent(id)}`;
      location.reload(); // the settings and the files, with the new module
    } catch (e) {
      problem(`The words couldn't be added: ${e.status === 400 && e.github ? e.github : plainError(e)}`);
    } finally {
      if (provisional) S.modules.splice(S.modules.indexOf(provisional), 1);
      if (editor.dirty) { add.disabled = false; add.textContent = words(); }
    }
  }
  const form = (title, sub, ...body) => {
    page(h("p", { class: "small" }, h("a", { href: "#" }, "← Another way to start")), h("h1", {}, title), h("p", { class: "ed-sub" }, sub),
      h("form", { onsubmit: (e) => { e.preventDefault(); save(); } }, ...body,
        h("label", { class: "ed-field" }, h("span", {}, "What are these words about?"),
          h("span", { class: "ed-hint" }, "They go together in a part of the vocabulary with this name, a module. You can add more modules later."), subject),
        notes, h("div", { class: "ed-actions" }, add)));
    changed();
  };
  return { form, changed };
}

/** Write the first words: rows with a name and what it means. */
function writeWords() {
  /** @type {{name: HTMLInputElement, means: HTMLTextAreaElement}[]} */
  const lines = [];
  const list = h("div", { class: "ed-start-rows" });
  const addLine = () => {
    const n = lines.length + 1;
    const name = h("input", { class: "ed-input", autocomplete: "off", "aria-label": `Word ${n}`, placeholder: n === 1 ? "Pallet" : "", oninput: () => changed() });
    const means = h("textarea", { class: "ed-input", rows: 2, "aria-label": `What word ${n} means`, placeholder: n === 1 ? "A flat platform on which goods are stacked, so that a forklift can move them." : "", oninput: () => changed() });
    lines.push({ name, means });
    list.append(h("div", { class: "ed-start-row" }, name, means));
    return name;
  };
  const { form, changed } = adder({
    count: () => lines.filter((x) => x.name.value.trim() || x.means.value.trim()).length,
    rows: async () => ({ table: [["label", "definition"], ...lines.map((x) => [x.name.value, x.means.value])], firstRow: 1 }),
  });
  for (let i = 0; i < 3; i++) addLine();
  form("Write the first words", "A sentence says what kind of thing it is, and what makes it different. Leave it empty if you don't agree on it yet.",
    h("div", { class: "ed-start-row ed-start-head", "aria-hidden": "true" }, h("span", {}, "Word"), h("span", {}, "What it means")), list,
    h("p", {}, h("button", { class: "ed-btn", type: "button", onclick: () => addLine().focus() }, "+ Another word")));
  lines[0].name.focus();
}

/** Bring a list: paste it, or choose a file. What was understood shows under it. */
function bringList() {
  /** @type {string[][]} */
  let rows = [];
  let file = ""; // the file that the rows are from, or "" for what is pasted
  const filled = (r) => r.some((c) => (c || "").trim());
  const paste = h("textarea", { class: "ed-input", rows: 8, name: "list", spellcheck: "false", "aria-label": "Your list",
    placeholder: "Pallet\nCrate\nDelivery van", oninput: () => read() });
  const input = h("input", { type: "file", accept: ".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hidden: true,
    onchange: () => { const f = input.files[0]; input.value = ""; if (f) readFile(f); } });
  const skip = h("input", { type: "checkbox", onchange: () => draw() });
  const seen = h("div", { class: "ed-start-seen", "aria-live": "polite" });
  let sheet = null; // sheet.js, once it is loaded
  const table = () => sheet.listAsSheet(rows, skip.checked);
  const { form, changed } = adder({ count: () => (sheet ? table().table.slice(1).filter(filled).length : 0), rows: async () => table() });

  async function read() {
    const [s, { readPasted }] = await Promise.all([load("sheet"), load("workbook")]);
    sheet = s;
    file = "";
    rows = paste.value.trim() ? readPasted(paste.value, sheet.isHeading) : [];
    draw();
  }
  async function readFile(f) {
    try {
      const [s, { readTable }] = await Promise.all([load("sheet"), load("workbook")]);
      sheet = s;
      rows = await readTable(new Uint8Array(await f.arrayBuffer()));
      file = f.name;
      paste.value = "";
      draw();
    } catch (e) {
      seen.replaceChildren(h("p", { class: "ed-start-problem" }, `Could not read ${f.name}: ${e.message}`));
    }
  }
  function draw() {
    changed();
    const known = rows.length > 0 && sheet.isHeading(rows[0]);
    if (!rows.some(filled)) return seen.replaceChildren(...(file ? [h("p", {}, `${file} has no words in its first sheet.`)] : []));
    const { table: t } = table(), words = t.slice(1).filter(filled);
    const left = known ? sheet.unknownColumns(t[0], S) : [];
    seen.replaceChildren(
      h("h2", {}, `${words.length} word${words.length === 1 ? "" : "s"}${file ? ` in ${file}` : ""}`),
      known ? h("p", { class: "ed-hint" }, "The first row has the names of the columns.")
        : h("label", { class: "ed-start-skip" }, skip, " The first row is a heading, not a word"),
      h("div", { class: "ed-table-wrap" }, h("table", { class: "ed-start-table" },
        h("thead", {}, h("tr", {}, t[0].map((c, i) => h("th", { scope: "col" }, known ? c : ["Word", "What it means"][i])))),
        h("tbody", {}, words.slice(0, SHOWN).map((r) => h("tr", {}, t[0].map((_, i) => h("td", {}, r[i] || ""))))))),
      words.length > SHOWN ? h("p", { class: "muted small" }, `and ${words.length - SHOWN} more`) : "",
      left.length ? h("p", { class: "ed-hint" }, `termloom doesn't know ${left.length > 1 ? "the columns" : "the column"} ${left.join(", ")}, so ${left.length > 1 ? "they are" : "it is"} left out.`) : "",
      !known && rows.some((r) => r.slice(2).some((c) => (c || "").trim()))
        ? h("p", { class: "ed-hint" }, "Only the first two columns are used. To bring more, give the columns a heading that termloom knows, such as name, definition, synonyms and broader.") : "");
  }
  form("Bring a list", "Paste it from Excel or from a text, with one word on each line. A second column can say what each word means.",
    h("div", { class: "ed-field" }, paste),
    h("p", {}, h("button", { class: "ed-btn", type: "button", onclick: () => input.click() }, icon("upload"), "Or choose a file…"), input, h("span", { class: "muted small" }, " Excel (.xlsx) or CSV")),
    seen);
  paste.focus();
}
