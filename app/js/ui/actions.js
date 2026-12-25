// Things the writer does that more than one part of the page can start.

import { tighten } from "../engine/text.js";
import { toBook, toFile, toHtml, toWords } from "../engine/export.js";
import { aimAgain, aimOf, homeOf, isScope } from "../app/aim.js";
import { newId } from "../app/store.js";
import { app, get, say, set } from "./use.js";

export const KINDS = { post: "Post", prose: "Story", script: "Script", notes: "Notes" };

/** Once the page has caught up with what was just set. */
export const later = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

/** Turn to a sheet, or put it away if it's already the one in front. */
export function turnTo(name) {
  const s = get();
  const shut = s.view === "text" && s.sheetOpen && s.sheet === name;
  set(shut ? { sheetOpen: false } : { sheet: name, sheetOpen: true, view: "text" });
}

let flashTimer;
/** Bring a place in any document into view and light it up for a moment. */
export function jump({ docId, from, to }) {
  const s = get();
  if (s.docId !== docId || s.view !== "text") app.shelf.open(docId);
  clearTimeout(flashTimer);
  set({ flash: { docId, from, to } });
  flashTimer = setTimeout(() => set({ flash: null }), 2200);
  later(() => app.editor.reveal(from, to));
}

/** Fill in part of the form. While it holds words, the place it's about stays put. */
export function fill(patch) {
  app.here();
  const s = get();
  const doc = app.library.doc(homeOf(s.draft, s.docs, s.docId));
  if (!doc) return;
  const was = s.draft.docId === doc.id ? s.draft.at : null;
  const next = { ...s.draft, ...patch, docId: doc.id };
  if (!next.ask.trim()) next.at = null;
  else if (!next.at || ["mode", "scope", "inline"].some((k) => k in patch)) {
    const scope = next.scope ?? (isScope(was?.scope) ? was.scope : null);
    const aim = aimOf(doc, { ...next, scope, at: null }, was ?? s.sel);
    next.at = { scope: aim.scope, from: aim.from, to: aim.to };
  }
  set({ draft: next });
}

/** Point a half-written request at the document that's open, where the cursor is. */
export function askHere() {
  const { draft, docId, sel } = get();
  set({ draft: { ...aimAgain(app.library.doc(docId), { ...draft, docId, at: null, scope: null }, sel), use: {} } });
}

/** Move the keyboard to what the sheet shows now, if what it was on has gone. */
export const refocus = () =>
  later(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const sheet = document.getElementById("sheet");
    (sheet?.querySelector("h2[tabindex]") ?? sheet)?.focus({ preventScroll: true });
  });

/** Go to the form, for a change, some new text or a question. */
export function begin(mode) {
  app.here();
  const s = get();
  app.editor.hideMenu();
  set({ sheet: "change", sheetOpen: true, view: "text", showing: null, ...(s.places && { places: { ...s.places, aside: true } }) });
  if (s.draft.mode !== mode) fill({ mode });
  later(() => document.getElementById("ask")?.focus());
}

/** Lock the words in a range, or unlock the lines it touches. */
export function toggleLock({ from, to }) {
  app.library.sync();
  const { docId } = get();
  const { text, locks } = app.library.doc(docId);
  const spot = tighten(text, from, to);
  const hit = locks.filter((k) => k.from < Math.max(spot.to, spot.from + 1) && k.to > spot.from);
  app.editor.hideMenu();
  if (hit.length) return unlock(hit.map((k) => k.id));
  if (spot.from === spot.to) return say("Select the words you want to lock first.");
  app.library.setLocks(docId, [...locks, { id: newId(), ...spot, quote: text.slice(spot.from, spot.to) }].sort((a, b) => a.from - b.from));
  app.editor.collapse();
  say("Locked. Neither you nor Claude can change those words until you unlock them.");
}

export function unlock(ids) {
  const { docId } = get();
  const { locks } = app.library.doc(docId);
  app.library.setLocks(docId, locks.filter((k) => !ids.includes(k.id)));
  say(ids.length > 1 ? "Those lines are unlocked." : "Unlocked.");
}

/** Put a document on the clipboard, formatted for a blog editor or a document. */
export const formatted = () => {
  const doc = app.library.doc(get().docId);
  return doc.kind === "script" ? toWords(doc) : { html: toHtml(doc.text), text: toWords(doc) };
};

const NOT_SAVED = { host_unavailable: "Files can’t be saved from this app. Open the page in a browser to download it.", rate_limited: "One download is still waiting for your answer. Finish that one first." };

/** Offer a file to keep. */
export async function download({ name, data }) {
  try {
    await app.files.save(name, data);
  } catch (error) {
    if (error?.code !== "declined") say(NOT_SAVED[error?.code] ?? "The file couldn’t be saved. Copying the text still works.");
  }
}

export const downloadDoc = (doc) => download(toFile(doc));
export const downloadBook = (projectId) => download(toBook(get().projects[projectId].name, app.library.docsOf(projectId)));

/** Copy some text from a menu, where there's no button left to say so. */
export async function copyText(value, done) {
  try {
    if (typeof value === "string") await navigator.clipboard.writeText(value);
    else await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([value.html], { type: "text/html" }), "text/plain": new Blob([value.text], { type: "text/plain" }) })]);
    say(done);
  } catch {
    say("That couldn’t be copied. Select the text and copy it by hand.");
  }
}
