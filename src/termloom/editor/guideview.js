// What to do next, on a module's page: the guide's tasks (guide.js), and under them its five steps. A question about one or two
// things is answered here: a yes makes the subclass, or opens the form of a relation or class with what is known filled in; a no
// goes into guide/<module>.json (guideanswers.js), and isn't asked again.

import { blobSha, ConflictError } from "./backends.js";
import { reportChecks } from "./checking.js";
import { an } from "./fields.js";
import { guidePath, isGuidePath, QUESTIONS, withNo, withoutNo } from "./guideanswers.js";
import { renderTree } from "./nav.js";
import { refreshChanges } from "./saving.js";
import { B, canWrite, guideFiles, O, S, setGuideFile, V } from "./state.js";
import { failed, h, notice, toast } from "./ui.js";

const SHOWN = 8; // how many names of a task show at once; the rest unfold
const MARKS = { ready: "✓", begun: "◐", none: "○" };
/** What a no says on its button. */
const NO = { "choose-classes": "Keep it a term", "is-a": "No", "relate-classes": "No relation needed" };

const idOf = (v, ns) => encodeURIComponent(v.slice(ns.length));
const nameOf = (v) => (O.items.has(v) ? O.name(v) : V.label(v, S.defaultLanguage) || v);
/** A term, class or property as a link to its page in the editor. */
const link = (v) => h("a", { href: O.items.has(v) ? `#class=${idOf(v, S.ontologyNs)}` : `#term=${idOf(v, S.baseIri)}` }, nameOf(v));

/** Save file changes ([{path, text}]) of an answer, and then show the guide again. A refusal is said where the question is. */
async function save(changes, message, done, again) {
  const now = (p) => (guideFiles.has(p) ? guideFiles.get(p) : V.files.has(p) ? V.files.get(p).text : null);
  try {
    await B.commit(await Promise.all(changes.map(async (c) => ({ ...c, sha: now(c.path) === null ? null : await blobSha(now(c.path)) }))), message);
  } catch (e) {
    if (e instanceof ConflictError) notice("This was changed elsewhere in the meantime. Reload the editor and answer again.", true);
    else failed("Could not save", e);
    return false;
  }
  for (const c of changes) if (isGuidePath(c.path)) setGuideFile(c.path, c.text); else V.setFile(c.path, c.text);
  await refreshChanges();
  toast(done);
  renderTree();
  reportChecks(changes.map((c) => c.path));
  await again();
  return true;
}

/** Make class `a` a subclass of `b`. Returns what stops it, in words, or "" when it is saved. */
async function makeSubclass(a, b, again) {
  const item = O.items.get(a), file = V.files.get(item.path);
  if (file.error) return `The file of ${O.name(a)} can't be read.`;
  const before = O.toForm(a, file.triples, item.module), at = { ...file, path: item.path, sha: null };
  const errors = (form) => O.check(form, item.id, at).filter((p) => p.level === "error").map((p) => p.message);
  const known = new Set(errors(before)), form = { ...before, superclasses: [...before.superclasses, b] };
  const stops = errors(form).filter((m) => !known.has(m));
  if (stops.length) return `This can't be saved: ${stops.join(" ")}`;
  const changes = O.fileChanges(item, at, O.tidy(form), item.id).map(({ path, text }) => ({ path, text }));
  await save(changes, `Make "${O.name(a)}" a subclass of "${O.name(b)}"`, `Every ${O.name(a)} is ${an(O.name(b))} now.`, again);
  return "";
}

/** One question of a task, with its answers. */
function ask(moduleId, key, x, again) {
  const about = Array.isArray(x) ? x : [x], [a, b] = about;
  const mod = encodeURIComponent(moduleId), article = b ? an(nameOf(b)).slice(0, -nameOf(b).length) : "";
  const relation = (from, to) => `#newproperty=${mod}&domain=${idOf(from, S.ontologyNs)}&range=${idOf(to, S.ontologyNs)}`;
  const what = h("span", { class: "what" }, key === "is-a" ? ["Is every ", link(a), ` ${article}`, link(b), "?"] : b ? [link(a), " – ", link(b)] : link(a));
  const row = h("li", {}, what);
  if (!canWrite) return row;
  const error = h("p", { class: "ed-error", role: "alert" });
  const button = (label, onclick, title = "") => h("button", { class: "ed-btn", type: "button", onclick, ...(title && { title }) }, label);

  const answers = () => {
    const no = button(NO[key], askWhy);
    const yes = key === "choose-classes" ? [h("a", { class: "ed-btn", href: `#newclass=${mod}&term=${idOf(a, S.baseIri)}` }, "Make a class")]
      : key === "relate-classes" ? [["Make a relation", a, b], ["The other way round", b, a]].map(([label, from, to]) => h("a", { class: "ed-btn", href: relation(from, to),
        title: `Opens the form of a new relation from ${nameOf(from)} to ${nameOf(to)}`, "aria-label": `${label}: from ${nameOf(from)} to ${nameOf(to)}` }, label))
      : [button("Yes, always", async () => {
        const all = row.querySelectorAll("button");
        all.forEach((el) => { el.disabled = true; });
        error.textContent = await makeSubclass(a, b, again);
        all.forEach((el) => { el.disabled = false; });
      }, `Makes ${nameOf(a)} a subclass of ${nameOf(b)}`)];
    row.replaceChildren(what, ...yes, no, error);
    return no;
  };
  /** A no can have a reason, for whoever wonders later. */
  const askWhy = () => {
    const why = h("input", { class: "ed-input", name: "why", placeholder: "Why? (optional)", "aria-label": "Why? (optional)" });
    const form = h("form", { style: "display: contents", onsubmit: async (e) => {
      e.preventDefault();
      ok.disabled = true;
      const path = guidePath(moduleId);
      await save([{ path, text: withNo(guideFiles.get(path), key, about, why.value) }], `Answer the guide: ${about.map(nameOf).join(", ")}`,
        "Saved. The guide won't ask it again.", again);
      ok.disabled = false;
    }, onkeydown: (e) => { if (e.key === "Escape") { e.stopPropagation(); answers().focus(); } } }, why);
    const ok = h("button", { class: "ed-btn primary", type: "submit" }, `Save: ${NO[key].toLowerCase()}`);
    form.append(ok, button("Cancel", () => answers().focus()));
    row.replaceChildren(what, form);
    why.focus();
  };
  answers();
  return row;
}

function taskView(moduleId, t, again) {
  const asks = t.key in QUESTIONS;
  const li = (x) => (asks ? ask(moduleId, t.key, x, again) : h("li", {}, t.key === "answer-questions" ? x : link(x)));
  const list = (items) => h("ul", { class: asks ? "asks" : `names${t.key === "answer-questions" ? " long" : ""}` }, items.map(li));
  const rest = t.items.slice(SHOWN);
  return h("li", {}, h("h3", {}, t.title), h("p", {}, t.why),
    t.items.length ? list(t.items.slice(0, SHOWN)) : null,
    rest.length ? h("details", {}, h("summary", {}, `${rest.length} more`), list(rest)) : null);
}

/** The questions answered with a no, to ask one again. */
function answeredView(moduleId, answered, again) {
  const path = guidePath(moduleId);
  return h("details", {}, h("summary", {}, `${answered.length} answered with no`), h("ul", { class: "asks" }, answered.map((x) =>
    h("li", {}, h("span", { class: "what" }, x.words, x.why ? h("span", { class: "muted" }, ` · ${x.why}`) : null),
      canWrite ? h("button", { class: "ed-btn link", type: "button", "aria-label": `Ask again: ${x.words}`, onclick: (e) => {
        e.target.disabled = true;
        save([{ path, text: withoutNo(guideFiles.get(path), x.key, x.about) }], `Ask again: ${x.words}`, "The guide asks it again.", again).then((ok) => { e.target.disabled = ok; });
      } }, "Ask again") : null))));
}

/** The guide of a module, `g` as guide.js gives it. `now()` gives it again, after an answer. */
export function guideSection(moduleId, g, now = async () => null) {
  const tasks = g.tasks.filter((t) => t.now), later = g.tasks.filter((t) => !t.now);
  const again = async () => {
    const next = await now();
    if (!next || !section.isConnected) return;
    const made = guideSection(moduleId, next, now);
    section.replaceWith(made);
    made.querySelector("h2").focus({ preventScroll: true }); // the question that had the focus is gone
  };
  const section = h("section", { class: "ed-section ed-guide" },
    h("h2", { tabindex: "-1" }, "What to do next"),
    tasks.length ? h("ol", { class: "tasks" }, tasks.map((t) => taskView(moduleId, t, again)))
      : h("p", {}, "Nothing to suggest now. New words and new questions can come at any time."),
    later.length ? h("details", {}, h("summary", {}, `${later.length} more for later`), h("ol", { class: "tasks", start: tasks.length + 1 }, later.map((t) => taskView(moduleId, t, again)))) : null,
    g.answered.length ? answeredView(moduleId, g.answered, again) : null,
    h("h3", {}, "What is there now"),
    h("ol", { class: "steps" }, g.steps.map((s) => h("li", { class: s.state },
      h("span", { class: "mark", "aria-hidden": "true" }, MARKS[s.state]), h("strong", {}, s.title), h("span", { class: "state" }, s.words), h("span", { class: "muted" }, s.detail)))),
    h("p", { class: "small muted" }, `${g.approved} of ${g.terms} terms approved. `,
      "The steps are a good order of work, not a rule: you can do any of them now, and go back to an earlier one.",
      g.note ? ` ${g.note}` : ""));
  return section;
}
