// Zooming with the hand, the same in the Connections picture, the Map and the Network (and in the website's
// bundles of the last two): Ctrl or ⌘ and the wheel, a pinch on a trackpad (browsers send it as Ctrl and the
// wheel; Safari as gesture events) and two fingers on a touch screen. The wheel alone scrolls the page, as
// everywhere. Buttons always do the same: a pinch needs an alternative with one finger (WCAG 2.5.1).

/** How much one turn of the wheel zooms: a trackpad's small steps count more than a mouse's notch, which is 22%. */
export function wheelFactor({ deltaY, deltaMode = 0 }) {
  const by = deltaY * (deltaMode ? 16 : 1) * 0.01;
  return Math.exp(-Math.max(-0.2, Math.min(0.2, by)));
}

/** Call zoom(factor, x, y) for each gesture on `el`, with the place in it the fingers or pointer are at. began():
 * two fingers are down, so a drag that the first one started is none. */
export function zoomGestures(el, zoom, began = () => {}) {
  const at = (x, y) => { const r = el.getBoundingClientRect(); return [x - r.left, y - r.top]; };
  el.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoom(wheelFactor(e), ...at(e.clientX, e.clientY));
  }, { passive: false });
  let apart = 0, scale = 1;
  const fingers = (e) => {
    const [a, b] = e.touches;
    return { d: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
  };
  el.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 2) { apart = 0; return; }
    e.preventDefault();
    apart = fingers(e).d;
    began();
  }, { passive: false });
  el.addEventListener("touchmove", (e) => {
    if (!apart || e.touches.length !== 2) return;
    e.preventDefault();
    const { d, x, y } = fingers(e);
    zoom(d / apart, ...at(x, y));
    apart = d;
  }, { passive: false });
  for (const ev of ["touchend", "touchcancel"]) el.addEventListener(ev, (e) => { if (e.touches.length < 2) apart = 0; });
  // Safari on a Mac. On an iPhone these come with the touches above, which then do the work.
  el.addEventListener("gesturestart", (e) => { e.preventDefault(); scale = 1; });
  el.addEventListener("gesturechange", (e) => {
    e.preventDefault();
    if (!apart) zoom(e.scale / scale, ...at(e.clientX, e.clientY));
    scale = e.scale;
  });
}
