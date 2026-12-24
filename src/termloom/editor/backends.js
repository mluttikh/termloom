import { isAnswersPath, readAnswers, sourceOf } from "./answers.js";
import { waitingItems } from "./waiting.js";
// Where the editor reads and writes files. Both backends offer the same calls:
//   start()                 -> { user, canWrite, note }
//   read(path)              -> { text, sha } or null if the file doesn't exist; a picture of an article: { base64, sha }
//   write(path, text, sha, message) -> { sha }   (sha null: create; a stale sha is refused)
//   commit(changes, message) -> {}  several files in one commit (a move, a deletion, an undo);
//                              changes: [{ path, text (null: delete), sha (what the file must be now) }]; a picture
//                              of an article has `base64` instead of `text`
//   original(path)          -> { text } (a picture: { base64 }) or null: the file in the official version
//   stale()                 -> {stale: {article id: why it may be out of date}, former: {old name: {key, until}}}
//                              (from Git), or null when the snapshot has them
//   changes()               -> [{ path, status }]           files changed in this editing session
//   overlay()               -> { path: text | null }       current versions of the changed files
//   history(path)           -> [{ date, author, message, url, draft }]  the file's changes, newest first
//   feedback()              -> [{ number, title, url, kind, iri, created, comments }]  open feedback issues,
//                              or null when they can't be read (no GitHub, or no access)
//   waiting()               -> [{ number, kind, title, url, created, days, module, labels }]  open suggestions and
//                              pull requests, longest waiting first (waiting.js), or null as for feedback()
// GitHub only: inbox(modules, moduleOfPath) -> the open pull requests for the Inbox (inbox.js), with who is asked
// to review, the modules they change, and for this person's own whether changes were asked for and the checks.
// GitHub only: submit(title, body); after start(), `pull` (the open pull request) and `published` (a
// pull request of this person's that was merged in the last two weeks).
// Local only: rawUrl(path), the address of a picture of an article for the preview.

const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;
const VIEW = /^views\/[a-z0-9][a-z0-9-]*\.json$/;

/** Whether `path` is an article or a picture of one (in the articles folder, not reserved: articles.js). */
export function articleFile(settings, path) {
  const folder = settings.articles && settings.articles.path;
  if (!folder || !path.startsWith(folder + "/") || !(/\.md$/i.test(path) || PICTURE.test(path))) return false;
  return !path.slice(folder.length + 1).split("/").some((p) => !p || p.startsWith("_") || p.startsWith("."));
}
export const isPicture = (path) => PICTURE.test(path);

/** GitHub's page for a new fine-grained token, with name, description, owner, lifetime and the three
 *  permissions the editor needs already filled in (GitHub's template URLs); the person picks the
 *  repository and clicks Generate. */
export function tokenUrl(gh, title) {
  const owner = gh.repo.split("/")[0];
  const q = new URLSearchParams({
    name: `${title || "Vocabulary"} editor`.slice(0, 40),
    description: `For the editor of ${gh.repo}: save drafts and submit them for review.`,
    target_name: owner, expires_in: "90", contents: "write", pull_requests: "write", issues: "read",
  });
  return `${gh.webUrl}/settings/personal-access-tokens/new?${q}`;
}

/** Whether a pasted token will do, before it is kept: { ok, login } or { ok: false, problem } in plain
 *  words. It checks the token works and can see the repository, that the account may write to it, and that
 *  the token may do what the editor does when it starts (GitHubBackend.start): list the pull requests and
 *  look for drafts. (GitHub doesn't say which permissions a token was given; a missing write permission
 *  shows when saving.) */
export async function checkToken(gh, token, fetchFn = fetch) {
  token = (token || "").trim();
  if (!token) return { ok: false, problem: "Paste the token first." };
  if (/\s/.test(token)) return { ok: false, problem: "That has spaces in it; copy just the token, which starts with github_pat_." };
  const get = (url) => fetchFn(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
  let r;
  try { r = await get(`${gh.apiUrl}/user`); } catch { return { ok: false, problem: "Could not reach GitHub. Check your connection and try again." }; }
  if (r.status === 401) return { ok: false, problem: "GitHub doesn't accept this token. Check you copied all of it and that it hasn't expired." };
  if (!r.ok) return { ok: false, problem: `GitHub answered with an error (${r.status}). Try again in a minute.` };
  const login = (await r.json()).login;
  r = await get(`${gh.apiUrl}/repos/${gh.repo}`);
  if (r.status === 404 || r.status === 403) return { ok: false, problem: `This token can't see ${gh.repo}. On GitHub, edit the token and choose that repository under Repository access.` };
  if (!r.ok) return { ok: false, problem: `GitHub answered with an error (${r.status}). Try again in a minute.` };
  const repo = await r.json();
  if (repo.permissions && !repo.permissions.push) return { ok: false, login, problem: `Your account (${login}) may read ${gh.repo} but not change it. Ask a maintainer to add you; your token is fine.` };
  for (const [step, path] of [["pulls", "pulls?state=open&per_page=1"], ["branches", `git/matching-refs/heads/${BRANCH_PREFIX}`]]) {
    r = await get(`${gh.apiUrl}/repos/${gh.repo}/${path}`);
    if (!r.ok) return { ok: false, login, problem: refusal(await refused(r, step), gh) };
  }
  return { ok: true, login };
}

/** What the editor asks GitHub when it starts, in words people know, and the token permission it needs
 *  (as GitHub's token page names it). */
const STEPS = {
  user: { doing: () => "read your account" },
  repo: { doing: (repo) => `open ${repo}` },
  pulls: { doing: (repo) => `list the pull requests of ${repo}`, needs: "Pull requests: Read and write" },
  branches: { doing: (repo) => `look for your drafts in ${repo}`, needs: "Contents: Read and write" },
};
const PERMISSIONS = { contents: "Contents", pull_requests: "Pull requests", issues: "Issues", metadata: "Metadata" };

/** The permission a refused request needed, from GitHub's X-Accepted-GitHub-Permissions header
 *  ("contents=write" or "pull_requests=read; contents=read"), as the token page names it: "Contents: Read
 *  and write". "" when GitHub doesn't say. */
export function neededPermission(header) {
  const first = String(header || "").split(";")[0];
  return first.split(",").map((x) => x.trim()).filter(Boolean).map((x) => {
    const [name, level] = x.split("=");
    return `${PERMISSIONS[name] || name.replace(/_/g, " ")}: ${level === "write" ? "Read and write" : level === "read" ? "Read-only" : level}`;
  }).join(", ");
}

/** Why GitHub refused a token, in plain words: what the editor was doing, what GitHub said, and what to do.
 *  `e` has the status, the step (STEPS) and GitHub's message (check). */
export function refusal(e, gh) {
  const step = STEPS[e.step];
  const what = step ? `GitHub refused to ${step.doing(gh.repo)}.` : `GitHub refused a request (${e.status}).`;
  const said = e.github ? ` It said: "${e.github}".` : "";
  if (e.status === 401) return `${what}${said} The token isn't accepted any more: it may have expired or been revoked. Sign in again with a new token.`;
  const needs = (step && step.needs) || e.needs;
  const advice = /SAML|SSO|single sign-on/i.test(e.github || "")
    ? "Your organization uses single sign-on: on GitHub's list of your tokens, authorize this one for the organization (Configure SSO), then sign in again."
    : needs ? `The token needs the permission ${needs}: on GitHub, edit the token, give it that permission and sign in again. If your organization approves new tokens first, ask an owner to approve it.`
    : "The token may lack a permission, or your organization may not allow it yet: ask an owner of the organization.";
  return `${what}${said} ${advice}`;
}

/** The command a maintainer runs to make a module (termloom add-module), with each text in double quotes. */
export function addModuleCommand(m) {
  const q = (t) => `"${String(t).replace(/["\\$`]/g, "\\$&")}"`;
  return [`termloom add-module ${m.id}`, m.title ? `--title ${q(m.title)}` : "", m.stage ? `--stage ${m.stage}` : "",
    m.steward ? `--steward ${m.steward}` : "", m.description ? `--description ${q(m.description)}` : ""].filter(Boolean).join(" ");
}

/** A request for a new module, as a new GitHub issue for the maintainers: its address, with the title and the
 *  text filled in (the published editor can't make a module: the modules come from the build). */
export function moduleRequest(settings, m) {
  const gh = settings.github;
  const title = `New module: ${m.title || m.id}`;
  const body = [
    "A new module for the vocabulary, asked for in the editor.", "",
    `- **Name:** ${m.title || m.id}`,
    `- **Identifier:** ${m.id}`,
    `- **What it covers:** ${m.description || "(not given)"}`,
    `- **Stage:** ${(settings.stages && settings.stages[m.stage]) || m.stage}`,
    `- **Steward:** ${m.steward || "(not given)"}`, "",
    "To make it, a maintainer runs this in the project, and opens a pull request with the result:", "",
    "```", addModuleCommand(m), "termloom codeowners", "```",
  ].join("\n");
  const url = `${gh.webUrl.replace(/\/+$/, "")}/${gh.repo}/issues/new?${new URLSearchParams({ title, body })}`;
  return { title, body, url };
}

/** The term or class a feedback issue is about: the IRI in its "Term" (or "Broader term") answer. */
export function feedbackTarget(body) {
  const m = /^###\s+(?:Term|Broader term)\s*\n+([^\n]*)/m.exec(body || "");
  const iri = m && /\(([a-z][a-z0-9+.-]*:\/\/[^\s()]+)\)\s*$/i.exec(m[1].trim());
  return iri ? iri[1] : "";
}

/** A feedback issue as the editor lists it. */
export function feedbackItem(issue) {
  const names = (issue.labels || []).map((l) => (typeof l === "string" ? l : l.name));
  const kind = ["review", "change", "new-term", "comment"].find((k) => names.includes(k)) || "comment";
  return { number: issue.number, title: issue.title, url: issue.html_url, kind, iri: feedbackTarget(issue.body),
    created: issue.created_at, updated: issue.updated_at || issue.created_at, comments: issue.comments || 0, ai: names.includes("ai-suggestion") };
}

export class ConflictError extends Error {}

async function check(r, what) {
  if (r.ok) return r;
  throw await refused(r, "", what);
}

/** The error for a refused request: its status, GitHub's own message and the permission it needed. */
async function refused(r, step, what = "") {
  let message = "";
  try { message = (await r.json()).message || ""; } catch (e) { /* not JSON */ }
  const err = new Error(`${what || step} failed: ${r.status} ${message}`.trim());
  err.status = r.status;
  err.step = step;
  err.github = message;
  err.needs = neededPermission(r.headers && r.headers.get ? r.headers.get("x-accepted-github-permissions") : "");
  return err;
}

// -- local files, through `termloom edit` -------------------------------------------------------

export class LocalBackend {
  constructor(settings) {
    this.s = settings;
    this.kind = "local";
  }

  async call(method, path, body) {
    const r = await fetch("api/" + path, {
      method,
      headers: { "Content-Type": "application/json", "X-Termloom": "1" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 409) throw new ConflictError((await r.json()).message);
    return (await check(r, `${method} ${path}`)).json();
  }

  /** A new module, as termloom add-module makes it (editing.py add_module). */
  async addModule(m) {
    return this.call("POST", "module", m);
  }

  /** The editors of data that run on this computer now (beside.py). */
  async beside() {
    return this.call("GET", "beside");
  }

  async start() {
    return { user: "", canWrite: true }; // where changes go is said once, in the top bar (saving.js renderState)
  }

  async read(path) {
    const r = await this.call("GET", "file?path=" + encodeURIComponent(path));
    return r.exists ? (r.base64 !== undefined ? { base64: r.base64, sha: r.sha } : { text: r.text, sha: r.sha }) : null;
  }

  rawUrl(path) {
    return "api/raw?path=" + encodeURIComponent(path);
  }

  async stale() {
    return this.call("GET", "stale");
  }

  async write(path, text, sha, message) {
    return this.call("PUT", "file", { path, text, sha, message });
  }

  /** ai: the AI drafts used on the form, for termloom to record where the saved text came from. */
  async commit(changes, message, ai = [], discarded = []) {
    return this.call("POST", "commit", { changes, message, ...(ai.length ? { ai } : {}), ...(discarded.length ? { discarded } : {}) });
  }

  async original(path) {
    const r = await this.call("GET", "original?path=" + encodeURIComponent(path));
    return r.exists ? (r.base64 !== undefined ? { base64: r.base64 } : { text: r.text }) : null;
  }

  async changes() {
    return (await this.call("GET", "changes")).files;
  }

  async overlay() {
    return {}; // the snapshot is read live from disk
  }

  /** The competency questions' results per module, for readiness (only on this computer). */
  async questions() {
    return this.call("GET", "questions");
  }

  async history(path) {
    return (await this.call("GET", "history?path=" + encodeURIComponent(path))).commits;
  }

  async feedback() {
    const r = await this.call("GET", "feedback");
    return r.available ? r.issues.map(feedbackItem) : null;
  }

  async waiting() {
    const r = await this.call("GET", "waiting");
    return r.available ? r.items : null;
  }
}

// -- GitHub: a personal branch per editing session, a pull request to submit -------------------------

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBase64(text) {
  const bytes = enc.encode(text);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64) {
  return dec.decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
}

export const BRANCH_PREFIX = "edit/";

/** Git's object id for a file's content, as GitHub reports it for files. */
export async function blobSha(text) {
  const body = enc.encode(text);
  const head = enc.encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", all));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export class GitHubBackend {
  constructor(settings, token) {
    this.s = settings;
    this.gh = settings.github;
    this.token = token;
    this.kind = "github";
    this.branch = "";
    this.pull = null;
    this.step = () => {}; // told each slow step, in words, for the status bar
  }

  repoPath(path) {
    return (this.gh.path ? this.gh.path.replace(/\/+$/, "") + "/" : "") + path;
  }

  fromRepoPath(p) {
    const prefix = this.gh.path ? this.gh.path.replace(/\/+$/, "") + "/" : "";
    return p.startsWith(prefix) ? p.slice(prefix.length) : null;
  }

  async api(method, path, body, ok = []) {
    const repo = `${this.gh.apiUrl}/repos/${this.gh.repo}`;
    const url = path.startsWith("/") ? this.gh.apiUrl + path : path ? `${repo}/${path}` : repo;
    const r = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    if (ok.includes(r.status)) return { status: r.status };
    await check(r, `${method} ${path.split("?")[0]}`);
    return r.status === 204 ? {} : r.json();
  }

  async start() {
    // Each request says what it was for, so that a refusal can be explained (refusal).
    const step = (name, p) => p.catch((e) => { if (!e.step) e.step = name; throw e; });
    const me = await step("user", this.api("GET", "/user"));
    this.login = me.login;
    const repo = await step("repo", this.api("GET", ""));
    this.base = this.gh.branch || repo.default_branch;
    const canWrite = !!(repo.permissions && repo.permissions.push);
    // Continue the editing session of an open pull request of mine, if there is one.
    const owner = this.gh.repo.split("/")[0];
    const pulls = await step("pulls", this.api("GET", `pulls?state=open&base=${encodeURIComponent(this.base)}&per_page=100`));
    const mine = pulls.find((p) => p.user && p.user.login === this.login && p.head.ref.startsWith(BRANCH_PREFIX) &&
      p.head.repo && p.head.repo.full_name === this.gh.repo);
    if (mine) {
      this.branch = mine.head.ref;
      this.pull = { number: mine.number, url: mine.html_url, title: mine.title };
    } else {
      // An unsubmitted branch from earlier (not yet merged, no pull request).
      const refs = await step("branches", this.api("GET", `git/matching-refs/heads/${BRANCH_PREFIX}${encodeURIComponent(this.login)}-`));
      const candidates = refs.map((r) => r.ref.replace("refs/heads/", "")).sort().reverse();
      for (const b of candidates) {
        const closed = await step("pulls", this.api("GET", `pulls?state=closed&head=${encodeURIComponent(owner + ":" + b)}`));
        if (!closed.length) { this.branch = b; break; }
      }
    }
    this.published = null;
    if (!this.pull && !this.branch) {
      // Changes of mine that were accepted recently: the editor says so once they are published.
      const closed = await step("pulls", this.api("GET", `pulls?state=closed&base=${encodeURIComponent(this.base)}&sort=updated&direction=desc&per_page=30`));
      const last = closed.find((p) => p.user && p.user.login === this.login && p.head && p.head.ref.startsWith(BRANCH_PREFIX) && p.merged_at);
      if (last && Date.now() - Date.parse(last.merged_at) < 14 * 864e5) {
        this.published = { number: last.number, title: last.title, url: last.html_url, mergedAt: last.merged_at };
      }
    }
    return {
      user: this.login,
      canWrite,
      note: canWrite ? "" : "You can't change this repository. Ask the vocabulary's maintainers for write access.",
    };
  }

  ref() {
    return this.branch || this.base;
  }

  async read(path) {
    return this.readAt(path, this.ref());
  }

  async ensureBranch() {
    if (this.branch) return;
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
    const name = `${BRANCH_PREFIX}${this.login}-${stamp}`;
    this.step("Starting your changes on GitHub…");
    const head = await this.api("GET", `git/ref/heads/${encodeURIComponent(this.base)}`);
    await this.api("POST", "git/refs", { ref: `refs/heads/${name}`, sha: head.object.sha });
    this.branch = name;
  }

  graphqlUrl() {
    // github.com and ghe.com: <api>/graphql; Enterprise Server: https://host/api/graphql
    return /\/api\/v3\/?$/.test(this.gh.apiUrl) ? this.gh.apiUrl.replace(/\/v3\/?$/, "/graphql") : this.gh.apiUrl + "/graphql";
  }

  /** Commits made through GraphQL are signed by GitHub, so branch rules that require signed commits accept them. */
  async write(path, text, sha, message) {
    await this.commit([{ path, text, sha }], message);
    return { sha: await blobSha(text) };
  }

  async commit(changes, message) {
    await this.ensureBranch();
    for (let attempt = 0; attempt < 3; attempt++) {
      this.step("Checking that nobody else changed it…");
      const head = (await this.api("GET", `git/ref/heads/${encodeURIComponent(this.branch)}`)).object.sha;
      for (const c of changes) {
        const current = await this.readAt(c.path, head);
        if ((current ? current.sha : null) !== (c.sha || null)) {
          throw new ConflictError("Someone else changed this term in the meantime. It has been reloaded; please make your change again.");
        }
      }
      this.step("Saving on GitHub…");
      const { errors } = await this.commitOn(this.branch, head, changes, message);
      if (!errors) return {};
      if (!/expected|head/i.test(errors)) throw new Error(`Saving failed: ${errors}`);
      // The branch moved (a save from another tab); check the files again and retry.
    }
    throw new Error("Saving failed: the branch keeps changing. Please reload the editor.");
  }

  /** One commit on `branch`, which must be at `head`: the errors' text ("" when it worked) and the commit's sha. */
  async commitOn(branch, head, changes, message) {
    const r = await fetch(this.graphqlUrl(), {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }",
        variables: { input: {
          branch: { repositoryNameWithOwner: this.gh.repo, branchName: branch },
          expectedHeadOid: head,
          message: { headline: message },
          fileChanges: {
            additions: changes.filter((c) => c.text !== null || c.base64).map((c) => ({ path: this.repoPath(c.path), contents: c.base64 || toBase64(c.text) })),
            deletions: changes.filter((c) => c.text === null && !c.base64).map((c) => ({ path: this.repoPath(c.path) })),
          },
        } },
      }),
    });
    const result = await (await check(r, "Saving")).json();
    return { errors: (result.errors || []).map((e) => e.message).join(" "), oid: result.data?.createCommitOnBranch?.commit?.oid || "" };
  }

  async original(path) {
    const file = await this.readAt(path, this.base);
    return file ? (file.base64 !== undefined ? { base64: file.base64 } : { text: file.text }) : null;
  }

  async stale() {
    return null; // the website's snapshot has it, from the build
  }

  async readAt(path, ref) {
    const r = await fetch(`${this.gh.apiUrl}/repos/${this.gh.repo}/contents/${encodeURI(this.repoPath(path))}?ref=${encodeURIComponent(ref)}`, {
      headers: { Authorization: `Bearer ${this.token}`, Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
    if (r.status === 404) return null;
    const data = await (await check(r, "Reading " + path)).json();
    if (isPicture(path)) {
      let b64 = (data.content || "").replace(/\s/g, "");
      if (!b64 && data.size) b64 = (await this.api("GET", `git/blobs/${data.sha}`)).content.replace(/\s/g, ""); // over 1 MB
      return { base64: b64, sha: data.sha };
    }
    return { text: fromBase64(data.content), sha: data.sha };
  }

  async compare() {
    if (!this.branch) return [];
    const c = await this.api("GET", `compare/${encodeURIComponent(this.base)}...${encodeURIComponent(this.branch)}`);
    return (c.files || []).map((f) => ({ path: this.fromRepoPath(f.filename), status: f.status })).filter((f) => f.path);
  }

  /** The vocabulary's files, views, answers and articles changed on the branch (not other files a person changed by hand). */
  async changes() {
    return (await this.compare()).filter((f) => f.path.endsWith(".ttl") || VIEW.test(f.path) || isAnswersPath(f.path) || articleFile(this.s, f.path));
  }

  /** The changed files' texts; a picture is "" (it is there; its bytes are read when it is shown). */
  async overlay() {
    const out = {};
    for (const f of await this.changes()) {
      if (isPicture(f.path)) { out[f.path] = f.status === "removed" ? null : ""; continue; }
      const file = f.status === "removed" ? null : await this.read(f.path);
      out[f.path] = file ? file.text : null;
    }
    return out;
  }

  async history(path) {
    const ref = this.ref();
    const list = await this.api("GET", `commits?path=${encodeURIComponent(this.repoPath(path))}&sha=${encodeURIComponent(ref)}&per_page=30`);
    let draft = new Set();
    if (this.branch) {
      const c = await this.api("GET", `compare/${encodeURIComponent(this.base)}...${encodeURIComponent(this.branch)}`);
      draft = new Set((c.commits || []).map((x) => x.sha));
    }
    return list.map((c) => ({
      date: (c.commit.author || c.commit.committer || {}).date || "",
      author: (c.author && c.author.login ? "@" + c.author.login : (c.commit.author || {}).name) || "",
      message: (c.commit.message || "").split("\n")[0],
      url: c.html_url, draft: draft.has(c.sha),
    }));
  }

  async feedback() {
    return (await this.feedbackIssues()).map(feedbackItem);
  }

  async feedbackIssues() {
    if (this._issues) return this._issues;
    const out = [];
    for (let page = 1; page <= 5; page++) {
      const r = await this.api("GET", `issues?state=open&labels=feedback&per_page=100&page=${page}`);
      out.push(...r.filter((i) => !i.pull_request));
      if (r.length < 100) break;
    }
    return (this._issues = out);
  }

  async waiting(modules) {
    const pulls = [];
    for (let page = 1; page <= 3; page++) {
      const r = await this.api("GET", `pulls?state=open&per_page=100&page=${page}`);
      pulls.push(...r);
      if (r.length < 100) break;
    }
    return waitingItems(await this.feedbackIssues(), pulls, modules || [], new Date().toISOString().slice(0, 10));
  }

  /** Every item of a list, in as many pages of 100 as it takes (GitHub itself stops at 3,000 files). */
  async every(path) {
    const out = [];
    for (let page = 1; page <= 30; page++) {
      const r = await this.api("GET", `${path}?per_page=100&page=${page}`);
      out.push(...r);
      if (r.length < 100) break;
    }
    return out;
  }

  /** For the Inbox (inbox.js): the open pull requests, with who is asked to review and the modules they change
   * (from their module: labels, else their files); for this person's own, whether changes were asked for and
   * how the checks went; for others', whether this person decided on them as they are now. A read that is refused (such as the checks, without that permission) is left out. */
  async inbox(modules, moduleOfPath) {
    const pulls = [];
    for (let page = 1; page <= 3; page++) {
      const r = await this.api("GET", `pulls?state=open&per_page=100&page=${page}`);
      pulls.push(...r);
      if (r.length < 100) break;
    }
    const ids = new Set((modules || []).map((m) => m.id));
    const me = (this.login || "").toLowerCase();
    const quiet = (p) => p.catch(() => null);
    return Promise.all(pulls.slice(0, 60).map(async (p) => {
      const author = (p.user && p.user.login) || "";
      const own = author.toLowerCase() === me;
      let mods = (p.labels || []).map((l) => l.name).filter((l) => l.startsWith("module:") && ids.has(l.slice(7))).map((l) => l.slice(7));
      if (!mods.length && !own && !p.draft) {
        const files = (await quiet(this.every(`pulls/${p.number}/files`))) || [];
        mods = [...new Set(files.map((f) => this.fromRepoPath(f.filename)).filter(Boolean).map((f) => moduleOfPath(f)).filter(Boolean))];
      }
      const out = { number: p.number, title: p.title, url: p.html_url, author, created: p.created_at, updated: p.updated_at, draft: !!p.draft,
        reviewers: (p.requested_reviewers || []).map((u) => u.login), modules: mods, changesRequested: false, checks: "", decided: false };
      if (!own && !p.draft) {
        const reviews = (await quiet(this.every(`pulls/${p.number}/reviews`))) || [];
        const last = reviews.filter((r) => r.user && r.user.login.toLowerCase() === me && r.state !== "COMMENTED").pop();
        out.decided = !!last && last.commit_id === p.head.sha && ["APPROVED", "CHANGES_REQUESTED"].includes(last.state);
      }
      if (own) {
        const reviews = (await quiet(this.every(`pulls/${p.number}/reviews`))) || [];
        const last = new Map();
        for (const r of reviews) if (r.user && r.state !== "COMMENTED") last.set(r.user.login, r.state);
        out.changesRequested = [...last.values()].includes("CHANGES_REQUESTED");
        const runs = (await quiet(this.api("GET", `commits/${p.head.sha}/check-runs?per_page=100`)))?.check_runs || [];
        out.checks = runs.some((c) => ["failure", "timed_out", "action_required"].includes(c.conclusion)) ? "failure"
          : runs.some((c) => c.status !== "completed") ? "pending" : runs.length ? "success" : "";
      }
      return out;
    }));
  }

  // -- the Review room --------------------------------------------------------------------------------

  /** The open proposals (pull requests), with the vocabulary files each changes. */
  /** How many proposals (pull requests, not drafts) are open: for the top bar's Reviews. One request. */
  async proposalCount() {
    const r = await this.api("GET", "pulls?state=open&per_page=100");
    return r.filter((p) => !p.draft).length;
  }

  async proposals() {
    const pulls = [];
    for (let page = 1; page <= 3; page++) {
      const r = await this.api("GET", `pulls?state=open&per_page=100&page=${page}`);
      pulls.push(...r);
      if (r.length < 100) break;
    }
    return Promise.all(pulls.slice(0, 60).map(async (p) => ({
      number: p.number, title: p.title, url: p.html_url, author: (p.user && p.user.login) || "", created: p.created_at, draft: !!p.draft,
      files: (await this.every(`pulls/${p.number}/files`)).map((f) => this.fromRepoPath(f.filename))
        .filter((f) => f && (f.endsWith(".ttl") || isAnswersPath(f) || (articleFile(this.s, f) && !isPicture(f)))),
    })));
  }

  /** One proposal: its vocabulary files before (where it started from) and after, its comments and reviews; the
   * files this editor doesn't show (`others`), and how many GitHub didn't give (`missing`; it stops at 3,000). */
  async proposal(number) {
    const p = await this.api("GET", `pulls/${number}`);
    const cmp = await this.api("GET", `compare/${encodeURIComponent(p.base.sha)}...${encodeURIComponent(p.head.sha)}`);
    const start = (cmp.merge_base_commit && cmp.merge_base_commit.sha) || p.base.sha;
    const before = {}, after = {}, articles = [], pictures = [], answers = [], others = [];
    const files = await this.every(`pulls/${number}/files`);
    for (const f of files) {
      const path = this.fromRepoPath(f.filename);
      const was = f.previous_filename ? this.fromRepoPath(f.previous_filename) : path;
      if (path && isPicture(path) && articleFile(this.s, path) && f.status === "added") pictures.push(path); // for the Review room
      if (path && isAnswersPath(path)) { // the answers to what data asks for, before and after
        const text = async (ref) => readAnswers(((await this.readAt(path, ref)) || {}).text);
        answers.push({ source: sourceOf(path), before: f.status === "added" ? {} : await text(start), after: f.status === "removed" ? {} : await text(p.head.sha) });
        continue;
      }
      if (![path, was].some((x) => x && (x.endsWith(".ttl") || articleFile(this.s, x)))) others.push(f.filename);
      if (path && articleFile(this.s, path) && !isPicture(path)) { // an article: its text before and after
        articles.push({ path, was: was !== path ? was : "", status: f.status,
          before: f.status === "added" ? null : ((await this.readAt(was || path, start)) || {}).text ?? null,
          after: f.status === "removed" ? null : ((await this.readAt(path, p.head.sha)) || {}).text ?? null });
        continue;
      }
      if (path && path.endsWith(".ttl")) after[path] = f.status === "removed" ? null : ((await this.readAt(path, p.head.sha)) || {}).text ?? null;
      if (was && was.endsWith(".ttl")) {
        before[was] = f.status === "added" ? null : ((await this.readAt(was, start)) || {}).text ?? null;
        if (was !== path) after[was] = null;
      }
      if (path && path.endsWith(".ttl") && !(path in before)) before[path] = null;
    }
    const comments = await this.every(`issues/${number}/comments`);
    const reviews = await this.every(`pulls/${number}/reviews`);
    const login = (x) => (x && x.login) || "";
    return {
      number: p.number, title: p.title, url: p.html_url, body: p.body || "", author: login(p.user), created: p.created_at,
      open: p.state === "open", merged: !!p.merged, draft: !!p.draft, mine: login(p.user) === this.login,
      conflicted: p.mergeable === false || p.mergeable_state === "dirty", // GitHub works it out a moment after a change: null until then
      head: { ref: p.head.ref, sha: p.head.sha }, sameRepo: !!(p.head.repo && p.head.repo.full_name === this.gh.repo),
      before, after, articles, pictures, answers, others, missing: Math.max(0, (p.changed_files || 0) - files.length),
      comments: comments.map((c) => ({ id: c.id, author: login(c.user), body: c.body || "", created: c.created_at, url: c.html_url })),
      reviews: reviews.map((r) => ({ author: login(r.user), state: r.state, body: r.body || "", created: r.submitted_at })),
    };
  }

  async comment(number, body) {
    const c = await this.api("POST", `issues/${number}/comments`, { body });
    return { id: c.id, author: this.login, body, created: c.created_at || new Date().toISOString(), url: c.html_url };
  }

  /** Finishes a review: first takes the changes left out out of the proposal (`files`: {path: Turtle or
   * null}, one commit on its branch), then adds the review: APPROVE, REQUEST_CHANGES or COMMENT. The review is
   * for the commit that was looked at: without one, GitHub takes the newest, which nobody may have seen. */
  async review(proposal, { event, body, files = {}, message = "Leave out changes (review)" }) {
    const moved = () => new ConflictError("The proposal changed while you reviewed it. It has been reloaded; please review it again.");
    const changes = Object.entries(files).map(([path, text]) => ({ path, text }));
    let commit = proposal.head.sha;
    if (changes.length) {
      const { errors, oid } = await this.commitOn(proposal.head.ref, commit, changes, message);
      if (errors && /expected|head/i.test(errors)) throw moved();
      if (errors) throw new Error(`Saving failed: ${errors}`);
      commit = oid;
    }
    for (let tries = 0; ; tries++) {
      const head = (await this.api("GET", `pulls/${proposal.number}`)).head.sha;
      if (head === commit) break;
      if (head !== proposal.head.sha) throw moved();
      if (tries === 5) throw new Error("The changes were left out, but GitHub hasn't taken that in yet, so your review isn't added. Reload the page and add it again.");
      await new Promise((done) => setTimeout(done, 1000)); // it takes in the commit just made a moment later
    }
    await this.api("POST", `pulls/${proposal.number}/reviews`, { event, body, commit_id: commit });
  }

  async submit(title, body) {
    if (this.pull) return this.pull;
    this.step("Opening your proposal on GitHub…");
    const p = await this.api("POST", "pulls", { title, body, head: this.branch, base: this.base });
    this.pull = { number: p.number, url: p.html_url, title: p.title };
    return this.pull;
  }
}
