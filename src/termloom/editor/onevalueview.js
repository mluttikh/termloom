// "Make it one": the dialog for values that exist twice (onevalue.js), and the question for a new individual whose word is
// a term already.

import { dataVerdict } from "./checking.js";
import { oneValuePlan, termNamed } from "./onevalue.js";
import { busy, closeButton, dialog, plural } from "./parts.js";
import { commitAll, saveFirst } from "./saving.js";
import { heldBy } from "./released.js";
import { B, dataUse, editor, guideFiles, isDirty, O, S, snapshotFiles, V, views } from "./state.js";
import { nosText, readNos } from "./guideanswers.js";
import { failed, h } from "./ui.js";
import { picker, SOURCES } from "./widgets.js";

const few = (xs, n = 6) => `${xs.slice(0, n).join(", ")}${xs.length > n ? ` and ${xs.length - n} more` : ""}`;
const nameOf = (x) => (V.terms.has(x) ? V.label(x) : O.items.has(x) ? O.name(x) : x);

/** The individuals that others may use already: in a release, or used by data (when nobody can say what was released: approved
 * in the official version). They stay, retired. */
async function published(list) {
  const out = new Set();
  await Promise.all(list.map(async (v) => {
    const held = heldBy(V, dataUse, v);
    if (held !== "unknown") return held && out.add(v);
    const item = O.items.get(v), was = await B.original(item.path);
    if (dataVerdict(v, O.name(v)) || O.officialStatus(item, [...snapshotFiles.values(), ...(was ? [was.text] : [])])) out.add(v);
  }));
  return out;
}

/** Ask to make individuals and terms that mean the same one value. `pairs`: [[individual, term]]; one pair may have "" for the
 * term: the person chooses it. `after`: what to do once it is saved.
 * @param {string[][]} pairs @param {(plan: any) => void} [after] */
export async function askOneValue(pairs, after = () => {}) {
  if (isDirty()) return saveFirst();
  let keep;
  try { keep = await published(pairs.map(([v]) => v)); } catch (e) { return failed("Could not check who uses them", e); }
  const one = pairs.length === 1, choice = { term: pairs[0][1] };
  const summary = h("div", {});
  const go_ = h("button", { class: "ed-btn primary", type: "button" }, one ? "Use the term" : "Use the terms");
  let plan = null, also = [];
  const update = () => {
    const now = one ? [[pairs[0][0], choice.term]] : pairs;
    plan = one && !choice.term ? null : oneValuePlan(V, O, now, { keep, today: new Date().toISOString().slice(0, 10) });
    go_.disabled = !plan || !plan.changes.length;
    if (!plan) return summary.replaceChildren();
    // Saved views and the guide's answers name things by IRI: they follow.
    const swap = (text) => plan.done.reduce((x, [v, t]) => x.split(JSON.stringify(v)).join(JSON.stringify(t)), text);
    also = [...[...views].map(([path, text]) => ({ path, before: text, text: swap(text) })), ...[...guideFiles].map(([path, text]) => ({ path, before: text, text: swap(text) }))
      .map((x) => (x.text === x.before ? x : { ...x, text: nosText(readNos(x.text)) }))].filter((x) => x.text !== x.before).map(({ path, text }) => ({ path, text }));
    const gone = plan.done.filter(([v]) => !keep.has(v)).map(([v]) => nameOf(v)), stubs = plan.done.filter(([v]) => keep.has(v)).map(([v]) => nameOf(v));
    summary.replaceChildren(...[h("ul", {},
      plan.problems.map((p) => h("li", { class: "error" }, p)),
      gone.length ? h("li", {}, `${gone.length === 1 ? "The individual goes" : `${gone.length} individuals go`}: ${few(gone)}. ${gone.length === 1 ? "It was" : "They were"} never ${V.s.released ? "in a release" : "approved"}.`) : null,
      stubs.length ? h("li", {}, `${stubs.length === 1 ? "This individual stays" : `${stubs.length} individuals stay`} as an old identifier, replaced by the term, because others may use ${stubs.length === 1 ? "it" : "them"} already: ${few(stubs)}.`) : null,
      plan.moved.length ? h("li", {}, `Uses the term from now on: ${few(plan.moved.map(nameOf))}.`) : plan.done.length ? h("li", {}, `No class, rule or property uses ${plan.done.length === 1 ? "it" : "them"}, so nothing else changes.`) : null,
      plan.names.length ? h("li", {}, `Added as another name of the term: ${few(plan.names)}.`) : null,
      plan.lost.map((x) => h("li", { class: "warning" }, `${nameOf(x.v)}: its ${x.what.join(", ").replace(/, ([^,]*)$/, " and $1")} won't be copied. Copy what is worth keeping to the term first.`)),
      plan.stay.map((x) => h("li", { class: "warning" }, `${nameOf(x.v)} stays an individual: it has facts of its own (${few(x.facts.map(nameOf))}), so it is a particular thing and not only a word.`)),
      plan.kept.length ? h("li", { class: "warning" }, `Still use an individual, to change yourself: ${few(plan.kept)}.`) : null),
    plan.done.length ? h("p", { class: "small muted" }, "The queries of questions, and example data, aren't changed here. The checks say when a question has no answer any more.") : null].filter(Boolean));
  };
  go_.addEventListener("click", async () => {
    busy(go_, "Changing…");
    const said = plan.done.length === 1 ? `"${nameOf(plan.done[0][1])}"` : `${plan.done.length} values`;
    if (await commitAll([...plan.changes, ...also], `Use the term instead of an individual for ${said}`, `${said} ${plan.done.length === 1 ? "exists once now, as a term" : "exist once now, as terms"}.`)) after(plan);
  });
  dialog(...[h("h2", {}, one ? `Use a term instead of the individual "${nameOf(pairs[0][0])}"` : `Use the terms instead of ${plural(pairs.length, "individual")}`),
    h("p", {}, "For a word in a list, the term is enough. What uses the individual will use the term."),
    one ? h("div", {}, h("p", { class: "ed-label" }, "The term that means the same"), picker(choice, "term", { single: true, source: SOURCES.term, onchange: update })) : null,
    summary, h("div", { class: "ed-actions" }, go_, closeButton())].filter(Boolean));
  update();
}

/** For a new individual whose word is a term: is it a thing (`yes(term)`), or is the term enough (`no(term)`)? Call its
 * `refresh` when the name changes. */
export function thingQuestion(form, { yes, no }) {
  const box = h("div", { class: "ed-thing", "aria-live": "polite" });
  let asked = "";
  box.refresh = () => {
    const name = (form.labels[S.defaultLanguage] || "").trim();
    const t = !form.isNew || editor.isThing ? "" : form.term || (name ? termNamed(V, [name]) : "");
    if (t === asked) return;
    asked = t;
    if (!t) return box.replaceChildren();
    const cls = form.types.map((c) => O.name(c))[0];
    box.replaceChildren(h("p", {}, h("a", { href: SOURCES.term.href(t), target: "_blank" }, V.label(t)), " is a term already. ",
      h("strong", {}, "Is this one particular thing in the world, that you want to record facts about?")),
    h("p", { class: "ed-hint" }, `A carrier or a warehouse is a thing. A word in a list${cls ? `, like those of ${cls},` : ""} is not: the term can be the value itself.`),
    h("div", { class: "ed-actions-inline" },
      h("button", { class: "ed-btn", type: "button", onclick: () => yes(t) }, "Yes, it is a thing"),
      h("button", { class: "ed-btn", type: "button", onclick: () => no(t) }, "No, the term is enough")));
  };
  box.refresh();
  return box;
}
