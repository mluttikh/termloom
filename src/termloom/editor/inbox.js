// The Inbox of the Workspace: what needs this person, in five fixed sections, each item with the
// reason it is there. Only the asks of people count for the badge in the top bar; the checks' findings are
// Suggestions, counted per kind (the Workspace's To do cards). Done and Snooze are kept in this browser.

import { workingDays } from "./waiting.js";

const handle = (s) => String(s || "").trim().replace(/^@/, "").toLowerCase();

/** The modules `me` looks after: those whose steward (one or more handles) names them. */
export function myModules(me, modules) {
  const mine = handle(me);
  if (!mine) return [];
  return modules.filter((m) => String(m.steward || "").split(/[\s,;]+/).some((s) => handle(s) === mine)).map((m) => m.id);
}

/**
 * The Inbox's items, by section. `pulls`: open pull requests as GitHub.inbox() gives them ({ number, title,
 * url, author, created, updated, draft, reviewers, modules, changesRequested, checks, decided }); `feedback`: open
 * feedback ({ number, title, url, kind, iri, article, accepted, created, updated, comments }); `moduleOfIri(iri)` the module of
 * the term or class it is about, `nameOfIri(iri)` its name. Returns { decide, fix, people, waiting }, each
 * item { key, title, url, review (the Review room's number, if any), suggestion (its number, for one to accept or decline), reason, stamp (what Done remembers),
 * created, over (it waits longer than the `aim`, in working days) }.
 */
export function inboxItems({ me, pulls = [], feedback = [], modules = [], moduleOfIri = () => "", nameOfIri = () => "", today, aim = Infinity }) {
  const mine = handle(me);
  const looked = new Set(myModules(me, modules));
  const title = (id) => (modules.find((m) => m.id === id) || {}).title || id;
  const days = (x) => workingDays(String(x.created || "").slice(0, 10), today);
  const waited = (x) => { const d = days(x); return d === 0 ? "opened today" : `waiting ${d} working day${d === 1 ? "" : "s"}`; };
  const out = { decide: [], fix: [], people: [], waiting: [] };
  for (const p of pulls) {
    const item = { key: `pr:${p.number}`, title: p.title, url: p.url, review: p.number, stamp: p.updated || p.created, created: p.created, over: days(p) > aim };
    if (handle(p.author) === mine) {
      if (p.changesRequested) out.fix.push({ ...item, reason: "Changes were asked for" });
      else if (p.checks === "failure") out.fix.push({ ...item, reason: "Its checks found problems" });
      else if (!p.draft) out.waiting.push({ ...item, reason: `Your proposal · ${waited(p)}` });
      continue;
    }
    if (p.draft) continue;
    const asked = (p.reviewers || []).some((r) => handle(r) === mine);
    const mod = (p.modules || []).find((m) => looked.has(m));
    if (p.decided && !asked) continue; // decided as it is now; a new commit, or asking again, brings it back
    if (asked || mod) out.decide.push({ ...item, reason: `${asked ? "You were asked to review" : `You look after ${title(mod)}`} · ${waited(p)}` });
  }
  const KIND = { comment: "A question or comment", change: "A suggested change", "new-term": "A new term asked for", review: "A review" };
  for (const f of feedback) {
    const mod = f.iri ? moduleOfIri(f.iri) : "";
    const about = f.article ? ` to the article “${f.article}”` : f.iri && nameOfIri(f.iri) ? ` about ${nameOfIri(f.iri)}` : "";
    const item = { key: `fb:${f.number}`, title: f.title.replace(/^\[[^\]]*\]\s*/, ""), url: f.url, stamp: f.updated || f.created, created: f.created, over: days(f) > aim,
      ...(["change", "new-term"].includes(f.kind) ? { suggestion: f.number } : {}) };
    if (f.accepted) { // its pull request waits for a review now
      out.waiting.push({ ...item, reason: "An accepted suggestion: its proposal is made, then reviewed" });
      continue;
    }
    out.people.push({ ...item, reason: `${KIND[f.kind] || "Feedback"}${about}${mod && looked.has(mod) ? ` (${title(mod)}, which you look after)` : ""} · ${days(f) === 0 ? "today" : `${days(f)} working day${days(f) === 1 ? "" : "s"} ago`}`,
      yours: !!(mod && looked.has(mod)) });
  }
  // Longest waiting first; feedback on what you look after before the rest.
  const older = (a, b) => String(a.created).localeCompare(String(b.created));
  out.decide.sort(older); out.fix.sort(older); out.waiting.sort(older);
  out.people.sort((a, b) => Number(b.yours) - Number(a.yours) || older(a, b));
  return out;
}

/** What is still to see: not Done since it last changed, nor Snoozed until later. `kept`: { key: { done: stamp }
 * or { until: ISO time } }. */
export function stillOpen(items, kept, now) {
  return items.filter((x) => {
    const k = kept[x.key];
    if (!k) return true;
    if (k.until) return k.until <= now;
    return k.done !== x.stamp; // changed since: back again
  });
}

/** What waits project-wide (waiting.js: { kind, number }) and isn't in the Inbox: each is shown once. One that
 * was Done or Snoozed there doesn't come back here. */
export function notInInbox(items, sections) {
  const there = new Set(Object.values(sections).flat().map((x) => x.key));
  return items.filter((w) => !there.has(`${w.kind === "pull request" ? "pr" : "fb"}:${w.number}`));
}

/** The top bar's count: the asks (decide, fix, people, and sources: sourcereplaced.js) still open. */
export const asksCount = (sections, kept, now) =>
  ["decide", "fix", "people", "sources"].reduce((n, s) => n + stillOpen(sections[s] || [], kept, now).length, 0);
