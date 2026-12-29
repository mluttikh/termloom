// What waits for a decision, and for how long: open suggestions (feedback issues) and pull requests, in
// working days. The same as waiting.py (termloom github waiting), for the Workspace when the editor talks to
// GitHub itself; `termloom edit` asks waiting.py.

const DECIDED = new Set(["accepted", "wontfix", "duplicate", "invalid"]); // decided: it waits on others now
const DAY = 86400000;

/** Working days (Monday to Friday) after `start`, up to and including `end` (dates as "YYYY-MM-DD"). */
export function workingDays(start, end) {
  const a = Date.parse(start.slice(0, 10) + "T00:00:00Z"), b = Date.parse(end.slice(0, 10) + "T00:00:00Z");
  if (!(b > a)) return 0;
  const days = Math.round((b - a) / DAY);
  let count = Math.floor(days / 7) * 5;
  for (let i = 1; i <= days % 7; i++) {
    const wd = new Date(a + i * DAY).getUTCDay();
    if (wd !== 0 && wd !== 6) count++;
  }
  return count;
}

const labelNames = (x) => (x.labels || []).map((l) => (typeof l === "string" ? l : l.name));

function moduleOf(labels, modules) {
  const ids = new Set(modules.map((m) => m.id));
  const found = labels.filter((l) => l.startsWith("module:") && ids.has(l.slice(7))).map((l) => l.slice(7));
  return found.length === 1 ? found[0] : "";
}

/** From GitHub's issues (labelled feedback) and pull requests: what waits, longest first, as
 * waiting.py's Waiting.to_dict() gives it. */
export function waitingItems(issues, pulls, modules, today) {
  const out = [];
  const add = (x, kind) => {
    const labels = labelNames(x), created = x.created_at.slice(0, 10);
    out.push({ number: x.number, kind, title: x.title || "", url: x.html_url || "", created,
      days: workingDays(created, today), module: moduleOf(labels, modules), labels });
  };
  for (const i of issues) if (!i.pull_request && !labelNames(i).some((l) => DECIDED.has(l))) add(i, "suggestion");
  for (const p of pulls) if (!p.draft) add(p, "pull request");
  return out.sort((a, b) => b.days - a.days || a.number - b.number);
}
