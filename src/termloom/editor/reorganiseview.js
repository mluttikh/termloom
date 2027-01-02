// The page Reorganise: what changes how the vocabulary is put together, in one place. Few people need it and nobody often, so it isn't in the
// navigation: the palette, Settings and a module's More actions lead here. What a module's change does is worked out on your own computer
// (changes/modules.py), as it also changes ontology.yaml.

import { facetHash, go, renderTree } from "./nav.js";
import { busy, closeButton, dialog, plural } from "./parts.js";
import { saveFirst } from "./saving.js";
import { askAddress } from "./settingsview.js";
import { B, canWrite, isDirty, moduleOf, moduleTitle, O, S, V } from "./state.js";
import { $, h, plainError } from "./ui.js";
import { forget } from "./undo.js";

const firstRelease = () => Array.isArray(S.released) && !S.released.length;
/** Whether a module's identifier is permanent: a release has its web address, or nobody can say. The server has the last word. */
const permanent = (m) => !firstRelease() && (!S.released || S.released.includes(m.iri));

export function renderReorganise() {
  renderTree();
  const local = S.mode === "local", may = canWrite && !!B;
  const row = (title, words, ...buttons) => h("div", { class: "ed-setting" },
    h("div", { class: "ed-setting-text" }, h("h3", {}, title), h("p", { class: "muted small" }, words)), h("div", { class: "ed-reorganise-do" }, buttons));
  const button = (text, run, label = text) => h("button", { class: "ed-btn", type: "button", "aria-label": label, onclick: run }, text);
  const count = (m) => [...V.terms.values()].filter((t) => t.module === m.id).length;
  const things = (m) => [...O.items.values()].filter((x) => x.module === m.id).length;
  const modules = S.modules.map((m) => row([m.title, " ", h("code", { class: "small muted" }, m.id)],
    [`${plural(count(m), "term")}${things(m) ? `, and ${things(m)} in the ontology` : ""}.`, permanent(m) ? " It was in a release, or that isn't known here, so its identifier stays." : ""],
    ...(may && local ? [button(permanent(m) ? "Change the name…" : "Rename…", () => askModule("rename", m.id), `Rename ${m.title}…`),
      !permanent(m) && S.modules.length > 1 ? button("Join to another…", () => askModule("join", m.id), `Join ${m.title} to another module…`) : null,
      !permanent(m) && !count(m) && !things(m) ? button("Remove…", () => askModule("remove", m.id), `Remove ${m.title}…`) : null].filter(Boolean) : [])));
  const first = S.modules[0];
  $("#ed-content").replaceChildren(h("div", { class: "ed-settings" }, h("h1", {}, "Reorganise"),
    h("p", { class: "ed-sub" }, firstRelease() ? "There is no release yet, so everything can still change without leaving anything behind."
      : "What was in a release is permanent, because others may use it. The rest can still change."),
    h("section", { class: "ed-settings-group" }, h("h2", {}, "Terms"),
      first ? row("Move terms to another module", "Tick them in a list. Their classes go along, and every identifier stays the same.",
        button("Choose terms…", () => go(facetHash({ title: "All terms", filters: { kind: ["term"] } })))) : null,
      row("Change one term", "To change its identifier, merge it into another or delete it, open the term and choose More actions.")),
    h("section", { class: "ed-settings-group" }, h("h2", {}, "Modules"),
      local ? null : h("p", { class: "muted small" }, "Modules are in ontology.yaml, so they change on your own computer, in termloom edit or with ", h("code", {}, "termloom refactor"), "."), ...modules),
    h("section", { class: "ed-settings-group" }, h("h2", {}, "The whole vocabulary"),
      row("Web address of the identifiers", [h("code", {}, S.baseIri), firstRelease() ? "" : " It is permanent: others may use the identifiers."],
        ...(may && local && firstRelease() ? [button("Change…", askAddress)] : [])))));
}

const WORDS = {
  rename: { title: (t) => `Rename ${t}`, about: "The name is what people see. The identifier is its folder and the end of its web address. Everything that is named after it changes too." },
  join: { title: (t) => `Join ${t} to another module`, about: "All its terms, classes, groups, articles and questions go to the other module, and then it goes itself. Every term keeps its identifier." },
  remove: { title: (t) => `Remove ${t}`, about: "An empty module can go, with its description and guidance." },
};

/** Rename, join or remove a module: what it changes is shown first, and then done; the editor then loads again.
 * @param {"rename" | "join" | "remove"} action */
export function askModule(action, id) {
  if (isDirty()) return saveFirst();
  const m = moduleOf(id), words = WORDS[action];
  const name = h("input", { class: "ed-input", value: m.title });
  const ident = h("input", { class: "ed-input", value: m.id, spellcheck: false, autocapitalize: "off", disabled: permanent(m) });
  const into = h("select", { class: "ed-input" }, S.modules.filter((x) => x.id !== id).map((x) => h("option", { value: x.id }, x.title)));
  const inputs = { rename: [name, ident], join: [into], remove: [] }[action];
  const summary = h("div", { role: "status" });
  const look = h("button", { class: "ed-btn primary", type: "button" }, "See what changes");
  let seen = false;
  const again = () => { seen = false; look.disabled = false; look.textContent = "See what changes"; summary.replaceChildren(); };
  for (const el of inputs) el.addEventListener(el === into ? "change" : "input", again);
  look.addEventListener("click", async () => {
    const write = seen;
    busy(look, write ? "Changing…" : "Looking…");
    for (const el of inputs) el.disabled = true;
    try {
      const found = await B.modules({ action, module: id, to: action === "join" ? into.value : action === "rename" ? ident.value.trim() : "", title: action === "rename" ? name.value.trim() : "", write });
      if (write) {
        forget(sessionStorage, () => false); // what was done before names the old folders
        location.hash = "reorganise";
        return location.reload();
      }
      seen = true;
      look.textContent = `Change ${plural(found.files.length, "file")}`;
      const outside = found.files.filter((p) => !S.modules.some((x) => p.startsWith(x.path + "/")) && !p.startsWith(`vocab/${found.module}/`));
      summary.replaceChildren(h("ul", {},
        h("li", {}, `${plural(found.files.length, "file")} change${found.files.length === 1 ? "s" : ""}${outside.length ? `, also ${outside.slice(0, 6).join(", ")}${outside.length > 6 ? ` and ${outside.length - 6} more` : ""}` : ""}.`),
        action === "rename" ? null : h("li", {}, "There is no Undo for this. If you have changes that you want to keep apart, make a version of them first."),
        [...found.notes, ...found.elsewhere].map((x) => h("li", { class: "warning" }, x))));
    } catch (e) {
      summary.replaceChildren(h("ul", { class: "ed-problems" }, h("li", { class: "error" }, plainError(e))));
      look.textContent = "See what changes";
    }
    look.disabled = false;
    for (const el of inputs) el.disabled = el === ident && permanent(m);
  });
  const label = (text, el) => h("label", { class: "ed-label" }, text, el);
  dialog(h("h2", {}, words.title(moduleTitle(id))), h("p", {}, words.about),
    ...(action === "rename" ? [label("Name", name), label("Identifier", ident)] : action === "join" ? [label("To module", into)] : []),
    summary, h("div", { class: "ed-actions" }, look, closeButton()));
  if (action === "rename") name.select();
  if (action === "remove") look.click();
}
