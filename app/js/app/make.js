// Puts the parts together. The page and the tests both start here, so what is
// tested is what runs.

import { applyEdit } from "../engine/splice.js";
import { asChanges } from "../engine/diff.js";
import { makeStore } from "./store.js";
import { makeLibrary } from "./library.js";
import { EMPTY_DRAFT, makeDesk } from "./desk.js";
import { makeChecks } from "./checks.js";
import { makeNotebook } from "./notebook.js";
import { makeBoard } from "./board.js";
import { makeLab } from "./lab.js";
import { makeShelf } from "./shelf.js";

export const START = {
  phase: "opening", saves: true, saving: "saved", stuck: "", trouble: "", ai: "waiting", can: {},
  projects: {}, docs: {}, rules: {}, entries: {}, edits: {}, findings: {}, readers: {}, shots: {}, settings: {},
  projectId: null, docId: null, view: "text", sheet: "change", sheetOpen: true, navOpen: false,
  sel: { from: 0, to: 0 }, draft: EMPTY_DRAFT, showing: null, report: null, places: null, answer: null, found: null, learned: null, lab: null,
  jobs: [], paused: null, unread: 0, toast: null, left: [],
  // Small things about the page itself: which part of Context is open, the
  // finding that was tapped, a place lit up, whether the form is being used,
  // the project something is being brought into, a question to answer first,
  // and whether the sheet lies over the text for want of room beside it.
  part: "world", pointed: null, flash: null, aiming: false, into: null, asking: null, slow: false, phone: false,
};

/**
 * `ai()` resolves to Claude or null. `app.screen` is the editor, once there is
 * one; until then, and for documents that aren't open, changes go straight
 * into the kept text.
 */
export function makeApp({ ai, say = () => {}, start = {}, wait, settle } = {}) {
  const store = makeStore({ ...START, ...start });
  const app = { store, screen: null };
  const onScreen = (docId) => app.screen?.docId === docId;

  const library = makeLibrary(store, { say, wait, onForeign: (docId, changes) => onScreen(docId) && app.screen.foreign(changes) });

  /** The only way a proposal gets into a document. */
  function change(docId, edit, editId) {
    const doc = library.doc(docId);
    if (!doc) return { ok: false, why: "moved" };
    const r = applyEdit(doc.text, edit, { locks: doc.locks, kind: doc.kind });
    if (!r.ok) return r;
    // Handed over word by word, so a cursor or a lock inside the passage keeps its place.
    const changes = asChanges(edit.before, edit.after, r.change.from);
    if (onScreen(docId)) app.screen.apply(changes, editId);
    else library.setText(docId, r.text, changes);
    return r;
  }

  /** Swap the whole text for another, as one step the writer can undo. */
  function replace(docId, text) {
    const was = library.doc(docId).text;
    const changes = asChanges(was, text);
    if (!changes.length) return;
    if (onScreen(docId)) app.screen.apply(changes, null);
    else library.setText(docId, text, changes);
  }

  const desk = makeDesk({ store, library, ai, say, change, show: (edit) => app.screen?.show?.(edit) });
  const checks = makeChecks({ store, library, desk, say, settle });
  desk.after = checks.after;
  desk.before = checks.before;
  const shelf = makeShelf({ store, library });
  desk.open = shelf.open;
  return Object.assign(app, {
    library, desk, checks, replace,
    notebook: makeNotebook({ store, library, desk }),
    board: makeBoard({ store, library, desk, say }),
    lab: makeLab({ store, library, desk }),
    shelf,
  });
}
