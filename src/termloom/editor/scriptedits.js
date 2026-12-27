// Edits from a program (Python's termloom.load(...).apply): the named edits of edits.js, written by someone else. So their
// form is checked first, with a message that says what is wrong; a term, group or code system may be called by its name; and
// either all of them are made, or none. Pure, without the DOM; Python runs it in V8 (forpython.js).
import { parseCodes, systemResolver } from "./codes.js";
import { EditError, Edits, findTerm } from "./edits.js";
import { FIELDS, SOURCE_FIELDS } from "./fields.js";
import { iriOf as expertIri } from "./experts.js";
import { slugify } from "./model.js";

const perLanguage = FIELDS.filter((f) => f.perLanguage && f.form && f.id !== "name").map((f) => f.id);
const lists = FIELDS.filter((f) => f.text && f.list && f.form).map((f) => f.id);
const NO_LANGUAGE = [...SOURCE_FIELDS, "expert", "link", "code", "related", "replacement"];

/** What each edit may have, and its fields. A key with "!" must be there. */
const EDITS = {
  rename: { keys: ["term!", "lang", "to!", "from", "keepOldName"] },
  setText: { keys: ["term!", "field!", "lang", "to!", "from"], fields: perLanguage },
  addText: { keys: ["term!", "field!", "lang", "text!"], fields: [...lists, "expert"] },
  removeText: { keys: ["term!", "field!", "lang", "text!"], fields: [...lists, "expert"] },
  addLink: { keys: ["term!", "field!", "to!"], fields: ["broader", "related"] },
  removeLink: { keys: ["term!", "field!", "to!"], fields: ["broader", "related"] },
  move: { keys: ["term!", "to!"] },
  setList: { keys: ["term!", "field!", "lang", "to!"], fields: [...perLanguage, ...lists, ...NO_LANGUAGE.filter((x) => !lists.includes(x))] },
  setStatus: { keys: ["term!", "to!"] },
  setGroups: { keys: ["term!", "to!"] },
  addTerm: { keys: ["module!", "name!", "id", "definition", "otherNames", "example", "source", "broader"] },
};
const LISTS = ["move", "setList", "setGroups"]; // whose `to` is a list
const MAY_BE_EMPTY = ["to", "from", "definition", "example", "source"];

const quoted = (xs) => xs.map((x) => `'${x}'`).join(", ");
const oneLine = (s) => s.split(/\s+/).filter(Boolean).join(" ");
const refuse = (message) => { throw new EditError(message); };

/** `value` as a text without space around it. */
function text(key, value) {
  if (typeof value !== "string") refuse(`'${key}' must be a text.`);
  if (!value.trim() && !MAY_BE_EMPTY.includes(key)) refuse(`'${key}' is empty.`);
  return value.trim();
}
function list(key, value) {
  if (!Array.isArray(value)) refuse(`'${key}' must be a list.`);
  return value.map((x) => text(`${key}[]`, x));
}

/** The group someone means: its address, identifier, or name. Its IRI. */
function findGroup(V, ref) {
  const name = ref.toLowerCase();
  const found = [...V.groups.values()].filter((g) => g.iri === ref || g.id.toLowerCase() === name
    || Object.values(g.labels).some((x) => x.toLowerCase() === name));
  if (found.length === 1) return found[0].iri;
  return refuse(found.length ? `'${ref}' could mean more than one group: ${quoted(found.map((g) => g.id))}. Use the identifier.` : `There is no group called '${ref}'.`);
}

/** The values of a list, as the term's form has them. */
function values(V, field, to) {
  if (field === "related" || field === "replacement") return to.map((x) => findTerm(V, x));
  if (field === "code") {
    const { codes, error } = parseCodes(to, systemResolver(V.codeSystems(), V.s));
    return error === undefined ? codes : refuse(`There is no code system called '${error}'.`);
  }
  const wrong = field === "link" ? to.find((x) => !/^https?:\/\/\S+$/.test(x)) : field === "expert" ? to.find((x) => !expertIri(x, V.s.githubWeb)) : undefined;
  if (wrong !== undefined) refuse(field === "link" ? `'${wrong}' isn't a web address.` : `'${wrong}' isn't a GitHub user or team, e-mail address or web address.`);
  return to;
}

/** `edit` as edits.js takes it: every key known and of the right kind, and terms and groups by their IRI. */
function checked(V, edit) {
  if (edit === null || typeof edit !== "object" || Array.isArray(edit)) refuse("An edit is a dictionary, such as {\"edit\": \"rename\", \"term\": \"pallet\", \"to\": \"Load pallet\"}.");
  const { edit: kind, ...given } = edit;
  if (!Object.hasOwn(EDITS, kind || "")) refuse(`${kind ? `There is no edit called '${kind}'` : "There is no edit without 'edit'"}. Use one of: ${Object.keys(EDITS).join(", ")}.`);
  const { keys, fields } = EDITS[kind], names = keys.map((k) => k.replace("!", ""));
  const unknown = Object.keys(given).filter((k) => !names.includes(k));
  if (unknown.length) refuse(`${kind} has no ${quoted(unknown)}. It has: ${names.join(", ")}.`);
  const missing = keys.filter((k) => k.endsWith("!")).map((k) => k.slice(0, -1)).filter((k) => given[k] === undefined || given[k] === null);
  if (missing.length) refuse(`${kind} needs ${quoted(missing)}.`);
  if (fields && !fields.includes(given.field)) {
    refuse(`${kind} can't change the field '${given.field}'.${given.field === "name" ? " Use rename." : ""} Its fields are: ${fields.join(", ")}.`);
  }

  const out = { edit: kind };
  for (const [k, v] of Object.entries(given)) {
    if (v === null) continue; // as if it isn't there
    if (k === "keepOldName") out[k] = typeof v === "boolean" ? v : refuse("'keepOldName' must be true or false.");
    else out[k] = (k === "to" && LISTS.includes(kind)) || k === "otherNames" || (k === "broader" && kind === "addTerm") ? list(k, v) : text(k, v);
  }
  if (out.term) out.term = findTerm(V, out.term);
  if (names.includes("lang")) {
    if (NO_LANGUAGE.includes(out.field)) {
      if (out.lang) refuse(`The field '${out.field}' has no language: leave out 'lang'.`);
      delete out.lang;
    } else {
      out.lang ||= V.s.defaultLanguage;
      if (!V.s.languages.includes(out.lang)) refuse(`The project has no language '${out.lang}'. It has: ${V.s.languages.join(", ")}.`);
    }
  }
  if (kind === "rename") out.to = oneLine(out.to);
  if (out.text && ["otherName", "searchName"].includes(out.field)) out.text = oneLine(out.text);
  if (kind === "addLink" || kind === "removeLink") out.to = findTerm(V, out.to);
  if (kind === "move") out.to = out.to.map((x) => findTerm(V, x));
  if (kind === "setGroups") {
    out.to = out.to.map((x) => findGroup(V, x));
    const broken = out.to.map((g) => V.groups.get(g)).find((g) => !g.editable);
    if (broken) refuse(`${broken.path} can't be read.`);
  }
  if (kind === "setList") {
    out.to = values(V, out.field, out.to);
    if (out.field === "related" && out.to.includes(out.term)) refuse("A term can't be related to itself.");
  }
  if (kind === "setStatus" && !Object.hasOwn(V.s.statuses, out.to)) refuse(`There is no status '${out.to}'. Use one of: ${Object.keys(V.s.statuses).join(", ")}.`);
  if (kind === "addTerm") {
    if (!V.s.modules.some((m) => m.id === out.module)) refuse(`There is no module '${out.module}'. Use one of: ${V.s.modules.map((m) => m.id).join(", ")}.`);
    out.name = oneLine(out.name);
    out.id ||= slugify(out.name);
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(out.id)) refuse(`The identifier '${out.id}' may only have letters, digits, dashes, dots and underscores, and starts with a letter or digit.`);
    if (out.broader) out.broader = out.broader.map((x) => findTerm(V, x));
    const twin = [...V.terms.values()].find((t) => Object.values(t.labels).some((x) => x.trim().toLowerCase() === out.name.toLowerCase()));
    if (twin) refuse(`There is already a term called '${out.name}' (${twin.id}).`);
  }
  return out;
}

/** Make these edits in V, one after the other, so each may use what the earlier ones made. Returns { changes: [{ path,
 * text }], made }: the files that change, and the edits as they were made, without those that changed nothing. When one can't
 * be made, V stays as it was and the EditError has the edit's place in the list (`at`). */
export function makeEdits(V, edits) {
  const before = new Map(), made = [];
  let at = 0;
  try {
    for (const edit of edits) {
      const one = new Edits(V);
      const done = one.apply(checked(V, edit));
      for (const { path, text: now } of one.changes()) {
        if (!before.has(path)) before.set(path, V.files.get(path)?.text ?? null);
        V.setFile(path, now);
      }
      if (done) made.push(done);
      at++;
    }
  } catch (e) {
    for (const [path, was] of before) V.setFile(path, was);
    if (e instanceof EditError) e.at = at;
    throw e;
  }
  const changes = [...before].map(([path, was]) => ({ path, was, text: V.files.get(path)?.text ?? null })).filter((c) => c.text !== c.was);
  return { changes: changes.map(({ path, text: now }) => ({ path, text: now })), made };
}
