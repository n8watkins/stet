// The same request made two ways: with the whole document, the way most
// people ask, and with only the passage. Nothing is changed by either.

import { countWords } from "../engine/text.js";
import { gather } from "../engine/context.js";
import { strays } from "../engine/diff.js";
import { applyEdit } from "../engine/splice.js";
import { editPrompt, wholePrompt } from "../engine/prompts.js";
import { readEdit, readWhole } from "../engine/parse.js";
import { explain } from "../platform/claude.js";

/** Longer than this and the whole-document answer would take minutes to write. */
export const MOST_WORDS = 6000;

export function makeLab({ store, library, desk }) {
  const mine = (id, patch) => store.set((s) => (s.lab?.id === id ? { lab: { ...s.lab, ...patch(s.lab) } } : null));

  /** Try a request on one passage both ways. The results land in `lab`. */
  async function run(docId, { from, to }, ask) {
    library.sync();
    stop();
    const doc = library.doc(docId);
    const passage = doc.text.slice(from, to);
    const id = `${docId}:${Date.now()}`;
    store.set({ lab: { id, docId, ask, passage, from, to, whole: { state: "working" }, small: { state: "working" } } });

    const go = async (side, prompt, read) => {
      const start = Date.now();
      const r = await desk.run({ kind: "lab", label: ask, rank: 3, key: `lab:${side}`, about: { lab: id }, prompt, fresh: true });
      const got = r.ok ? read(r.value) : null;
      if (!got) return mine(id, () => ({ [side]: { state: "failed", why: explain(r.ok ? { code: "unreadable" } : r.error) } }));
      mine(id, () => ({ [side]: { state: "done", sent: countWords(prompt), wrote: countWords(r.value), seconds: Math.round((Date.now() - start) / 1000), ...got } }));
    };
    await Promise.all([
      go("whole", wholePrompt({ doc, passage, ask }), (reply) => {
        const text = readWhole(reply);
        return text && { strays: strays(doc.text, text, { from, to }) };
      }),
      go("small", editPrompt({ doc, from, to, ask, keep: "", touch: "light" }, gather({ doc, from, to, ask }, desk.worldOf(doc))), (reply) => {
        const got = readEdit(reply, { text: doc.text, from, to, kind: doc.kind });
        if (!got) return null;
        // The same splice an accepted change goes through, compared the same way.
        const r = applyEdit(doc.text, { from, to, before: passage, after: got.after }, { locks: [], kind: doc.kind });
        return r.ok && { after: got.after, strays: strays(doc.text, r.text, { from, to }) };
      }),
    ]);
  }

  function stop() {
    desk.queue.stopAll((j) => j.kind === "lab");
    store.set({ lab: null });
  }

  return { run, stop };
}
