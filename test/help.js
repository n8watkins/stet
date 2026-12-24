// A whole app with nothing real behind it: saved things live in memory and
// Claude's part is played by a function.

import { makeApp } from "../app/js/app/make.js";
import { memoryDb } from "../app/js/platform/memory.js";

export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
export async function until(test, what = "it to happen", ms = 2000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`Gave up waiting for ${what}`);
    await tick(2);
  }
}

/**
 * `reply(prompt, opts)` answers for Claude. Returns the app with `sent`, the
 * prompts so far, and `said`, the messages the writer would have seen.
 */
export async function desk({ seed = {}, reply = () => "", ai, settle = 5, open } = {}) {
  const sent = [];
  const said = [];
  const claude = {
    ask: async (prompt, opts = {}) => {
      sent.push(prompt);
      const got = await reply(prompt, opts, sent.length);
      if (opts.signal?.aborted) throw { code: "cancelled" };
      return got;
    },
  };
  const app = makeApp({ ai: ai ?? (async () => claude), say: (text) => said.push(text), wait: () => tick(), settle, start: { ai: "ready" } });
  const db = memoryDb(seed);
  app.library.open(db);
  await until(() => app.store.get().phase === "ready", "the saved work");
  if (open) app.shelf.open(open);
  return Object.assign(app, { db, sent, said, S: app.store.get });
}

export const project = (body = {}) => ({ name: "Test", story: false, style: "", reads: {}, at: 1, ...body });
export const doc = (projectId, text, body = {}) => ({ projectId, title: "A piece", kind: "post", text, order: 0, made: 1, rev: 0, by: "", at: 1, aim: "", map: [], locks: [], ...body });
