// Mapping: the module's terms next to another vocabulary, to say which mean the same (lookup.js).

import { lookupOutside, lookupSources, mappingPlan, MATCH_KINDS, matchesOf, suggestLocal } from "./lookup.js";
import { isWebAddress } from "./model.js";
import { go, renderTree } from "./nav.js";
import { plural } from "./parts.js";
import { commitAll } from "./saving.js";
import { canWrite, lastHash, moduleTitle, O, S, setState, V } from "./state.js";
import { $, h } from "./ui.js";

// -- mapping: the module's terms next to another vocabulary -------------------------------------------

let mapDraft = { module: "", adds: [], removes: [] }; // links chosen but not saved yet
const mapFound = new Map(); // source + term -> results of an outside lookup

export function renderMapping(moduleId, sourceId) {
  renderTree();
  setState({ editor: null });
  if (mapDraft.module !== moduleId) mapDraft = { module: moduleId, adds: [], removes: [] };
  const title = moduleTitle(moduleId);
  const sources = lookupSources(S, O);
  const head = [h("h1", {}, `${title}: match with other vocabularies`)];
  if (!sources.length) {
    return $("#ed-content").replaceChildren(...head,
      h("p", {}, "Link each term to the same thing in another vocabulary, so data described with both can be joined."),
      h("p", {}, "There is nothing to map to yet. A maintainer can add a vocabulary or ontology to the project with ", h("code", {}, "termloom external add"),
        " (for example schema.org), or allow looking terms up in Wikidata with ", h("code", {}, "lookups: {wikidata: true}"), " in ontology.yaml."),
      h("p", {}, h("a", { href: `#module=${encodeURIComponent(moduleId)}` }, "Back")));
  }
  const src = sources.find((x) => x.id === sourceId) || sources[0];
  const lang = S.defaultLanguage;
  const terms = V.sortByLabel([...V.terms.values()].filter((t) => t.module === moduleId).map((t) => t.iri));
  const kindLabel = Object.fromEntries(MATCH_KINDS.map((k) => [k.iri, k.label]));
  const targetName = (v) => (O.external && O.external.has(v) ? O.name(v) : v.replace(/^https?:\/\/(www\.)?/, ""));
  const isAdded = (t, k, v) => mapDraft.adds.some((x) => x.term === t && x.kind === k && x.target === v);
  const isRemoved = (t, k, v) => mapDraft.removes.some((x) => x.term === t && x.kind === k && x.target === v);
  const redraw = () => renderMapping(moduleId, src.id);
  const toggleRemove = (x) => {
    const i = mapDraft.removes.findIndex((y) => y.term === x.term && y.kind === x.kind && y.target === x.target);
    if (i >= 0) mapDraft.removes.splice(i, 1); else mapDraft.removes.push(x);
    redraw();
  };
  const add = (term, kind, target) => {
    if (!isAdded(term, kind, target) && !matchesOf(V, term).some((m) => m.kind === kind && m.target === target)) mapDraft.adds.push({ term, kind, target });
    redraw();
  };
  const findOutside = async (list) => {
    for (const t of list) {
      const key = `${src.id} ${t}`;
      mapFound.set(key, "busy");
    }
    redraw();
    for (const t of list) {
      const key = `${src.id} ${t}`;
      try { mapFound.set(key, await lookupOutside(src, V.label(t), lang)); }
      catch (e) { mapFound.set(key, { error: e.message }); }
      if (lastHash.startsWith("mapping=")) redraw();
    }
  };
  const ro = !canWrite;
  const row = (t) => {
    const term = V.terms.get(t);
    const now = matchesOf(V, t);
    const pending = mapDraft.adds.filter((x) => x.term === t);
    let found;
    if (src.kind === "local") found = suggestLocal(O, src.prefix, [V.label(t), ...(term.synonyms || [])], { limit: 3 });
    else found = mapFound.get(`${src.id} ${t}`);
    const linked = new Set([...now, ...pending].map((m) => m.target));
    const chip = (m, cls, onclick, label) => h("li", { class: `ed-map-chip ${cls}` },
      h("span", { class: "muted small" }, kindLabel[m.kind] + " "), h("a", { href: isWebAddress(m.target) ? m.target : null, target: "_blank", rel: "noopener" }, targetName(m.target)),
      ro ? null : h("button", { class: "ed-btn link", type: "button", onclick, "aria-label": label }, "×"));
    let suggestions;
    if (found === "busy") suggestions = h("p", { class: "muted small" }, "Looking up…");
    else if (found && found.error) suggestions = h("p", { class: "bad small" }, found.error);
    else if (!found) suggestions = ro ? null : h("button", { class: "ed-btn link", type: "button", onclick: () => findOutside([t]) }, `Find in ${src.title}`);
    else if (!found.length) suggestions = h("span", { class: "muted small" }, src.kind === "local" ? "No similar names." : "Nothing found.");
    else suggestions = h("ul", { class: "ed-map-found" }, found.filter((r) => !linked.has(r.iri)).map((r) => h("li", {},
      h("a", { href: isWebAddress(r.iri) ? r.iri : null, target: "_blank", rel: "noopener", title: r.description || null }, r.label),
      r.id ? h("span", { class: "muted small" }, ` ${r.id}`) : null,
      r.description ? h("span", { class: "muted small" }, ` · ${r.description.length > 90 ? r.description.slice(0, 88) + "…" : r.description}`) : null,
      ro ? null : h("span", { class: "ed-map-kinds" }, MATCH_KINDS.slice(0, 3).map((k) => h("button", { class: "ed-btn small", type: "button",
        title: `${V.label(t)}: ${k.label.toLowerCase()} ${r.label}`, onclick: () => add(t, k.iri, r.iri) }, k.label.replace(" match", "")))))));
    return h("tr", {},
      h("td", { class: "ed-map-term" }, h("a", { href: `#term=${encodeURIComponent(term.id)}` }, V.label(t)),
        term.definition ? h("p", { class: "small muted" }, term.definition.length > 100 ? term.definition.slice(0, 98) + "…" : term.definition) : null),
      h("td", {}, now.length || pending.length ? h("ul", { class: "ed-map-now" },
        now.map((m) => isRemoved(t, m.kind, m.target)
          ? chip(m, "removed", () => toggleRemove({ term: t, ...m }), "Keep this link")
          : chip(m, "", () => toggleRemove({ term: t, ...m }), `Remove the link to ${targetName(m.target)}`)),
        pending.map((m) => chip(m, "added", () => { mapDraft.adds.splice(mapDraft.adds.indexOf(m), 1); redraw(); }, "Don't add this link"))) : h("span", { class: "muted small" }, "None yet")),
      h("td", {}, suggestions));
  };
  const count = mapDraft.adds.length + mapDraft.removes.length;
  const save = async () => {
    const plan = mappingPlan(V, mapDraft.adds, mapDraft.removes);
    if (!plan.changes.length) { mapDraft = { module: moduleId, adds: [], removes: [] }; return redraw(); }
    const n = plan.terms.length;
    const kept = mapDraft;
    mapDraft = { module: moduleId, adds: [], removes: [] }; // commitAll draws the view again
    if (!(await commitAll(plan.changes, `Map ${plural(n, "term")} of ${title} to ${src.title}`, `Saved the links of ${plural(n, "term")}.`))) { mapDraft = kept; redraw(); }
  };
  const unmapped = terms.filter((t) => !matchesOf(V, t).length && !mapFound.has(`${src.id} ${t}`));
  $("#ed-content").replaceChildren(...[...head,
    h("p", { class: "ed-sub" }, "Link each term to the same thing in another vocabulary, so data described with both can be joined. ",
      h("a", { href: `#module=${encodeURIComponent(moduleId)}` }, "Back")),
    h("div", { class: "ed-map-bar" },
      h("label", {}, "Compare with ", h("select", { onchange: (e) => go(`mapping=${moduleId}&with=${encodeURIComponent(e.target.value)}`) },
        sources.map((x) => h("option", { value: x.id, selected: x.id === src.id }, x.title)))),
      src.outside && !ro && unmapped.length ? h("button", { class: "ed-btn", type: "button", onclick: () => findOutside(unmapped) },
        `Find all terms without links (${unmapped.length})`) : null,
      h("span", { class: "ed-hint" }, src.outside ? `Finding sends the terms' names to ${src.title}.` : `${src.title} is kept in the project; nothing is sent anywhere.`)),
    h("p", { class: "small muted" }, "Same: the same thing. Close: near enough for most uses. Broader: the other is more general."),
    count && !ro ? h("div", { class: "ed-actions ed-map-save" },
      h("button", { class: "ed-btn primary", type: "button", onclick: save }, `Save ${plural(count, "change")}`),
      h("button", { class: "ed-btn", type: "button", onclick: () => { mapDraft = { module: moduleId, adds: [], removes: [] }; redraw(); } }, "Undo")) : null,
    h("table", { class: "ed-table ed-map" },
      h("thead", {}, h("tr", {}, h("th", {}, "Term"), h("th", {}, "Links"), h("th", {}, `In ${src.title}`))),
      h("tbody", {}, terms.map(row)))].filter(Boolean));
}
