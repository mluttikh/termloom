// Pattern forms: a pattern (a file in patterns/) describes a kind of term or class to make many of, such as
// "a shipment by one transport mode" or "a container of one size". Each row fills in the pattern's fields;
// the pattern's texts and rules, with the fields filled in, make one term or class, through the same
// forms, checks and file writer as the editor's New buttons.
//
//   readPattern(raw, path)                       {pattern, problems}: a pattern file's content (YAML, read
//                                                as an object) checked and normalised
//   fillPattern(V, O, pattern, rows, {module})   {items: [{row, id, iri, label, problems, notes}],
//                                                changes: [{path, text, sha: null}]}: the new files, for
//                                                the rows without problems
//   patternPlan({settings, files, ...})          the same from files, for termloom new-from-pattern
//
// Pure, without the DOM.
import { Vocabulary, slugify } from "./model.js";
import { Ontology, classId } from "./ontology.js";
import { similarNames, termsNamed } from "./duplicates.js";

const KINDS = ["text", "term", "class", "individual", "property"];
const FILTERS = { lower: (s) => s.toLowerCase(), upper: (s) => s.toUpperCase(), capital: (s) => s.charAt(0).toUpperCase() + s.slice(1) };
const SLOT = /\{\s*([A-Za-z_][\w-]*)\s*(?:\|\s*([a-z]+)\s*)?\}/g;

/** A pattern file's content, checked: {pattern, problems: [text]}. Texts may be one text (the main
 * language) or {language: text}; lists may be one item. */
export function readPattern(raw, path = "", { defaultLanguage = "en", languages = [defaultLanguage] } = {}) {
  const problems = [];
  const id = (path.split("/").pop() || "").replace(/\.ya?ml$/, "");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { pattern: null, problems: ["The file isn't a pattern: it should be a list of settings (title, creates, fields, name, ...)."] };
  const creates = raw.creates || "term";
  if (!["term", "class"].includes(creates)) problems.push(`creates: '${creates}' isn't term or class.`);
  const fields = [];
  for (const [k, f] of (Array.isArray(raw.fields) ? raw.fields : []).entries()) {
    const x = typeof f === "string" ? { id: f } : f || {};
    const fid = String(x.id || "");
    if (!/^[A-Za-z_][\w-]*$/.test(fid)) { problems.push(`fields: field ${k + 1} needs an id of letters, digits and underscores.`); continue; }
    if (fields.some((y) => y.id === fid)) problems.push(`fields: '${fid}' is there twice.`);
    const kind = x.kind || "text";
    if (!KINDS.includes(kind)) problems.push(`fields: '${fid}' has kind '${kind}'; use one of ${KINDS.join(", ")}.`);
    fields.push({ id: fid, title: String(x.title || fid), kind, optional: !!x.optional, hint: String(x.hint || "") });
  }
  if (!fields.length) problems.push("fields: a pattern needs at least one field to fill in.");
  const texts = (v, key) => {
    if (v === undefined || v === null || v === "") return {};
    if (typeof v === "string") return { [defaultLanguage]: v };
    if (typeof v === "object" && !Array.isArray(v)) {
      for (const l of Object.keys(v)) if (!languages.includes(l)) problems.push(`${key}: the vocabulary has no language '${l}'.`);
      return Object.fromEntries(Object.entries(v).map(([l, t]) => [l, String(t)]));
    }
    problems.push(`${key}: should be a text, or a text per language.`);
    return {};
  };
  const lists = (v, key) => { // a list per language
    if (v === undefined || v === null) return {};
    if (typeof v === "string" || Array.isArray(v)) return { [defaultLanguage]: (Array.isArray(v) ? v : [v]).map(String) };
    if (typeof v === "object") return Object.fromEntries(Object.entries(texts(v, key)).map(([l]) => [l, (Array.isArray(v[l]) ? v[l] : [v[l]]).map(String)]));
    return {};
  };
  const list = (v) => (v === undefined || v === null ? [] : (Array.isArray(v) ? v : [v]).map(String));
  const pattern = {
    id, path, title: String(raw.title || id), description: String(raw.description || ""), creates, module: String(raw.module || ""), fields,
    name: texts(raw.name, "name"), definition: texts(raw.definition, "definition"), synonyms: lists(raw.synonyms, "synonyms"),
    example: texts(raw.example, "example"), scopeNote: texts(raw.scope_note, "scope_note"),
    parents: list(raw.parents), related: list(raw.related), definedAs: list(raw.defined_as), rules: list(raw.rules),
    identifier: raw.identifier ? String(raw.identifier) : "", status: String(raw.status || "draft"),
  };
  if (!pattern.name[defaultLanguage]) problems.push(`name: a pattern needs a name in ${defaultLanguage}, such as "{${fields[0] ? fields[0].id : "field"}} transport".`);
  if (creates === "term" && (pattern.definedAs.length || pattern.rules.length)) problems.push("defined_as and rules are for classes (creates: class).");
  if (creates === "class" && pattern.related.length) problems.push("related is for terms (creates: term).");
  const known = new Set(fields.map((f) => f.id));
  const all = [...Object.values(pattern.name), ...Object.values(pattern.definition), ...Object.values(pattern.synonyms).flat(),
    ...Object.values(pattern.example), ...Object.values(pattern.scopeNote), ...pattern.parents, ...pattern.related, ...pattern.definedAs, ...pattern.rules, pattern.identifier];
  for (const t of all) for (const [, f, filter] of t.matchAll(SLOT)) {
    if (!known.has(f)) problems.push(`{${f}} isn't one of the fields (${[...known].join(", ")}).`);
    if (filter && !FILTERS[filter]) problems.push(`{${f}|${filter}}: '${filter}' isn't lower, upper or capital.`);
  }
  return { pattern, problems: [...new Set(problems)] };
}

/** `template` with the row's fields filled in: `value(field, filter)` gives a field's text. */
function fill(template, value) {
  let missing = false;
  const out = template.replace(SLOT, (_, f, filter) => {
    const v = value(f);
    if (!v) missing = true;
    return filter ? FILTERS[filter](v || "") : v || "";
  }).replace(/\s+/g, " ").trim();
  return missing ? "" : out; // a text with an empty optional field is left out
}

/**
 * The terms or classes the rows make. `rows` are {field id: text}; a field of kind term, class, individual
 * or property names one (by its name, identifier or prefix:name). Every row is checked as the New form
 * checks it, and against the other rows; rows with problems make nothing.
 */
export function fillPattern(V, O, pattern, rows, { module = "", memo = null } = {}) {
  const S = V.s;
  const lang = S.defaultLanguage;
  const mod = module || pattern.module || (S.modules[0] && S.modules[0].id) || "";
  const items = [], changes = [];
  const ids = new Map(), names = new Map();
  // Terms by name in any language (the near-duplicate guard's index), for fields of kind term, parents and related.
  const findTerm = (text) => {
    const q = text.trim();
    if (V.terms.has(q)) return q;
    if (V.terms.has(S.baseIri + q)) return S.baseIri + q;
    const found = [...termsNamed(V, O, q)];
    return found.length === 1 ? found[0] : null;
  };
  const find = (text, kind) => (kind === "term" ? findTerm(text) : O.manchesterIri(text.trim(), kind));
  // One row on its own; `memo` (a Map the caller keeps) remembers rows already checked, so typing in
  // one row checks only that row again.
  const one = (row) => {
    const problems = [], notes = [];
    const refs = {}, words = {}, manchester = {};
    for (const f of pattern.fields) {
      const v = String(row[f.id] ?? "").trim();
      if (!v) { if (!f.optional) problems.push(`Fill in ${f.title}.`); continue; }
      if (f.kind === "text") { words[f.id] = manchester[f.id] = v; continue; }
      const found = find(v, f.kind);
      if (!found) { problems.push(`${f.title}: there is no ${f.kind} "${v}" (or more than one has that name; use its identifier).`); continue; }
      refs[f.id] = found;
      words[f.id] = f.kind === "term" ? V.label(found) : O.name(found);
      manchester[f.id] = f.kind === "term" ? found : O.manchesterName(found);
    }
    const text = (t) => fill(t, (f) => words[f]);
    const texts = (o) => Object.fromEntries(Object.entries(o).map(([l, t]) => [l, text(t)]).filter(([, t]) => t));
    const label = text(pattern.name[lang] || "");
    const item = { label, id: "", iri: "", problems, notes, changes: [] };
    if (problems.length) return item;
    if (!label) { problems.push("The name is empty."); return item; }
    const id = pattern.identifier ? fill(pattern.identifier, (f) => (refs[f] ? refs[f].split(/[/#]/).pop() : words[f])) : pattern.creates === "class" ? classId(label) : slugify(label);
    item.id = id;
    let form, check;
    try {
      if (pattern.creates === "term") {
        const broader = [];
        for (const p of pattern.parents) {
          const ref = fill(p, (f) => manchester[f]);
          if (!ref) continue;
          const t = findTerm(ref);
          if (t) broader.push(t); else problems.push(`Broader term: there is no term "${ref}".`);
        }
        form = V.newForm(mod, broader);
        form.related = pattern.related.map((p) => fill(p, (f) => manchester[f])).filter(Boolean).map((r) => findTerm(r) || (problems.push(`Related term: there is no term "${r}".`), null)).filter(Boolean);
        form.labels = texts(pattern.name);
        form.definitions = texts(pattern.definition);
        form.examples = Object.fromEntries(Object.entries(texts(pattern.example)).map(([l, x]) => [l, [x]]));
        form.scopeNotes = texts(pattern.scopeNote);
        form.synonyms = Object.fromEntries(Object.entries(pattern.synonyms).map(([l, ts]) => [l, ts.map(text).filter(Boolean)]).filter(([, ts]) => ts.length));
        form.status = pattern.status;
        form.placed = true;
        form.top = !broader.length;
        form.iri = S.baseIri + id;
        check = V.check({ ...form, iri: "" }, id);
      } else {
        form = O.newForm(mod, "class");
        for (const p of pattern.parents) {
          const ref = fill(p, (f) => manchester[f]);
          if (!ref) continue;
          const c = O.manchesterIri(ref, "class");
          if (c) form.superclasses.push(c); else problems.push(`Parent class: there is no class "${ref}".`);
        }
        for (const [key, list] of [["defined", pattern.definedAs], ["rules", pattern.rules]]) {
          for (const t of list) {
            const words_ = fill(t, (f) => manchester[f]);
            if (!words_) continue;
            try { form[key].push(O.parseExpression(words_)); } catch (e) { problems.push(`${key === "defined" ? "Defined as" : "Rule"} "${words_}": ${e.message}`); }
          }
        }
        form.labels = texts(pattern.name);
        form.definitions = texts(pattern.definition);
        form.otherNames = Object.fromEntries(Object.entries(pattern.synonyms).map(([l, ts]) => [l, ts.map(text).filter(Boolean)]).filter(([, ts]) => ts.length));
        form.status = pattern.status;
        form.iri = O.iriFor("class", id);
        check = O.check({ ...form, iri: "" }, id);
      }
    } catch (e) {
      problems.push(e.message);
      return item;
    }
    for (const c of check) (c.level === "error" ? problems : notes).push(c.message);
    const near = similarNames(V, O, [...Object.values(form.labels), ...Object.values(form.synonyms || form.otherNames || {}).flat()],
      { kind: pattern.creates, module: mod, limit: 3 });
    if (near.length) notes.unshift(`Is it one of these? ${near.map((x) => `${x.name} (${x.why})`).join("; ")}.`);
    if (problems.length) return item;
    item.iri = form.iri;
    item.changes = pattern.creates === "term" ? [{ path: V.pathFor(mod, id), text: V.write(V.applyForm([], form), {}), sha: null }]
      : O.fileChanges(null, null, O.tidy(form), id);
    return item;
  };
  if (memo && memo.version !== `${V.version} ${mod}`) { memo.clear(); memo.version = `${V.version} ${mod}`; }
  for (const [k, row] of rows.entries()) {
    const n = k + 1;
    const key_ = memo ? JSON.stringify(pattern.fields.map((f) => String(row[f.id] ?? "").trim())) : "";
    let done = memo && memo.get(key_);
    if (!done) { done = one(row); if (memo) memo.set(key_, done); }
    const { label, id } = done;
    const problems = [...done.problems];
    const item = { row: n, label, id, iri: "", problems, notes: [...done.notes] };
    items.push(item);
    if (problems.length || !id) continue;
    const key = id.toLowerCase();
    if (ids.has(key)) problems.push(`Row ${ids.get(key)} makes the same identifier, "${id}".`);
    if (names.has(label.toLowerCase())) problems.push(`Row ${names.get(label.toLowerCase())} makes the same name, "${label}".`);
    ids.set(key, ids.get(key) || n);
    names.set(label.toLowerCase(), names.get(label.toLowerCase()) || n);
    if (problems.length) continue;
    item.iri = done.iri;
    changes.push(...done.changes);
  }
  return { items, changes };
}

/** fillPattern from a project's files and settings (the editor's settings.json): for the command line. */
export function patternPlan({ settings, files, external = null, raw, path = "", rows = [], module = "" }) {
  const { pattern, problems } = readPattern(raw, path, settings);
  if (!pattern || problems.length) return { problems, items: [], changes: [] };
  const V = new Vocabulary(settings, files);
  const O = new Ontology(V);
  if (external) O.setExternal(external);
  return { problems: [], pattern: { title: pattern.title, creates: pattern.creates }, ...fillPattern(V, O, pattern, rows, { module }) };
}

/** readPattern with one argument, for the command line and termloom validate. */
export function checkPattern({ raw, path = "", settings = {} }) {
  return readPattern(raw, path, settings);
}
