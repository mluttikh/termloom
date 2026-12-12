// Small helpers for building the editor's screens: elements, messages and copies of plain data.

export const $ = (sel) => document.querySelector(sel);

/** An element: h("a", { href, onclick }, "text", child, [more children]). */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

export const clone = (x) => JSON.parse(JSON.stringify(x));

/** A short message at the bottom that disappears by itself. */
export function toast(text) {
  const t = $("#ed-toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 3000);
}

/** A message under the top bar that stays until the next one (text, or a list of elements). */
export function notice(text, error = false) {
  const n = $("#ed-notice");
  n.replaceChildren(...(Array.isArray(text) ? text : [text || ""]));
  n.className = "ed-notice" + (error ? " error" : "");
  n.setAttribute("role", error ? "alert" : "status");
  n.hidden = !text;
}

/** What went wrong, in plain words, for an error from saving, loading or GitHub: what to do about it rather
 * than a status code. The raw message is kept for "Details" (failed). */
export function plainError(e) {
  const raw = String((e && e.message) || e || "");
  if (e && e.name === "ConflictError") return raw; // already written for people (backends.js)
  if (e instanceof TypeError && /fetch|network|load failed/i.test(raw)) return "The connection failed. Check your internet connection and try again.";
  const status = e && e.status;
  if (status === 401) return "Your sign-in has expired. Sign in again; your changes are kept.";
  if (status === 403 && /rate limit/i.test(raw)) return "GitHub is limiting requests for a while. Wait a few minutes and try again.";
  if (status === 403) return "Your account isn't allowed to do this here. Ask a maintainer for access.";
  if (status === 404) return "It wasn't found: it may have been moved or deleted. Reload the editor and try again.";
  if (status === 422) return "GitHub didn't accept the change. Reload the editor and try again.";
  if (status >= 500) return "The server had a problem. Try again in a minute.";
  return raw;
}

/** notice() for a failure: "<what>. <plainError>", with the raw message under Details when it says more. */
export function failed(what, e) {
  const plain = plainError(e);
  const raw = String((e && e.message) || e || "");
  const parts = [`${what}. ${plain}`];
  if (raw && raw !== plain) parts.push(" ", h("details", { class: "ed-details" }, h("summary", {}, "Details"), h("code", {}, raw)));
  notice(parts, true);
}

/** "3 March 2026", or "today" / "yesterday". */
export function day(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const today = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(d, today)) return "today";
  if (same(d, new Date(today.getTime() - 864e5))) return "yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}
