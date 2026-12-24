// Everything the writer keeps: projects, documents, rules, people and places,
// changes, findings, shots. Changes show at once and are saved in the
// background, one write at a time for each thing.

import { bytes } from "../engine/text.js";
import { joined, mapRange, smallestChange } from "../engine/splice.js";
import { newId } from "./store.js";

export const LISTS = ["projects", "docs", "rules", "entries", "edits", "findings", "readers", "shots", "settings"];
/** A record can hold 256 KiB. This leaves room for a title, a map and the like. */
export const MOST_BYTES = 250_000;
export const weigh = (body) => bytes(JSON.stringify(body));
const SHOW_AFTER = 150;
const SAVE_AFTER = 800;
const AUTO_VERSIONS = 20;
/** After this long without a word from the saved copy, look at it before writing over it. */
const STALE = 5000;
/** How many earlier saves a document names, so other windows can tell what it was built on. */
const PAST = 40;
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
  keys(start) {
    try {
      return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k.startsWith(start));
    } catch {
      return [];
    }
  },
};
const COPY = "stet:docs/";

/** A record without its id and without anything undefined, ready to save. */
const bare = (body) => Object.fromEntries(Object.entries(body ?? {}).filter(([k, v]) => k !== "id" && v !== undefined));

export function makeLibrary(store, { say = () => {}, onForeign = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const me = newId();
  const writers = new Map();
  const live = new Map();
  const unread = new Set(LISTS);
  /** Lists that so far have only been read from what this browser remembers. */
  const unsure = new Set(LISTS);
  /** When the saved copy of each document was last heard from. */
  const heard = new Map();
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
      const w = writers.get(`${name}/${row.id}`);
      if (name === "docs") {
        if (pending(w)?.how === "remove") continue;
        if (fresh) heard.set(row.id, Date.now());
        next[row.id] = takeDoc(row, w);
      } else if (!w) next[row.id] = row;
    }
    // Ours is newer and still on its way.
    for (const path of writers.keys()) {
      const [list, id] = path.split("/");
      if (list === name && had[id]) next[id] ??= had[id];
    }
    if (name === "docs" && fresh) {
      for (const [id, l] of live) {
        if (next[id] || !had[id]) continue;
        if (l.dirty) next[id] = bringBack(id);
        else forget(id);
      }
    }
    if (fresh || rows.length) unread.delete(name);
    const sure = fresh && unsure.delete(name);
    const patch = { [name]: next };
    if (!unread.size && store.get().phase !== "ready") patch.phase = "ready";
    store.set(patch);
    if (!sure) return;
    if (name === "docs") saveNow();
    if (!unsure.size) rescue();
  }

  /** Deleted in another window with words typed here that were never saved, so keep it. */
  function bringBack(id) {
    say("This document was deleted in another window while you were writing in it, so it was brought back.");
    const { id: _, ...full } = doc(id);
    queue(`docs/${id}`, bare(full), "set");
    return { ...full, id };
  }

  function forget(id) {
    const l = live.get(id);
    clearTimeout(l?.save);
    clearTimeout(l?.show);
    live.delete(id);
  }

  // Each save of a text has a stamp of its own and names the saves it was
  // built on. That is how a window can tell a text that carries its own words
  // on from one that never saw them.
  const stamp = (row) => `${row.rev ?? 0}:${row.by ?? ""}`;

  /** A document as saved, with the text being typed here and what's still on its way kept on top. */
  function takeDoc(row, w) {
    const l = live.get(row.id);
    if (l) {
      meet(l, row);
      status();
    } else {
      const had = store.get().docs[row.id];
      if (had && !w && had.text !== row.text) onForeign(row.id, [smallestChange(had.text, row.text)]);
    }
    return { ...row, ...pending(w)?.body, ...(l && { text: l.text, locks: l.locks }) };
  }

  /** What another window saved, met with what is here. No words may go missing from both the text and History. */
  function meet(l, row) {
    const { id } = row;
    const st = stamp(row);
    const text = row.text ?? "";
    const writing = "text" in (pending(writers.get(`docs/${id}`))?.body ?? {});
    l.last = st;
    if (st === l.stamp && text === l.trail[0].text) {
      if (!l.dirty) l.due = false;
      return;
    }
    if (st !== l.stamp && (l.past.includes(st) || l.met.has(st))) {
      if (!l.dirty && !writing) catchUp(id);
      return;
    }
    // The text both were built on. If there isn't one that covers everything
    // they share, joining them could repeat words, so they aren't joined.
    const shared = st === l.stamp ? [st] : (row.past ?? []).filter((x) => l.past.includes(x));
    const base = l.trail.find((t) => shared.includes(t.stamp) && shared.every((x) => x === t.stamp || t.past.includes(x)));
    const mine = l.text;
    l.met.add(st);
    l.rev = Math.max(l.rev, row.rev ?? 0);

    const follow = () => {
      l.trail = [{ stamp: st, text, past: row.past ?? [] }, ...l.trail].slice(0, 12);
      l.stamp = st;
      l.past = [...new Set([st, ...(row.past ?? []), ...l.past])].slice(0, PAST);
    };
    const show = (now) => {
      const change = smallestChange(mine, now);
      l.text = now;
      l.spots.clear();
      if (change) onForeign(id, [change]);
    };
    /** This window's own save may still land after theirs, so save what is here now once more. */
    const again = () => {
      l.dirty = l.due = true;
      // Never later than a save that was already on its way.
      const ms = SAVE_AFTER * (0.5 + Math.random());
      later(id, l.save && l.when > Date.now() ? Math.min(ms, l.when - Date.now()) : ms);
      status();
    };

    if (text === mine) {
      follow();
      l.locks = row.locks ?? [];
      if (writing) again();
      else l.dirty = l.due = false;
      return;
    }
    // They carried on from what was saved here, or nothing was typed here since.
    if (base && mine === base.text) {
      follow();
      l.locks = row.locks ?? [];
      show(text);
      l.dirty = l.due = false;
      if (writing) again();
      return;
    }
    // Both changed it, in different places: keep both.
    const both = base && joined(base.text, mine, text);
    if (both) {
      follow();
      const change = smallestChange(mine, both.text);
      l.locks = change ? carry(l.locks, [change], both.text) : l.locks;
      show(both.text);
      again();
      return;
    }
    // Both changed the same words. One stays in the text and the other goes to History.
    // Words being typed right now stay put. If both windows are only saving, one gives way.
    if (l.dirty || (writing && me > (row.by ?? ""))) {
      if (st === l.stamp) l.trail = [{ ...l.trail[0], text }, ...l.trail];
      aside(id, "Changed in another window", { text, title: row.title }, "This document was also changed in another window. That copy is in History.");
      again();
    } else {
      aside(id, "Typed here while another window was saving", { text: mine, title: row.title }, "Another window saved over the last thing typed here. What you had is in History.");
      follow();
      l.locks = row.locks ?? [];
      show(text);
      if (writing) again();
    }
  }

  /**
   * The saved copy looks older than what's shown here. Often it's only late.
   * If it stays that way, two windows took each other's text, so save again.
   */
  function catchUp(id) {
    const l = live.get(id);
    if (l.due) return;
    l.due = true;
    setTimeout(() => {
      if (live.get(id) !== l || l.dirty) return;
      l.due = false;
      if (l.last !== l.stamp) {
        l.dirty = true;
        saveText(id);
      }
      status();
    }, SAVE_AFTER * (2 + Math.random()));
  }

  /** Put a copy in History, and say so once it's there. */
  function aside(id, why, copy, done) {
    keepVersion(id, why, copy).then(
      () => say(done),
      () => store.set((s) => ({ left: [...s.left, { id: newId(), title: copy.title ?? "", text: copy.text }] })),
    );
  }

  // ---- saving ----------------------------------------------------------------

  /** Change something now and save it soon. `how` is "update", "set" or "remove". */
  function put(path, body, how = "update") {
    const [name, id] = path.split("/");
    const clean = how === "remove" ? null : bare(body);
    if (name === "edits" && (how === "remove" || "from" in clean || clean.open === false)) for (const l of live.values()) l.spots.delete(id);
    if (name === "docs" && how === "set") heard.set(id, Date.now());
    store.set((s) => {
      const list = { ...s[name] };
      if (how === "remove") delete list[id];
      else list[id] = how === "set" ? { ...clean, id } : { ...list[id], ...clean, id };
      return { [name]: list };
    });
    queue(path, clean, how);
  }

  function queue(path, body, how) {
    const w = writers.get(path) ?? { busy: false, now: null, next: null, tries: 0, stuck: "", ends: [] };
    writers.set(path, w);
    w.next = join(w.next, { how, body });
    if (path.startsWith("docs/") && body?.text) keepCopy(path.slice(5), body);
    pump(path, w);
    return w;
  }

  /** Save something, and hear whether it worked. */
  const sure = (path, body) => new Promise((ok, no) => {
    queue(path, body, "set").ends.push({ ok, no });
  });

  const join = (first, then) => (first && then.how === "update" && first.how !== "remove" ? { how: first.how, body: { ...first.body, ...then.body } } : then);
  /** What is on its way to the saved copy. */
  const pending = (w) => (w?.now && w.next ? join(w.now, w.next) : (w?.next ?? w?.now));

  /** The words of a document, kept on this device until they're known to be saved. */
  function keepCopy(id, body) {
    const d = { ...store.get().docs[id], ...body };
    const l = live.get(id);
    local.set(`${COPY}${id}/${me}`, { text: d.text, title: d.title ?? "", kind: d.kind, projectId: d.projectId, stamp: body.by ? stamp(d) : "", on: l ? l.trail[0].stamp : "", at: Date.now() });
  }

  /** Look at the saved copy of a text before writing over it, if it hasn't been heard from for a while. */
  async function lookFirst(id, w) {
    if (!w.tries && Date.now() - (heard.get(id) ?? 0) < STALE) return;
    const row = await db.get(`docs/${id}`);
    heard.set(id, Date.now());
    const l = live.get(id);
    if (!l) return;
    if (row) meet(l, row);
    if (!row && store.get().docs[id]) w.now = { how: "set", body: bare(doc(id)) };
    if (!l.dirty) return;
    saveText(id);
    if (w.next) w.now = join(w.now, w.next);
    w.next = null;
  }

  async function pump(path, w) {
    if (w.busy || !db) return;
    if (!w.next) {
      writers.delete(path);
      w.ends.forEach((e) => e.ok());
      status();
      return;
    }
    w.busy = true;
    w.now = w.next;
    w.next = null;
    w.stuck = "";
    status();
    const isText = path.startsWith("docs/") && "text" in (w.now.body ?? {});
    try {
      if (isText && w.now.how === "update") await lookFirst(path.slice(5), w);
      const { how, body } = w.now;
      if (how === "set") await db.set(path, body);
      else if (how === "remove") await db.remove(path);
      else await db.update(path, body);
      w.tries = 0;
      if (isText) heard.set(path.slice(5), Date.now());
      if (isText && !w.next && !live.get(path.slice(5))?.dirty) local.set(`${COPY}${path.slice(5)}/${me}`, null);
    } catch (error) {
      w.next = w.next ? join(w.now, w.next) : w.now;
      w.now = null;
      w.tries++;
      if (!TRANSIENT.has(error?.code) || w.tries > 5) {
        w.busy = false;
        w.stuck = error?.code === "quota_exceeded" ? "Your saved work has reached the size limit for this page. Delete old versions or documents to make room." : "Some of your work hasn’t been saved. It’s kept on this device until it is.";
        console.warn("not saved", path, error?.code, error?.message);
        w.ends.splice(0).forEach((e) => e.no(error));
        status();
        return;
      }
      status();
      await wait(600 * 2 ** w.tries * (0.8 + Math.random() * 0.4));
    }
    w.busy = false;
    w.now = null;
    pump(path, w);
  }

  const TOO_LONG = "This document is too long to save in one piece. Move part of it into a new document.";
  function status() {
    const all = [...writers.values()];
    const texts = [...live.values()];
    const stuck = texts.some((l) => l.long) ? TOO_LONG : (all.find((w) => w.stuck)?.stuck ?? "");
    const saving = stuck ? "stuck" : all.length || texts.some((l) => l.held || l.due) ? "saving" : "saved";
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
      l = {
        text: d.text, locks: d.locks ?? [], dirty: false, spots: new Map(), pin: null,
        // The last save this text is built on, the ones before it, and the words of the latest few.
        rev: d.rev ?? 0, stamp: stamp(d), past: [stamp(d), ...(d.past ?? [])], trail: [{ stamp: stamp(d), text: d.text, past: d.past ?? [] }], met: new Set(),
      };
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
    if (l.locks.length) l.locks = carry(l.locks, changes, text);
    if (s.draft?.at && s.draft.docId === id) l.pin = mapRange(l.pin ?? s.draft.at, changes);
    l.text = text;
    l.dirty = true;
    clearTimeout(l.show);
    l.show = setTimeout(sync, SHOW_AFTER);
    later(id, SAVE_AFTER);
  }

  function later(id, ms) {
    const l = live.get(id);
    clearTimeout(l.save);
    l.when = Date.now() + ms;
    l.save = setTimeout(() => saveText(id), ms);
  }

  /** Locks moved along with a change. One whose words are gone goes too. */
  const carry = (locks, changes, text) =>
    locks.flatMap((k) => {
      const spot = mapRange(k, changes);
      if (text.slice(spot.from, spot.to) === k.quote) return [{ ...k, ...spot }];
      const again = text.indexOf(k.quote);
      return again < 0 ? [] : [{ ...k, from: again, to: again + k.quote.length }];
    });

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
    const d = store.get().docs[id];
    if (!d) return;
    const by = { rev: l.rev + 1, by: me };
    const body = { text: l.text, locks: l.locks, ...by, past: l.past.slice(0, PAST), at: Date.now() };
    l.long = weigh({ ...d, ...body }) > MOST_BYTES;
    // Until the saved copy has been read, there's no telling what this would write over.
    l.held = unsure.has("docs");
    if (l.long || l.held) {
      keepCopy(id, { text: l.text });
      return status();
    }
    for (const [eid, spot] of l.spots) if (store.get().edits[eid]?.open) queue(`edits/${eid}`, spot, "update");
    l.spots.clear();
    l.dirty = l.due = false;
    put(`docs/${id}`, body);
    l.rev++;
    l.stamp = stamp(by);
    l.past = [l.stamp, ...l.past].slice(0, PAST);
    l.trail = [{ stamp: l.stamp, text: l.text, past: body.past }, ...l.trail].slice(0, 12);
  }

  const saveNow = () => [...live.keys()].forEach(saveText);

  /**
   * Words typed here on an earlier visit that never reached the saved copy.
   * They go back where they were, or into History if the text has moved on.
   * The copy on this device stays until they're safely there.
   */
  async function rescue() {
    for (const key of local.keys(COPY)) {
      const [id, by] = key.slice(COPY.length).split("/");
      const left = local.get(key);
      if (by === me) continue;
      const done = () => local.set(key, null);
      const d = doc(id);
      if (!left?.text?.trim() || d?.text === left.text || (d && left.stamp && (stamp(d) === left.stamp || d.past?.includes(left.stamp)))) {
        done();
        continue;
      }
      const name = `“${(d ?? left).title || "Untitled"}”`;
      if (!d) {
        const { projects } = store.get();
        const projectId = projects[left.projectId] ? left.projectId : (Object.keys(projects)[0] ?? add("projects", { name: "Found on this device", story: false, style: "", reads: {} }));
        const body = { projectId, title: left.title ?? "", kind: left.kind ?? "post", text: left.text, order: 1e6, made: left.at ?? Date.now(), rev: 0, by: me, aim: "", map: [], locks: [], at: Date.now() };
        put(`docs/${id}`, body, "set");
        done();
        say(`${name} hadn’t been saved last time. It’s back in your documents.`);
      } else if (left.on && left.on === stamp(d) && !live.get(id)?.dirty) {
        const change = smallestChange(d.text, left.text);
        setText(id, left.text, [change]);
        onForeign(id, [change]);
        saveText(id);
        done();
        say(`The last thing you wrote in ${name} hadn’t been saved. It’s back in the text.`);
      } else {
        try {
          await keepVersion(id, "Typed on this device, not saved at the time", { text: left.text, title: d.title });
          done();
          say(`Some text in ${name} wasn’t saved last time. It’s in History.`);
        } catch {
          store.set((s) => ({ left: [...s.left, { id: key, title: d.title, text: left.text }] }));
        }
      }
    }
  }
  /** The writer has dealt with words that couldn't be saved. */
  const letGo = (key) => {
    if (key.startsWith(COPY)) local.set(key, null);
    store.set((s) => ({ left: s.left.filter((x) => x.id !== key) }));
  };

  /** Locks are saved with the text they're in, so one can't be mistaken for the other's. */
  function setLocks(id, locks) {
    const l = hold(id);
    l.locks = locks;
    l.dirty = true;
    saveText(id);
  }

  /** Throw away a document and everything that hangs on it. */
  function removeDoc(id) {
    const s = store.get();
    for (const name of ["edits", "shots"]) for (const x of Object.values(s[name])) if (x.docId === id) put(`${name}/${x.id}`, null, "remove");
    for (const f of Object.values(s.findings)) if (f.a.docId === id || f.b?.docId === id) put(`findings/${f.id}`, null, "remove");
    forget(id);
    local.keys(`${COPY}${id}`).forEach((key) => local.set(key, null));
    put(`docs/${id}`, null, "remove");
    // Older versions and settled changes aren't on the page, so they're found and cleared here.
    if (db) for (const name of ["versions", "edits"]) db.list(name, "docId", id).then((rows) => rows.forEach((r) => db.remove(`${name}/${r.id}`).catch(() => {})), () => {});
  }

  // ---- versions ----------------------------------------------------------------

  /** Keep a copy in History. Resolves with its id once it's saved, null if there's nothing to keep, and rejects if it can't be. */
  async function keepVersion(id, why, { text, title, named = false } = {}) {
    const d = doc(id);
    const body = { docId: id, title: title ?? d?.title ?? "", text: text ?? d?.text ?? "", why, named, at: Date.now() };
    if (!body.text.trim() || !db) return null;
    const old = await versions(id).catch(() => []);
    const twin = !named && old.find((v) => v.text === body.text);
    if (twin) return twin.id;
    const vid = newId();
    await sure(`versions/${vid}`, body);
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
    me, open, put, add, setSetting, doc, docsOf, setText, setLocks, sync, saveText, saveNow, tryAgain, letGo,
    keepVersion, versions, dropVersion, pastEdits, removeDoc,
    remove: (path) => put(path, null, "remove"),
    get waiting() {
      return writers.size;
    },
  };
}
