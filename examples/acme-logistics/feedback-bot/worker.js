// termloom feedback bot: turns feedback from the website into a GitHub issue, so domain experts
// don't need a GitHub account. Runs as a Cloudflare Worker (see README.md); the same module also
// runs under Node for tests and local development (dev.mjs).
//
// Configuration (wrangler.toml [vars] and secrets):
//   GITHUB_REPO        owner/name of the vocabulary repository
//   GITHUB_API_URL     REST API address: https://api.github.com (default), https://api.<company>.ghe.com,
//                      or https://<your-server>/api/v3 for GitHub Enterprise Server
//   BASE_IRI           only terms under this IRI are accepted
//   ONTOLOGY_IRI       ... and classes and properties under this one (default: BASE_IRI + "ontology/")
//   ALLOWED_ORIGINS    comma-separated origins of the website, e.g. https://owner.github.io
//   Log in as a GitHub App (recommended; see README.md):
//   GITHUB_APP_ID               the app's ID
//   GITHUB_APP_PRIVATE_KEY      secret: the app's private key (PEM)
//   GITHUB_APP_INSTALLATION_ID  optional; found automatically from GITHUB_REPO
//   or with a personal token:
//   GITHUB_TOKEN       secret: fine-grained token with "Issues: read and write" on GITHUB_REPO
//   TURNSTILE_SECRET   optional secret: enables Cloudflare Turnstile verification
//   GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET: optional, "Sign in with GitHub" for the editor (see auth.js)
//   DRY_RUN            "true": return the issue that would be created instead of creating it
//   Optional email notifications (see README.md), only when all of these are set:
//   SENDERS            KV namespace binding: the email addresses of senders who asked to be told, per issue
//   NOTIFY_SECRET      secret shared with the notify-senders workflow (repository secret TERMLOOM_NOTIFY_SECRET)
//   RESEND_API_KEY + MAIL_FROM, or MAIL_WEBHOOK_URL: how to send email
//   SITE_TITLE         the vocabulary's name, for the emails

import { githubToken } from "./github-app.js";
import { handleAuth } from "./auth.js";

const LIMITS = { short: 200, long: 4000, body: 20000 };
const MIN_SECONDS = 3; // humans need longer than this to fill in the form
const MAX_SECONDS = 7 * 24 * 3600; // a form left open for a week is reloaded first

// The fields of each form, in the order and with the labels of the GitHub issue forms, so
// issues look the same whichever way they arrive and the triage workflow reads both.
export const FORMS = {
  comment: {
    title: (label) => `[comment] ${label}`,
    labels: ["feedback", "comment"],
    fields: [
      ["concept", "Term", "short"],
      ["current", "Current definition", "long"],
      ["verdict", "Is the current description right?", "short", true],
      ["comment", "Your comment", "long", true],
    ],
  },
  change: {
    title: (label) => `[change] ${label}`,
    labels: ["feedback", "change"],
    fields: [
      ["concept", "Term", "short"],
      ["current", "Current definition", "long"],
      ["field", "What should change?", "short", true],
      ["proposed", "Your suggestion", "long", true],
      ["why", "Why?", "long"],
    ],
  },
  new: {
    title: (label) => `[new term] under ${label}`,
    labels: ["feedback", "new-term"],
    fields: [
      ["parent", "Broader term", "short"],
      ["label", "Name of the new term", "short", true],
      ["definition", "What does it mean?", "long", true],
      ["synonyms", "Other names people use", "short"],
      ["example", "Example or source", "long"],
    ],
  },
  // A verdict on a proposed change (pull request), from its preview website: a comment on the pull request.
  proposal: {
    labels: [],
    fields: [
      ["verdict", "Verdict", "short", true],
      ["comment", "Comment", "long"],
    ],
    check(values) {
      if (!PROPOSAL_VERDICTS.includes(values.verdict)) throw new InputError("Please choose a verdict.");
      if (values.verdict !== "Looks good" && !String(values.comment || "").trim()) {
        throw new InputError("Please say what should change.");
      }
    },
  },
  // A verdict in a review campaign (reviews/<name>.yaml); same layout as .github/ISSUE_TEMPLATE/review.yml.
  review: {
    title: (label) => `[review] ${label}`,
    labels: ["feedback", "review"],
    fields: [
      ["review", "Review", "short", true],
      ["concept", "Term", "short"],
      ["verdict", "Verdict", "short", true],
      ["question", "Question", "short"], // a review card's question: the verdict is the answer to it
      ["comment", "Comment", "long"],
    ],
    check(values) {
      if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(String(values.review || ""))) throw new InputError("Unknown review.");
      if (!VERDICTS.includes(values.verdict)) throw new InputError("Please choose a verdict.");
      if (values.verdict !== "Looks good" && !String(values.question || "").trim() && !String(values.comment || "").trim()) {
        throw new InputError("Please say what should change.");
      }
    },
  },
};

const VERDICTS = ["Looks good", "Needs a change", "Not sure"];
const PROPOSAL_VERDICTS = ["Looks good", "Needs a change"];
const EMAIL = /^[^\s@<>()",;]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const KEEP_EMAIL_SECONDS = 365 * 24 * 3600; // at most a year, and until the feedback is closed

/** Whether this bot can email senders about replies. */
export function canNotify(env) {
  return !!(env.SENDERS && env.NOTIFY_SECRET && ((env.RESEND_API_KEY && env.MAIL_FROM) || env.MAIL_WEBHOOK_URL));
}

class InputError extends Error {}

function clean(value, kind) {
  let s = String(value ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  if (kind === "short") s = s.replace(/\s+/g, " ");
  if (s.length > LIMITS[kind]) throw new InputError("Your text is too long. Please shorten it.");
  // Don't let website visitors notify GitHub users: "@name" becomes "@​name".
  return s.replace(/@(?=[A-Za-z0-9])/g, "@​");
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean);
  const headers = { Vary: "Origin" };
  if (allowed.includes(origin) || allowed.includes("*")) {
    headers["Access-Control-Allow-Origin"] = origin || "*";
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return { headers, allowed: "Access-Control-Allow-Origin" in headers };
}

function json(status, data, headers) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json" } });
}

/** Build the GitHub issue (title, body, labels) from a submitted form. Throws InputError. A proposal
 * verdict becomes a comment instead: { pull, body }. */
export function buildIssue(data, env) {
  const form = FORMS[data.kind];
  if (!form) throw new InputError("Unknown kind of feedback.");
  const base = String(env.BASE_IRI || "");
  const term = String(data.term || "");
  const onto = base && String(env.ONTOLOGY_IRI || base + "ontology/");
  const known = (ns) => ns && term.startsWith(ns) && /^[A-Za-z0-9][A-Za-z0-9_\-.]*$/.test(term.slice(ns.length));
  if (data.kind === "proposal") return buildProposalComment(data, term && (known(onto) || known(base)) ? term : "", base);
  if (!known(onto) && !known(base)) {
    throw new InputError("This feedback is not about a known term.");
  }
  const label = clean(data.label, "short") || term.slice(base.length);
  const values = { ...(data.fields || {}), concept: `${label} (${term})`, parent: `${label} (${term})`, current: data.current };
  if (form.check) form.check(values);
  const sections = [];
  for (const [id, heading, kind, required] of form.fields) {
    const value = clean(values[id], kind);
    if (required && !value) throw new InputError(`Please fill in "${heading}".`);
    sections.push(`### ${heading}\n\n${value || "_No response_"}`);
  }
  for (const [id, heading] of [["page", "Page"], ["version", "Version"]]) {
    sections.push(`### ${heading}\n\n${clean(data[id], "short") || "_No response_"}`);
  }
  const name = clean(data.name, "short");
  // The email address never goes in the issue (it is public); the bot keeps it apart, see storeSender.
  const notified = !!data.email && canNotify(env);
  // The hidden marker tells the triage workflow that the sender has no GitHub account.
  sections.push(`---\n_Sent from the website${name ? ` by ${name}` : ""}, without a GitHub account. ` +
    (notified ? "Reply here; the sender asked to be emailed about replies and when this is closed._"
      : "Reply here; the sender is not notified, so they may check back on this page._") +
    "\n<!-- termloom:website-form -->");
  const body = sections.join("\n\n");
  if (body.length > LIMITS.body) throw new InputError("Your feedback is too long. Please shorten it.");
  return { title: form.title(label), body, labels: form.labels };
}

function buildProposalComment(data, term, base) {
  const pull = Number(data.pull);
  if (!Number.isInteger(pull) || pull < 1) throw new InputError("Unknown proposal.");
  const values = { ...(data.fields || {}) };
  FORMS.proposal.check(values);
  const verdict = clean(values.verdict, "short");
  const comment = clean(values.comment, "long");
  const name = clean(data.name, "short");
  const label = clean(data.label, "short") || (term ? term.slice(base.length) : "");
  const about = term ? `**${label}** (${term})` : "the proposal as a whole";
  const icon = verdict === "Looks good" ? "✅" : "✏️";
  const body = [`${icon} **${verdict}** on ${about}`, comment ? comment.split("\n").map((l) => "> " + l).join("\n") : "",
    `---\n_From the preview website${name ? ` by ${name}` : ""}, without a GitHub account._\n` +
    `<!-- termloom:proposal-verdict ${JSON.stringify({ term, verdict })} -->`].filter(Boolean).join("\n\n");
  if (body.length > LIMITS.body) throw new InputError("Your comment is too long. Please shorten it.");
  return { pull, body };
}

// -- email notifications ---------------------------------------------------------------------

/** The address to tell about replies, checked; "" for none. */
function senderEmail(data) {
  const email = String(data.email || "").trim();
  if (!email) return "";
  if (email.length > 254 || !EMAIL.test(email)) throw new InputError("Please check your email address.");
  return email;
}

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
  return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A link that stops the emails about one issue. */
export async function unsubscribeUrl(requestUrl, number, env) {
  const u = new URL(requestUrl);
  return `${u.origin}/unsubscribe?issue=${number}&key=${await hmac(String(env.NOTIFY_SECRET), "unsubscribe:" + number)}`;
}

async function sendMail(env, to, subject, text, fetchImpl) {
  if (env.MAIL_WEBHOOK_URL) {
    const r = await fetchImpl(env.MAIL_WEBHOOK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to, subject, text }) });
    return r.ok;
  }
  const r = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text }),
  });
  return r.ok;
}

/** POST /notify from the notify-senders workflow: { issue, event: "comment" | "closed", text, url, reason }. */
async function handleNotify(request, env, fetchImpl, headers) {
  if (!canNotify(env)) return json(404, { ok: false, error: "Notifications are off." }, headers);
  const auth = request.headers.get("Authorization") || "";
  if (auth !== `Bearer ${env.NOTIFY_SECRET}`) return json(401, { ok: false, error: "Not allowed." }, headers);
  let data;
  try { data = await request.json(); } catch (e) { return json(400, { ok: false, error: "Could not read." }, headers); }
  const number = Number(data.issue);
  if (!Number.isInteger(number) || number < 1 || !["comment", "closed"].includes(data.event)) {
    return json(400, { ok: false, error: "Needs issue and event." }, headers);
  }
  const stored = await env.SENDERS.get(`issue:${number}`, "json");
  if (!stored) return json(200, { ok: true, sent: false }, headers);
  const site = String(env.SITE_TITLE || "the vocabulary");
  const url = String(data.url || stored.url || "");
  const text = String(data.text || "").slice(0, LIMITS.long);
  const stop = await unsubscribeUrl(request.url, number, env);
  const greeting = stored.name ? `Hello ${stored.name},` : "Hello,";
  let subject, lines;
  if (data.event === "closed") {
    const done = data.reason === "completed";
    subject = `Your feedback was ${done ? "handled" : "closed"}: ${stored.title}`;
    lines = [greeting, "", done ? `Your feedback about ${site} was handled, and the change is or will soon be in the published version.`
      : `Your feedback about ${site} was closed${data.reason === "not_planned" ? " without a change" : ""}.`,
      text ? `\nThe last answer:\n\n${text}` : "", "", `See the whole conversation: ${url}`, "",
      "This is the last email about it; your email address has been deleted."];
  } else {
    subject = `A reply to your feedback: ${stored.title}`;
    lines = [greeting, "", `Someone answered your feedback about ${site}:`, "", text, "", `Read it and answer on: ${url}`, "",
      `Stop these emails: ${stop}`];
  }
  const sent = await sendMail(env, stored.email, subject, lines.join("\n"), fetchImpl);
  if (data.event === "closed") await env.SENDERS.delete(`issue:${number}`);
  return json(sent ? 200 : 502, { ok: sent, sent }, headers);
}

async function handleUnsubscribe(request, env) {
  const u = new URL(request.url);
  const number = Number(u.searchParams.get("issue"));
  const page = (msg) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">` +
    `<title>Emails</title><p style="font:16px system-ui;margin:3em auto;max-width:30em">${msg}</p>`, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  if (!canNotify(env) || !Number.isInteger(number) || u.searchParams.get("key") !== await hmac(String(env.NOTIFY_SECRET), "unsubscribe:" + number)) {
    return page("This link is not valid.");
  }
  await env.SENDERS.delete(`issue:${number}`);
  return page("Done: you won't get more emails about this feedback, and your email address has been deleted.");
}

async function verifyTurnstile(token, ip, secret, fetchImpl) {
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", String(token || ""));
  if (ip) form.append("remoteip", ip);
  const r = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const result = await r.json().catch(() => ({}));
  return result.success === true;
}

export async function handle(request, env, fetchImpl = fetch) {
  const { headers, allowed } = corsHeaders(request, env);
  const path = new URL(request.url).pathname;
  if (request.method === "GET" && path.startsWith("/auth/")) {
    return handleAuth(request, env, fetchImpl, headers);
  }
  if (request.method === "GET" && path === "/unsubscribe") return handleUnsubscribe(request, env);
  if (request.method === "POST" && path === "/notify") return handleNotify(request, env, fetchImpl, headers);
  if (request.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers });
  if (request.method !== "POST") return json(405, { ok: false, error: "Use POST." }, headers);
  if (!allowed) return json(403, { ok: false, error: "This website may not send feedback here." }, headers);

  let data;
  try {
    const text = await request.text();
    if (text.length > LIMITS.body * 2) throw new InputError("Your feedback is too long.");
    data = JSON.parse(text);
  } catch (e) {
    return json(400, { ok: false, error: e instanceof InputError ? e.message : "Could not read the form." }, headers);
  }

  // Spam traps: a hidden field that only bots fill in, and forms sent within seconds of opening.
  // Bots get a normal-looking answer so they don't adapt.
  const started = Number(data.started);
  const elapsed = (Date.now() - started) / 1000;
  const plausible = started > 0 && elapsed >= MIN_SECONDS && elapsed < MAX_SECONDS;
  if (data.website || !plausible) return json(200, { ok: true, url: null }, headers);

  if (env.TURNSTILE_SECRET) {
    const ip = request.headers.get("CF-Connecting-IP") || "";
    if (!(await verifyTurnstile(data.turnstile, ip, env.TURNSTILE_SECRET, fetchImpl))) {
      return json(403, { ok: false, error: "The spam check failed. Please reload the page and try again." }, headers);
    }
  }

  let issue, email;
  try {
    issue = buildIssue(data, env);
    email = data.kind === "proposal" ? "" : senderEmail(data);
  } catch (e) {
    if (e instanceof InputError) return json(400, { ok: false, error: e.message }, headers);
    throw e;
  }
  if (String(env.DRY_RUN) === "true") return json(200, { ok: true, url: null, dryRun: true, issue }, headers);

  const api = String(env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
  let token;
  try {
    token = await githubToken(env, api, fetchImpl);
  } catch (e) {
    console.log(String(e && e.message || e));
    return json(502, { ok: false, error: "Your feedback could not be saved right now. Please try again later." }, headers);
  }
  const gh = (method, path, body) => fetchImpl(`${api}/repos/${env.GITHUB_REPO}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "termloom-feedback-bot",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const failed = async (r) => {
    console.log(`GitHub answered ${r.status}: ${(await r.text()).slice(0, 500)}`);
    return json(502, { ok: false, error: "Your feedback could not be saved right now. Please try again later." }, headers);
  };
  if (data.kind === "proposal") {
    // Only open pull requests: a verdict on a proposal that was decided already can't change it.
    const pr = await gh("GET", `issues/${issue.pull}`);
    if (!pr.ok) return pr.status === 404 ? json(400, { ok: false, error: "Unknown proposal." }, headers) : failed(pr);
    const info = await pr.json();
    if (!info.pull_request) return json(400, { ok: false, error: "Unknown proposal." }, headers);
    if (info.state !== "open") return json(400, { ok: false, error: "This proposal has been decided already, so it takes no more verdicts." }, headers);
    const r = await gh("POST", `issues/${issue.pull}/comments`, { body: issue.body });
    if (!r.ok) return failed(r);
    const created = await r.json();
    return json(201, { ok: true, url: created.html_url, number: issue.pull }, headers);
  }
  const r = await gh("POST", "issues", issue);
  if (!r.ok) return failed(r);
  const created = await r.json();
  if (email && canNotify(env)) {
    await env.SENDERS.put(`issue:${created.number}`, JSON.stringify({ email, name: clean(data.name, "short"), title: issue.title, url: created.html_url }),
      { expirationTtl: KEEP_EMAIL_SECONDS });
  }
  return json(201, { ok: true, url: created.html_url, number: created.number, notify: !!email && canNotify(env) }, headers);
}

export default {
  fetch: (request, env) => handle(request, env),
};
