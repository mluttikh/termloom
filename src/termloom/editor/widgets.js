// The parts forms are made of: chips, lists of texts, sources, notes, examples and the picker of terms or classes.

import { oneSided, whereWords } from "./contrasts.js";
import { fieldNamed, TITLES } from "./fields.js";
import { isWebAddress, LINK_KINDS, textsOf } from "./model.js";
import { itemHref } from "./nav.js";
import { KIND_NAMES } from "./ontology.js";
import { termTexts } from "./page.js";
import { atStage, canWrite, editor, langName, moduleTitle, O, S, V } from "./state.js";
import { markDirty, peek, quickAdd, renderForm } from "./termview.js";
import { NS } from "./turtle.js";
import { h, markActive } from "./ui.js";
import { length, LIMITS } from "./usage.js";

// -- form widgets --------------------------------------------------------------------------------------

export function chips(form, lang, ro, key = "synonyms", what = "Other names") {
  return chipList((form[key] ||= {})[lang] ||= [], { ro, label: `${what} (${langName(lang)})` });
}

/** One control for several values, everywhere: a chip each, added with Enter (or ; or ,), removed with its × or
 * Backspace; a pasted text is split at `split`. `list` is changed in place, then `onchange` runs (markDirty, for the open form). `tidy` turns what
 * was typed into the value to keep, or "" with `invalid` saying why it can't be kept (it stays in the box). */
export function chipList(list, { ro = false, label, placeholder = "Type a name and press Enter", onchange = markDirty, tidy = (v) => v, invalid = "", split = /;/ } = {}) {
  const box = h("div", { class: "ed-chips" });
  const why = h("span", { class: "ed-chip-why", role: "status" });
  const input = h("input", { type: "text", disabled: ro, placeholder: list.length ? "" : placeholder, "aria-label": label, autocomplete: "off",
    onkeydown: (e) => {
      if ((e.key === "Enter" || e.key === ";" || e.key === ",") && input.value.trim()) {
        e.preventDefault();
        add(input.value);
      } else if (e.key === "Backspace" && !input.value && list.length) {
        list.pop();
        draw();
        onchange();
      }
    },
    oninput: () => { if (why.textContent) { why.textContent = ""; input.removeAttribute("aria-invalid"); } },
    onblur: () => { if (input.value.trim()) add(input.value, false); } });
  function add(v, focus = true) {
    const bad = [];
    for (const part of v.split(split).map((x) => x.trim()).filter(Boolean)) {
      const value = tidy(part);
      if (!value) bad.push(part);
      else if (!list.includes(value)) list.push(value);
    }
    input.value = bad.join("; ");
    why.textContent = bad.length ? `${bad.join(", ")}: ${invalid}` : "";
    if (bad.length) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
    draw();
    onchange();
    if (focus) input.focus();
  }
  function draw() {
    input.placeholder = list.length ? "" : placeholder;
    box.replaceChildren(...list.map((s, i) => h("span", { class: "ed-chip" }, s,
      ro ? null : h("button", { type: "button", "aria-label": `Remove ${s}`, onclick: () => { list.splice(i, 1); draw(); onchange(); } }, "×"))), input, why);
  }
  draw();
  return box;
}

/** The usage rules of a term in one language: one text each, with its length, and patterns to start from. */
const USAGE_PATTERNS = [
  ["Use … , not … , for …", (n) => `Use ${n}, not …, for …, because ….`],
  ["Count … , not … , for …", (n) => `Count ${n}, not …, for …, because ….`],
  ["… must not …", (n) => `${n} must not be …, because ….`],
  ["If someone asks about … , ask …", (n) => `If someone asks about '…' without saying which, ask whether they mean ${n} or ….`],
];
export function usageRules(form, lang, ro) {
  return textList(form, "usage", lang, ro, { what: "usage rule", limit: LIMITS.usageRule, aim: 150, patterns: USAGE_PATTERNS });
}

/** Examples of the term in use, one text each (skos:example), in one language. */
/** A term's sources: one row each, a text or a web address (saved as a link). An unchanged one stays as the file
 * has it; a changed one is a link when it is a web address. */
export function sourceList(form, ro) {
  const box = h("div", { class: "ed-sources" });
  const draw = (focus = -1) => {
    box.replaceChildren(...[...form.sources.map((src, i) => h("div", { class: "ed-source-row" },
      h("input", { class: "ed-input", value: src.value, disabled: ro, name: "source", "aria-label": `Source ${i + 1}`, placeholder: "ISO 445:2013, or https://…",
        oninput: (e) => { src.value = e.target.value; src.iri = isWebAddress(e.target.value); markDirty(); } }),
      ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove source ${i + 1}`, onclick: () => { form.sources.splice(i, 1); draw(); markDirty(); } }, "Remove"))),
    ro ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { form.sources.push({ value: "", iri: false, lang: "" }); draw(form.sources.length - 1); markDirty(); } }, "+ Add source")].filter(Boolean));
    if (focus >= 0) box.querySelectorAll("input[name=source]")[focus]?.focus();
  };
  draw();
  return box;
}

/** The notes of a form, by who reads them: [form key, heading, one of them, hint]. */
const NOTE_KINDS = [
  ["historyNote", "What it used to mean or be called, and when that changed, such as \"Called skid until 2021.\" Shown on its page, under History."],
  ["note", "Anything else readers should know that isn't its definition, scope or a usage rule. Shown on its page."],
  ["editorialNote", "Questions and to-dos for the people who keep the vocabulary. Shown here and in reviews, not on the website."],
].map(([id, hint]) => [fieldNamed(id).form, TITLES[id], fieldNamed(id).one, hint]);

/** The Notes section of a term's form: history notes (from the thesaurus stage, or when it has some), notes,
 * notes for editors, and its change notes, read-only (Git records changes; the file keeps them). */
export function notesSection(form, lang, ro) {
  const changes = form.changeNotes || [];
  const fields = NOTE_KINDS.map(([key, title, what, hint]) => {
    const has = (form[key][lang] || []).length > 0;
    if (ro && !has) return null;
    if (key === "history" && !has && !atStage(form.module, "thesaurus")) return null;
    return h("div", { class: "ed-field", dataset: { field: key } }, h("span", {}, title), h("span", { class: "ed-hint" }, hint),
      textList(form, key, lang, ro, { what }));
  });
  if (!fields.some(Boolean) && !changes.length) return null;
  return h("section", { class: "ed-section" }, h("h2", {}, "Notes"), ...fields,
    changes.length ? h("div", { class: "ed-field" }, h("span", {}, "Change notes"),
      h("span", { class: "ed-hint" }, "From the file. Git records changes now, so these can't be edited here."),
      h("ul", { class: "ed-change-notes" }, changes.map((x) => h("li", {}, x)))) : null);
}

/** A term's notes in another language: only the kinds it has there (notes are rarely translated). */
export function otherNotes(form, lang, ro) {
  return NOTE_KINDS.filter(([key]) => (form[key][lang] || []).length).map(([key, title, what]) =>
    h("div", { class: "ed-field" }, h("span", {}, title), textList(form, key, lang, ro, { what })));
}

export function exampleList(form, lang, ro) {
  return textList(form, "examples", lang, ro, { what: "example", limit: LIMITS.example, aim: 150 });
}

/** A list of short texts of a form, one box each (usage rules, examples): `form[key][lang]`, with each one's
 * length (`aim`: where it gets long, `limit`: the most), Remove, + Add, and optionally patterns to start from. */
function textList(form, key, lang, ro, { what, limit, aim, patterns = null }) {
  const list = ((form[key] ||= {})[lang] ||= []);
  const box = h("div", { class: "ed-usage" });
  const rows = h("ol", { class: "ed-usage-rules" });
  const counter = (x) => {
    if (!limit) return ["", ""]; // notes: no length to keep to
    const n = length(x.trim());
    return [`${n} / ${limit}`, n > limit ? "over" : n > aim ? "long" : ""];
  };
  const title = what[0].toUpperCase() + what.slice(1);
  const draw = (focus = -1) => {
    rows.replaceChildren(...list.map((value, i) => {
      const [words, cls] = counter(value);
      const count = h("span", { class: `ed-usage-count ${cls}`, "aria-live": "polite" }, words);
      const area = h("textarea", { class: "ed-input", rows: 2, disabled: ro, lang, name: `${key}-${lang}-${i}`, "aria-label": `${title} ${i + 1} (${langName(lang)})`,
        oninput: (e) => { list[i] = e.target.value; const [w, c] = counter(e.target.value); count.textContent = w; count.className = `ed-usage-count ${c}`; markDirty(); } }, value);
      return h("li", {}, area, h("span", { class: "ed-usage-meta" }, count,
        ro ? null : h("button", { class: "ed-btn link", type: "button", "aria-label": `Remove ${what} ${i + 1}`, onclick: () => { list.splice(i, 1); draw(); markDirty(); } }, "Remove")));
    }));
    if (focus >= 0) rows.querySelectorAll("textarea")[focus]?.focus();
    // The most the rules for terms allow (in all languages together): + Add goes at that many.
    const max = (V.rules[key] || {}).max ?? null;
    const adder = box.querySelector(":scope > .ed-usage-add");
    if (adder) adder.hidden = max !== null && Object.values(form[key]).flat().length >= max;
  };
  const add = (value = "") => { list.push(value); draw(list.length - 1); markDirty(); };
  const name = () => (form.labels[lang] || form.labels[S.defaultLanguage] || "…").trim() || "…";
  draw();
  box.append(rows);
  if (!ro) box.append(h("div", { class: "ed-usage-add" },
    h("button", { class: "ed-btn", type: "button", onclick: () => add() }, `+ Add ${what}`),
    patterns ? h("select", { "aria-label": `Start a ${what} from a pattern`, onchange: (e) => { const p = patterns[+e.target.value]; e.target.value = ""; if (p) add(p[1](name())); } },
      h("option", { value: "" }, "Start from a pattern…"), patterns.map(([label], i) => h("option", { value: String(i) }, label))) : null));
  draw();
  return box;
}

/** A term's other names, definitions or scope notes in one language (form.extra: from a file, since the form
 * has one box for them): one box each, with what to do about them. Vocabulary.checkExtra's message, at this
 * box, says why it is there. Join puts them all in the field; "Use as …" swaps one with the field's; a name can
 * become a synonym, a definition or scope note a note. */
const EXTRA_WORDS = { labels: ["name", "names"], definitions: ["definition", "definitions"], scopeNotes: ["scope note", "scope notes"] };
export function extraTexts(form, key, lang, ro) {
  // Several allowed (the rules for terms): the others are a list, with + Add, and no warning.
  const rule = V.rules[key];
  const several = !rule.single;
  const list = form.extra?.[key]?.[lang] || [];
  if (!list.length && (!several || ro)) return null;
  const [one, many] = EXTRA_WORDS[key];
  // Redraw, keeping the section open: it opened by itself for the warning, which is now gone.
  const again = (focus) => {
    renderForm();
    markDirty();
    const box = document.querySelector(`.ed-form [name="${key}-${lang}"]`);
    for (let d = box?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
    if (focus) box?.focus();
  };
  const take = (i) => {
    const [x] = list.splice(i, 1);
    if (!list.length) delete form.extra[key][lang];
    return (x || "").trim();
  };
  const where = lang ? langName(lang) : "no language";
  const rows = list.map((value, i) => {
    const props = { class: "ed-input", disabled: ro, name: `${key}-${lang}-more-${i}`, lang: lang || null, "aria-label": `Another ${one} (${where})`,
      oninput: (e) => { list[i] = e.target.value; markDirty(); } };
    const input = key === "labels" ? h("input", { ...props, value }) : h("textarea", { ...props, rows: 2 }, value);
    const act = (label, run) => h("button", { class: "ed-btn link", type: "button", onclick: run }, label);
    if (several) {
      return h("div", { class: "ed-extra-row" }, input, ro ? null : h("span", { class: "ed-extra-actions" },
        act("Move to notes", () => { const x = take(i); if (x) ((form.notes ||= {})[lang] ||= []).push(x); again(); }),
        act("Remove", () => { take(i); again(); })));
    }
    return h("div", { class: "ed-extra-row" }, input, ro ? null : h("span", { class: "ed-extra-actions" },
      act(key === "labels" ? "Use as the name" : `Use as the ${one}`, () => {
        const mine = form[key][lang] || "";
        form[key][lang] = list[i];
        list[i] = mine;
        if (!mine.trim()) take(i);
        again(true);
      }),
      key === "labels"
        ? act("Make it another name", () => { const x = take(i); const syn = ((form.synonyms ||= {})[lang] ||= []); if (x && !syn.includes(x)) syn.push(x); again(); })
        : act("Move to notes", () => { const x = take(i); if (x) ((form.notes ||= {})[lang] ||= []).push(x); again(); }),
      act("Delete", () => { take(i); again(); })));
  });
  if (several) {
    const total = Object.keys({ ...form[key], ...(form.extra?.[key] || {}) }).reduce((n, l) => n + textsOf(form, key, l).filter((x) => x.trim()).length, 0);
    const add = ro || (rule.max !== null && total >= rule.max) ? null : h("button", { class: "ed-btn", type: "button", onclick: () => {
      (((form.extra ||= {})[key] ||= {})[lang] ||= []).push("");
      renderForm();
      markDirty();
      const box = document.querySelector(`.ed-form [name="${key}-${lang}-more-${form.extra[key][lang].length - 1}"]`);
      for (let d = box?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true; // as again()
      box?.focus();
    } }, `+ Add ${one}`);
    return h("div", { class: "ed-field ed-several", dataset: { field: `extra-${key}-${lang}` } }, ...rows, add);
  }
  const join = ro || key === "labels" ? null : h("button", { class: "ed-btn", type: "button", onclick: () => {
    form[key][lang] = [form[key][lang] || "", ...list].map((x) => x.trim()).filter(Boolean).join(" ");
    delete form.extra[key][lang];
    again(true);
  } }, "Join into one");
  return h("div", { class: "ed-field ed-extra", dataset: { field: `extra-${key}-${lang}` } },
    h("span", {}, `More ${many} (${where})`), ...rows, join);
}

/** What a term's file says about it that the form has no field for, in words (form.kept: a definition with a
 * source of its own, a text with a datatype, a second status, …): saved as it is. */
const KEPT_NAMES = {
  [NS.skos + "prefLabel"]: "Name", [NS.skos + "altLabel"]: "Other name", [NS.skos + "hiddenLabel"]: "Search-only name",
  [NS.skos + "definition"]: "Definition", [NS.skos + "scopeNote"]: "Scope note", [NS.skos + "example"]: "Example",
  [NS.skos + "note"]: "Note", [NS.skos + "historyNote"]: "History note", [NS.skos + "editorialNote"]: "Note for editors",
  [NS.cmnsav + "usageNote"]: "Usage rule", [NS.dcterms + "source"]: "Source", [NS.dcat + "contactPoint"]: "Expert",
  [NS.skos + "broader"]: "Broader term", [NS.skos + "related"]: "Related term", [NS.skos + "topConceptOf"]: "Top term of",
  [NS.adms + "status"]: "Status", [NS.owl + "deprecated"]: "Deprecated", [NS.dcterms + "isReplacedBy"]: "Replaced by",
  [NS.skos + "notation"]: "Code", [NS.rdfs + "seeAlso"]: "See also",
};
function keptWords([, p, o], triples) {
  const name = KEPT_NAMES[p.v] || LINK_KINDS[p.v] || p.v;
  const iriName = (v) => (V.terms.has(v) ? V.label(v) : O.items.has(v) ? O.name(v) : v);
  if (o.t === "lit") return `${name}: "${o.v}"${o.lang ? ` (${langName(o.lang)})` : o.dt ? ` (${o.dt.replace(/^.*[#/]/, "")})` : ""}`;
  if (o.t === "iri") return `${name}: ${iriName(o.v)}`;
  // A note as a thing of its own (SKOS Primer 4.2): its text in rdf:value, with more about it (source, date).
  const value = triples.find(([s, q]) => s.t === "bnode" && s.v === o.v && q.v === NS.rdf + "value")?.[2];
  return value && value.t === "lit" ? `${name}: "${value.v}"${value.lang ? ` (${langName(value.lang)})` : ""}, with more about it in the file`
    : `${name}: a description of its own, in the file`;
}

export function keptSection(form, triples) {
  if (!form.kept || !form.kept.length) return null;
  return h("section", { class: "ed-section" }, h("h2", {}, "Other facts"),
    h("p", { class: "ed-hint" }, "Statements this form has no field for, in words. They are saved as they are; change them in the file."),
    h("ul", { class: "ed-kept" }, form.kept.map((k) => h("li", {}, keptWords(k, triples)))));
}

/** Other terms whose scope note or usage rules set them apart from this one, while this one doesn't name them
 * (the check one-sided-contrast): each with "Draft the matching note", which starts a usage rule here. */
export function matchingNotes(form, lang) {
  let found;
  try { found = oneSided(termTexts(V, O)).filter((x) => x.to === form.iri); } catch { return null; }
  const mine = (form.usage[lang] || []).join(" ") + " " + (form.scopeNotes[lang] || "");
  found = found.filter((x) => !mine.toLowerCase().includes(V.label(x.from, lang).toLowerCase()));
  if (!found.length) return null;
  const box = h("div", { class: "ed-matching" });
  const draw = () => box.replaceChildren(...found.map((x) => {
    const other = V.label(x.from, lang);
    return h("p", { class: "ed-hint" }, `${whereWords(x.field, other)[0].toUpperCase()}${whereWords(x.field, other).slice(1)} sets ${other} apart from this term, but this term doesn't name ${other}. `,
      h("button", { class: "ed-btn link", type: "button", onclick: () => {
        (form.usage[lang] ||= []).push(`Use ${form.labels[lang] || V.label(form.iri, lang)}, not ${other}, for …, because ….`);
        found = found.filter((y) => y !== x);
        renderForm(); markDirty();
      } }, "Draft the matching note"));
  }));
  draw();
  return box;
}

/** Choose terms (broader, related, replacedBy), or classes and properties (`source`), by typing part of
 * their name. Classes and properties of other ontologies can be given as prefix:name or a full IRI. It
 * leaves out the entity it is for (`self`): by default the one open in the editor; a box of another form,
 * such as the new term of the Add a term panel, says its own ("" for one not made yet). */
const CREATE = "\u0000create"; // the picker's "+ Add …" option
export function picker(form, key, { single = false, ro = false, source = SOURCES.term, onchange = null, repeat = false, max = null, self: own = null } = {}) {
  const box = h("div", { class: "ed-chips" });
  const values = () => (single ? (form[key] ? [form[key]] : []) : form[key]);
  const input = h("input", { type: "text", disabled: ro, placeholder: source.placeholder, autocomplete: "off", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false" });
  const menu = h("ul", { class: "ed-suggest", role: "listbox", hidden: true });
  let hits = [];
  let active = 0;
  function set(list) {
    if (single) form[key] = list[0] || "";
    else form[key] = list;
    draw();
    if (onchange) onchange();
    else markDirty();
  }
  function pick(iriValue) {
    if (iriValue === CREATE) {
      const typed = input.value.trim();
      closeMenu();
      input.value = "";
      return quickAdd({ module: editor.form.module, name: typed, onAdded: (made) => { pick(made); } });
    }
    if (repeat || !values().includes(iriValue)) set(single ? [iriValue] : [...values(), iriValue]);
    input.value = "";
    closeMenu();
    input.focus();
  }
  function closeMenu() {
    menu.hidden = true;
    markActive(input, menu, -1);
  }
  function suggest() {
    const self = own !== null ? own : editor ? editor.form.iri || (editor.onto ? S.ontologyNs : S.baseIri) + editor.id : "";
    hits = source.find(input.value).filter((i) => (repeat || i !== self) && (repeat || !values().includes(i)));
    // A term that doesn't exist yet can be made from here, in a short panel, and is linked at once.
    const typed = input.value.trim();
    const creatable = source === SOURCES.term && canWrite && !ro && editor && !editor.onto && typed.length > 1 && !box.closest(".ed-panel")
      && !hits.some((i) => V.label(i).toLowerCase() === typed.toLowerCase());
    if (creatable) hits = [...hits, CREATE];
    active = 0;
    menu.replaceChildren(...hits.map((i, n) => h("li", { role: "option", class: [n === active ? "active" : "", i === CREATE ? "ed-create" : ""].join(" ").trim() || null,
      onmousedown: (e) => { e.preventDefault(); pick(i); } },
      i === CREATE ? [`+ Add "${typed}"`, h("small", {}, `as a new term in ${moduleTitle(editor.form.module)}`)] : [source.label(i), h("small", {}, source.sub(i) || "")])));
    menu.hidden = !hits.length;
    markActive(input, menu, active);
  }
  input.addEventListener("input", suggest);
  input.addEventListener("blur", () => setTimeout(closeMenu, 100));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!hits.length) return;
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
      markActive(input, menu, active);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (hits[active]) pick(hits[active]);
      else if (source.expand && source.expand(input.value)) pick(source.expand(input.value));
    } else if (e.key === "Escape") closeMenu();
    else if (e.key === "Backspace" && !input.value && values().length) set(values().slice(0, -1));
  });
  function draw() {
    const terms = source === SOURCES.term;
    box.replaceChildren(...values().map((i, n) => h("span", { class: "ed-chip" },
      terms && V.terms.has(i) ? h("span", { class: `ed-dot s-${V.terms.get(i).status || "none"}`, title: V.terms.get(i).status || "", "aria-hidden": "true" }) : null,
      source.href(i) ? h("a", { href: source.href(i), title: terms ? "Have a look beside the form; with Ctrl or ⌘, go there" : null,
        onclick: terms ? (e) => { if (!(e.metaKey || e.ctrlKey || e.shiftKey) && peek(values(), n)) e.preventDefault(); } : null }, source.label(i)) : source.label(i),
      ro ? null : h("button", { type: "button", "aria-label": `Remove ${source.label(i)}`, onclick: () => set(values().filter((_, m) => m !== n)) }, "×"))),
    ...((single && values().length) || (max !== null && values().length >= max) ? [] : [input]), menu);
  }
  draw();
  box.redraw = draw; // after a change made elsewhere, such as a one-click fix
  return box;
}

export const SOURCES = {
  term: { placeholder: "Type to find a term", find: (q) => V.search(q, 12), label: (i) => V.label(i),
    sub: (i) => moduleTitle(V.terms.get(i)?.module), href: (i) => (V.terms.has(i) ? `#term=${encodeURIComponent(V.terms.get(i).id)}` : null) },
  class: { placeholder: "Type to find a class", find: (q) => O.search(q, { kinds: ["class"], limit: 12 }), label: (i) => O.name(i),
    sub: (i) => (O.items.has(i) ? moduleTitle(O.items.get(i).module) : O.externalTitle(i)), href: (i) => itemHref(i), expand: (t) => O.expand(t) },
  property: { placeholder: "Type to find a property", find: (q) => O.search(q, { kinds: ["object", "datatype", "annotation", "property"], limit: 12 }),
    label: (i) => O.name(i), sub: (i) => (O.items.has(i) ? KIND_NAMES[O.items.get(i).kind] : O.externalTitle(i)), href: (i) => itemHref(i), expand: (t) => O.expand(t) },
  individual: { placeholder: "Type to find an individual", find: (q) => O.search(q, { kinds: ["individual"], limit: 12, external: false }), label: (i) => O.name(i),
    sub: (i) => (O.items.has(i) ? O.items.get(i).types.map((t) => O.name(t)).join(", ") : ""), href: (i) => itemHref(i), expand: (t) => O.expand(t) },
  // A group's member: a term, or another group (groups.js).
  member: { placeholder: "Type to find a term or a group", label: (i) => (V.groups.has(i) ? V.groupName(i) : V.label(i)),
    find: (q) => [...V.search(q, 10), ...findGroups(q, 4)], sub: (i) => (V.groups.has(i) ? "group" : moduleTitle(V.terms.get(i)?.module)),
    href: (i) => (V.groups.has(i) ? `#group=${encodeURIComponent(V.groups.get(i).id)}` : V.terms.has(i) ? `#term=${encodeURIComponent(V.terms.get(i).id)}` : null) },
  group: { placeholder: "Type to find a group", label: (i) => V.groupName(i), find: (q) => findGroups(q, 12),
    sub: (i) => `${V.groups.get(i)?.members.length ?? 0} terms · ${moduleTitle(V.groups.get(i)?.module)}`, href: (i) => (V.groups.has(i) ? `#group=${encodeURIComponent(V.groups.get(i).id)}` : null) },
  // The value of a rule: a class, or a kind of value (text, number, date, ...).
  value: { placeholder: "Type a class, or text, number, date…", label: (i) => O.name(i), href: (i) => itemHref(i), expand: (t) => O.expand(t),
    find: (q) => [...S.datatypeChoices.filter(([, n]) => n.includes(q.trim().toLowerCase())).map(([v]) => v), ...O.search(q, { kinds: ["class"], limit: 10 })],
    sub: (i) => (O.items.has(i) ? moduleTitle(O.items.get(i).module) : O.isDatatype(i) ? "kind of value" : O.externalTitle(i)) },
};

/** The groups whose name (in any language) or identifier has `q` in it, best first: [IRI]. */
function findGroups(q, limit) {
  const s = (q || "").trim().toLowerCase();
  const score = (x) => Math.min(...[x.id, ...Object.values(x.labels)].map((n) => { const i = n.toLowerCase().indexOf(s); return i < 0 ? Infinity : i; }));
  return V.groupList().map((x) => [x.iri, score(x)]).filter(([, k]) => k < Infinity).sort((a, b) => a[1] - b[1]).slice(0, limit).map(([v]) => v);
}
