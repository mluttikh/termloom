// The class-expression builder: a rule or full definition in words or as text (expressions.js), and the checks on
// data (shapes.js) and inherited rules beside it.

import { ExpressionError, expressionWords, facetDatatype, facetWords, incomplete, KEYWORDS, onlyAlone } from "./expressions.js";
import { markDirty as changedForm, markDirty, updateFormState } from "./formview.js";
import { SEVERITIES } from "./shapes.js";
import { editor, O, S, SHP } from "./state.js";
import { NS } from "./turtle.js";
import { focusIn } from "./parts.js";
import { h, markActive, toast } from "./ui.js";
import { picker, SOURCES } from "./widgets.js";
import { an } from "./fields.js";

const HOW = { some: "at least one", only: "only", exactly: "exactly", min: "at least", max: "at most" };

// -- the class-expression builder -----------------------------------------------------------------------

const COUNTED = ["exactly", "min", "max"];
const GROUPS = { and: "all of", or: "any of" };

/** One rule, key or check: a sentence that says it, which opens into its boxes on a click. `say()`: { text, note } as it is now;
 * `whole()`: whether nothing is missing. One that isn't whole is open, and Done then says what it misses. `build(close)` makes the
 * boxes, with the button that closes them. */
export function sentence({ field, name, ro = false, say, whole, build }) {
  const text = h("span", {}), note = h("span", { class: "muted small" });
  const said = h("button", { type: "button", class: "ed-said", "aria-expanded": "false", title: ro ? "Show its parts" : "Change it" }, text, note);
  const close = h("button", { type: "button", class: "ed-btn small", onclick: () => {
    if (!whole()) { editor.touched?.add(field); return updateFormState(); }
    show(false);
    said.focus();
  } }, ro ? "Close" : "Done");
  const box = build(close);
  const el = h("div", { class: "ed-one", dataset: { field, name } }, said, box);
  const show = (open) => { said.hidden = open; box.hidden = !open; };
  el.refresh = () => { const now = say(); text.textContent = now.text; note.textContent = now.note ? ` ${now.note}` : ""; };
  said.onclick = () => { show(true); focusIn(box); };
  el.refresh();
  show(!whole());
  return el;
}

/** A rule, or a full definition, in the class-expression builder: in words (groups of "all of" / "any of" /
 * "not", and rules of property · how many · what), or as text in Manchester syntax. Both views edit the
 * same expression, `holder[key]`; a sentence below says what it means. */
export function expressionBox(holder, key, { ro = false, remove = null, field = "", what = "rule" } = {}) {
  const x0 = holder[key];
  if (x0.fixed || x0.t === "fixed") {
    return h("div", { class: "ed-rule fixed", dataset: { field } }, h("span", {}, x0.fixed || x0.words),
      h("span", { class: "muted small" }, " · kept as written; change it in the file"),
      ro || !remove ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove ${what}`, onclick: remove }, "Remove"));
  }
  let mode = editor.unread?.[field]?.text === undefined ? "words" : "text"; // a text with a mistake stays when the form is drawn again
  const body = h("div", { class: "ed-expr-body" });
  const words = h("p", { class: "ed-expr-words muted small", "aria-live": "polite" });
  const toggle = h("button", { class: "ed-btn link", type: "button", "aria-pressed": "false", title: "Write it in Manchester syntax, as in Protégé" });
  const means = () => ({ text: expressionWords(holder[key], (v) => (v === NS.owl + "Thing" ? "thing" : O.name(v))),
    note: onlyAlone(holder[key], Array.isArray(holder) ? holder : [holder[key]]) ? "Also true of one that has none." : "" });
  const say = () => { const { text, note } = means(); words.textContent = `Means: ${text}. ${note}`; };
  const changed = () => { say(); markDirty(); };
  const redraw = () => { draw(); changed(); };
  function draw() {
    toggle.textContent = mode === "words" ? "As text" : "In words";
    toggle.setAttribute("aria-pressed", String(mode === "text"));
    body.replaceChildren(mode === "words" ? exprNode(holder, key, { ro, changed, redraw, top: true }) : exprText(holder, key, { ro, changed, field }));
    say();
  }
  toggle.onclick = () => {
    if (mode === "words" && O.expressionText(holder[key]) === null) return toast("Part of this is kept as written, so it can't be shown as text.");
    if (mode === "text" && editor.unread?.[field]) { // kept, until it is right
      body.querySelector("textarea").focus();
      return toast(`Correct the text first: ${editor.unread[field].message}`);
    }
    mode = mode === "words" ? "text" : "words";
    draw();
  };
  draw();
  return sentence({ field, name: `A ${what}`, ro, say: means, whole: () => !incomplete(holder[key]) && !editor.unread?.[field],
    build: (close) => h("div", { class: "ed-expr" }, body, h("div", { class: "ed-expr-foot" }, words, h("span", { class: "ed-expr-actions" }, toggle,
      ro || !remove ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove ${what}`, onclick: remove }, "Remove"), close))) });
}

/** One part of an expression in words; `parent[key]` is a class (a string), a group, a "not", "one of" or a rule. */
function exprNode(parent, key, ctx) {
  const { ro, changed, redraw } = ctx;
  const x = parent[key];
  const set = (y) => { parent[key] = y; redraw(); };
  if (typeof x === "string") {
    return h("div", { class: "ed-expr-class" },
      h("div", { class: "ed-rule-value" }, picker(parent, key, { single: true, ro, source: SOURCES.value, onchange: changed })),
      ro ? null : combineMenu(x, set, ctx.top, false, O.isDatatype(x || "-")));
  }
  const t = x.t || "restriction";
  if (t === "and" || t === "or") {
    const items = x.items.map((_, k) => h("div", { class: "ed-expr-item" }, exprNode(x.items, k, { ...ctx, top: false }),
      ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove this part", title: "Remove this part",
        onclick: () => { x.items.splice(k, 1); if (x.items.length === 1) parent[key] = x.items[0]; redraw(); } }, "×")));
    return h("div", { class: "ed-expr-group" },
      h("div", { class: "ed-expr-head" },
        h("select", { disabled: ro, "aria-label": "All or any", onchange: (e) => { x.t = e.target.value; redraw(); } },
          Object.entries(GROUPS).map(([v, w]) => h("option", { value: v, selected: v === t }, w))),
        ro ? null : h("span", { class: "ed-expr-add" },
          h("button", { class: "ed-btn link", type: "button", onclick: () => { x.items.push(""); redraw(); } }, "+ class"),
          h("button", { class: "ed-btn link", type: "button", onclick: () => { x.items.push(newRule()); redraw(); } }, "+ rule"),
          h("button", { class: "ed-btn link", type: "button", onclick: () => { x.items.push({ t: t === "and" ? "or" : "and", items: ["", ""] }); redraw(); } }, `+ ${t === "and" ? "any of" : "all of"}`))),
      items);
  }
  if (t === "not") {
    return h("div", { class: "ed-expr-group not" },
      h("div", { class: "ed-expr-head" }, h("strong", {}, "not"),
        ro ? null : h("button", { class: "ed-btn link", type: "button", onclick: () => set(x.item) }, "Drop the not")),
      h("div", { class: "ed-expr-item" }, exprNode(x, "item", { ...ctx, top: false })));
  }
  if (t === "facets") {
    return h("div", { class: "ed-expr-group" },
      h("div", { class: "ed-expr-head" },
        h("select", { disabled: ro, "aria-label": "Kind of value", onchange: (e) => { x.base = e.target.value; redraw(); } },
          S.datatypeChoices.map(([v, n]) => h("option", { value: v, selected: v === x.base }, n)),
          S.datatypeChoices.some(([v]) => v === x.base) ? null : h("option", { value: x.base, selected: true }, O.name(x.base))),
        h("strong", {}, "with limits"),
        ro ? null : h("button", { class: "ed-btn link", type: "button", onclick: () => set(x.base) }, "Drop the limits")),
      facetRows(() => x.base, x.facets, ro, changed, redraw));
  }
  if (t === "oneOf") {
    const holder = { iris: x.items.filter((i) => i.t === "iri").map((i) => i.v) };
    const values = x.items.filter((i) => i.t !== "iri");
    return h("div", { class: "ed-expr-group" }, h("div", { class: "ed-expr-head" }, h("strong", {}, "one of")),
      values.length ? h("p", { class: "muted small" }, `Values: ${values.map((i) => i.v).join(", ")} (change them as text)`)
        : picker(holder, "iris", { ro, source: SOURCES.individual, onchange: () => { x.items = holder.iris.map((v) => ({ t: "iri", v })); changed(); } }));
  }
  return ruleNode(x, ctx, set);
}

/** A rule: [property] [at least one | only | exactly | at least | at most | is | itself] [n] [what]. */
function ruleNode(r, ctx, set) {
  const { ro, changed, redraw } = ctx;
  const kind = O.items.get(r.prop)?.kind;
  const count = h("input", { class: "ed-input ed-count-input", type: "number", min: 0, step: 1, value: r.n, disabled: ro, "aria-label": "How many",
    oninput: (e) => { r.n = e.target.value === "" ? "" : Number(e.target.value); changed(); } });
  const hows = { ...HOW, value: "is", ...(kind === "datatype" ? {} : { self: "itself" }) };
  const value = () => {
    if (r.how === "self") return null;
    if (r.how === "value") {
      if (kind === "datatype" || (r.value && r.value.t === "lit")) {
        const range = (O.g.objects({ t: "iri", v: r.prop }, NS.rdfs + "range").find((o) => o.t === "iri") || {}).v || "";
        const dt = (r.value && r.value.dt) || (range && O.isDatatype(range) && range !== NS.xsd + "string" ? range : "");
        const kindName = dt ? S.datatypeNames[dt] || dt.split("#").pop() : "text";
        return h("input", { class: "ed-input ed-rule-value", value: r.value ? r.value.v : "", disabled: ro, placeholder: kindName, "aria-label": `Value (${kindName})`,
          oninput: (e) => { r.value = { t: "lit", v: e.target.value.trim(), lang: "", dt }; changed(); } });
      }
      const box = { v: r.value && r.value.t === "iri" ? r.value.v : "" };
      return h("div", { class: "ed-rule-value" }, picker(box, "v", { single: true, ro, source: SOURCES.individual, onchange: () => { r.value = box.v ? { t: "iri", v: box.v } : ""; changed(); } }));
    }
    if (typeof r.value === "string") {
      return h("div", { class: "ed-expr-class ed-rule-value" }, picker(r, "value", { single: true, ro, source: SOURCES.value, onchange: changed }),
        ro ? null : combineMenu(r.value, (y) => { r.value = y; redraw(); }, false, true, !!r.value && O.isDatatype(r.value)));
    }
    return h("div", { class: "ed-expr-nested" }, exprNode(r, "value", { ...ctx, top: false }));
  };
  return h("div", { class: "ed-rule" },
    h("div", { class: "ed-rule-prop" }, picker(r, "prop", { single: true, ro, source: SOURCES.property, onchange: redraw })),
    r.inverse ? h("span", { class: "ed-tag", title: "The rule is about the other direction of the property" }, "the other way round") : null,
    h("select", { disabled: ro, "aria-label": "How many values", onchange: (e) => {
      const was = r.how;
      r.how = e.target.value;
      if ((was === "value") !== (r.how === "value") || r.how === "self") r.value = "";
      redraw();
    } }, Object.entries(hows).map(([v, w]) => h("option", { value: v, selected: v === r.how }, w))),
    COUNTED.includes(r.how) ? count : null,
    value());
}

export const newRule = () => ({ prop: "", how: "some", n: 1, value: "" });

// Limits on a kind of value, in words; texts get lengths and a pattern, other kinds comparisons.
const FACET_CHOICES = { minInclusive: "at least", minExclusive: "more than", maxInclusive: "at most", maxExclusive: "less than",
  minLength: "at least … characters", maxLength: "at most … characters", length: "exactly … characters", pattern: "matching the pattern" };
const TEXT_TYPES = ["string", "normalizedString", "token", "anyURI", "language", "Name", "NCName"].map((n) => NS.xsd + n);
const isText = (base) => TEXT_TYPES.includes(base) || base === NS.rdf + "langString";
const defaultFacet = (base) => (isText(base) ? "maxLength" : "minInclusive");

/** Rows of limits on a kind of value (`base()`): [at least | more than | ... ] [value] ×, and "+ limit". */
export function facetRows(base, facets, ro, changed, redraw, without = []) {
  const fit = (f) => !without.includes(f) && (isText(base()) ? ["minLength", "maxLength", "length", "pattern"] : ["minInclusive", "minExclusive", "maxInclusive", "maxExclusive", "pattern"]).includes(f);
  const rows = facets.map((f, k) => h("div", { class: "ed-expr-item ed-facet" },
    h("select", { disabled: ro, "aria-label": "Limit", onchange: (e) => { f.f = e.target.value; f.v = { ...f.v, dt: facetDatatype(base(), f.f) }; changed(); } },
      Object.entries(FACET_CHOICES).filter(([v]) => fit(v) || v === f.f).map(([v, w]) => h("option", { value: v, selected: v === f.f }, w))),
    h("input", { class: "ed-input", value: f.v ? f.v.v : "", disabled: ro, "aria-label": "Limit value",
      placeholder: f.f === "pattern" ? "^ACME-[0-9]+$" : f.f.endsWith("Length") || f.f === "length" ? "8" : S.datatypeNames[base()] || "value",
      oninput: (e) => { f.v = { t: "lit", v: e.target.value.trim(), lang: "", dt: (f.v && f.v.dt) || facetDatatype(base(), f.f) }; changed(); } }),
    ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove this limit", onclick: () => { facets.splice(k, 1); redraw(); } }, "×")));
  return h("div", { class: "ed-facets" }, rows,
    ro ? null : h("button", { class: "ed-btn link", type: "button", onclick: () => {
      const f = defaultFacet(base());
      facets.push({ f, v: { t: "lit", v: "", lang: "", dt: facetDatatype(base(), f) } });
      redraw();
    } }, "+ limit"));
}

/** "Combine…": turn a class into a group, a "not", a list of individuals or a rule. */
function combineMenu(x, set, top, filler = false, datatype = false) {
  const options = { ...(datatype ? { facets: "with limits: at least, at most, …" } : {}),
    and: "all of: this and…", or: "any of: this or…", not: "not this", oneOf: "one of these individuals", rule: "a rule about a property" };
  if (filler || datatype) delete options.oneOf;
  if (datatype) delete options.rule;
  return h("select", { class: "ed-expr-combine", "aria-label": "Combine", title: "Combine with other classes and rules",
    onchange: (e) => {
      const v = e.target.value;
      e.target.value = "";
      set(v === "facets" ? { t: "facets", base: x, facets: [{ f: defaultFacet(x), v: { t: "lit", v: "", lang: "", dt: facetDatatype(x, defaultFacet(x)) } }] }
        : v === "and" || v === "or" ? { t: v, items: [x, ""] } : v === "not" ? { t: "not", item: x } : v === "oneOf" ? { t: "oneOf", items: [] } : newRule());
    } }, h("option", { value: "", selected: true }, "Combine…"), Object.entries(options).map(([v, w]) => h("option", { value: v }, w)));
}

/** Remember what is wrong with a `text` that couldn't be read, or null. It blocks Save (ontologyview.js ontoProblems): the form still has
 * what the text said before the mistake. `now`: show it already. */
export function unread(field, message, now = true, text = "") {
  if (!editor.unread && !message) return;
  editor.unread ||= {};
  if (message) editor.unread[field] = { message, now, text };
  else delete editor.unread[field];
}

/** The expression as text in Manchester syntax, checked as people type, with names suggested. */
function exprText(holder, key, { ro, changed, field }) {
  const area = h("textarea", { class: "ed-input ed-expr-text", rows: 2, readOnly: ro, "aria-label": "In Manchester syntax", placeholder: "Vehicle and (hasDriver some Person)" });
  area.value = editor.unread?.[field]?.text ?? (O.expressionText(holder[key]) || "");
  return h("div", { class: "ed-expr-textbox" }, textBox(area, field, (text) => { holder[key] = O.parseExpression(text); changed(); }),
    h("p", { class: "ed-hint" }, "Use and, or, not, some, only, value, min, max, exactly, and brackets. Write names as identifiers (hasDriver), prefix:name, or 'in quotes'."));
}

/** A text area for Manchester syntax with names suggested. `read(text)` puts it in the form as soon as it makes sense, or throws an
 * error for people, which shows at `field` after a pause in typing. */
export function textBox(area, field, read, { lines = false } = {}) {
  const menu = h("ul", { class: "ed-suggest", role: "listbox", hidden: true });
  for (const [k, v] of Object.entries({ role: "combobox", "aria-autocomplete": "list", spellcheck: "false" })) area.setAttribute(k, v);
  if (area.readOnly) return h("div", { class: "ed-expr-textwrap" }, area);
  let hits = [];
  let active = 0;
  let last = area.value;
  const before = () => area.value.slice(0, area.selectionStart);
  const word = () => /(?:'[^'\n]*|[\w:.-]*)$/.exec(before())[0];
  const close = () => { menu.hidden = true; hits = []; markActive(area, menu, -1); };
  const pick = (v) => {
    const w = word();
    const name = O.manchesterName(v);
    const at = area.selectionStart - w.length;
    area.value = area.value.slice(0, at) + name + area.value.slice(area.selectionStart);
    area.selectionStart = area.selectionEnd = at + name.length;
    close();
    check(!lines);
  };
  const suggest = () => {
    const w = word().replace(/^'/, "");
    hits = w.length < 2 || KEYWORDS.has(w.toLowerCase()) ? [] : [...S.datatypeChoices.filter(([, n]) => n.startsWith(w.toLowerCase())).map(([v]) => v), ...O.search(w, { limit: 8 })].slice(0, 8);
    if (lines && hits.some((v) => O.manchesterName(v) === w)) hits = []; // the name is there: Enter starts a new line
    active = 0;
    menu.replaceChildren(...hits.map((v, n) => h("li", { role: "option", class: n === active ? "active" : null, onmousedown: (e) => { e.preventDefault(); pick(v); } },
      O.manchesterName(v), h("small", {}, O.name(v)))));
    menu.hidden = !hits.length;
    if (lines && hits.length) { // under the line that is typed
      const { lineHeight, paddingTop } = getComputedStyle(area);
      menu.style.top = `${before().split("\n").length * parseFloat(lineHeight) + parseFloat(paddingTop) - area.scrollTop}px`;
    }
    markActive(area, menu, active);
  };
  let timer = null;
  const check = (now = true) => {
    clearTimeout(timer);
    try {
      read(area.value);
      unread(field, null);
      markDirty();
    } catch (e) {
      if (!e.message || !(e instanceof ExpressionError || e.line)) throw e;
      unread(field, e.message, now || !!editor.unread?.[field]?.now, area.value);
      markDirty();
      const mine = editor;
      if (!now) timer = setTimeout(() => { if (editor === mine && area.isConnected) { unread(field, e.message, true, area.value); updateFormState(); } }, 900);
    }
  };
  area.addEventListener("input", () => { last = area.value; check(false); suggest(); });
  area.addEventListener("blur", () => { setTimeout(close, 100); if (area.value !== last || editor?.unread?.[field]) check(); });
  area.addEventListener("keydown", (e) => {
    if (menu.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
      markActive(area, menu, active);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      pick(hits[active]);
    } else if (e.key === "Escape") close();
  });
  return h("div", { class: "ed-expr-textwrap" }, area, menu);
}

/** "Checks on data (SHACL)": the SHACL property shapes of the class, a row each. Unlike rules (what is true of every
 * member, which a reasoner uses), checks say what data must contain to be accepted. */
export function checksSection(form, ro, name) {
  const box = h("div", { class: "ed-checklist", dataset: { field: "checks" } });
  const blank = () => ({ prop: "", min: "", max: "", value: "", limits: [], values: [], pattern: "", message: "", severity: "", extra: [] });
  const draw = () => {
    box.replaceChildren(...form.checks.rows.map((r, k) => checkRow(r, k, ro, () => { form.checks.rows.splice(k, 1); draw(); markDirty(); })));
    fromRules.hidden = ro || form.checks.rows.some((r) => r.prop || r.fixed); // an empty one, from Add, makes way for them
  };
  const fromRules = h("button", { class: "ed-btn", type: "button", onclick: () => {
    const rows = SHP.fromRules(O, form.iri || O.iriFor("class", editor.id));
    if (!rows.length) return toast("This class has no rules or properties to start from.");
    form.checks.rows.splice(0, form.checks.rows.length, ...rows);
    draw();
    markDirty();
  } }, "Start from the rules");
  draw();
  const where = form.checks.path || `${SHP.dirs[0]}/${editor.id || "…"}.ttl`;
  return h("section", { class: "ed-section" }, h("h2", {}, "Checks on data (SHACL)"),
    h("p", { class: "ed-hint" }, `What data about ${an(name || "member")} must contain to be accepted, for example "tracking number: exactly 1, text". `
      + `Rules say what is true; checks catch mistakes in data. They are SHACL rules, saved in ${where}.`),
    box,
    ro ? null : h("div", { class: "ed-actions-inline" },
      h("button", { class: "ed-btn", type: "button", onclick: () => { form.checks.rows.push(blank()); draw(); markDirty(); } }, "+ Add check"),
      fromRules));
}

/** A check in words: "tracking number: exactly 1, text (at most 20 characters); fails as a warning". */
function checkWords(r) {
  const [min, max] = [r.min, r.max].map((n) => (n === "" || n === undefined ? null : Number(n)));
  const many = min === null && max === null ? "" : min === max ? `exactly ${min}` : max === null ? `at least ${min}` : !min ? `at most ${max}` : `${min} to ${max}`;
  const limits = (r.limits || []).filter((x) => x.v?.v);
  const value = !r.value ? "" : limits.length ? facetWords(r.value, limits.map((x) => [x.f, x.v.v]), (v) => O.name(v)) : O.name(r.value);
  const parts = [many, value, r.values.length ? `one of ${r.values.map((x) => (x.t === "iri" ? O.name(x.v) : x.v)).join(", ")}` : "", r.pattern ? `matching ${r.pattern}` : ""];
  return `${r.prop ? O.name(r.prop) : "…"}: ${parts.filter(Boolean).join(", ") || "anything"}${r.severity ? `; fails as a ${SEVERITIES[r.severity].toLowerCase()}` : ""}`;
}

/** One check: [property] at least [n] at most [n] [class or kind of value], the limits on a value, and in More: the values allowed,
 * a pattern, the message shown when data fails, and how serious it is. */
function checkRow(r, k, ro, remove) {
  const words = h("p", { class: "ed-expr-words muted small", "aria-live": "polite" });
  const markDirty = () => { words.textContent = `Means: ${checkWords(r)}.`; changedForm(); };
  const del = ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": "Remove check", onclick: remove }, "Remove");
  if (r.fixed) {
    return h("div", { class: "ed-rule fixed", dataset: { field: `check-${k}` } }, h("span", {}, r.fixed),
      h("span", { class: "muted small" }, " · kept as written; change it in the file"), del);
  }
  const num = (key, label) => h("label", { class: "ed-inline" }, h("span", { class: "small muted" }, label),
    h("input", { class: "ed-input ed-count-input", type: "number", min: 0, step: 1, value: r[key], disabled: ro, "aria-label": label,
      oninput: (e) => { r[key] = e.target.value === "" ? "" : Number(e.target.value); markDirty(); } }));
  // The values allowed: individuals when the value is a class, otherwise typed text.
  const allowed = h("div", { class: "ed-allowed" });
  const drawAllowed = () => {
    const isClass = r.value && !O.isDatatype(r.value);
    if (isClass) {
      const holder = { iris: r.values.filter((x) => x.t === "iri").map((x) => x.v) };
      allowed.replaceChildren(h("span", { class: "small muted" }, "Only these"),
        picker(holder, "iris", { ro, source: SOURCES.individual, onchange: () => { r.values = holder.iris.map((v) => ({ t: "iri", v })); markDirty(); } }));
    } else {
      const dt = r.value && r.value !== NS.xsd + "string" ? r.value : "";
      allowed.replaceChildren(h("span", { class: "small muted" }, "Only these, separated by commas"),
        h("input", { class: "ed-input", disabled: ro, value: r.values.map((x) => (x.t === "iri" ? O.name(x.v) : x.v)).join(", "), "aria-label": "Allowed values",
          oninput: (e) => { r.values = e.target.value.split(",").map((x) => x.trim()).filter(Boolean).map((v) => ({ t: "lit", v, lang: "", dt })); markDirty(); } }));
    }
  };
  drawAllowed();
  // Limits on a kind of value: at least 0, at most 8 characters.
  if (!r.limits) r.limits = [];
  const limits = h("div", { class: "ed-range-limits" });
  const drawLimits = () => {
    const show = r.value ? O.isDatatype(r.value) : r.limits.length > 0;
    limits.replaceChildren(...(show && (!ro || r.limits.length) ? [h("span", { class: "small muted" }, "Limits"),
      facetRows(() => r.value, r.limits, ro, markDirty, () => { drawLimits(); markDirty(); }, ["pattern"])] : []));
  };
  drawLimits();
  const newValue = () => {
    r.limits.forEach((x) => { x.v = { ...x.v, dt: facetDatatype(r.value, x.f) }; });
    drawAllowed();
    drawLimits();
    markDirty();
  };
  const more = h("details", { class: "ed-check-more", open: !!(r.values.length || r.pattern || r.message || r.severity) },
    h("summary", { class: "small" }, "More"),
    allowed,
    h("label", { class: "ed-inline" }, h("span", { class: "small muted" }, "Pattern"),
      h("input", { class: "ed-input", disabled: ro, value: r.pattern, placeholder: "for example ^ACME-[0-9]+$", "aria-label": "Pattern",
        oninput: (e) => { r.pattern = e.target.value; markDirty(); } })),
    h("label", { class: "ed-inline" }, h("span", { class: "small muted" }, "Message"),
      h("input", { class: "ed-input", disabled: ro, value: r.message, placeholder: "What to tell whoever made the data", "aria-label": "Message",
        oninput: (e) => { r.message = e.target.value; markDirty(); } })),
    h("label", { class: "ed-inline" }, h("span", { class: "small muted" }, "When it fails"),
      h("select", { disabled: ro, "aria-label": "How serious", onchange: (e) => { r.severity = e.target.value; markDirty(); } },
        Object.entries(SEVERITIES).map(([v, w]) => h("option", { value: v, selected: v === r.severity }, w === "Error" ? "Refuse the data (error)" : w === "Warning" ? "Warn" : "Note it")))));
  words.textContent = `Means: ${checkWords(r)}.`;
  return sentence({ field: `check-${k}`, name: "A check", ro, say: () => ({ text: checkWords(r) }), whole: () => !!r.prop, build: (close) => h("div", { class: "ed-check-row" },
    h("div", { class: "ed-rule" },
      h("div", { class: "ed-rule-prop" }, picker(r, "prop", { single: true, ro, source: SOURCES.property, onchange: () => markDirty() })),
      num("min", "at least"), num("max", "at most"),
      h("div", { class: "ed-rule-value" }, picker(r, "value", { single: true, ro, source: SOURCES.value, onchange: newValue }))),
    limits, more,
    h("div", { class: "ed-expr-foot" }, words, h("span", { class: "ed-expr-actions" }, del, close))) });
}

/** Rules of the broader classes, in words: [[owner, words]]. */
export function inheritedRules(v) {
  if (!v) return [];
  const out = [];
  for (const owner of O.ancestors(v)) {
    for (const b of O.g.objects({ t: "iri", v: owner }, NS.rdfs + "subClassOf")) {
      if (b.t === "bnode") out.push([owner, O.describe(b)]);
    }
  }
  return out;
}
