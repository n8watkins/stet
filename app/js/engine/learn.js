// The writer's own corrections to text Claude wrote are the best evidence of
// what they want. This finds them, by comparing what was accepted with what
// is there now.

import { blocks, wordsOf } from "./text.js";

const bag = (s) => new Set(wordsOf(s).map((w) => w.toLowerCase()));
function alike(a, b) {
  const x = bag(a);
  const y = bag(b);
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / Math.max(1, x.size + y.size - both);
}

/** Passages Claude wrote that the writer has since reworded: [{ was, now }]. */
export function corrections(edits, docs, most = 12) {
  const out = [];
  for (const e of [...edits].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))) {
    const doc = docs.find((d) => d.id === e.docId);
    if (!doc || !e.after?.trim() || doc.text.includes(e.after)) continue;
    const now = blocks(doc.text, doc.kind);
    for (const was of blocks(e.after, doc.kind)) {
      if (was.text.length < 25 || doc.text.includes(was.text)) continue;
      let best = null;
      for (const b of now) {
        const score = alike(was.text, b.text);
        if (score > (best?.score ?? 0.45)) best = { score, text: b.text };
      }
      if (best && best.text !== was.text && !out.some((o) => o.now === best.text)) out.push({ was: was.text, now: best.text });
      if (out.length === most) return out;
    }
  }
  return out;
}
