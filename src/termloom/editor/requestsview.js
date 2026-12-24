// The terms that data asks for, in the Review room and on a new term's form, and answering them (answers.js): with a new
// term, with one that is there, or with a no. The answer is a file in the project, so it is reviewed with the term.

import { answersPath, withAnswer } from "./answers.js";
import { ConflictError } from "./backends.js";
import { openBeside } from "./beside.js";
import { requests } from "./datause.js";
import { itemHref, route } from "./nav.js";
import { busy, closeButton, dialog } from "./parts.js";
import { refreshChanges } from "./saving.js";
import { B, canWrite, dataUse, module, O, S, setAnswers, standing, V } from "./state.js";
import { $, failed, h, notice, toast } from "./ui.js";
import { picker, SOURCES } from "./widgets.js";

const nameOf = (iri) => (V.terms.has(iri) ? V.label(iri) : O.name(iri));
const hrefOf = (iri) => (V.terms.has(iri) ? `#term=${encodeURIComponent(V.terms.get(iri).id)}` : itemHref(iri));
const all = () => requests(dataUse, standing);

/** The request that an address names (#new=…&answers=logistics-mart/InventorySnapshot.quantity_on_hand), or null. From
 * the data team's own editor (beside.py) it can be one that the pinned manifest doesn't have yet: then it is what the
 * address says, `asked` in these words. */
export function requestNamed(key, asked = "") {
  if (!key) return null;
  const found = all().find((r) => r.key === key && (!asked || r.description === asked));
  if (found) return found;
  const [source, id] = [key.slice(0, key.indexOf("/")), key.slice(key.indexOf("/") + 1)];
  const s = dataUse.find((x) => x.name === source && x.wanted);
  return s && id && asked ? { source, label: s.label, id, key, place: id, description: asked, name: "", answer: null } : null;
}

/** The change to the file of answers that gives a request this answer ({term} or {no}; null takes it back), for a commit,
 * or null when there is nothing to change. Read just before saving: somebody else may have answered another one. */
export async function answerChange(r, answer) {
  const path = answersPath(r.source);
  const now = await B.read(path);
  const text = withAnswer(now ? now.text : "", r, answer);
  return text === (now ? now.text : null) ? null : { path, text, sha: now ? now.sha : null };
}

async function save(r, answer, message, done) {
  const dlg = $("#ed-dialog");
  try {
    const change = await answerChange(r, answer);
    if (change) {
      await B.commit([change], message);
      setAnswers(change.path, change.text);
      await refreshChanges();
    }
    if (dlg.open) dlg.close();
    toast(done);
    route();
  } catch (e) {
    if (dlg.open) dlg.close();
    e instanceof ConflictError ? notice("These answers were changed elsewhere in the meantime. Try again.", true) : failed("Could not save", e);
  }
}

const asks = (r) => [h("p", {}, h("strong", {}, r.place), h("span", { class: "muted" }, ` · ${r.label}`)),
  r.description ? h("p", { class: "ed-comment" }, r.description) : null];

/** Answer with a term, class or property that is there already. */
function askExisting(r) {
  const choice = { iri: "" };
  const say = h("p", { class: "small muted" });
  const use = h("button", { class: "ed-btn primary", type: "button", disabled: true, onclick: () => {
    busy(use, "Saving…");
    save(r, { term: choice.iri }, `Answer ${r.source}: ${r.id} is "${nameOf(choice.iri)}"`, `Answered with "${nameOf(choice.iri)}".`);
  } }, "Use it");
  const update = () => {
    const now = choice.iri ? standing(choice.iri) : "";
    use.disabled = !now || now !== choice.iri;
    say.textContent = !choice.iri ? "" : use.disabled ? `"${nameOf(choice.iri)}" is no longer used${now ? `; choose "${nameOf(now)}"` : ""}.`
      : (V.terms.get(choice.iri) || {}).definition || "";
  };
  dialog(h("h2", {}, "Use a term that is there"), ...asks(r),
    h("p", {}, "Which term, class or property means this?"),
    picker(choice, "iri", { single: true, source: SOURCES.meaning, self: "", onchange: update }), say,
    h("div", { class: "ed-actions" }, use, closeButton()));
}

/** Answer that there will be no term, and why. */
function askNo(r) {
  const why = h("textarea", { class: "ed-input", rows: 3, "aria-label": "Why there will be no term", oninput: () => { no.disabled = !why.value.trim(); } });
  const no = h("button", { class: "ed-btn primary", type: "button", disabled: true, onclick: () => {
    busy(no, "Saving…");
    save(r, { no: why.value.trim().replace(/\s+/g, " ") }, `Answer ${r.source}: no term for ${r.id}`, "Answered: no term.");
  } }, "Answer no");
  dialog(h("h2", {}, "No term for this"), ...asks(r),
    h("p", {}, "Say why, so the data team knows what to do instead. They see it when they next pull the digest."), why,
    h("div", { class: "ed-actions" }, no, closeButton()));
}

function item(r) {
  const start = `#new=${encodeURIComponent(module)}&name=${encodeURIComponent(r.name)}&definition=${encodeURIComponent(r.description)}&answers=${encodeURIComponent(r.key)}`;
  const { term, no } = r.answer || {};
  const back = () => h("button", { class: "ed-btn link", type: "button", onclick: (e) => {
    busy(e.currentTarget, "Saving…");
    save(r, null, `Take back the answer to ${r.source}: ${r.id}`, "The request is open again.");
  } }, "Take the answer back");
  return h("li", {},
    h("strong", {}, r.place), h("small", { class: "muted" }, ` · ${r.label}`), openBeside(r.source, r.place),
    r.description ? h("p", { class: "ed-comment" }, r.description) : null,
    term ? h("p", { class: "ed-answer" }, h("span", { class: "badge approved" }, "Answered"), " ",
      h("a", { href: hrefOf(term) }, nameOf(term)), h("span", { class: "muted" }, ". The data team gets it when they next pull the digest. "), canWrite ? back() : null)
      : no ? h("p", { class: "ed-answer" }, h("span", { class: "badge" }, "No term"), ` ${no} `, canWrite ? back() : null)
        : canWrite ? h("div", { class: "ed-actions-inline" }, h("a", { class: "ed-btn", href: start }, "Start a term…"),
          h("button", { class: "ed-btn", type: "button", onclick: () => askExisting(r) }, "Use a term that is there…"),
          h("button", { class: "ed-btn", type: "button", onclick: () => askNo(r) }, "No term…")) : null);
}

/** The Review room's list of what data asks for: the open ones first. Null when nothing is asked. */
export function dataRequests() {
  const asked = all();
  if (!asked.length) return null;
  return h("section", { class: "ed-section ed-requests" },
    h("h2", {}, "Requests from data"),
    h("p", { class: "ed-sub" }, "Columns and tables the data teams want a term for, and what it should mean. Your answer goes back to them with the vocabulary, to the place that asked."),
    h("ul", { class: "ed-proposals" }, [...asked.filter((r) => !r.answer), ...asked.filter((r) => r.answer)].map(item)));
}

/** On a new term's form: which request it answers. */
export const answersNote = (r) => (r ? h("p", { class: "ed-sub ed-answers-note" }, "Answers a request from ", h("strong", {}, r.label), ` for ${r.place}. The data team is offered the term when they next pull the digest.`) : null);

/** What a proposal answers, in words: `files` are its files of answers, [{source, before, after}] (the answers by request). */
export function answeredIn(files) {
  const out = [];
  for (const { source, before, after } of files) {
    for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const [was, now] = [before[id], after[id]];
      if (JSON.stringify(was) === JSON.stringify(now)) continue;
      out.push(!now ? `${source}: the answer to ${id} is taken back` : now.no ? `${source}: no term for ${id}: ${now.no}`
        : `${source}: ${id} is ${V.terms.has(now.term) || O.items.has(now.term) ? `"${nameOf(now.term)}"` : now.term.replace(S.baseIri, "")}`);
    }
  }
  return out;
}
