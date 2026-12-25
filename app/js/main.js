// Starts everything: the saved work, Claude, the editor, and the page around
// them, and keeps the text on screen level with the text that's kept.

import { makeApp } from "./app/make.js";
import { same } from "./app/store.js";
import { services } from "./platform/claude.js";
import { memoryDb } from "./platform/memory.js";
import { begin, later, toggleLock, unlock } from "./ui/actions.js";
import { aimAgain, aimOf, homeOf } from "./app/aim.js";
import { App, SelectionButtons } from "./ui/app.js";
import { pointAt } from "./ui/checks.js";
import { makeEditor } from "./ui/editor.js";
import { marksFor } from "./ui/marks.js";
import { bind, html, render, say, set } from "./ui/use.js";

const LAST = "stet:last";
const remember = (id) => {
  try {
    if (id) localStorage.setItem(LAST, id);
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
};

function start(kept = {}) {
  const claude = services.ai();
  const narrow = matchMedia("(max-width: 679px)");
  const roomy = matchMedia("(min-width: 1080px)");
  const app = makeApp({ ai: () => claude, say, start: { phone: narrow.matches, sheetOpen: roomy.matches } });
  const { store, library } = app;
  const S = store.get;

  let selTimer;
  let pointed = false;
  const editor = makeEditor({
    locksOf: (id) => library.doc(id)?.locks ?? [],
    on: {
      text: library.setText,
      select(_, byHand) {
        pointed ||= byHand;
        clearTimeout(selTimer);
        selTimer = setTimeout(app.here, 60);
      },
      settled: app.desk.undone,
      locked: (lock) => say("Those words are locked.", { label: "Unlock", act: () => unlock([lock.id]) }),
      tap: ({ edit, finding }) => (edit ? app.desk.look(edit) : pointAt(finding)),
      menu() {
        const dom = document.createElement("div");
        dom.className = "beside";
        dom.addEventListener("pointerdown", (e) => e.preventDefault());
        render(html`<${SelectionButtons} />`, dom);
        return dom;
      },
    },
  });
  app.editor = editor;
  /**
   * Note where the cursor is. It runs a moment after the cursor stops, and
   * at once when a request is being written, so that a request is always
   * about the words that were pointed at last.
   */
  app.here = () => {
    clearTimeout(selTimer);
    library.sync();
    const { draft, docId, sheet } = S();
    if (editor.docId !== docId) return;
    const { from, to } = editor.selection();
    const sel = { from, to };
    // Picking out other words while asking for something means those words.
    const moved = pointed && draft.ask.trim() && (from < to || (sheet === "change" && draft.docId === docId)) && { draft: aimAgain(library.doc(docId), draft, sel) };
    pointed = false;
    if (moved || !same(S().sel, sel)) set({ sel, ...moved });
  };
  app.screen = {
    get docId() {
      return editor.docId;
    },
    apply: editor.apply,
    foreign: editor.foreign,
    show: ({ from, to }) => later(() => editor.reveal(from, to)),
  };
  bind(app);

  // ---- keeping the editor level with the state ----------------------------------

  store.on((s) => {
    if (editor.docId && !s.docs[editor.docId]) editor.close(editor.docId);
    const doc = s.docs[s.docId];
    if (!doc || (editor.docId === doc.id && editor.kind === doc.kind)) return;
    editor.open(library.doc(doc.id));
    app.checks.drift(doc.id);
    remember(doc.id);
    app.here();
  });

  let seen = {};
  let due = false;
  const lay = () => {
    due = false;
    library.sync();
    const doc = S().docs[S().docId];
    if (doc && editor.docId === doc.id) editor.marks(marksFor(S(), doc, app.checks.spots));
  };
  store.on(({ docs, docId, edits, findings, rules, sheet, sheetOpen, showing, places, draft, sel, aiming, jobs, flash }) => {
    const now = { docs, docId, edits, findings, rules, sheet, sheetOpen, showing, places, draft, sel, aiming, jobs, flash };
    if (same(now, seen)) return;
    seen = now;
    if (!due) queueMicrotask(lay);
    due = true;
  });

  // On a phone the open sheet covers most of the text, so what's left of it
  // shows the words the sheet is about, and a tap there picks others.
  narrow.addEventListener("change", () => set({ phone: narrow.matches }));
  let over = false;
  store.on(({ phone, sheetOpen, sheet, view, showing, draft, sel, docs }) => {
    const now = phone && sheetOpen && view === "text";
    if (now === over) return;
    over = now;
    editor.pick(now);
    const doc = now && sheet === "change" && !showing && homeOf(draft, docs, editor.docId) === editor.docId && library.doc(editor.docId);
    if (doc) later(() => editor.reveal(aimOf(doc, draft, sel).from));
  });

  // After a change goes in, dots run under everything that was left alone.
  let reported = null;
  store.on(({ report, edits }) => {
    if (report === reported) return;
    reported = report;
    const e = report && report.docId === editor.docId && edits[report.editId];
    if (e) editor.dots([{ from: 0, to: e.from }, { from: e.to, to: Infinity }], 1900);
  });

  // ---- what's there to work with ------------------------------------------------

  const can = (name) => set((s) => ({ can: { ...s.can, [name]: true } }));
  claude.then((c) => {
    set({ ai: c ? "ready" : "off" });
    app.checks.arm();
  });
  for (const name of ["mic", "files", "pictures"]) {
    services[name]().then((it) => {
      if (!it) return;
      app[name] = it;
      can(name);
    });
  }

  const opened = store.on((s) => {
    if (s.phase === "opening") return;
    opened();
    const latest = Object.values(s.docs).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0]?.id;
    const id = [kept.docId, remember(), latest].find((x) => s.docs[x]);
    if (!id) return set({ view: "start" });
    app.shelf.open(id, { view: kept.view && kept.view !== "start" ? kept.view : "text" });
    if (kept.docId === id) set({ sheet: kept.sheet, sheetOpen: kept.sheetOpen, draft: kept.draft });
  });
  services.db().then((db) => library.open(db ?? memoryDb()));
  setTimeout(() => S().phase === "opening" && set({ slow: true }), 10000);

  // ---- the page --------------------------------------------------------------------

  render(html`<${App} />`, document.getElementById("app"));

  addEventListener("keydown", (e) => {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const stop = () => (e.preventDefault(), e.stopPropagation());
    if (mod && !e.altKey && !e.shiftKey && key === "k" && S().docId) return stop(), begin(S().draft.mode);
    if (mod && e.shiftKey && key === "l" && S().view === "text" && S().docId) return stop(), toggleLock(editor.selection());
    if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
    if (S().navOpen) set({ navOpen: false });
    else if (document.activeElement?.closest("#sheet")) {
      if (!roomy.matches) set({ sheetOpen: false });
      editor.focus();
    }
  }, true);

  // A phone's keyboard takes half the screen: keep the box being typed in where it can be seen.
  addEventListener("resize", () => {
    const box = document.activeElement;
    if (box?.closest("#sheet") && box.matches("textarea, input")) box.scrollIntoView({ block: "nearest" });
  });
  addEventListener("pagehide", library.saveNow);
  addEventListener("visibilitychange", () => document.hidden && library.saveNow());
  // A new version of this page can take over while something is half typed.
  window.claude?.hot?.snapshot?.(() => {
    library.saveNow();
    const { docId, view, sheet, sheetOpen, draft } = S();
    return { docId, view, sheet, sheetOpen, draft };
  });
}

const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start);
else start(hot?.data ?? {});
