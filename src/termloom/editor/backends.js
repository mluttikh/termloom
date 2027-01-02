import { isAnswersPath, readAnswers, sourceOf } from "./answers.js";
import { isGuidePath, moduleOfGuide, readNos } from "./guideanswers.js";
import { blobSha, check, ConflictError, Repository } from "./github.js";
import { isSourcePath } from "./sourcefiles.js";
import { waitingItems } from "./waiting.js";

// What every editor on GitHub needs is in github.js; the screens find it here, beside the backends.
export { blobSha, checkToken, ConflictError, neededPermission, refusal, tokenUrl } from "./github.js";

// Where the editor reads and writes files. Both backends offer the same calls:
//   start()                 -> { user, canWrite, note }
//   read(path)              -> { text, sha } or null if the file doesn't exist; a picture of an article: { base64, sha }
//   write(path, text, sha, message) -> { sha }   (sha null: create; a stale sha is refused)
//   commit(changes, message) -> {}  several files in one commit (a move, a deletion, an undo);
//                              changes: [{ path, text (null: delete), sha (what the file must be now) }]; a picture
//                              of an article has `base64` instead of `text`
//   original(path)          -> { text } (a picture: { base64 }) or null: the file in the official version
//   me()                    -> who works here, for "I checked this": "@ann", or a name
//   stale()                 -> {stale: {article id: why it may be out of date}, staleChanges: {article id: [{name, field, was, now}]}, former: {old name: {key, until}}}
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
// Local only: rawUrl(path), the address of a picture of an article for the preview; version() and propose(), for Propose.

const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;
const VIEW = /^views\/[a-z0-9][a-z0-9-]*\.json$/;

/** Whether `path` is an article or a picture of one (in the articles folder, not reserved: articles.js). */
export function articleFile(settings, path) {
  const folder = settings.articles && settings.articles.path;
  if (!folder || !path.startsWith(folder + "/") || !(/\.md$/i.test(path) || PICTURE.test(path))) return false;
  return !path.slice(folder.length + 1).split("/").some((p) => !p || p.startsWith("_") || p.startsWith("."));
}
export const isPicture = (path) => PICTURE.test(path);

/** The command a maintainer runs to make a module (termloom add module), with each text in double quotes. */
export function addModuleCommand(m) {
  const q = (t) => `"${String(t).replace(/["\\$`]/g, "\\$&")}"`;
  return [`termloom add module ${m.id}`, m.title ? `--title ${q(m.title)}` : "", m.aim ? `--aim ${m.aim}` : "",
    m.steward ? `--steward ${m.steward}` : "", m.description ? `--description ${q(m.description)}` : "",
    ...(m.questions || []).map((x) => `--question ${q(x)}`)].filter(Boolean).join(" ");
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
    `- **Aim:** ${(settings.aims && settings.aims[m.aim]) || m.aim}`,
    `- **First questions:** ${(m.questions || []).join(" · ") || "(not given)"}`,
    `- **Steward:** ${m.steward || "(not given)"}`, "",
    "To make it, a maintainer runs this in the project, and opens a pull request with the result:", "",
    "```", addModuleCommand(m), "termloom github owners", "```",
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

/** The name of the article a feedback issue is about, "" when it is about something else. */
const articleOf = (body) => (/^###\s+Term\s*\n+Article: ([^\n]*?) \(/m.exec((body || "").replace(/\r/g, "")) || [])[1] || "";

/** Whether an issue is a suggestion that can be accepted (services/suggestions.py), and whether it was. */
export const isSuggestion = (kind) => kind === "change" || kind === "new-term";
const ACCEPTED = "accepted";

/** A suggestion as its page shows it (suggestionview.js), from GitHub's issue, its comments and the pull requests made from
 * it. */
export function suggestionItem(issue, comments, pulls) {
  return { ...feedbackItem(issue), labels: (issue.labels || []).map((l) => (typeof l === "string" ? l : l.name)), body: issue.body || "",
    open: issue.state === "open", author: issue.user?.login || "",
    said: comments.map((c) => ({ author: c.user?.login || "", body: c.body || "", created: c.created_at })),
    proposal: pulls.length ? { number: pulls[0].number, url: pulls[0].html_url } : null };
}

/** A feedback issue as the editor lists it. */
export function feedbackItem(issue) {
  const names = (issue.labels || []).map((l) => (typeof l === "string" ? l : l.name));
  const kind = ["review", "change", "new-term", "comment"].find((k) => names.includes(k)) || "comment";
  return { number: issue.number, title: issue.title, url: issue.html_url, kind, iri: feedbackTarget(issue.body),
    created: issue.created_at, updated: issue.updated_at || issue.created_at, comments: issue.comments || 0, ai: names.includes("ai-suggestion"),
    article: articleOf(issue.body), accepted: names.includes(ACCEPTED) };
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

  /** Another web address for the vocabulary: { files, elsewhere }, and with `write` also done (editing.py address). */
  async address(address, prefix, write = false) {
    return this.call("POST", "address", { address, prefix, write });
  }

  /** Rename, join or remove a module: { module, files, notes, elsewhere }, and with `write` also done (editing.py modules). */
  async modules(data) {
    return this.call("POST", "modules", data);
  }

  /** A new module, as termloom add module makes it (editing.py add_module). */
  async addModule(m) {
    return this.call("POST", "module", m);
  }

  /** What a web page says about itself (web_page.py), to fill in a source; a browser may not read it. */
  async readPage(url) {
    return this.call("POST", "page", { url });
  }

  /** What Propose would do now, and doing it: "propose", "save" (a version in Git) or "goon" (services/versions.py). */
  async version() {
    return this.call("GET", "version");
  }

  async propose(what) {
    return this.call("POST", "version", what);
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

  async me() {
    return (await this.call("GET", "me")).name;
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

  /** One suggestion, as it is on GitHub now. */
  async suggestion(number) {
    const r = await this.call("GET", `suggestion?number=${number}`);
    return suggestionItem(r.issue, r.comments, r.pulls);
  }

  /** Accept one ({ body: the issue's text with other words }, if those changed), or decline it ({ reason }). `seen` is the
   * issue's text as the person saw it. */
  async acceptSuggestion(number, { seen, body = null }) {
    await this.call("POST", "suggestion", { number, seen, accept: true, body });
  }

  async declineSuggestion(number, { seen, reason }) {
    await this.call("POST", "suggestion", { number, seen, accept: false, reason });
  }

  async waiting() {
    const r = await this.call("GET", "waiting");
    return r.available ? r.items : null;
  }
}

// -- GitHub: a personal branch per editing session, a pull request to submit -------------------------

export class GitHubBackend extends Repository {
  constructor(settings, token) {
    super(settings.github, token, { says: {
      conflict: "Someone else changed this term in the meantime. It has been reloaded; please make your change again.",
      readOnly: "You can't change this repository. Ask the vocabulary's maintainers for write access.",
    } });
    this.s = settings;
    this.kind = "github";
    this._public = null; // isPublic, asked once
  }

  /** Whether everybody can read the files; null when GitHub doesn't say. */
  async isPublic() {
    this._public ??= this.api("GET", "").then((r) => (typeof r.private === "boolean" ? !r.private : null), () => null);
    return this._public;
  }

  async readAt(path, ref) {
    return super.readAt(path, ref, isPicture(path));
  }

  async read(path) {
    return this.readAt(path, this.ref());
  }

  /** Commits made through GraphQL are signed by GitHub, so branch rules that require signed commits accept them. */
  async write(path, text, sha, message) {
    await this.commit([{ path, text, sha }], message);
    return { sha: await blobSha(text) };
  }

  async original(path) {
    const file = await this.readAt(path, this.base);
    return file ? (file.base64 !== undefined ? { base64: file.base64 } : { text: file.text }) : null;
  }

  async me() {
    return this.login ? `@${this.login}` : "";
  }

  async stale() {
    return null; // the website's snapshot has it, from the build
  }

  /** The vocabulary's files, views, answers (also the guide's) and articles changed on the branch (not other files a person changed by hand). */
  async changes() {
    return (await this.compare()).filter((f) => f.path.endsWith(".ttl") || VIEW.test(f.path) || isAnswersPath(f.path) || isGuidePath(f.path) || isSourcePath(f.path) || articleFile(this.s, f.path));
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

  /** One suggestion, as it is now. */
  async suggestion(number) {
    const head = `${this.gh.repo.split("/")[0]}:suggestion/issue-${number}`;
    return suggestionItem(...await Promise.all([this.api("GET", `issues/${number}`), this.every(`issues/${number}/comments`),
      this.api("GET", `pulls?state=open&head=${encodeURIComponent(head)}`)]));
  }

  /** Only what the person saw is decided on. */
  async asSeen(number, seen) {
    const issue = await this.api("GET", `issues/${number}`);
    if (issue.state === "open" && (issue.body || "") === seen) return;
    throw new ConflictError("The suggestion changed while you looked at it. It has been loaded again; please look once more.");
  }

  /** Accept one: with `body`, first the issue's text with other words; then the label from which the workflow
   * accept-suggestion.yml makes a pull request. */
  async acceptSuggestion(number, { seen, body = null }) {
    await this.asSeen(number, seen);
    if (body !== null && body !== seen) await this.api("PATCH", `issues/${number}`, { body });
    await this.api("POST", `issues/${number}/labels`, { labels: [ACCEPTED] });
    this._issues = null;
  }

  /** Decline one: the reason as a comment, for whoever suggested it, and the issue is closed. */
  async declineSuggestion(number, { seen, reason }) {
    await this.asSeen(number, seen);
    await this.api("POST", `issues/${number}/comments`, { body: `**Not taken over.** ${reason}` });
    await this.api("PATCH", `issues/${number}`, { state: "closed", state_reason: "not_planned" });
    this._issues = null;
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
        .filter((f) => f && (f.endsWith(".ttl") || isAnswersPath(f) || isGuidePath(f) || isSourcePath(f) || (articleFile(this.s, f) && !isPicture(f)))),
    })));
  }

  /** One proposal: its vocabulary files before (where it started from) and after, its comments and reviews; the
   * files this editor doesn't show (`others`), and how many GitHub didn't give (`missing`; it stops at 3,000). */
  async proposal(number) {
    const p = await this.api("GET", `pulls/${number}`);
    const cmp = await this.api("GET", `compare/${encodeURIComponent(p.base.sha)}...${encodeURIComponent(p.head.sha)}`);
    const start = (cmp.merge_base_commit && cmp.merge_base_commit.sha) || p.base.sha;
    const before = {}, after = {}, articles = [], pictures = [], answers = [], guides = [], sources = [], others = [];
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
      if (path && isGuidePath(path)) { // the guide's questions answered with a no, before and after
        const text = async (ref) => readNos(((await this.readAt(path, ref)) || {}).text);
        guides.push({ module: moduleOfGuide(path), before: f.status === "added" ? {} : await text(start), after: f.status === "removed" ? {} : await text(p.head.sha) });
        continue;
      }
      if (path && isSourcePath(path)) {
        const text = async (ref) => ((await this.readAt(path, ref)) || {}).text ?? null;
        sources.push({ path, before: f.status === "added" || was !== path ? null : await text(start), after: f.status === "removed" ? null : await text(p.head.sha) });
        if (was && was !== path && isSourcePath(was)) sources.push({ path: was, before: ((await this.readAt(was, start)) || {}).text ?? null, after: null });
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
      before, after, articles, pictures, answers, guides, sources, others, missing: Math.max(0, (p.changed_files || 0) - files.length),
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
}
