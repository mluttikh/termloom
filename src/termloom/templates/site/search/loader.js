// Loads the search index's files (search/<name>.js) as they are needed, with a <script> tag, so the search
// also works on a site opened from disk. Each file calls TermloomShard(name, data).
const root = document.body.dataset.root || "";
const files = new Map(); // name -> promise of its data
const waiting = new Map(); // name -> resolve
window.TermloomShard = (name, data) => {
  const done = waiting.get(name);
  waiting.delete(name);
  if (done) done(data);
  else files.set(name, Promise.resolve(data));
};
function load(name) {
  if (!files.has(name)) {
    files.set(name, new Promise((resolve, reject) => {
      waiting.set(name, resolve);
      const s = document.createElement("script");
      s.src = `${root}search/${name}.js?v=${document.body.dataset.v || ""}`; // ?v=: see code_version in site_html.py
      s.onload = () => s.remove();
      s.onerror = () => { s.remove(); files.delete(name); waiting.delete(name); reject(new Error(`The search index has no ${name}`)); };
      document.head.append(s);
    }));
  }
  return files.get(name);
}
window.TermloomSearch = { search: (text, limit) => __m_sitesearch.search(text, load, limit) };
