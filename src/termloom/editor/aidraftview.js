// Help to fill in a term: AI drafts, tracked with the checks' verdict, and looking the name up elsewhere (lookup.js).

import { definitionHelp } from "./define.js";
import { MATCH_KINDS, lookupOutside, lookupSources, suggestLocal } from "./lookup.js";
import { isWebAddress } from "./model.js";
import { wordDiff } from "./reviewroom.js";
import { E } from "./shared.js";
import { markDirty, renderForm } from "./termview.js";
import { clone, h, toast } from "./ui.js";

/** On a term's form (termloom edit with ai in ontology.yaml): drafts by AI, to use or ignore. Nothing changes
 * until the person clicks Use, and then only the form: they still check and save it. */
/** Why a person discards an AI draft (provenance.py REASONS): counted, with no text, when they save. */
const DISCARD_REASONS = [["meaning", "Wrong meaning"], ["vague", "Too vague"], ["long", "Too long"], ["style", "Not our style"], ["there", "Already there"], ["other", "Another reason"]];

const AI_TASKS = {
  definition: { button: "Draft a definition", busy: "Drafting a definition…" },
  synonyms: { button: "Suggest other names", busy: "Looking for other names…" },
  broader: { button: "Suggest a broader term", busy: "Looking for a broader term…" },
  translations: { button: "Draft translations", busy: "Drafting translations…" },
};

export function aiBox(form, task) {
  if (!E.S.ai || !E.B || E.B.kind !== "local") return null;
  const lang = E.S.defaultLanguage;
  const state = ((E.editor.ai ||= {})[task] ||= { busy: false, drafts: null, error: "", model: "" });
  const out = h("div", { class: "ed-ai-results", "aria-live": "polite" });
  /** Puts draft `d` (or, for other names, the `values` chosen of it) into `target`; `note` hears each text. */
  const apply = (target, d, note = () => {}, values = d.values) => {
    if (d.kind === "definition") { target.definitions[d.lang || lang] = d.value; note("definition", d.lang || lang, d.value); }
    else if (d.kind === "synonyms") {
      const list = (target.synonyms[d.lang || lang] ||= []);
      for (const v of values) if (!list.some((x) => x.toLowerCase() === v.toLowerCase())) { list.push(v); note("synonym", d.lang || lang, v); }
    } else if (d.kind === "broader") { if (!target.broader.includes(d.iri)) target.broader.push(d.iri); note("broader", "", d.iri); }
    else if (d.kind === "translation") {
      target.labels[d.lang] = d.label;
      note("name", d.lang, d.label);
      if (d.value) { target.definitions[d.lang] = d.value; note("definition", d.lang, d.value); }
    }
  };
  const drop = (gone) => {
    state.drafts = state.drafts.filter((x) => !gone.includes(x));
    if (!state.drafts.length) state.drafts = null; // all used or discarded: nothing more to show
    if (state.drafts && task === "definition" && state.drafts.length && gone.length === 1 && gone[0].kept) state.drafts = null; // one of three kept: the others are answered
  };
  const use = (d, { values, editing = false } = {}) => {
    // What the AI drafted, for termloom to record when it is saved as it is (provenance.py).
    const used = (E.editor.aiUsed ||= []);
    const entity = form.iri || E.S.baseIri + (E.editor.id || "");
    apply(form, d, (field, l, text) => used.push({ entity, field, lang: field === "broader" ? "" : l, text, task: d.kind, model: state.model }), values);
    d.kept = true;
    drop([d]);
    markDirty(); renderForm();
    if (editing) {
      const box = document.querySelector(`[name="definitions-${d.lang || lang}"]`);
      if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
      toast("Change it as you like: once you change it, it is yours, not marked as AI's.");
    } else toast("Filled in. Check it before you save.");
  };
  /** The problems the draft would bring that the form hasn't now: the checks' verdict beside it. */
  const verdict = (d, values) => {
    const now = new Set(E.V.check(form, E.editor.id).map((p) => p.message));
    const trial = clone(form);
    apply(trial, d, undefined, values);
    const found = E.V.check(trial, E.editor.id).filter((p) => !now.has(p.message));
    // What the definition's hints would warn about (define.js), as they will under the field once it is kept.
    if (d.kind === "definition" && (d.lang || lang) === lang) {
      const warned = (f) => definitionHelp(E.V, E.O, { key: f.iri || "", kind: "term", lang, label: f.labels[lang] || "", synonyms: f.synonyms[lang] || [],
        definition: f.definitions[lang] || "", parents: f.broader }).notes.filter((n) => n.level === "warning").map((n) => n.text);
      for (const text of warned(trial)) found.push({ level: "warning", message: text }); // the draft replaces the whole text: all its warnings are its own
    }
    return found;
  };
  const verdictLine = (d, values) => {
    const found = verdict(d, values);
    return found.length
      ? h("p", { class: "ed-verdict bad small" }, h("strong", {}, "Checks: "), found.map((p) => p.message).join(" "))
      : h("p", { class: "ed-verdict good small" }, "Passes the checks.");
  };
  /** Discard, with a reason to choose (counted for the yield of AI suggestions when you save; no text is kept). */
  const discard = (ds, actions) => {
    const pick = (reason) => {
      for (const d of ds) (E.editor.aiDiscarded ||= []).push({ task: d.kind, reason });
      drop(ds); draw();
    };
    actions.replaceChildren(h("span", { class: "ed-discard", role: "group", "aria-label": "Why discard it?" },
      h("span", { class: "muted small" }, "Why? "),
      ...DISCARD_REASONS.map(([k, words]) => h("button", { class: "ed-btn small", type: "button", onclick: () => pick(k) }, words))));
    actions.querySelector("button")?.focus();
  };
  const textOf = (d) => d.kind === "definition" ? d.value : d.kind === "broader" ? `Is a kind of ${E.V.label(d.iri)}` : `${E.langName(d.lang)}: ${d.label}${d.value ? ` · ${d.value}` : ""}`;
  /** A tracked suggestion: what it would change (by word, when the field has a text), the checks' verdict, Keep / Edit / Discard. */
  const card = (d, i, n) => {
    const was = d.kind === "definition" ? (form.definitions[d.lang || lang] || "").trim() : "";
    const text = was ? wordDiff(was, d.value).map((x) => (x.op === "same" ? x.text : h(x.op, { title: x.op === "del" ? "Taken out" : "Put in" }, x.text))) : textOf(d);
    const actions = h("div", { class: "ed-suggestion-actions" },
      h("button", { class: "ed-btn small primary", type: "button", onclick: () => use(d) }, "Keep"),
      d.kind === "definition" ? h("button", { class: "ed-btn small", type: "button", onclick: () => use(d, { editing: true }) }, "Edit") : null,
      h("button", { class: "ed-btn small", type: "button", onclick: () => discard([d], actions) }, "Discard"));
    return h("div", { class: "ed-suggestion" },
      h("p", { class: "ed-suggestion-head" }, h("span", { class: "ed-tag ai", title: `Drafted by ${state.model}` }, "AI draft"), n > 1 ? h("span", { class: "muted small" }, ` ${i + 1} of ${n}`) : null),
      h("p", { class: "ed-suggestion-text ed-diff" }, text),
      d.why ? h("p", { class: "muted small" }, d.why) : null,
      verdictLine(d), actions);
  };
  /** Mechanical suggestions (other names, translations): tick the ones to keep, see what the field becomes, keep them at once. */
  const many = () => {
    const have = new Set([form.labels[lang] || "", ...(form.synonyms[lang] || [])].map((x) => x.trim().toLowerCase()));
    const items = task === "synonyms" ? state.drafts.flatMap((d) => d.values.filter((v) => !have.has(v.trim().toLowerCase())).map((v) => ({ d, v, words: v })))
      : state.drafts.map((d) => ({ d, words: textOf(d) }));
    if (!items.length) return h("p", { class: "muted small" }, "Nothing new: it suggested only names the term has already.");
    const chosen = new Set(items);
    const preview = h("p", { class: "small ed-preview-line" });
    const keep = h("button", { class: "ed-btn small primary", type: "button" });
    const verdictBox = h("div");
    const drawPreview = () => {
      const pick = [...chosen];
      keep.textContent = `Keep ${pick.length === items.length ? "all" : "chosen"} (${pick.length})`;
      keep.disabled = !pick.length;
      if (task === "synonyms") {
        const values = pick.map((x) => x.v);
        const all = [...(form.synonyms[lang] || []), ...values.filter((v) => !(form.synonyms[lang] || []).some((x) => x.toLowerCase() === v.toLowerCase()))];
        preview.textContent = `Other names will be: ${all.join(", ") || "none"}.`;
        verdictBox.replaceChildren(state.drafts[0] ? verdictLine(state.drafts[0], values) : "");
      } else {
        preview.textContent = pick.length ? `Adds the name${pick.some((x) => x.d.value) ? " and definition" : ""} in ${pick.map((x) => E.langName(x.d.lang)).join(", ")}.` : "Nothing chosen.";
        const found = pick.flatMap((x) => verdict(x.d));
        verdictBox.replaceChildren(found.length ? h("p", { class: "ed-verdict bad small" }, h("strong", {}, "Checks: "), found.map((p) => p.message).join(" ")) : h("p", { class: "ed-verdict good small" }, "Passes the checks."));
      }
    };
    const actions = h("div", { class: "ed-suggestion-actions" }, keep,
      h("button", { class: "ed-btn small", type: "button", onclick: () => discard(state.drafts, actions) }, "Discard all"));
    keep.onclick = () => {
      const used = (E.editor.aiUsed ||= []);
      const entity = form.iri || E.S.baseIri + (E.editor.id || "");
      const pick = [...chosen];
      for (const d of new Set(pick.map((x) => x.d))) {
        apply(form, d, (field, l, text) => used.push({ entity, field, lang: field === "broader" ? "" : l, text, task: d.kind, model: state.model }),
          pick.filter((x) => x.d === d).map((x) => x.v));
      }
      state.drafts = null;
      markDirty(); renderForm(); toast("Filled in. Check it before you save.");
    };
    drawPreview();
    return h("div", { class: "ed-suggestion" },
      h("p", { class: "ed-suggestion-head" }, h("span", { class: "ed-tag ai", title: `Drafted by ${state.model}` }, "AI draft"), h("span", { class: "muted small" }, " Untick what you don't want.")),
      h("ul", { class: "ed-suggestion-picks" }, items.map((x) => h("li", {}, h("label", {},
        h("input", { type: "checkbox", checked: true, onchange: (e) => { if (e.target.checked) chosen.add(x); else chosen.delete(x); drawPreview(); } }), " ", x.words)))),
      preview, verdictBox, actions);
  };
  const draw = () => {
    if (state.busy) return out.replaceChildren(h("p", { class: "muted small" }, AI_TASKS[task].busy));
    if (state.error) return out.replaceChildren(h("p", { class: "bad small" }, state.error));
    if (!state.drafts) return out.replaceChildren();
    if (!state.drafts.length) return out.replaceChildren(h("p", { class: "muted small" }, "No suggestion."));
    const n = state.drafts.length;
    out.replaceChildren(task === "synonyms" || task === "translations" ? many()
      : h("div", { class: `ed-suggestions${n > 1 ? " ed-suggestions-compare" : ""}` }, state.drafts.map((d, i) => card(d, i, n))));
  };
  const run = async (count = 1) => {
    if (!(form.labels[lang] || "").trim()) { state.error = "Fill in the name first."; return draw(); }
    state.busy = true; state.error = ""; draw();
    const mine = E.editor;
    try {
      const turtle = E.V.write(E.V.applyForm(E.editor.file.triples, { ...form, iri: form.iri || E.S.baseIri + (E.editor.id || "new-term") }), E.editor.file.prefixes);
      const r = await fetch("api/suggest", { method: "POST", headers: { "Content-Type": "application/json", "X-Termloom": "1" },
        body: JSON.stringify({ task, iri: form.iri || E.S.baseIri + (E.editor.id || "new-term"), turtle, ...(count > 1 ? { count } : {}) }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data.message || `The editor answered ${r.status}`);
      state.drafts = data.drafts;
      state.model = data.model;
    } catch (e) {
      state.error = e.message;
    }
    state.busy = false;
    if (E.editor === mine) draw();
  };
  draw();
  const ask = `Asks ${E.S.ai.model}; sends this term and its neighbours`;
  return h("div", { class: "ed-ai" },
    h("button", { class: "ed-btn link", type: "button", onclick: () => run(), title: ask }, AI_TASKS[task].button),
    task === "definition" ? h("button", { class: "ed-btn link", type: "button", onclick: () => run(3), title: ask }, "Compare three drafts") : null,
    out);
}

/** On a term's form: look the name up elsewhere, for a definition to start from and a link to the same thing. */
export function lookupBox(form) {
  const sources = lookupSources(E.S, E.O);
  if (!sources.length) return null;
  const lang = E.S.defaultLanguage;
  const state = E.editor.lookup || (E.editor.lookup = { source: sources[0].id, results: null, error: "", busy: false });
  const source = () => sources.find((x) => x.id === state.source) || sources[0];
  const results = h("div", { class: "ed-lookup-results", "aria-live": "polite" });
  const hint = h("span", { class: "ed-lookup-hint small muted" });
  const showHint = () => {
    const src = source();
    const name = form.labels[lang] || "";
    hint.textContent = src.outside ? `Sends the name${name ? ` "${name}"` : ""} to ${src.title} when you click.` : `Searches ${src.title}, kept in the project.`;
  };
  const draw = () => {
    if (state.busy) return results.replaceChildren(h("p", { class: "muted small" }, "Looking up…"));
    if (state.error) return results.replaceChildren(h("p", { class: "bad small" }, state.error));
    if (!state.results) return results.replaceChildren();
    if (!state.results.length) return results.replaceChildren(h("p", { class: "muted small" }, "Nothing found."));
    const linked = new Set(form.links.map((l) => l.url));
    results.replaceChildren(h("ul", {}, state.results.map((r) => h("li", {},
      h("a", { href: isWebAddress(r.iri) ? r.iri : null, target: "_blank", rel: "noopener" }, r.label), r.id ? h("span", { class: "muted small" }, ` ${r.id}`) : null,
      r.description ? h("span", { class: "small" }, ` · ${r.description}`) : null, " ",
      r.description ? h("button", { class: "ed-btn link", type: "button", onclick: () => {
        const d = r.description.trim();
        form.definitions[lang] = d[0].toUpperCase() + d.slice(1) + (/[.!?]$/.test(d) ? "" : ".");
        markDirty(); renderForm(); toast("Definition filled in. Make it say what makes this term different.");
      } }, "Use as definition") : null,
      linked.has(r.iri) ? h("span", { class: "muted small" }, " · linked") : h("button", { class: "ed-btn link", type: "button", onclick: () => {
        form.links.push({ kind: MATCH_KINDS[0].iri, url: r.iri });
        markDirty(); renderForm(); toast(`Linked as the same as ${r.label}. Change the kind of link under Links.`);
      } }, "Link as the same")))));
  };
  const run = async () => {
    const name = form.labels[lang] || "";
    if (!name.trim()) { state.error = "Fill in the name first."; return draw(); }
    const src = source();
    state.error = "";
    if (src.kind === "local") { state.results = suggestLocal(E.O, src.prefix, [name, ...(form.synonyms[lang] || [])], { limit: 8 }); return draw(); }
    state.busy = true; draw();
    try { state.results = await lookupOutside(src, name, lang); }
    catch (e) { state.results = null; state.error = `Could not reach ${src.title}: ${e.message}`; }
    state.busy = false;
    if (E.editor && E.editor.lookup === state) draw();
  };
  showHint();
  draw();
  return h("div", { class: "ed-lookup" },
    h("div", { class: "ed-lookup-bar" },
      sources.length > 1 ? h("label", {}, "Look up in ", h("select", { onchange: (e) => { state.source = e.target.value; state.results = null; state.error = ""; showHint(); draw(); } },
        sources.map((x) => h("option", { value: x.id, selected: x.id === state.source }, x.title)))) : null,
      h("button", { class: "ed-btn", type: "button", onclick: run }, sources.length === 1 ? `Look up in ${sources[0].title}` : "Look up"),
      hint),
    results);
}
