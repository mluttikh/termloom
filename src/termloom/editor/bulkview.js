// The actions on a term, and changes to many terms at once, each planned first and shown before it is saved (bulk.js):
// merge, deprecate, change the identifier, move a branch, replace words, add to a group; and deleting a term.

import { ConflictError } from "./backends.js";
import { branchOf, deprecatePlan, linkedTo, mergePlan, movePlan, renamePlan, replacePlan } from "./bulk.js";
import { answersPath, answersText } from "./answers.js";
import { dataVerdict } from "./checking.js";
import { usedBy, usesOf } from "./datause.js";
import { FIELDS } from "./fields.js";
import { changeMembers } from "./groups.js";
import { go, newModule } from "./nav.js";
import { busy, closeButton, dialog, listOf, plural } from "./parts.js";
import { commitAll, refreshChanges, saveFirst } from "./saving.js";
import { nosText, readNos } from "./guideanswers.js";
import { B, dataUse, editor, guideFiles, isDirty, moduleTitle, O, S, setState, snapshotFiles, V, views, what } from "./state.js";
import { $, failed, h, toast } from "./ui.js";
import { picker, SOURCES } from "./widgets.js";

/** Why an old identifier has to stay (released.js heldBy), in words. */
const WHY_IT_STAYS = { release: "It was in a release, so others may use it.", data: "A data source uses it.", files: "Some files that can't be changed here use it.",
  unknown: "Others may use it: it isn't known here whether it was in a release." };

/** The box to keep an old identifier that nothing needs; hidden when it has to stay, or nothing is chosen yet. Ticked at first when files that the
 * editor doesn't change name it. */
function signpostBox(from, onchange) {
  const box = h("input", { type: "checkbox", checked: !!(S.usedElsewhere || {})[from], onchange });
  const el = h("label", { class: "ed-check", hidden: true }, box, " Leave a signpost at the old identifier: a deprecated entry that points to the new one");
  return { el, get on() { return box.checked; }, show(plan) { el.hidden = !plan || !!plan.held || plan.problems.length > 0; } };
}

/** What the editor doesn't change: the files that still name the old identifier, and the command that changes them too. */
function elsewhereLine(from, to, signpost) {
  const files = (S.usedElsewhere || {})[from];
  if (!files) return null;
  const which = files.length ? `${files.slice(0, 4).join(", ")}${files.length > 4 ? " and others" : ""}` : "Example data, a question, an article or a record";
  return h("li", { class: "warning" }, `${which} still name${files.length === 1 || !files.length ? "s" : ""} the old identifier${signpost ? "" : ", which will be gone"}. `,
    to ? ["On your computer, ", h("code", {}, `termloom rename ${to.from} ${to.id}`), " changes ", files.length === 1 ? "it" : "them", " too, instead of this."] : "Change that yourself afterwards.");
}

/** What else names an entity by its IRI and goes along to another one, when the old one goes: saved views, the guide's answers, and the
 * answers to data teams. Merged: a no to a question about the old term says nothing about the other. */
function followers(from, to, { merged = false } = {}) {
  const [a, b] = [JSON.stringify(from), JSON.stringify(to)];
  const inText = ([, text]) => text.includes(a);
  const swap = (text) => text.split(a).join(b);
  const without = (nos) => Object.fromEntries(Object.entries(nos).map(([k, xs]) => [k, xs.filter((x) => !x.about.includes(from))]));
  return {
    views: [...views].filter(inText).map(([path, text]) => ({ path, text: swap(text) })),
    guide: [...guideFiles].filter(inText).map(([path, text]) => ({ path, text: nosText(merged ? without(readNos(text)) : readNos(swap(text))) })), // in the order of the identifiers
    answers: dataUse.filter((s) => Object.values(s.answers || {}).some((x) => x.term === from))
      .map((s) => ({ path: answersPath(s.name), text: answersText(Object.fromEntries(Object.entries(s.answers).map(([k, x]) => [k, x.term === from ? { ...x, term: to } : x]))) })),
  };
}

/** Merge the open term into another: everything that pointed to it points to the other, and it goes, or is deprecated when others may use it. */
export function askMerge() {
  if (!editor || editor.form.isNew) return;
  if (isDirty()) return saveFirst();
  const from = editor.form.iri;
  const name = V.label(from);
  const choice = { into: "" };
  const summary = h("div", {});
  const go_ = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Merge");
  let plan = null;
  const box = signpostBox(from, () => update());
  const update = () => {
    plan = choice.into ? mergePlan(V, from, choice.into, { signpost: box.on, data: dataUse }) : null;
    box.show(plan);
    go_.disabled = !plan || plan.problems.length > 0;
    if (!plan) return summary.replaceChildren();
    if (plan.problems.length) return summary.replaceChildren(h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))));
    const into = V.label(choice.into);
    const others = [...new Set(plan.moved)].filter((x) => V.terms.has(x) || O.items.has(x)).map((x) => (V.terms.has(x) ? V.label(x) : O.name(x)));
    summary.replaceChildren(h("ul", {},
      h("li", {}, plan.signpost ? `"${name}" becomes deprecated, replaced by "${into}". Its page stays, so links to it keep working. ${WHY_IT_STAYS[plan.held] || ""}`
        : `"${name}" goes without a trace: it was never in a release, and no data uses it.`),
      elsewhereLine(from, null, plan.signpost),
      ...dataLines(from, into),
      plan.names.length ? h("li", {}, `"${into}" gets its names: ${[...new Set(plan.names)].join(", ")}.`) : null,
      others.length ? h("li", {}, `${others.length === 1 ? "1 term or class" : `${others.length} terms or classes`} that referred to "${name}" now refer to "${into}": ${others.slice(0, 8).join(", ")}${others.length > 8 ? ", …" : ""}.`) : null,
      groupsLine(plan.groups, into)),
      h("p", { class: "small muted" }, `Its definition and other fields ${plan.signpost ? `stay on "${name}"` : "go with it"}; copy what is worth keeping to "${into}" first.`));
  };
  go_.addEventListener("click", async () => {
    busy(go_, "Merging…");
    const into = V.label(choice.into), also = plan.signpost ? [] : Object.values(followers(from, choice.into, { merged: true })).flat();
    await commitAll([...plan.changes, ...also], `Merge "${name}" into "${into}"`, `Merged "${name}" into "${into}".`, { then: `term=${encodeURIComponent(V.terms.get(choice.into).id)}` });
  });
  const source = { ...SOURCES.term, find: (q) => SOURCES.term.find(q).filter((i) => i !== from) };
  dialog(h("h2", {}, `Merge "${name}" into another term`),
    h("p", {}, "Use this when two terms mean the same thing. Choose the term to keep:"),
    picker(choice, "into", { single: true, source, onchange: update }), summary, box.el,
    h("div", { class: "ed-actions" }, go_, closeButton()));
}

/** Add terms (IRIs; the table view's rows as filtered) to a group: one there is, or a new one with them. */
export function askAddToGroup(terms) {
  const choice = { group: "" };
  const say = h("p", { class: "muted small" });
  const go_ = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Add");
  const update = () => {
    const x = V.groups.get(choice.group);
    const fresh = x ? terms.filter((v) => !x.members.includes(v)) : [];
    go_.disabled = !x || !fresh.length;
    say.textContent = !x ? "" : fresh.length ? `${fresh.length} of the ${terms.length} terms aren't in "${V.groupName(x.iri)}" yet${x.ordered ? "; they go at the end of its order" : ""}.`
      : `They are all in "${V.groupName(x.iri)}" already.`;
  };
  go_.addEventListener("click", async () => {
    const x = V.groups.get(choice.group);
    const fresh = terms.filter((v) => !x.members.includes(v));
    const changes = V.groupFileChanges([[x.iri, (triples) => changeMembers(triples, x.iri, (ms) => [...ms, ...fresh])]]);
    busy(go_, "Adding…");
    if (await commitAll(changes, `Add ${fresh.length} term${fresh.length === 1 ? "" : "s"} to the group "${V.groupName(x.iri)}"`, `Added ${fresh.length} term${fresh.length === 1 ? "" : "s"} to "${V.groupName(x.iri)}".`)) go(`group=${encodeURIComponent(x.id)}&read`);
  });
  const module = V.terms.get(terms[0])?.module || S.modules[0]?.id;
  dialog(h("h2", {}, `Add ${terms.length === 1 ? "a term" : `${terms.length} terms`} to a group`),
    ...(V.groups.size ? [h("p", { class: "ed-label" }, "Group"), picker(choice, "group", { single: true, source: SOURCES.group, onchange: update }), say] : [h("p", {}, "There are no groups yet.")]),
    h("div", { class: "ed-actions" }, V.groups.size ? go_ : null,
      h("button", { class: "ed-btn", type: "button", onclick: () => { $("#ed-dialog").close(); setState({ groupSeed: [...terms] }); go(`newgroup=${encodeURIComponent(module)}`); } }, "New group with them…"),
      closeButton()));
  $("#ed-dialog .ed-chips input")?.focus();
}

/** For the deprecate and merge dialogs: the groups a term is in, and what happens to them. */
function groupsLine(groups, into) {
  if (!groups || !groups.length) return null;
  const names = groups.map((g) => `"${V.groupName(g)}"`).join(", ");
  return into ? h("li", {}, `In its group${groups.length === 1 ? "" : "s"} (${names}), "${into}" takes its place.`)
    : h("li", { class: "warning" }, `It stays in its group${groups.length === 1 ? "" : "s"} (${names}) until someone takes it out or says what replaces it.`);
}

/** For the deprecate and merge dialogs: the data that still uses the entity, and what its team is told. */
function dataLines(from, into) {
  return usesOf(dataUse, from).map((u) => h("li", { class: "warning" }, `${usedBy(u)} still use${u.count === 1 ? "s" : ""} it. `,
    into ? `The data team is told to use "${into}" when it next pulls the digest.` : "Say what replaces it, so the data team knows what to use instead."));
}

/** Deprecate or withdraw the open term: why, what replaces it, and what happens to what points to it. */
export function askDeprecate() {
  if (!editor || editor.form.isNew) return;
  if (isDirty()) return saveFirst();
  const from = editor.form.iri;
  const name = V.label(from);
  const choice = { into: "", status: "deprecated" };
  const reason = h("textarea", { class: "ed-input", rows: 2, placeholder: "Why, in a sentence: it shows on its page" });
  const summary = h("div", {});
  const go_ = h("button", { class: "ed-btn primary", type: "button" }, "Deprecate");
  let plan = null;
  const nameOf = (x) => (V.terms.has(x) ? V.label(x) : O.items.has(x) ? O.name(x) : x);
  const update = () => {
    plan = deprecatePlan(V, from, { into: choice.into, status: choice.status, reason: reason.value, today: new Date().toISOString().slice(0, 10) });
    go_.textContent = choice.status === "withdrawn" ? "Withdraw" : "Deprecate";
    go_.disabled = plan.problems.length > 0;
    if (plan.problems.length) return summary.replaceChildren(h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))));
    const into = choice.into ? V.label(choice.into) : "";
    const down = plan.moved.filter((m) => m.how === "broader").map((m) => nameOf(m.s));
    const rel = plan.moved.filter((m) => m.how === "related").map((m) => nameOf(m.s));
    const other = plan.moved.filter((m) => m.how === "other").map((m) => nameOf(m.s));
    const ups = (V.terms.get(from).broader || []).map((b) => V.label(b));
    const few = (xs) => `${xs.slice(0, 6).join(", ")}${xs.length > 6 ? ", …" : ""}`;
    summary.replaceChildren(h("ul", {},
      h("li", {}, `"${name}" becomes ${choice.status}${into ? `, replaced by "${into}"` : ""}. Its page stays, so links to it keep working; it says to use ${into ? `"${into}"` : "other terms"} instead.`),
      ...dataLines(from, into),
      down.length ? h("li", {}, `Its narrower terms (${few(down)}) go ${into ? `under "${into}"` : ups.length ? `up to ${ups.map((u) => `"${u}"`).join(" and ")}` : "to the top of the module"}.`) : null,
      rel.length ? h("li", {}, into ? `Terms related to it (${few(rel)}) are related to "${into}" instead.` : `Terms related to it lose that link: ${few(rel)}.`) : null,
      other.length ? h("li", {}, `Others that referred to it now refer to "${into}": ${few(other)}.`) : null,
      groupsLine(plan.groups, into),
      plan.kept.length ? h("li", { class: "warning" }, `Still point to it, to check yourself: ${few([...new Set(plan.kept.map((k) => (O.items.has(k.s) ? `the ${what(O.items.get(k.s).kind)} ${O.name(k.s)}` : nameOf(k.s))))])}.`) : null));
  };
  const status = h("fieldset", { class: "ed-choices" }, h("legend", {}, "Which is it?"),
    ...[["deprecated", "Deprecated: it was used, but shouldn't be any more."], ["withdrawn", "Withdrawn: it was proposed, but rejected before it was approved."]].map(([v, text]) =>
      h("label", {}, h("input", { type: "radio", name: "ed-dep-status", value: v, checked: v === choice.status, onchange: () => { choice.status = v; update(); } }), ` ${text}`)));
  reason.addEventListener("input", update);
  go_.addEventListener("click", async () => {
    busy(go_, choice.status === "withdrawn" ? "Withdrawing…" : "Deprecating…");
    const verb = choice.status === "withdrawn" ? "Withdraw" : "Deprecate";
    if (await commitAll(plan.changes, `${verb} "${name}"${choice.into ? ` (replaced by "${V.label(choice.into)}")` : ""}`, `${verb === "Withdraw" ? "Withdrew" : "Deprecated"} "${name}".`)) go(`term=${encodeURIComponent(V.terms.get(from).id)}&read`);
  });
  const source = { ...SOURCES.term, find: (q) => SOURCES.term.find(q).filter((i) => i !== from) };
  dialog(h("h2", {}, `Deprecate "${name}"`),
    h("p", {}, "Use this when a term should no longer be used. To combine two terms that mean the same, use Merge instead."),
    status,
    h("label", { class: "ed-label" }, "Why", reason),
    h("p", { class: "ed-label" }, "Replaced by (if one term replaces it)"), picker(choice, "into", { single: true, source, onchange: update }),
    summary, h("div", { class: "ed-actions" }, go_, closeButton()));
  update();
  reason.focus();
}

/** Change the identifier (IRI) of the open term, class, property or individual (bulk.js renamePlan): it moves to
 * the new IRI and file. The old IRI goes, or stays as a tombstone that says where it went when others may use it. */
export function askRename() {
  if (!editor || editor.form.isNew) return;
  if (isDirty()) return saveFirst();
  const from = editor.form.iri;
  const isTerm = V.terms.has(from);
  const entity = isTerm ? V.terms.get(from) : O.items.get(from);
  const kind = isTerm ? "term" : what(entity.kind);
  const name = isTerm ? V.label(from) : O.name(from);
  const nameOf = (x) => (V.terms.has(x) ? V.label(x) : V.groups.has(x) ? `the group ${V.groupName(x)}` : O.items.has(x) ? `the ${what(O.items.get(x).kind)} ${O.name(x)}` : x);
  const curie = (v) => {
    const best = Object.entries(S.prefixes || {}).filter(([p, ns]) => p && v.startsWith(ns) && v !== ns).sort((a, b) => b[1].length - a[1].length)[0];
    return best ? `${best[0]}:${v.slice(best[1].length)}` : v;
  };
  const input = h("input", { class: "ed-input", value: entity.id, spellcheck: false, "aria-label": "New identifier" });
  const summary = h("div", {});
  const go_ = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Change identifier");
  let plan = null, also = { views: [], guide: [], answers: [] };
  const box = signpostBox(from, () => update());
  const update = () => {
    const caseOnly = input.value.trim().toLowerCase() === entity.id.toLowerCase(); // then there is no room for a signpost
    plan = renamePlan(V, O, from, input.value, { today: new Date().toISOString().slice(0, 10), signpost: box.on && !caseOnly, data: dataUse });
    box.show(plan.changes.length && !caseOnly ? plan : null);
    go_.disabled = !plan.changes.length || plan.problems.length > 0;
    if (plan.problems.length) return summary.replaceChildren(h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))));
    if (!plan.changes.length) return summary.replaceChildren();
    also = followers(from, plan.to);
    const others = plan.moved.filter((x) => x !== from && x !== plan.to).map(nameOf);
    const files = plan.changes.length - 2; // besides its old and its new file
    const few = (xs) => `${xs.slice(0, 6).join(", ")}${xs.length > 6 ? ", …" : ""}`;
    summary.replaceChildren(h("ul", {},
      h("li", {}, `"${name}" gets the identifier `, h("code", {}, curie(plan.to)), ` and the file ${plan.path}.`),
      plan.signpost ? h("li", {}, "The old identifier ", h("code", {}, curie(from)), ` stays, in ${plan.home}, as a deprecated entry that says it was renamed and points to the new one. ${WHY_IT_STAYS[plan.held] || ""}`)
        : h("li", {}, "The old identifier ", h("code", {}, curie(from)), " goes without a trace: it was never in a release, and no data uses it."),
      elsewhereLine(from, { from: curie(from), id: input.value.trim() }, plan.signpost),
      ...usesOf(dataUse, from).map((u) => h("li", { class: "warning" }, `${usedBy(u)} still use${u.count === 1 ? "s" : ""} the old identifier. The data team is told about the new one when it next pulls the digest.`)),
      others.length ? h("li", {}, `${others.length === 1 ? "1 other" : `${others.length} others`} that referred to it now use the new identifier: ${few(others)}.`)
        : files > 0 ? h("li", {}, `${files === 1 ? "1 other file" : `${files} other files`} now use${files === 1 ? "s" : ""} the new identifier.`) : null,
      also.views.length ? h("li", {}, `Saved views that show it follow: ${few(also.views.map((c) => c.path))}.`) : null,
      plan.kept.length ? h("li", { class: "warning" }, `Still use the old identifier, to change yourself: ${few([...new Set(plan.kept.map((k) => k.path))])}.`) : null),
      ...(plan.signpost ? [h("p", { class: "small muted" }, "Data and other tools that use the old identifier should switch: the old one is no longer to be used.")] : []));
  };
  input.addEventListener("input", update);
  go_.addEventListener("click", async () => {
    busy(go_, "Changing…");
    const id = input.value.trim();
    await commitAll([...plan.changes, ...Object.values(also).flat()], `Change the identifier of "${name}" to ${id}`, `"${name}" is now ${curie(plan.to)}.`,
      { then: isTerm ? `term=${encodeURIComponent(id)}` : `${entity.kind === "individual" ? "individual" : "class"}=${encodeURIComponent(id)}` });
  });
  dialog(h("h2", {}, `Change the identifier of "${name}"`),
    h("p", {}, `The identifier is the last part of the ${kind}'s IRI and the name of its file. The first release makes it permanent; until then it can change freely. To change only the name people see, edit the name.`),
    h("label", { class: "ed-label" }, "New identifier", input),
    summary, box.el, h("div", { class: "ed-actions" }, go_, closeButton()));
  update();
  input.select();
}

/** Move the open term to another module. */
export function askMoveTerm() {
  if (!editor || editor.form.isNew) return;
  askMove([editor.form.iri], { narrower: true });
}

/** Move terms, classes, properties and individuals (IRIs) to another module, or to a new one made for them. `narrower` and `classes`:
 * whether the narrower terms, and what the ontology has for the terms, go along at first; `module`: the one that is chosen at first. */
export function askMove(keys, { narrower = false, classes = true, module = "" } = {}) {
  if (isDirty()) return saveFirst();
  const nameOf = (v) => (V.terms.has(v) ? V.label(v) : O.name(v));
  const chosen = keys.filter((v) => V.terms.has(v) || O.items.has(v));
  if (!chosen.length) return;
  const one = chosen.length === 1;
  const below = [...new Set(chosen.filter((v) => V.terms.has(v)).flatMap((v) => branchOf(V, v)))].filter((v) => !chosen.includes(v));
  const here = new Set(chosen.map((v) => (V.terms.get(v) || O.items.get(v)).module));
  const others = S.modules.filter((m) => here.size > 1 || !here.has(m.id));
  const fresh = S.mode === "local" ? h("option", { value: NEW_MODULE }, "A new module…") : null;
  const select = h("select", { class: "ed-input" }, others.map((m) => h("option", { value: m.id, selected: m.id === module }, m.title)), fresh);
  const few = (xs) => `${xs.slice(0, 8).map(nameOf).join(", ")}${xs.length > 8 ? ` and ${xs.length - 8} more` : ""}`;
  const box = (checked) => {
    const input = h("input", { type: "checkbox", checked, onchange: () => update() }), text = h("span", {});
    const el = h("label", { class: "ed-check" }, input, " ", text);
    return { el, get on() { return input.checked; }, say(things, words) { el.hidden = !things.length; text.textContent = `${words}: ${few(things)}`; } };
  };
  /** "Pallet", "2 terms", "3 classes", "4 terms and classes" */
  const counted = (xs) => {
    const terms = xs.filter((v) => V.terms.has(v)).length, kinds = new Set(xs.filter((v) => !V.terms.has(v)).map((v) => what(O.items.get(v).kind)));
    const rest = kinds.size === 1 ? { class: "classes", property: "properties", individual: "individuals" }[[...kinds][0]] : "things in the ontology";
    return xs.length === 1 ? `"${nameOf(xs[0])}"` : !kinds.size ? plural(terms, "term") : `${xs.length} ${terms ? "terms and " : ""}${rest}`;
  };
  const withNarrower = box(narrower), withClasses = box(classes);
  const problems = h("ul", { class: "ed-problems" }), total = h("p", { class: "small muted" });
  const go_ = h("button", { class: "ed-btn primary", type: "button" }, "Move");
  let plan = null;
  const update = () => {
    const all = [...chosen, ...(withNarrower.on ? below : [])];
    withNarrower.say(below, `Also ${below.length === 1 ? "the narrower term" : `the ${below.length} narrower terms`}`);
    const linked = linkedTo(O, all.filter((v) => V.terms.has(v))).filter((v) => !all.includes(v));
    withClasses.say(linked, `Also ${linked.length === 1 ? `the ${what(O.items.get(linked[0]).kind)}` : `the ${counted(linked)}`} in the ontology`);
    const makes = select.value === NEW_MODULE;
    plan = makes ? null : movePlan(V, O, all, select.value, { classes: withClasses.on, guide: Object.fromEntries(guideFiles) });
    problems.replaceChildren(...(plan ? plan.problems : []).map((p) => h("li", { class: "error" }, p)));
    go_.textContent = makes ? "Make the module…" : "Move";
    go_.disabled = !select.value || !!plan?.problems.length;
    const stays = plan ? all.length + (withClasses.on ? linked.length : 0) - plan.terms.length - plan.items.length : 0;
    total.textContent = makes ? "First you give the new module a name. Then this window opens again, with the same choice."
      : `Everything keeps its identifier and its links, so nothing that refers to it changes.${stays && !plan.problems.length ? ` ${plural(stays, "thing")} of these ${stays === 1 ? "is" : "are"} there already.` : ""}`;
  };
  select.addEventListener("change", update);
  go_.addEventListener("click", async () => {
    if (!plan) { $("#ed-dialog").close(); return newModule({ keys: chosen, narrower: withNarrower.on, classes: withClasses.on }); }
    const title = moduleTitle(select.value), moved = counted([...plan.terms, ...plan.items]);
    busy(go_, "Moving…");
    await commitAll(plan.changes, `Move ${moved}${one && plan.terms.length + plan.items.length > 1 ? ` (${nameOf(chosen[0])} and what goes with it)` : ""} to ${title}`, `Moved ${moved} to ${title}.`);
  });
  dialog(h("h2", {}, `Move ${counted(chosen)} to another module`),
    ...(one ? [] : [h("p", {}, `${few(chosen)}.`)]),
    h("label", { class: "ed-field" }, h("span", {}, "To module"), select),
    withNarrower.el, withClasses.el, problems, total, h("div", { class: "ed-actions" }, go_, closeButton()));
  update();
}
const NEW_MODULE = "+";

/** Find and replace in a module's names, other names and definitions. */
export function askReplace(moduleId) {
  const find = h("input", { class: "ed-input", placeholder: "Find" });
  const repl = h("input", { class: "ed-input", placeholder: "Replace with" });
  const box = (label, checked) => { const el = h("input", { type: "checkbox", checked }); return [el, h("label", { class: "ed-check" }, el, ` ${label}`)]; };
  const [names, namesL] = box("Names", true);
  const [syns, synsL] = box("Other names", true);
  const [defs, defsL] = box("Definitions", false);
  const [mcase, mcaseL] = box("Match upper/lower case", false);
  const [words, wordsL] = box("Whole words only", true);
  const [keep, keepL] = box("Keep old names as other names", true);
  const preview = h("div", {});
  const apply = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Replace");
  let plan = null;
  const update = () => {
    const fields = [names.checked && "labels", syns.checked && "synonyms", defs.checked && "definitions"].filter(Boolean);
    plan = replacePlan(V, moduleId, find.value, repl.value, { fields, matchCase: mcase.checked, wholeWords: words.checked, keepOld: keep.checked });
    const n = new Set(plan.items.map((i) => i.iri)).size;
    apply.disabled = !plan.changes.length || plan.problems.length > 0;
    apply.textContent = n ? `Replace in ${plural(n, "term")}` : "Replace";
    const wordOf = (key) => FIELDS.find((f) => f.form === key).one;
    preview.replaceChildren(...[
      plan.problems.length ? h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))) : null,
      find.value ? (plan.items.length ? listOf(plan.items.map((i) => [h("span", { class: "muted small" }, `${wordOf(i.field)}${i.lang && i.lang !== S.defaultLanguage ? ` (${i.lang})` : ""}: `), h("del", {}, i.before), " → ", h("ins", {}, i.after)])) : h("p", { class: "muted" }, "Not found.")) : null].filter(Boolean));
  };
  for (const el of [find, repl]) el.addEventListener("input", update);
  for (const el of [names, syns, defs, mcase, words, keep]) el.addEventListener("change", update);
  apply.addEventListener("click", async () => {
    const n = new Set(plan.items.map((i) => i.iri)).size;
    busy(apply, "Saving…");
    await commitAll(plan.changes, `Replace "${find.value}" with "${repl.value}" in ${plural(n, "term")}`, `Replaced in ${plural(n, "term")}.`);
  });
  dialog(h("h2", {}, `Find and replace in ${moduleTitle(moduleId)}`),
    h("div", { class: "ed-grid2" }, find, repl),
    h("p", { class: "ed-checks" }, namesL, synsL, defsL), h("p", { class: "ed-checks" }, mcaseL, wordsL, keepL),
    preview, h("div", { class: "ed-actions" }, apply, closeButton()));
  find.focus();
}

// -- deleting a term ---------------------------------------------------------------------------------

export async function askDelete() {
  if (!editor || editor.form.isNew) return;
  if (isDirty()) return saveFirst();
  const t = V.terms.get(editor.form.iri);
  const name = V.label(t.iri);
  const dlg = $("#ed-dialog");
  const close = (text) => h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, text);
  let verdict, original;
  try {
    // The official version: what the editor started from, and the file as the backend has it officially.
    original = await B.original(t.path);
    verdict = dataVerdict(t.iri, name) || V.deletable(t, [...snapshotFiles.values(), ...(original ? [original.text] : [])]);
  } catch (e) {
    return failed("Could not check the term", e);
  }
  if (!verdict.ok) {
    dlg.replaceChildren(h("h2", {}, `"${name}" can't be deleted`), h("p", {}, verdict.reason),
      h("p", { class: "small muted" }, `Only terms that were never ${S.released ? "in a release" : "approved"}, and that no other term and no data refers to, can be deleted.`),
      h("div", { class: "ed-actions" }, close("Close")));
  } else {
    const del = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
      del.disabled = true;
      try {
        const changes = V.deletion(t, editor.file);
        await B.commit(changes, `Delete term "${name}"`);
        for (const c of changes) V.setFile(c.path, c.text);
        dlg.close();
        setState({ editor: null });
        await refreshChanges();
        toast(`Deleted "${name}".`);
        go(`module=${t.module}`);
      } catch (e) {
        dlg.close();
        failed("Could not delete", e);
        if (e instanceof ConflictError) editor.reopen();
      }
    } }, "Delete");
    dlg.replaceChildren(h("h2", {}, `Delete "${name}"?`),
      original && t.status !== "draft" && S.released ? h("p", {}, `It is ${t.status || "published"}, but it was never in a release, so it can go without a trace.`) : "",
      h("p", {}, !original ? "It is new in your changes, so this removes it completely."
        : B.kind === "github" ? "The term is removed in your changes. Until they are accepted, Undo in Your changes brings it back."
        : "The term's file is removed from your project folder. Until you commit, Undo in Your changes brings it back."),
      h("div", { class: "ed-actions" }, del, close("Cancel")));
  }
  if (!dlg.open) dlg.showModal();
}
