// A module's web address (its skos:ConceptScheme): the start of the vocabulary's addresses and the module's id, or the one that
// `iri` in ontology.yaml gives, for a vocabulary that had another before it came to termloom.

/** module: one of settings.modules, or its id. */
export function schemeIri(settings, module) {
  const m = typeof module === "string" ? (settings.modules || []).find((x) => x.id === module) || { id: module } : module;
  return m.iri || settings.baseIri + m.id;
}
