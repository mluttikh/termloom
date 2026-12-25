// "Use the editor" was one long page until its parts became pages of their own. A link to one of its old
// headings, such as those in the editor of an older termloom, goes on to the page that has it now.
// tests/test_help_links.py checks that each of these leads to a heading.
const MOVED = {
  "read-and-edit": "screen/#read-and-edit",
  "connections-the-picture": "connections/#connections-the-picture",
  "the-definition-assistant": "add-a-term/#the-definition-assistant",
  "the-layout": "screen/",
  "the-workspace": "workspace/",
  "a-modules-views": "whole-module/#a-modules-views",
  "find-and-filter": "find/#find-and-filter",
  "add-a-term": "add-a-term/",
  "is-it-there-already": "add-a-term/#is-it-there-already",
  "terms-a-definition-mentions": "add-a-term/#terms-a-definition-mentions",
  "sources": "describe-a-term/#sources",
  "notes": "describe-a-term/#notes",
  "more-than-one-in-a-language": "describe-a-term/#more-than-one-in-a-language",
  "search-only-names": "describe-a-term/#search-only-names",
  "codes": "describe-a-term/#codes",
  "move-a-term-to-another-module": "retire-a-term/#move-a-term-to-another-module",
  "add-a-module": "whole-module/#add-a-module",
  "change-an-identifier": "retire-a-term/#change-an-identifier",
  "deprecate-a-term": "retire-a-term/#deprecate-a-term",
  "delete-a-term": "retire-a-term/#delete-a-term",
  "classes-and-properties": "classes-and-properties/",
  "rules-and-full-definitions": "rules-and-definitions/#rules-and-full-definitions",
  "the-map": "connections/#the-map",
  "link-terms-to-other-vocabularies": "link-vocabularies/",
  "ai-drafts": "add-a-term/#ai-drafts",
  "many-terms-at-once": "whole-module/#many-terms-at-once",
  "find-anything-and-keyboard-shortcuts": "find/",
  "settings": "screen/#settings",
  "undo-saved-changes": "save-and-submit/#undo-saved-changes",
  "on-your-computer": "save-and-submit/#on-your-computer"
};

function goOn() {
  const old = "/guides/stewards/editor/";
  const { pathname, hash } = window.location;
  const to = pathname.endsWith(old) && Object.hasOwn(MOVED, hash.slice(1)) ? MOVED[hash.slice(1)] : null;
  if (to) window.location.replace(pathname.slice(0, -old.length) + "/guides/editor/" + to);
}

goOn();
window.addEventListener("hashchange", goOn);
