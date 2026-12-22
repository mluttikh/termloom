// What the editor's screens share. app.js starts the editor and holds its state (the vocabulary, the backend, the open
// form, what changed); each screen is a file of its own that reads it as E.V, E.B and so on, and calls app.js's
// functions as E.go(…). app.js can't be imported: it is the page's script, and importing it would start a second
// editor. What E has is listed at the end of app.js.

export const E = {};

/** app.js, once, before the editor starts. Getters stay getters, so a screen sees the state as it is now. */
export function share(things) {
  Object.defineProperties(E, Object.getOwnPropertyDescriptors(things));
}
