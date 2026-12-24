// The answers to the terms that data asks for: data/<source>.answers.json, one file per data source, beside its pinned
// manifest (answers.py, which says what is in it). An answer is a term ({asked, term}) or a no ({asked, no}), and is to
// the words of the request: when those change, or the term is gone, the request is open again.
//
//   isAnswersPath(path)          whether a file of the project holds answers
//   answersPath(source)          "data/logistics-mart.answers.json"
//   readAnswers(text)            {request id: {asked, term | no}}; {} for no text, or one that can't be read
//   answersText(answers)         the file's text, exactly as termloom writes it; null when there are none
//   withAnswer(text, request, answer)   the text with one answer more ({term} or {no}), or with null one fewer
//   answerTo(answers, wanted, standing) the answer to a request of a manifest, or null while it is open
//
// Pure.

const FILE = /^data\/([A-Za-z0-9][A-Za-z0-9._-]*)\.answers\.json$/;

export const isAnswersPath = (path) => FILE.test(path);
export const answersPath = (source) => `data/${source}.answers.json`;
/** The source whose answers a file holds. */
export const sourceOf = (path) => (FILE.exec(path) || [])[1] || "";

/** What a request goes by: the producer's name for the table or column, or else its name in the database. */
export const requestId = (wanted) => wanted.id || wanted.column || wanted.table || "";

export function readAnswers(text) {
  if (!text) return {};
  try {
    const found = JSON.parse(text);
    return found && typeof found === "object" && !Array.isArray(found) ? found : {};
  } catch { return {}; } // the checks say so (data-answers)
}

export function answersText(answers) {
  const keys = Object.keys(answers).sort();
  if (!keys.length) return null;
  const tidy = (a) => Object.fromEntries(["asked", "term", "no"].filter((f) => f in a).map((f) => [f, a[f]]));
  return JSON.stringify(Object.fromEntries(keys.map((k) => [k, tidy(answers[k])])), null, 1) + "\n";
}

export function withAnswer(text, request, answer) {
  const { [request.id]: _, ...others } = readAnswers(text);
  return answersText(answer ? { ...others, [request.id]: { asked: request.description, ...answer } } : others);
}

/** @param {(iri: string) => string} standing what an answered term is now: itself, what replaced it, or "" */
export function answerTo(answers, wanted, standing) {
  const a = (answers || {})[requestId(wanted)];
  if (!a || a.asked !== (wanted.description || "")) return null;
  if (a.no) return { no: a.no };
  const term = a.term ? standing(a.term) : "";
  return term ? { term } : null;
}
