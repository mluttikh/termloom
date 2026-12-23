// Changes to many terms at once, each planned first and shown before it is saved (bulk.js): merge, deprecate, change
// the identifier, move a branch, replace words, add to a group.

import { branchOf, deprecatePlan, mergePlan, moveBranchPlan, renamePlan, replacePlan } from "./bulk.js";
import { usedBy, usesOf } from "./datause.js";
import { FIELDS } from "./fields.js";
import { changeMembers } from "./groups.js";
import { E } from "./shared.js";
import { $, h } from "./ui.js";
import { SOURCES, picker } from "./widgets.js";

/** Merge the open term into another: it is deprecated, and everything that pointed to it points to the other. */
export function askMerge() {
  if (!E.editor || E.editor.form.isNew) return;
  if (E.editor.dirty) return E.saveFirst();
  const from = E.editor.form.iri;
  const name = E.V.label(from);
  const choice = { into: "" };
  const summary = h("div", {});
  const go_ = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Merge");
  let plan = null;
  const update = () => {
    plan = choice.into ? mergePlan(E.V, from, choice.into) : null;
    go_.disabled = !plan || plan.problems.length > 0;
    if (!plan) return summary.replaceChildren();
    if (plan.problems.length) return summary.replaceChildren(h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))));
    const into = E.V.label(choice.into);
    const others = plan.moved.filter((x) => E.V.terms.has(x) || E.O.items.has(x)).map((x) => (E.V.terms.has(x) ? E.V.label(x) : E.O.name(x)));
    summary.replaceChildren(h("ul", {},
      h("li", {}, `"${name}" becomes deprecated, replaced by "${into}". Its page stays, so links to it keep working.`),
      ...dataLines(from, into),
      plan.names.length ? h("li", {}, `"${into}" gets its names: ${plan.names.join(", ")}.`) : null,
      others.length ? h("li", {}, `${others.length === 1 ? "1 term or class" : `${others.length} terms or classes`} that referred to "${name}" now refer to "${into}": ${others.slice(0, 8).join(", ")}${others.length > 8 ? ", …" : ""}.`) : null,
      groupsLine(plan.groups, into)),
      h("p", { class: "small muted" }, `Its definition and other fields stay on "${name}"; copy what is worth keeping to "${into}" first.`));
  };
  go_.addEventListener("click", async () => {
    E.busy(go_, "Merging…");
    if (await E.commitAll(plan.changes, `Merge "${name}" into "${E.V.label(choice.into)}"`, `Merged "${name}" into "${E.V.label(choice.into)}".`)) E.go(`term=${encodeURIComponent(E.V.terms.get(choice.into).id)}`);
  });
  const source = { ...SOURCES.term, find: (q) => SOURCES.term.find(q).filter((i) => i !== from) };
  E.dialog(h("h2", {}, `Merge "${name}" into another term`),
    h("p", {}, "Use this when two terms mean the same thing. Choose the term to keep:"),
    picker(choice, "into", { single: true, source, onchange: update }), summary,
    h("div", { class: "ed-actions" }, go_, E.closeButton()));
}

/** Add terms (IRIs; the table view's rows as filtered) to a group: one there is, or a new one with them. */
export function askAddToGroup(terms) {
  const choice = { group: "" };
  const say = h("p", { class: "muted small" });
  const go_ = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Add");
  const update = () => {
    const x = E.V.groups.get(choice.group);
    const fresh = x ? terms.filter((v) => !x.members.includes(v)) : [];
    go_.disabled = !x || !fresh.length;
    say.textContent = !x ? "" : fresh.length ? `${fresh.length} of the ${terms.length} terms aren't in "${E.V.groupName(x.iri)}" yet${x.ordered ? "; they go at the end of its order" : ""}.`
      : `They are all in "${E.V.groupName(x.iri)}" already.`;
  };
  go_.addEventListener("click", async () => {
    const x = E.V.groups.get(choice.group);
    const fresh = terms.filter((v) => !x.members.includes(v));
    const changes = E.V.groupFileChanges([[x.iri, (triples) => changeMembers(triples, x.iri, (ms) => [...ms, ...fresh])]]);
    E.busy(go_, "Adding…");
    if (await E.commitAll(changes, `Add ${fresh.length} term${fresh.length === 1 ? "" : "s"} to the group "${E.V.groupName(x.iri)}"`, `Added ${fresh.length} term${fresh.length === 1 ? "" : "s"} to "${E.V.groupName(x.iri)}".`)) E.go(`group=${encodeURIComponent(x.id)}&read`);
  });
  const module = E.V.terms.get(terms[0])?.module || E.S.modules[0]?.id;
  E.dialog(h("h2", {}, `Add ${terms.length === 1 ? "a term" : `${terms.length} terms`} to a group`),
    ...(E.V.groups.size ? [h("p", { class: "ed-label" }, "Group"), picker(choice, "group", { single: true, source: SOURCES.group, onchange: update }), say] : [h("p", {}, "There are no groups yet.")]),
    h("div", { class: "ed-actions" }, E.V.groups.size ? go_ : null,
      h("button", { class: "ed-btn", type: "button", onclick: () => { $("#ed-dialog").close(); E.groupSeed = [...terms]; E.go(`newgroup=${encodeURIComponent(module)}`); } }, "New group with them…"),
      E.closeButton()));
  $("#ed-dialog .ed-chips input")?.focus();
}

/** For the deprecate and merge dialogs: the groups a term is in, and what happens to them. */
function groupsLine(groups, into) {
  if (!groups || !groups.length) return null;
  const names = groups.map((g) => `"${E.V.groupName(g)}"`).join(", ");
  return into ? h("li", {}, `In its group${groups.length === 1 ? "" : "s"} (${names}), "${into}" takes its place.`)
    : h("li", { class: "warning" }, `It stays in its group${groups.length === 1 ? "" : "s"} (${names}) until someone takes it out or says what replaces it.`);
}

/** For the deprecate and merge dialogs: the data that still uses the entity, and what its team is told. */
function dataLines(from, into) {
  return usesOf(E.dataUse, from).map((u) => h("li", { class: "warning" }, `${usedBy(u)} still use${u.count === 1 ? "s" : ""} it. `,
    into ? `The data team is told to use "${into}" when it next pulls the digest.` : "Say what replaces it, so the data team knows what to use instead."));
}

/** Deprecate or withdraw the open term: why, what replaces it, and what happens to what points to it. */
export function askDeprecate() {
  if (!E.editor || E.editor.form.isNew) return;
  if (E.editor.dirty) return E.saveFirst();
  const from = E.editor.form.iri;
  const name = E.V.label(from);
  const choice = { into: "", status: "deprecated" };
  const reason = h("textarea", { class: "ed-input", rows: 2, placeholder: "Why, in a sentence: it shows on its page" });
  const summary = h("div", {});
  const go_ = h("button", { class: "ed-btn primary", type: "button" }, "Deprecate");
  let plan = null;
  const nameOf = (x) => (E.V.terms.has(x) ? E.V.label(x) : E.O.items.has(x) ? E.O.name(x) : x);
  const update = () => {
    plan = deprecatePlan(E.V, from, { into: choice.into, status: choice.status, reason: reason.value, today: new Date().toISOString().slice(0, 10) });
    go_.textContent = choice.status === "withdrawn" ? "Withdraw" : "Deprecate";
    go_.disabled = plan.problems.length > 0;
    if (plan.problems.length) return summary.replaceChildren(h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))));
    const into = choice.into ? E.V.label(choice.into) : "";
    const down = plan.moved.filter((m) => m.how === "broader").map((m) => nameOf(m.s));
    const rel = plan.moved.filter((m) => m.how === "related").map((m) => nameOf(m.s));
    const other = plan.moved.filter((m) => m.how === "other").map((m) => nameOf(m.s));
    const ups = (E.V.terms.get(from).broader || []).map((b) => E.V.label(b));
    const few = (xs) => `${xs.slice(0, 6).join(", ")}${xs.length > 6 ? ", …" : ""}`;
    summary.replaceChildren(h("ul", {},
      h("li", {}, `"${name}" becomes ${choice.status}${into ? `, replaced by "${into}"` : ""}. Its page stays, so links to it keep working; it says to use ${into ? `"${into}"` : "other terms"} instead.`),
      ...dataLines(from, into),
      down.length ? h("li", {}, `Its narrower terms (${few(down)}) go ${into ? `under "${into}"` : ups.length ? `up to ${ups.map((u) => `"${u}"`).join(" and ")}` : "to the top of the module"}.`) : null,
      rel.length ? h("li", {}, into ? `Terms related to it (${few(rel)}) are related to "${into}" instead.` : `Terms related to it lose that link: ${few(rel)}.`) : null,
      other.length ? h("li", {}, `Others that referred to it now refer to "${into}": ${few(other)}.`) : null,
      groupsLine(plan.groups, into),
      plan.kept.length ? h("li", { class: "warning" }, `Still point to it, to check yourself: ${few([...new Set(plan.kept.map((k) => (E.O.items.has(k.s) ? `the ${E.what(E.O.items.get(k.s).kind)} ${E.O.name(k.s)}` : nameOf(k.s))))])}.`) : null));
  };
  const status = h("fieldset", { class: "ed-choices" }, h("legend", {}, "Which is it?"),
    ...[["deprecated", "Deprecated: it was used, but shouldn't be any more."], ["withdrawn", "Withdrawn: it was proposed, but rejected before it was approved."]].map(([v, text]) =>
      h("label", {}, h("input", { type: "radio", name: "ed-dep-status", value: v, checked: v === choice.status, onchange: () => { choice.status = v; update(); } }), ` ${text}`)));
  reason.addEventListener("input", update);
  go_.addEventListener("click", async () => {
    E.busy(go_, choice.status === "withdrawn" ? "Withdrawing…" : "Deprecating…");
    const verb = choice.status === "withdrawn" ? "Withdraw" : "Deprecate";
    if (await E.commitAll(plan.changes, `${verb} "${name}"${choice.into ? ` (replaced by "${E.V.label(choice.into)}")` : ""}`, `${verb === "Withdraw" ? "Withdrew" : "Deprecated"} "${name}".`)) E.go(`term=${encodeURIComponent(E.V.terms.get(from).id)}&read`);
  });
  const source = { ...SOURCES.term, find: (q) => SOURCES.term.find(q).filter((i) => i !== from) };
  E.dialog(h("h2", {}, `Deprecate "${name}"`),
    h("p", {}, "Use this when a term should no longer be used. To combine two terms that mean the same, use Merge instead."),
    status,
    h("label", { class: "ed-label" }, "Why", reason),
    h("p", { class: "ed-label" }, "Replaced by (if one term replaces it)"), picker(choice, "into", { single: true, source, onchange: update }),
    summary, h("div", { class: "ed-actions" }, go_, E.closeButton()));
  update();
  reason.focus();
}

/** Change the identifier (IRI) of the open term, class, property or individual (bulk.js renamePlan): it moves to
 * the new IRI and file, and the old IRI stays as a tombstone that says where it went. */
export function askRename() {
  if (!E.editor || E.editor.form.isNew) return;
  if (E.editor.dirty) return E.saveFirst();
  const from = E.editor.form.iri;
  const isTerm = E.V.terms.has(from);
  const entity = isTerm ? E.V.terms.get(from) : E.O.items.get(from);
  const kind = isTerm ? "term" : E.what(entity.kind);
  const name = isTerm ? E.V.label(from) : E.O.name(from);
  const nameOf = (x) => (E.V.terms.has(x) ? E.V.label(x) : E.O.items.has(x) ? `the ${E.what(E.O.items.get(x).kind)} ${E.O.name(x)}` : x);
  const curie = (v) => {
    const best = Object.entries(E.S.prefixes || {}).filter(([p, ns]) => p && v.startsWith(ns) && v !== ns).sort((a, b) => b[1].length - a[1].length)[0];
    return best ? `${best[0]}:${v.slice(best[1].length)}` : v;
  };
  const input = h("input", { class: "ed-input", value: entity.id, spellcheck: false, "aria-label": "New identifier" });
  const summary = h("div", {});
  const go_ = h("button", { class: "ed-btn primary", type: "button", disabled: true }, "Change identifier");
  let plan = null, viewChanges = [];
  const update = () => {
    plan = renamePlan(E.V, E.O, from, input.value, { today: new Date().toISOString().slice(0, 10) });
    go_.disabled = !plan.changes.length || plan.problems.length > 0;
    if (plan.problems.length) return summary.replaceChildren(h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))));
    if (!plan.changes.length) return summary.replaceChildren();
    // Saved views name entities by IRI: they follow too.
    const [a, b] = [JSON.stringify(from), JSON.stringify(plan.to)];
    viewChanges = [...E.views].filter(([, text]) => text.includes(a)).map(([path, text]) => ({ path, text: text.split(a).join(b) }));
    const others = plan.moved.filter((x) => x !== from && x !== plan.to).map(nameOf);
    const files = plan.changes.length - 2; // besides its old and its new file
    const few = (xs) => `${xs.slice(0, 6).join(", ")}${xs.length > 6 ? ", …" : ""}`;
    summary.replaceChildren(h("ul", {},
      h("li", {}, `"${name}" gets the identifier `, h("code", {}, curie(plan.to)), ` and the file ${plan.path}.`),
      h("li", {}, "The old identifier ", h("code", {}, curie(from)), ` stays, in ${plan.home}, as a deprecated entry that says it was renamed and points to the new one. Links, data and other ontologies that still use it can find where it went.`),
      ...usesOf(E.dataUse, from).map((u) => h("li", { class: "warning" }, `${usedBy(u)} still use${u.count === 1 ? "s" : ""} the old identifier. The data team is told about the new one when it next pulls the digest.`)),
      others.length ? h("li", {}, `${others.length === 1 ? "1 other" : `${others.length} others`} that referred to it now use the new identifier: ${few(others)}.`)
        : files > 0 ? h("li", {}, `${files === 1 ? "1 other file" : `${files} other files`} now use${files === 1 ? "s" : ""} the new identifier.`) : null,
      viewChanges.length ? h("li", {}, `Saved views that show it follow: ${few(viewChanges.map((c) => c.path))}.`) : null,
      plan.kept.length ? h("li", { class: "warning" }, `Still use the old identifier, to change yourself: ${few([...new Set(plan.kept.map((k) => k.path))])}.`) : null),
      h("p", { class: "small muted" }, "Data and other tools that use the old identifier should switch: the old one is no longer to be used. Example data and the queries of competency questions aren't changed here; 'termloom rename' changes those too."));
  };
  input.addEventListener("input", update);
  go_.addEventListener("click", async () => {
    E.busy(go_, "Changing…");
    const id = input.value.trim();
    if (await E.commitAll([...plan.changes, ...viewChanges], `Change the identifier of "${name}" to ${id}`, `"${name}" is now ${curie(plan.to)}.`)) {
      E.go(isTerm ? `term=${encodeURIComponent(id)}` : `${entity.kind === "individual" ? "individual" : "class"}=${encodeURIComponent(id)}`);
    }
  });
  E.dialog(h("h2", {}, `Change the identifier of "${name}"`),
    h("p", {}, `The identifier is the last part of the ${kind}'s IRI and the name of its file. Others may use it already, in links, data or other ontologies: change it only when it is wrong. To change only the name people see, edit the name.`),
    h("label", { class: "ed-label" }, "New identifier", input),
    summary, h("div", { class: "ed-actions" }, go_, E.closeButton()));
  update();
  input.select();
}

/** Move the open term and its narrower terms to another module. */
export function askMoveBranch() {
  if (!E.editor || E.editor.form.isNew) return;
  if (E.editor.dirty) return E.saveFirst();
  const top = E.editor.form.iri;
  const name = E.V.label(top);
  const branch = branchOf(E.V, top);
  const here = E.V.terms.get(top).module;
  const others = E.S.modules.filter((m) => m.id !== here);
  const select = h("select", { class: "ed-input" }, others.map((m) => h("option", { value: m.id }, m.title)));
  const problems = h("ul", { class: "ed-problems" });
  const move = h("button", { class: "ed-btn primary", type: "button" }, "Move");
  const check = () => {
    const plan = moveBranchPlan(E.V, top, select.value);
    problems.replaceChildren(...plan.problems.map((p) => h("li", { class: "error" }, p)));
    move.disabled = plan.problems.length > 0;
    return plan;
  };
  select.addEventListener("change", check);
  move.addEventListener("click", async () => {
    const plan = check();
    if (plan.problems.length) return;
    const title = E.moduleTitle(select.value);
    E.busy(move, "Moving…");
    if (await E.commitAll(plan.changes, `Move "${name}" and its narrower terms to ${title}`, `Moved ${E.plural(branch.length, "term")} to ${title}.`)) E.go(`term=${encodeURIComponent(E.V.terms.get(top).id)}`);
  });
  E.dialog(h("h2", {}, `Move "${name}" with its narrower terms`),
    h("p", {}, `Moves ${E.plural(branch.length, "term")} to another module: `, branch.slice(0, 10).map((i) => E.V.label(i)).join(", "), branch.length > 10 ? ", …" : "", "."),
    h("label", { class: "ed-field" }, h("span", {}, "To module"), select),
    h("p", { class: "small muted" }, `They keep their identifiers, so links keep working. "${name}" stays under its broader terms.`),
    problems, h("div", { class: "ed-actions" }, move, E.closeButton()));
  check();
}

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
    plan = replacePlan(E.V, moduleId, find.value, repl.value, { fields, matchCase: mcase.checked, wholeWords: words.checked, keepOld: keep.checked });
    const n = new Set(plan.items.map((i) => i.iri)).size;
    apply.disabled = !plan.changes.length || plan.problems.length > 0;
    apply.textContent = n ? `Replace in ${E.plural(n, "term")}` : "Replace";
    const wordOf = (key) => FIELDS.find((f) => f.form === key).one;
    preview.replaceChildren(...[
      plan.problems.length ? h("ul", { class: "ed-problems" }, plan.problems.map((p) => h("li", { class: "error" }, p))) : null,
      find.value ? (plan.items.length ? E.listOf(plan.items.map((i) => [h("span", { class: "muted small" }, `${wordOf(i.field)}${i.lang && i.lang !== E.S.defaultLanguage ? ` (${i.lang})` : ""}: `), h("del", {}, i.before), " → ", h("ins", {}, i.after)])) : h("p", { class: "muted" }, "Not found.")) : null].filter(Boolean));
  };
  for (const el of [find, repl]) el.addEventListener("input", update);
  for (const el of [names, syns, defs, mcase, words, keep]) el.addEventListener("change", update);
  apply.addEventListener("click", async () => {
    const n = new Set(plan.items.map((i) => i.iri)).size;
    E.busy(apply, "Saving…");
    await E.commitAll(plan.changes, `Replace "${find.value}" with "${repl.value}" in ${E.plural(n, "term")}`, `Replaced in ${E.plural(n, "term")}.`);
  });
  E.dialog(h("h2", {}, `Find and replace in ${E.moduleTitle(moduleId)}`),
    h("div", { class: "ed-grid2" }, find, repl),
    h("p", { class: "ed-checks" }, namesL, synsL, defsL), h("p", { class: "ed-checks" }, mcaseL, wordsL, keepL),
    preview, h("div", { class: "ed-actions" }, apply, E.closeButton()));
  find.focus();
}
