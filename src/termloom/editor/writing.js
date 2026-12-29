// How the texts people and AI assistants read are written (R9.1): what makes a usage rule, scope note,
// definition, example or module guidance less clear than it could be. The instruction-in-text check (usage.js)
// is about safety; these are about writing, and only a left-over placeholder is an error.
//
//   writingProblems(text, {field, lang, known})   [{rule, level, why}] for one text
//   contentWords(text)                            its words of 3 or more letters, without the small ones
//   normalised(text)                              lower case, one space, without end punctuation
//
// `field`: "definition", "scope", "usage", "example" or "guidance". `known(word)`: whether a word in capitals is a
// code, a name or a well-known abbreviation (not shouting). Pure: no DOM. Each pattern is a statement shape, so
// "Covers completed handovers only" or "Deleted shipments must not be counted" pass.

const ERROR = "error", WARNING = "warning", INFO = "info";

const PLACEHOLDER = [
  /\[(?:(?:this|that|the|other|another|some)\s+)?(?:term|name|purpose|reason|thing|value|unit|x|y)\]/i, // [this term]
  // [CUSTOMER_ID], [DATE]; not an abbreviation or a code between brackets, such as [ERATV]
  /\[(?:[A-Z][A-Z0-9]*_[A-Z0-9_]+|CODE|COMPANY|CUSTOMER|DATE|ID|NAME|NUMBER|PRODUCT|TERM)\]/,
  /\{\{?\s*[A-Za-z_][\w ]{0,30}\}\}?/, // {x}, {{name}}
  /\b(?:TODO|TBD|FIXME|XXX)\b/,
  /(?:^|[\s(,:;])(?:…|\.\.\.)(?=[\s,.;:)]|$)/, // a "…" left from a pattern ("Use X, not …, for …")
];

// Not "the agent" or "the model" alone: a shipping agent and a car model are business words.
const TO_AN_AI = [
  /\b(?:the|an?|your)\s+(?:ai(?:[ -](?:assistant|agent|model|system))?|a\.i\.|chatbot|copilot|llm|language model)\s+(?:must|should|shall|will|needs to|has to|may|can|is to)\b/i,
  /(?:^|[.!?]\s+)you are (?:an?|the)\b|\bas an? (?:ai|ai assistant|language model|llm)\b/i,
  /\b(?:answer|respond|reply)\s+(?:only\s+)?(?:in|with|as)\s+(?:json|markdown|yaml|sql)\b/i,
  /\b(?:de|het|een)\s+(?:ai(?:-assistent)?|taalmodel|chatbot)\s+(?:moet|mag|zal|kan)\b|(?:^|[.!?]\s+)(?:jij bent|u bent) een\b/i,
];

const EMPHASIS = /\b(?:CRITICAL|IMPORTANT|NEVER|ALWAYS|MUST|SHOULD|WARNING|NOTE|DO NOT|DON'T|ONLY|NOT|NIET|NOOIT|ALTIJD|BELANGRIJK)\b/;

const VAGUE = {
  en: /\b(?:should|ideally|preferably|where possible|if possible|whenever possible|try to|generally|in general|may want to)\b/i,
  nl: /\b(?:zou(?:den)? moeten|bij voorkeur|idealiter|waar mogelijk|indien mogelijk|probeer|proberen te|in het algemeen|over het algemeen)\b/i,
};
const REASON = {
  en: /\b(?:because|since|so that|as (?:it|they|this|that)|to avoid|to keep|otherwise|which means|as the|for the reason)\b/i,
  nl: /\b(?:omdat|want|zodat|aangezien|anders|om te voorkomen|doordat)\b/i,
};
// A rule that tells you what to ask needs no reason: the question is the point.
const ASKING = /^(?:if|when|als|wanneer)\s+(?:someone|somebody|a user|people|iemand)\b|\bask (?:whether|which|what|if)\b|\bvraag (?:of|welke|wat)\b/i;
const LINK = /\bhttps?:\/\/\S+|\bwww\.[a-z0-9-]+\.[a-z]{2,}\S*/i;

const SMALL = new Set(["the", "and", "for", "not", "are", "but", "its", "our", "one", "all", "any", "that", "this", "with", "from",
  "into", "than", "when", "which", "what", "who", "how", "has", "have", "can", "may", "must", "use", "used", "each", "only",
  "also", "such", "they", "their", "them", "was", "were", "been", "being", "does", "per", "via", "een", "het", "van", "voor",
  "niet", "met", "die", "dat", "aan", "bij", "als", "naar", "ook", "wordt", "worden", "zijn", "kan", "mag", "moet"]);

const lower = (s) => String(s || "").toLowerCase();

/** The words of `text` of 3 or more letters, lower case, without the small ones. */
export function contentWords(text) {
  return (lower(text).match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !SMALL.has(w));
}

/** writingProblems with one argument, for Python (engine.py calls a function with one JSON value). */
export function check({ text, field = "usage", lang = "en", known = [] }) {
  const words = new Set(known);
  return writingProblems(text, { field, lang, known: (w) => words.has(w) });
}

/** `text` in lower case, with one space between words and without the punctuation at its end. */
export function normalised(text) {
  return lower(text).replace(/\s+/g, " ").replace(/[\s.;:!]+$/, "").trim();
}

/** What makes `text` less clear (see the top of this file): [{rule, level, why}]. */
export function writingProblems(text, { field = "usage", lang = "en", known = () => false } = {}) {
  const out = [];
  const s = String(text || "");
  if (!s.trim()) return out;
  const say = (rule, level, why) => out.push({ rule, level, why });
  const language = (lang || "en").split("-")[0].toLowerCase();

  // A Markdown link in guidance is [text](url): that is a link, not a placeholder (link-in-text says so).
  const unlinked = s.replace(/\[[^\]]*\]\([^)]*\)/g, "");
  const placeholder = PLACEHOLDER.map((re) => unlinked.match(re)).find(Boolean);
  if (placeholder) say("placeholder", ERROR, `"${placeholder[0].trim()}" is still a placeholder: fill it in, or leave the text out`);

  if (TO_AN_AI.some((re) => re.test(s))) say("addressed-to-ai", WARNING, "it is written to an AI assistant; write about the business, in the third person, so it holds for people too");

  if (field !== "example") {
    // Shouting: a stressed word in capitals, "!!", or words in capitals one after the other ("DO NOT COUNT"),
    // at least two of them unknown: codes, names and abbreviations the vocabulary knows don't count ("UN ADR").
    const emphasis = (s.match(new RegExp(EMPHASIS.source, "g")) || []).find((w) => !known(w));
    const run = (s.match(/\b[A-Z][A-Z'’]+(?:\s+[A-Z][A-Z'’]+)+\b/g) || []).find((r) => r.split(/\s+/).filter((w) => w.length >= 3 && !known(w)).length >= 2);
    if (emphasis || run || /!!/.test(s)) {
      say("shouting", WARNING, `it ${emphasis ? `stresses "${emphasis}" in capitals` : run ? `has words in capitals ("${run}")` : 'uses "!!"'}; plain words are read the same, and AI assistants take capitals as more urgent than meant`);
    }
  }

  if ((field === "usage" || field === "guidance") && VAGUE[language]) {
    const m = s.match(VAGUE[language]);
    if (m) say("vague-modality", WARNING, `"${m[0]}" leaves it open whether it holds; say "must", "use … for …", or when it doesn't apply`);
  }

  if (field === "usage" && REASON[language] && !REASON[language].test(s) && !ASKING.test(s)) {
    say("missing-reason", INFO, `it gives no reason ("because …"); with the reason, people and AI assistants can tell when it applies`);
  }

  if ((field === "usage" || field === "scope") && LINK.test(s)) {
    say("link-in-text", WARNING, "it has a web address; put links under Links to other vocabularies (rdfs:seeAlso), and say in words what the page tells");
  }

  if (field === "definition" && (/\bnot to be confused\b|\bniet te verwarren\b/i.test(s) || /(?:^|[.;]\s+)(?:use|gebruik)\s/i.test(s)
      || /\b(?:use|gebruik)\b[^.]{1,60}\b(?:instead|rather than|in plaats van)\b/i.test(s))) {
    say("use-in-definition", WARNING, "the definition says how to use the term or what not to confuse it with; move that to a usage rule or the scope note, so the definition says what it is");
  }
  if (field === "usage" && /^\s*(?:covers|includes|excludes|omvat|bevat|valt (?:niet )?onder)\b/i.test(s)) {
    say("wrong-field", INFO, "it says what the term covers: that is the scope note's");
  }
  if (field === "scope" && /^\s*(?:use(?! for\b)|do not|don't|never|always|count|gebruik|tel)\b/i.test(s)) {
    say("wrong-field", INFO, "it tells what to do: that is a usage rule; the scope note says what the term covers");
  }
  return out;
}

const WORDS = /(?:[\p{L}\p{N}_]|['-])+/gu;
const IS_WORD = /[\p{L}\p{N}_]/u;
/** Whether `text` has `name` (or its plural with s) as a whole word, ignoring case. */
function usesName(text, name) {
  const t = text.toLowerCase(), n = name.toLowerCase();
  const word = (k) => k >= 0 && k < t.length && IS_WORD.test(t[k]);
  for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + 1)) {
    if (word(i - 1)) continue;
    const end = i + n.length;
    if (!word(end) || (t[end] === "s" && !word(end + 1))) return true;
  }
  return false;
}

/** Whether a definition explains `name` with itself: it is in its first words. Further on it may be part of another
 * name, such as "pallet jack". For the check circular-definition, and the help on the form. */
export function isCircular(name, definition) {
  const n = name.trim() ? name.trim().split(/\s+/).length : 0;
  const start = (definition.match(WORDS) || []).slice(0, n + 3).join(" ");
  return [...name].length >= 3 && usesName(start, name);
}
