// The editor's GitHub backend against an in-memory GitHub (REST + the GraphQL commit mutation).
import { withNo } from "../../src/termloom/editor/guideanswers.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubBackend, LocalBackend, ConflictError, blobSha } from "../../src/termloom/editor/backends.js";

function fakeGitHub({ login = "ann", push = true } = {}) {
  const gh = { refs: { main: "c0" }, commits: { c0: { "vocab/a.ttl": "A\n" } }, pulls: [], calls: [], n: 0 };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || "GET";
    const path = u.pathname.replace("/api/v3", "");
    gh.calls.push(`${method} ${path}`);
    if (path === "/graphql") {
      const input = JSON.parse(init.body).variables.input;
      const branch = input.branch.branchName;
      if (gh.refs[branch] !== input.expectedHeadOid) return json({ errors: [{ message: "Expected branch to point to x" }] });
      const files = { ...gh.commits[gh.refs[branch]] };
      for (const a of input.fileChanges.additions) files[a.path] = /\.png$/.test(a.path) ? { b64: a.contents } : Buffer.from(a.contents, "base64").toString("utf8");
      for (const d of input.fileChanges.deletions || []) delete files[d.path];
      const oid = "c" + ++gh.n;
      gh.commits[oid] = files;
      gh.refs[branch] = oid;
      gh.lastMessage = input.message.headline;
      return json({ data: { createCommitOnBranch: { commit: { oid } } } });
    }
    if (path === "/user") return json({ login });
    const rest = path.replace("/repos/acme/vocab", "");
    if (rest === "") return json({ default_branch: "main", permissions: { push } });
    if (rest === "/pulls" && method === "GET") {
      const state = u.searchParams.get("state");
      return json(gh.pulls.filter((p) => p.state === state && (!u.searchParams.get("head") || `acme:${p.head.ref}` === u.searchParams.get("head"))));
    }
    if (rest === "/pulls" && method === "POST") {
      const b = JSON.parse(init.body);
      const p = { number: 7, html_url: "https://github.example/pr/7", title: b.title, state: "open", user: { login }, head: { ref: b.head, repo: { full_name: "acme/vocab" } } };
      gh.pulls.push(p);
      return json(p, 201);
    }
    let m = rest.match(/^\/git\/matching-refs\/heads\/(.*)$/);
    if (m) return json(Object.keys(gh.refs).filter((r) => r.startsWith(decodeURIComponent(m[1]))).map((r) => ({ ref: "refs/heads/" + r })));
    m = rest.match(/^\/git\/ref\/heads\/(.*)$/);
    if (m) return gh.refs[decodeURIComponent(m[1])] ? json({ object: { sha: gh.refs[decodeURIComponent(m[1])] } }) : json({}, 404);
    if (rest === "/git/refs" && method === "POST") {
      const b = JSON.parse(init.body);
      gh.refs[b.ref.replace("refs/heads/", "")] = b.sha;
      return json({}, 201);
    }
    m = rest.match(/^\/contents\/(.*)$/);
    if (m) {
      const ref = u.searchParams.get("ref");
      const files = gh.commits[gh.refs[ref] || ref];
      const text = files && files[decodeURIComponent(m[1])];
      if (text === undefined) return json({ message: "Not Found" }, 404);
      if (typeof text === "object") return json({ content: text.b64, sha: `png-${text.b64.length}`, size: text.b64.length });
      return json({ content: Buffer.from(text).toString("base64"), sha: await blobSha(text) });
    }
    m = rest.match(/^\/pulls\/(\d+)(\/files|\/reviews)?$/);
    if (m) {
      const p = gh.pulls.find((x) => x.number === +m[1]);
      const paged = (list) => json(list.slice((+u.searchParams.get("page") - 1) * 100, +u.searchParams.get("page") * 100));
      if (!m[2]) return json({ ...p, head: { ...p.head, sha: gh.refs[p.head.ref] }, base: { ref: "main", sha: p.baseSha } });
      if (m[2] === "/reviews" && method === "POST") { (gh.reviews ||= []).push(JSON.parse(init.body)); return json({}, 200); }
      if (m[2] === "/reviews") return json([]);
      const a = gh.commits[p.baseSha], b = gh.commits[gh.refs[p.head.ref]];
      return paged([...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter((f) => a[f] !== b[f])
        .map((f) => ({ filename: f, status: !(f in b) ? "removed" : f in a ? "modified" : "added" })));
    }
    m = rest.match(/^\/issues\/(\d+)\/comments$/);
    if (m && method === "POST") { (gh.comments ||= []).push(JSON.parse(init.body).body); return json({ id: 9, html_url: "u" }, 201); }
    if (m) return json((gh.comments || []).map((body, i) => ({ id: i, body, user: { login: "bo" }, created_at: "2026-12-01T10:00:00Z" })));
    m = rest.match(/^\/compare\/(.*)\.\.\.(.*)$/);
    if (m) {
      const at = (x) => gh.commits[gh.refs[decodeURIComponent(x)] || decodeURIComponent(x)];
      const a = at(m[1]), b = at(m[2]);
      return json({ merge_base_commit: { sha: gh.refs[decodeURIComponent(m[1])] || decodeURIComponent(m[1]) }, files: [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter((f) => a[f] !== b[f])
        .map((f) => ({ filename: f, status: !(f in b) ? "removed" : f in a ? "modified" : "added" })) });
    }
    return json({ message: `unexpected ${method} ${path}` }, 500);
  };
  return gh;
}

const settings = (apiUrl = "https://api.github.com") => ({ github: { repo: "acme/vocab", branch: "main", path: "", apiUrl } });

test("the first save creates a personal branch; saves are commits on it; main is untouched", async () => {
  const gh = fakeGitHub();
  const b = new GitHubBackend(settings(), "t");
  assert.deepEqual(await b.start(), { user: "ann", canWrite: true, note: "" });
  assert.equal(b.branch, "");
  const a = await b.read("vocab/a.ttl");
  await b.write("vocab/a.ttl", "A2\n", a.sha, 'Change "A"');
  assert.match(b.branch, /^edit\/ann-\d{14}$/);
  assert.equal(gh.commits[gh.refs[b.branch]]["vocab/a.ttl"], "A2\n");
  assert.equal(gh.commits[gh.refs.main]["vocab/a.ttl"], "A\n");
  await b.write("vocab/b.ttl", "B\n", null, 'Add term "B"');
  assert.deepEqual(await b.changes(), [{ path: "vocab/a.ttl", status: "modified" }, { path: "vocab/b.ttl", status: "added" }]);
  assert.deepEqual(await b.overlay(), { "vocab/a.ttl": "A2\n", "vocab/b.ttl": "B\n" });
});

test("a save based on an old version is refused", async () => {
  const gh = fakeGitHub();
  const b = new GitHubBackend(settings(), "t");
  await b.start();
  const a = await b.read("vocab/a.ttl");
  await b.write("vocab/a.ttl", "A2\n", a.sha, "first");
  await assert.rejects(b.write("vocab/a.ttl", "A3\n", a.sha, "stale"), ConflictError);
  await assert.rejects(b.write("vocab/a.ttl", "A3\n", a.sha, "stale"), { name: "ConflictError" }); // as ui.js knows it
  await assert.rejects(b.write("vocab/a.ttl", "A3\n", null, "creating an existing file"), ConflictError);
  assert.equal(gh.commits[gh.refs[b.branch]]["vocab/a.ttl"], "A2\n");
});

test("submitting opens a pull request, and the next session continues on its branch", async () => {
  const gh = fakeGitHub();
  const b = new GitHubBackend(settings(), "t");
  await b.start();
  await b.write("vocab/a.ttl", "A2\n", (await b.read("vocab/a.ttl")).sha, "x");
  const pr = await b.submit("Changes", "body");
  assert.equal(pr.number, 7);
  const again = new GitHubBackend(settings(), "t");
  await again.start();
  assert.equal(again.branch, b.branch);
  assert.equal(again.pull.number, 7);
  assert.equal((await again.read("vocab/a.ttl")).text, "A2\n");
  gh.pulls[0].state = "closed"; // after merging, a new session starts afresh
  const later = new GitHubBackend(settings(), "t");
  await later.start();
  assert.equal(later.branch, "");
});

test("read-only people are told so; Enterprise Server uses its own GraphQL address", async () => {
  fakeGitHub({ push: false });
  const b = new GitHubBackend(settings("https://git.acme.com/api/v3"), "t");
  const info = await b.start();
  assert.equal(info.canWrite, false);
  assert.match(info.note, /write access/);
  assert.equal(b.graphqlUrl(), "https://git.acme.com/api/graphql");
  assert.equal(new GitHubBackend(settings("https://api.acme.ghe.com"), "t").graphqlUrl(), "https://api.acme.ghe.com/graphql");
});

test("a move is one commit that deletes one file and adds another; original() reads the official version", async () => {
  const gh = fakeGitHub();
  const b = new GitHubBackend(settings(), "t");
  await b.start();
  const a = await b.read("vocab/a.ttl");
  await b.commit([{ path: "vocab/a.ttl", text: null, sha: a.sha }, { path: "vocab/x/a.ttl", text: "A\n", sha: null }], "Move");
  const files = gh.commits[gh.refs[b.branch]];
  assert.deepEqual(Object.keys(files), ["vocab/x/a.ttl"]);
  assert.equal(gh.lastMessage, "Move");
  assert.deepEqual(await b.changes(), [{ path: "vocab/a.ttl", status: "removed" }, { path: "vocab/x/a.ttl", status: "added" }]);
  assert.deepEqual(await b.original("vocab/a.ttl"), { text: "A\n" });
  assert.equal(await b.original("vocab/x/a.ttl"), null);
  // Nothing is committed when one of the files changed in the meantime.
  await assert.rejects(b.commit([{ path: "vocab/x/a.ttl", text: null, sha: "stale" }, { path: "vocab/b.ttl", text: "B\n", sha: null }], "x"), ConflictError);
  assert.equal(gh.refs[b.branch], Object.keys(gh.commits).at(-1));
  assert.ok(!("vocab/b.ttl" in gh.commits[gh.refs[b.branch]]));
});

test("the Review room: a proposal's files before and after; leaving changes out is one commit, then the review", async () => {
  const gh = fakeGitHub({ login: "steward" });
  gh.commits.h1 = { "vocab/a.ttl": "A2\n", "vocab/b.ttl": "B\n" };
  gh.refs["edit/ann-1"] = "h1";
  gh.pulls.push({ number: 3, title: "Change A", state: "open", html_url: "https://github.example/pr/3", user: { login: "ann" },
    created_at: "2026-12-01T09:00:00Z", head: { ref: "edit/ann-1", repo: { full_name: "acme/vocab" } }, baseSha: "c0" });
  const b = new GitHubBackend(settings(), "t");
  await b.start();
  assert.deepEqual((await b.proposals()).map((p) => [p.number, p.author, p.files]), [[3, "ann", ["vocab/a.ttl", "vocab/b.ttl"]]]);
  const p = await b.proposal(3);
  assert.deepEqual([p.before, p.after, p.mine, p.sameRepo, p.head.sha], [{ "vocab/a.ttl": "A\n", "vocab/b.ttl": null }, { "vocab/a.ttl": "A2\n", "vocab/b.ttl": "B\n" }, false, true, "h1"]);
  await b.comment(3, "Why B?");
  assert.equal((await b.proposal(3)).comments[0].body, "Why B?");
  await b.review(p, { event: "APPROVE", body: "ok", files: { "vocab/b.ttl": null } });
  assert.deepEqual(gh.commits[gh.refs["edit/ann-1"]], { "vocab/a.ttl": "A2\n" });
  assert.deepEqual(gh.reviews, [{ event: "APPROVE", body: "ok", commit_id: gh.refs["edit/ann-1"] }]); // for the commit it made
  // the proposal moved on meanwhile: nothing is saved, and the review isn't added
  await assert.rejects(b.review(p, { event: "APPROVE", body: "ok", files: { "vocab/a.ttl": "A\n" } }), ConflictError);
  await assert.rejects(b.review(p, { event: "APPROVE", body: "ok" }), ConflictError);
  assert.equal(gh.reviews.length, 1);
  await b.review(await b.proposal(3), { event: "APPROVE", body: "again" });
  assert.equal(gh.reviews[1].commit_id, gh.refs["edit/ann-1"]);
});

test("the Review room: a large proposal is read whole; what isn't shown is said", async () => {
  const gh = fakeGitHub({ login: "steward" });
  gh.commits.h1 = { "vocab/a.ttl": "A\n", "ontology.yaml": "title: x\n" };
  for (let i = 0; i < 130; i++) gh.commits.h1[`vocab/t${i}.ttl`] = `${i}\n`;
  gh.refs["edit/ann-1"] = "h1";
  const pull = { number: 3, title: "Many", state: "open", html_url: "u", user: { login: "ann" }, created_at: "2026-12-01T09:00:00Z",
    head: { ref: "edit/ann-1", repo: { full_name: "acme/vocab" } }, baseSha: "c0", changed_files: 131 };
  gh.pulls.push(pull);
  const b = new GitHubBackend(settings(), "t");
  await b.start();
  assert.equal((await b.proposals())[0].files.length, 130);
  const p = await b.proposal(3);
  assert.deepEqual([Object.keys(p.after).length, p.others, p.missing], [130, ["ontology.yaml"], 0]);
  pull.changed_files = 140; // GitHub gives fewer files than the proposal has
  assert.equal((await b.proposal(3)).missing, 9);
});

test("sources: changed ones are part of your changes, and a proposal has them before and after", async () => {
  const gh = fakeGitHub({ login: "steward" });
  gh.commits.c0["sources/old.md"] = "old\n";
  gh.commits.h1 = { "vocab/a.ttl": "A\n", "sources/new.md": "new\n", "sources/README.md": "r\n" };
  gh.refs["edit/ann-1"] = "h1";
  gh.pulls.push({ number: 3, title: "Sources", state: "open", html_url: "u", user: { login: "ann" }, created_at: "2026-12-01T09:00:00Z",
    head: { ref: "edit/ann-1", repo: { full_name: "acme/vocab" } }, baseSha: "c0" });
  const b = new GitHubBackend(settings(), "t");
  await b.start();
  assert.equal(await b.isPublic(), null); // GitHub didn't say
  const p = await b.proposal(3);
  assert.deepEqual(p.sources.sort((x, y) => (x.path < y.path ? -1 : 1)), [{ path: "sources/new.md", before: null, after: "new\n" }, { path: "sources/old.md", before: "old\n", after: null }]);
  assert.deepEqual(p.others, ["sources/README.md"]);
  await b.commit([{ path: "sources/mine.md", text: "m\n", sha: null }], "Add source");
  assert.deepEqual(await b.changes(), [{ path: "sources/mine.md", status: "added" }]);
  assert.deepEqual(await b.overlay(), { "sources/mine.md": "m\n" });
});

test("the token page comes filled in, and a pasted token is checked in plain words", async () => {
  const { tokenUrl, checkToken } = await import("../../src/termloom/editor/backends.js");
  const gh = { repo: "acme/vocab", webUrl: "https://github.com", apiUrl: "https://api.github.com" };
  const url = new URL(tokenUrl(gh, "Acme Logistics Vocabulary"));
  assert.equal(url.pathname, "/settings/personal-access-tokens/new");
  assert.equal(url.searchParams.get("target_name"), "acme");
  assert.equal(url.searchParams.get("contents"), "write");
  assert.equal(url.searchParams.get("pull_requests"), "write");
  assert.equal(url.searchParams.get("issues"), "read"); // varda's editor only shows them
  assert.equal(new URL(tokenUrl(gh, "x", { issues: "write" })).searchParams.get("issues"), "write"); // to decide on suggestions
  assert.ok(url.searchParams.get("name").length <= 40);
  const answers = (user, repo) => async (u) => (u.endsWith("/user") ? user : repo);
  const res = (status, body = {}) => ({ status, ok: status < 300, json: async () => body });
  assert.match((await checkToken(gh, "")).problem, /Paste/);
  assert.match((await checkToken(gh, "x", answers(res(401)))).problem, /doesn't accept/);
  assert.match((await checkToken(gh, "x", answers(res(200, { login: "ann" }), res(404)))).problem, /can't see acme\/vocab/);
  assert.match((await checkToken(gh, "x", answers(res(200, { login: "ann" }), res(200, { permissions: { push: false } })))).problem, /not change it/);
  assert.deepEqual(await checkToken(gh, " x ", answers(res(200, { login: "ann" }), res(200, { permissions: { push: true } }))), { ok: true, login: "ann" });
});

test("a token without a permission the editor needs is refused at sign-in, saying which one", async () => {
  const { checkToken } = await import("../../src/termloom/editor/backends.js");
  const gh = { repo: "acme/vocab", webUrl: "https://github.com", apiUrl: "https://api.github.com" };
  const said = "Resource not accessible by personal access token";
  const res = (status, body = {}, headers = {}) => ({ status, ok: status < 300, json: async () => body, headers: new Headers(headers) });
  const answers = (refuse) => async (u) => {
    if (u.endsWith("/user")) return res(200, { login: "ann" });
    if (refuse.test(u)) return res(403, { message: said }, { "X-Accepted-GitHub-Permissions": "pull_requests=read" });
    return res(200, u.includes("/pulls") || u.includes("/git/") ? [] : { permissions: { push: true } });
  };
  const pulls = await checkToken(gh, "x", answers(/\/pulls/));
  assert.equal(pulls.ok, false);
  assert.match(pulls.problem, /GitHub refused to list the pull requests of acme\/vocab\. It said: "Resource not accessible by personal access token"\./);
  assert.match(pulls.problem, /needs the permission Pull requests: Read and write/, "what the editor needs, not only what listing needs");
  assert.match((await checkToken(gh, "x", answers(/\/git\/matching-refs/))).problem, /look for your drafts.*Contents: Read and write/);
  assert.equal((await checkToken(gh, "x", answers(/nothing/))).ok, true);
});

test("when GitHub refuses the editor at the start, the error says what it was doing and what to do", async () => {
  const { refusal, neededPermission } = await import("../../src/termloom/editor/backends.js");
  fakeGitHub();
  const fake = globalThis.fetch;
  globalThis.fetch = async (url, init) => (new URL(url).pathname.endsWith("/pulls")
    ? new Response(JSON.stringify({ message: "Resource not accessible by personal access token" }), { status: 403, headers: { "X-Accepted-GitHub-Permissions": "pull_requests=read" } })
    : fake(url, init));
  const e = await new GitHubBackend(settings(), "t").start().then(() => null, (x) => x);
  assert.equal(e.status, 403);
  assert.equal(e.step, "pulls");
  assert.equal(e.needs, "Pull requests: Read-only");
  const gh = settings().github;
  assert.match(refusal(e, gh), /^GitHub refused to list the pull requests of acme\/vocab\. It said: ".+"\. The token needs the permission Pull requests: Read and write/);
  assert.match(refusal({ ...e, github: "Resource protected by organization SAML enforcement." }, gh), /single sign-on.*Configure SSO/);
  assert.match(refusal({ status: 401, step: "user", github: "Bad credentials" }, gh), /read your account.*expired or been revoked/);
  assert.equal(neededPermission("contents=write; pull_requests=read"), "Contents: Read and write");
  assert.equal(neededPermission(null), "");
});

test("a request for a new module: a GitHub issue for the maintainers, with the command to run", async () => {
  const { moduleRequest, addModuleCommand } = await import("../../src/termloom/editor/backends.js");
  const m = { id: "customs", title: 'Customs "and" duties', aim: "ontology", steward: "@ann", description: "Costs $5 `each`.", questions: ["What does \"free\" cost?"] };
  assert.equal(addModuleCommand(m), 'termloom add module customs --title "Customs \\"and\\" duties" --aim ontology --steward @ann --description "Costs \\$5 \\`each\\`." --question "What does \\"free\\" cost?"');
  assert.equal(addModuleCommand({ id: "x" }), "termloom add module x");
  const r = moduleRequest({ github: { repo: "acme/vocab", webUrl: "https://github.com/" }, aims: { ontology: "An ontology" } }, m);
  const u = new URL(r.url);
  assert.equal(u.origin + u.pathname, "https://github.com/acme/vocab/issues/new");
  assert.equal(u.searchParams.get("title"), 'New module: Customs "and" duties');
  assert.match(u.searchParams.get("body"), /- \*\*Aim:\*\* An ontology\n- \*\*First questions:\*\* What does "free" cost\?\n- \*\*Steward:\*\* @ann/);
  assert.ok(u.searchParams.get("body").includes(addModuleCommand(m) + "\ntermloom github owners"));
});

test("articles: a picture is committed as its bytes; articles and pictures are changes; a proposal's articles before and after", async () => {
  const gh = fakeGitHub();
  const s = { ...settings(), articles: { path: "articles" } };
  const b = new GitHubBackend(s, "t");
  await b.start();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00]).toString("base64");
  await b.commit([{ path: "articles/m/a.md", text: "# A\n\n![dot](assets/a-1.png)\n", sha: null },
    { path: "articles/m/assets/a-1.png", base64: png, sha: null }, { path: "notes/other.txt", text: "x", sha: null }], "Add the article");
  const files = gh.commits[gh.refs[b.branch]];
  assert.deepEqual(files["articles/m/assets/a-1.png"], { b64: png }, "the bytes, not text");
  assert.deepEqual((await b.changes()).map((f) => f.path), ["articles/m/a.md", "articles/m/assets/a-1.png"], "not other files");
  assert.deepEqual(await b.overlay(), { "articles/m/a.md": "# A\n\n![dot](assets/a-1.png)\n", "articles/m/assets/a-1.png": "" });
  assert.deepEqual(await b.read("articles/m/assets/a-1.png"), { base64: png, sha: `png-${png.length}` });
  gh.pulls.push({ number: 4, title: "An article", state: "open", html_url: "u", user: { login: "bo" }, created_at: "2026-12-01T09:00:00Z",
    head: { ref: b.branch, repo: { full_name: "acme/vocab" } }, baseSha: "c0" });
  assert.deepEqual((await b.proposals())[0].files, ["articles/m/a.md"]);
  const p = await b.proposal(4);
  assert.deepEqual(p.articles, [{ path: "articles/m/a.md", was: "", status: "added", before: null, after: "# A\n\n![dot](assets/a-1.png)\n" }]);
  assert.deepEqual(p.after, {}, "articles aren't Turtle");
  assert.deepEqual(p.pictures, ["articles/m/assets/a-1.png"], "the pictures it adds: they go with a left-out article");
});

test("an answer to what data asks for is a change, and a proposal's answers are read before and after", async () => {
  const gh = fakeGitHub();
  const b = new GitHubBackend(settings(), "t");
  await b.start();
  const path = "data/mart.answers.json", text = '{\n "Party.fax": {\n  "asked": "A fax",\n  "no": "Nobody uses it."\n }\n}\n';
  await b.commit([{ path, text, sha: null }, { path: "data/mart.bindings.json", text: "{}", sha: null }], "Answer mart");
  assert.deepEqual(await b.changes(), [{ path, status: "added" }], "not the manifest");
  assert.deepEqual(await b.overlay(), { [path]: text });
  gh.pulls.push({ number: 5, title: "Answers", state: "open", html_url: "u", user: { login: "bo" }, created_at: "2026-12-01T09:00:00Z",
    head: { ref: b.branch, repo: { full_name: "acme/vocab" } }, baseSha: "c0" });
  assert.deepEqual((await b.proposals())[0].files, [path]);
  const p = await b.proposal(5);
  assert.deepEqual(p.answers, [{ source: "mart", before: {}, after: { "Party.fax": { asked: "A fax", no: "Nobody uses it." } } }]);
  assert.deepEqual(p.others, ["data/mart.bindings.json"]);
});

test("a no to a question of the guide is a change, and a proposal's are read before and after", async () => {
  const gh = fakeGitHub();
  const b = new GitHubBackend(settings(), "t");
  await b.start();
  const about = ["https://example.org/def/pallet"], path = "guide/shipping.json", text = withNo(null, "choose-classes", about, "A list.");
  await b.commit([{ path, text, sha: null }], "Answer the guide");
  assert.deepEqual(await b.changes(), [{ path, status: "added" }]);
  assert.deepEqual(await b.overlay(), { [path]: text });
  gh.pulls.push({ number: 5, title: "Guide", state: "open", html_url: "u", user: { login: "bo" }, created_at: "2026-12-01T09:00:00Z",
    head: { ref: b.branch, repo: { full_name: "acme/vocab" } }, baseSha: "c0" });
  assert.deepEqual((await b.proposals())[0].files, [path]);
  const p = await b.proposal(5);
  assert.deepEqual(p.guides, [{ module: "shipping", before: {}, after: { "choose-classes": [{ about, why: "A list." }] } }]);
  assert.deepEqual(p.others, []);
});

test("on your computer there is no notice: where changes go is said once, in the top bar", async () => {
  assert.deepEqual(await new LocalBackend({}).start(), { user: "", canWrite: true });
});

test("a file that moved on the branch is one less and one more, so nothing is there twice", async () => {
  const gh = fakeGitHub();
  gh.refs["edit/ann-1"] = "c1";
  gh.commits.c1 = { "vocab/b.ttl": "A\n" };
  const usual = globalThis.fetch;
  globalThis.fetch = async (url, init) => (/\/compare\//.test(String(url)) // as GitHub answers it
    ? new Response(JSON.stringify({ merge_base_commit: { sha: "c0" }, commits: [], files: [{ status: "renamed", filename: "vocab/b.ttl", previous_filename: "vocab/a.ttl" }] }))
    : usual(url, init));
  const b = new GitHubBackend(settings(), "t");
  await b.start();
  assert.deepEqual(await b.changes(), [{ path: "vocab/a.ttl", status: "removed" }, { path: "vocab/b.ttl", status: "added" }]);
  assert.deepEqual(await b.overlay(), { "vocab/a.ttl": null, "vocab/b.ttl": "A\n" });
  assert.equal(b.began, "c0");
});
