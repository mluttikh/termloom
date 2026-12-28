// The Review room: the open proposals, and one proposal's changes to accept or leave out one by one (its logic is in
// reviewroom.js).

import { sourcesChanged } from "./sourceview.js";
import { articlesLeftOut, articlesReviewLines } from "./articleedit.js";
import { articleChanges } from "./articleview.js";
import { ConflictError } from "./backends.js";
import { proposalEffects } from "./consequences.js";
import { Vocabulary } from "./model.js";
import { pageCtx, pageHash, renderTree } from "./nav.js";
import { Ontology } from "./ontology.js";
import { noTo, QUESTIONS, sayNo } from "./guideanswers.js";
import { entity, pageHtml } from "./page.js";
import { busy, plural, renderMessage } from "./parts.js";
import { answeredIn, dataRequests } from "./requestsview.js";
import { aboutComment, changesKey, leaveOut, overlaps, proposalChanges, proposalSummary, reviewBody, threads,
  unreadable, wordDiff, isOutside, outsideVersions } from "./reviewroom.js";
import { touchedText } from "./outside.js";
import { B, canWrite, externalTexts, lastHash, O, S, snapshotFiles, testCards, V } from "./state.js";
import { parse } from "./turtle.js";
import { $, day, failed, h, plainError, toast } from "./ui.js";
import { inboxChanged } from "./workspaceview.js";

/** What a proposal says no to, or no longer says no to, in words. */
function guideAnswered({ before, after }) {
  const words = (key, x) => sayNo(key, x.about.map((v) => (V.terms.has(v) ? V.label(v) : O.name(v)))) + (x.why ? ` (${x.why})` : "");
  return Object.keys(QUESTIONS).flatMap((key) => {
    const now = after[key] || [], was = before[key] || [];
    return [...now.filter((x) => noTo(before, key, x.about)?.why !== x.why || !noTo(before, key, x.about)).map((x) => words(key, x)),
      ...was.filter((x) => !noTo(after, key, x.about)).map((x) => `asked again, was "${words(key, x)}"`)];
  });
}

// -- the Review room: a proposal's changes, accepted or left out one by one --------------------------

function reviewUnavailable() {
  renderMessage("Review room", B && B.kind === "local"
    ? "The Review room reviews pull requests: open the editor on GitHub (the website's Edit link) to use it. Here, termloom diff lists what a branch changes."
    : "Sign in to review proposals.");
  const asked = dataRequests();
  if (asked) $("#ed-content").append(asked);
}

/** The open proposals, with the ones that change the same files. */
export async function renderProposals() {
  renderTree();
  if (!B || !B.proposals) return reviewUnavailable();
  const at = lastHash;
  $("#ed-content").replaceChildren(h("div", { class: "ed-review" }, h("h1", {}, "Review room"), h("p", { class: "muted", "aria-busy": "true" }, "Loading the proposals…")));
  let list;
  try { list = await B.proposals(); } catch (e) { if (lastHash === at) renderMessage("Review room", `The proposals couldn't be loaded. ${plainError(e)}`); return; }
  if (lastHash !== at) return;
  const age = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5));
  $("#ed-content").replaceChildren(h("div", { class: "ed-review" },
    h("h1", {}, "Review room"),
    h("p", { class: "ed-sub" }, "Proposals waiting for a decision. Open one to see what it changes and does, accept or leave out each change, and comment on each term."),
    list.length ? h("ul", { class: "ed-proposals" }, list.map((p) => {
      const same = list.filter((o) => o !== p && o.files.some((f) => p.files.includes(f)));
      return h("li", {},
        h("a", { href: `#review=${p.number}` }, h("strong", {}, p.title)),
        h("small", { class: "muted" }, ` #${p.number} · @${p.author} · ${plural(age(p.created), "day")} old · ${plural(p.files.length, "file")}${p.draft ? " · draft" : ""}`),
        same.length ? h("small", { class: "ed-overlap" }, ` Changes the same files as ${same.map((o) => `#${o.number}`).join(", ")}`) : "");
    })) : h("p", { class: "muted" }, "Nothing is waiting."), dataRequests() || ""));
}

const VIEWED_KEY = "termloom.editor.viewed";

/** A change's text, with a changed text marked by word: struck out what goes, underlined what comes. */
function changeText(c) {
  if (c.op !== "change" || typeof c.from !== "string" || typeof c.to !== "string" || !c.from.startsWith('"')) return c.text;
  const head = c.text.endsWith(`${c.from} → ${c.to}`) ? c.text.slice(0, c.text.length - `${c.from} → ${c.to}`.length) : null;
  if (head === null) return c.text;
  return [head, marked(c.from, c.to)];
}

const marked = (from, to) => h("span", { class: "ed-diff" }, wordDiff(from, to).map((x) => (x.op === "same" ? x.text
  : h(x.op === "del" ? "del" : "ins", { title: x.op === "del" ? "Taken out" : "Put in" }, x.text))));

/** A definition before and now: marked by word, or one below the other when little of it stayed. */
function twoTexts(from, to) {
  const parts = wordDiff(from, to), length = (op) => parts.filter((x) => x.op === op).reduce((n, x) => n + x.text.length, 0);
  if (length("same") * 2 >= Math.max(from.length, to.length)) return h("div", {}, marked(from, to));
  return h("div", {}, h("div", {}, h("span", { class: "muted" }, "Before: "), from), h("div", {}, h("span", { class: "muted" }, "Now: "), to));
}

/** What a change says below its line: of an outside ontology, what is different and used here. */
function changeDetails(c) {
  if (!c.details?.length) return null;
  const bad = (t) => t.level !== "other";
  return h("ul", { class: "ed-change-details" }, c.whole ? c.touched.map((t) => h("li", {}, bad(t) ? h("span", { class: "badge major" }, t.level) : null, bad(t) ? " " : null,
    h("strong", {}, t.name), h("small", { class: "muted" }, ` ${t.curie}`), ` ${touchedText(t)}`, t.texts ? twoTexts(...t.texts) : null))
    : c.details.map((x) => h("li", {}, x)));
}

/** The vocabulary as it would be with `after` (a proposal's files) on the published version. */
function modelWith(after) {
  const files = Object.fromEntries(snapshotFiles);
  for (const [path, text] of Object.entries(after)) { if (isOutside(path)) continue; if (text === null) delete files[path]; else files[path] = text; }
  const V1 = new Vocabulary(V.s, files);
  const O1 = new Ontology(V1);
  if (O1.g) O1.g.forget();
  O1.external = O.external;
  return { V: V1, O: O1 };
}

/** The open proposals beside the one being reviewed. */
function reviewQueue(list, n) {
  const age = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5));
  return h("nav", { class: "ed-review-queue", "aria-label": "Proposals" },
    h("p", { class: "ed-review-queue-head" }, h("a", { href: "#review" }, "Review room"), h("span", { class: "muted small" }, ` · ${list.length} open`)),
    h("ul", {}, list.map((o) => h("li", {}, h("a", { href: `#review=${o.number}`, "aria-current": o.number === n ? "page" : null },
      h("span", { class: "ed-review-queue-title" }, o.title),
      h("small", { class: "muted" }, `#${o.number} · @${o.author} · ${plural(age(o.created), "day")}${o.draft ? " · draft" : ""}`))))));
}

/** What the proposal changes, beside the rest of the published vocabulary. */
function changesOf(p) {
  const files = new Map();
  for (const [path, text] of snapshotFiles) {
    if (path in p.before || path in p.after) continue;
    const open = V.files.get(path); // parsed already, unless it was edited here since
    try { files.set(path, open?.text === text ? open : parse(text)); } catch { /* the checks say so */ }
  }
  const names = Object.fromEntries([...(O.external || [])].map(([v, x]) => [v, x.label]));
  return proposalChanges(p.before, p.after, { files, settings: S, names, outside: externalTexts });
}

export async function renderReviewRoom(n) {
  renderTree();
  if (!B || !B.proposal) return reviewUnavailable();
  const at = lastHash;
  $("#ed-content").replaceChildren(h("div", { class: "ed-review" }, h("h1", {}, "Review room"), h("p", { class: "muted", "aria-busy": "true" }, "Loading the proposal…")));
  let p, others;
  try { [p, others] = await Promise.all([B.proposal(n), B.proposals()]); } catch (e) {
    if (lastHash === at) renderMessage("Review room", `Proposal #${n} couldn't be loaded. ${plainError(e)}`);
    return;
  }
  if (lastHash !== at) return;
  const entities = changesOf(p), unread = unreadable(p.before, p.after);
  const partial = p.missing > 0 || unread.length > 0; // nobody approves what isn't shown
  const same = overlaps(entities, others.filter((o) => o.number !== n));
  const talk = threads(p.comments);
  const leftOut = new Set(), reasons = {};
  const articles = p.articles || [], articlesOut = new Set(), articleReasons = {}; // an article's change: accepted or left out
  const link = (v, text) => (pageHash(v) ? h("a", { href: `#${pageHash(v)}&read` }, text) : text);
  const when = (iso) => (iso ? day(iso) : "");
  const comment = (c) => h("li", {}, h("small", { class: "muted" }, `@${c.author} · ${when(c.created)}`), h("p", { class: "ed-comment" }, c.text));
  const thread = (iri, name) => {
    const list = h("ul", { class: "ed-thread" }, ((iri ? talk.about.get(iri) : talk.general) || []).map(comment));
    const box = h("textarea", { rows: 2, "aria-label": iri ? `Comment on ${name}` : "Comment on the proposal", placeholder: iri ? `A question or remark about ${name}` : "A question or remark about the whole proposal" });
    const send = h("button", { class: "ed-btn", type: "button", onclick: async () => {
      const text = box.value.trim();
      if (!text) return box.focus();
      busy(send, "Sending…");
      try {
        const c = await B.comment(n, iri ? aboutComment(iri, name, text) : text);
        list.append(comment({ ...c, text }));
        box.value = "";
      } catch (e) { failed("The comment couldn't be sent", e); }
      send.disabled = false; send.textContent = "Comment";
    } }, "Comment");
    return h("div", { class: "ed-thread-box" }, list, h("div", { class: "ed-thread-new" }, box, send));
  };
  const counter = h("p", { class: "ed-review-count", role: "status" });
  const finish = h("div", { class: "ed-review-finish" });
  const SIGN = { add: "+", remove: "−", change: "~", move: "→" };
  /** Accept / Leave out, with an optional reason: for one change, or for one article's change. */
  const choice = (label, setOut) => {
    const reason = h("input", { type: "text", class: "ed-reason", placeholder: "Why? (optional)", "aria-label": `Why leave out: ${label}`, hidden: true });
    const keep = h("button", { type: "button", class: "ed-btn small", "aria-pressed": "true" }, "Accept");
    const drop = h("button", { type: "button", class: "ed-btn small", "aria-pressed": "false" }, "Leave out");
    const set = (out) => {
      keep.setAttribute("aria-pressed", String(!out));
      drop.setAttribute("aria-pressed", String(out));
      reason.hidden = !out;
      setOut(out, reason);
      if (out) reason.focus();
      drawFinish();
    };
    keep.onclick = () => set(false);
    drop.onclick = () => set(true);
    return [h("span", { class: "ed-choice", role: "group", "aria-label": label }, keep, drop), reason];
  };
  const articleReview = {
    decide: (x, title) => {
      if (!p.open) return null;
      const [group, reason] = choice(`the article ${title}`, (out, r) => {
        if (out) articlesOut.add(x.path); else articlesOut.delete(x.path);
        r.closest(".ed-review-entity").classList.toggle("left-out", out);
      });
      reason.oninput = () => { articleReasons[x.path] = reason.value; };
      return h("div", { class: "ed-art-choice" }, h("span", { class: "muted small" },
        x.status === "added" ? "Leave out: the new article isn't added. " : x.status === "removed" ? "Leave out: the article stays. " : x.was ? "Leave out: it stays where it was, as it was. " : "Leave out: its text stays as it was. "), group, reason);
    },
    thread: (x, title) => thread(`article:${encodeURIComponent(x.path)}`, `the article ${title}`),
  };
  const changeRow = (e, c) => {
    const reason = h("input", { type: "text", class: "ed-reason", placeholder: "Why? (optional)", "aria-label": `Why leave out: ${c.text}`, hidden: true,
      oninput: () => { reasons[c.id] = reason.value; } });
    const row = h("li", { class: `ed-change ${c.op}${c.whole ? " whole" : ""}` }, h("span", { class: "ed-sign", "aria-hidden": "true" }, SIGN[c.op]), h("span", { class: "ed-change-text" }, changeText(c), changeDetails(c)),
      c.level === "major" ? h("span", { class: "badge major", title: `${c.reasons.map((r) => `It ${r.text}.`).join(" ")} A major change: a steward approves it.` }, "major") : null,
      c.told ? h("span", { class: "ed-tag ai", title: "A usage rule: a major change, in any language." }, "changes what AI assistants are told") : null);
    if (c.fixed) { row.append(h("small", { class: "muted" }, " (can't be left out on its own)")); return row; }
    const keep = h("button", { type: "button", class: "ed-btn small", "aria-pressed": "true" }, "Accept");
    const drop = h("button", { type: "button", class: "ed-btn small", "aria-pressed": "false" }, "Leave out");
    const set = (out) => {
      if (out) leftOut.add(c.id); else leftOut.delete(c.id);
      keep.setAttribute("aria-pressed", String(!out));
      drop.setAttribute("aria-pressed", String(out));
      row.classList.toggle("left-out", out);
      reason.hidden = !out;
      if (out) reason.focus();
      drawFinish();
    };
    keep.onclick = () => set(false);
    drop.onclick = () => set(true);
    row.append(h("span", { class: "ed-choice", role: "group", "aria-label": c.text }, keep, drop), reason);
    return row;
  };
  const mayPush = canWrite && p.sameRepo && p.open;
  const all = entities.flatMap((e) => e.changes.filter((c) => !c.fixed));
  const taken = () => leftOut.size + articlesOut.size;
  const note = h("textarea", { rows: 2, "aria-label": "A note with your review", placeholder: "A note with your review (optional)" });
  async function finishWith(event, takeOut) {
    const chosen = all.filter((c) => leftOut.has(c.id));
    const files = takeOut ? { ...leaveOut(p.before, p.after, chosen, { prefixes: S.prefixes || {}, languages: S.languages }),
      ...articlesLeftOut(articles, articlesOut, p.pictures || []) } : {};
    const body = [all.length || !articles.length ? reviewBody(entities, leftOut, reasons, { committed: takeOut }) : "",
      articlesReviewLines(articles, articlesOut, articleReasons, { committed: takeOut }).join("\n"), note.value.trim()].filter(Boolean).join("\n\n");
    for (const b of finish.querySelectorAll("button")) b.disabled = true;
    try {
      await B.review(p, { event, body, files, message: `Leave out ${[chosen.length ? plural(chosen.length, "change") : "", articlesOut.size ? plural(articlesOut.size, "article change") : ""].filter(Boolean).join(" and ")} (review of #${n})` });
      toast(event === "APPROVE" ? "Approved." : event === "REQUEST_CHANGES" ? "Changes asked for." : "Review added.");
      inboxChanged();
      renderReviewRoom(n);
    } catch (e) {
      failed("The review couldn't be added", e);
      if (e instanceof ConflictError) renderReviewRoom(n);
      else for (const b of finish.querySelectorAll("button")) b.disabled = false;
    }
  }
  function drawFinish() {
    const k = taken();
    // An outside ontology goes with its entry in ontology.yaml, which this page doesn't change: the author takes it out.
    const whole = all.some((c) => c.whole && leftOut.has(c.id)), canPush = mayPush && !whole;
    const total = all.length + articles.length;
    counter.textContent = total ? `${plural(total - k, "change")} accepted${k ? `, ${k} left out` : ""}.` : "";
    const btn = (text, primary, run, hint) => h("button", { class: `ed-btn${primary ? " primary" : ""}`, type: "button", title: hint || null, onclick: run }, text);
    const buttons = [];
    if (!p.open) buttons.push(h("p", { class: "muted" }, p.merged ? "This proposal was accepted." : "This proposal was closed."));
    else if (p.mine) {
      buttons.push(h("p", { class: "muted small" }, "This is your own proposal: someone else approves it."));
      if (k && canPush) buttons.push(btn(`Take ${plural(k, "change")} out`, true, () => finishWith("COMMENT", true)));
      buttons.push(btn("Comment only", !k, () => finishWith("COMMENT", false)));
    } else {
      if (partial) buttons.push(h("p", { class: "muted small" }, "You can't approve it here, as part of it isn't shown. ", h("a", { href: p.url, target: "_blank", rel: "noopener" }, "Review it on GitHub"), "."));
      if (!k && !partial) buttons.push(btn("Approve", true, () => finishWith("APPROVE", false)));
      if (k && canPush && !partial) buttons.push(btn("Take them out and approve the rest", true, () => finishWith("APPROVE", true), "One commit on the proposal leaves these changes out; then you approve it."));
      if (k) buttons.push(btn("Ask for these changes", !canPush || partial, () => finishWith("REQUEST_CHANGES", false), "The author is asked to leave them out."));
      buttons.push(btn("Comment only", false, () => finishWith("COMMENT", false)));
    }
    if (whole && p.open) buttons.unshift(h("p", { class: "muted small" }, "To leave out the outside ontology, its entry in ontology.yaml has to go back too. The author does that: say so in your review."));
    finish.replaceChildren(...buttons);
  }
  const effects = h("div", { class: "ed-effects", hidden: true });
  // Where it stands, in words: what it proposes is published already, or it can't be merged as it is.
  const published = Object.entries(p.after).length > 0 && Object.entries(p.after).every(([path, text]) => (snapshotFiles.get(path) ?? null) === text);
  const standing = !p.open ? null
    : published ? h("p", { class: "ed-review-state" }, h("strong", {}, "Already published. "), "What it proposes is in the published vocabulary now, so it can be closed.")
    : p.conflicted ? h("p", { class: "ed-review-state bad" }, h("strong", {}, "Conflicted. "), "Since it was proposed, the same lines changed in the published version. The author brings it up to date (on GitHub: Resolve conflicts) before it can be accepted.")
    : null;
  // What this page can't show, so that nobody approves it unseen.
  const unseen = [
    p.missing ? h("p", { class: "ed-review-state bad", role: "alert" }, h("strong", {}, "Not all of it is shown. "),
      `GitHub gave only part of this proposal's files: ${plural(p.missing, "changed file")} ${p.missing === 1 ? "is" : "are"} missing below.`) : null,
    unread.length ? h("p", { class: "ed-review-state bad", role: "alert" }, h("strong", {}, "Not all of it is shown. "),
      `${unread.join(", ")} can't be read: the checks on the pull request say why.`) : null,
    p.answers.length ? h("div", { class: "ed-review-state" }, h("strong", {}, "It answers what data asks for: "), h("ul", {}, answeredIn(p.answers).map((x) => h("li", {}, x)))) : null,
    p.guides.length ? h("div", { class: "ed-review-state" }, h("strong", {}, "It answers questions of the guide: "), h("ul", {}, p.guides.flatMap(guideAnswered).map((x) => h("li", {}, x)))) : null,
    p.sources.length ? h("div", { class: "ed-review-state" }, h("strong", {}, "It changes sources: "), h("ul", {}, sourcesChanged(p.sources).map((x) => h("li", {}, x)))) : null,
    p.others.length ? h("p", { class: "ed-review-state" }, h("strong", {}, "It also changes files that aren't shown here: "),
      `${p.others.slice(0, 8).join(", ")}${p.others.length > 8 ? ` and ${p.others.length - 8} more` : ""}. `,
      h("a", { href: `${p.url}/files`, target: "_blank", rel: "noopener" }, "See them on GitHub")) : null].filter(Boolean);
  const short = proposalSummary(entities);
  const every = entities.flatMap((e) => e.changes), major = every.filter((c) => c.level === "major").length;
  // Each entity: Viewed, kept in this browser until its changes change; and its page as it would be.
  const viewed = (() => { try { return JSON.parse(localStorage.getItem(VIEWED_KEY)) || {}; } catch { return {}; } })();
  const viewKey = (e) => `${S.github?.repo || ""}#${n}|${e.id}`;
  let afterModel = null;
  const previewOf = (e) => {
    if (e.kind === "removed" || !e.subject) return "";
    const box = h("div", { class: "ed-page ed-review-preview" });
    return h("details", { class: "ed-review-preview-box", ontoggle: (ev) => {
      if (!ev.target.open || box.childElementCount) return;
      afterModel ||= modelWith(p.after);
      let d = null;
      try { d = afterModel.V.terms.has(e.subject) || afterModel.O.items.has(e.subject) ? entity(afterModel.V, afterModel.O, e.subject) : null; } catch { d = null; }
      if (!d) { box.textContent = "There is no page to show for it."; return; }
      box.innerHTML = pageHtml(d, { ...pageCtx(), history: null, file: d.path, source: "", slots: { connections: "" } });
      box.querySelectorAll("details.expert, .feedback, .fb-panel, .crumbs").forEach((x) => x.remove());
    } }, h("summary", {}, "Preview as accepted"), h("p", { class: "muted small" }, "Its page with every change of this proposal accepted."), box);
  };
  const viewedBox = (e, section) => {
    const key = changesKey(e);
    const was = viewed[viewKey(e)];
    const box = h("input", { type: "checkbox", checked: was === key });
    const mark = was && was !== key ? h("span", { class: "badge changed" }, "Changed since you viewed it") : null;
    section.classList.toggle("viewed", was === key);
    box.addEventListener("change", () => {
      const all = (() => { try { return JSON.parse(localStorage.getItem(VIEWED_KEY)) || {}; } catch { return {}; } })();
      if (box.checked) all[viewKey(e)] = key; else delete all[viewKey(e)];
      try { localStorage.setItem(VIEWED_KEY, JSON.stringify(all)); } catch { /* private mode */ }
      section.classList.toggle("viewed", box.checked);
      mark?.remove();
      drawViewed();
    });
    return [mark, h("label", { class: "ed-viewed" }, box, " Viewed")];
  };
  const viewedCount = h("span", { class: "muted small" });
  const drawViewed = () => {
    const k = document.querySelectorAll(".ed-review-entity.viewed").length;
    viewedCount.textContent = entities.length > 1 ? ` · ${k} of ${entities.length} viewed` : "";
  };
  const entitySection = (e) => {
    const section = h("section", { class: `ed-review-entity ${e.kind}` });
    section.append(
      h("h3", {}, e.subject ? link(e.subject, e.name) : e.name, h("span", { class: `badge ${e.kind}` }, e.kind), h("small", { class: "muted" }, ` ${e.entity} · ${e.paths.join(", ")}`), ...viewedBox(e, section)),
      same.has(e.id) ? h("p", { class: "ed-overlap" }, "Also changed in ", ...same.get(e.id).flatMap((o, i) => [i ? ", " : "", h("a", { href: `#review=${o.number}` }, `#${o.number} ${o.title}`)]),
        ": whichever is accepted second may need to be brought up to date.") : "",
      h("ul", { class: "ed-rv-changes" }, e.changes.map((c) => changeRow(e, c))),
      previewOf(e),
      thread(e.id, e.name));
    return section;
  };
  const reviewed = p.reviews.filter((r) => r.state !== "COMMENTED" || r.body);
  const STATE = { APPROVED: "approved", CHANGES_REQUESTED: "asked for changes", COMMENTED: "commented", DISMISSED: "review dismissed" };
  const detail = h("div", { class: "ed-review" },
    h("p", { class: "ed-crumbs" }, h("a", { href: "#review" }, "Review room")),
    h("h1", {}, p.title),
    h("p", { class: "ed-sub" }, `#${p.number} by @${p.author}, opened ${when(p.created)}. `, h("a", { href: p.url, target: "_blank", rel: "noopener" }, "Open on GitHub")),
    standing || "",
    ...unseen,
    short ? h("p", { class: "ed-review-short" }, h("strong", {}, "In short: "), short.replace(/^It /, "it "),
      h("span", { class: "muted small" }, " Said from the changes below.")) : "",
    major ? h("p", { class: "ed-review-major" }, h("span", { class: "badge major" }, "major"),
      ` ${major === every.length ? (major === 1 ? "The change below is major" : `All ${major} changes below are major`) : `${major} of the ${every.length} changes below ${major === 1 ? "is" : "are"} major`}: the meaning, the structure or what AI assistants are told changes. The checks on the pull request say who approves.`) : "",
    p.body ? h("details", { class: "ed-review-body" }, h("summary", {}, "The proposal's description"), h("p", { class: "ed-comment" }, p.body)) : "",
    reviewed.length ? h("ul", { class: "ed-reviews" }, reviewed.map((r) => h("li", {}, h("strong", {}, `@${r.author}`), ` ${STATE[r.state] || r.state.toLowerCase()}`, r.created ? h("small", { class: "muted" }, ` · ${when(r.created)}`) : ""))) : "",
    effects,
    h("h2", {}, entities.length ? `What it changes (${plural(entities.length, "entity")})`.replace("entitys", "entities") : "What it changes", viewedCount),
    entities.length ? "" : h("p", { class: "muted" }, (p.articles || []).length ? "It changes no terms, classes or properties: only articles." : "It changes no vocabulary or ontology files."),
    ...entities.map(entitySection),
    ...(articleChanges(articles, articleReview) || []),
    h("h2", {}, "Conversation"), thread("", ""),
    h("h2", {}, "Your decision"), counter, note, finish);
  // The queue beside the proposal (list and detail), so the next one is a click away.
  $("#ed-content").replaceChildren(h("div", { class: "ed-review-split" }, reviewQueue(others, n), detail));
  drawViewed();
  drawFinish();
  // What it does: the test cards whose outcome changes, and the consequences (as on the pull request).
  setTimeout(() => {
    if (lastHash !== at || !entities.length) return;
    const project = Object.fromEntries(snapshotFiles);
    let found;
    try {
      const own = (side) => Object.fromEntries(Object.entries({ ...project, ...side }).filter(([path, text]) => !isOutside(path) && text !== null));
      const [was, will] = outsideVersions(externalTexts, p.before, p.after);
      found = proposalEffects({ before: own(p.before), after: own(p.after), testsBefore: testCards, testsAfter: testCards, subjects: [...new Set(entities.flatMap((e) => e.about))],
        ...(Object.keys(p.after).some(isOutside) ? { external: will, externalBefore: was } : { outside: O.outside }) });
    } catch { return; }
    const items = [
      ...found.tests.map((t) => ({ sign: t.outcome === "holds" ? "+" : "!", text: `Test: ${t.text} ${t.before ? `(${t.before} → ${t.outcome})` : `(${t.outcome})`}` })),
      ...found.effects];
    if (!items.length) return;
    effects.hidden = false;
    effects.replaceChildren(h("h2", {}, "What it does"),
      h("ul", { class: "ed-effects-list" }, items.slice(0, 20).map((c) => h("li", { class: `ed-effect ${{ "+": "plus", "-": "minus", "!": "bad", "·": "also" }[c.sign] || ""}` },
        h("span", { class: "ed-effect-mark", "aria-hidden": "true" }, c.sign), c.text))),
      items.length > 20 ? h("p", { class: "muted small" }, `And ${items.length - 20} more.`) : "");
  }, 0);
}
