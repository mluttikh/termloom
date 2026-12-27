// A reader's suggestion (#suggestion=12): what it changes, the text as it is beside the text as suggested, and the
// decision: Accept, Change it first, or Decline. Accepting adds the label from which the workflow makes a pull request
// (accept-suggestion.yml); the page waits for it and leads to its review. What the page shows is made by the same code
// as that pull request (edits.js, suggestion.js).

import { articleHash } from "./articleparts.js";
import { articleId } from "./articleindex.js";
import { isSuggestion } from "./backends.js";
import { EditError, planSuggestion } from "./edits.js";
import { pageHash, renderTree } from "./nav.js";
import { busy, helpLink, plural, renderMessage } from "./parts.js";
import { proposalChanges, wordDiff } from "./reviewroom.js";
import { officialVersion } from "./saving.js";
import { B, canWrite, changed, feedbackAll, lastHash, moduleTitle, O, S } from "./state.js";
import { markChecked, readSuggestion, replacePart, withWords } from "./suggestion.js";
import { $, day, failed, h, toast } from "./ui.js";
import { suggestionDecided } from "./workspaceview.js";

const TITLES = { change: "Suggested change", "new-term": "New term" };
const plainTitle = (t) => t.replace(/^\[[^\]]*\]\s*/, "");
const quoted = (t) => typeof t === "string" && t.startsWith('"');
const WAIT = 5000, TRIES = 48; // how often to look for the pull request: every 5 seconds, 4 minutes

/** Two texts beside each other, with the words that go marked in the one and the words that come in the other. */
function sides(before, after) {
  const diff = wordDiff(before, after);
  const side = (title, other, mark, empty) => h("div", { class: "ed-sug-side" }, h("h3", {}, title),
    h("p", { class: "ed-diff" }, diff.some((x) => x.op !== other) ? diff.filter((x) => x.op !== other).map((x) => (x.op === "same" ? x.text : h(mark, {}, x.text))) : h("em", { class: "muted" }, empty)));
  return h("div", { class: "ed-sug-sides" }, side("Now", "ins", "del", "Nothing"), side("As suggested", "del", "ins", "Taken out"));
}

/** What accepting the suggestion changes in the published vocabulary `V`: { shown: [elements], major, paths: [files] }, or an
 * EditError. `article`: the published text of the article. */
function effect(V, s, article, created) {
  if (s.problem) throw new EditError(s.problem, s.editable);
  if (s.article) {
    if (article === null) throw new EditError("The article isn't there any more.", false);
    if (s.what === "checked") {
      markChecked(article, s.text, created); // whether nobody checked it later
      return { major: false, paths: [s.article.path], shown: [h("p", {}, h("strong", {}, `${s.text} says that the article still holds.`), " Its page will say so. The text doesn't change."),
        s.current ? h("p", { class: "ed-comment" }, s.current) : "",
        h("p", { class: "muted small" }, "If the article or the term changed after this answer, accepting it changes nothing, and the conversation says why.")] };
    }
    replacePart(article, s.current, s.text); // whether it can be put in the article
    return { shown: [sides(s.current, s.text)], major: false, paths: [s.article.path] };
  }
  const plan = planSuggestion(V, s.plan);
  if (s.kind === "new-term") {
    const { label, definition, synonyms, example } = s.plan;
    const rows = [["Name", label], ["Definition", definition], ["Broader term", s.term ? V.label(s.term) : "None: a top term"], ["Other names", synonyms], ["Example or source", example]];
    return { major: false, paths: [], shown: [h("dl", { class: "ed-sug-new" }, rows.filter(([, x]) => x).map(([name, x]) => [h("dt", {}, name), h("dd", {}, x)])),
      h("p", { class: "muted small" }, "It is added as a draft.")] };
  }
  const before = Object.fromEntries(plan.changes.map((c) => [c.path, V.files.get(c.path)?.text ?? null]));
  const after = Object.fromEntries(plan.changes.map((c) => [c.path, c.text]));
  const names = Object.fromEntries([...(O.external || [])].map(([v, x]) => [v, x.label]));
  const changes = proposalChanges(before, after, { files: V.files, settings: S, names }).flatMap((e) => e.changes);
  const texts = changes.filter((c) => c.op === "change" && quoted(c.from) && quoted(c.to)), rest = changes.filter((c) => !texts.includes(c));
  return { major: changes.some((c) => c.level === "major"), paths: plan.changes.map((c) => c.path), shown: [
    ...texts.flatMap((c) => [h("p", { class: "ed-sug-field" }, h("strong", {}, c.text.endsWith(`${c.from} → ${c.to}`) ? c.text.slice(0, -`${c.from} → ${c.to}`.length).replace(/:\s*$/, "") : c.label || "Text")),
      sides(c.from.replace(/^"|"$/g, ""), c.to.replace(/^"|"$/g, ""))]),
    rest.length ? h("ul", { class: "ed-rv-changes" }, rest.map((c) => h("li", { class: `ed-change ${c.op}` },
      h("span", { class: "ed-sign", "aria-hidden": "true" }, { add: "+", remove: "−", change: "~", move: "→" }[c.op]), h("span", { class: "ed-change-text" }, c.text)))) : ""] };
}

/** What people and the workflow said on the issue, as plain text. */
function conversation(said) {
  const list = said.map((c) => ({ ...c, text: c.body.replace(/<!--[\s\S]*?-->/g, "").replace(/\[([^\]]*)\]\((https?:[^)\s]*)\)/g, "$1").replace(/\*\*|_\((?=\S)|\)_/g, "").trim() })).filter((c) => c.text);
  return list.length ? [h("h2", {}, "Conversation"), h("ul", { class: "ed-thread" }, list.map((c) => h("li", {},
    h("p", { class: "muted small" }, `@${c.author} · ${day(c.created)}`), h("p", { class: "ed-comment" }, c.text))))] : [];
}

/** Where the workflow may not open pull requests, it says where to open this one with a click: that address, or "". */
function openItYourself(said) {
  const start = `${S.github.webUrl.replace(/\/+$/, "")}/${S.github.repo}/compare/`;
  const found = said.map((c) => /\*\*\[open the pull request\]\(([^)\s]+)\)\*\*/.exec(c.body)?.[1]).filter((x) => x && x.startsWith(start));
  return found.pop() || "";
}

export async function renderSuggestion(n) {
  renderTree();
  if (!B || !B.suggestion) return renderMessage("A suggestion", "Sign in to see what people suggest, and to decide on it.");
  const at = lastHash, here = () => lastHash === at;
  $("#ed-content").replaceChildren(h("div", { class: "ed-review" }, h("h1", {}, "A suggestion"), h("p", { class: "muted", "aria-busy": "true" }, "Loading it from GitHub…")));
  let issue, V, article = null; // V: the published vocabulary, without your own changes: accepting changes that
  const folder = (S.articles || {}).path || "articles";
  try {
    [issue, { V }] = await Promise.all([B.suggestion(n), officialVersion()]);
    const path = readSuggestion(V, issue, { folder })?.article?.path;
    if (path) article = (await B.original(path) || await B.read(path))?.text ?? null; // as it is published, when git knows
  } catch (e) {
    if (!here()) return;
    renderMessage("A suggestion", `Suggestion #${n} couldn't be loaded.`);
    failed("The suggestion couldn't be loaded", e);
    return;
  }
  if (!here()) return;
  const first = readSuggestion(V, issue, { folder });
  const onGitHub = (text) => h("a", { href: issue.url, target: "_blank", rel: "noopener" }, text);
  if (!first) return $("#ed-content").replaceChildren(h("div", { class: "ed-review" }, h("h1", {}, plainTitle(issue.title)), h("p", {}, "This isn't a suggestion to accept or decline. ", onGitHub("Read it on GitHub"))));

  const values = {}; // the words changed here: { heading: text }
  const effectBox = h("div", {}), words = h("div", { class: "ed-sug-words", hidden: true }), decision = h("div", {});
  const reason = h("textarea", { rows: 3, "aria-label": "Why it isn't taken over", placeholder: "Why not? The one who suggested it reads this." });
  let body = issue.body, problem = null;

  const draw = () => {
    let major = false;
    problem = null;
    try {
      body = Object.keys(values).length ? withWords(issue.body, values) : issue.body;
      const out = effect(V, readSuggestion(V, { ...issue, body }, { folder }), article, issue.created);
      major = out.major;
      effectBox.replaceChildren(...out.shown, major ? h("p", { class: "muted small" }, h("span", { class: "badge major" }, "major"), " The meaning, the structure or what AI assistants are told changes, so the module's steward approves the proposal.") : "",
        out.paths.some((x) => changed.has(x)) ? h("p", { class: "ed-review-state warn" }, h("strong", {}, `You changed this ${first.article ? "article" : "term"} too. `), "Your own change isn't published yet, so it isn't shown here. When both change the same lines, the one that is merged last has to be brought up to date.") : "");
    } catch (e) {
      if (!(e instanceof EditError)) throw e;
      problem = e;
      effectBox.replaceChildren(h("p", { class: "ed-review-state bad", role: "alert" }, h("strong", {}, "It can't be accepted as it is. "), e.message, e.editable ? " Change it first." : ""),
        first.article && first.current ? sides(first.current, first.text) : first.text ? h("p", { class: "ed-sug-why" }, first.text) : "");
    }
    accept.disabled = !!problem;
  };

  const place = first.article ? articleHash(articleId(first.article.path, folder)) : first.term && pageHash(first.term) ? `#${pageHash(first.term)}${first.kind === "change" ? "&edit" : ""}` : "";
  const next = () => (feedbackAll || []).filter((f) => isSuggestion(f.kind) && !f.accepted && f.number !== n);
  const onwards = () => {
    const more = next();
    return h("p", {}, more.length ? [h("a", { class: "ed-btn", href: `#suggestion=${more[0].number}` }, "Next suggestion"), h("span", { class: "muted small" }, ` ${plural(more.length, "suggestion")} left. `)] : "No other suggestions wait. ",
      h("a", { href: "#" }, "Back to the Workspace"));
  };
  const say = (...parts) => decision.replaceChildren(h("div", { class: "ed-review-state", role: "status" }, ...parts), onwards());
  const review = (p) => (B.proposal ? h("a", { href: `#review=${p.number}` }, `Review proposal #${p.number}`) : h("a", { href: p.url, target: "_blank", rel: "noopener" }, `Review pull request #${p.number} on GitHub`));

  const sayOpen = (said) => say(h("strong", {}, "Accepted. "), "The change is ready. ", h("a", { href: openItYourself(said), target: "_blank", rel: "noopener" }, "Open its pull request on GitHub"), ": there, workflows may not do that themselves.");

  /** After Accept: until the workflow made the pull request, or said why it couldn't. */
  const follow = async () => {
    say(h("strong", {}, "Accepted. "), "termloom is making a proposal of it now. That takes about a minute; you don't have to wait for it.");
    for (let i = 0; i < TRIES; i++) {
      await new Promise((done) => setTimeout(done, WAIT));
      if (!here() || !decision.isConnected) return;
      const now = await B.suggestion(n).catch(() => null);
      if (!now) continue;
      if (now.proposal) return say(h("strong", {}, "Accepted. "), "The proposal is ready. ", review(now.proposal), ". It is published when it is merged.");
      if (openItYourself(now.said)) return sayOpen(now.said);
      if (now.open && !now.accepted) return renderSuggestion(n); // taken back, with the reason in the conversation
    }
    say(h("strong", {}, "Accepted. "), "The proposal isn't there yet. ", onGitHub("See on GitHub how it goes"), ".");
  };

  /** Ask GitHub, and say what went wrong; true when it worked. */
  const ask = async (btn, doing, what, run) => {
    const text = btn.textContent;
    busy(btn, doing);
    try { await run(); return true; } catch (e) {
      if (e && e.name === "ConflictError") { if (here()) await renderSuggestion(n); toast(e.message); return false; }
      failed(what, e);
      btn.disabled = false; btn.textContent = text;
      return false;
    }
  };

  const accept = h("button", { type: "button", class: "ed-btn primary", onclick: async () => {
    if (!await ask(accept, "Accepting…", "The suggestion couldn't be accepted", () => B.acceptSuggestion(n, { seen: issue.body, body: body === issue.body ? null : body }))) return;
    suggestionDecided(n, true);
    if (here()) { words.hidden = true; await follow(); }
  } }, "Accept");
  const change = h("button", { type: "button", class: "ed-btn", "aria-expanded": "false", onclick: () => {
    words.hidden = !words.hidden;
    change.setAttribute("aria-expanded", String(!words.hidden));
    if (!words.hidden) words.querySelector("textarea, input").focus();
  } }, "Change it first");
  const send = h("button", { type: "button", class: "ed-btn", onclick: async () => {
    if (!reason.value.trim()) { reason.focus(); toast("Say why first, so that the one who suggested it knows."); return; }
    if (!await ask(send, "Declining…", "The suggestion couldn't be declined", () => B.declineSuggestion(n, { seen: issue.body, reason: reason.value.trim() }))) return;
    suggestionDecided(n, false);
    if (here()) { words.hidden = true; say(h("strong", {}, "Declined. "), "Your reason is on the suggestion, and it is closed."); }
  } }, "Decline and send the reason");
  const why = h("div", { class: "ed-sug-decline", hidden: true }, reason, h("p", {}, send));
  const decline = h("button", { type: "button", class: "ed-btn", "aria-expanded": "false", onclick: () => {
    why.hidden = !why.hidden;
    decline.setAttribute("aria-expanded", String(!why.hidden));
    if (!why.hidden) reason.focus();
  } }, "Decline");

  words.append(...first.words.map((w) => {
    const input = h(w.rows > 1 ? "textarea" : "input", w.rows > 1 ? { rows: Math.min(14, Math.max(2, w.value.split("\n").reduce((n, x) => n + Math.ceil((x.length + 1) / 90), 1))) } : { type: "text" });
    input.value = w.value;
    input.addEventListener("input", () => { if (input.value === w.value) delete values[w.heading]; else values[w.heading] = input.value; draw(); });
    return h("label", {}, w.label, input);
  }), h("p", { class: "muted small" }, "What you change is saved in the suggestion when you accept it. GitHub keeps the first text too."));

  const from = /_Sent from the website by (.+?), without a GitHub account/.exec(issue.body);
  const sender = issue.ai ? "drafted by AI, not checked by a person yet" : from ? `from ${from[1]}, through the website` : /\[bot\]$/.test(issue.author) || !issue.author ? "from the website" : `from @${issue.author}`;
  const about = first.article ? ["the article ", h("a", { href: place }, first.article.title)] : first.term && first.kind === "change" ? [h("a", { href: pageHash(first.term) ? `#${pageHash(first.term)}` : null }, V.label(first.term)), h("span", { class: "muted" }, ` (${moduleTitle(V.terms.get(first.term).module)})`)] : null;
  draw();
  $("#ed-content").replaceChildren(h("div", { class: "ed-review" },
    h("p", { class: "ed-crumbs" }, h("a", { href: "#" }, "Workspace")),
    h("h1", {}, plainTitle(issue.title), helpLink("A suggestion")),
    h("p", { class: "ed-sub" }, `${first.what === "checked" ? "Answer" : TITLES[first.kind]} `, about ? [first.what === "checked" ? "about " : "to ", ...about, " "] : "", `${sender}, ${day(issue.created)}. `, onGitHub(`#${n} on GitHub`)),
    h("h2", {}, "What it changes"), effectBox,
    first.why ? [h("h2", {}, "Why"), h("p", { class: "ed-sug-why" }, first.why.replace(/@\u200b/g, "@"))] : "",
    ...conversation(issue.said),
    h("h2", {}, "Your decision"), words, decision));

  if (!issue.open) say(h("strong", {}, "Closed. "), "Somebody decided on it already.");
  else if (issue.proposal) say(h("strong", {}, "Accepted. "), review(issue.proposal), ".");
  else if (issue.accepted && openItYourself(issue.said)) sayOpen(issue.said);
  else if (issue.accepted) say(h("strong", {}, "Accepted. "), "Its proposal is being made. ", onGitHub("See on GitHub how it goes"), ".");
  else if (!canWrite) decision.replaceChildren(h("p", { class: "muted" }, "Only people who may change this vocabulary can decide on it."));
  else {
    const canChange = first.words.length && (first.editable || !first.problem);
    decision.replaceChildren(h("div", { class: "ed-review-finish ed-sug-buttons" }, accept, canChange ? change : "", decline,
      place ? h("a", { class: "ed-btn", href: place }, first.article ? "Open the article" : first.kind === "change" ? "Change the term myself" : "Open the broader term") : ""),
    why, h("p", { class: "muted small" }, "Accept makes a proposal of it (a pull request), with the checks and a preview. Nothing is published before that is merged."));
  }
}
