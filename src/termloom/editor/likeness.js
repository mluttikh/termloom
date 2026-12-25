// What somebody who knows databases may know a word of the form as, and where that likeness ends. The forms show it
// behind a question mark (addLikeness in formhelp.js), and scripts/docs.py makes the page "If you know databases" of it, so
// between `export const LIKENESS = ` and `];` it is plain JSON.
//
//   name     the word, as the form has it
//   group    the part of the documentation's page it is in
//   field    where it is on the form: its data-field; or
//   section  the title of its section; or
//   kind     the form's own kind, whose word is above its title
//   only     only on the form of this kind
//   like     the nearest thing in a database
//   but      where that ends; never one without the other
//   read     the guide that says more
export const LIKENESS = [
  {"name": "Broader term", "group": "Terms", "field": "broader", "like": "A parent category.", "but": "It says “more general”, no more. It doesn't say that every one of these is also one of those.", "read": "concepts/terms-and-classes/#a-term-and-a-class-are-different-things"},
  {"name": "Codes", "group": "Terms", "section": "Codes", "like": "The values of an enum or a code table.", "but": "Each code belongs to a code system, so two systems can use the same code for different things.", "read": "guides/stewards/editor/#codes"},
  {"name": "Class", "group": "Classes", "kind": "class", "like": "An entity in a data model.", "but": "One thing can be in several classes at once, unless you say that they never overlap.", "read": "concepts/terms-and-classes/#a-term-and-a-class-are-different-things"},
  {"name": "Subclass of", "group": "Classes", "field": "superclasses", "like": "A subtype.", "but": "All rules of the broader class hold here too. You can add rules, but not switch one off.", "read": "guides/engineers/ontology/#add-classes-for-your-terms"},
  {"name": "Disjoint with", "group": "Classes", "field": "disjoint", "like": "A rule that something is one or the other.", "but": "Without it, classes may overlap. Nothing is kept apart until you say so.", "read": "guides/engineers/ontology/#keys-and-kinds-without-overlap"},
  {"name": "Full definition", "group": "Classes", "section": "Full definition (equivalent class)", "like": "A saved query that selects members.", "but": "Whatever fits is a member, even if nobody said so.", "read": "guides/engineers/ontology/#full-definitions"},
  {"name": "Rules", "group": "Classes", "section": "Rules", "like": "NOT NULL, or a foreign key that must be filled.", "but": "A missing value is not an error to a reasoner, only something not known yet. Checks on data do report it.", "read": "guides/engineers/ontology/#add-rules"},
  {"name": "Keys", "group": "Classes", "section": "Keys", "like": "A unique key.", "but": "Two things with the same key are not refused. A reasoner concludes that they are one and the same.", "read": "guides/engineers/ontology/#keys-and-kinds-without-overlap"},
  {"name": "Domain", "group": "Properties", "field": "domain", "like": "The table that a column belongs to.", "but": "It refuses nothing. Whatever has this property counts as a member of the class.", "read": "guides/engineers/ontology/#domain-and-range"},
  {"name": "Range", "group": "Properties", "field": "range", "only": "object", "like": "The table that a foreign key points to.", "but": "It refuses nothing either. Whatever is linked to counts as a member of the class.", "read": "guides/engineers/ontology/#domain-and-range"}
];
