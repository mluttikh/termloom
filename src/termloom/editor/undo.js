// Undoing a change that is in several files at once, such as another identifier, a merge or a move: together or not at all.
//
//   remembered(store)             what was done in this tab, oldest first: [{ label, back, files: [{ path, before, after }] }]
//   remember(store, done)         one more; forget(store, keep) leaves out those that keep(done) is false for
//   canUndo(done, now)            whether every file still is as it was left: now(path) gives its text, or null
//   undoSet(start, files, parts)  without such a memory: the changed files that go back together with the file `start`, so that
//                                 nothing refers to what isn't there. files: {path: { was, now }}; parts(text) says what a text
//                                 describes and what it refers to: { has: Set, uses: Set }
//
// Pure, apart from the store it is given (sessionStorage: a tab that loads again still knows).

const KEY = "termloom-done";
const MOST = 20;
let kept = null; // also here: the browser's store may be full, or closed

export function remembered(store) {
  if (kept) return kept;
  try { kept = JSON.parse(store.getItem(KEY) || "[]"); } catch { kept = []; }
  return kept;
}

function put(store, list) {
  kept = list.slice(-MOST);
  try { store.setItem(KEY, JSON.stringify(kept)); } catch { try { store.removeItem(KEY); } catch { /* private mode */ } }
}

export const remember = (store, done) => put(store, [...remembered(store), done]);
export function forget(store, keep) {
  const left = remembered(store).filter(keep);
  if (left.length !== remembered(store).length) put(store, left);
}

export const canUndo = (done, now) => done.files.every((f) => now(f.path) === f.after);

export function undoSet(start, files, parts) {
  const empty = { has: new Set(), uses: new Set() };
  const of = new Map([...files].map(([path, f]) => [path, { was: f.was ? parts(f.was) : empty, now: f.now ? parts(f.now) : empty }]));
  const some = (a, b) => [...a].some((x) => b.has(x));
  const out = new Set([start]);
  for (let size = 0; size !== out.size;) {
    size = out.size;
    const mine = [...out].map((p) => of.get(p)).filter(Boolean);
    const had = new Set(mine.flatMap((x) => [...x.was.has])), has = new Set(mine.flatMap((x) => [...x.now.has]));
    const about = new Set([...had, ...has]);
    const gone = new Set([...has].filter((x) => !had.has(x))); // new: no longer there once this is undone
    const needs = new Set(mine.flatMap((x) => [...x.was.uses]));
    for (const [path, x] of of) {
      if (out.has(path)) continue;
      const usesGone = [...x.now.uses].some((v) => gone.has(v) && !x.was.uses.has(v));
      const needed = [...x.was.has].some((v) => needs.has(v) && ![...of.values()].some((y) => y.now.has.has(v)));
      if (some(x.was.has, about) || some(x.now.has, about) || usesGone || needed) out.add(path);
    }
  }
  return [...out];
}
