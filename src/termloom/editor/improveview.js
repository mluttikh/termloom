// "Improve this article" on an article's page (the website): app.js loads this (as assets/improve.js) at the first click
// on the button. Every part that can be changed gets a button; its text opens in a dialog with a preview, and goes to the
// feedback form when the site has the feedback bot, else to GitHub's form. When the texts can't be read (a site opened from
// disk), the button's own address opens: the article on GitHub.
import { ARTICLE_TEXT, fenced, formUrl, previewHtml, problemWith } from "./improve.js";

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}

let stop = null; // ends choosing a part

/** The feedback form (feedback-form.html) with the change in it: the reader adds why and a name. As it was when closed. */
function sendByBot(before, after) {
  const form = /** @type {any} */ (document.getElementById("fb-form")), dialog = document.getElementById("fb-dialog");
  const other = form.querySelector(".fb-alt");
  const words = form.elements.proposed.closest("label"), was = { field: form.elements.field.value, current: form.dataset.current };
  /** @type {HTMLElement} */ (document.querySelector('[data-fb-open="change"]')).click();
  form.elements.field.value = ARTICLE_TEXT;
  form.elements.proposed.value = fenced(after);
  form.dataset.current = fenced(before);
  words.hidden = true;
  if (other) other.hidden = true; // GitHub's form wouldn't have the change
  form.elements.why.focus();
  dialog.addEventListener("close", () => {
    form.elements.field.value = was.field;
    form.elements.proposed.value = "";
    form.dataset.current = was.current;
    words.hidden = false;
    if (other) other.hidden = false;
  }, { once: true });
}

function edit(before, d, whole) {
  const box = el("textarea", { rows: Math.min(16, Math.max(5, Math.ceil(before.length / 60) + before.split("\n").length)), spellcheck: "true", oninput: () => update() });
  box.value = before;
  const seen = el("div", { class: "article-body improve-preview", inert: true });
  const status = el("p", { class: "fb-status", role: "status", "aria-live": "polite" });
  const next = el("button", { type: "button", class: "btn primary", onclick: () => send() }, d.bot ? "Next: say why" : "Continue on GitHub");
  const dialog = el("dialog", { class: "fb-dialog sg-dialog", "aria-labelledby": "improve-heading" },
    el("div", { class: "fb-form" },
      el("div", { class: "fb-head" }, el("h2", { id: "improve-heading" }, "Improve this text"),
        el("button", { type: "button", class: "fb-close", "aria-label": "Close", onclick: () => dialog.close() }, "×")),
      el("p", { class: "muted small" }, "Nothing changes on the website until a maintainer accepts it."),
      el("label", {}, "The text",
        /\[\[/.test(before) ? el("span", { class: "muted" }, "What is between [[ and ]] is a link. You can change the words after the line |.") : null, box),
      el("p", { class: "label" }, "How it will read, roughly"), seen, status,
      el("div", { class: "fb-actions" }, next, el("button", { type: "button", class: "btn", onclick: () => dialog.close() }, "Cancel")),
      el("p", { class: "small improve-whole" }, el("a", { href: whole, target: "_blank", rel: "noopener" }, "Change the whole article on GitHub"))));
  const text = () => box.value.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
  function update() {
    const after = text(), problem = problemWith(before, after);
    if (after) seen.innerHTML = previewHtml(after); else seen.textContent = "This part is taken out of the article.";
    status.className = problem ? "fb-status error" : "fb-status";
    status.textContent = problem;
    next.disabled = !!problem || after === before.replace(/\s+$/, "");
  }
  function send() {
    const after = text();
    if (d.bot) { dialog.close(); stop(); sendByBot(before, after); return; }
    const url = formUrl(d.gh, before, after);
    if (!url) {
      status.className = "fb-status error";
      status.textContent = "That is too long for GitHub's form. Change the text on GitHub instead.";
      return;
    }
    window.open(url, "_blank", "noopener");
    dialog.close();
    stop();
  }
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  update();
  box.focus();
}

/** @type {any} */ (window).termloomImprove = async (button) => {
  if (stop) { stop(); return; }
  const d = button.dataset, whole = button.href;
  const parts = await fetch(d.parts).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.statusText))));
  const body = document.querySelector(".article-page .article-body");
  const targets = /** @type {HTMLElement[]} */ ([...body.querySelectorAll("[data-part]")]).filter((x) => parts[x.dataset.part] !== undefined);
  if (!targets.length) throw new Error("nothing to choose");
  const added = [];
  const bar = el("div", { class: "improve-bar", role: "region", "aria-label": "Improve this article" },
    el("p", { role: "status" }, el("strong", {}, "Click the text you want to change.")),
    el("a", { class: "small", href: whole, target: "_blank", rel: "noopener" }, "Change the whole article on GitHub"),
    el("button", { type: "button", class: "btn", onclick: () => { stop(); button.focus(); } }, "Stop"));
  const choose = (target) => edit(parts[target.dataset.part], d, whole);
  const click = (ev) => {
    const target = ev.target.closest("[data-part]");
    if (!target || !targets.includes(target)) return;
    ev.preventDefault(); // a link in it doesn't open now
    choose(target);
  };
  const key = (ev) => { if (ev.key === "Escape" && !document.querySelector("dialog[open]")) { stop(); button.focus(); } };
  stop = () => {
    stop = null;
    bar.remove();
    for (const x of added) x.remove();
    body.classList.remove("improving");
    body.removeEventListener("click", click);
    document.removeEventListener("keydown", key);
  };
  for (const target of targets) { // for the keyboard and screen readers; a click on the text does the same
    const b = el("button", { type: "button", class: "improve-part", "aria-label": `Change: ${target.textContent.trim().slice(0, 60)}`, onclick: () => choose(target) }, "Change");
    target.before(b);
    added.push(b);
  }
  body.classList.add("improving");
  body.before(bar);
  body.addEventListener("click", click);
  document.addEventListener("keydown", key);
  bar.scrollIntoView({ block: "nearest" });
};
