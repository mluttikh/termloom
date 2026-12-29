// The Workspace: the Inbox (inbox.js) in fixed sections, what else waits for a decision, the checks' findings as
// Suggestions, and Your work beside them.

import { articleTodo, staleKnown } from "./articleparts.js";
import { currentRows, loadRules, projectChecks } from "./checking.js";
import { queues } from "./facets.js";
import { drawSavedViews } from "./facetsview.js";
import { isSuggestion } from "./backends.js";
import { asksCount, inboxItems, notInInbox, stillOpen } from "./inbox.js";
import { load } from "./loading.js";
import { facetHash, pageHash, renderTree, newModule } from "./nav.js";
import { cantCheck, helpLink, whyLink } from "./parts.js";
import { recentlyOpened, recentName, viewSwitch } from "./prefs.js";
import { aimOf, B, canAddModule, checksRun, feedback, feedbackAll, lastHash, moduleTitle, O, S, setState, V, what } from "./state.js";
import { $, day, h, toast } from "./ui.js";

/** On the Workspace: the terms and classes opened last, if any. */
function recentSection() {
  const list = recentlyOpened();
  if (!list.length) return [];
  return [h("h2", {}, "Opened recently"), h("ul", { class: "ed-recent" }, list.map((v) => h("li", {},
    h("a", { href: `#${pageHash(v)}` }, recentName(v)),
    h("small", { class: "muted" }, ` ${V.terms.has(v) ? "term" : what(O.items.get(v).kind)} · ${moduleTitle((V.terms.get(v) || O.items.get(v)).module)}`))))];
}

/** The Workspace's Suggestions (the checks' findings, a card per kind with a count) and Problems by kind, once
 * the checks have run; the saved views' counts then too. */
function drawTodo(todo, byRule, saved, at) {
  Promise.all([projectChecks(), loadRules(), staleKnown()]).then(([result, rules]) => {
    const issues = result ? result.issues : null;
    if (lastHash !== at || !todo.isConnected) return;
    if (checksRun) checksRun.done = issues;
    const rows = currentRows(issues);
    const { queues: qs, rules: rq } = queues(rows, rules, { languages: S.languages, askSource: S.askSource });
    const card = (q) => h("a", { class: ["ed-queue", q.count ? "" : "empty", q.severity || ""].join(" ").trim(), href: "#" + facetHash({ title: q.title, filters: q.filters }) },
      h("span", { class: "ed-queue-n" }, q.count.toLocaleString("en")), h("span", {}, h("strong", {}, q.title), h("small", { class: "muted" }, q.hint)));
    todo.removeAttribute("aria-busy");
    todo.replaceChildren(...qs.filter((q) => q.count || ["errors", "definitions"].includes(q.id)).map(card), ...articleTodo(),
      ...(issues === null ? [cantCheck("The problems", "termloom check")] : []));
    byRule.replaceChildren(rq.length ? h("details", { class: "ed-rules" }, h("summary", {}, `Problems, by kind (${rq.length})`),
      h("ul", {}, rq.map((q) => h("li", {}, h("a", { href: "#" + facetHash({ title: q.title, filters: q.filters }) }, q.title),
        h("small", { class: "muted" }, ` · ${q.count} · ${q.severity} · ${q.hint}`), whyLink(q.filters.rule?.[0]))))) : "");
    drawSavedViews(saved, rows);
  });
}

// -- the Inbox (the Workspace) ----------------------------------------------------------------

/** What Done and Snooze keep, in this browser per vocabulary: { key: { done: stamp } or { until: ISO time } }. */
const inboxKey = () => `termloom.editor.inbox.${S.baseIri}`;
function inboxKept() { try { return JSON.parse(localStorage.getItem(inboxKey())) || {}; } catch { return {}; } }
function keepInbox(key, value) {
  const kept = inboxKept();
  const now = new Date().toISOString();
  for (const [k, v] of Object.entries(kept)) if (v.until && v.until < now) delete kept[k]; // past snoozes
  kept[key] = value;
  try { localStorage.setItem(inboxKey(), JSON.stringify(kept)); } catch { /* private mode */ }
}

let inboxRead = null; // { at, promise }: the pull requests for the Inbox, read at most every 2 minutes
/** The Inbox's sections (inbox.js), from GitHub's pull requests and the open feedback; null without a sign-in. */
async function inboxSections() {
  if (!B) return null;
  if (B.inbox && (!inboxRead || Date.now() - inboxRead.at > 2 * 60 * 1000)) {
    inboxRead = { at: Date.now(), promise: B.inbox(S.modules, (p) => V.moduleOfPath(p)?.id || "").catch(() => null) };
  }
  const pulls = B.inbox ? await inboxRead.promise : [];
  const item = (iri) => V.terms.get(iri) || O.items.get(iri);
  const sources = (S.sourceFiles || []).some((r) => r.data.replaced_by) ? await load("replaced").then((x) => x.toLookAt(B.login || ""), () => []) : [];
  return { sources, ...inboxItems({ me: B.login || "", pulls: pulls || [], feedback: feedbackAll || [], modules: S.modules,
    moduleOfIri: (iri) => item(iri)?.module || "", nameOfIri: (iri) => (V.terms.has(iri) ? V.label(iri) : O.items.has(iri) ? O.name(iri) : ""),
    today: new Date().toISOString().slice(0, 10), aim: waitingAim() }) };
}

/** What needs this person changed (a review was given): read it again. */
export function inboxChanged() {
  inboxRead = null;
  return refreshInbox();
}

const decided = new Set(); // the suggestions decided on here, for lists that were read before
/** A suggestion was accepted, or declined: it leaves the lists of what waits for a decision. */
export function suggestionDecided(number, accepted) {
  decided.add(number);
  const after = (list) => (accepted ? list.map((f) => (f.number === number ? { ...f, accepted: true } : f)) : list.filter((f) => f.number !== number));
  if (feedbackAll) setState({ feedbackAll: after(feedbackAll) });
  if (feedback) for (const [key, list] of feedback) feedback.set(key, after(list));
  return inboxChanged();
}

/** The working days within which a decision is the aim (review.waiting_days). */
const waitingAim = () => (S.review && S.review.waitingDays) || 5;

/** The count on Workspace in the top bar: the asks of people still open. */
export async function refreshInbox() {
  const count = $("#ed-home .ed-count");
  const sections = await inboxSections();
  const n = sections ? asksCount(sections, inboxKept(), new Date().toISOString()) : 0;
  count.textContent = String(n);
  count.hidden = !n;
  $("#ed-home").title = n ? `${n} ask${n === 1 ? "" : "s"} for you in the Inbox` : "";
}

const INBOX_SECTIONS = [
  ["decide", "Needs your decision", "Nothing waits for your decision."],
  ["fix", "Needs your fix", "None of your proposals needs a fix."],
  ["people", "New from people", "No open questions or suggestions from readers."],
  ["sources", "Sources that were replaced", "Nothing rests on a source that was replaced."],
  ["waiting", "Waiting on others", "None of your proposals waits for a review."],
];
const INBOX_FOLD_KEY = "termloom.editor.inbox.folded";
function foldedSections() { try { return JSON.parse(localStorage.getItem(INBOX_FOLD_KEY)) || ["waiting"]; } catch { return ["waiting"]; } }

/** The Workspace: the Inbox (what needs you, in fixed sections; then the checks' findings as
 * Suggestions) beside Your work (opened recently, saved views, modules). J and K move through the Inbox. */
export function renderInbox() {
  renderTree();
  const at = lastHash;
  const asks = h("div", { class: "ed-inbox", "aria-busy": "true" }, h("p", { class: "muted" }, "Looking for what needs you…"));
  const todo = h("div", { class: "ed-queues", "aria-busy": "true" }, h("p", { class: "muted" }, "Checking the project…"));
  const byRule = h("div", {});
  const saved = h("div", {});
  const wait = h("div", { class: "ed-also-waiting" });
  const counts = {};
  for (const t of V.terms.values()) counts[t.module] = (counts[t.module] || 0) + 1;
  $("#ed-content").replaceChildren(h("div", { class: "ed-welcome ed-ws" },
    h("h1", {}, "Workspace", helpLink("Workspace")),
    h("p", { class: "ed-sub" }, "What needs you first, then your work. ", h("kbd", {}, "J"), " and ", h("kbd", {}, "K"), " move through the Inbox; Enter opens."),
    h("div", { class: "ed-ws-cols" },
      h("div", { class: "ed-ws-main" }, h("h2", {}, "Inbox"), asks, wait, h("h2", {}, "Suggestions"),
        h("p", { class: "muted small" }, "What the checks find, a card per kind."), todo, byRule),
      h("aside", { class: "ed-ws-side", "aria-label": "Your work" }, h("h2", {}, "Your work"),
        ...recentSection().map((el) => (el.tagName === "H2" ? h("h3", {}, el.textContent) : el)),
        saved,
        h("h3", {}, "Modules"),
        S.modules.length > 8 ? h("input", { type: "search", class: "module-filter", placeholder: `Filter the ${S.modules.length} modules…`, "aria-label": "Filter the modules",
          oninput: (e) => { const q = e.target.value.trim().toLowerCase(); for (const c of e.target.nextElementSibling.children) c.hidden = !!q && !c.textContent.toLowerCase().includes(q); } }) : null,
        h("ul", { class: "ed-ws-modules" }, S.modules.map((m) => h("li", {}, h("a", { href: `#module=${m.id}` }, m.title),
          h("small", { class: "muted" }, ` · ${S.aims ? S.aims[aimOf(m.id)].toLowerCase() + ", " : ""}${counts[m.id] || 0} terms${O.classes(m.id).length ? `, ${O.classes(m.id).length} classes` : ""}${m.steward ? ` · ${m.steward}` : ""}`)))),
        canAddModule() ? h("p", {}, h("button", { type: "button", class: "ed-btn link", onclick: newModule }, S.mode === "local" ? "+ New module" : "+ Ask for a new module")) : null,
        h("p", { class: "small" }, h("a", { href: "#sources" }, "Sources"), ": what definitions and articles rest on."),
        h("h3", {}, "View"), viewSwitch(),
        h("p", { class: "small" }, h("a", { href: "#rules" }, "Rules for terms"), ": how many of each field a term may have.")))));
  drawSavedViews(saved, currentRows(checksRun && checksRun.version === V.version && checksRun.done ? checksRun.done : null));
  drawWaiting(wait);
  drawTodo(todo, byRule, saved, at);
  drawInbox(asks, at);
}

export async function drawInbox(box, at) {
  if (!B) {
    box.removeAttribute("aria-busy");
    box.replaceChildren(h("p", {}, h("a", { href: "#signin" }, "Sign in"), " to see what needs you: proposals to decide on, your own to fix, and questions from readers."));
    return;
  }
  const sections = await inboxSections();
  if (lastHash !== at || !box.isConnected) return;
  box.removeAttribute("aria-busy");
  const kept = inboxKept();
  const now = new Date().toISOString();
  const folded = foldedSections();
  const github = !!B.inbox;
  const redraw = () => { drawInbox(box, at); refreshInbox(); };
  const verbs = (x) => h("span", { class: "ed-inbox-verbs" },
    h("button", { type: "button", class: "ed-btn link small", title: "Hide it until something new happens to it",
      onclick: () => { keepInbox(x.key, { done: x.stamp }); toast(`Done: “${x.title}”.`, { action: { label: "Undo", run: () => { keepInbox(x.key, undefined); redraw(); } } }); redraw(); } }, "Done"),
    h("button", { type: "button", class: "ed-btn link small", title: "Hide it for three days",
      onclick: () => { keepInbox(x.key, { until: new Date(Date.now() + 3 * 86400000).toISOString() }); toast(`Snoozed for three days: “${x.title}”.`, { action: { label: "Undo", run: () => { keepInbox(x.key, undefined); redraw(); } } }); redraw(); } }, "Snooze"));
  const row = (x, id) => h("li", { class: "ed-inbox-item" },
    h("div", {}, x.review && B.proposal
      ? h("a", { class: "ed-inbox-open", href: `#review=${x.review}` }, x.title)
      : x.hash ? h("a", { class: "ed-inbox-open", href: x.hash }, x.title)
      : x.suggestion ? h("a", { class: "ed-inbox-open", href: `#suggestion=${x.suggestion}` }, x.title)
      : h("a", { class: "ed-inbox-open", href: x.url, target: "_blank", rel: "noopener" }, x.title),
    h("small", { class: `muted ed-inbox-why${x.over && id !== "waiting" ? " over" : ""}` }, x.reason, x.over && id !== "waiting" ? ", longer than the aim" : "")), verbs(x));
  const parts = INBOX_SECTIONS.filter(([id]) => (id === "sources" ? sections.sources.length : github || id === "people")).map(([id, title, none]) => {
    const all = sections[id];
    const open = stillOpen(all, kept, now);
    const hidden = all.length - open.length;
    return h("details", { class: `ed-inbox-section ed-inbox-${id}`, open: !folded.includes(id), dataset: { section: id },
      ontoggle: (e) => {
        const now2 = foldedSections().filter((x) => x !== id);
        if (!e.target.open) now2.push(id);
        try { localStorage.setItem(INBOX_FOLD_KEY, JSON.stringify(now2)); } catch { /* private mode */ }
      } },
    h("summary", {}, h("span", { class: "ed-inbox-title" }, title), open.length ? h("span", { class: id === "waiting" ? "ed-count quiet" : "ed-count" }, String(open.length)) : null),
    open.length ? h("ul", {}, open.map((x) => row(x, id))) : h("p", { class: "muted small" }, none),
    hidden ? h("p", { class: "muted small" }, `${hidden} done or snoozed. `, h("button", { type: "button", class: "ed-btn link small",
      onclick: () => { for (const x of all) keepInbox(x.key, undefined); redraw(); } }, "Show them again")) : null);
  });
  if (!github) parts.push(h("p", { class: "muted small" }, "Proposals to decide on, and your own, show here when the editor works on GitHub; on your computer, your changes are in the project's folder."));
  box.replaceChildren(...parts);
}

/** "Also waiting for a decision": the open suggestions and pull requests that aren't in the Inbox, longest first,
 * with how many working days each has waited; those over review.waiting_days stand out (they are escalated:
 * termloom github waiting). */
let waitingList = null; // the backend's answer, read once per session
export function drawWaiting(box) {
  if (!B || !B.waiting) return;
  if (!waitingList) waitingList = B.waiting(S.modules).catch(() => null);
  Promise.all([waitingList, inboxSections()]).then(([all, sections]) => {
    const items = notInInbox(all || [], sections || {}).filter((w) => !decided.has(w.number));
    if (!box.isConnected) return;
    if (!items.length) { box.replaceChildren(); return; }
    const limit = waitingAim();
    const over = items.filter((w) => w.days > limit).length;
    const shown = items.slice(0, 8);
    box.replaceChildren(h("h2", {}, "Also waiting for a decision", B.proposals ? h("a", { class: "ed-h2-link", href: "#review" }, "Review room") : ""),
      h("p", { class: "muted small" }, `${items.length} open; the aim is a decision within ${limit} working days. `,
        over ? `${over} waited longer: they are escalated, first to the module's steward, then to the maintainers.` : "None waited longer."),
      h("ul", { class: "ed-waiting" }, shown.map((w) => h("li", { class: w.days > limit ? "over" : null },
        h("span", { class: "ed-age", title: `Opened ${day(w.created)}` }, `${w.days} ${w.days === 1 ? "day" : "days"}`),
        w.kind === "pull request" && B.proposal
          ? h("a", { href: `#review=${w.number}` }, w.title)
          : (w.labels || []).some(isSuggestion) ? h("a", { href: `#suggestion=${w.number}` }, w.title.replace(/^\[[^\]]*\]\s*/, ""))
          : h("a", { href: w.url, target: "_blank", rel: "noopener" }, w.title.replace(/^\[[^\]]*\]\s*/, "")),
        h("small", { class: "muted" }, ` · ${w.kind}${w.module ? ` · ${moduleTitle(w.module)}` : ""}`)))),
      items.length > shown.length ? h("p", { class: "muted small" }, `And ${items.length - shown.length} more.`) : "");
  });
}
