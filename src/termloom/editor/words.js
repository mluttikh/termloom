// The words of the forms that need explaining: what each means, in a sentence or two that anybody can read, and its
// formal name for who knows the standards. The forms show it behind a question mark (addWords in formhelp.js), and
// docs/concepts/building-blocks.md starts each word with the same sentences and then explains it in full. A test reads
// this list, so between `export const WORDS = ` and `];` it is plain JSON.
//
//   name     the word, as the form has it, and its heading in the documentation
//   group    the part of the documentation's page it is in
//   field    where it is on the form: its data-field; or
//   section  the title of its section; or
//   kind     the form's own kind, whose word is above its title
//   only     only on the form of this kind
//   formal   its name in SKOS, RDF Schema or OWL
//   say      what it means, with what people often miss
export const WORDS = [
  {"name": "Broader term", "group": "Terms", "field": "broader", "formal": "skos:broader", "say": "A more general term, and no more than that. It doesn't say that every one of these is also one of those."},
  {"name": "Codes", "group": "Terms", "section": "Codes", "formal": "skos:notation", "say": "What systems and data store for this term. Each code belongs to a code system, so two systems can use the same code for different things."},
  {"name": "Class", "group": "Classes", "kind": "class", "formal": "owl:Class", "say": "A set of things, such as all shipments. One thing can be in several classes at once, unless you say that they never overlap."},
  {"name": "Subclass of", "group": "Classes", "field": "superclasses", "formal": "rdfs:subClassOf", "say": "Every member of this class is also a member of the broader one, and all its rules hold here too. You can add rules, but not switch one off."},
  {"name": "Disjoint with", "group": "Classes", "field": "disjoint", "formal": "owl:disjointWith", "say": "Nothing can be a member of both classes. As long as you don't say this, they may overlap."},
  {"name": "Full definition", "group": "Classes", "section": "Full definition (equivalent class)", "formal": "owl:equivalentClass", "say": "What makes something a member. Whatever fits the definition is one, even if nobody said so."},
  {"name": "Rules", "group": "Classes", "section": "Rules", "formal": "owl:Restriction", "say": "What is true of every member. To a reasoner, a missing value is not an error, only something not known yet. Checks on data do report it."},
  {"name": "Keys", "group": "Classes", "section": "Keys", "formal": "owl:hasKey", "say": "Properties that together identify a member. Two things with the same key are not refused: a reasoner concludes that they are one and the same."},
  {"name": "Domain", "group": "Properties", "field": "domain", "formal": "rdfs:domain", "say": "A conclusion, not a filter. Whatever has this property counts as a member of the class; nothing is refused."},
  {"name": "Range", "group": "Properties", "field": "range", "only": "object", "formal": "rdfs:range", "say": "A conclusion, not a filter. Whatever this property links to counts as a member of the class; nothing is refused."}
];
