// Settings: this person's choices, then the project's (ontology.yaml).

import { CHANGES_KEY, INSPECTOR_KEY, showingChanges } from "./inspectorview.js";
import { busy, closeButton, dialog, DOCS, plural } from "./parts.js";
import { compact, PICTURES_KEY, picturesOnRequest, setDensity, TIPS_KEY } from "./prefs.js";
import { SAVE_KEY, saveFirst, submitAfter } from "./saving.js";
import { B, isDirty, S } from "./state.js";
import { $, h, icon, plainError, toast } from "./ui.js";
import { forget } from "./undo.js";

// -- Settings: this person's choices, then the project's (ontology.yaml) --------------------------------

/** A setting's text from the settings reference: Markdown code and links as plain words (links lead into the
 * documentation, which "Every setting, explained" opens). */
function settingWords(text) {
  return String(text || "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").split(/(`[^`]+`)/).map((part) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? h("code", {}, part.slice(1, -1)) : part);
}

/** The project's settings in groups, by the first part of their names. */
const SETTING_GROUPS = [["", "General"], ["modules", "Modules"], ["github", "GitHub"], ["site", "Website"], ["articles", "Articles"],
  ["ontology", "Ontology"], ["individuals", "Ontology"], ["feedback", "Feedback"], ["review", "Reviews"], ["external", "Other vocabularies"],
  ["data", "Data sources"], ["editor", "Editor"], ["lookups", "Look up"], ["ai", "AI drafts"], ["readiness", "Readiness for data and AI"]];
function settingGroup(key) {
  const head = key.includes(".") ? key.split(".")[0].replace("[]", "") : "";
  return (SETTING_GROUPS.find(([k]) => k === head) || [head, "Other"])[1];
}

/** Settings: Commonly used first, then the rest of this person's choices (kept in this browser), then the
 * project's settings, which are a file in the repository (ontology.yaml): each with what it does and, on this
 * computer, its value; Open as YAML shows the file. A search box finds a setting by any of its words. */
export function renderSettings(query = "") {
  const choice = (name, about, options, now, set, { note = "", disabled = false } = {}) => {
    const buttons = options.map(([value, label]) => h("button", { type: "button", role: "radio", class: value === now ? "on" : "",
      "aria-checked": String(value === now), disabled, onclick: () => { set(value); renderSettings(search.value); } }, label));
    return { words: `${name} ${about} ${options.map((o) => o[1]).join(" ")}`, el: h("div", { class: "ed-setting" },
      h("div", { class: "ed-setting-text" }, h("h3", {}, name), h("p", { class: "muted small" }, about, note ? [" ", note] : "")),
      h("div", { class: "ed-tabs ed-choice", role: "radiogroup", "aria-label": name }, buttons)) };
  };
  const theme = window.termloomTheme && !window.termloomTheme.locked ? window.termloomTheme() : null;
  const common = [
    choice("Density", "Compact puts more rows on the screen in the tree, the table and the board; Read mode and forms stay as they are.",
      [["comfortable", "Comfortable"], ["compact", "Compact"]], compact() ? "compact" : "comfortable", (v) => setDensity(v === "compact")),
    choice("Connections picture", "Always shows the picture of what a term, class or property is connected to on its page; On request shows a Show the picture button instead. The lists under it stay.",
      [["always", "Always"], ["request", "On request"]], picturesOnRequest() ? "request" : "always", (v) => keep(PICTURES_KEY, v === "request", "request")),
    theme !== null ? choice("Theme", "Light or dark, or as your computer is set.", [["", "As the computer"], ["light", "Light"], ["dark", "Dark"]],
      theme, (v) => window.termloomTheme(v)) : null,
  ].filter(Boolean);
  let inspectorClosed = false;
  try { inspectorClosed = localStorage.getItem(INSPECTOR_KEY) === "closed"; } catch { /* private mode */ }
  const keep = (key, on, value) => { try { if (on) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* private mode */ } };
  const yours = [
    B && B.kind === "github" ? choice("After Save", "Save keeps a change in your changes; Save and submit then shows them to check and submit for review.",
      [["save", "Save"], ["submit", "Save and submit"]], submitAfter() ? "submit" : "save", (v) => keep(SAVE_KEY, v === "submit", "submit")) : null,
    choice("Show changes", "Marks what differs from the published version at each field of a term's form, with what it was.",
      [["off", "Off"], ["on", "On"]], showingChanges() ? "on" : "off", (v) => keep(CHANGES_KEY, v === "on", "on")),
    choice("Side panel", "Beside a term: its checks, feedback, proposals and history, and beside its form the page as you change it.", [["open", "Open"], ["closed", "Closed"]],
      inspectorClosed ? "closed" : "open", (v) => keep(INSPECTOR_KEY, v === "closed", "closed")),
    { words: "Tips shortcut again", el: h("div", { class: "ed-setting" },
      h("div", { class: "ed-setting-text" }, h("h3", {}, "Tips"), h("p", { class: "muted small" }, "After the third click on a button with a shortcut, a tip says the shortcut, once.")),
      h("button", { type: "button", class: "ed-btn", onclick: () => { keep(TIPS_KEY, false); toast("The tips will show again."); } }, "Show the tips again")) },
  ].filter(Boolean);
  const address = S.mode === "local" ? { words: "web address base iri namespace prefix identifiers change refactor", el: h("div", { class: "ed-setting" },
    h("div", { class: "ed-setting-text" }, h("h3", {}, "Web address of the identifiers"), h("p", { class: "muted small" },
      h("code", {}, S.baseIri), Array.isArray(S.released) && !S.released.length ? " It can still change, until the first release." : " It is permanent: others may use the identifiers.")),
    Array.isArray(S.released) && !S.released.length ? h("button", { type: "button", class: "ed-btn", onclick: askAddress }, "Change…") : null) } : null;
  const reorganise = { words: "reorganise refactor modules rename join remove move terms", el: h("div", { class: "ed-setting" },
    h("div", { class: "ed-setting-text" }, h("h3", {}, "Reorganise"), h("p", { class: "muted small" }, "Move terms to another module, and rename, join or remove modules.")),
    h("a", { class: "ed-btn", href: "#reorganise" }, "Open")) };
  const values = S.projectValues || null;
  const project = (S.settingsHelp || []).map(([key, fallback, about]) => {
    const set = values && values[key] !== undefined;
    return { group: settingGroup(key), words: `${key} ${about} ${set ? values[key] : ""}`, el: h("div", { class: "ed-setting ed-setting-project" },
      h("div", { class: "ed-setting-text" }, h("h3", {}, h("code", {}, key)), h("p", { class: "muted small" }, settingWords(about))),
      h("dl", { class: "ed-setting-value small" },
        values ? [h("dt", {}, "In this project"), h("dd", {}, set ? h("code", {}, values[key] || '""') : h("span", { class: "muted" }, "not set"))] : null,
        h("dt", {}, "If not set"), h("dd", {}, settingWords(fallback)))) };
  });
  const projectNote = [`In ${S.configFile}, in the repository: for everyone who works on the vocabulary. `,
    S.mode === "local" ? "Change them in the file; the editor reads it when it starts." : "Change them in a pull request."];

  const search = h("input", { type: "search", class: "ed-input ed-settings-search", placeholder: "Search settings", "aria-label": "Search settings", value: query });
  const body = h("div", { class: "ed-settings-body" });
  const draw = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (x) => words.every((w) => x.words.toLowerCase().includes(w));
    const section = (title, sub, rows) => {
      const shown = rows.filter(hit);
      return shown.length ? h("section", { class: "ed-settings-group" }, h("h2", {}, title), sub ? h("p", { class: "muted small" }, sub) : null, shown.map((x) => x.el)) : null;
    };
    const groups = [...new Set(project.map((x) => x.group))];
    const parts = [section("Commonly used", "", common), section("Your editor", "Kept in this browser, for you alone.", yours),
      section("The whole vocabulary", "For everyone who works on it.", [address, reorganise].filter(Boolean)),
      ...groups.map((g, i) => section(i === 0 ? `This project: ${g}` : g, i === 0 ? projectNote : "", project.filter((x) => x.group === g)))];
    body.replaceChildren(...(parts.some(Boolean) ? parts.filter(Boolean) : [h("p", { class: "muted" }, `No setting matches \u201c${search.value}\u201d.`)]));
  };
  search.addEventListener("input", () => { draw(); history.replaceState(null, "", "#settings" + (search.value ? "=" + encodeURIComponent(search.value) : "")); });
  $("#ed-content").replaceChildren(h("div", { class: "ed-settings" },
    h("div", { class: "ed-settings-head" }, h("h1", {}, "Settings"),
      h("button", { type: "button", class: "ed-btn", onclick: showConfigYaml }, "Open as YAML")),
    h("p", { class: "ed-sub" }, "Your own choices first, then the project's. ", h("a", { href: DOCS + "reference/settings/", target: "_blank", rel: "noopener" }, "Every setting, explained")),
    search, body));
  draw();
  search.focus();
}

/** Another web address for the whole vocabulary, in every file (changes/address.py): what it changes is shown first. Before the first
 * release only, and on your own computer, as it also changes ontology.yaml. */
export function askAddress() {
  if (isDirty()) return saveFirst();
  const input = h("input", { class: "ed-input", type: "url", value: S.baseIri, spellcheck: false });
  const prefix = h("input", { class: "ed-input", value: S.prefix, spellcheck: false });
  const summary = h("div", { role: "status" });
  const look = h("button", { class: "ed-btn primary", type: "button" }, "See what changes");
  let seen = false;
  const again = () => { seen = false; look.disabled = false; look.textContent = "See what changes"; summary.replaceChildren(); };
  for (const el of [input, prefix]) el.addEventListener("input", again);
  look.addEventListener("click", async () => {
    const write = seen;
    busy(look, write ? "Changing…" : "Looking…");
    input.disabled = prefix.disabled = true;
    try {
      const found = await B.address(input.value.trim(), prefix.value.trim(), write);
      if (write) {
        forget(sessionStorage, () => false); // what was done before names the old address
        location.hash = "settings=address";
        return location.reload();
      }
      seen = true;
      look.textContent = `Change ${plural(found.files.length, "file")}`;
      const outside = found.files.filter((p) => !S.modules.some((m) => p.startsWith(m.path + "/")));
      summary.replaceChildren(h("ul", {},
        h("li", {}, `${plural(found.files.length, "file")} change: ${found.files.length - outside.length} in the modules, and ${outside.slice(0, 6).join(", ")}${outside.length > 6 ? ` and ${outside.length - 6} more` : ""}.`),
        h("li", {}, "Nothing stays at the old address: no release has it."),
        found.elsewhere.map((x) => h("li", { class: "warning" }, x.replace(/`/g, "")))));
      look.disabled = false;
    } catch (e) {
      summary.replaceChildren(h("ul", { class: "ed-problems" }, h("li", { class: "error" }, plainError(e))));
      look.textContent = "See what changes";
      look.disabled = false;
    }
    input.disabled = prefix.disabled = false;
  });
  dialog(h("h2", {}, "Change the web address"),
    h("p", {}, "Every identifier starts with this address. The first release makes it permanent, so choose one that your organization will keep."),
    h("label", { class: "ed-label" }, "Address, ending with / or #", input),
    h("label", { class: "ed-label" }, "Short name in the files, such as acme in acme:pallet", prefix),
    summary, h("div", { class: "ed-actions" }, look, closeButton()));
  input.select();
}

/** The project's settings file as it is (ontology.yaml), with where to change it. */
async function showConfigYaml() {
  const path = S.configFile;
  const where = S.github ? `${S.github.webUrl}/${S.github.repo}/edit/${S.github.branch}/${S.github.path ? S.github.path + "/" : ""}${path}` : "";
  let text = S.configText ?? null; // on this computer: in settings.json; on GitHub: read from the repository
  if (text === null && B && B.kind === "github") {
    try { const f = await B.read(path); text = f ? f.text : null; } catch { /* not readable: say where it is */ }
  }
  const dlg = dialog(
    h("h2", {}, path),
    text !== null ? h("pre", { class: "ed-yaml" }, h("code", {}, text))
      : h("p", {}, B ? "The file could not be read." : "Sign in to read the file here, or open it on GitHub."),
    h("p", { class: "muted small" }, S.mode === "local" ? "In the project's folder. Change it in your text editor; the editor reads it when it starts (termloom edit)."
      : "A change to it goes through a pull request, like any other change to the vocabulary."),
    h("div", { class: "ed-actions" },
      where && S.mode !== "local" ? h("a", { class: "ed-btn", href: where, target: "_blank", rel: "noopener" }, "Edit on GitHub", icon("external-link", { end: true })) : null,
      closeButton("Close")));
  dlg.classList.add("ed-yaml-dialog");
  dlg.addEventListener("close", () => dlg.classList.remove("ed-yaml-dialog"), { once: true });
}
