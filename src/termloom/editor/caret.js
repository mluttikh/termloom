// Where a character of a text area is on the screen, so that a list (the [[ completion) can open beside the caret.
// A text area doesn't say where its characters are, so a copy of it (a mirror: an invisible element with the same
// font, size, padding and wrapping) is given the text up to that character and a marker after it.

const COPIED = ["boxSizing", "width", "height", "overflowX", "overflowY", "borderTopWidth", "borderRightWidth", "borderBottomWidth",
  "borderLeftWidth", "borderStyle", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "fontStyle", "fontVariant",
  "fontWeight", "fontStretch", "fontSize", "fontSizeAdjust", "lineHeight", "fontFamily", "textAlign", "textTransform",
  "textIndent", "textDecoration", "letterSpacing", "wordSpacing", "tabSize", "whiteSpace", "wordWrap", "overflowWrap", "wordBreak"];

/** The point of character `index` of `area`, in the page's coordinates (as getBoundingClientRect plus the scroll):
 * {left, top, height}. */
export function caretPoint(area, index) {
  const mirror = document.createElement("div");
  const style = getComputedStyle(area);
  for (const p of COPIED) mirror.style[p] = style[p];
  Object.assign(mirror.style, { position: "absolute", visibility: "hidden", top: "0", left: "-9999px", whiteSpace: "pre-wrap", overflowWrap: "break-word" });
  mirror.textContent = area.value.slice(0, index);
  const marker = document.createElement("span");
  marker.textContent = area.value.slice(index) || ".";
  mirror.append(marker);
  document.body.append(mirror);
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
  const top = marker.offsetTop - area.scrollTop, left = marker.offsetLeft - area.scrollLeft;
  mirror.remove();
  const box = area.getBoundingClientRect();
  return { left: box.left + window.scrollX + left, top: box.top + window.scrollY + top, height: lineHeight };
}
