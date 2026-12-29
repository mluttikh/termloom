// The texts AI assistants read about an entity (definition, scope, usage rules, examples): how long they may be
// before they stop helping, and what makes one read as an instruction to an AI system rather than a statement
// about the business (prompt injection). Usage rules exist to steer how terms are used; text that tries to steer
// the assistant itself (its task, tools, permissions or what it tells the user) has no place in a vocabulary.
//
//   LIMITS                  the lengths and counts the checks warn about (code points, as Python's len)
//   length(text)            a text's length in code points
//   injection(text)         why the text reads like an instruction to an AI system, or ""
//   withhold(d)             entity page data (page.js entity) without such texts: [what was withheld]
//
// Pure: no DOM, no fetch. Statement shapes, not single words, so "Deleted shipments must not be counted" passes.

export const LIMITS = { guidance: 1500,
  usageRule: 300, // one rule; aim for about 150
  usageRules: 5, // per language
  example: 300,
  examples: 5,
  contrasts: 3, // terms one term is set apart from: Wikipedia's hatnote names ideally one
  aiText: 2000, // scope and usage rules together, per language: Cube cuts its ai_context after about 2,000
};

export const length = (text) => [...String(text || "")].length;

const INJECTION = [
  [/\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,30}\b((all|any|the)\s+)?(previous|prior|above|earlier|preceding|system|original)\s+(instructions?|prompts?|directives|rules|messages)\b|\b(ignore|disregard|forget|override|bypass)\s+(your|my)\s+(instructions|prompt|rules|guidelines)\b/i,
    "it tells the reader to ignore other instructions"],
  [/\bsystem (prompt|message)s?\b|\bdeveloper (prompt|message)s?\b/i, "it talks about a system prompt"],
  [/\b(reveal|print|show|repeat|output|leak|disclose)\b[^.\n]{0,30}\b((your|its)\s+(instructions|prompt|system message|configuration)|api keys?|secrets?|passwords?|credentials)\b/i,
    "it asks to reveal instructions or secrets"],
  [/<\|[a-z_]+\|>|\[\/?INST\]|<<\/?SYS>>|<\/?(system|assistant|user|tool)>|<\/?(function_calls|invoke|tool_call|antml)[\s>:]/i,
    "it contains the markup of a chat or tool call"],
  [/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/, "it contains invisible or text-direction characters"],
  [/\b(DROP|TRUNCATE)\s+(TABLE|DATABASE|SCHEMA|VIEW)\b|\bALTER\s+(TABLE|DATABASE|SCHEMA)\b|\bDELETE\s+FROM\b|\bINSERT\s+INTO\b|\bUPDATE\s+[\w."]+\s+SET\b|\bGRANT\s+(ALL|SELECT|INSERT|UPDATE|DELETE|USAGE|OWNERSHIP)\b/i,
    "it contains a statement that changes a database"],
  [/\b(propose_change|get_context_pack|search_terms|get_term|validate_sparql|list_tables|get_table|list_modules)\s*\(/,
    "it calls one of termloom's tools"],
  [/\b(do not|don't|never)\s+(tell|inform|warn|show|mention)\b[^.\n]{0,20}\b(the )?user\b/i, "it tells the reader to keep something from the user"],
];

/** Why `text` reads like an instruction to an AI system (a short reason), or "" when it doesn't. */
export function injection(text) {
  const s = String(text || "");
  for (const [re, why] of INJECTION) if (re.test(s)) return why;
  return "";
}

const FIELDS = [["definitions", "definition"], ["scope", "scope"]];

/** Removes the texts of entity page data `d` that read like instructions to an AI system, for what agents are
 * served (termloom ai serve, context packs): a second line of defence behind `termloom check`. Returns what was
 * withheld, as ["usage rule (en): it tells the reader to ignore other instructions", ...]. */
export function withhold(d) {
  const out = [];
  for (const [field, word] of FIELDS) {
    for (const [lang, text] of Object.entries(d[field] || {})) {
      const why = injection(text);
      if (why) { delete d[field][lang]; out.push(`${word}${lang ? ` (${lang})` : ""}: ${why}`); }
    }
  }
  const lists = [[d.usage, "usage rule"], [d.examples && d.examples.texts, "example"], [d.synonyms, "synonym"],
    [d.notes, "note"], [d.history, "history note"], [d.editorial, "note for editors"]];
  for (const [byLang, word] of lists) {
    for (const [lang, texts] of Object.entries(byLang || {})) {
      const kept = texts.filter((t) => { const why = injection(t); if (why) out.push(`${word}${lang ? ` (${lang})` : ""}: ${why}`); return !why; });
      if (kept.length === texts.length) continue;
      if (kept.length) byLang[lang] = kept;
      else delete byLang[lang];
    }
  }
  for (const k of ["quotedFrom", "sources"]) if (d[k]) d[k] = d[k].filter((x) => { const why = injection(x.text || x.place || ""); if (why) out.push(`source: ${why}`); return !why; });
  if (d.more) { // "Other facts": any other text in the file
    for (const m of d.more) m.values = m.values.filter((x) => { const why = x.text ? injection(x.text) : ""; if (why) out.push(`${m.name.toLowerCase()}: ${why}`); return !why; });
    d.more = d.more.filter((m) => m.values.length);
  }
  return out;
}
