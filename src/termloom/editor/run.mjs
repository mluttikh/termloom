// One of the editor's modules, for termloom's Python code where mini-racer has no build (engine.py):
// `node run.mjs <module>` loads editor/<module>.js and answers one JSON request per line, {fn, arg}, with
// one line, {value} or {error}. The module keeps what a call loaded for the next calls.
import readline from "node:readline";

const mod = await import(new URL(`./${process.argv[2]}.js`, import.meta.url));
const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of lines) {
  if (!line.trim()) continue;
  let out;
  try {
    const { fn, arg } = JSON.parse(line);
    out = { value: (await mod[fn](arg)) ?? null };
  } catch (e) {
    out = { error: (e && e.message) || String(e) };
  }
  process.stdout.write(JSON.stringify(out) + "\n");
}
