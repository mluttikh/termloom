// The place, definition, rules and keys of a class as one text in Manchester syntax, instead of the fields for them.

import { expressionWords } from "./expressions.js";
import { textBox } from "./expressionview.js";
import { markDirty } from "./formview.js";
import { notInText, readRules, rulesText } from "./rulestext.js";
import { editor, O } from "./state.js";
import { $, clone, h, toast } from "./ui.js";

const KEY = "termloom.editor.rules";
export const asText = () => { try { return localStorage.getItem(KEY) === "text"; } catch { return false; } };

/** "Form | Text": how this person sees the rules of every class, remembered in this browser. */
export function rulesSwitch(draw) {
  const text = asText();
  const button = (on, label, title) => h("button", { type: "button", class: on === text ? "on" : "", "aria-pressed": String(on === text), title, onclick: () => {
    if (on === text) return;
    if (editor.unread?.rulesText) { // what is typed is kept, until it is right
      $(".ed-rules-text")?.focus();
      return toast(`Correct the text first. ${editor.unread.rulesText.message}`);
    }
    try { if (on) localStorage.setItem(KEY, "text"); else localStorage.removeItem(KEY); } catch { /* private mode */ }
    editor.rulesText = null;
    draw();
    $(".ed-rules-switch button.on")?.focus();
  } }, label);
  return h("div", { class: "ed-rules-switch" }, h("span", { class: "muted small" }, text ? "Show as" : "Show the place, definition, rules and keys as"),
    h("div", { class: "ed-tabs", role: "group", "aria-label": "Place, definition, rules and keys as" },
      button(false, "Form", "A field for each"), button(true, "Text", "One text in Manchester syntax, as in Protégé")));
}

/** The text, and below it what it can't hold. What is typed stays when the form is drawn again (editor.rulesText). */
export function rulesTextField(form, ro) {
  if (!ro) form.keys = form.keys.filter((k) => k.length);
  if (!editor.rulesText || ro) editor.rulesText = rulesText(O, form);
  const before = [...form.rules, ...form.defined, ...clone([...(editor.original?.rules || []), ...(editor.original?.defined || [])])];
  const area = h("textarea", { class: "ed-input ed-expr-text ed-rules-text", rows: Math.min(24, Math.max(8, editor.rulesText.text.split("\n").length + 2)), wrap: "off", readOnly: ro,
    "aria-label": "Rules in Manchester syntax", placeholder: "SubClassOf:\n    Vehicle,\n    hasDriver some Person" });
  area.value = editor.rulesText.text;
  const box = textBox(area, "rulesText", (text) => {
    editor.rulesText.text = text;
    const { fields, lines } = readRules(O, text, form, before, editor.id);
    Object.assign(form, fields);
    editor.rulesText.lines = lines;
  }, { lines: true });
  const left = h("div", {});
  const drawLeft = () => {
    const { rules, defined, kept } = notInText(O, form);
    const rows = [...rules.map((x) => ["rules", x]), ...defined.map((x) => ["defined", x]), ...kept.map((x) => ["kept", x])];
    left.replaceChildren(...(rows.length ? [h("p", { class: "ed-hint" }, "Not in the text, because it can't be written there. It is saved as it is:"),
      h("ul", { class: "ed-kept" }, rows.map(([list, x]) => {
        const words = x.fixed || x.words || expressionWords(x, (v) => O.name(v));
        return h("li", {}, h("span", {}, words), ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove: ${words}`,
          onclick: () => { form[list] = form[list].filter((y) => y !== x); drawLeft(); markDirty(); } }, "Remove"));
      }))] : []));
  };
  drawLeft();
  return h("div", { class: "ed-field", dataset: { field: "rulesText", name: "The text" } },
    h("p", { class: "ed-hint" }, "Manchester syntax, as in Protégé: ", h("code", {}, "SubClassOf:"), " for broader classes and rules, ", h("code", {}, "EquivalentTo:"), " for a full definition, ",
      h("code", {}, "DisjointWith:"), ", ", h("code", {}, "DisjointUnionOf:"), " and ", h("code", {}, "HasKey:"), ". A comma ends each one but the last."),
    box, left);
}

/** The problems of a class whose rules are shown as text: at the text, with the line. */
export function atTheText(problems, x) {
  if (!x.rulesText) return problems;
  const broken = x.unread?.rulesText;
  return problems.flatMap((p) => {
    const [, kind, k] = /^(rule|defined|key|division)-(\d+)$/.exec(p.field || "") || [];
    if (!kind && !["superclasses", "equivalent", "disjoint"].includes(p.field)) return [p];
    if (broken) return []; // about what the text said before the mistake
    const line = kind && x.rulesText.lines[kind][Number(k)];
    return [{ ...p, field: "rulesText", message: line ? `Line ${line}: ${p.message}` : p.message }];
  });
}
