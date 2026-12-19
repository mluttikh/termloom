// The theme switch's script (index.html, and the website's base.html): a chosen theme turns the stylesheets'
// dark-mode blocks on or off, is remembered, and is announced; without a choice the computer's theme is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../../src/termloom/editor/index.html", import.meta.url), "utf8");
const SCRIPT = html.match(/<script>(\(function \(\) \{[\s\S]*?\}\)\(\);)<\/script>/)[1];

function page({ stored = null, readable = true } = {}) {
  const attrs = new Map(), classes = new Set(), events = [], listeners = {};
  const media = { mediaText: "(prefers-color-scheme: dark)" };
  const other = { mediaText: "(max-width: 600px)" };
  const sheet = { href: "http://x/assets/style.css", get cssRules() { if (!readable) throw new Error("SecurityError"); return [{ media }, { media: other }, {}]; } };
  const store = new Map(stored ? [["termloom-theme", stored]] : []);
  const g = {
    document: { styleSheets: [sheet], documentElement: { classList: { add: (c) => classes.add(c) }, style: {},
      setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k) } },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    addEventListener: (type, f) => { listeners[type] = f; },
    dispatchEvent: (e) => events.push(e.type),
    Event: class { constructor(type) { this.type = type; } },
  };
  g.window = g;
  new Function(...Object.keys(g), SCRIPT)(...Object.values(g));
  return { g, attrs, classes, events, media, other, store, listeners, root: g.document.documentElement };
}

test("without a choice, the computer's theme is used", () => {
  const p = page();
  assert.ok(p.classes.has("js"));
  assert.equal(p.media.mediaText, "(prefers-color-scheme: dark)");
  assert.equal(p.attrs.has("data-theme"), false);
  assert.equal(p.g.termloomTheme(), "");
});

test("a remembered choice applies before the page is drawn", () => {
  const dark = page({ stored: "dark" });
  assert.equal(dark.media.mediaText, "all");
  assert.equal(dark.attrs.get("data-theme"), "dark");
  assert.equal(dark.root.style.colorScheme, "dark");
  const light = page({ stored: "light" });
  assert.equal(light.media.mediaText, "not all");
  assert.equal(light.other.mediaText, "(max-width: 600px)"); // other blocks stay as they are
});

test("choosing a theme remembers it, applies it and says so; choosing none goes back", () => {
  const p = page();
  assert.equal(p.g.termloomTheme("dark"), "dark");
  assert.equal(p.store.get("termloom-theme"), "dark");
  assert.equal(p.media.mediaText, "all");
  assert.deepEqual(p.events, ["termloom-theme"]);
  assert.equal(p.g.termloomTheme(""), "");
  assert.equal(p.store.has("termloom-theme"), false);
  assert.equal(p.media.mediaText, "(prefers-color-scheme: dark)");
  assert.equal(p.attrs.has("data-theme"), false);
  assert.equal(p.g.termloomTheme("purple"), ""); // not a theme
});

test("a choice made in another tab applies here too", () => {
  const p = page();
  p.store.set("termloom-theme", "light");
  p.listeners.storage({ key: "termloom-theme" });
  assert.equal(p.media.mediaText, "not all");
  assert.deepEqual(p.events, ["termloom-theme"]);
});

test("where the stylesheet can't be read (a website opened from its files), the switch steps aside", () => {
  const p = page({ stored: "dark", readable: false });
  assert.equal(p.g.termloomTheme.locked, true);
  assert.equal(p.attrs.has("data-theme"), false);
  assert.equal(p.g.termloomTheme("dark"), "");
});
