// network.html: loads the Network's data (network/data.js calls TermloomNetwork(data)) with a <script>
// tag, so it also works on a site opened from disk, and shows it (editor/networkview.js).
const box = document.getElementById("net-box");
const root = box ? box.dataset.root || "" : "";
window.TermloomNetwork = (data) => {
  box.replaceChildren(__m_networkview.networkView(data, data.xy, { href: (i) => (data.urls[i] ? root + data.urls[i] : null) }));
};
if (box) {
  const s = document.createElement("script");
  s.src = `${root}network/data.js?v=${document.body.dataset.v || ""}`;
  s.onerror = () => { box.innerHTML = '<p class="muted">The network has nothing to show yet.</p>'; };
  document.head.append(s);
}
