// Experts: the people to ask about a term, as dcat:contactPoint (R9.1). An expert is a user or team of the
// project's GitHub server (github.host; github.com by default), written as its page (https://github.com/ana-ops,
// https://github.com/orgs/acme/teams/fleet) and shown as @ana-ops or @acme/fleet; an e-mail address (mailto:)
// or another page works too. Not inherited from broader terms; at most MAX_EXPERTS per term (validate warns).
// Pure: the website, the editor and termloom ai serve use it; experts.py does the same in Python.

export const MAX_EXPERTS = 3;
export const GITHUB = "https://github.com";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const base = (web) => String(web || GITHUB).replace(/\/+$/, "");

/** How an expert's IRI is shown: @user, @org/team, the e-mail address, or the IRI itself. `web`: the
 * GitHub server (settings.githubWeb). */
export function handle(iri, web = GITHUB) {
  const v = String(iri || "");
  const at = escape(base(web)).replace(/^https/, "https?");
  let m = v.match(new RegExp(`^${at}/orgs/([A-Za-z0-9-]+)/teams/([A-Za-z0-9_.-]+)/?$`));
  if (m) return `@${m[1]}/${m[2]}`;
  m = v.match(new RegExp(`^${at}/([A-Za-z0-9-]+)/?$`));
  if (m) return `@${m[1]}`;
  if (v.startsWith("mailto:")) return v.slice("mailto:".length);
  return v;
}

/** The IRI of an expert as people write it (@user, @org/team, an e-mail address or a page); "" for none. */
export function iriOf(text, web = GITHUB) {
  const v = String(text || "").trim().replace(/[;,]+$/, "");
  if (!v) return "";
  let m = v.match(/^@([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)$/);
  if (m) return `${base(web)}/orgs/${m[1]}/teams/${m[2]}`;
  m = v.match(/^@([A-Za-z0-9-]+)$/);
  if (m) return `${base(web)}/${m[1]}`;
  if (/^mailto:/.test(v) || /^https?:\/\//.test(v)) return v;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `mailto:${v}`;
  m = v.match(/^([A-Za-z0-9-]+)$/);
  return m ? `${base(web)}/${m[1]}` : "";
}

/** Experts as people write them in one field: "@ana-ops; @acme/fleet" (also with commas or new lines). */
export function parse(text) {
  return String(text || "").split(/[;,\n]+/).map((x) => x.trim()).filter(Boolean);
}

/** The page of a steward (as ontology.yaml has it: @user or @org/team), or null. */
export function stewardHref(steward, web = GITHUB) {
  return iriOf(steward, web) || null;
}
