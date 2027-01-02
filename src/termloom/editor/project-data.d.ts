// Made by scripts/js_types.py --update from src/termloom/schemas/project-*.schema.json. Don't edit this file.

/** A module of the vocabulary. */
export interface Module {
  /** Its identifier, also of its concept scheme. */
  id: string;
  /** Its name. */
  title: string;
  /** Its web address: that of its concept scheme. */
  iri: string;
  /** Its folder. */
  path: string;
  /** Who approves its major changes: a user or team on GitHub. */
  steward: string;
  /** How its files are ordered: flat, or by the first letter. */
  layout: string;
  /** By letter: how many characters of the id get a folder, each inside the one before. */
  letters?: number;
  /** What it is for, a key of `aims`. Empty: worked out from what is in it. */
  aim: string;
  /** What it covers, or empty. */
  description: string;
  /** Its competency questions, for the guide. Only on the website, where the build runs them. */
  questions?: {
    /** The question. */
    question: string;
    /** pass: it has an answer. fail, error or open: not yet. */
    status: string;
    /** Whether it has example data. */
    data: boolean;
  }[];
}

/** The settings that every part gets: the checks, the edits, the pages and the editor. */
export interface ProjectSettings {
  /** The format and its version. */
  format: "project-settings/1";
  /** The vocabulary's name. */
  title: string;
  /** The namespace of the terms. */
  baseIri: string;
  /** The prefix of the terms' namespace. */
  prefix: string;
  /** The languages the vocabulary is written in, by their codes, the main one first. */
  languages: string[];
  /** The main language. */
  defaultLanguage: string;
  /** The name of each language: en is English. */
  languageNames: Record<string, string>;
  /** Every prefix the project's files may use, with its namespace. */
  prefixes: Record<string, string>;
  /** The namespace of the classes and properties. */
  ontologyNs: string;
  /** The namespace of the individuals. */
  individualsNs: string;
  /** The SHACL rules. */
  shapes: {
    /** Their folders. A new rule for a class goes in the first. */
    dirs: string[];
    /** The namespace of new shapes. */
    ns: string;
  };
  /** What a datatype is called in the editor and in messages, by its IRI. */
  datatypeNames: Record<string, string>;
  /** The datatypes to choose from, each as [IRI, name]. */
  datatypeChoices: string[][];
  /** The statuses of a term, with their IRIs. */
  statuses: Record<string, string>;
  /** The modules. */
  modules: Module[];
  /** What a module can be for, with the names. */
  aims: Record<string, string>;
  /** The ontologies the project uses and doesn't change. */
  external: {
    /** Its prefix. */
    prefix: string;
    /** Its namespace. */
    namespace: string;
    /** Its name. */
    title: string;
  }[];
  /** With a foundation: what its most general classes mean in a few words, by their IRIs. For messages. */
  meanings: Record<string, string>;
  /** What counts for *ready for data and AI*. */
  readinessAI: {
    /** The checks that count. Empty: all. */
    checks: string[];
    /** The lowest score that is accepted, in percent. */
    minimum: number | null;
    /** Abbreviations that may be in names. */
    allow: string[];
  };
  /** The address of the GitHub server that stewards and experts have their accounts on. */
  githubWeb: string;
  /** The largest context pack, in tokens. */
  packSize: number;
  /** The project's sources (sources/*.md), each as others may see it: an internal one without its address, a restricted one without its title. */
  sourceFiles: {
    /** What terms and articles call it: the name of its file, without .md. */
    key: string;
    /** Its fields, each a text or a list of texts. */
    data: Record<string, string | string[]>;
    /** What it is or why it matters, in Markdown. */
    text: string;
  }[];
}

/** settings.json: what the editor's screens get. */
export interface EditorSettings extends ProjectSettings {
  /** local: termloom edit, on this computer. github: on the website. */
  mode: "local" | "github";
  /** What each aim means. */
  aimHelp: Record<string, string>;
  /** The address of the website, ending in /, or empty when it isn't known. */
  siteUrl: string;
  /** The address of the feedback and sign-in service, or empty. */
  feedbackEndpoint: string;
  /** Waiting proposals. */
  review: {
    /** After how many days a proposal is waiting. */
    waitingDays: number;
    /** Who is asked then. */
    escalateTo: string;
  };
  /** Ask where a definition comes from, after saving one without a source. */
  askSource: boolean;
  /** The identifiers that were in a release, which are permanent. Empty before the first release; null when that can't be said, and then every identifier counts. */
  released: string[] | null;
  /** When the web address of the identifiers isn't a version in Git yet: the one in the last version. Else empty, and always on the website. */
  addressBefore: string;
  /** The modules of the last version in Git that were renamed, joined or removed since, in files that aren't a version yet. Always empty on the website. */
  modulesBefore: {
    id: string;
    title: string;
    path: string;
  }[];
  /** The identifiers that files name which the editor doesn't change along, such as example data and questions, with those files (on the website without them). */
  usedElsewhere: Record<string, string[]>;
  /** The outside services that the project allows. */
  lookups: {
    /** Wikidata. */
    wikidata: boolean;
    /** Other vocabularies to look terms up in. */
    vocabularies: {
      /** Its name. */
      title: string;
      /** The address of its Skosmos REST API. */
      url: string;
      /** Its identifier there. */
      vocab: string;
      /** The language to search in, or empty. */
      lang: string;
    }[];
    /** Fill in a source from its DOI, ISBN or web page. */
    sources: boolean;
  };
  /** The model that drafts texts, only on this computer. */
  ai: {
    /** Its name. */
    model: string;
    /** Who offers it. */
    provider: string;
  } | null;
  /** The repository, when there is one. */
  github: {
    /** Its owner and name. */
    repo: string;
    /** Its main branch. */
    branch: string;
    /** The project's folder in it, or empty. */
    path: string;
    /** The address of GitHub's API. */
    apiUrl: string;
    /** The address of GitHub. */
    webUrl: string;
  } | null;
  /** The articles, when the project has them. */
  articles: {
    /** Their folder. */
    path: string;
    /** Where diagrams get Mermaid from. Null: they stay text. */
    mermaid: {
      /** Its address. */
      src: string;
      /** Its checksum, or empty. */
      sri: string;
    } | null;
  } | null;
  /** The settings' file. */
  configFile: string;
  /** Every setting, as [key, default, what it does]. */
  settingsHelp: string[][];
  /** What the project sets, in words, by key. Only on this computer: the website's copy is public. */
  projectValues: Record<string, string> | null;
  /** The settings' file itself. Only on this computer. */
  configText: string | null;
}

/** snapshot.json: the project's files. */
export interface Snapshot {
  /** The format and its version. */
  format: "project-snapshot/1";
  /** The Turtle of the modules and the SHACL rules. */
  files: Record<string, string>;
  /** The saved views (views/*.json). */
  views: Record<string, string>;
  /** The guide's questions that were answered with a no (guide/<module>.json). */
  guide: Record<string, string>;
  /** The test cards of the questions files. */
  tests: {
    /** What should hold: Every Pallet is a Shipping unit. */
    text: string;
    /** Its module. */
    module: string;
    /** The file it is in. */
    file: string;
  }[];
  /** The Turtle of the external ontologies. */
  external: Record<string, string>;
  /** The patterns for new terms and classes, as read from their YAML files. */
  patterns: Record<string, any>;
  /** Where data uses the vocabulary, from the binding manifests. */
  data: {
    /** Its name in the settings. */
    name: string;
    /** Its name and version. */
    label: string;
    /** Where it uses each entity, by IRI. */
    uses?: Record<string, {
      /** The table. */
      table: string;
      /** The column, or empty for the table. */
      column: string;
      /** How it is used. */
      how: string;
      /** The code in the data, or empty. */
      code: string;
    }[]>;
    /** How the editor on its website opens a table or column: a URI template with {place}. */
    open?: string;
    /** How many places use each entity, when the website may not name them. */
    counts?: Record<string, number>;
    /** The terms it asks for. */
    wanted?: Record<string, any>[];
    /** The answers to those requests (data/<name>.answers.json), by request. */
    answers?: Record<string, {
      /** The request's words it answers. */
      asked: string;
      /** The term's IRI. */
      term?: string;
      /** Why there is no term. */
      no?: string;
    }>;
    /** Its foreign keys. */
    joins?: {
      /** The table. */
      table: string;
      /** The column. */
      column: string;
      /** What the column is bound to. */
      is: string;
      /** The other table. */
      joins: string;
      /** The other table's column. */
      on: string;
      /** Whether every row has one. */
      required: boolean;
      /** The class of what has the foreign key: the table's rows, or the thing that by stands for. */
      from: string;
      /** The column with the number of that thing, when it isn't the row. */
      by?: string;
      /** The class of the other table's rows. */
      to: string;
    }[];
  }[];
  /** The texts that AI wrote and nobody changed since. */
  provenance: {
    /** The IRI of the term. */
    entity: string;
    /** The field. */
    field: string;
    /** The text as accepted. */
    text: string;
    /** What the AI was asked. */
    task?: string;
    /** The model. */
    model?: string;
    /** The text's language. */
    lang?: string;
    /** The prompt's name and version. */
    prompt?: string;
    /** Where it came from. */
    source?: string;
    /** Who accepted it. */
    accepted_by?: string;
    /** When. */
    date?: string;
  }[];
  /** The articles. Absent when the project has none. */
  articles?: {
    /** Their folder. */
    folder: string;
    /** The pictures and other files, by path. */
    assets: Record<string, {
      /** Its size in bytes. */
      size: number;
      /** An SVG's text, to check it. */
      text?: string;
    }>;
    /** The data's tables that an article can link to, as [[data:shipment]] (model/data.py for_articles). */
    tables?: Record<string, any>[];
    /** Their Markdown, by path. Only on this computer. */
    texts?: Record<string, string>;
    /** On the website instead of the texts: what each article is called, is about and links to (editor/articles.js). */
    index?: Record<string, any>[];
    /** Which articles may be out of date, and why, by id. */
    stale?: Record<string, string>;
    /** What changed in the terms those articles explain, by id: [{name, field, was, now}] (model/articles.py out_of_date). */
    staleChanges?: Record<string, Record<string, any>[]>;
    /** When the text of a checked article changed since somebody checked it, by id: "changed on 20 Dec 2026" (model/articles.py text_changed). */
    edited?: Record<string, string>;
    /** Names that terms had before, from Git. */
    former?: Record<string, Record<string, any>>;
  };
}
