// Rules for terms: how many of each field a term may have, from the vocabulary's shapes (termrules.js).

import { reportChecks, shapeFiles } from "./checking.js";
import { renderTree } from "./nav.js";
import { DOCS, helpLink } from "./parts.js";
import { refreshChanges } from "./saving.js";
import { B, canWrite, S, V } from "./state.js";
import { FIELD_PATHS, impact, screenRows, writeRules } from "./termrules.js";
import { NS } from "./turtle.js";
import { $, failed, h, toast } from "./ui.js";

/** How many texts or links each term has of the screen's fields, by language: {iri: {path: {lang: n}}}. */
function fieldCounts() {
  const paths = new Set(Object.values(FIELD_PATHS));
  const shapes = new Set(Object.keys(shapeFiles()));
  const out = {};
  for (const t of V.terms.values()) out[t.iri] = {};
  for (const [p, f] of V.files) {
    if (shapes.has(p) || f.error) continue;
    for (const [s, q, o] of f.triples) {
      if (!paths.has(q.v) || !out[s.v]) continue;
      const by = (out[s.v][q.v] ||= {});
      const l = o.t === "lit" ? o.lang || "" : "";
      by[l] = (by[l] || 0) + 1;
    }
  }
  return out;
}

/** The Rules for terms screen: per field, how many a term may have, and whether it needs one, as the shapes say;
 * saved in the shapes (through a pull request, on GitHub). */
export function renderTermRules() {
  renderTree();
  const files = shapeFiles();
  const { rows: before, others } = screenRows(Object.fromEntries(Object.entries(files).map(([p, f]) => [p, f.triples])));
  const wanted = before.map((r) => ({ ...r }));
  const counts = fieldCounts();
  const ro = !canWrite;
  const effects = h("ul", { class: "ed-rules-effects", "aria-live": "polite" });
  const problem = h("p", { class: "ed-error", role: "alert" });
  const save = h("button", { class: "ed-btn primary", type: "submit", disabled: true }, "Save the rules");
  const level = (value, onchange, disabled) => h("select", { disabled: ro || disabled, onchange }, [["error", "Error"], ["warning", "Warning"], ["info", "Note"]]
    .map(([k, label]) => h("option", { value: k, selected: value === k }, label)));
  const bad = () => wanted.find((w) => w.many === "max" && !(Number.isInteger(w.max) && w.max >= 1));
  const update = () => {
    const said = impact(counts, before, wanted);
    effects.replaceChildren(...(said.length ? said.map((x) => h("li", {}, x.words))
      : [h("li", { class: "muted" }, "Nothing yet: change a rule above to see what it means for the terms.")]));
    const wrong = bad();
    problem.textContent = wrong ? `${wrong.name}: give the most as a whole number, 1 or more.` : "";
    save.disabled = ro || !said.length || !!wrong;
  };
  const row = (w) => {
    if (w.fixed) {
      const how = w.many === "one" ? "one per language" : w.many === "max" ? `at most ${w.max}` : "any number";
      return h("tr", {}, h("th", { scope: "row" }, w.name), h("td", {}, how), h("td", {}, w.many === "any" ? "" : w.severity),
        h("td", {}, w.required ? "yes" : "no"), h("td", {}, w.required ? w.requiredSeverity : ""), h("td", { class: "muted small" }, w.fixed));
    }
    const kinds = [...(w.kind === "text" || w.many === "one" ? [["one", "one per language"]] : []), ["any", w.kind === "text" ? "several" : "any number"], ["max", "at most…"]];
    const most = h("input", { class: "ed-input ed-rules-n", type: "number", min: 1, step: 1, value: w.max ?? 1, disabled: ro, hidden: w.many !== "max", "aria-label": `${w.name}: at most how many`,
      oninput: (e) => { w.max = Number(e.target.value); update(); } });
    const ifMore = level(w.severity, (e) => { w.severity = e.target.value; update(); }, w.many === "any");
    const ifMissing = level(w.requiredSeverity, (e) => { w.requiredSeverity = e.target.value; update(); }, !w.required);
    const how = h("select", { disabled: ro, "aria-label": `${w.name}: how many`, onchange: (e) => {
      w.many = e.target.value;
      if (w.many === "max" && !w.max) w.max = 1;
      most.hidden = w.many !== "max";
      most.value = w.max ?? 1;
      ifMore.disabled = ro || w.many === "any";
      update();
    } }, kinds.map(([k, label]) => h("option", { value: k, selected: w.many === k }, label)));
    const need = h("input", { type: "checkbox", checked: w.required, disabled: ro, "aria-label": `${w.name}: required`,
      onchange: (e) => {
        w.required = e.target.checked;
        // Newly required: a warning to start with, so that terms without one don't fail the checks at once.
        if (w.required && !before.find((b) => b.field === w.field).required) { w.requiredSeverity = "warning"; ifMissing.value = "warning"; }
        ifMissing.disabled = ro || !w.required;
        update();
      } });
    return h("tr", {}, h("th", { scope: "row" }, w.name), h("td", {}, h("span", { class: "ed-rules-how" }, how, most)), h("td", {}, ifMore),
      h("td", {}, need), h("td", {}, ifMissing), h("td", {}));
  };
  // The file with the rules for terms (sh:targetClass skos:Concept): where new rules go too.
  const where = Object.keys(files).sort().find((p) => files[p].triples.some(([, q, o]) => q.v === "http://www.w3.org/ns/shacl#targetClass" && o.v === NS.skos + "Concept"))
    || `${((S.shapes && S.shapes.dirs) || ["shapes"])[0]}/vocabulary.ttl`;
  $("#ed-content").replaceChildren(h("form", { class: "ed-rules-page", onsubmit: async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const ns = (S.shapes && S.shapes.ns) || S.baseIri + "shapes/";
    const dir = ((S.shapes && S.shapes.dirs) || ["shapes"])[0];
    const changes = writeRules(files, before, wanted, { ns, dir, write: (triples, prefixes) => V.write(triples, prefixes) });
    if (!changes.length) return toast("Nothing to save.");
    const names = impact(counts, before, wanted).map((x) => x.words.split(":")[0].toLowerCase());
    save.disabled = true;
    try {
      for (const c of changes) { const live = await B.read(c.path); c.sha = live ? live.sha : null; }
      await B.commit(changes, `Change the rules for terms: ${names.join(", ")}`, []);
      for (const c of changes) V.setFile(c.path, c.text);
      await refreshChanges();
      toast(B.kind === "github" ? "Saved in your changes. Submit them for review to make the rules count." : "Rules saved.");
      reportChecks(changes.map((c) => c.path));
      renderTermRules();
    } catch (ex) {
      save.disabled = false;
      failed("Could not save the rules", ex);
    }
  } },
  h("h1", {}, "Rules for terms", helpLink("Rules for terms")),
  h("p", { class: "ed-sub" }, "How many of each field a term may have, and which it needs. The form follows these rules, and so do the checks. ",
    "They are SHACL rules in ", h("code", {}, where), ", so other tools read them too. ",
    ro ? (B ? "You can't change this vocabulary." : "Sign in to change them.") : B.kind === "github" ? "A change goes into your changes, for review." : "A change is saved in that file."),
  h("table", { class: "ed-rules-table" },
    h("thead", {}, h("tr", {}, ["Field", "How many", "If more", "Required", "If missing", ""].map((x) => h("th", { scope: "col" }, x)))),
    h("tbody", {}, wanted.map(row))),
  h("p", { class: "muted small" }, "A missing value is a warning in the form at most, so a term can be saved before it is complete; the checks on a pull request report it as the rule says."),
  h("h2", {}, "What this changes"), effects, problem,
  h("div", { class: "ed-actions" }, save),
  others.length ? h("details", { class: "ed-rules-others" }, h("summary", {}, `Other rules for terms (${others.length}), which this screen leaves as they are`),
    h("ul", {}, others.map((o) => h("li", {}, o.id ? h("code", {}, o.id.replace(/^.*[/#]/, "")) : "A rule without a name", ": ", o.words))),
    h("p", { class: "muted small" }, "Change them in the file; see ", h("a", { href: DOCS + "guides/engineers/shacl/", target: "_blank", rel: "noopener" }, "Write SHACL rules"), ".")) : null));
  update();
}
