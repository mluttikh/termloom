// A module's page: how far it is, its guidance and groups, the row of views above it; and making a new module.

import { blobSha, moduleRequest } from "./backends.js";
import { askReplace } from "./bulkview.js";
import { projectChecks, reportChecks } from "./checking.js";
import { slugify } from "./model.js";
import { facetHash, go, mayChange, renderTree } from "./nav.js";
import { busy, cantCheck, moreMenu } from "./parts.js";
import { patternSection } from "./patternsview.js";
import { refreshChanges, saveFirst } from "./saving.js";
import { columnHelp, exportSheet } from "./sheet.js";
import { B, canWrite, hasOntology, isDirty, lastHash, moduleOf, moduleTitle, O, patterns, S, setState, side,
  STAGE_ORDER, V } from "./state.js";
import { download, sheetSection } from "./tableview.js";
import { quickAdd } from "./termview.js";
import { $, failed, h, plainError, toast } from "./ui.js";
import { injection, length, LIMITS } from "./usage.js";
import { toCsv, writeXlsx } from "./workbook.js";
import { renderInbox } from "./workspaceview.js";

/** What a module still needs for its next stage: readiness `r` ({next, nextLabel, ready, checks}). `live`:
 * worked out in the editor from the files as they are now (else: as of the published version). */
function readinessSection(m, r, live) {
  if (!r || !r.next) return null;
  const stages = S.stages || {};
  const keys = STAGE_ORDER.filter((k) => k in stages);
  const groups = [];
  for (const k of keys) {
    const when = k === m.stage ? "this stage" : k === r.next ? "next stage" : "still open";
    const checks = r.checks.filter((c) => c.stage === k && (when !== "still open" || !c.ok));
    if (checks.length) groups.push(h("h3", {}, stages[k], " ", h("span", { class: "muted small" }, when)),
      h("ul", { class: "checks" }, checks.map((c) => h("li", { class: c.ok ? "ok" : c.advice ? "advice" : "todo" },
        h("span", { class: "mark", "aria-hidden": "true" }, c.ok ? "✓" : c.advice ? "·" : "✗"), c.text,
        c.detail ? h("span", { class: "muted small" }, ` (${c.detail})`) : null,
        !c.ok && c.items.length ? h("span", { class: "muted small" }, ` · ${c.items.join(", ")}`) : null))));
  }
  const todo = r.checks.filter((c) => !c.ok && !c.advice).length;
  return h("section", { class: "ed-section" },
    h("h2", {}, r.ready ? `Ready to become a ${r.nextLabel.toLowerCase()}` : `Before it can become a ${r.nextLabel.toLowerCase()}: ${todo} to do`),
    ...groups,
    h("p", { class: "small muted" }, r.ready ? "A maintainer moves the module up by changing its stage in ontology.yaml."
      : live ? "These checks are of the files as they are now, with your changes." : "These checks are as of the published version."));
}

/** A module's readiness for data and AI: its score, and per check how many miss it, each a link to Find
 * and filter showing them. */
function aiReadinessSection(id, ai) {
  const m = ai.modules[id];
  if (!m || !m.total) return h("p", { class: "muted small" }, "Nothing to check for data and AI yet.");
  const pct = (x) => (x === null ? "–" : `${Math.round(x * 100)}%`);
  const link = (key, n, words) => h("a", { href: "#" + facetHash({ title: `${moduleTitle(id)}: ${words}`, filters: { module: [id], ready: key ? [key] : ai.checks.filter((c) => !c.module).map((c) => c.key) } }) }, String(n));
  const notReady = m.total - m.ready;
  return h("section", { class: "ed-section" },
    h("h2", {}, `Ready for data and AI: ${pct(m.score)}`),
    h("p", {}, `${m.ready} of ${m.total} terms, classes and properties pass every check`,
      ...(notReady ? [" (", link("", notReady, "missing details for data and AI"), " don't)."] : ["."])),
    h("ul", { class: "checks" }, ai.checks.map((c) => {
      const n = m.gaps[c.key];
      return h("li", { class: n ? "todo" : "ok" }, h("span", { class: "mark", "aria-hidden": "true" }, n ? "✗" : "✓"), c.text,
        n ? h("span", { class: "muted small" }, " · ", ...(c.module ? [m.items[c.key].join("; ")] : [link(c.key, n, c.gap), ` ${c.gap}`])) : null);
    })),
    h("p", { class: "small muted" }, "The checks and the minimum score are set in ontology.yaml (readiness.ai). termloom readiness --ai shows the same."));
}

/** A module's page: its stage, what the editor offers at that stage, and what it needs for the next one. */
/** The head of every view of a module (its overview, table, board and map): its name, a line under it, the
 * views to switch between (just above what they show), + New term and More actions with the rest of what
 * can be done to the module. One place for each, so the sidebar and the pages need no rows of buttons. */
const MODULE_VIEWS = [["module", "Overview"], ["table", "Table"], ["board", "Board"], ["map", "Map"]];
export function moduleHead(id, view, sub = null) {
  const m = moduleOf(id);
  const href = (k) => `#${k}=${encodeURIComponent(id)}${k === "map" && side === "ontology" ? "&classes" : ""}`;
  return h("header", { class: "ed-mod-head" },
    h("h1", {}, m.title || id),
    sub ? h("p", { class: "ed-sub" }, sub) : null,
    h("div", { class: "ed-mod-bar" },
      h("nav", { class: "ed-viewswitch", "aria-label": `Views of ${m.title || id}` }, MODULE_VIEWS.map(([k, label]) =>
        h("a", { href: href(k), class: k === view ? "on" : null, "aria-current": k === view ? "page" : null }, label))),
      h("span", { class: "ed-spacer" }),
      canWrite ? h("button", { class: "ed-btn primary", type: "button", onclick: () => quickAdd({ module: id }) }, "+ New term") : null,
      moreMenu(moduleActions(id))));
}

/** What can be done to a module besides adding a term: More actions in its head (and the palette has them too). */
function moduleActions(id) {
  const importSheet = () => {
    const pick = () => $("#ed-content .ed-sheet input[type=file]")?.click();
    if (lastHash === `module=${id}`) pick(); else { go(`module=${id}`); setTimeout(pick, 50); }
  };
  return [
    canWrite ? { label: "New group of terms", run: () => go(`newgroup=${id}`) } : null,
    { label: "Match with other vocabularies", run: () => go(`mapping=${id}`) },
    canWrite ? { label: "Find and replace…", run: () => askReplace(id) } : null,
    { label: "Download for Excel", run: () => download(`${id}.xlsx`, writeXlsx(exportSheet(V, [id]), columnHelp(S)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") },
    { label: "Download as CSV", run: () => download(`${id}.csv`, toCsv(exportSheet(V, [id])), "text/csv;charset=utf-8") },
    canWrite ? { label: "Import a spreadsheet…", run: importSheet } : null,
    ...(canWrite ? [...patterns.values()].filter((x) => x.pattern && (x.pattern.creates === "term" || hasOntology(id)))
      .map(({ pattern: pt }) => ({ label: `New from a pattern: ${pt.title}`, run: () => go(`pattern=${encodeURIComponent(pt.id)}&in=${id}`) })) : []),
  ];
}

export function renderModule(id) {
  const m = moduleOf(id);
  if (!m.id) return renderInbox();
  renderTree();
  const stages = S.stages || {};
  const keys = STAGE_ORDER.filter((k) => k in stages);
  const at = keys.indexOf(m.stage);
  const offers = {
    vocabulary: "names, other names, definitions, examples and statuses",
    metadata: "names, other names, definitions, examples and statuses",
    taxonomy: "everything of a vocabulary, plus broader and narrower terms",
    thesaurus: "everything of a taxonomy, plus related terms, search-only names and links to other vocabularies",
    ontology: "everything of a thesaurus, plus classes and properties (the Ontology tab)",
    "knowledge-graph": "everything of an ontology",
  };
  const n = [...V.terms.values()].filter((t) => t.module === id).length;
  const parts = [
    moduleHead(id, "module", [`${n} terms${O.classes(id).length ? `, ${O.classes(id).length} classes` : ""}${m.steward ? ` · steward ${m.steward}` : ""} · `,
      h("a", { href: `${S.siteUrl || "../"}m/${encodeURIComponent(id)}/progress.html`, target: "_blank", rel: "noopener" }, "How far it is, on the website")]),
    h("ol", { class: "ladder", "aria-label": `Stage: ${m.stageLabel || m.stage}` }, keys.map((k, i) =>
      h("li", { class: i < at ? "done" : i === at ? "current" : null }, stages[k]))),
    h("p", {}, `This module is a `, h("strong", {}, (m.stageLabel || m.stage || "").toLowerCase()), `. The forms offer ${offers[m.stage] || offers.ontology}; fields of later stages appear when a term already uses them.`),
  ];
  if (m.readiness) parts.push(readinessSection(m, m.readiness, false) || "");
  else if (at < keys.length - 1) {
    // Worked out here, with the checks engine, for the files as they are now.
    const box = h("section", { class: "ed-section", "aria-busy": "true" }, h("p", { class: "muted" }, "Checking what it needs for the next stage…"));
    parts.push(box);
    const here = lastHash;
    (async () => {
      if (!questionsLoaded && B && B.questions) {
        try { setState({ questionResults: await B.questions() }); setState({ checksRun: null }); } catch { /* without the questions' results */ }
        questionsLoaded = true;
      }
      const result = await projectChecks();
      if (lastHash !== here || !box.isConnected) return;
      const raw = result && result.readiness[id];
      const r = raw && raw.next ? { ...raw, nextLabel: stages[raw.next] || raw.next, ready: raw.checks.every((c) => c.ok || c.advice) } : null;
      box.replaceWith(r ? readinessSection(m, r, true) : cantCheck("What it needs for the next stage", "termloom status"));
    })();
  }
  // Ready for data and AI (aiready.js): worked out with the checks engine, for the files as they are now.
  const aiBox = h("section", { class: "ed-section", "aria-busy": "true" }, h("p", { class: "muted small" }, "Checking whether it is ready for data and AI…"));
  parts.push(aiBox);
  const hereAi = lastHash;
  projectChecks().then((result) => {
    if (lastHash !== hereAi || !aiBox.isConnected) return;
    aiBox.replaceWith(result && result.ai ? aiReadinessSection(id, result.ai) : cantCheck("Readiness for data and AI", "termloom readiness --ai"));
  });
  parts.push(sheetSection(id), patternSection(id));
  parts.splice(3, 0, guidanceSection(id));
  const groups = groupsSection(id);
  if (groups) parts.splice(4, 0, groups);
  $("#ed-content").replaceChildren(h("div", { class: "ed-welcome" }, ...parts));
}

/** The module's groups of terms (groups.js): each with how many members, and whether in order. */
function groupsSection(id) {
  const mine = V.groupList(id);
  if (!mine.length) return null;
  return h("section", { class: "ed-section" }, h("h2", {}, "Groups of terms"),
    canWrite ? h("p", { class: "ed-hint" }, "Terms picked for a purpose, from any level or module. ", h("a", { href: `#newgroup=${encodeURIComponent(id)}` }, "New group")) : null,
    h("ul", {}, mine.map((x) => h("li", {}, h("a", { href: `#group=${encodeURIComponent(x.id)}` }, x.labels[S.defaultLanguage] || Object.values(x.labels)[0] || x.id),
      h("span", { class: "muted small" }, ` ${x.members.length} term${x.members.length === 1 ? "" : "s"}${x.ordered ? ", in order" : ""}`)))));
}

/** A module's guidance (cmns-av:usageNote on its scheme): what holds across its terms, for people and AI
 * assistants, under four headings. Changing it is a major change: the module's steward approves it. */
const GUIDANCE_TEMPLATE = "## Covers\nWhat the module is about, what it isn't, and where to look instead.\n\n## Defaults\n- \n\n## Ask first\n- If someone asks about … without saying which, ask whether they mean … or ….\n\n## Common mistakes\n- ";
function guidanceSection(id) {
  const lang = S.defaultLanguage;
  const before = V.guidance(id, lang);
  const count = h("span", { class: "ed-usage-count" });
  const status = h("span", { class: "ed-status" });
  const area = h("textarea", { class: "ed-input", rows: 12, disabled: !canWrite, lang, name: "guidance", "aria-label": "Guidance for this module",
    oninput: () => update() }, before);
  const save = h("button", { class: "ed-btn primary", type: "button", disabled: true, onclick: async () => {
    save.disabled = true; status.textContent = "Saving…";
    const change = V.guidanceChange(id, lang, area.value);
    try {
      await B.commit([{ ...change, sha: V.files.has(change.path) ? await blobSha(V.files.get(change.path).text) : null }], `Change the guidance of ${moduleOf(id).title}`);
      V.setFile(change.path, change.text);
      await refreshChanges();
      toast(`Saved the guidance of ${moduleOf(id).title}.`);
      reportChecks([change.path]);
      renderModule(id);
    } catch (e) { status.textContent = ""; save.disabled = false; failed("Could not save", e); }
  } }, "Save guidance");
  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  function update() {
    const text = area.value.trim();
    const n = length(text);
    count.textContent = `${n} / ${LIMITS.aiText}`;
    count.className = `ed-usage-count ${n > LIMITS.aiText ? "over" : n > LIMITS.guidance ? "long" : ""}`;
    const why = text && injection(text);
    problems.replaceChildren(...(why ? [h("li", { class: "error" }, `This reads like an instruction to an AI assistant (${why}). Write about the business.`)] : []));
    save.disabled = !canWrite || text === before.trim() || !!why;
  }
  update();
  return h("section", { class: "ed-section" }, h("h2", {}, "Guidance for this module"),
    h("p", { class: "ed-hint" }, "What holds across its terms: what it covers, defaults, what to ask first, common mistakes. AI assistants read it before the terms; a term's usage rule comes first where the two differ. About 1,500 characters. A change is approved by the module's steward."),
    area, h("div", { class: "ed-usage-meta" }, count),
    problems,
    canWrite ? h("div", { class: "ed-actions" }, save,
      before ? null : h("button", { class: "ed-btn", type: "button", onclick: () => { area.value = GUIDANCE_TEMPLATE; update(); area.focus(); } }, "Start with the headings"), status) : null);
}
let questionsLoaded = false;

/**
 * New module… (the last card under Modules in the Workspace, and the palette). A module is the project's
 * structure, which its maintainers look after (ontology.yaml): on this computer the editor makes it as
 * `termloom add-module` does (editing.py add_module); on the published editor, whose modules come from the
 * build, it opens a request to the maintainers as a GitHub issue, with the command to run (backends.js
 * moduleRequest).
 */
export function newModuleDialog() {
  const local = S.mode === "local";
  if (local && !mayChange()) return;
  if (local && isDirty()) return saveFirst(); // the editor reloads with the new module
  const panel = document.getElementById("ed-panel") || document.body.appendChild(h("dialog", { id: "ed-panel", class: "ed-panel", "aria-labelledby": "ed-panel-title" }));
  const m = { title: "", id: "", description: "", stage: "vocabulary", steward: B && B.login ? `@${B.login}` : "" };
  let idTouched = false, attempted = false;
  const idIn = h("input", { class: "ed-input", name: "id", autocomplete: "off", spellcheck: "false",
    oninput: (e) => { m.id = e.target.value.trim(); idTouched = true; update(); } });
  const nameIn = h("input", { class: "ed-input", name: "title", autocomplete: "off",
    oninput: (e) => { m.title = e.target.value; if (!idTouched) { m.id = m.title.trim() ? slugify(m.title) : ""; idIn.value = m.id; } update(); } });
  const address = h("span", { class: "ed-hint" });
  const descIn = h("textarea", { class: "ed-input", name: "description", rows: 2, oninput: (e) => { m.description = e.target.value.trim(); } });
  const stageIn = h("select", { class: "ed-input", name: "stage", onchange: (e) => { m.stage = e.target.value; update(); } },
    Object.entries(S.stages || {}).map(([k, label]) => h("option", { value: k }, label)));
  stageIn.value = m.stage;
  const stageHelp = h("span", { class: "ed-hint" });
  const stewardIn = h("input", { class: "ed-input", name: "steward", autocomplete: "off", spellcheck: "false", placeholder: "@github-name or @organization/team",
    value: m.steward, oninput: (e) => { m.steward = e.target.value.trim(); update(); } });
  const notes = h("ul", { class: "ed-problems", "aria-live": "polite" });
  const field = (label, hint, control, after = null) => h("label", { class: "ed-field" }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control, after);
  const problems = () => [
    !m.title.trim() && "Give the module a name.",
    !m.id ? "Give the module an identifier."
      : !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(m.id) ? `"${m.id}" can't be an identifier: use letters, digits and hyphens, starting with a letter or digit.`
      : S.modules.some((x) => x.id === m.id) ? `There is already a module "${m.id}".`
      : V.terms.has(S.baseIri + m.id) ? `There is already a term "${m.id}": the module's web address would be the same as its. Choose another identifier.` : "",
    m.steward && !/^@?[A-Za-z0-9][A-Za-z0-9-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)?$/.test(m.steward) && "The steward is a GitHub user (@name) or team (@organization/team).",
  ].filter(Boolean);
  function update() {
    address.textContent = `Its web address will be ${S.baseIri}${m.id || "…"}, and its folder vocab/${m.id || "…"}. Hard to change later.`;
    stageHelp.textContent = (S.stageHelp || {})[m.stage] ? `At this stage ${S.stageHelp[m.stage]}.` : "";
    const list = problems().filter((x) => attempted || m.id || !/^Give/.test(x));
    notes.replaceChildren(...list.map((x) => h("li", { class: "error" }, x)));
    return list;
  }
  const make = h("button", { class: "ed-btn primary", type: "submit" }, local ? "Make module" : "Open the request on GitHub");
  async function submit() {
    attempted = true;
    if (update().length) { (m.title.trim() ? idIn : nameIn).focus(); return; }
    const answers = { ...m, title: m.title.trim(), steward: m.steward && !m.steward.startsWith("@") ? `@${m.steward}` : m.steward };
    if (!local) {
      window.open(moduleRequest(S, answers).url, "_blank", "noopener");
      panel.replaceChildren(h("div", { class: "ed-form-done" },
        h("h2", { id: "ed-panel-title" }, "Your request is on GitHub"),
        h("p", {}, "It opened in a new tab: submit it there. A maintainer makes the module, and it shows here once the website is built again."),
        h("div", { class: "ed-actions" }, h("button", { class: "ed-btn", type: "button", onclick: () => panel.close() }, "Close"))));
      return;
    }
    busy(make, "Making…");
    try {
      const made = await B.addModule(answers);
      panel.close();
      location.hash = `module=${encodeURIComponent(made.id)}`;
      location.reload(); // the settings and the files, with the new module
    } catch (e) {
      make.disabled = false; make.textContent = "Make module";
      notes.replaceChildren(h("li", { class: "error" }, e.status === 400 && e.github ? e.github : plainError(e)));
    }
  }
  panel.replaceChildren(h("form", { method: "dialog", onsubmit: (e) => { e.preventDefault(); submit(); } },
    h("h2", { id: "ed-panel-title" }, local ? "Add a module" : "Ask for a new module"),
    h("p", { class: "ed-hint" }, local
      ? "A module is an area of the vocabulary, with its own folder and steward. It is added to ontology.yaml, as termloom add-module does."
      : "Modules are set up by the vocabulary's maintainers. Fill this in, and send it to them as a GitHub issue."),
    field("Name", "As people in the domain call this area.", nameIn),
    field("Identifier", "", idIn, address),
    field("What it covers", "One sentence, shown on the module's page.", descIn),
    field("Stage", "", stageIn, stageHelp),
    field("Steward", "Looks after it, and reviews changes to it.", stewardIn),
    notes,
    h("div", { class: "ed-actions" }, make, h("button", { class: "ed-btn link", type: "button", onclick: () => panel.close() }, "Cancel"))));
  update();
  panel.showModal();
  nameIn.focus();
}
