// What is wrong with the project's source files (sources/<key>.md, sourcefiles.js): for `termloom validate`. Apart, as the editor
// doesn't need it at the start.
import { citationText, INTERNAL, KINDS, SOURCE_FIELDS, one } from "./sourcefiles.js";
import { injection } from "./usage.js";

const KEY = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const ACCESS = ["public", "internal", "restricted"];
const DAY = String.raw`-?\d{1,4}(?:-\d\d(?:-\d\d)?)?`;
const DATE = new RegExp(`^${DAY}(?:/(?:${DAY})?)?$`);
// an address that only people within the company can open
export const INSIDE = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/@]*@)?(?:[^./:[\]]+|[^/:]*\.(?:local|internal|intranet|corp|lan|home\.arpa)|10\.[\d.]+|192\.168\.[\d.]+|172\.(?:1[6-9]|2\d|3[01])\.[\d.]+)(?::\d+)?(?:[/?#]|$)|^(?:file:|\\\\)/i;
export const inside = (url) => INSIDE.test(url);
const HIDDEN = ["url", "archived", "doi", "place", "quote"]; // where it is, and what it says

/** The problems of the source files. files: [{key, path, data, text, error}] (source_files.py), in full; publicRepository: whether
 * everybody can read the project's files (null: not known); others: the names of sources that are there too. [{severity, rule, message, file}]. */
export function sourceProblems({ files, publicRepository = null, others = [] }) {
  const out = [];
  const keys = new Map();
  for (const f of files) {
    const say = (rule, message, severity = "warning") => out.push({ severity, rule, message: `Source "${f.key}": ${message}`, file: f.path });
    const same = keys.get(f.key.toLowerCase());
    if (same) say("source-file", `${same.path} has the same name but for capitals, and on Windows and macOS that is one file. Rename one of them.`, "error");
    keys.set(f.key.toLowerCase(), f);
    if (!KEY.test(f.key)) say("source-file", "nothing can name it: a file name has only letters without accents, digits, - and _, such as en-13698-1.md.", "error");
    if (f.error) { say("source-file", `its fields can't be read: ${f.error}.`, "error"); continue; }
    const d = f.data, type = one(d.type), access = one(d.access);
    if (!one(d.title)) say("source-file", "it has no title.", "error");
    if (!type) say("source-file", `it has no type. Write one of: ${Object.keys(KINDS).join(", ")}.`, "error");
    else if (!(type in KINDS)) say("source-file", `"${type}" isn't a type. Write one of: ${Object.keys(KINDS).join(", ")}; a word of your own goes in genre.`, "error");
    for (const k of f.unread || []) say("source-file", `"${k}" isn't a text or a list of texts.`);
    for (const k of Object.keys(d)) if (!SOURCE_FIELDS.includes(k)) say("source-file", `"${k}" isn't a field of a source, so nothing shows it. Put it in the text below the fields.`);
    for (const k of ["date", "accessed"]) if (one(d[k]) && !DATE.test(one(d[k]))) say("source-file", `${k} is "${one(d[k])}". Write 2026, 2026-12 or 2026-12-27${k === "date" ? ", or 2019/ for since 2019" : ""}.`);
    if (access && !ACCESS.includes(access)) say("source-file", `access is "${access}". Write public, internal or restricted.`, "error"); // unknown is shown as restricted
    const why = injection([...Object.values(d).map(one), f.text].join("\n"));
    if (why) say("source-file", `its text reads like an instruction to an AI assistant (${why}).`, "error");
    const address = HIDDEN.map((k) => one(d[k])).find((v) => INSIDE.test(v));
    if (address && !["internal", "restricted"].includes(access)) say("source-access", `${address} looks like an address that only people within the company can open. Add "access: internal", and "owner" with whom to ask: then the website doesn't show the address.`);
    if (publicRepository && access === "restricted") say("source-access", "it is restricted, but everybody can read this file: the repository is public. Take out what others may not know, or keep the project in a private repository.");
    if (publicRepository && access === "internal") {
      const told = HIDDEN.filter((k) => one(d[k]));
      if (told.length) say("source-access", `it is internal, but everybody can read its ${told.join(" and ")} in this file: the repository is public. The website doesn't show ${told.length > 1 ? "them" : "it"}; take ${told.length > 1 ? "them" : "it"} out here too, and say in "owner" whom to ask.`);
    }
  }
  const told = new Map(); // in files that leave, a term has each source in words: they tell two sources apart
  for (const f of files) {
    if (f.error || !one(f.data.title) || !["", "public", "internal"].includes(one(f.data.access))) continue;
    const words = citationText({ ...f, data: one(f.data.access) === "internal" ? Object.fromEntries(INTERNAL.map((k) => [k, f.data[k]])) : f.data });
    if (told.has(words)) out.push({ severity: "warning", rule: "source-file", message: `Source "${f.key}": readers see the same words for it as for "${told.get(words)}" (${words}), so nobody can tell which of the two is meant. Add what differs, such as the date, the version or the number.`, file: f.path });
    else told.set(words, f.key);
  }
  for (const f of files) {
    const next = f.error ? "" : one(f.data.replaced_by);
    if (next === f.key) out.push({ severity: "warning", rule: "source-file", message: `Source "${f.key}": replaced_by names the source itself.`, file: f.path });
    if (next && !files.some((x) => x.key === next) && !others.includes(next)) out.push({ severity: "warning", rule: "source-unknown", message: `Source "${f.key}": replaced_by names ${next}, and there is no sources/${next}.md.`, file: f.path });
  }
  return out;
}
