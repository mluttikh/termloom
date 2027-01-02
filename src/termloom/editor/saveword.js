// One Save for a word: the open form, and the form of the word's other view when that has changes too (word.js).

import { blobSha, ConflictError } from "./backends.js";
import { reportChecks } from "./checking.js";
import { alongWith, articlesAfterSave, updateFormState } from "./formview.js";
import { movedAnswers } from "./guideanswers.js";
import { go, pageHash } from "./nav.js";
import { nothingToSave, putNow, refreshChanges, savedAt, saveStatus, textNow } from "./saving.js";
import { B, editor, guideFiles, parked, setState } from "./state.js";
import { failed, notice, toast } from "./ui.js";
import { wordChanges } from "./word.js";

/** Save the open form, and the form of the word's other view if that has changes too. */
export async function saveWord() {
  const at = editor;
  if (at && (at.readOnly || at.saving)) return;
  const list = [...parked, ...(at && (at.dirty || at.form.isNew) ? [at] : [])];
  list.sort((a, b) => Number(b.kind === "term") - Number(a.kind === "term"));
  if (!list.length) return at && nothingToSave();
  if (at) at.attempted = true;
  const wrong = [at, ...parked].find((x) => x && list.includes(x) && x.problemsOf(x).some((p) => p.level === "error"));
  if (wrong && wrong === at) {
    at.dirty = true;
    updateFormState();
    (at.errorSummaryEl || at.problemsEl).scrollIntoView({ block: "center" });
    return at.errorSummaryEl?.focus({ preventScroll: true });
  }
  if (wrong) { // in the other view: go there, where its form says what is wrong
    wrong.attempted = true;
    toast(`The ${wrong.kind} has a problem to fix first.`);
    return go(wrong.at);
  }
  const answer = await list.find((x) => x.answer)?.answer();
  const before = textNow;
  // What goes to another module takes the guide's answers about it along, one module after the other.
  const answers = new Map(guideFiles);
  for (const x of list.filter((y) => !y.form.isNew && y.form.home && y.form.module !== y.form.home)) {
    for (const c of movedAnswers(Object.fromEntries(answers), [x.form.iri, ...(x.kind === "term" ? alongWith(x).items : [])], x.form.module)) c.text === null ? answers.delete(c.path) : answers.set(c.path, c.text);
  }
  const guide = [...new Set([...guideFiles.keys(), ...answers.keys()])].map((path) => ({ path, text: answers.get(path) ?? null }));
  const texts = [...wordChanges(list), ...guide].filter((c) => c.text !== before(c.path));
  const clean = () => { for (const x of list) x.dirty = false; setState({ parked: [] }); };
  if (!texts.length && !answer) {
    clean();
    if (at) updateFormState();
    return at && nothingToSave();
  }
  const words = list.map((x) => x.words(x, texts, list.length > 1));
  const keys = list.map((x) => x.key(x));
  const message = words.map((x, i) => (i ? x.message[0].toLowerCase() + x.message.slice(1) : x.message)).join("; ");
  if (at) { at.saving = true; at.saveBtn.disabled = true; }
  saveStatus("Saving…");
  try {
    if (B.kind === "local") for (const x of list) if (x.form.isNew && await B.read(x.path(x))) throw new ConflictError(`A file ${x.path(x)} already exists.`);
    const changes = await Promise.all(texts.map(async (c) => (c.sha !== undefined ? c : { ...c, sha: before(c.path) === null ? null : await blobSha(before(c.path)) })));
    // A new term's or class's identifier may have been chosen after a draft was used: the drafts are about the saved IRI.
    const ai = list.flatMap((x, i) => (x.aiUsed || []).map((u) => ({ ...u, entity: keys[i] })));
    await B.commit(answer ? [...changes, answer.change] : changes, message, ai, list.flatMap((x) => x.aiDiscarded || []));
    for (const x of list) { x.aiUsed = []; x.aiDiscarded = []; }
    for (const c of changes) putNow(c);
    answer?.done();
    clean();
    if (at) at.saving = false;
    await refreshChanges();
    for (const k of keys) savedAt.set(k, new Date());
    const said = `${words.map((x) => x.said).join(" ")}${articlesAfterSave([...new Set(list.map((x) => x.toCheck).filter(Boolean))].join(" "))}`;
    toast(said);
    notice("");
    reportChecks(changes.map((c) => c.path));
    if (at) {
      const i = list.indexOf(at);
      if (i >= 0 && words[i].moved) go(pageHash(keys[i]));
      else await at.reopen();
    }
    list.forEach((x, i) => x.after?.(keys[i], said));
  } catch (e) {
    if (at) at.saving = false;
    if (e instanceof ConflictError) {
      notice(e.message, true);
      if (at && list.every((x) => !x.form.isNew)) { clean(); await at.reopen(); } else if (at) updateFormState();
      return;
    }
    saveStatus("");
    if (at) at.saveBtn.disabled = false;
    failed("Could not save", e);
  }
}
