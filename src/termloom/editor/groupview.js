// The form of a group of terms (skos:Collection), and deleting one.

import { blobSha, ConflictError } from "./backends.js";
import { reportChecks } from "./checking.js";
import { slugify } from "./model.js";
import { go, renderTree } from "./nav.js";
import { closeButton, dialog } from "./parts.js";
import { nothingToSave, refreshChanges } from "./saving.js";
import { B, canWrite, langName, moduleTitle, S, setState, V } from "./state.js";
import { compareStrings } from "./turtle.js";
import { $, failed, h, icon, toast } from "./ui.js";
import { picker, SOURCES } from "./widgets.js";

/** The group form (groups.js, model.js groupForm): its name and definition in each language, its members and
 * whether their order counts. An ordered group's members are moved by dragging, with Alt+↑/↓, or with the arrow
 * buttons. Saving writes the group's own file, <module>/_groups/<id>.ttl. */
export function renderGroupForm(v, moduleId = null, members = []) {
  renderTree();
  const form = V.groupForm(v, moduleId);
  if (!v) form.members = members.filter((m) => V.terms.has(m) || V.groups.has(m));
  const lang = S.defaultLanguage;
  const others = S.languages.filter((l) => l !== lang);
  const original = JSON.stringify(form);
  let idTouched = false;
  const status = h("span", { class: "ed-status", role: "status" });
  const state = { group: true, form, dirty: !v && form.members.length > 0, readOnly: !canWrite, saveBtn: null, statusEl: status };
  state.subject = () => (form.isNew ? "the new group" : `the group "${V.groupName(form.iri)}"`);
  state.save = () => saveGroup();
  setState({ editor: state });
  const name = () => (form.labels[lang] || "").trim() || (form.isNew ? "New group" : form.id);
  const heading = h("h1", {}, form.isNew ? `New group in ${moduleTitle(form.module)}` : name());
  const problems = h("ul", { class: "ed-problems", "aria-live": "polite" });
  let attempted = false;
  const changed = () => {
    state.dirty = form.isNew || JSON.stringify(form) !== original;
    status.textContent = state.dirty ? "Unsaved changes" : "";
    if (!form.isNew) heading.textContent = name();
    showProblems();
  };
  const showProblems = () => {
    const found = V.checkGroup(form).filter((p) => attempted || p.level === "warning" || !form.isNew || (p.field !== "id" && p.field !== "label"));
    problems.replaceChildren(...found.map((p) => h("li", { class: p.level }, p.message)));
  };
  const text = (key, l, { long = false } = {}) => h(long ? "textarea" : "input", { class: "ed-input", lang: l || null, rows: long ? 3 : null, disabled: state.readOnly,
    value: long ? null : form[key][l] || "", name: `${key}-${l}`, oninput: (e) => {
      form[key][l] = e.target.value;
      if (form.isNew && key === "labels" && l === lang && !idTouched) { form.id = slugify(e.target.value); idBox.value = form.id; }
      changed();
    } }, long ? form[key][l] || "" : null);
  const field = (label, hint, control) => h("label", { class: "ed-field" }, h("span", {}, label), hint ? h("span", { class: "ed-hint" }, hint) : null, control);
  const idBox = h("input", { class: "ed-input", name: "id", value: form.id, disabled: state.readOnly, spellcheck: "false",
    oninput: (e) => { idTouched = true; form.id = e.target.value.trim(); changed(); } });

  // The members: a list, numbered when their order counts.
  const list = h("ol", { class: "ed-group-members", "aria-label": "Members" });
  const move = (i, by) => {
    const j = i + by;
    if (j < 0 || j >= form.members.length) return;
    [form.members[i], form.members[j]] = [form.members[j], form.members[i]];
    drawMembers(j);
    changed();
  };
  let dragged = -1;
  const drawMembers = (focus = -1) => {
    list.classList.toggle("ordered", form.ordered);
    list.replaceChildren(...form.members.map((m, i) => {
      const isGroup = V.groups.has(m);
      const label = isGroup ? V.groupName(m) : V.label(m);
      const where = isGroup ? "a group" : moduleTitle(V.terms.get(m)?.module) || "not in the vocabulary";
      const row = h("li", { class: "ed-member", tabindex: form.ordered && !state.readOnly ? "0" : null, draggable: form.ordered && !state.readOnly ? "true" : null,
        "aria-label": form.ordered ? `${i + 1}. ${label}` : null,
        ondragstart: (e) => { dragged = i; e.dataTransfer.effectAllowed = "move"; row.classList.add("dragging"); },
        ondragend: () => row.classList.remove("dragging"),
        ondragover: (e) => { if (dragged >= 0) e.preventDefault(); },
        ondrop: (e) => { e.preventDefault(); if (dragged < 0 || dragged === i) return; const [x] = form.members.splice(dragged, 1); form.members.splice(i, 0, x); dragged = -1; drawMembers(i); changed(); },
        onkeydown: (e) => { if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); move(i, e.key === "ArrowUp" ? -1 : 1); } } },
        form.ordered ? h("span", { class: "ed-member-step", "aria-hidden": "true" }, String(i + 1)) : null,
        h("a", { href: isGroup ? `#group=${encodeURIComponent(V.groups.get(m).id)}` : V.terms.has(m) ? `#term=${encodeURIComponent(V.terms.get(m).id)}` : null }, label),
        h("span", { class: "muted small" }, where),
        state.readOnly ? null : h("span", { class: "ed-member-actions" },
          form.ordered ? h("button", { type: "button", class: "ed-btn link", "aria-label": `Move ${label} up`, disabled: i === 0, onclick: () => move(i, -1) }, "↑") : null,
          form.ordered ? h("button", { type: "button", class: "ed-btn link", "aria-label": `Move ${label} down`, disabled: i === form.members.length - 1, onclick: () => move(i, 1) }, "↓") : null,
          h("button", { type: "button", class: "ed-btn link", "aria-label": `Take ${label} out of the group`, onclick: () => { form.members.splice(i, 1); drawMembers(); changed(); } }, "×")));
      return row;
    }));
    if (!form.members.length) list.replaceChildren(h("li", { class: "muted small" }, "No members yet. Add terms below."));
    if (focus >= 0) list.children[focus]?.focus();
  };
  const adder = { add: [] };
  const addBox = picker(adder, "add", { ro: state.readOnly, source: SOURCES.member, self: form.iri || S.baseIri + form.id, onchange: () => {
    for (const m of adder.add) if (!form.members.includes(m)) form.members.push(m);
    adder.add = [];
    addBox.redraw();
    drawMembers();
    changed();
  } });
  const sortBtn = h("button", { type: "button", class: "ed-btn small", hidden: !form.ordered, onclick: () => {
    form.members.sort((a, b) => compareStrings(V.groups.has(a) ? V.groupName(a) : V.label(a), V.groups.has(b) ? V.groupName(b) : V.label(b)));
    drawMembers(); changed();
  } }, "Sort A to Z");
  const orderSwitch = h("label", { class: "ed-check" }, h("input", { type: "checkbox", checked: form.ordered, disabled: state.readOnly, onchange: (e) => {
    form.ordered = e.target.checked; sortBtn.hidden = !form.ordered; drawMembers(); changed();
  } }), " Keep in this order", h("span", { class: "ed-hint" }, "For steps, stages or a list a system shows in a fixed order. Pages then number the members."));
  drawMembers();

  const saveBtn = h("button", { class: "ed-btn primary", type: "submit" }, form.isNew ? "Add group" : "Save");
  state.saveBtn = saveBtn;
  async function saveGroup() {
    attempted = true;
    const found = V.checkGroup(form);
    showProblems();
    if (found.some((p) => p.level === "error")) { problems.scrollIntoView({ block: "center" }); return; }
    if (!state.dirty) return nothingToSave();
    const changes = V.groupChanges(form);
    if (!form.isNew && changes[0].text === V.files.get(form.path).text) { state.dirty = false; changed(); return nothingToSave(); }
    for (const c of changes) c.sha = V.files.has(c.path) ? await blobSha(V.files.get(c.path).text) : null;
    const title = name();
    const was = form.isNew ? null : V.groups.get(form.iri);
    const added = was ? form.members.filter((m) => !was.members.includes(m)).length : 0;
    const removed = was ? was.members.filter((m) => !form.members.includes(m)).length : 0;
    const what = was ? [added ? `add ${added} member${added === 1 ? "" : "s"}` : "", removed ? `take out ${removed}` : "",
      !added && !removed && JSON.stringify(was.members) !== JSON.stringify(form.members) ? "change the order" : ""].filter(Boolean).join(", ") : "";
    const message = form.isNew ? `Add group "${title}"` : `Change group "${title}"${what ? `: ${what}` : ""}`;
    saveBtn.disabled = true;
    status.textContent = "Saving…";
    try {
      if (form.isNew && B.kind === "local" && await B.read(changes[0].path)) throw new ConflictError(`A file ${changes[0].path} already exists.`);
      await B.commit(changes, message);
      for (const c of changes) V.setFile(c.path, c.text);
      state.dirty = false;
      await refreshChanges();
      toast(form.isNew ? `Added the group "${title}".` : `Saved "${title}".`);
      reportChecks(changes.map((c) => c.path));
      go(`group=${encodeURIComponent(form.id)}&read`);
    } catch (e) {
      saveBtn.disabled = false;
      status.textContent = "";
      failed("Could not save", e);
    }
  }

  $("#ed-content").replaceChildren(h("form", { class: "ed-form ed-group-form", onsubmit: (e) => { e.preventDefault(); saveGroup(); } },
    h("p", { class: "kind" }, icon("layers"), "Group of terms"),
    heading,
    h("p", { class: "ed-hint" }, "Terms picked from any level, or any module, for a purpose: the choices a system offers, the steps of a process. Being in a group changes nothing about what a term means."),
    h("section", { class: "ed-section" }, h("h2", {}, "Name and definition"),
      field("Name", "What the group is, as people say it, such as Load carriers.", text("labels", lang)),
      form.isNew ? field("Identifier", `Part of its address, ${S.baseIri}…; it can't be changed later.`, idBox) : null,
      field("Definition", "What its members have in common, or what the group is for.", text("definitions", lang, { long: true }))),
    h("section", { class: "ed-section" }, h("h2", {}, "Members"),
      orderSwitch,
      list,
      h("div", { class: "ed-field" }, h("span", {}, "Add a member"), h("span", { class: "ed-hint" }, "A term, or another group."), addBox),
      form.ordered || !state.readOnly ? h("div", { class: "ed-actions-inline" }, sortBtn,
        h("span", { class: "muted small", hidden: !form.ordered }, "Drag a member, or select it and press Alt+↑ or Alt+↓, to move it.")) : null),
    others.length ? h("section", { class: "ed-section" }, h("h2", {}, "Other languages"),
      others.map((l) => h("div", { class: "ed-lang" }, h("h3", {}, langName(l)),
        field("Name", "", text("labels", l)), field("Definition", "", text("definitions", l, { long: true }))))) : null,
    problems,
    state.readOnly ? h("p", { class: "muted" }, "You can't change this group here.")
      : h("div", { class: "ed-actions" }, saveBtn,
        h("button", { class: "ed-btn", type: "button", onclick: () => { state.dirty = false; go(form.isNew ? `module=${encodeURIComponent(form.module)}` : `group=${encodeURIComponent(form.id)}&read`); } }, "Cancel"),
        status,
        form.isNew ? null : h("button", { class: "ed-btn link danger", type: "button", onclick: () => askDeleteGroup(form.iri) }, "Delete group…"))));
  showProblems();
  if (form.isNew) $(".ed-group-form input[name=labels-" + lang + "]")?.focus();
}

/** Delete group `v`, after asking: its file goes. Taking a group away is a major change: a system that offers it
 * loses its list. */
export function askDeleteGroup(v) {
  const x = V.groups.get(v);
  const title = V.groupName(v);
  const del = h("button", { class: "ed-btn primary danger", type: "button", onclick: async () => {
    del.disabled = true;
    try {
      const changes = V.groupDeletion(v);
      for (const c of changes) c.sha = await blobSha(V.files.get(c.path).text);
      await B.commit(changes, `Delete group "${title}"`);
      for (const c of changes) V.setFile(c.path, c.text);
      $("#ed-dialog").close();
      setState({ editor: null });
      await refreshChanges();
      toast(`Deleted the group "${title}".`);
      go(`module=${encodeURIComponent(x.module)}`);
    } catch (e) { $("#ed-dialog").close(); failed("Could not delete", e); }
  } }, "Delete group");
  dialog(h("h2", {}, `Delete the group "${title}"?`),
    h("p", {}, `Its ${x.members.length} member${x.members.length === 1 ? "" : "s"} stay as they are; only the group goes. Systems and pages that use the group lose it, so a steward approves this.`),
    h("div", { class: "ed-actions" }, del, closeButton("Cancel")));
}
