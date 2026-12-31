// Client-side search, tree controls and copy buttons. No server or framework needed;
// works from file:// as well as from any static host.
(function () {
  "use strict";
  const root = document.body.dataset.root || "";

  // ---- theme: light, dark or as the computer is set (base.html's script applies it) ----------------------
  const themeSwitch = document.querySelector(".theme-switch");
  if (themeSwitch) {
    if (!window.termloomTheme || window.termloomTheme.locked) themeSwitch.hidden = true;
    else {
      const show = () => {
        const t = window.termloomTheme();
        themeSwitch.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeChoice === t)));
      };
      themeSwitch.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (b) window.termloomTheme(b.dataset.themeChoice);
      });
      addEventListener("termloom-theme", show);
      show();
    }
  }

  // The top bar's theme button: System, Light, Dark in turn (the footer has all three side by side).
  const toggle = document.querySelector(".theme-toggle");
  if (toggle && window.termloomTheme && !window.termloomTheme.locked) {
    const ORDER = ["", "light", "dark"], NAMES = { "": "System", light: "Light", dark: "Dark" };
    const show = () => {
      const t = window.termloomTheme();
      const next = ORDER[(ORDER.indexOf(t) + 1) % ORDER.length];
      toggle.dataset.themeNow = t;
      toggle.title = `Theme: ${NAMES[t]}. Switch to ${NAMES[next]}`;
    };
    toggle.hidden = false;
    toggle.addEventListener("click", () => window.termloomTheme(ORDER[(ORDER.indexOf(window.termloomTheme()) + 1) % ORDER.length]));
    addEventListener("termloom-theme", show);
    show();
  }

  // ---- search ---------------------------------------------------------------
  const input = document.getElementById("q");
  const list = document.getElementById("results");
  const pop = list && list.closest(".search-pop");
  const facets = pop && pop.querySelector(".search-facets");
  const byModule = document.getElementById("q-module");
  const byStatus = document.getElementById("q-status");
  let active = -1;
  let shown = []; // the last search's hits, before the filters
  const LIMIT = 30;

  // The combobox pattern (WAI-ARIA APG): focus stays in the box, aria-activedescendant names the current
  // result, so a screen reader reads it while the arrow keys move.
  function mark() {
    const options = list.querySelectorAll('[role="option"]');
    options.forEach((li, i) => {
      li.id = "result-" + i;
      li.setAttribute("aria-selected", String(i === active));
      li.querySelector("a").classList.toggle("active", i === active);
    });
    if (options[active] && !pop.hidden) input.setAttribute("aria-activedescendant", options[active].id);
    else input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-expanded", String(!pop.hidden));
  }
  function hide() { pop.hidden = true; active = -1; mark(); }

  function escapeHtml(s) {
    return (s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // Results grouped by what they are, in the order of their best hit; each with where it sits, how it was
  // found and the start of its definition. Approved is the usual status, so only the others are shown.
  const GROUPS = { term: "Terms", group: "Groups of terms", ontology: "In the ontology", data: "In the data", article: "Articles" };
  const STATUS = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function hitHtml(e) {
    const via = e.via === "in the definition" ? (e.group === "article" ? "in the summary" : e.via) : e.snippet ? e.via : e.searchOnly || (e.via && e.group === "article") ? "found by \u201c" + escapeHtml(e.via) + "\u201d" : e.via ? "also called " + escapeHtml(e.via) : "";
    const both = /^Term and /.test(e.what || "") ? e.what + " \u00b7 " : "";
    const where = (e.group || "term") === "term" && e.module ? both + [e.module, e.where].filter(Boolean).join(" \u203a ") : e.what;
    const href = (/^https?:\/\//.test(e.url) ? "" : root) + escapeHtml(e.url); // a table may have its page on another website
    return '<li role="option"><a tabindex="-1" href="' + href + '"><span class="r-name">' + escapeHtml(e.name) + (e.section ? " \u203a " + escapeHtml(e.section) : "") + "</span>" +
      (e.status && e.status !== "approved" ? ' <span class="badge s-' + escapeHtml(e.status) + '">' + escapeHtml(STATUS(e.status)) + "</span>" : "") +
      '<span class="r-meta">' + escapeHtml(where || "") + (via ? '<span class="r-via"> · ' + via + "</span>" : "") + "</span>" +
      (e.snippet ? '<span class="r-def r-found">' + e.snippet.map(([t, found]) => found ? "<mark>" + escapeHtml(t) + "</mark>" : escapeHtml(t)).join("") + "</span>" : "") +
      (e.definition ? '<span class="r-def">' + escapeHtml(e.definition) + "</span>" : "") + "</a></li>";
  }
  // The filters: a module and a status, offered when the hits have more than one of either.
  function facet(select, values, all, label) {
    const counts = new Map();
    for (const v of values) if (v) counts.set(v, (counts.get(v) || 0) + 1);
    const keep = counts.has(select.value) ? select.value : "";
    select.innerHTML = '<option value="">' + all + "</option>" +
      [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .map(([v, n]) => '<option value="' + escapeHtml(v) + '">' + escapeHtml(label(v)) + " (" + n + ")</option>").join("");
    select.value = keep;
    select.hidden = counts.size < 2 && !keep;
    return !select.hidden;
  }
  function draw(short) {
    const module = byModule.value, status = byStatus.value;
    const hits = shown.filter((e) => (!module || e.module === module) && (!status || e.status === status));
    const order = [];
    const groups = new Map();
    for (const e of hits) {
      const g = GROUPS[e.group] ? e.group : "term";
      if (!groups.has(g)) { groups.set(g, []); order.push(g); }
      groups.get(g).push(e);
    }
    const one = order.length === 1 && order[0] === "term";
    list.innerHTML = order.map((g, i) => one ? groups.get(g).map(hitHtml).join("") :
      '<li role="presentation" class="r-group"><span id="r-group-' + i + '">' + GROUPS[g] + "</span>" +
      '<ul role="group" aria-labelledby="r-group-' + i + '">' + groups.get(g).map(hitHtml).join("") + "</ul></li>").join("") +
      (hits.length < shown.length ? '<li class="muted r-note" role="presentation">' + (shown.length - hits.length) + " more without the filters.</li>" : "") +
      (short ? '<li class="muted r-note" role="presentation">Type more letters to see more.</li>' : "");
    active = -1;
    mark();
  }
  // Finds as the editor's Finder does (assets/search.js), loading only the parts of the index it needs.
  let asked = 0, lastShort = false;
  async function render(q) {
    const mine = ++asked;
    if (!q.trim()) { list.innerHTML = ""; shown = []; hide(); return; }
    let found;
    try {
      found = await window.TermloomSearch.search(q, LIMIT);
    } catch (e) {
      found = { hits: [], error: true };
    }
    if (mine !== asked) return; // a later search is on its way
    active = -1;
    shown = found.hits || [];
    facets.hidden = true;
    if (found.error) {
      list.innerHTML = '<li class="muted" role="presentation" style="padding:8px 10px">Search isn\'t available here. The pages of the subjects list every term.</li>';
    } else if (!found.hits.length) {
      // Nothing found: the next step, not a dead end. Propose it as a new term, ask a question (the GitHub
      // forms, with the words filled in), or browse.
      const ask = input.dataset.ask
        ? '<li role="option"><a tabindex="-1" href="' + escapeHtml(input.dataset.ask + "&title=" + encodeURIComponent("[question] " + q.trim()) +
          "&concept=" + encodeURIComponent("Searched for: " + q.trim()) + "&verdict=" + encodeURIComponent("I have a question")) +
          '" target="_blank" rel="noopener">Ask a question about “' + escapeHtml(q.trim()) + '”<span class="r-meta">opens a short form on GitHub</span></a></li>'
        : "";
      const propose = input.dataset.propose
        ? '<li role="option"><a tabindex="-1" href="' + escapeHtml(input.dataset.propose + "&title=" + encodeURIComponent("[new term] " + q.trim()) + "&label=" + encodeURIComponent(q.trim())) +
          '" target="_blank" rel="noopener">Propose “' + escapeHtml(q.trim()) + '” as a new term<span class="r-meta">opens a short form on GitHub</span></a></li>'
        : "";
      list.innerHTML = '<li class="muted" role="presentation" style="padding:8px 10px">Nothing matches “' + escapeHtml(q.trim()) + '”.</li>' + propose + ask +
        '<li role="option"><a tabindex="-1" href="' + root + 'terms-by-subject.html">Browse the terms<span class="r-meta">every term, by subject</span></a></li>';
    } else {
      const a = facet(byModule, shown.map((e) => e.module), "All subjects", (v) => v);
      const b = facet(byStatus, shown.map((e) => e.status), "Any status", STATUS);
      facets.hidden = !(a || b);
      lastShort = found.short;
      draw(found.short);
    }
    pop.hidden = false;
    mark();
  }

  if (input && list && pop) {
    input.addEventListener("input", () => render(input.value));
    for (const select of [byModule, byStatus]) select.addEventListener("change", () => draw(lastShort));
    input.addEventListener("keydown", (ev) => {
      const links = list.querySelectorAll("a");
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        if (!links.length) return;
        ev.preventDefault();
        active = (active + (ev.key === "ArrowDown" ? 1 : -1) + links.length) % links.length;
        mark();
        links[active].scrollIntoView({ block: "nearest" });
      } else if (ev.key === "Enter") {
        const target = links[active >= 0 ? active : 0];
        if (target) target.click(); // a link that opens in a new tab still does
      } else if (ev.key === "Escape") {
        hide();
      }
    });
    document.addEventListener("click", (ev) => {
      if (!ev.target.closest(".search") && !pop.hidden) hide();
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "/" && document.activeElement !== input) { ev.preventDefault(); input.focus(); }
      if (ev.key.toLowerCase() === "k" && (ev.metaKey || ev.ctrlKey) && !ev.altKey) { ev.preventDefault(); input.focus(); input.select(); }
    });
  }

  // ---- tree expand / collapse ---------------------------------------------------
  document.querySelectorAll("[data-tree]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const open = btn.dataset.tree === "open";
      document.querySelectorAll("ul.tree details").forEach((d) => { d.open = open; });
    });
  });

  // ---- copy buttons ------------------------------------------------------------
  // data-copy: its text; data-copy-url: the file at that address (the page as Markdown). "Copied" where the
  // button says what it does (in a menu item: its hint), for a moment.
  const flash = (btn, words) => {
    const at = btn.querySelector(".pa-hint") || btn;
    const old = at.textContent;
    at.textContent = words;
    setTimeout(() => { at.textContent = old; }, 1400);
  };
  document.querySelectorAll("[data-copy], [data-copy-url]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        let text = btn.dataset.copy;
        if (text === undefined) {
          const r = await fetch(btn.dataset.copyUrl);
          if (!r.ok) throw new Error(r.statusText);
          text = await r.text();
        }
        await navigator.clipboard.writeText(text);
        flash(btn, "Copied");
      } catch (e) {
        // No clipboard, or a site opened from disk (no fetch): open the file instead, to copy from there.
        if (btn.dataset.copyUrl) location.href = btn.dataset.copyUrl;
      }
    });
  });
  // The icon in the corner of a file (page.js sourceHtml): a check mark for a moment. Refused: the text is selected.
  // Formal notation: open on every page for who opened it once.
  document.querySelectorAll("details.formal").forEach((box) => {
    try { box.open = localStorage.getItem("termloom-formal") === "1"; } catch (e) { /* no storage: closed */ }
    box.querySelector("summary").addEventListener("click", () => {
      try { localStorage.setItem("termloom-formal", box.open ? "0" : "1"); } catch (e) { /* as above */ }
    });
  });
  document.querySelectorAll(".copy-icon").forEach((btn) => {
    const box = btn.parentElement.querySelector("pre"), said = btn.parentElement.querySelector(".copy-said");
    let timer = 0;
    const done = (yes) => { btn.classList.toggle("done", yes); said.textContent = yes ? "Copied" : ""; };
    btn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(box.textContent); } catch (e) {
        getSelection().selectAllChildren(box);
        said.textContent = "Not copied: the text is selected";
        return;
      }
      done(true);
      clearTimeout(timer);
      timer = setTimeout(() => done(false), 2000);
    });
  });
  // ---- the page's actions menu (a <details>): closes on Escape and a click elsewhere ----
  const menus = document.querySelectorAll("details.page-actions");
  if (menus.length) {
    document.addEventListener("click", (ev) => { menus.forEach((m) => { if (m.open && !m.contains(ev.target)) m.open = false; }); });
    document.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape") return;
      menus.forEach((m) => { if (m.open) { m.open = false; m.querySelector("summary").focus(); } });
    });
  }
  // ---- feedback form (only on sites with feedback.endpoint) ----------------------
  const dialog = document.getElementById("fb-dialog");
  const fbForm = document.getElementById("fb-form");
  if (dialog && fbForm) {
    const done = dialog.querySelector(".fb-done");
    const status = fbForm.querySelector(".fb-status");
    const submit = fbForm.querySelector("[type=submit]");
    const heading = document.getElementById("fb-heading");
    const ghLink = fbForm.querySelector("[data-gh-comment]");
    let kind = "comment";
    let started = 0;

    function open(k) {
      kind = ["comment", "change", "new"].includes(k) ? k : "comment";
      heading.textContent = heading.dataset["title" + kind[0].toUpperCase() + kind.slice(1)];
      fbForm.querySelectorAll("fieldset[data-kind]").forEach((fs) => {
        const on = fs.dataset.kind === kind;
        fs.hidden = !on;
        fs.disabled = !on; // disabled fields are neither validated nor sent
      });
      if (ghLink) ghLink.href = ghLink.dataset["gh" + kind[0].toUpperCase() + kind.slice(1)];
      fbForm.hidden = false;
      done.hidden = true;
      status.textContent = "";
      status.className = "fb-status";
      started = Date.now();
      if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
      const first = fbForm.querySelector("fieldset:not([disabled]) :is(select, input, textarea)");
      if (first) first.focus();
    }

    function close() {
      if (typeof dialog.close === "function") dialog.close(); else dialog.removeAttribute("open");
      if (location.hash.startsWith("#feedback")) history.replaceState(null, "", location.pathname + location.search);
    }

    document.querySelectorAll("[data-fb-open]").forEach((b) => b.addEventListener("click", (ev) => {
      ev.preventDefault(); // on an article's page it is a link to GitHub's form, for when there is no JavaScript
      open(b.dataset.fbOpen);
    }));
    dialog.querySelectorAll("[data-fb-close]").forEach((b) => b.addEventListener("click", close));
    dialog.addEventListener("click", (ev) => { if (ev.target === dialog) close(); });

    fbForm.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      fbForm.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
      const missing = Array.from(fbForm.querySelectorAll("fieldset:not([disabled]) [required], label > [name=name][required]")).filter((el) => !el.value.trim());
      if (missing.length) {
        missing.forEach((el) => el.setAttribute("aria-invalid", "true"));
        status.className = "fb-status error";
        status.textContent = "Please fill in the fields marked in red.";
        missing[0].focus();
        return;
      }
      const data = new FormData(fbForm);
      const fields = {};
      fbForm.querySelectorAll("fieldset:not([disabled]) [name]").forEach((el) => { fields[el.name] = el.value; });
      // with the reason, so that every version of the bot passes it on
      if (fields.known && fields.known.trim()) fields.why = [fields.why.trim(), "How do you know this? " + fields.known.trim()].filter(Boolean).join("\n\n");
      delete fields.known;
      const d = fbForm.dataset;
      const payload = {
        kind, fields, term: d.term, label: d.label, current: d.current, page: d.page, version: d.version,
        name: data.get("name") || "", email: data.get("email") || "", website: data.get("website") || "", started,
        turnstile: data.get("cf-turnstile-response") || "",
      };
      submit.disabled = true;
      status.className = "fb-status";
      status.textContent = "Sending…";
      try {
        const r = await fetch(d.endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const result = await r.json().catch(() => ({}));
        if (!r.ok || !result.ok) throw new Error(result.error || "Your feedback could not be sent.");
        fbForm.reset();
        dialog.dispatchEvent(new Event("termloom-sent"));
        status.textContent = "";
        fbForm.hidden = true;
        done.hidden = false;
        const link = done.querySelector(".fb-done-link");
        link.hidden = !result.url;
        if (result.url) link.querySelector("a").href = result.url;
        const told = done.querySelector(".fb-done-notify");
        if (told) told.hidden = !result.notify;
        done.querySelector("[data-fb-close]").focus();
      } catch (e) {
        status.className = "fb-status error";
        status.textContent = (e && e.message && e.message !== "Failed to fetch" ? e.message : "Your feedback could not be sent. Check your connection and try again.") +
          (ghLink ? " You can also use the GitHub form." : "");
      } finally {
        submit.disabled = false;
      }
    });

    // "Yes" on a card of check-articles.html: the same form, with the answer in it; the reader adds their name.
    document.querySelectorAll("[data-check-yes][data-term]").forEach((b) => b.addEventListener("click", (ev) => {
      ev.preventDefault();
      const f = fbForm.elements, words = f.proposed.closest("label");
      open("change");
      heading.textContent = "“" + b.dataset.title + "” still holds";
      for (const k of ["term", "label", "current", "page"]) fbForm.dataset[k] = b.dataset[k];
      f.field.value = "An article still holds";
      f.proposed.value = b.dataset.proposed;
      words.hidden = true;
      f.known.closest("label").hidden = true;
      f.why.closest("label").firstChild.data = "A remark ";
      f.why.previousElementSibling.textContent = "Optional.";
      f.name.required = true;
      f.name.previousElementSibling.textContent = "The article will say that you checked it.";
      f.name.focus();
      const sent = () => window.termloomChecked(b, "Sent. Thank you!");
      dialog.addEventListener("termloom-sent", sent, { once: true });
      dialog.addEventListener("close", () => dialog.removeEventListener("termloom-sent", sent), { once: true });
    }));

    // Links like page.html#feedback-change open the form directly.
    const m = location.hash.match(/^#feedback-(comment|change|new)$/);
    if (m) open(m[1]);
  }
})();

// ---- does this article still hold (check-articles.html): a card that is answered folds, and the next one comes ----
(function () {
  const cards = Array.from(document.querySelectorAll(".ck-card"));
  if (!cards.length) return;
  const KEY = "termloom-checked";
  let answered = [];
  try { answered = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { /* no storage: asked again next time */ }
  const fold = (card, text) => {
    card.classList.add("ck-done");
    const again = document.createElement("button");
    again.type = "button"; again.className = "btn small"; again.textContent = "Show again";
    again.addEventListener("click", () => { card.classList.remove("ck-done"); card.querySelector(".ck-said").textContent = ""; });
    card.querySelector(".ck-said").replaceChildren(text + " ", again);
  };
  const next = (card, text) => {
    fold(card, text);
    const to = cards.slice(cards.indexOf(card) + 1).find((x) => !x.classList.contains("ck-done"));
    (to || card).scrollIntoView({ block: "start" });
  };
  window.termloomChecked = (b, text) => {
    const card = b.closest(".ck-card");
    answered = [...answered.filter((x) => x !== card.dataset.check), card.dataset.check].slice(-200);
    try { localStorage.setItem(KEY, JSON.stringify(answered)); } catch (e) { /* as above */ }
    next(card, text);
  };
  for (const card of cards) {
    if (answered.includes(card.dataset.check)) fold(card, "You answered this one.");
    card.querySelector("[data-check-skip]").addEventListener("click", () => next(card, "Skipped."));
    const yes = card.querySelector("[data-check-yes]:not([data-term])"); // GitHub's form, in a new tab
    if (yes) yes.addEventListener("click", () => window.termloomChecked(yes, "Send the form on GitHub, and your answer is in."));
  }
})();

// ---- "Improve this article": assets/improve.js, loaded at the first click. When it can't start, the link's own address ----
(function () {
  const button = document.querySelector("[data-improve]");
  if (!button) return;
  let loading = null;
  button.addEventListener("click", (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
    ev.preventDefault();
    loading ||= new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = button.dataset.improve;
      s.onload = resolve;
      s.onerror = reject;
      document.head.append(s);
    });
    loading.then(() => window.termloomImprove(button)).catch(() => { location.href = button.href; });
  });
  if (location.hash === "#improve") button.click(); // "No, correct it" on a card of check-articles.html
})();

// ---- the menu: one line, the rest under More ------------------------------------------------
(function () {
  const nav = document.querySelector(".site-nav");
  if (!nav) return;
  const list = nav.querySelector(".nav-list");
  const more = nav.querySelector(".nav-more");
  const extra = nav.querySelector(".nav-more-list");
  const bar = nav.parentElement;
  const items = [...list.children];
  // The page you are on and the reviews stay in view; the others go, last first.
  const stays = (li) => li.classList.contains("nav-keep") || li.querySelector("[aria-current]");
  function fit() {
    const tooWide = () => list.scrollWidth > list.clientWidth + 1;
    for (const li of items) list.appendChild(li);
    more.hidden = true;
    bar.classList.remove("tight", "two-rows");
    if (!tooWide()) return;
    more.hidden = false;
    const movable = items.filter((li) => !stays(li));
    while (tooWide() && movable.length) extra.prepend(movable.pop());
    // Still too wide: the theme button without its word, then the reviews go too, rather than half a word.
    if (tooWide()) bar.classList.add("tight");
    const last = items.filter((li) => li.classList.contains("nav-keep") && !li.querySelector("details, [aria-current]"));
    while (tooWide() && last.length) extra.prepend(last.pop());
    if (tooWide()) bar.classList.add("two-rows"); // the search below, as on a phone
    if (!extra.children.length) more.hidden = true;
  }
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; fit(); }); } };
  if (window.ResizeObserver) new ResizeObserver(later).observe(nav.parentElement);
  else window.addEventListener("resize", later);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(later);
  fit();
  // The menus (Modules, More): one open at a time; a click elsewhere or Escape closes them.
  const menus = [...nav.querySelectorAll(".nav-menu")];
  for (const m of menus) m.addEventListener("toggle", () => { if (m.open) for (const o of menus) if (o !== m) o.open = false; });
  document.addEventListener("click", (e) => { for (const m of menus) if (m.open && !m.contains(e.target)) m.open = false; });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const m of menus) if (m.open) { m.open = false; m.querySelector("summary").focus(); }
  });
})();

// ---- the home page: filter the subjects ------------------------------------------------------
(function () {
  const box = document.querySelector(".module-filter");
  if (!box) return;
  const cards = [...document.querySelectorAll("#modules li")];
  box.addEventListener("input", () => {
    const q = box.value.trim().toLowerCase();
    for (const c of cards) c.hidden = !!q && !c.textContent.toLowerCase().includes(q);
  });
})();

// ---- review campaigns ---------------------------------------------------------------
(function () {
  const today = new Date().toISOString().slice(0, 10);
  // Pages are built ahead of time; hide what has ended since.
  document.querySelectorAll("[data-until]").forEach((el) => {
    const until = el.dataset.until;
    if (!until || today <= until) return;
    if (el.classList.contains("rv-intro")) {
      el.querySelectorAll(".rv-open, .rv-progress").forEach((p) => { p.hidden = true; });
      const ended = el.querySelector(".rv-ended");
      if (ended) ended.hidden = false;
      document.querySelectorAll(".rv-buttons").forEach((b) => { b.hidden = true; });
    } else if (!el.classList.contains("card")) {
      el.hidden = true;
    }
  });

  // What this visitor answered, remembered on this device only.
  const KEY = "termloom-reviews";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { return {}; } };
  const save = (marks) => { try { localStorage.setItem(KEY, JSON.stringify(marks)); } catch (e) { /* private mode */ } };

  function show() {
    const marks = load();
    document.querySelectorAll("[data-rv-mark]").forEach((box) => {
      const mark = marks[box.dataset.rvMark];
      const mine = box.querySelector(".rv-mine");
      box.classList.toggle("answered", !!mark);
      if (!mine) return;
      mine.hidden = !mark;
      if (mark) mine.textContent = mark.github ? `You opened "${mark.verdict}" on GitHub; submit the form there to send it.` : `✓ You answered: ${mark.verdict}`;
      box.querySelectorAll("[data-answer]").forEach((b) => b.classList.toggle("chosen", !!mark && mark.verdict === b.dataset.answer));
    });
    document.querySelectorAll("[data-rv-progress]").forEach((p) => {
      const id = p.dataset.rvProgress + "|";
      const n = Object.keys(marks).filter((k) => k.startsWith(id) && !marks[k].github).length;
      p.hidden = n === 0;
      p.textContent = p.dataset.unit === "questions" ? `You have answered ${n} of ${p.dataset.total} questions on this device.`
        : `You have reviewed ${n} of ${p.dataset.total} terms on this device.`;
    });
  }
  function mark(key, verdict, github) {
    const marks = load();
    marks[key] = { verdict, github: !!github, at: Date.now() };
    save(marks);
    show();
  }
  document.querySelectorAll("[data-rv-link]").forEach((a) => a.addEventListener("click", () => {
    mark(a.closest("[data-rv-mark]").dataset.rvMark, a.dataset.answer || a.dataset.rvLink, true);
  }));
  show();

  const dialog = document.getElementById("rv-dialog");
  const form = document.getElementById("rv-form");
  if (!dialog || !form) return;
  const done = dialog.querySelector(".fb-done");
  const status = form.querySelector(".fb-status");
  const submit = form.querySelector("[type=submit]");
  const comment = form.elements.comment;
  let ctx = null;
  let started = 0;

  function sync() {
    const verdict = (form.querySelector("[name=verdict]:checked") || {}).value;
    comment.required = !!verdict && verdict !== "Looks good" && !(ctx && ctx.question);
    form.querySelector(".rv-hint").textContent = comment.required
      ? "What should change, and why? Examples and sources help." : ctx && ctx.question && verdict !== "Looks good" ? "Optional: why? It helps the stewards." : "Optional.";
  }
  form.querySelectorAll("[name=verdict]").forEach((r) => r.addEventListener("change", sync));

  function open(b) {
    ctx = { ...b.dataset, key: b.closest("[data-rv-mark]").dataset.rvMark };
    // On a preview: a verdict on the proposed change, which becomes a comment on the proposal.
    const proposal = !!ctx.pull;
    document.getElementById("rv-heading").textContent = proposal ? `What do you think of the change to ${ctx.label}?` : ctx.question || `Review: ${ctx.label}`;
    // A review card: the answer is given already; the verdict it means goes along.
    const answer = form.querySelector(".rv-answer");
    answer.hidden = !ctx.question;
    answer.querySelector("strong").textContent = ctx.answer || "";
    form.querySelectorAll(".rv-choices, .rv-choices-legend").forEach((el) => { el.hidden = !!ctx.question; });
    if (proposal && !ctx.term) document.getElementById("rv-heading").textContent = "What do you think of this proposal?";
    form.querySelectorAll(".rv-unsure, .rv-email").forEach((el) => { el.hidden = proposal; });
    const current = form.querySelector(".fb-current");
    current.hidden = !ctx.definition;
    form.querySelector(".rv-definition").textContent = ctx.definition || "";
    form.querySelectorAll("[name=verdict]").forEach((r) => { r.checked = r.value === b.dataset.rvOpen; });
    try { form.elements.name.value = localStorage.getItem("termloom-name") || ""; } catch (e) { /* ignore */ }
    sync();
    form.hidden = false;
    done.hidden = true;
    status.textContent = "";
    status.className = "fb-status";
    started = Date.now();
    if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
    (comment.required ? comment : submit).focus();
  }
  function close() {
    if (typeof dialog.close === "function") dialog.close(); else dialog.removeAttribute("open");
  }
  document.querySelectorAll("[data-rv-open]").forEach((b) => b.addEventListener("click", () => open(b)));
  dialog.querySelectorAll("[data-rv-close]").forEach((b) => b.addEventListener("click", close));
  dialog.addEventListener("click", (ev) => { if (ev.target === dialog) close(); });

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const verdict = (form.querySelector("[name=verdict]:checked") || {}).value;
    comment.removeAttribute("aria-invalid");
    if (!verdict || (comment.required && !comment.value.trim())) {
      status.className = "fb-status error";
      status.textContent = verdict ? "Please say what should change." : "Please choose a verdict.";
      if (verdict) { comment.setAttribute("aria-invalid", "true"); comment.focus(); }
      return;
    }
    const data = new FormData(form);
    const name = data.get("name") || "";
    try { localStorage.setItem("termloom-name", name); } catch (e) { /* ignore */ }
    const d = form.dataset;
    const payload = ctx.pull ? {
      kind: "proposal", pull: Number(ctx.pull), term: ctx.term, label: ctx.label, fields: { verdict, comment: comment.value },
      name, website: data.get("website") || "", started, turnstile: data.get("cf-turnstile-response") || "",
    } : {
      kind: "review", term: ctx.term, label: ctx.label, page: d.site + ctx.url, version: d.version,
      fields: { review: ctx.campaign, verdict, comment: comment.value, ...(ctx.question ? { question: ctx.question } : {}) },
      name, email: data.get("email") || "", website: data.get("website") || "", started, turnstile: data.get("cf-turnstile-response") || "",
    };
    submit.disabled = true;
    status.className = "fb-status";
    status.textContent = "Sending…";
    try {
      const r = await fetch(d.endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const result = await r.json().catch(() => ({}));
      if (!r.ok || !result.ok) throw new Error(result.error || "Your verdict could not be sent.");
      mark(ctx.key, ctx.answer || verdict, false);
      comment.value = "";
      status.textContent = "";
      form.hidden = true;
      done.hidden = false;
      const link = done.querySelector(".fb-done-link");
      link.hidden = !result.url;
      if (result.url) link.querySelector("a").href = result.url;
      done.querySelector("[data-rv-close]").focus();
    } catch (e) {
      status.className = "fb-status error";
      status.textContent = e && e.message && e.message !== "Failed to fetch" ? e.message : "Your verdict could not be sent. Check your connection and try again.";
    } finally {
      submit.disabled = false;
    }
  });
})();

// Diagrams in articles (```mermaid): Mermaid draws them, loaded only on a page that has one. From the address
// the website names (body data-mermaid), checked against its hash when it comes from elsewhere; in strict mode,
// which cleans the labels and turns off click handlers. Without JavaScript, or when it can't load, the diagram's
// text stays readable.
(function () {
  "use strict";
  const blocks = document.querySelectorAll("pre.mermaid");
  const src = document.body.dataset.mermaid;
  if (!blocks.length || !src) return;
  const script = document.createElement("script");
  script.src = src;
  if (document.body.dataset.mermaidSri) {
    script.integrity = document.body.dataset.mermaidSri;
    script.crossOrigin = "anonymous";
  }
  script.onload = function () {
    const chosen = document.documentElement.getAttribute("data-theme");
    const dark = chosen ? chosen === "dark" : window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    window.mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "default" });
    window.mermaid.run({ nodes: blocks }).catch(function () { /* the text stays */ });
  };
  document.head.appendChild(script);
})();

// ---- beside an entity's page: its module's tree, opened at the page ---------------------------------
(function () {
  const nav = document.querySelector(".side-tree");
  if (!nav) return;
  const data = (window.termloomTrees || {})[nav.dataset.module];
  const rows = data && data[nav.dataset.kind];
  if (!rows || !rows.length) { nav.remove(); document.querySelector("main.with-side")?.classList.remove("with-side"); return; }
  const root = document.body.dataset.root || "";
  const kids = rows.map(() => []), tops = [];
  rows.forEach((r, i) => { if (r[2].length) r[2].forEach((p) => kids[p].push(i)); else tops.push(i); });
  const here = rows.findIndex((r) => r[1] === nav.dataset.current);
  // Open: everything above the page, along every path to it.
  const open = new Set();
  for (const stack = here >= 0 ? [...rows[here][2]] : []; stack.length;) {
    const p = stack.pop();
    if (open.has(p)) continue;
    open.add(p);
    stack.push(...rows[p][2]);
  }
  if (here >= 0 && kids[here].length) open.add(here); // and the page's own narrower ones
  let n = 0;
  function list(items, seen) {
    const ul = document.createElement("ul");
    for (const i of items) {
      if (seen.has(i)) continue; // a loop in the hierarchy: shown once
      const li = document.createElement("li");
      const row = document.createElement("div");
      row.className = "row";
      const a = document.createElement("a");
      a.href = root + rows[i][1];
      a.textContent = rows[i][0];
      if (rows[i][3]) { // deprecated or withdrawn: struck through, as in the editor, and said
        a.className = "retired";
        a.title = rows[i][3].charAt(0).toUpperCase() + rows[i][3].slice(1);
        a.setAttribute("aria-label", rows[i][0] + ", " + rows[i][3]);
      }
      if (i === here) a.setAttribute("aria-current", "page");
      if (kids[i].length) {
        const id = "side-tree-" + (n++);
        const b = document.createElement("button");
        b.type = "button";
        b.className = "twisty";
        b.setAttribute("aria-label", (open.has(i) ? "Close " : "Open ") + rows[i][0]);
        b.setAttribute("aria-controls", id);
        const toggle = (show) => {
          b.setAttribute("aria-expanded", String(show));
          b.setAttribute("aria-label", (show ? "Close " : "Open ") + rows[i][0]);
          let sub = li.querySelector(":scope > ul");
          if (show && !sub) { sub = list(kids[i], new Set([...seen, i])); sub.id = id; li.append(sub); }
          if (sub) sub.hidden = !show;
        };
        b.addEventListener("click", () => toggle(b.getAttribute("aria-expanded") !== "true"));
        row.append(b, a);
        li.append(row);
        toggle(open.has(i));
      } else {
        row.append(a);
        row.classList.add("leaf");
        li.append(row);
      }
      ul.append(li);
    }
    return ul;
  }
  nav.append(list(tops.length ? tops : rows.map((_, i) => i), new Set()));
  const current = nav.querySelector('[aria-current="page"]');
  if (current) current.scrollIntoView({ block: "center" }); // within the tree, which scrolls on its own
  window.scrollTo(0, 0);
})();

// ---- what a word of the page means, in its place -----------------------------------------------------
// The question mark beside a word (page.js) is a link to the documentation, so it works without this script. Here it opens
// the short text below the word instead (assets/words.js, loaded at the first click), with that link in it.
(function () {
  const marks = document.querySelectorAll("a.explain[data-word]");
  if (!marks.length) return;
  const loaded = () => new Promise((yes, no) => {
    if (window.TERMLOOM_WORDS) { yes(); return; }
    const script = document.createElement("script");
    script.src = document.body.dataset.root + "assets/words.js?v=" + (document.body.dataset.v || "");
    script.onload = yes;
    script.onerror = no;
    document.head.append(script);
  });
  const part = (tag, text) => Object.assign(document.createElement(tag), { textContent: text || "" });
  let made = 0;
  const open = (a) => {
    const [say, formal] = window.TERMLOOM_WORDS[a.dataset.word];
    const box = part("div");
    box.className = "explained";
    box.id = "explained-" + ++made;
    const more = part("a", "Read more");
    Object.assign(more, { href: a.href, target: "_blank", rel: "noopener" });
    const line = part("p", formal.length > 1 ? "Formal names: " : "Formal name: ");
    formal.forEach((name, i) => line.append(i ? ", " : "", part("code", name)));
    line.append(" · ", more);
    box.append(part("p", say), line);
    // In a list of names and values with the value; otherwise below the line that the word is in.
    const name = a.closest("dt");
    if (name) name.nextElementSibling.append(box);
    else if (a.closest("li")) a.closest("li").append(box);
    else (a.closest("summary") || a.closest("h2, h3, p")).after(box);
    const fold = a.closest("details");
    if (fold && a.closest("summary")) fold.open = true;
    a.setAttribute("aria-controls", box.id);
    return box;
  };
  for (const a of marks) {
    a.setAttribute("role", "button");
    a.setAttribute("aria-expanded", "false");
    let box = null;
    a.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      loaded().then(() => {
        if (box) box.hidden = !box.hidden; else box = open(a);
        a.setAttribute("aria-expanded", String(!box.hidden));
      }, () => { location.href = a.href; });
    });
    a.addEventListener("keydown", (e) => { if (e.key === " ") { e.preventDefault(); a.click(); } });
  }
})();

// ---- on an entity's page: beside it, the fact box and On this page ---------------------------------
(function () {
  const page = document.querySelector(".concept");
  if (!page) return;
  const aside = page.querySelector(":scope > aside");
  const facts = page.querySelector(".facts-box");
  const heads = [...page.querySelectorAll(":scope > div:first-child h2")];
  const slug = (t) => t.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "part";
  let rail = null, links = [], pinned = -1;
  if (heads.length >= 3) {
    const used = new Set([...document.querySelectorAll("[id]")].map((e) => e.id));
    rail = document.createElement("nav");
    rail.className = "rail";
    rail.setAttribute("aria-label", "On this page");
    const title = document.createElement("p");
    title.className = "rail-head";
    title.textContent = "On this page";
    const ol = document.createElement("ol");
    links = heads.map((h) => {
      if (!h.id) {
        let id = slug(h.textContent), k = 2;
        while (used.has(id)) id = slug(h.textContent) + "-" + k++;
        used.add(id);
        h.id = id;
      }
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = "#" + h.id;
      a.textContent = (h.firstChild && h.firstChild.textContent || h.textContent).trim();
      a.addEventListener("click", () => {
        const d = h.closest("details");
        if (d) d.open = true; // a folded part opens
        pinned = heads.indexOf(h); // the part you chose, even if the page can't scroll it to the top
        mark();
      });
      li.append(a);
      ol.append(li);
      return a;
    });
    rail.append(title, ol);
  }
  if (!rail && !facts && !aside) return;
  const side = document.createElement("div");
  side.className = "concept-side";
  if (aside) aside.replaceWith(side); else page.append(side);
  if (rail) side.append(rail);
  if (aside) side.append(aside);
  // The fact box: beside the page where there is room for it, in the card where there isn't.
  if (facts) {
    const home = facts.parentElement, wide = matchMedia("(min-width: 861px)");
    const place = () => { if (wide.matches) side.prepend(facts); else home.append(facts); };
    wide.addEventListener("change", place);
    place();
  }
  if (!rail) return;
  // The part you are reading: the one you chose, until you scroll yourself; else the last heading near the top
  // (under the top bar), or, at the very end of the page, the last one in view.
  let queued = false;
  function mark() {
    queued = false;
    let at = pinned;
    if (at < 0) {
      const top = (document.querySelector(".top")?.offsetHeight || 0) + 60;
      at = 0;
      heads.forEach((h, i) => { if (h.getBoundingClientRect().top < top) at = i; });
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) {
        heads.forEach((h, i) => { const r = h.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0 && h.offsetParent !== null) at = i; });
      }
    }
    links.forEach((a, i) => { if (i === at) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); });
  }
  const unpin = () => { pinned = -1; };
  addEventListener("wheel", unpin, { passive: true });
  addEventListener("touchmove", unpin, { passive: true });
  addEventListener("keydown", (e) => { if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) unpin(); });
  addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(mark); } }, { passive: true });
  const start = heads.findIndex((h) => location.hash && h.id === decodeURIComponent(location.hash.slice(1)));
  if (start >= 0) pinned = start; // opened at a part
  mark();
})();

// ---- a Connections picture wider than its place: starts at its own term, and scrolls with the keyboard too --------
(function () {
  if (!window.ResizeObserver) return;
  for (const box of document.querySelectorAll(".lens-scroll")) {
    let placed = false;
    new ResizeObserver(() => {
      if (!box.clientWidth) return;
      const wide = box.scrollWidth > box.clientWidth + 1;
      if (wide) { box.tabIndex = 0; box.setAttribute("role", "group"); box.setAttribute("aria-label", "Connections picture, scrolls sideways"); }
      else for (const a of ["tabindex", "role", "aria-label"]) box.removeAttribute(a);
      const focus = box.querySelector(".lens-focus");
      if (placed || !wide || !focus) return;
      placed = true;
      const f = focus.getBoundingClientRect(), b = box.getBoundingClientRect();
      box.scrollLeft += f.left + f.width / 2 - b.left - box.clientWidth / 2;
    }).observe(box);
  }
})();

// ---- hover cards: a term's name, status, where it sits and the start of its definition, on its links -------
// A link to a table or column (data-card, data-column) has one too: what it holds, its grain and its owner.
// From the .json beside the page, so only on a website (a browser doesn't let a page opened from disk read files). On
// hover after a moment, or on keyboard focus; the pointer can move onto the card; Escape closes it; no card on
// touch screens (WCAG 1.4.13).
(function () {
  if (!/^https?:$/.test(location.protocol)) return;
  const main = document.querySelector("main");
  if (!main) return;
  const PAGE = /\/(c|o|i)\/[^/]+\.html$/;
  const SKIP = ".side-tree, .rail, .facts-box, .hovercard";
  const mouse = matchMedia("(hover: hover) and (pointer: fine)");
  const cache = new Map();
  const card = document.createElement("div");
  card.className = "hovercard";
  card.id = "hovercard";
  card.setAttribute("role", "tooltip");
  card.hidden = true;
  document.body.append(card);
  // The Connections picture's boxes say their name in an SVG <title>, the browser's own tooltip: with a mouse
  // the card says more, so the tooltip goes (two pop-ups at once). Without this script it stays.
  if (mouse.matches) for (const t of main.querySelectorAll("svg.lens a g > title")) t.remove();
  let showing = null, timer = 0, hiding = 0;

  const target = (el) => {
    const a = el && el.closest && el.closest("a[href]");
    if (!a || !main.contains(a) || a.closest(SKIP)) return null;
    if (a.dataset.card) return a; // a table: its page may be on another website, its card is here
    const url = new URL(a.getAttribute("href"), location.href);
    if (url.origin !== location.origin || !PAGE.test(url.pathname) || url.pathname === location.pathname) return null;
    return a;
  };
  const data = (a) => {
    const json = a.dataset.card ? new URL(a.dataset.card, location.href).pathname
      : new URL(a.getAttribute("href"), location.href).pathname.replace(/\.html$/, ".json");
    if (!cache.has(json)) cache.set(json, fetch(json).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    return cache.get(json);
  };
  const lang = document.documentElement.lang || "";
  const firstSentence = (t) => {
    const text = String(t || "").trim();
    const m = text.match(/^.+?[.!?](?=\s|$)/);
    const s = m ? m[0] : text;
    return s.length > 220 ? s.slice(0, 217).replace(/\s+\S*$/, "") + "…" : s;
  };
  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text) x.textContent = text; return x; };
  const fillTable = (d, column) => {
    const c = column && d.columns[column];
    const name = el("p", "hc-name", c ? c.title || column : d.title || d.name);
    const about = [], full = c ? d.name + "." + column : d.name;
    if (name.textContent !== full) about.push(full);
    if (c) { if (c.type) about.push(c.type + (c.unit ? ", in " + c.unit : "")); }
    else about.push(d.grain_statement || (d.grain ? "one row per " + d.grain.join(", ") : ""), d.owner ? "owner: " + d.owner : "");
    const said = (c || d).description;
    card.replaceChildren(...[el("p", "hc-where", [d.source, c ? d.title || d.name : d.kind].join(" \u203a ")), name,
      said ? el("p", "hc-def", firstSentence(said)) : null, el("p", "hc-about muted", about.filter(Boolean).join(" \u00b7 "))]
      .filter((x) => x && x.textContent));
  };
  const fill = (d, a) => {
    if (a.dataset.card) return fillTable(d, a.dataset.column);
    const defs = d.definitions || {};
    const def = defs[lang] || Object.values(defs)[0] || "";
    const parts = [];
    if (d.where && d.where.length) parts.push(el("p", "hc-where", d.where.join(" › ")));
    const name = el("p", "hc-name", d.name || "");
    if (d.status) { name.append(" "); name.append(el("span", "badge s-" + d.status, d.status.charAt(0).toUpperCase() + d.status.slice(1))); }
    parts.push(name);
    if (d.deprecated) parts.push(el("p", "hc-note", "No longer in use."));
    parts.push(def ? el("p", "hc-def", firstSentence(Array.isArray(def) ? def[0] : def)) : el("p", "hc-def muted", "No definition yet."));
    card.replaceChildren(...parts);
  };
  const place = (a) => {
    const r = a.getBoundingClientRect();
    card.style.left = "0px"; card.style.top = "0px";
    const w = card.offsetWidth, h = card.offsetHeight;
    const left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
    const below = r.bottom + 8 + h <= innerHeight;
    card.style.left = left + scrollX + "px";
    card.style.top = (below ? r.bottom + 8 : r.top - h - 8) + scrollY + "px";
  };
  async function show(a) {
    clearTimeout(hiding);
    const d = await data(a);
    if (!d || (showing && showing !== a) || !a.isConnected) return;
    fill(d, a);
    card.hidden = false;
    place(a);
    showing = a;
    a.setAttribute("aria-describedby", "hovercard");
  }
  function hide() {
    clearTimeout(timer);
    card.hidden = true;
    if (showing) showing.removeAttribute("aria-describedby");
    showing = null;
  }
  const later = () => { clearTimeout(hiding); hiding = setTimeout(hide, 200); };

  main.addEventListener("pointerover", (e) => {
    if (!mouse.matches || e.pointerType === "touch") return;
    const a = target(e.target);
    if (!a || a === showing) return;
    clearTimeout(timer);
    if (showing) hide();
    timer = setTimeout(() => show(a), 350);
  });
  main.addEventListener("pointerout", (e) => {
    const a = target(e.target);
    if (!a) return;
    clearTimeout(timer);
    if (a === showing && !card.contains(e.relatedTarget)) later();
  });
  card.addEventListener("pointerenter", () => clearTimeout(hiding));
  card.addEventListener("pointerleave", later);
  main.addEventListener("focusin", (e) => {
    const a = target(e.target);
    if (a && a.matches(":focus-visible")) { if (showing && showing !== a) hide(); show(a); }
  });
  main.addEventListener("focusout", (e) => { if (target(e.target) === showing) hide(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && showing) hide(); });
  addEventListener("scroll", () => { if (showing) place(showing); }, { passive: true });
})();
