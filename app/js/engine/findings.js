// Turning a checker's claims into findings a writer can trust: the words it
// quotes must be in the text, or the finding is dropped.

import { blocks, findQuote, hash, plain } from "./text.js";

/** Find quoted words, looking first where the checker said they were. */
export function resolve(place, docs, at) {
  const tryIn = (doc, near) => {
    const hit = findQuote(doc.text, place.quote, near);
    return hit && { docId: doc.id, from: hit.from, to: hit.to, quote: doc.text.slice(hit.from, hit.to) };
  };
  const spot = at?.get(place.p);
  const first = spot && docs.find((d) => d.id === spot.docId);
  if (first) {
    const hit = tryIn(first, spot.from);
    if (hit) return hit;
  }
  for (const d of docs) {
    if (d === first) continue;
    const hit = tryIn(d, 0);
    if (hit) return hit;
  }
  return null;
}

const mark = (quote) => hash(plain(quote).toLowerCase());

/** The same two places, whichever way round, give the same key. */
export function pairKey(f) {
  return [f.a, f.b].filter(Boolean).map((p) => mark(p.quote)).sort().join("+");
}

const blockOf = (doc, pos) => blocks(doc.text, doc.kind).find((b) => pos >= b.from && pos <= b.to)?.i ?? -1;

/**
 * Keep the findings whose quotes are really there.
 * `known` is a set of pairKeys already open or already settled.
 */
export function verify(raw, docs, at, known = new Set()) {
  const kept = [];
  let dropped = 0;
  const pairs = new Set();
  for (const f of raw) {
    const a = resolve(f.a, docs, at);
    const b = f.b ? resolve(f.b, docs, at) : undefined;
    if (!a || (f.b && !b) || (b && a.docId === b.docId && a.from < b.to && b.from < a.to)) {
      dropped++;
      continue;
    }
    const found = { ...f, a, ...(b && { b }) };
    const byId = (id) => docs.find((d) => d.id === id);
    const where = [a, b].filter(Boolean).map((p) => `${p.docId}:${blockOf(byId(p.docId), p.from)}`).sort().join("|") + (b ? "" : `:${mark(a.quote)}`);
    if (known.has(pairKey(found)) || pairs.has(where)) continue;
    pairs.add(where);
    kept.push(found);
  }
  return { kept, dropped };
}

/** Whether both quoted places are still in the text, and where. */
export function stillThere(finding, docs) {
  const look = (p) => {
    const doc = docs.find((d) => d.id === p.docId);
    const hit = doc && findQuote(doc.text, p.quote, p.from);
    return hit ? { docId: p.docId, ...hit } : null;
  };
  const a = look(finding.a);
  const b = finding.b ? look(finding.b) : undefined;
  return a && b !== null ? { a, b } : null;
}

/**
 * Fit documents into one request. Those in `first` come whole; the rest are
 * added in order until the size limit. Returns what was left out, by name.
 */
export function fit(docs, limit, first = []) {
  const size = (d) => d.text.length * 1.08 + 80;
  const chosen = new Set();
  let used = 0;
  const take = (d) => {
    if (chosen.has(d.id) || used + size(d) > limit) return;
    chosen.add(d.id);
    used += size(d);
  };
  docs.filter((d) => first.includes(d.id)).forEach(take);
  docs.forEach(take);
  return { read: docs.filter((d) => chosen.has(d.id)), left: docs.filter((d) => !chosen.has(d.id)) };
}
