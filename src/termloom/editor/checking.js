// The checks (checks.js) on the project as it is now, run in a worker, and what they found.

import { usedBy, usesOf } from "./datause.js";
import { facetRows as tableRows } from "./facets.js";
import { facetHash } from "./nav.js";
import { plural, whyLink } from "./parts.js";
import { changed, checksRun, dataUse, externalTexts, feedback, guideFiles, module, moduleTitle, O, provenance, questionResults, S,
  setState, testCards, V } from "./state.js";
import { $, h, notice } from "./ui.js";

/** The status bar's right end: how many terms, classes and properties of the module have problems, as a link to
 * them (the checks run in a worker, so this comes a moment later). */
export function statusChecks() {
  const a = $("#ed-sb-checks");
  if (!module) { a.hidden = true; return; }
  const m = module, at = V.version;
  projectChecks().then((r) => {
    if (!r || m !== module || at !== V.version) return;
    const rows = currentRows(r.issues).filter((x) => x.module === m && x.problems.some((p) => p.severity === "error" || p.severity === "warning"));
    const errors = rows.some((x) => x.problems.some((p) => p.severity === "error"));
    a.textContent = rows.length ? `${plural(rows.length, "problem")} to fix in ${moduleTitle(m)}` : `No problems in ${moduleTitle(m)}`;
    a.href = "#" + facetHash({ title: `${moduleTitle(m)}: problems to fix`, filters: { module: [m], severity: ["error", "warning"] } });
    a.className = rows.length ? (errors ? "bad" : "warn") : "";
    a.hidden = false;
  });
}

/** Why data that uses an entity stops it being deleted (validate's data-missing), or null. */
export function dataVerdict(v, name) {
  const found = usesOf(dataUse, v);
  if (!found.length) return null;
  return { ok: false, reason: `${found.map((u) => usedBy(u)).join("; ")} still ${found.length === 1 && found[0].count === 1 ? "uses" : "use"} "${name}". Deprecate it instead, so the data team learns what to use in its place.` };
}
let checksWorker = null;
/** @type {any} */
let rulesInfo = null; // rules.json: what each rule means
/** What a rule means, once loadRules has read them. */
export const ruleMeaning = (id) => rulesInfo?.[id]?.what ?? null;
let rowsCache = null; // { version, issues, changed, rows }

/** The engine's problems with the files as they are now, and each module's readiness (checks.js, in a
 * worker): {issues, readiness}, the same as `termloom validate` finds, except the checks that need other
 * tools (SHACL, competency questions' queries). Null if the browser can't run it. */
export function projectChecks() {
  if (checksRun && checksRun.version === V.version) return checksRun.promise;
  const shapeDirs = ((S.shapes && S.shapes.dirs) || []).map((d) => d + "/");
  const files = {}, shapes = {};
  for (const [p, f] of V.files) (shapeDirs.some((d) => p.startsWith(d)) ? shapes : files)[p] = f.text;
  const payload = { settings: S, files, external: externalTexts, questions: questionResults, tests: testCards, provenance, shapes, data: dataUse, guideFiles: Object.fromEntries(guideFiles) };
  // One try in the worker; null when it fails (said in the console, so it can be looked into). A worker
  // that crashed is replaced, and a failure is tried once more before the page says so.
  const once = () => new Promise((resolve) => {
    try {
      if (!checksWorker) checksWorker = new Worker("checks-worker.js", { type: "module" });
      const worker = checksWorker;
      const id = `${Date.now()}-${Math.random()}`;
      const done = (result, why) => {
        worker.removeEventListener("message", answer);
        worker.removeEventListener("error", crashed);
        if (why) console.warn(`termloom: the checks could not run: ${why}`);
        resolve(result);
      };
      const answer = (e) => { if (e.data.id === id) done(e.data.error ? null : e.data.result, e.data.error); };
      const crashed = (e) => {
        if (checksWorker === worker) { worker.terminate(); checksWorker = null; }
        done(null, (e && e.message) || "the worker stopped");
      };
      worker.addEventListener("message", answer);
      worker.addEventListener("error", crashed);
      worker.postMessage({ id, payload });
    } catch (err) {
      console.warn(`termloom: the checks could not run: ${err.message || err}`);
      resolve(null);
    }
  });
  const promise = once().then((result) => (result === null ? once() : result));
  const run = { version: V.version, promise };
  promise.then((result) => {
    run.result = result; // for what needs it at once: the Ready for AI facet
    if (result === null && checksRun === run) setState({ checksRun: null }); // not kept: the next page tries again
  });
  setState({ checksRun: run });
  return promise;
}

export async function loadRules() {
  if (!rulesInfo) rulesInfo = await fetch("rules.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return rulesInfo;
}

/** The Facet table's rows for the files as they are now (kept until a file, the problems or the changes change). */
export function currentRows(issues) {
  const c = rowsCache;
  const ai = checksRun && checksRun.version === V.version && checksRun.result ? checksRun.result.ai : null;
  if (c && c.version === V.version && c.issues === issues && c.changed === changed && c.feedback === feedback && c.ai === ai) return c.rows;
  const rows = tableRows(V, O, { issues: issues || [], feedback, changed: new Set(changed.keys()), ai });
  rowsCache = { version: V.version, issues, changed, feedback, ai, rows };
  return rows;
}

/** After a save: the problems the checks find in the saved files, as a notice. They run in a worker, so the
 * save itself isn't held up; a later save reports for itself. */
let reports = 0;
export function reportChecks(paths) {
  const mine = ++reports;
  projectChecks().then((r) => {
    if (!r || mine !== reports) return;
    const found = r.issues.filter((i) => paths.includes(i.file) && i.severity !== "info"); // a suggestion is no problem
    if (found.length) notice([`Saved, but the checks found ${found.length} problem(s): `, h("ul", {}, found.map((i) => h("li", {}, i.message, whyLink(i.rule))))], found.some((i) => i.severity === "error"));
  });
}

/** The shape files, {path: {triples, prefixes}}. */
export function shapeFiles() {
  const dirs = ((S.shapes && S.shapes.dirs) || ["shapes"]).map((d) => d + "/");
  return Object.fromEntries([...V.files].filter(([p, f]) => !f.error && dirs.some((d) => p.startsWith(d))).map(([p, f]) => [p, f]));
}
