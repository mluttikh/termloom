// map.html: loads the map's data (map/terms.js or map/classes.js, each calls TermloomMap(tree)) with a
// <script> tag, so the map also works on a site opened from disk, and shows it (editor/mapview.js).
// The address says what to show: #terms or #classes, &m=<module> to start in a module or &at=<page> at an
// entity (its page's address, as in data.urls), and &colour=<mode> (map.js MODES) to colour by.
const box = document.getElementById("map-box");
const root = box ? box.dataset.root || "" : "";
function show() {
  if (!box) return;
  const params = new URLSearchParams(location.hash.slice(1));
  const what = params.has("classes") ? "classes" : "terms";
  for (const a of document.querySelectorAll(".map-what a")) a.setAttribute("aria-current", String(a.dataset.what === what));
  window.TermloomMap = (data) => {
    const at = params.get("at") ? data.urls.indexOf(params.get("at")) : -1;
    const start = at >= 0 ? at : params.get("m") && data.modules[params.get("m")] !== undefined ? data.modules[params.get("m")] : 0;
    box.replaceChildren(__m_mapview.mapView(data, { start, noun: what, colour: params.get("colour") || "", href: (i) => (data.urls[i] ? root + data.urls[i] : null) }));
  };
  document.getElementById("map-data")?.remove();
  const s = document.createElement("script");
  s.id = "map-data";
  s.src = `${root}map/${what}.js?v=${document.body.dataset.v || ""}`;
  s.onerror = () => { box.innerHTML = '<p class="muted">The map has nothing to show yet.</p>'; };
  document.head.append(s);
}
window.addEventListener("hashchange", show);
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show);
else show();
