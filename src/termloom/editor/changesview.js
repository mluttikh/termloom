// Your changes: what they are, undoing one, and submitting them for review.

import { answersText, isAnswersPath, readAnswers, sourceOf } from "./answers.js";
import { describePath, isArticleFile, loadStale, overlayArticle, undoGroup } from "./articleparts.js";
import { readView } from "./facets.js";
import { changedFields } from "./inspectorview.js";
import { Vocabulary } from "./model.js";
import { load as loadPart } from "./loading.js";
import { go, hashOfSource, itemHref, route } from "./nav.js";
import { isSourcePath, one, sourceByKey } from "./sourcefiles.js";
import { changesNow, officially, refreshChanges, saveStatus } from "./saving.js";
import { isGuidePath, moduleOfGuide } from "./guideanswers.js";
import { B, canWrite, changed, feedback, isDirty, isViewPath, moduleTitle, O, S, setAnswers, setGuideFile, splitSave, V, views } from "./state.js";
import { $, failed, h, toast } from "./ui.js";

const keyOf = (path) => path.slice("sources/".length, -3);
const sourceTitle = (path) => { const r = sourceByKey(S, keyOf(path)); return r ? one(r.data.title) || r.key : keyOf(path); };

// -- changes and review ------------------------------------------------------------------------------

export async function showChanges() {
  if (!B) return go("signin");
  const dlg = $("#ed-dialog");
  await refreshChanges();
  const byPath = new Map([...V.terms.values(), ...O.items.values()].map((t) => [t.path, t]));
  const labelOf = (t) => (V.terms.has(t.iri) ? V.label(t.iri) : O.name(t.iri));
  const hrefOf = (t) => (V.terms.has(t.iri) ? `#term=${encodeURIComponent(t.id)}` : itemHref(t.iri));
  const fileId = (p) => (isAnswersPath(p) ? `Answers to ${sourceOf(p)}` : isGuidePath(p) ? `Answers to the guide: ${moduleTitle(moduleOfGuide(p))}` : isSourcePath(p) ? `source "${sourceTitle(p)}"` : isViewPath(p) ? `view "${readView(views.get(p) || "")?.title || p}"` : describePath(p) ? describePath(p).label : p.split("/").pop().replace(/\.ttl$/, ""));
  const isRemoved = (st) => st === "removed" || st === "deleted";
  // A moved term: its old file is removed and a file with the same name was added in another module.
  const movedFrom = new Map();
  for (const [path, st] of changed) {
    const t = byPath.get(path);
    if (t && !isRemoved(st)) {
      const old = [...changed].find(([p, s]) => isRemoved(s) && p !== path && fileId(p) === t.id);
      if (old) movedFrom.set(path, old[0]);
    }
  }
  const hidden = new Set(movedFrom.values());
  // Before submitting (on GitHub): what changed in each, with Change beside it (GOV.UK's check
  // your answers).
  const checking = splitSave() && changed.size > 0;
  const items = [...changed.entries()].filter(([path]) => !hidden.has(path)).map(([path, st]) => {
    const t = byPath.get(path);
    const label = t ? labelOf(t) : fileId(path);
    const from = movedFrom.has(path) ? V.moduleOfPath(movedFrom.get(path)) : null;
    const kind = from ? `moved from ${from.title}` : st === "added" || st === "untracked" ? "new" : isRemoved(st) ? "deleted" : "changed";
    const undoBtn = canWrite ? h("button", { class: "ed-btn link", type: "button", title: "Put back the official version",
      onclick: async () => { undoBtn.disabled = true; await undo(path); } }, "Undo") : null;
    const other = !t && (isAnswersPath(path) ? { href: "#review" } : isGuidePath(path) ? { href: `#module=${encodeURIComponent(moduleOfGuide(path))}` } : isSourcePath(path) ? { href: sourceByKey(S, keyOf(path)) && hashOfSource(keyOf(path)) } : describePath(path));
    return h("li", {}, t ? h("a", { href: hrefOf(t), onclick: () => dlg.close() }, label) : other && other.href ? h("a", { href: other.href, onclick: () => dlg.close() }, label) : h("span", {}, label),
      h("span", { class: "muted small" }, ` · ${kind}`),
      checking && t && !isRemoved(st) ? h("a", { class: "small ed-change-link", href: `${hrefOf(t)}&edit`, onclick: () => dlg.close(), "aria-label": `Change ${label}` }, "Change") : null,
      undoBtn,
      checking && t && kind === "changed" ? h("small", { class: "ed-change-what muted", dataset: { path } }) : null);
  });
  const close = h("button", { class: "ed-btn", type: "button", onclick: () => dlg.close() }, "Close");
  const parts = [h("h2", {}, checking ? "Check your changes" : "Your changes"),
    checking ? h("p", { class: "small muted" }, "What you changed, before you submit it. Change opens it; Undo puts back the published version.") : null,
    items.length ? h("ul", { class: "ed-changes" }, items) : h("p", { class: "muted" }, "No changes yet.")];
  if (B.kind === "local") {
    parts.push(h("p", { class: "small muted" }, "These changes are in your project folder. Commit them with Git and open a pull request, as usual."));
    parts.push(h("div", { class: "ed-actions" }, close));
  } else if (B.pull) {
    const preview = S.siteUrl ? `${S.siteUrl}preview/pr-${B.pull.number}/` : "";
    parts.push(h("p", {}, "In review: ", h("a", { href: B.pull.url, target: "_blank", rel: "noopener" }, `${B.pull.title} (#${B.pull.number})`), ". New changes you save are added to it."));
    if (preview) {
      const changesPage = `${preview}changes.html`;
      const message = `Could you look at the changes I proposed to ${S.title}? Each one has a "Looks good" and a "Needs a change" button; no account needed.\n${changesPage}`;
      const copy = h("button", { class: "ed-btn", type: "button", onclick: async () => {
        try { await navigator.clipboard.writeText(message); toast("Copied. Paste it in an email or chat."); } catch (e) { toast("Select the text and copy it."); }
      } }, "Copy message");
      parts.push(h("p", {}, h("a", { href: preview, target: "_blank", rel: "noopener" }, "Preview website"), h("span", { class: "muted small" }, " (ready a few minutes after each change)")),
        h("h3", {}, "Ask experts to review"),
        h("p", { class: "small" }, "Send people who know the subject the page with your changes. They can say what they think without a GitHub account; their answers appear on the review."),
        h("textarea", { class: "ed-input", rows: 3, readonly: true, "aria-label": "Message to send" }, message),
        h("div", { class: "ed-actions-inline" }, copy, h("a", { class: "ed-btn", href: changesPage, target: "_blank", rel: "noopener" }, "Open the page")));
    }
    parts.push(h("div", { class: "ed-actions" }, close));
  } else if (items.length) {
    const modules = [...new Set([...changed.keys()].map((p) => V.moduleOfPath(p)?.title).filter(Boolean))];
    const title = h("input", { class: "ed-input", value: `Changes to ${modules.join(" and ") || "the vocabulary"}` });
    const body = h("textarea", { class: "ed-input", rows: 4, placeholder: "Why these changes? Sources, examples or discussions help the reviewers." });
    // Open feedback about what changed: ticked ones are closed when the changes are accepted.
    const answered = [];
    for (const path of changed.keys()) {
      const t = byPath.get(path);
      for (const f of (t && feedback && feedback.get(t.iri)) || []) {
        if (answered.some((a) => a.f.number === f.number)) continue;
        answered.push({ f, box: h("input", { type: "checkbox", checked: true }) });
      }
    }
    const submit = h("button", { class: "ed-btn primary", type: "button", onclick: async () => {
      submit.disabled = true;
      submit.textContent = "Submitting…";
      try {
        const list = [...changed.entries()].map(([path, st]) => {
          const t = byPath.get(path);
          const other = isSourcePath(path) ? { label: `source "${sourceTitle(path)}"` } : describePath(path);
          const what = t ? `**${labelOf(t)}** (\`${path}\`)` : other ? `${other.label} (\`${path}\`)` : `\`${path}\``;
          return `- ${st === "added" ? "New" : isRemoved(st) ? "Deleted" : "Changed"}: ${what}`;
        }).join("\n");
        const closes = answered.filter((a) => a.box.checked).map((a) => `Closes #${a.f.number}`).join("\n");
        await B.submit(title.value.trim() || "Vocabulary changes",
          `${body.value.trim() ? body.value.trim() + "\n\n" : ""}${list}\n\n${closes ? closes + "\n\n" : ""}_Made with the termloom editor. The checks and a preview website follow in a few minutes._`);
        saveStatus("");
        await refreshChanges();
        showChanges();
      } catch (e) {
        saveStatus("");
        submit.disabled = false;
        submit.textContent = "Submit for review";
        failed("Could not submit", e);
      }
    } }, "Submit for review");
    parts.push(h("p", { class: "small" }, "When you're done, submit your changes. The maintainers review them, and the checks and a preview website show what changes."),
      checking ? h("p", { class: "ed-not-published" }, h("strong", {}, "Nothing is published until a maintainer approves it."),
        " Until then you can change or undo anything here, and the website shows the published version.") : null,
      h("label", { class: "ed-field" }, h("span", {}, "Title"), title),
      h("label", { class: "ed-field" }, h("span", {}, "Description"), h("span", { class: "ed-hint" }, "Optional."), body),
      answered.length ? h("fieldset", { class: "ed-field ed-answers" }, h("legend", {}, "This answers feedback"),
        h("span", { class: "ed-hint" }, "Ticked feedback is closed when your changes are accepted, and the sender is told."),
        answered.map(({ f, box }) => h("label", { class: "ed-check" }, box, ` #${f.number} ${f.title}`))) : null,
      h("div", { class: "ed-actions" }, submit, close));
  } else parts.push(h("div", { class: "ed-actions" }, close));
  dlg.replaceChildren(...parts.filter(Boolean)); // a part left out is null, not the word
  if (!dlg.open) dlg.showModal();
  if (checking) changeWords(dlg);
}

/** In Check your changes: which fields of each changed term or class differ from the published version. */
async function changeWords(dlg) {
  const slots = [...dlg.querySelectorAll(".ed-change-what")];
  if (!slots.length) return;
  try {
    await changesNow();
  } catch { return; }
  const was = officially();
  if (!was || !dlg.open) return;
  for (const slot of slots) {
    const path = slot.dataset.path;
    const t = [...V.terms.values(), ...O.items.values()].find((x) => x.path === path);
    if (!t) continue;
    let words = "";
    if (V.terms.has(t.iri) && was.V.terms.has(t.iri)) {
      const b = was.V.terms.get(t.iri);
      words = Vocabulary.describe(was.V.toForm(t.iri, was.V.files.get(b.path).triples, b.module), V.toForm(t.iri, V.files.get(path).triples, t.module));
    } else if (O.items.has(t.iri) && was.O.items.has(t.iri)) {
      const b = was.O.items.get(t.iri);
      words = changedFields(was.O.toForm(t.iri, was.V.files.get(b.path).triples, b.module), O.toForm(t.iri, V.files.get(path).triples, t.module)).join(", ");
    }
    slot.textContent = words ? `Changed: ${words}` : "";
  }
}

/** Put back the official version of a changed file, and of the other changed files with the same terms
 * (a moved term is in two: its old file and its new one), in one commit. */
async function undo(path) {
  try {
    const files = new Map();
    const load = async (p) => {
      if (!files.has(p)) {
        const [original, live] = await Promise.all([B.original(p), B.read(p)]);
        files.set(p, { official: original ? (original.base64 !== undefined ? original : original.text) : null, live });
      }
      return files.get(p);
    };
    const termsOf = (f) => [...V.termsIn(f.official), ...V.termsIn(f.live && f.live.text)];
    const article = isArticleFile(path); // an article: it and the pictures only it shows
    const answers = isAnswersPath(path);
    const view = isViewPath(path) || article || answers || isGuidePath(path) || isSourcePath(path); // a saved view, or answers: only its own file
    const described = article ? describePath(path).label : "";
    const terms = new Set(view ? [] : termsOf(await load(path)));
    const paths = article ? undoGroup(path, [...changed.keys()]) : [path];
    for (const p of paths) await load(p);
    for (const p of view ? [] : changed.keys()) {
      if (p !== path && p.endsWith(".ttl") && termsOf(await load(p)).some((x) => terms.has(x))) paths.push(p);
    }
    const changes = paths.map((p) => {
      const f = files.get(p), sha = f.live ? f.live.sha : null;
      return f.official && f.official.base64 !== undefined ? { path: p, base64: f.official.base64, sha } : { path: p, text: f.official ? f.official.text ?? f.official : null, sha };
    }).filter((c) => c.text !== null || c.base64 || c.sha !== null);
    const viewTitle = isViewPath(path) ? readView(files.get(path).live?.text || files.get(path).official || "")?.title : "";
    const names = article ? `the ${described}` : answers ? `the answers to ${sourceOf(path)}` : isGuidePath(path) ? `the answers to the guide of ${moduleTitle(moduleOfGuide(path))}` : isSourcePath(path) ? `the source "${sourceTitle(path)}"` : view ? `the view "${viewTitle || path}"` : [...terms].map((x) => (V.terms.has(x) ? V.label(x) : O.items.has(x) ? O.name(x) : x.split(/[/#]/).pop())).join(", ") || path;
    // A new term that goes takes the answers it gave with it: those requests from data are open again.
    const gone = new Set(view ? [] : [...terms].filter((x) => !paths.some((p) => V.termsIn(files.get(p).official).has(x))));
    for (const p of gone.size ? [...changed.keys()].filter(isAnswersPath) : []) {
      const { live } = await load(p);
      const kept = Object.fromEntries(Object.entries(readAnswers(live && live.text)).filter(([, a]) => !gone.has(a.term)));
      if (live && answersText(kept) !== live.text) changes.push({ path: p, text: answersText(kept), sha: live.sha });
    }
    if (changes.length) await B.commit(changes, `Undo changes to ${names}`);
    for (const c of changes) {
      if (isViewPath(c.path)) c.text === null ? views.delete(c.path) : views.set(c.path, c.text);
      else if (isAnswersPath(c.path)) setAnswers(c.path, c.text);
      else if (isGuidePath(c.path)) setGuideFile(c.path, c.text);
      else if (isSourcePath(c.path)) (await loadPart("source")).setSource(c.path, c.text);
      else if (isArticleFile(c.path)) await overlayArticle(c.path, c.base64 ? "" : c.text);
      else V.setFile(c.path, c.text);
    }
    await refreshChanges();
    if (article) loadStale(); // "I checked this" undone: the mark may be back
    toast(`Undid the changes to ${names}.`);
    showChanges();
    if (!isDirty()) route();
  } catch (e) {
    failed("Could not undo", e);
    showChanges();
  }
}
