// Everything the writer keeps: projects, documents, rules, people and places,
// changes, findings, shots. Changes show at once and are saved in the
// background, one write at a time for each thing.

import { bytes } from "../engine/text.js";
import { mapRange, smallestChange } from "../engine/splice.js";
import { newId } from "./store.js";

export const LISTS = ["projects", "docs", "rules", "entries", "edits", "findings", "readers", "shots", "settings"];
export const MOST_BYTES = 240_000;
const SHOW_AFTER = 150;
const SAVE_AFTER = 800;
const AUTO_VERSIONS = 20;
const TRANSIENT = new Set(["unavailable", "resource_exhausted"]);

/** Small copies kept on this device, in case a save never gets through. */
const local = {
  get(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Only a safety copy; the page works without it.
    }
  },
};

/** A record without its id and without anything undefined, ready to save. */
const bare = (body) => Object.fromEntries(Object.entries(body ?? {}).filter(([k, v]) => k !== "id" && v !== undefined));

export function makeLibrary(store, { say = () => {}, onForeign = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const me = newId();
  const writers = new Map();
  const live = new Map();
  const unread = new Set(LISTS);
  let db = null;

  // ---- reading ---------------------------------------------------------------

  function open(source) {
    db = source;
    store.set({ saves: db.kind === "claude" });
    for (const name of LISTS) {
      const only = name === "edits" ? ["open", true] : [];
      db.watch(name, (rows, meta) => take(name, rows, meta), lost, ...only);
    }
    for (const [path, w] of writers) pump(path, w);
  }

  function lost(error) {
    console.warn("saved work is out of reach", error?.code);
    store.set((s) => ({
      phase: s.phase === "ready" ? "ready" : "lost",
      trouble: "This page lost its connection to your saved work. What you type now is kept on this device only. Reload the page to connect again.",
    }));
  }

  function take(name, rows, { fresh }) {
    const had = store.get()[name];
    const next = {};
    for (const row of rows) {
      if (!writers.has(`${name}/${row.id}`)) next[row.id] = name === "docs" ? takeDoc(row) : row;
    }
    // Ours is newer and still on its way.
    for (const path of writers.keys()) {
      const [list, id] = path.split("/");
      if (list === name && had[id]) next[id] = had[id];
    }
    if (fresh || rows.length) unread.delete(name);
    const patch = { [name]: next };
    const first = !unread.size && store.get().phase !== "ready";
    if (first) patch.phase = "ready";
    store.set(patch);
    if (first) rescue();
  }

  const stamp = (row) => `${row.rev ?? 0}:${row.by ?? ""}`;

  /** A document as saved, with the text being typed here kept on top. */
  function takeDoc(row) {
    const l = live.get(row.id);
    if (!l) {
      const had = store.get().docs[row.id];
      if (had && had.text !== row.text) onForeign(row.id, [smallestChange(had.text, row.text)]);
      return row;
    }
    const theirs = row.by !== me && stamp(row) !== l.seen;
    l.seen = stamp(row);
    if (theirs && row.text === l.text && !l.dirty) {
      Object.assign(l, { rev: row.rev ?? 0, locks: row.locks ?? [] });
      return row;
    }
    if (theirs && row.text !== l.text) {
      const behind = (row.rev ?? 0) <= l.rev;
      if (l.dirty) {
        keepVersion(row.id, "Changed in another window", { text: row.text, title: row.title }).catch(() => {});
        say("This document was also changed in another window. That copy is in History.");
        l.rev = Math.max(l.rev, row.rev ?? 0);
      } else {
        // Both windows saved at once and theirs landed last. Keep ours too.
        if (behind) keepVersion(row.id, "Typed here while another window was saving", { text: l.text, title: row.title }).catch(() => {});
        const change = smallestChange(l.text, row.text);
        Object.assign(l, { text: row.text, rev: row.rev ?? 0, locks: row.locks ?? [] });
        l.spots.clear();
        onForeign(row.id, [change]);
        return row;
      }
    }
    return { ...row, text: l.text, locks: l.locks };
  }

  // ---- saving ----------------------------------------------------------------

  /** Change something now and save it soon. `how` is "update", "set" or "remove". */
  function put(path, body, how = "update") {
    const [name, id] = path.split("/");
    const clean = how === "remove" ? null : bare(body);
    if (name === "edits" && (how === "remove" || "from" in clean || clean.open === false)) for (const l of live.values()) l.spots.delete(id);
    store.set((s) => {
      const list = { ...s[name] };
      if (how === "remove") delete list[id];
      else list[id] = how === "set" ? { ...clean, id } : { ...list[id], ...clean, id };
      return { [name]: list };
    });
    queue(path, clean, how);
  }

  function queue(path, body, how) {
    const w = writers.get(path) ?? { busy: false, next: null, tries: 0, stuck: "" };
    writers.set(path, w);
    w.next = join(w.next, { how, body });
    pump(path, w);
  }

  const join = (first, then) => (first && then.how === "update" && first.how !== "remove" ? { how: first.how, body: { ...first.body, ...then.body } } : then);

  async function pump(path, w) {
    if (w.busy || !db) return;
    const job = w.next;
    if (!job) {
      writers.delete(path);
      status();
      return;
    }
    w.busy = true;
    w.next = null;
    w.stuck = "";
    status();
    try {
      if (job.how === "set") await db.set(path, job.body);
      else if (job.how === "remove") await db.remove(path);
      else await db.update(path, job.body);
      w.tries = 0;
      if (path.startsWith("docs/") && job.body && "text" in job.body && !w.next) local.set(`stet:${path}`, null);
    } catch (error) {
      w.next = w.next ? join(job, w.next) : job;
      w.tries++;
      if (!TRANSIENT.has(error?.code) || w.tries > 5) {
        w.busy = false;
        w.stuck = error?.code === "quota_exceeded" ? "Your saved work has reached the size limit for this page. Delete old versions or documents to make room." : "Some of your work hasn’t been saved.";
        console.warn("not saved", path, error?.code, error?.message);
        status();
        return;
      }
      status();
      await wait(600 * 2 ** w.tries * (0.8 + Math.random() * 0.4));
    }
    w.busy = false;
    pump(path, w);
  }

  function status() {
    const all = [...writers.values()];
    const stuck = all.find((w) => w.stuck)?.stuck ?? "";
    const saving = stuck ? "stuck" : all.length ? "saving" : "saved";
    if (store.get().saving !== saving || store.get().stuck !== stuck) store.set({ saving, stuck });
  }

  function tryAgain() {
    for (const [path, w] of writers) {
      w.tries = 0;
      pump(path, w);
    }
  }

  const add = (name, body) => {
    const id = newId();
    put(`${name}/${id}`, { at: Date.now(), ...body }, "set");
    return id;
  };

  /** Settings are one record that may not exist yet. */
  const setSetting = (patch) => put("settings/app", { ...store.get().settings.app, ...patch }, "set");

  // ---- text ------------------------------------------------------------------

  function hold(id) {
    let l = live.get(id);
    if (!l) {
      const d = store.get().docs[id];
      l = { text: d.text, rev: d.rev ?? 0, seen: stamp(d), locks: d.locks ?? [], dirty: false, spots: new Map(), pin: null };
      live.set(id, l);
    }
    return l;
  }

  /** The document with its text and locks as they are this instant. */
  function doc(id) {
    const d = store.get().docs[id];
    if (!d) return null;
    const l = live.get(id);
    return l ? { ...d, text: l.text, locks: l.locks } : { locks: [], ...d };
  }

  /**
   * New text for a document. `changes` are the pieces that changed, in the old
   * text's offsets, so that locks and open changes can move along with it.
   */
  function setText(id, text, changes) {
    const l = hold(id);
    if (l.text === text) return;
    const s = store.get();
    for (const e of Object.values(s.edits)) {
      if (e.docId === id && e.open) l.spots.set(e.id, mapRange(l.spots.get(e.id) ?? { from: e.from, to: e.to }, changes));
    }
    if (l.locks.length) {
      l.locks = l.locks.flatMap((k) => {
        const spot = mapRange(k, changes);
        if (text.slice(spot.from, spot.to) === k.quote) return [{ ...k, ...spot }];
        const again = text.indexOf(k.quote);
        if (again >= 0) return [{ ...k, from: again, to: again + k.quote.length }];
        return spot.to > spot.from ? [{ ...k, ...spot, quote: text.slice(spot.from, spot.to) }] : [];
      });
    }
    if (s.draft?.at && s.draft.docId === id) l.pin = mapRange(l.pin ?? s.draft.at, changes);
    l.text = text;
    l.dirty = true;
    clearTimeout(l.show);
    l.show = setTimeout(sync, SHOW_AFTER);
    clearTimeout(l.save);
    l.save = setTimeout(() => saveText(id), SAVE_AFTER);
  }

  /** Bring what the page shows level with what has been typed. */
  function sync() {
    const s = store.get();
    let { docs, edits, draft } = s;
    for (const [id, l] of live) {
      clearTimeout(l.show);
      const d = docs[id];
      if (d && (d.text !== l.text || d.locks !== l.locks)) docs = { ...docs, [id]: { ...d, text: l.text, locks: l.locks } };
      for (const [eid, spot] of l.spots) {
        const e = edits[eid];
        if (e?.open && (e.from !== spot.from || e.to !== spot.to)) edits = { ...edits, [eid]: { ...e, ...spot } };
      }
      if (l.pin && draft?.at && draft.docId === id) draft = { ...draft, at: { ...draft.at, ...l.pin } };
      l.pin = null;
    }
    if (docs !== s.docs || edits !== s.edits || draft !== s.draft) store.set({ docs, edits, draft });
  }

  function saveText(id) {
    const l = live.get(id);
    if (!l?.dirty) return;
    clearTimeout(l.save);
    sync();
    local.set(`stet:docs/${id}`, { text: l.text, at: Date.now() });
    if (bytes(l.text) > MOST_BYTES) {
      store.set({ saving: "stuck", stuck: "This document is too long to save in one piece. Move part of it into a new document." });
      return;
    }
    l.dirty = false;
    l.rev++;
    for (const [eid, spot] of l.spots) if (store.get().edits[eid]?.open) queue(`edits/${eid}`, spot, "update");
    l.spots.clear();
    put(`docs/${id}`, { text: l.text, locks: l.locks, rev: l.rev, by: me, at: Date.now() });
  }

  const saveNow = () => [...live.keys()].forEach(saveText);

  /** Text typed here that never reached the saved copy, from an earlier visit. */
  function rescue() {
    for (const d of Object.values(store.get().docs)) {
      const left = local.get(`stet:docs/${d.id}`);
      if (!left?.text || live.has(d.id)) continue;
      if (left.text !== d.text && left.at > (d.at ?? 0)) {
        keepVersion(d.id, "Typed on this device, not saved at the time", { text: left.text, title: d.title }).catch(() => {});
        say(`Some text in “${d.title || "Untitled"}” wasn’t saved last time. It’s in History.`);
      }
      local.set(`stet:docs/${d.id}`, null);
    }
  }

  function setLocks(id, locks) {
    const l = hold(id);
    l.locks = locks;
    l.rev++;
    put(`docs/${id}`, { locks, rev: l.rev, by: me });
  }

  /** Throw away a document and everything that hangs on it. */
  function removeDoc(id) {
    const s = store.get();
    for (const name of ["edits", "shots"]) for (const x of Object.values(s[name])) if (x.docId === id) put(`${name}/${x.id}`, null, "remove");
    for (const f of Object.values(s.findings)) if (f.a.docId === id || f.b?.docId === id) put(`findings/${f.id}`, null, "remove");
    clearTimeout(live.get(id)?.save);
    clearTimeout(live.get(id)?.show);
    live.delete(id);
    local.set(`stet:docs/${id}`, null);
    put(`docs/${id}`, null, "remove");
    // Older versions and settled changes aren't on the page, so they're found and cleared here.
    if (db) for (const name of ["versions", "edits"]) db.list(name, "docId", id).then((rows) => rows.forEach((r) => db.remove(`${name}/${r.id}`).catch(() => {})), () => {});
  }

  // ---- versions ----------------------------------------------------------------

  async function keepVersion(id, why, { text, title, named = false } = {}) {
    const d = doc(id);
    const body = { docId: id, title: title ?? d?.title ?? "", text: text ?? d?.text ?? "", why, named, at: Date.now() };
    if (!body.text.trim() || !db) return null;
    const old = await versions(id).catch(() => []);
    if (old[0]?.text === body.text && !named) return old[0].id;
    const vid = newId();
    await db.set(`versions/${vid}`, body);
    for (const v of old.filter((x) => !x.named).slice(AUTO_VERSIONS - 1)) db.remove(`versions/${v.id}`).catch(() => {});
    return vid;
  }

  const versions = async (id) => (db ? (await db.list("versions", "docId", id)).sort((a, b) => b.at - a.at) : []);
  const pastEdits = async (id) => (db ? (await db.list("edits", "docId", id)).filter((e) => e.status === "accepted").sort((a, b) => b.at - a.at) : []);
  const dropVersion = async (vid) => db?.remove(`versions/${vid}`);

  /** All documents of a project, in order, with their text as it is this instant. */
  const docsOf = (projectId) =>
    Object.values(store.get().docs)
      .filter((d) => d.projectId === projectId)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.made ?? 0) - (b.made ?? 0))
      .map((d) => doc(d.id));

  return {
    me, open, put, add, setSetting, doc, docsOf, setText, setLocks, sync, saveText, saveNow, tryAgain,
    keepVersion, versions, dropVersion, pastEdits, removeDoc,
    remove: (path) => put(path, null, "remove"),
    get waiting() {
      return writers.size;
    },
  };
}
