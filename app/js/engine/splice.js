// The one place where a change enters a text. A change names a range and the
// exact words it expects to find there. If those words have moved, it follows
// them. If they have changed, or a locked line would, it is refused. Nothing
// here merges, guesses or tidies.

import { blocks } from "./text.js";

/** Where a change applies now, or null if its words are no longer there. */
export function locate(text, { from, to, before }) {
  const inside = Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from <= to && to <= text.length;
  if (inside && text.slice(from, to) === before) return { from, to };
  if (!before) return null;
  const first = text.indexOf(before);
  if (first < 0 || text.indexOf(before, first + 1) >= 0) return null;
  return { from: first, to: first + before.length };
}

/** The first lock that a change would break, or null. */
export function brokenLock(text, at, after, locks) {
  let cursor = 0;
  const inOrder = [...locks].sort((a, b) => a.from - b.from);
  for (const lock of inOrder) {
    const from = Math.max(lock.from, at.from);
    const to = Math.min(lock.to, at.to);
    if (at.from === at.to) {
      if (lock.from < at.from && at.from < lock.to) return lock;
      continue;
    }
    if (from >= to) continue;
    const held = text.slice(from, to);
    // A lock that runs over an edge of the passage pins that edge.
    if (lock.from < at.from && !after.startsWith(held)) return lock;
    if (lock.to > at.to && !after.endsWith(held)) return lock;
    const found = after.indexOf(held, cursor);
    if (found < 0) return lock;
    cursor = found + held.length;
  }
  return null;
}

/**
 * Put one change into a text.
 * Returns { ok: true, text, change, stands, touched } or { ok: false, why }.
 */
export function applyEdit(text, edit, { locks = [], kind = "prose" } = {}) {
  const at = locate(text, edit);
  if (!at) return { ok: false, why: "moved" };
  const lock = brokenLock(text, at, edit.after, locks);
  if (lock) return { ok: false, why: "locked", lock };
  const next = text.slice(0, at.from) + edit.after + text.slice(at.to);
  const tail = text.length - at.to;
  if (next.slice(0, at.from) !== text.slice(0, at.from) || next.slice(next.length - tail) !== text.slice(at.to)) {
    throw new Error("A change reached outside its passage");
  }
  return {
    ok: true,
    text: next,
    change: { from: at.from, to: at.to, insert: edit.after },
    ...standing(text, at.from, at.to, kind),
  };
}

/** How many paragraphs a change left alone, and how many it was allowed near. */
export function standing(text, from, to, kind) {
  let touched = 0;
  const all = blocks(text, kind);
  for (const b of all) {
    if (from === to ? from > b.from && from < b.to : b.from < to && b.to > from) touched++;
  }
  return { stands: all.length - touched, touched };
}

/**
 * Move an offset through a list of changes, given in the old text's offsets
 * and in order. `side` -1 stays before text put in at that spot, 1 goes after.
 */
export function mapPos(pos, changes, side = -1) {
  let shift = 0;
  for (const c of changes) {
    if (c.from > pos || (c.from === pos && side < 0 && c.from === c.to)) break;
    const put = c.insert.length;
    if (c.to < pos || (c.to === pos && (side > 0 || c.from === c.to))) {
      shift += put - (c.to - c.from);
    } else if (c.from < pos || side > 0) {
      return c.from + shift + (side < 0 ? 0 : put);
    }
  }
  return pos + shift;
}

/** A range grows with what is typed inside it and not at its edges. */
export function mapRange(range, changes) {
  if (range.from === range.to) {
    const at = mapPos(range.from, changes, 1);
    return { from: at, to: at };
  }
  const from = mapPos(range.from, changes, 1);
  return { from, to: Math.max(from, mapPos(range.to, changes, -1)) };
}

/** The smallest single change that turns one text into another. */
export function smallestChange(a, b) {
  if (a === b) return null;
  let from = 0;
  const max = Math.min(a.length, b.length);
  while (from < max && a[from] === b[from]) from++;
  let end = 0;
  while (end < max - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { from, to: a.length - end, insert: b.slice(from, b.length - end) };
}
