// What still rests on a source that was replaced, one after the other: does it still hold? (#replaced=<name of the old source>,
// from the Inbox.) The answers are kept in the files: the term or article names the new source, or the old source's file
// says that it is kept on purpose (kept_for).

import { articleHash, byId, moduleOf as moduleOfArticle, overlayArticle, textOf, X } from "./articleparts.js";
import { blobSha, ConflictError } from "./backends.js";
import { hashOfSource, pageHash, renderTree, route } from "./nav.js";
import { helpLink, plural, renderMessage } from "./parts.js";
import { refreshChanges } from "./saving.js";
import { readSource, writeSource } from "./sourceedit.js";
import { one, sourceByKey, sourceIri, sourceName, shortName } from "./sourcefiles.js";
import { paragraphsWith, placesIn, renewed, renewedArticle, replacedItems, replacedSources } from "./sourcereplaced.js";
import { setSource } from "./sourceview.js";
import { B, canWrite, moduleTitle, O, S, V } from "./state.js";
import { $, failed, h, notice, toast } from "./ui.js";
import { refreshInbox } from "./workspaceview.js";

const found = () => replacedSources(V, O, X.on ? X.index : null);
const moduleOf = (u) => (u.kind === "module" ? u.id : u.kind === "article" ? moduleOfArticle(byId(u.id)) || "" : (V.terms.get(u.key) || V.groups.get(u.key) || O.items.get(u.key))?.module || "");

/** For the Inbox: its items (sourcereplaced.js replacedItems), for `me`. */
export const toLookAt = (me) => replacedItems(found().map((r) => ({ key: r.key, title: shortName(r.record), next: shortName(r.next), uses: r.uses.map((u) => ({ name: u.name, kind: u.kind, module: moduleOf(u) })) })), { me, modules: S.modules });
/** How many still rest on this one. */
export const leftOn = (key) => found().find((r) => r.key === key)?.uses.length || 0;

export function renderReplaced(key) {
  renderTree();
  refreshInbox();
  const old = sourceByKey(S, key), r = found().find((x) => x.key === key);
  if (!old) return renderMessage("Source not found", `There is no source "${key}".`);
  const link = (x) => h("a", { href: hashOfSource(x.key), title: sourceName(x) }, shortName(x));
  if (!r) {
    return $("#ed-content").replaceChildren(h("div", { class: "ed-form" }, h("p", { class: "kind" }, h("a", { href: "#sources" }, "Sources")), h("h1", {}, sourceName(old)),
      h("p", {}, one(old.data.replaced_by) ? "Done: nothing rests on this old source any more, except what is kept on purpose." : "This source wasn't replaced."), h("p", {}, link(old))));
  }
  $("#ed-content").replaceChildren(h("div", { class: "ed-form ed-replaced" },
    h("p", { class: "kind" }, h("a", { href: "#sources" }, "Sources")),
    h("h1", {}, `${shortName(r.record)} was replaced`, helpLink("Replaced")),
    h("p", { class: "ed-sub" }, link(r.next), " came in the place of ", link(r.record), `. ${plural(r.uses.length, "thing")} still ${r.uses.length === 1 ? "rests" : "rest"} on the old one. Does what it says still hold?`),
    r.uses.map((u) => card(r, u)),
    canWrite ? null : h("p", { class: "muted" }, B ? "You can't change this vocabulary." : h("a", { href: "#signin" }, "Sign in"), B ? "" : " to answer.")));
}

function card(r, u) {
  const kind = { module: "Module", article: "Article" }[u.kind] || (V.terms.has(u.key) ? "Term" : V.groups.has(u.key) ? "Group" : "Ontology");
  const href = u.kind === "module" ? `#module=${encodeURIComponent(u.id)}` : u.kind === "article" ? articleHash(u.id) : `#${pageHash(u.key)}`;
  const says = h("div", { class: "ed-replaced-says" }), where = h("div", {}), places = {}, inputs = {};
  const showPlaces = (list) => {
    where.replaceChildren(...list.map((p) => {
      places[p] = p;
      return h("label", { class: "ed-field" }, h("span", {}, `Place in ${shortName(r.next)}`), h("span", { class: "ed-hint" }, `In the old one it is ${p}. Empty: the whole source.`),
        inputs[p] = h("input", { class: "ed-input", value: p, disabled: !canWrite, oninput: (e) => { places[p] = e.target.value.trim(); } }));
    }));
  };
  if (u.kind === "article") {
    says.append(h("p", { class: "muted small" }, "Loading…"));
    textOf(byId(u.id)).then((text) => {
      const ps = text === null ? [] : paragraphsWith(text, r.key).map((p) => p.replace(/\[\[(?:[^[\]|]*\|)?([^[\]|]+)\]\]/g, "$1")); // a link by its words
      says.replaceChildren(...(ps.length ? ps.slice(0, 5).map((p) => h("blockquote", {}, p.length > 600 ? `${p.slice(0, 600)}…` : p)) : [h("p", { class: "muted small" }, "A footnote names it by its address or title.")]),
        ...(ps.length > 5 ? [h("p", { class: "muted small" }, `And in ${plural(ps.length - 5, "more paragraph")}.`)] : []));
      showPlaces(text === null ? [] : placesIn(text, r.key));
    }, (e) => says.replaceChildren(h("p", { class: "muted small" }, `The article can't be read: ${e.message}`)));
  } else {
    const x = u.kind === "module" ? null : V.terms.get(u.key) || V.groups.get(u.key) || O.items.get(u.key), text = x?.definition;
    if (text) says.append(h("blockquote", {}, text));
    showPlaces(u.places);
  }
  const wrong = h("p", { class: "ed-field-msg error", role: "alert", hidden: true });
  const buttons = [];
  const run = (what) => async () => {
    for (const b of buttons) b.disabled = true;
    wrong.hidden = true;
    try {
      const said = await what();
      await refreshChanges();
      toast(said);
      route();
    } catch (e) {
      for (const b of buttons) b.disabled = false;
      if (e.plain) { wrong.textContent = e.message; wrong.hidden = false; }
      else if (e instanceof ConflictError) notice("This file was changed elsewhere in the meantime. Reload the editor and try again.", true);
      else failed("Could not save", e);
    }
  };
  const plain = (text) => Object.assign(new Error(text), { plain: true });
  const still = async () => {
    for (const p of Object.values(places)) if (p && !sourceIri(S, `@${r.next.key}, ${p}`)) throw plain("A place can't start with a comma.");
    const message = `${u.title} rests on ${shortName(r.next)}, not on ${shortName(r.record)}`;
    if (u.kind === "article") {
      const a = byId(u.id), file = await B.read(a.path), text = file && renewedArticle(file.text, r.key, r.next.key, places);
      if (Object.values(places).some((p) => /[[\]\n]/.test(p))) throw plain("A place can't have [ or ] in it.");
      if (!file || text === file.text) throw plain("Its footnote names the old source by its address or title. Open the article, and name the new source there.");
      await B.commit([{ path: a.path, text, sha: file.sha }], message);
      await overlayArticle(a.path, text);
    } else {
      const changes = renewed(V, u.key, r.key, r.next.key, places);
      if (!changes.length) throw plain("This can't be changed from here. Open it, and name the new source there.");
      await B.commit(await Promise.all(changes.map(async (c) => ({ ...c, sha: await blobSha(V.files.get(c.path).text) }))), message);
      for (const c of changes) V.setFile(c.path, c.text);
    }
    return `${u.title} names ${shortName(r.next)} now.`;
  };
  const keep = async () => {
    const path = `sources/${r.key}.md`, file = await B.read(path), source = file && readSource(path, file.text);
    if (!file || source.error || source.unread.includes("kept_for")) throw plain(`Write it in the file ${path} yourself: kept_for: ${u.name}`);
    const text = writeSource(file.text, { ...source.data, kept_for: [...new Set([].concat(source.data.kept_for ?? []).concat(u.name))].sort() }, source.text);
    await B.commit([{ path, text, sha: file.sha }], `${u.title} keeps ${shortName(r.record)}`);
    setSource(path, text);
    return `${u.title} keeps the old source.`;
  };
  const button = (label, cls, what, title) => { const b = h("button", { class: `ed-btn ${cls}`, type: "button", title, onclick: run(what) }, label); buttons.push(b); return b; };
  return h("section", { class: "ed-section", "aria-label": u.title },
    h("h2", {}, h("a", { href }, u.title), h("small", { class: "muted" }, ` ${[kind, u.kind === "module" ? "" : moduleOf(u) && moduleTitle(moduleOf(u))].filter(Boolean).join(" · ")}`)),
    says,
    u.quoted ? h("p", { class: "ed-hint" }, "It has the very words of the old source. Check that the new one says the same.") : null,
    where, wrong,
    canWrite ? h("div", { class: "ed-actions ed-replaced-actions" },
      button("Still right", "primary", still, `Names ${shortName(r.next)} instead`),
      h("a", { class: "ed-btn", href: u.kind === "entity" ? `${href}&edit` : href }, "Change it"),
      button("Keep the old one", "link", keep, "It goes by the old source on purpose, such as a contract that follows it. This isn't asked again.")) : null);
}
