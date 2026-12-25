// Where requests go out and answers come back. Everything here runs beside
// the writing: a request holds the text as it was, and its answer is checked
// against the text as it is.

import { blockAt, blocks, countWords } from "../engine/text.js";
import { anchorAt, applyEdit, fitIn, locate } from "../engine/splice.js";
import { compose, diff } from "../engine/diff.js";
import { entryText, gather } from "../engine/context.js";
import { askPrompt, editPrompt, findPrompt, label, writePrompt } from "../engine/prompts.js";
import { readEdit, readNew, readPlaces } from "../engine/parse.js";
import { newBreaks, readCheck, rulesFor } from "../engine/rules.js";
import { remarks } from "../engine/voice.js";
import { fit, resolve } from "../engine/findings.js";
import { makeQueue } from "../engine/jobs.js";
import { explain, isOff } from "../platform/claude.js";
import { aimOf, homeOf, isWide, modeOf } from "./aim.js";
import { newId } from "./store.js";

/** The most text to send in one reading, in bytes. The page can send about 260,000 at once. */
export const ROOM = 200_000;
export const EMPTY_DRAFT = { docId: null, mode: "change", scope: null, at: null, ask: "", keep: "", touch: "light", length: "para", inline: false, use: {} };

const NOT_SHOWN = (left) => (left.length ? `Left out for lack of room: ${left.map((d) => d.title || "Untitled").join(", ")}` : "");
const QUIET = new Set(["cancelled", "replaced"]);

/**
 * `ai()` resolves to Claude or null, `change(docId, edit, editId)` puts a
 * change into a document, on screen or not, and `show(edit)` brings a passage
 * into view.
 */
export function makeDesk({ store, library, ai, say, change, show = () => {} }) {
  const S = store.get;
  const queue = makeQueue({ onChange: (jobs, paused) => store.set({ jobs, paused }) });
  const versioned = new Set();
  /** Changes accepted on this visit. Once saved they leave the list of open ones, and Undo still needs them. */
  const accepted = new Map();
  const editOf = (id) => S().edits[id] ?? accepted.get(id);

  /**
   * Ask Claude for something, in turn. Resolves { ok, value } or { ok: false, error }.
   * `ai()` is a promise, so a request made while the page is still connecting waits for it.
   */
  async function run({ prompt, strong, onText, ...job }) {
    const { done } = queue.add({
      ...job,
      run: async ({ signal, tell }) => {
        const claude = await ai();
        if (!claude) throw { code: "not_granted" };
        return claude.ask(prompt, { signal, strong, onText: onText ?? ((t) => tell(`${countWords(t)} words so far`)) });
      },
    });
    const r = await done;
    if (!r.ok && isOff(r.error)) store.set({ ai: "off" });
    return r;
  }

  const projectOf = (doc) => S().projects[doc.projectId];
  const worldOf = (doc) => ({
    docs: library.docsOf(doc.projectId),
    story: Boolean(projectOf(doc)?.story),
    rules: Object.values(S().rules),
    entries: Object.values(S().entries),
  });
  const rulesOf = (doc) => rulesFor(Object.values(S().rules), doc);

  /** What the writer has set down as true, for the names that come up in a text. */
  const factsFor = (projectId, text) => {
    const low = text.toLowerCase();
    return Object.values(S().entries)
      .filter((e) => e.projectId === projectId && e.send !== "never" && (e.facts?.length || e.look))
      .filter((e) => e.send === "always" || [e.name, ...(e.also ?? [])].some((n) => n && low.includes(n.toLowerCase())))
      .map(entryText);
  };

  // ---- one request -------------------------------------------------------------

  /** Where a request's passage is now, or where its new text goes. */
  function placeOf(doc, e) {
    const { text, kind } = doc;
    if (e.mode !== "write") return locate(text, e);
    const at = locate(text, { from: e.from, to: e.from, before: "", anchor: e.anchor })?.from ?? Math.min(e.from, text.length);
    // The paragraph it follows may have been written on since.
    const end = e.inline ? at : (blockAt(text, at, kind)?.to ?? at);
    return { from: end, to: end };
  }

  /** Point a request at its passage as it reads now, if the writer has changed it since. */
  function refresh(e) {
    const doc = library.doc(e.docId);
    if (!doc || e.mode === "write" || locate(doc.text, e)) return e;
    const before = doc.text.slice(e.from, e.to);
    if (!before.trim()) return e;
    const now = { before, anchor: anchorAt(doc.text, e.from) };
    library.put(`edits/${e.id}`, now);
    return { ...e, ...now };
  }

  /** Everything about a request that depends on the text as it is now. Null if its place is gone. */
  function plan(e) {
    const doc = library.doc(e.docId);
    const spot = doc && placeOf(doc, e);
    if (!spot) return null;
    const { from, to } = spot;
    const held = doc.locks.filter((l) => l.from >= from && l.to <= to).map((l) => l.quote);
    const items = gather({ doc, from, to, ask: e.ask, keep: e.keep, use: e.use }, worldOf(doc));
    const req = { doc, from, to, ask: e.ask, keep: e.keep, idea: e.idea, last: e.last, touch: e.touch, length: e.length, held };
    return { doc, from, to, items, prompt: e.mode === "write" ? writePrompt(req, items) : editPrompt(req, items) };
  }

  /** The words a request would send, for the writer to read. */
  function exact(e) {
    const doc = library.doc(e.docId);
    if (e.mode !== "ask") return plan(e)?.prompt ?? "";
    return askPrompt({ doc, ask: e.ask }, gather({ doc, from: e.from, to: e.to, ask: e.ask, use: e.use }, worldOf(doc)));
  }

  const failed = (id, error) => {
    const e = S().edits[id];
    if (error.code === "replaced" || !e) return;
    // There was an answer before this try. It's still good, so it comes back.
    if (e.last?.after && e.last.before === e.before) {
      const { after, note = "", remarks = [], broke = [], held = "" } = e.last;
      library.put(`edits/${id}`, { status: "ready", why: "", after, note, remarks, broke, held });
      if (error.code !== "cancelled") say(`${explain(error)} The answer you had is still here.`);
      return;
    }
    library.put(`edits/${id}`, error.code === "cancelled" ? { status: "note", why: "" } : { status: "failed", why: explain(error) });
  };

  async function send(id) {
    library.sync();
    if (!S().edits[id]) return;
    const e = refresh(S().edits[id]);
    const p = plan(e);
    if (!p) return failed(id, { code: "moved" });
    if (e.status === "failed") library.put(`edits/${id}`, { status: "note", why: "" });
    const r = await run({ kind: e.mode, label: e.ask, rank: 10, key: `edit:${id}`, about: { editId: id, docId: e.docId }, prompt: p.prompt });
    if (!S().edits[id]) return;
    if (!r.ok) return failed(id, r.error);
    const { doc, from, to } = p;
    const got = e.mode === "write" ? readNew(r.value) : readEdit(r.value, { text: doc.text, from, to, kind: doc.kind });
    if (!got) return failed(id, { code: "unreadable" });
    const before = doc.text.slice(from, to);
    const { after } = got;
    const tried = applyEdit(doc.text, { from, to, before, after: e.mode === "write" ? fitIn(doc.text, from, after, e.inline) : after }, { locks: doc.locks, kind: doc.kind });
    library.put(`edits/${id}`, {
      status: "ready",
      after,
      note: got.note,
      remarks: remarks(before, after, p.prompt),
      broke: newBreaks(before, after, rulesOf(doc), doc.kind).map((b) => ({ text: b.rule.text, count: b.count, what: b.hits[0].what })),
      held: tried.ok ? "" : (tried.lock?.quote ?? ""),
    });
    const s = S();
    if (s.docId === e.docId && s.edits[s.showing]?.status !== "ready" && !s.draft.ask.trim() && !s.aiming) look(id, { quiet: true });
  }

  /** Bring a request or its answer into view. Quietly, it only shows in the sheet that's already open. */
  function look(id, { quiet = false } = {}) {
    const e = S().edits[id];
    if (!e) return;
    if (!quiet && e.docId !== S().docId) api.open(e.docId);
    store.set({ showing: id, report: null, ...(quiet ? {} : { sheet: "change", sheetOpen: true, view: "text" }) });
    if (!quiet) show(e);
  }

  const makeEdit = (doc, body) =>
    library.add("edits", {
      docId: doc.id, projectId: doc.projectId, mode: "change", status: "note", open: true,
      keep: "", touch: "light", use: {}, idea: "", ideaId: "", findingId: "", note: "", after: "", why: "", held: "", remarks: [], broke: [],
      before: doc.text.slice(body.from, body.to), anchor: anchorAt(doc.text, body.from), ...body,
    });

  /** Send what is in the form, or keep it as a note for later. */
  function submit({ asNote = false } = {}) {
    library.sync();
    const { draft, sel, docs } = S();
    const docId = homeOf(draft, docs, S().docId);
    const doc = library.doc(docId);
    const ask = draft.ask.trim();
    if (!doc || !ask) return null;
    const mode = modeOf(doc, draft);
    const aim = aimOf(doc, draft, sel);
    if (mode === "ask") return question(doc, aim, ask, draft.use);
    if (mode === "change" && isWide(aim.scope)) return findPlaces(aim.scope, ask, docId);
    if (mode === "change" && !doc.text.slice(aim.from, aim.to).trim()) {
      say("Select the words you want changed first.");
      return null;
    }
    const id = makeEdit(doc, {
      mode, from: aim.from, to: aim.to, ask, keep: draft.keep.trim(), touch: draft.touch, use: draft.use,
      ...(mode === "write" ? { length: draft.length, inline: draft.inline && Boolean(doc.text.trim()) } : {}),
    });
    store.set({ draft: { ...EMPTY_DRAFT, docId, mode: draft.mode, touch: draft.touch, length: draft.length }, report: null, showing: null, aiming: false });
    if (!asNote) send(id);
    return id;
  }

  const stop = (editId) => queue.stopAll((j) => j.about.editId === editId);

  /** Ask for another go, with what was wrong with the last one. */
  function again(id, said = "") {
    const e = S().edits[id];
    library.put(`edits/${id}`, { status: "note", last: { after: e.after, said, before: e.before, note: e.note, remarks: e.remarks, broke: e.broke, held: e.held }, after: "", note: "", remarks: [], broke: [], held: "" });
    send(id);
  }

  function drop(id) {
    stop(id);
    next(id);
    library.remove(`edits/${id}`);
  }

  /** Put a request that wasn't sent, or didn't work out, back in the form. */
  function reopen(id) {
    library.sync();
    const e = S().edits[id];
    const doc = library.doc(e.docId);
    const { from, to } = placeOf(doc, e) ?? e;
    const was = S().draft;
    stop(id);
    library.remove(`edits/${id}`);
    if (e.docId !== S().docId) api.open(e.docId);
    store.set({
      view: "text", sheet: "change", sheetOpen: true, showing: null, report: null,
      draft: { ...EMPTY_DRAFT, docId: e.docId, mode: e.mode, ask: e.ask, keep: e.keep, touch: e.touch, length: e.length ?? "para", inline: Boolean(e.inline), use: e.use ?? {}, at: { scope: "selection", from, to } },
    });
    if (was.ask.trim()) say("The other request you were writing was set aside.", { label: "Get it back", act: () => store.set({ draft: was }) });
  }

  const readyIn = (docId) => Object.values(S().edits).filter((e) => e.docId === docId && e.open && e.status === "ready").sort((a, b) => a.from - b.from);

  function next(from) {
    if (S().showing !== from) return;
    const here = readyIn(S().docId).filter((e) => e.id !== from);
    const e = here.find((x) => x.from >= (S().edits[from]?.from ?? 0)) ?? here[0];
    store.set({ showing: e?.id ?? null });
    if (e) show(e);
  }

  // ---- deciding ------------------------------------------------------------------

  /** Put a proposal into the text. `skip` holds the pieces of it to leave out. */
  function accept(id, skip = new Set()) {
    library.sync();
    const e = S().edits[id];
    if (e?.status !== "ready") return false;
    const adds = e.mode === "write";
    const at = adds ? placeOf(library.doc(e.docId), e) : e;
    const after = adds ? fitIn(library.doc(e.docId).text, at.from, e.after, e.inline) : skip.size ? compose(diff(e.before, e.after), skip) : e.after;
    if (after === e.before) {
      drop(id);
      return true;
    }
    if (!versioned.has(e.docId)) {
      versioned.add(e.docId);
      library.keepVersion(e.docId, "Before the first change on this visit").catch(() => {});
    }
    const doc = library.doc(e.docId);
    const r = change(e.docId, { from: at.from, to: at.to, before: e.before, after, anchor: adds ? anchorAt(doc.text, at.from) : e.anchor }, id);
    if (!r.ok) {
      library.put(`edits/${id}`, r.why === "locked" ? { held: r.lock.quote } : { status: "failed", why: explain({ code: "moved" }) });
      return false;
    }
    library.sync();
    const { from, insert } = r.change;
    const rules = rulesOf(doc);
    library.put(`edits/${id}`, { status: "accepted", open: false, after, from, to: from + insert.length, anchor: anchorAt(r.text, from), at: Date.now() });
    accepted.set(id, S().edits[id]);
    store.set({
      report: {
        editId: id, docId: e.docId, ideaId: e.ideaId, stands: r.stands, touched: r.touched, added: !e.before.trim(), at: Date.now(),
        coded: rules.filter((x) => readCheck(x.text)).length, judged: rules.filter((x) => !readCheck(x.text)).length,
        broke: newBreaks(e.before, after, rules, doc.kind).map((b) => b.rule.text),
      },
    });
    next(id);
    api.after?.({ editId: id, docId: e.docId, projectId: e.projectId, ideaId: e.ideaId, findingId: e.findingId, before: e.before, after, from });
    return true;
  }

  const acceptAll = (ids) => ids.filter((id) => accept(id)).length;

  /** Take an accepted change back out, and offer it again. */
  function undo(id, e = editOf(id)) {
    library.sync();
    const r = change(e.docId, { from: e.from, to: e.to, before: e.after, after: e.before, anchor: e.anchor }, null);
    if (!r.ok) {
      say(r.why === "locked" ? "That would change a locked line, so it was left in." : "That passage has changed since, so it can’t be put back in one step. The older text is in History.");
      return false;
    }
    library.sync();
    reoffer(id, e, r.change.from, r.text);
    return true;
  }

  function reoffer(id, e, from, text) {
    library.put(`edits/${id}`, { ...e, status: "ready", open: true, from, to: from + e.before.length, anchor: anchorAt(text, from) }, "set");
    store.set({ report: null, showing: e.docId === S().docId ? id : S().showing });
    api.before?.(id);
  }

  /** The writer undid or redid an accepted change with the keyboard. */
  function undone(id, on) {
    library.sync();
    const e = editOf(id);
    if (!e || !library.doc(e.docId)) return;
    const { text } = library.doc(e.docId);
    const spot = locate(text, { from: e.from, to: e.from + (on ? e.after : e.before).length, before: on ? e.after : e.before, anchor: e.anchor });
    if (!spot) return;
    if (!on) reoffer(id, e, spot.from, text);
    else {
      library.put(`edits/${id}`, { status: "accepted", open: false, ...spot });
      accepted.set(id, S().edits[id]);
    }
  }

  // ---- a change that runs through the piece ------------------------------------------

  async function findPlaces(scope, idea, docId = S().docId) {
    const here = library.doc(docId);
    const all = scope === "story" ? library.docsOf(here.projectId) : [here];
    const { read, left } = fit(all, ROOM, [here.id], idea);
    const { text, at } = label(read);
    const about = { id: newId(), idea, scope, docId: here.id, projectId: here.projectId, read: read.length, words: read.reduce((n, d) => n + countWords(d.text), 0), left: left.map((d) => d.title) };
    store.set({ places: { ...about, state: "working", list: [] }, showing: null, report: null });
    const r = await run({
      kind: "find", label: idea, rank: 9, key: "find", about: { find: about.id },
      prompt: findPrompt({ marked: text, idea, facts: factsFor(here.projectId, text), notRead: NOT_SHOWN(left) }),
    });
    if (S().places?.id !== about.id) return;
    const got = r.ok ? readPlaces(r.value, at) : null;
    if (!got) {
      const error = r.ok ? { code: "unreadable" } : r.error;
      store.set({ places: QUIET.has(error.code) ? null : { ...about, state: "failed", why: explain(error), list: [] } });
      return;
    }
    const list = [];
    for (const p of got) {
      // Its quote says which paragraph is meant. If the words aren't in the
      // text, show the paragraph's own and leave it to the writer.
      const hit = p.quote ? resolve(p, read, at) : null;
      const b = (hit && [...at.values()].find((x) => x.docId === hit.docId && hit.from >= x.from && hit.from <= x.to)) ?? at.get(p.p);
      const doc = read.find((d) => d.id === b.docId);
      const from = p.gap ? b.to : b.from;
      const had = list.find((x) => x.docId === b.docId && x.from === from && x.to === b.to);
      if (had) {
        had.change += ` ${p.change}`;
        continue;
      }
      const sure = p.sure && (p.gap || Boolean(hit));
      list.push({ ...p, sure, quote: hit?.quote ?? "", id: newId(), docId: b.docId, from, to: b.to, before: doc.text.slice(from, b.to), anchor: anchorAt(doc.text, from), on: sure });
    }
    store.set((s) => ({ places: { ...about, state: "ready", list }, draft: s.draft.ask.trim() === idea ? { ...s.draft, ask: "", at: null } : s.draft }));
  }

  /** Turn the ticked places into one small request each. */
  function sendPlaces() {
    library.sync();
    const { places } = S();
    const ideaId = newId();
    const ids = [];
    for (const p of places.list.filter((x) => x.on && x.change.trim())) {
      const doc = library.doc(p.docId);
      const spot = doc && locate(doc.text, p);
      if (spot) ids.push(makeEdit(doc, { ...spot, ask: p.change.trim(), idea: places.idea, ideaId, ...(p.gap ? { mode: "write", length: "para", inline: false } : {}) }));
    }
    const lost = places.list.filter((x) => x.on).length - ids.length;
    if (lost) say(`${lost} of those passages changed in the meantime and ${lost === 1 ? "was" : "were"} left out.`);
    store.set({ places: null, showing: null });
    ids.forEach(send);
    return ids.length;
  }

  function dropPlaces() {
    queue.stopAll((j) => j.kind === "find");
    store.set({ places: null });
  }

  // ---- questions ---------------------------------------------------------------------

  async function question(doc, aim, ask, use) {
    const wide = isWide(aim.scope);
    let items = gather({ doc, from: wide ? 0 : aim.from, to: wide ? 0 : aim.to, ask, use }, worldOf(doc));
    let left = [];
    if (wide) {
      const all = aim.scope === "story" ? library.docsOf(doc.projectId) : [doc];
      const got = fit(all, ROOM, [doc.id], ask);
      left = got.left;
      const text = [label(got.read).text, NOT_SHOWN(left)].filter(Boolean).join("\n\n");
      items = items.filter((i) => i.group !== "near" && i.group !== "more").concat({ id: "whole", group: "more", text, on: true });
    }
    const id = newId();
    const mine = (patch) => S().answer?.id === id && store.set((s) => ({ answer: { ...s.answer, ...patch } }));
    store.set({ answer: { id, ask, text: "", state: "working", left: left.map((d) => d.title || "Untitled") }, showing: null, report: null });
    const r = await run({ kind: "ask", label: ask, rank: 10, key: "ask", about: { answer: id }, prompt: askPrompt({ doc, ask }, items), onText: (text) => mine({ text }) });
    if (r.ok) {
      mine({ text: r.value.trim(), state: "done" });
      store.set((s) => (s.draft.ask.trim() === ask ? { draft: { ...s.draft, ask: "" } } : null));
    } else if (QUIET.has(r.error.code)) store.set((s) => (s.answer?.id === id ? { answer: null } : null));
    else mine({ state: "failed", why: explain(r.error) });
  }

  const dropAnswer = () => {
    queue.stopAll((j) => j.kind === "ask");
    store.set({ answer: null });
  };

  const api = {
    queue, run, plan, exact, send, submit, look, makeEdit, stop, again, drop, reopen, accept, acceptAll, undo, undone, readyIn,
    findPlaces, sendPlaces, dropPlaces, dropAnswer, projectOf, worldOf, rulesOf, factsFor,
    /** The paragraph around a place, or the place itself. */
    blockOf: (doc, spot) => blocks(doc.text, doc.kind).find((b) => spot.from >= b.from && spot.from <= b.to) ?? spot,
    after: null,
    before: null,
    open: (docId) => store.set({ docId }),
  };
  return api;
}
