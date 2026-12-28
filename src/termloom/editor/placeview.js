// The panel "Where does it belong?" under Subclass of (place.js has the questions and what follows).

import { startFor } from "./define.js";
import { alike, below, neverAlso, walk } from "./place.js";
import { O, S, V } from "./state.js";
import { h } from "./ui.js";

const link = (text, onclick, more = {}) => h("button", { class: "ed-btn link", type: "button", onclick, ...more }, text);

/** The link that opens it, and the panel. `form`: the class's form; `choose(iri)`: put a class at Subclass of. Null without a foundation. */
export function placeHelp(form, choose) {
  if (!O.starts?.length || !O.questions) return null;
  let given = []; // the answers so far
  let shown = ""; // a class looked at without the questions: one with a similar name, or a more precise one
  const panel = h("div", { class: "ed-place", hidden: true, role: "group", "aria-label": "Where does it belong?" });
  const opener = link("Where does it belong?", () => (panel.hidden ? open() : close()), { "aria-expanded": "false" });
  const name = () => (form.labels[S.defaultLanguage] || "").trim();

  function open() {
    given = [];
    shown = "";
    panel.hidden = false;
    opener.setAttribute("aria-expanded", "true");
    draw();
  }
  function close() {
    panel.hidden = true;
    opener.setAttribute("aria-expanded", "false");
    opener.focus();
  }
  const answer = (n) => { given = [...given, n]; draw(); };
  const look = (k) => { shown = k; draw(); };
  const back = () => { if (shown) shown = ""; else given = given.slice(0, -1); draw(); };

  function draw() {
    const at = walk(O.questions, given);
    const parts = [h("div", { class: "ed-place-head" }, h("strong", { tabindex: "-1" }, name() ? `Where does “${name()}” belong?` : "Where does it belong?"),
      link("Close", close))];
    if (at.trail.length && !shown) {
      parts.push(h("p", { class: "ed-place-trail" }, "You said: ", at.trail.map((t, i) => [i ? " · " : "",
        link(t.say, () => { given = given.slice(0, i); draw(); }, { title: `${t.ask} Answer it again`, "aria-label": `${t.ask} ${t.say}. Answer it again` })])));
    }
    if (shown || at.found !== undefined) parts.push(...result(shown || at.found, !shown && at.unsure));
    else parts.push(...(given.length ? [] : similar()), ...question(at.question));
    panel.replaceChildren(...parts);
    panel.querySelector("strong").focus({ preventScroll: true });
    panel.scrollIntoView({ block: "nearest" });
  }

  function similar() {
    const found = alike(O, name(), form.iri);
    return found.length ? [h("p", { class: "ed-hint" }, "Classes with a name like this one. Is it a kind of one of these?"),
      h("ul", { class: "ed-place-answers" }, found.map((k) => option(O.name(k), O.externalMeaning(k) || O.items.get(k)?.definition || "", () => look(k)))),
      h("p", { class: "ed-hint" }, "If not, answer a few questions.")] : [];
  }
  const option = (text, more, onclick) => h("li", {}, h("button", { class: "ed-place-answer", type: "button", onclick }, h("span", {}, text), more ? h("small", {}, more) : null));

  function question(q) {
    return [h("p", { class: "ed-place-ask" }, q.ask), q.help ? h("p", { class: "ed-hint" }, q.help) : null,
      h("ul", { class: "ed-place-answers" }, q.answers.map((a, n) => option(a.say, `Such as ${a.example}`, () => answer(n))),
        option("Not sure", "", () => answer("unsure"))),
      given.length ? h("p", {}, link("Back", back)) : null].filter(Boolean);
  }

  function result(k, unsure) {
    const actions = (...more) => h("div", { class: "ed-place-actions" }, ...more, link("Back", back));
    if (!k) {
      return [h("p", { class: "ed-place-ask" }, "Then leave it empty for now."),
        h("p", {}, "A class doesn't need a place, and none is better than a wrong one. It can help to write down two or three real examples, and to ask the question about those. "
          + "Do the examples get different answers? Then the word may cover two ideas, such as the goods and moving them: make a class for each."), actions()];
    }
    const e = O.external.get(k), never = neverAlso(O, k), more = below(O, k), up = O.wayUp(k).map((x) => O.name(x)), start = startFor(V, O, k, S.defaultLanguage);
    const follows = O.questions.follows[k];
    return [
      h("p", { class: "ed-place-ask" }, unsure ? "This much is certain: it is a kind of " : "It is a kind of ", h("strong", {}, O.name(k)), "."),
      h("p", {}, O.externalMeaning(k) || O.items.get(k)?.definition || ""),
      h("p", { class: "ed-hint" }, up.length ? `${O.name(k)} is a kind of ${up.join(" → ")}.` : ""),
      follows || never.length ? h("p", { class: "ed-place-sub" }, "What follows") : null,
      follows ? h("p", {}, follows) : null,
      never.length ? h("p", {}, `It can never also be a kind of ${never.map((x) => O.name(x)).join(", ").replace(/, ([^,]*)$/, " or $1")}. If it seems to be both, the word covers two ideas: make a class for each.`) : null,
      start ? h("p", {}, "Its definition can begin with: ", h("em", {}, `${start.trim()} …`)) : null,
      e?.definition ? h("details", {}, h("summary", {}, "Formal definition"), h("p", {}, e.definition)) : null,
      more.length && more.length < 6 ? h("p", { class: "ed-hint" }, "More precise, if it fits: ", ...more.flatMap((x, i) => [i ? ", " : "", link(O.name(x), () => look(x), { title: O.externalMeaning(x) })])) : null,
      actions(h("button", { class: "ed-btn primary", type: "button", onclick: () => { close(); choose(k); } }, `Choose ${O.name(k)}`)),
      unsure ? h("p", { class: "ed-hint" }, "Or leave Subclass of empty for now. Both are fine.") : null,
    ].filter(Boolean);
  }
  return h("div", { class: "ed-place-box" }, opener, panel);
}
