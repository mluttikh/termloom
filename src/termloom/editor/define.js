// The definition assistant: help writing a definition the way the books on ontology design advise
// (Seppälä, Ruttenberg and Smith; the Gene Ontology's guidelines): genus and differentia. Say what kind of
// thing it is, naming its nearest broader term or class ("A shipping unit that ..."), then what sets it
// apart from the others of that kind, without using the name being defined.
//
// Pure functions over the model (no DOM): the editor shows what they find under the definition field.
import { nameOf } from "./page.js";
import { isCircular } from "./writing.js";

/** Words a definition may start with before its genus, per language. */
const ARTICLES = {
  en: ["a", "an", "the", "any"], nl: ["een", "de", "het"], de: ["ein", "eine", "einer", "der", "die", "das"],
  fr: ["un", "une", "le", "la", "l'", "les"], es: ["un", "una", "el", "la"], it: ["un", "una", "uno", "il", "la", "lo", "l'"],
};
const MAX_GENUS_WORDS = 6;
const MAX_SIBLINGS = 6;

const tokens = (text) => (text || "").toLowerCase().match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || [];

/** Does the phrase `words` occur in `text` (as whole words; the last one may be plural)? */
function mentions(text, words) {
  if (!words.length) return false;
  const last = words[words.length - 1];
  outer: for (let i = 0; i + words.length <= text.length; i++) {
    for (let j = 0; j < words.length; j++) {
      const t = text[i + j];
      const ok = j < words.length - 1 ? t === words[j] : t === last || t === last + "s" || t === last + "es";
      if (!ok) continue outer;
    }
    return true;
  }
  return false;
}

/** The first words of a definition after an article: where its genus is, if it has one. */
function opening(definition, lang) {
  const ts = tokens(definition);
  const articles = ARTICLES[(lang || "").split("-")[0]] || [];
  let i = 0;
  while (i < ts.length && articles.includes(ts[i])) i++;
  return ts.slice(i, i + MAX_GENUS_WORDS);
}

const PHRASE_ENDS = new Set("that which who whom whose where when in on at of for from to by with without about between and or as is are was".split(" "));
/** What an English definition says that it is, without the rest: "written instruction" of "A written instruction of a doctor". */
export function headPhrase(definition, lang) {
  if ((lang || "").split("-")[0] !== "en") return [];
  const words = opening(definition.split(/[,;:.(]/)[0], lang), end = words.findIndex((w) => PHRASE_ENDS.has(w));
  return end < 0 ? words : words.slice(0, end);
}

/** "an" before it? By its sound, roughly: an hour, an apple, but a unit, a one-way trip. */
const an = (word) => /^(hour|honest|honou?r|heir)/i.test(word) || (/^[aeiou]/i.test(word) && !/^(uni|use|usu|uti|ure|uro|eu|one|once)/i.test(word));

/** What a definition could start with: its nearest broader one, as "A shipping unit that ". */
export function startFor(V, O, parent, lang) {
  if (!parent) return "";
  const other = O.external?.get(parent), l = (lang || "").split("-")[0];
  if (other && l !== "en") return ""; // their names are English
  let name = other?.begin ?? nameOf(V, O, parent, lang);
  if (!name) return "";
  if (/^\p{Lu}\p{Ll}/u.test(name)) name = name[0].toLowerCase() + name.slice(1); // "Shipping unit", not "GPS unit"
  if (other) name = name.replace(/\b\p{Lu}(?=\p{Ll})/gu, (c) => c.toLowerCase()); // "Material Artifact": others write every word so
  if (l === "en") return `${an(name) ? "An" : "A"} ${name} that `;
  if (l === "nl") return `Een ${name} die `;
  return "";
}

/** The model's view of the kind being defined: its parents, children and names. */
function family(V, O, kind) {
  if (kind === "term") {
    return {
      parents: (v) => (V.terms.get(v)?.broader || []).filter((b) => V.terms.has(b)),
      children: (v) => V.childrenOf(v),
      definition: (v) => V.terms.get(v)?.definition || "",
      named: (phrase, lang) => {
        const out = new Set();
        for (const m of V.s.modules) for (const v of V.termNames.get(V.nameKey(m.id, lang, phrase))) out.add(v);
        return out;
      },
      what: "term",
    };
  }
  return {
    parents: (v) => (O.items.get(v)?.parents || []).filter((p) => O.items.get(p)?.kind === "class"),
    children: (v) => O.subclassesOf(v),
    definition: (v) => O.items.get(v)?.definition || "",
    named: (phrase, lang) => {
      const out = new Set();
      if (lang !== V.s.defaultLanguage) return out; // classes are indexed by their main name only
      for (const m of V.s.modules) for (const v of O.itemNames.get(O.nameKey(m.id, phrase))) if (O.items.get(v)?.kind === "class") out.add(v);
      return out;
    },
    what: "class",
  };
}

/**
 * Help for the definition of a term or class, as the form is now:
 * `{key, kind: "term"|"class", lang, label, synonyms, definition, parents}` (parents: the broader terms or
 * classes in the form). Returns
 * - `start`: what to start an empty definition with ("A shipping unit that "), or "";
 * - `notes`: [{level: "ok"|"hint"|"warning", text, add?}], where `add` is a key the person may add as a
 *   broader one;
 * - `siblings`: [{key, name, definition}], the others of its kind, to say what sets it apart from;
 *   `moreSiblings`: how many more there are.
 */
export function definitionHelp(V, O, { key = "", kind, lang = V.s.defaultLanguage, label = "", synonyms = [], definition = "", parents = [] }) {
  const f = family(V, O, kind);
  const name = (v) => nameOf(V, O, v, lang);
  parents = parents.filter((p) => p && p !== key && (kind === "term" ? V.terms.has(p) : O.items.has(p)));
  const notes = [];
  const text = tokens(definition);

  // Circular: the definition uses the name it defines. The same rule as the check circular-definition, for the synonyms too.
  const used = [label, ...synonyms].find((x) => isCircular(x, definition));
  if (used) {
    notes.push({ level: "warning", text: `It uses the name it defines ("${used.toLowerCase()}"). If it explains the name with itself, say it in other words.` });
  }

  // What is below this one can't be what it is a kind of: "The company or the brand that ..." of Train operator.
  const below = new Set();
  for (const stack = key ? [...f.children(key)] : []; stack.length;) {
    const v = stack.pop();
    if (below.has(v)) continue;
    below.add(v);
    stack.push(...f.children(v));
  }

  // The genus: the longest name of a term (or class) the definition starts with.
  let genus = null;
  if (text.length) {
    const start = opening(definition, lang);
    for (let n = Math.min(MAX_GENUS_WORDS, start.length); n > 0 && !genus; n--) {
      const p = start.slice(0, n).join(" ");
      const hits = [...f.named(p, lang)].filter((v) => v !== key && !below.has(v));
      if (hits.length) genus = hits;
    }
  }
  const ancestors = new Set();
  for (const stack = [...parents]; stack.length;) {
    const v = stack.pop();
    if (ancestors.has(v)) continue;
    ancestors.add(v);
    stack.push(...f.parents(v));
  }
  const broader = kind === "term" ? "broader term" : "broader class";
  if (genus) {
    const g = genus.find((v) => parents.includes(v)) || genus.find((v) => ancestors.has(v)) || genus[0];
    if (parents.includes(g)) notes.push({ level: "ok", text: `It starts with its ${broader}, ${name(g)}. Now say what sets it apart from the other kinds of ${name(g)}.` });
    else if (ancestors.has(g)) {
      notes.push({ level: "hint", text: `${name(g)} is further up. Start with the nearest ${broader}, ${parents.map(name).join(" or ")}, if it fits.` });
    } else if (parents.length) {
      notes.push({ level: "warning", add: g, text: `It says it is a kind of ${name(g)}, but its ${broader} is ${parents.map(name).join(" and ")}. Is it a kind of ${name(g)}?` });
    } else {
      notes.push({ level: "hint", add: g, text: `It says it is a kind of ${name(g)}: add ${name(g)} as its ${broader}?` });
    }
  } else if (text.length && parents.length && !parents.some((p) => mentions(text, tokens(name(p))))) {
    notes.push({ level: "hint", text: `Say what kind of thing it is: start with its ${broader}, ${parents.map(name).join(" or ")}.` });
  }

  // Its siblings: what the definition should set it apart from.
  const seen = new Set([key, ...parents]);
  const siblings = [];
  for (const p of parents) for (const c of f.children(p)) if (!seen.has(c)) { seen.add(c); siblings.push(c); }
  siblings.sort((a, b) => name(a).localeCompare(name(b)));
  return {
    start: text.length ? "" : startFor(V, O, parents[0], lang),
    notes,
    siblings: siblings.slice(0, MAX_SIBLINGS).map((v) => ({ key: v, name: name(v), definition: f.definition(v) })),
    moreSiblings: Math.max(0, siblings.length - MAX_SIBLINGS),
  };
}
