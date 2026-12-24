// The people, places and things a piece has to keep straight, each fact with
// the words in the text it came from.

import { resolve } from "./findings.js";
import { entryFor } from "./shots.js";

const same = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Sort what was read out of a text into new entries and additions to known
 * ones. A fact whose words can't be found in the text is dropped.
 */
export function sortFound(found, entries, docs, at) {
  const fresh = [];
  const more = [];
  let dropped = 0;
  for (const f of found) {
    const known = entryFor(f.name, entries) ?? f.also.map((n) => entryFor(n, entries)).find(Boolean) ?? null;
    const had = new Set((known?.facts ?? []).map((x) => same(x.text)));
    const facts = [];
    for (const fact of f.facts) {
      const source = fact.quote && resolve(fact, docs, at);
      if (!source) {
        dropped++;
        continue;
      }
      if (had.has(same(fact.text))) continue;
      had.add(same(fact.text));
      facts.push({ text: fact.text, quote: source.quote, docId: source.docId, from: source.from });
    }
    if (!known) {
      const twin = fresh.find((e) => same(e.name) === same(f.name));
      if (twin) twin.facts.push(...facts);
      else if (facts.length || f.look) fresh.push({ type: f.type, name: f.name, also: f.also, facts, look: f.look, send: "named" });
      continue;
    }
    const names = new Set([known.name, ...(known.also ?? [])].map(same));
    const also = f.also.filter((n) => !names.has(same(n)));
    const look = !known.look?.trim() && f.look ? f.look : "";
    if (facts.length || also.length || look) more.push({ id: known.id, name: known.name, facts, also, look });
  }
  return { fresh, more, dropped };
}

/** An entry with additions folded in. */
export function grow(entry, add) {
  return {
    ...entry,
    also: [...(entry.also ?? []), ...add.also],
    facts: [...(entry.facts ?? []), ...add.facts],
    look: entry.look?.trim() ? entry.look : add.look || "",
  };
}

/** Facts whose source words are no longer in the text. */
export function lostFacts(entry, docs) {
  return (entry.facts ?? []).filter((f) => f.quote && !resolve({ quote: f.quote, p: "" }, docs));
}
