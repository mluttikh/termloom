// What each field of a term, class, property or individual is called, once, for everything that names it: the form, the
// commit messages, the checks, the Review room, the spreadsheet, the change summaries and the approvals. Python reads
// the list too (fields.py), so between `export const FIELDS = ` and `];` it is plain JSON.
//
//   id           its name in the code
//   one, many    its name in a sentence; `a`: with its article, when that isn't "a" or "an" as usual
//   label        its name in a list of statements, when that isn't `one` ("Subclass of: Vehicle")
//   title        its name above its box in the form and on the page, when that isn't `label` or `one` either
//   properties   the RDF properties it is; the first is the one a term has
//   list         there are usually several: a change says "examples changed", not "example changed"
//   text         its values are texts that people write
//   perLanguage  one per language: a new text replaces the old one
//   change       "minor": it adds without changing meaning (changes.js); "language": minor in a translation only.
//                Without it a change is major, or changes.js says when
//   told         AI assistants are told it, so a change is major in every language
//   form, onto   its key in a term's form (model.js) and in a class's, property's or individual's (ontology.js)
//   at           its data-field on the form, when that isn't `form`
//   sheet        its column in a spreadsheet: help text, whether it is `extra` (only there when a term has one),
//                other names of the column, whether other languages have one, and the kind of cell
import { NS } from "./turtle.js";

export const FIELDS = [
  {"id": "id", "one": "identifier", "many": "identifiers", "sheet": {"column": "id", "help": "Identifier, part of the term's web address. Leave it empty for a new term.", "aliases": ["identifier"]}},
  {"id": "name", "one": "name", "many": "names", "properties": ["skos:prefLabel", "rdfs:label"], "change": "language", "perLanguage": true, "text": true, "form": "labels", "at": "label", "onto": "labels", "sheet": {"column": "label", "help": "The preferred name.", "aliases": ["name", "preflabel", "term", "word"], "translated": true, "cell": "text"}},
  {"id": "otherName", "one": "other name", "many": "other names", "properties": ["skos:altLabel"], "a": "another name", "list": true, "change": "minor", "text": true, "form": "synonyms", "onto": "otherNames", "sheet": {"column": "synonyms", "help": "Other names, separated by semicolons.", "aliases": ["altlabel"], "translated": true, "cell": "names"}},
  {"id": "searchName", "one": "search-only name", "many": "search-only names", "properties": ["skos:hiddenLabel"], "list": true, "change": "minor", "text": true, "form": "searchNames", "sheet": {"column": "search_names", "help": "Search-only names: misspellings, old spellings and other words people search with that aren't right as a name, separated by semicolons. Searches find the term by them; pages don't show them.", "aliases": ["hiddenlabel"], "translated": true, "cell": "names"}},
  {"id": "definition", "one": "definition", "many": "definitions", "properties": ["skos:definition"], "change": "language", "perLanguage": true, "text": true, "form": "definitions", "at": "definition", "onto": "definitions", "sheet": {"column": "definition", "help": "One or two sentences: what kind of thing it is, and what makes it different.", "aliases": ["meaning", "description"], "translated": true, "cell": "text"}},
  {"id": "example", "one": "example", "many": "examples", "properties": ["skos:example"], "list": true, "change": "minor", "text": true, "form": "examples", "sheet": {"column": "examples", "translated": true, "help": "Examples of the term in use, one per line.", "aliases": ["example"], "cell": "lines"}},
  {"id": "scopeNote", "one": "scope note", "many": "scope notes", "properties": ["skos:scopeNote"], "change": "minor", "perLanguage": true, "text": true, "title": "Scope", "form": "scopeNotes", "at": "scope", "sheet": {"column": "scope_note", "help": "When to use the term, and when not.", "aliases": ["scopenote"], "translated": true, "cell": "text"}},
  {"id": "usageRule", "one": "usage rule", "many": "usage rules", "properties": ["cmns-av:usageNote"], "a": "a usage rule", "list": true, "told": true, "text": true, "form": "usage", "sheet": {"column": "usage_rules", "translated": true, "help": "Usage rules: how the term is used (what to use for what, and why), one per line. AI assistants are told these; a change is approved by the module's steward.", "aliases": ["usage", "usagenote", "usage_note", "usagerules"], "cell": "lines"}},
  {"id": "code", "one": "code", "many": "codes", "properties": ["skos:notation"], "list": true, "form": "codes", "sheet": {"column": "codes", "help": "Codes that data stores for the term, separated by semicolons, each with its code system in brackets: ROAD (Transport codes)."}},
  {"id": "broader", "one": "broader term", "many": "broader terms", "properties": ["skos:broader"], "form": "broader", "sheet": {"column": "broader", "help": "The broader term(s), by name or identifier, separated by semicolons. Empty for a top term."}},
  {"id": "related", "one": "related term", "many": "related terms", "properties": ["skos:related"], "list": true, "change": "minor", "form": "related", "sheet": {"column": "related", "help": "Related terms in other branches, separated by semicolons."}},
  {"id": "status", "one": "status", "many": "statuses", "properties": ["adms:status"], "form": "status", "onto": "status", "sheet": {"column": "status", "help": "draft, approved, deprecated or withdrawn."}},
  {"id": "replacement", "one": "replacement", "many": "replacements", "properties": ["dcterms:isReplacedBy"], "label": "Replaced by", "form": "replacedBy", "onto": "replacedBy", "sheet": {"column": "replaced_by", "help": "For a deprecated term: the term to use instead; for a term split in parts, each of them, separated by semicolons.", "aliases": ["replacedby"]}},
  {"id": "link", "one": "link", "many": "links", "properties": ["rdfs:seeAlso"], "label": "See also", "title": "Links", "list": true, "change": "minor", "form": "links", "sheet": {"column": "see_also", "help": "Web addresses about the same thing, separated by semicolons.", "aliases": ["seealso"]}},
  {"id": "expert", "one": "expert", "many": "experts", "properties": ["dcat:contactPoint"], "list": true, "change": "minor", "form": "experts", "sheet": {"column": "experts", "help": "Who to ask about the term: GitHub users or teams (@name, @organisation/team), separated by semicolons. Not taken over by narrower terms.", "aliases": ["expert", "contactpoint", "contact_point"]}},
  {"id": "group", "one": "group", "many": "groups", "list": true, "form": "groups", "sheet": {"column": "groups", "help": "The groups of terms it is in, by name or identifier, separated by semicolons. Only in a sheet whose terms are in a group; add the column to add one. A change is made in the group's own file.", "extra": true}},
  {"id": "quotedFrom", "one": "source it quotes", "many": "sources it quotes", "properties": ["cmns-av:directSource"], "label": "Quoted from", "title": "Quoted from", "list": true, "change": "minor", "text": true, "form": "quotedFrom", "onto": "quotedFrom", "sheet": {"column": "quoted_from", "help": "The source whose words the definition has, one per line: a source of the project with the place in it (@en-13698-1, clause 3.1), a text or a web address. Only in a sheet whose terms have one; add the column to add one.", "extra": true, "aliases": ["quotedfrom", "directsource"]}},
  {"id": "source", "one": "source", "many": "sources", "properties": ["dcterms:source"], "list": true, "change": "minor", "text": true, "form": "sources", "onto": "sources", "sheet": {"column": "sources", "help": "Where the definition comes from, one per line: a source of the project (@en-13698-1, clause 3.1), a text (ISO 445:2013) or a web address. Only in a sheet whose terms have sources; add the column to add one.", "extra": true, "aliases": ["source"]}},
  {"id": "note", "one": "note", "many": "notes", "properties": ["skos:note"], "list": true, "change": "minor", "text": true, "form": "notes", "sheet": {"column": "note", "help": "Notes: anything else readers should know, one per line. Only in a sheet whose terms have notes; add the column to add one.", "extra": true, "cell": "lines"}},
  {"id": "historyNote", "one": "history note", "many": "history notes", "properties": ["skos:historyNote"], "list": true, "change": "minor", "text": true, "title": "History", "form": "history", "sheet": {"column": "history_note", "help": "History notes: what the term used to mean or be called, one per line. Only in a sheet whose terms have them; add the column to add one.", "extra": true, "aliases": ["historynote"], "cell": "lines"}},
  {"id": "editorialNote", "one": "note for editors", "many": "notes for editors", "properties": ["skos:editorialNote"], "list": true, "change": "minor", "text": true, "form": "editorial", "sheet": {"column": "editorial_note", "help": "Notes for editors: questions and to-dos, not shown on the website, one per line. Only in a sheet whose terms have them; add the column to add one.", "extra": true, "aliases": ["editorialnote"], "cell": "lines"}},
  {"id": "changeNote", "one": "change note", "many": "change notes", "properties": ["skos:changeNote"], "list": true, "change": "minor", "text": true},
  {"id": "module", "one": "module", "many": "modules", "properties": ["skos:inScheme", "rdfs:isDefinedBy"], "form": "module"},
  {"id": "topTerm", "one": "top term of", "many": "top term of", "properties": ["skos:topConceptOf"]},
  {"id": "narrower", "one": "narrower term", "many": "narrower terms", "properties": ["skos:narrower"], "list": true},
  {"id": "exactMatch", "one": "exact match", "many": "exact matches", "properties": ["skos:exactMatch"], "change": "minor", "sheet": {"column": "exact_match", "help": "The same thing in another vocabulary: its web address, or a prefix of the project and its name there (schema:Organization), separated by semicolons. Only in a sheet whose terms have one; add the column to add one.", "extra": true, "aliases": ["exactmatch"]}},
  {"id": "closeMatch", "one": "close match", "many": "close matches", "properties": ["skos:closeMatch"], "change": "minor", "sheet": {"column": "close_match", "help": "Nearly the same thing in another vocabulary: its web address, or a prefix of the project and its name there (schema:Organization), separated by semicolons. Only in a sheet whose terms have one; add the column to add one.", "extra": true, "aliases": ["closematch"]}},
  {"id": "broadMatch", "one": "broader match", "many": "broader matches", "properties": ["skos:broadMatch"], "change": "minor", "sheet": {"column": "broad_match", "help": "A broader term in another vocabulary: its web address, or a prefix of the project and its name there (schema:Organization), separated by semicolons. Only in a sheet whose terms have one; add the column to add one.", "extra": true, "aliases": ["broadmatch"]}},
  {"id": "narrowMatch", "one": "narrower match", "many": "narrower matches", "properties": ["skos:narrowMatch"], "change": "minor", "sheet": {"column": "narrow_match", "help": "A narrower term in another vocabulary: its web address, or a prefix of the project and its name there (schema:Organization), separated by semicolons. Only in a sheet whose terms have one; add the column to add one.", "extra": true, "aliases": ["narrowmatch"]}},
  {"id": "relatedMatch", "one": "related match", "many": "related matches", "properties": ["skos:relatedMatch"], "change": "minor", "sheet": {"column": "related_match", "help": "A related term in another vocabulary: its web address, or a prefix of the project and its name there (schema:Organization), separated by semicolons. Only in a sheet whose terms have one; add the column to add one.", "extra": true, "aliases": ["relatedmatch"]}},
  {"id": "member", "one": "member", "many": "members", "properties": ["skos:member"], "list": true},
  {"id": "order", "one": "order", "many": "order", "properties": ["skos:memberList"]},
  {"id": "deprecated", "one": "deprecated mark", "many": "deprecated marks", "properties": ["owl:deprecated"], "label": "Deprecated"},
  {"id": "type", "one": "type", "many": "types", "properties": ["rdf:type"]},
  {"id": "comment", "one": "comment", "many": "comments", "properties": ["rdfs:comment"], "change": "language", "perLanguage": true, "text": true, "onto": "comments"},
  {"id": "superclass", "one": "superclass", "many": "superclasses", "properties": ["rdfs:subClassOf"], "label": "Subclass of", "list": true, "onto": "superclasses"},
  {"id": "equivalentClass", "one": "equivalent class", "many": "equivalent classes", "properties": ["owl:equivalentClass"], "label": "Equivalent to", "list": true, "onto": "equivalent"},
  {"id": "disjointClass", "one": "disjoint class", "many": "disjoint classes", "properties": ["owl:disjointWith"], "label": "Disjoint with", "list": true, "onto": "disjoint"},
  {"id": "modelledTerm", "one": "term it models", "many": "terms it models", "properties": ["dcterms:subject"], "label": "Models the term", "onto": "term"},
  {"id": "domain", "one": "domain", "many": "domains", "properties": ["rdfs:domain"], "label": "Domain", "list": true, "onto": "domain"},
  {"id": "range", "one": "range", "many": "ranges", "properties": ["rdfs:range"], "onto": "range"},
  {"id": "superproperty", "one": "superproperty", "many": "superproperties", "properties": ["rdfs:subPropertyOf"], "label": "Subproperty of", "list": true, "onto": "superproperties"},
  {"id": "inverse", "one": "inverse", "many": "inverses", "properties": ["owl:inverseOf"], "label": "Inverse of", "onto": "inverse"},
  {"id": "sameAs", "one": "same individual", "many": "same individuals", "properties": ["owl:sameAs"], "a": "the same individual", "label": "Same as", "list": true, "onto": "sameAs"},
  {"id": "differentFrom", "one": "different individual", "many": "different individuals", "properties": ["owl:differentFrom"], "label": "Different from", "list": true, "onto": "differentFrom"},
  {"id": "key", "one": "key", "many": "keys", "properties": ["owl:hasKey"], "label": "Key", "list": true, "onto": "keys"}
];

/** The fields whose values are sources: a web address, one of the project's sources, or a text; the text has no language of its own. */
export const SOURCE_FIELDS = ["quotedFrom", "source"];
const PREFIXES = { "cmns-av": NS.cmnsav };
const iriOf = (curie) => { const [p, name] = curie.split(":"); return (PREFIXES[p] || NS[p]) + name; };
const BY_ID = new Map(FIELDS.map((f) => [f.id, f]));
const BY_PROPERTY = new Map(FIELDS.flatMap((f) => (f.properties || []).map((p) => [iriOf(p), f])));

/** A name with its article: "a Shipment", "an Award notice", "a unit", "an hour". */
export const an = (n) => ((/^[aeiou]/i.test(n) && !/^(eu|uni|use|usu|uti|one\b|once)/i.test(n)) || /^(hour|honest|heir)/i.test(n) ? "an " : "a ") + n;

/** The field with this id. */
export const fieldNamed = (id) => BY_ID.get(id);
/** The field that is this RDF property (its IRI), or undefined. */
export const fieldOf = (property) => BY_PROPERTY.get(property);
/** The property a term has for the field: its IRI. */
export const propertyOf = (f) => iriOf(f.properties[0]);
/** "a scope note", "an example", "another name". */
export const withArticle = (f) => f.a || `${/^[aeiou]/.test(f.one) ? "an" : "a"} ${f.one}`;
/** Its name in a list of what changed: "definition", "examples". */
export const changed = (f) => (f.list ? f.many : f.one);
const capital = (s) => s[0].toUpperCase() + s.slice(1);
/** Its name before a value, in a list of statements: "Other name", "Subclass of". */
export const labelOf = (f) => f.label || capital(f.one);
/** The fields' names above their boxes in the form, by id: TITLES.otherName is "Other names". */
export const TITLES = Object.fromEntries(FIELDS.map((f) => [f.id, f.title || f.label || capital(changed(f))]));
