// The two parts of the context Claude can help to write down: who and what
// is in a piece, and the rules a writer's own corrections point to. Both
// come back as suggestions to tick, never as something already added.

import { label, learnPrompt, worldPrompt } from "../engine/prompts.js";
import { readRules, readWorld } from "../engine/parse.js";
import { entryText } from "../engine/context.js";
import { fit } from "../engine/findings.js";
import { grow, sortFound } from "../engine/world.js";
import { corrections } from "../engine/learn.js";
import { rulesFor } from "../engine/rules.js";
import { explain } from "../platform/claude.js";
import { ROOM } from "./desk.js";
import { newId } from "./store.js";

const QUIET = new Set(["cancelled", "replaced"]);

export function makeNotebook({ store, library, desk }) {
  const S = store.get;
  const mine = (projectId) => Object.values(S().entries).filter((e) => e.projectId === projectId);

  /** Read the people, places and things out of a document, or out of the whole project. */
  async function read(projectId, docId = null) {
    library.sync();
    const all = library.docsOf(projectId).filter((d) => (docId ? d.id === docId : !d.skip) && d.text.trim());
    if (!all.length) return;
    const { read: docs, left } = fit(all, ROOM, docId ? [docId] : []);
    const { text, at } = label(docs);
    const about = { id: newId(), projectId, left: left.map((d) => d.title || "Untitled") };
    store.set({ found: { ...about, state: "working", list: [] } });
    const r = await desk.run({
      kind: "world", label: "People and places", rank: 6, key: "world", about: { found: about.id },
      prompt: worldPrompt({ marked: text, known: mine(projectId).map(entryText), story: Boolean(S().projects[projectId]?.story) }),
    });
    if (S().found?.id !== about.id) return;
    const got = r.ok ? readWorld(r.value) : null;
    if (!got) {
      const error = r.ok ? { code: "unreadable" } : r.error;
      store.set({ found: QUIET.has(error.code) ? null : { ...about, state: "failed", why: explain(error), list: [] } });
      return;
    }
    const { fresh, more, dropped } = sortFound(got, mine(projectId), docs, at);
    const list = [...fresh.map((e) => ({ key: newId(), kind: "new", on: true, ...e })), ...more.map((m) => ({ key: newId(), kind: "more", on: true, ...m }))];
    store.set({ found: { ...about, state: "ready", list, dropped } });
  }

  function keepFound() {
    const { found } = S();
    let n = 0;
    for (const { key, kind, on, ...e } of found.list) {
      if (!on) continue;
      n++;
      if (kind === "new") library.add("entries", { projectId: found.projectId, order: Date.now() + n, ...e });
      else if (S().entries[e.id]) library.put(`entries/${e.id}`, grow(S().entries[e.id], e));
    }
    store.set({ found: null });
    return n;
  }

  /** Look at what the writer has reworded in text Claude wrote, and suggest rules from it. */
  async function learn(projectId) {
    library.sync();
    const docs = library.docsOf(projectId);
    const about = { id: newId(), projectId };
    store.set({ learned: { ...about, state: "working", list: [] } });
    const past = (await Promise.all(docs.map((d) => library.pastEdits(d.id).catch(() => [])))).flat();
    const pairs = corrections(past, docs);
    if (pairs.length < 2) {
      store.set({ learned: { ...about, state: "few", n: pairs.length, list: [] } });
      return;
    }
    const rules = docs.flatMap((d) => rulesFor(Object.values(S().rules), d)).map((x) => x.text);
    const r = await desk.run({ kind: "learn", label: "Rules from your edits", rank: 6, key: "learn", about: {}, prompt: learnPrompt({ pairs, rules: [...new Set(rules)] }) });
    if (S().learned?.id !== about.id) return;
    const got = r.ok ? readRules(r.value) : null;
    if (!got) {
      const error = r.ok ? { code: "unreadable" } : r.error;
      store.set({ learned: QUIET.has(error.code) ? null : { ...about, state: "failed", why: explain(error), list: [] } });
      return;
    }
    store.set({ learned: { ...about, state: "ready", n: pairs.length, list: got.map((x) => ({ ...x, key: newId() })) } });
  }

  function addRule(text, where = "all") {
    const order = Math.max(0, ...Object.values(S().rules).map((r) => r.order ?? 0)) + 1;
    return library.add("rules", { text: text.trim(), where, on: true, order });
  }

  return { read, keepFound, learn, addRule };
}
