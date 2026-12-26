// What to do next, on a module's page: the guide's tasks (guide.js), and under them its five steps.

import { canWrite, O, S, V } from "./state.js";
import { h } from "./ui.js";

const SHOWN = 8; // how many names of a task show at once; the rest unfold
const MARKS = { ready: "✓", begun: "◐", none: "○" };
/** Tasks whose items are terms that may become a class: each with a link that makes it. */
const MAKES_CLASS = "choose-classes";

const idOf = (v, ns) => encodeURIComponent(v.slice(ns.length));
/** A term, class or property as a link to its page in the editor. */
function link(v) {
  const item = O.items.get(v);
  if (item) return h("a", { href: `#class=${idOf(v, S.ontologyNs)}` }, item.labels[S.defaultLanguage] || Object.values(item.labels)[0] || item.id);
  return h("a", { href: `#term=${idOf(v, S.baseIri)}` }, V.label(v, S.defaultLanguage) || v);
}

/** One of a task's items: a question as it is, a pair with both ends, or a term, class or property. */
function item(moduleId, key, x) {
  if (key === "answer-questions") return x;
  if (Array.isArray(x)) return [link(x[0]), " – ", link(x[1])];
  return [link(x), key === MAKES_CLASS && canWrite
    ? h("a", { class: "make", href: `#newclass=${encodeURIComponent(moduleId)}&term=${idOf(x, S.baseIri)}` }, "Make a class") : null];
}

function taskView(moduleId, t) {
  const li = (x) => h("li", {}, item(moduleId, t.key, x));
  const rest = t.items.slice(SHOWN);
  return h("li", {}, h("h3", {}, t.title), h("p", {}, t.why),
    t.items.length ? h("ul", { class: `names${t.key === "answer-questions" ? " long" : ""}` }, t.items.slice(0, SHOWN).map(li)) : null,
    rest.length ? h("details", {}, h("summary", {}, `${rest.length} more`), h("ul", { class: "names" }, rest.map(li))) : null);
}

/** The guide of a module, `g` as guide.js gives it. */
export function guideSection(moduleId, g) {
  const tasks = g.tasks.filter((t) => t.now), later = g.tasks.filter((t) => !t.now);
  return h("section", { class: "ed-section ed-guide" },
    h("h2", {}, "What to do next"),
    tasks.length ? h("ol", { class: "tasks" }, tasks.map((t) => taskView(moduleId, t)))
      : h("p", {}, "Nothing to suggest now. New words and new questions can come at any time."),
    later.length ? h("details", {}, h("summary", {}, `${later.length} more for later`), h("ol", { class: "tasks", start: tasks.length + 1 }, later.map((t) => taskView(moduleId, t)))) : null,
    h("h3", {}, "What is there now"),
    h("ol", { class: "steps" }, g.steps.map((s) => h("li", { class: s.state },
      h("span", { class: "mark", "aria-hidden": "true" }, MARKS[s.state]), h("strong", {}, s.title), h("span", { class: "state" }, s.words), h("span", { class: "muted" }, s.detail)))),
    h("p", { class: "small muted" }, `${g.approved} of ${g.terms} terms approved. `,
      "The steps are a good order of work, not a rule: you can do any of them now, and go back to an earlier one.",
      g.note ? ` ${g.note}` : ""));
}
