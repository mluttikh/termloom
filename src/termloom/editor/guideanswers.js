// The questions of the guide (guide.js) that somebody answered with a no: guide/<module>.json, one file per module, so that a
// question is asked once and not again of everybody. A yes needs no file: it is a subclass, a relation or a class.
//
//   {"is-a": [{"about": ["https://…/ReturnShipment", "https://…/Shipment"], "why": "A return can be a letter."}]}
//
//   isGuidePath(path)           whether a file of the project holds these answers
//   guidePath(module)           "guide/shipping.json"
//   readNos(text)               {task: [{about, why}]}; {} for no text, or one that can't be read
//   nosText(nos)                the file's text, exactly as termloom writes it (guidefile.py); null when there are none
//   withNo(text, key, about, why)     the text with one no more; withoutNo(text, key, about) with one fewer
//   movedAnswers(texts, moved, module)   the files that change when terms or classes move to another module: [{path, text}]
//   noTo(nos, key, about)       the no to a question, or null
//   sayNo(key, names)           a no in words
//
// `about` has the identifiers (IRIs) that a question is about, each as a text of its own: a rename finds them. Pure.

import { an } from "./fields.js";
import { compareStrings } from "./turtle.js";

const FILE = /^guide\/([A-Za-z0-9][A-Za-z0-9_.-]*)\.json$/;
/** The tasks whose questions can be answered with a no, and how many identifiers each question is about. */
export const QUESTIONS = { "choose-classes": 1, "is-a": 2, "relate-classes": 2 };

export const isGuidePath = (path) => FILE.test(path);
export const guidePath = (module) => `guide/${module}.json`;
/** The module whose answers a file holds. */
export const moduleOfGuide = (path) => (FILE.exec(path) || [])[1] || "";

/** What a question goes by. Two things that have to do with each other: the order doesn't matter. */
const idOf = (key, about) => (key === "relate-classes" ? [...about].sort(compareStrings) : about).join(" ");

export function readNos(text) {
  if (!text) return {};
  let found;
  try { found = JSON.parse(text); } catch { return {}; } // validate says so (guide-answers)
  if (!found || typeof found !== "object") return {};
  return Object.fromEntries(Object.keys(QUESTIONS).filter((k) => Array.isArray(found[k]))
    .map((k) => [k, found[k].filter((x) => x && Array.isArray(x.about) && x.about.length === QUESTIONS[k])]));
}

export function nosText(nos) {
  const keys = Object.keys(nos).filter((k) => nos[k].length).sort(compareStrings);
  if (!keys.length) return null;
  return JSON.stringify(Object.fromEntries(keys.map((k) => [k, [...nos[k]].sort((a, b) => compareStrings(a.about.join(" "), b.about.join(" ")))
    .map((x) => ({ about: x.about, ...(x.why ? { why: x.why } : {}) }))])), null, 1) + "\n";
}

export function withoutNo(text, key, about) {
  const nos = readNos(text);
  return nosText({ ...nos, [key]: (nos[key] || []).filter((x) => idOf(key, x.about) !== idOf(key, about)) });
}

export function withNo(text, key, about, why = "") {
  const nos = readNos(withoutNo(text, key, about));
  return nosText({ ...nos, [key]: [...(nos[key] || []), { about, why: why.trim() }] });
}

/** `texts`: {path: text}, the answers of every module. Those about what moved go to the other module's file. One about two things of
 * which only one moved is then in both, as either module may ask it. */
export function movedAnswers(texts, moved, module) {
  const gone = new Set(moved), to = guidePath(module);
  const out = new Map();
  const now = (path) => (out.has(path) ? out.get(path) : texts[path] ?? null);
  for (const path of Object.keys(texts).filter((p) => p !== to)) {
    for (const [key, answers] of Object.entries(readNos(texts[path]))) {
      for (const { about, why } of answers.filter((x) => x.about.some((v) => gone.has(v)))) {
        out.set(to, withNo(now(to), key, about, why));
        if (about.every((v) => gone.has(v))) out.set(path, withoutNo(now(path), key, about));
      }
    }
  }
  return [...out].map(([path, text]) => ({ path, text }));
}

/** @returns {{about: string[], why?: string} | null} */
export const noTo = (nos, key, about) => (nos[key] || []).find((x) => idOf(key, x.about) === idOf(key, about)) || null;

/** @param {string} key @param {string[]} names */
export function sayNo(key, [a, b = ""]) {
  return { "is-a": `${a}: not always ${an(b)}`, "relate-classes": `${a} and ${b}: no relation needed`, "choose-classes": `${a}: stays a term` }[key];
}

/** The tasks whose items are sentences, not terms or classes. */
export const SENTENCES = new Set(["answer-questions", "test-cards"]);
