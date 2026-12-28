// The panel "Where does it belong?" under Subclass of (place.js has the questions and what follows).

import { startFor } from "./define.js";
import { alike, below, kindsOf, kindWord, neverAlso, walk } from "./place.js";
import { O, S, V } from "./state.js";
import { h } from "./ui.js";

const link = (text, onclick, more = {}) => h("button", { class: "ed-btn link", type: "button", onclick, ...more }, text);

/** The link that opens it, and the panel. `form`: the class's form; `choose(iri)`: put a class at Subclass of. Null without a foundation. */
export function placeHelp(form, choose) {
  if (!O.starts?.length || !O.questions) return null;
  let given = []; // the answers so far
  let shown = []; // the classes looked at apart from the questions, one after the other: one with a similar name, or a more precise one
  let list = false; // the advice for a list of kinds is open
  const panel = h("div", { class: "ed-place", hidden: true, role: "group", "aria-label": "Where does it belong?" });
  const opener = link("Where does it belong?", () => (panel.hidden ? open() : close()), { "aria-expanded": "false" });
  const name = () => (form.labels[S.defaultLanguage] || "").trim();
  const definition = () => (form.definitions?.[S.defaultLanguage] || "").trim();
  const own = () => S.defaultLanguage.split("-")[0] === "en";

  function open() {
    given = [];
    shown = [];
    list = false;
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
  const look = (k) => { shown = [...shown, k]; draw(); };
  const back = () => { if (list) list = false; else if (shown.length) shown = shown.slice(0, -1); else given = given.slice(0, -1); draw(); };

  function draw() {
    const at = walk(O.questions, given), last = shown[shown.length - 1];
    const parts = [h("div", { class: "ed-place-head" }, h("strong", { tabindex: "-1" }, name() ? `Where does “${name()}” belong?` : "Where does it belong?"),
      link("Close", close))];
    if (at.trail.length && !last) {
      parts.push(h("p", { class: "ed-place-trail" }, "You said: ", at.trail.map((t, i) => [i ? " · " : "",
        link(t.say, () => { given = given.slice(0, i); draw(); }, { title: `${t.ask} Answer it again`, "aria-label": `${t.ask} ${t.say}. Answer it again` })])));
    }
    if (list || at.leave) parts.push(...leave(at.leave || advice()));
    else if (last || at.found !== undefined) parts.push(...result(last || at.found, !last && at.unsure, at.denied || []));
    else parts.push(...(given.length ? [] : kinds().length ? kinds() : similar()), ...question(at.question));
    panel.replaceChildren(...parts);
    panel.querySelector("strong").focus({ preventScroll: true });
    panel.scrollIntoView({ block: "nearest" });
  }

  /** What the questions say about a list of kinds, for the hint before them. */
  const advice = () => Object.values(O.questions.questions).flatMap((q) => q.answers).find((a) => a.leave)?.leave || "";
  function kinds() {
    const word = kindWord(O.questions, name(), definition(), S.defaultLanguage);
    return word ? [h("p", { class: "ed-place-note" }, O.questions.kinds.hint.replace("{word}", word), " ", link(O.questions.kinds.link, () => { list = true; draw(); }))] : [];
  }
  const leave = (text) => [h("p", { class: "ed-place-ask" }, "Leave Subclass of empty."), h("p", {}, text), h("div", { class: "ed-place-actions" }, link("Back", back))];

  function similar() {
    const found = alike(O, name(), form.iri, definition(), S.defaultLanguage);
    return found.length ? [h("p", { class: "ed-hint" }, own() && definition() ? "From the name and the definition. Is it a kind of one of these?" : "Classes with a name like this one. Is it a kind of one of these?"),
      h("ul", { class: "ed-place-answers" }, found.map((k) => option(O.external?.has(k) && found.some((x) => x !== k && O.name(x) === O.name(k)) ? `${O.name(k)} (${O.externalTitle(k)})` : O.name(k), O.externalMeaning(k) || O.items.get(k)?.definition || "", () => look(k)))),
      h("p", { class: "ed-hint" }, "If not, answer a few questions.")] : [];
  }
  const option = (text, more, onclick) => h("li", {}, h("button", { class: "ed-place-answer", type: "button", onclick }, h("span", {}, text), more ? h("small", {}, more) : null));

  function question(q) {
    return [h("p", { class: "ed-place-ask" }, q.ask), q.help ? h("p", { class: "ed-hint" }, q.help) : null,
      h("ul", { class: "ed-place-answers" }, q.answers.map((a, n) => option(a.say, `Such as ${a.example}`, () => answer(n))),
        option("Not sure", "", () => answer("unsure"))),
      given.length ? h("p", {}, link("Back", back)) : null].filter(Boolean);
  }

  /** An example from the project, to try the class on: a member of it. */
  const example = () => { const one = form.iri && O.membersOf(form.iri)[0]; return one ? `, such as ${O.name(one)}` : ""; };

  function result(k, unsure, denied) {
    const actions = (...more) => h("div", { class: "ed-place-actions" }, ...more, link("Back", back));
    if (!k) {
      return [h("p", { class: "ed-place-ask" }, "Then leave it empty for now."),
        h("p", {}, "A class doesn't need a place, and none is better than a wrong one. It can help to write down two or three real examples, and to ask the question about those. "
          + "Do the examples get different answers? Then the word may cover two ideas, such as the goods and moving them: make a class for each."), actions()];
    }
    const e = O.external.get(k), never = neverAlso(O, k), more = below(O, k, denied), steps = kindsOf(O, k, denied), up = O.wayUp(k).map((x) => O.name(x)), start = O.name(k).toLowerCase() === name().toLowerCase() ? "" : startFor(V, O, k, S.defaultLanguage);
    const follows = O.questions.follows[k];
    return [
      h("p", { class: "ed-place-ask" }, unsure ? "This much is certain: it is a kind of " : "It is a kind of ", h("strong", {}, O.name(k)), "."),
      h("p", {}, O.externalMeaning(k) || O.items.get(k)?.definition || ""),
      h("p", { class: "ed-hint" }, up.length ? `${O.name(k)} is a kind of ${up.join(" → ")}.` : ""),
      follows || never.length ? h("p", { class: "ed-place-sub" }, "What follows") : null,
      follows ? h("p", {}, follows) : null,
      never.length ? h("p", {}, `It can never also be a kind of ${never.map((x) => O.name(x)).join(", ").replace(/, ([^,]*)$/, " or $1")}. If it seems to be both, the word covers two ideas: make a class for each.`) : null,
      start ? h("p", {}, "Its definition can begin with: ", h("em", {}, `${start.trim()} …`)) : null,
      h("p", {}, `Try it with one example from your data${example()}. Is that one single thing or event of this kind? Or is it itself a kind, that many can have? Then leave Subclass of empty.`),
      e?.definition ? h("details", {}, h("summary", {}, "Formal definition"), h("p", {}, e.definition)) : null,
      more.length && more.length < 6 ? h("p", { class: "ed-hint" }, "More precise, if it fits: ", ...more.flatMap((x, i) => [i ? ", " : "", link(O.name(x), () => look(x), { title: O.externalMeaning(x) })])) : null,
      steps.length ? h("details", {}, h("summary", {}, steps.length === 1 ? `One kind of ${O.name(k)}` : `${steps.length} kinds of ${O.name(k)}`),
        h("ul", { class: "ed-place-answers ed-place-kinds" }, steps.map((x) => option(O.name(x), O.externalMeaning(x), () => look(x))))) : null,
      actions(h("button", { class: "ed-btn primary", type: "button", onclick: () => { close(); choose(k); } }, `Choose ${O.name(k)}`)),
      unsure ? h("p", { class: "ed-hint" }, "Or leave Subclass of empty for now. Both are fine.") : null,
    ].filter(Boolean);
  }
  return h("div", { class: "ed-place-box" }, opener, panel);
}
