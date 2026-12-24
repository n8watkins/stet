// What a change did, in pieces a writer can read and take one at a time.
// A piece is { same } or { id, old, new }. `at` is its place in the old text.

import { countWords, plain, sentences } from "./text.js";

const TOKEN = /\s+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu;
const tokens = (text) => text.match(TOKEN) ?? [];
const chunks = (text) => text.match(/[^\n]+(?:\n+|$)|\n+/g) ?? [];
const TOO_FAR = 3000;

/** Runs that match between two lists, by Myers' shortest edit script. */
function matches(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let enda = a.length;
  let endb = b.length;
  while (enda > start && endb > start && a[enda - 1] === b[endb - 1]) enda--, endb--;
  const runs = [];
  const add = (x, y, n) => n && runs.push([x, y, n]);
  add(0, 0, start);

  const n = enda - start;
  const m = endb - start;
  if (n && m) {
    const off = n + m + 1;
    const v = new Int32Array(2 * off + 1);
    const trace = [];
    let d = 0;
    search: for (; d <= Math.min(n + m, TOO_FAR); d++) {
      trace.push(v.slice(off - d - 1, off + d + 2));
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
        while (x < n && x - k < m && a[start + x] === b[start + x - k]) x++;
        v[off + k] = x;
        if (x >= n && x - k >= m) break search;
      }
    }
    if (d <= Math.min(n + m, TOO_FAR)) {
      const back = [];
      let x = n;
      let y = m;
      for (; d >= 0; d--) {
        const was = trace[d];
        const get = (k) => was[k + d + 1];
        const k = x - y;
        const from = k === -d || (k !== d && get(k - 1) < get(k + 1)) ? k + 1 : k - 1;
        const px = d ? get(from) : 0;
        const py = d ? px - from : 0;
        const sx = d ? (from === k + 1 ? px : px + 1) : 0;
        if (x > sx) back.push([start + sx, start + sx - k, x - sx]);
        x = px;
        y = py;
      }
      runs.push(...back.reverse());
    }
  }
  add(enda, endb, a.length - enda);
  return runs;
}

function pair(a, b) {
  const out = [];
  let x = 0;
  let y = 0;
  const change = (toX, toY) => {
    if (toX > x || toY > y) out.push({ old: a.slice(x, toX).join(""), new: b.slice(y, toY).join("") });
  };
  for (const [i, j, n] of matches(a, b)) {
    change(i, j);
    out.push({ same: a.slice(i, i + n).join("") });
    x = i + n;
    y = j + n;
  }
  change(a.length, b.length);
  return out;
}

const size = (p) => Math.max(p.old.length, p.new.length);
const ENDS = /[.!?。！？…]["”’')\]]*(?:\s|$)|\n/;

/** Fold scraps that happen to match into the change around them, but never across the end of a sentence. */
function settle(pieces) {
  let list = pieces.filter((p) => p.same !== "" && (p.same !== undefined || p.old || p.new));
  for (let again = true; again; ) {
    again = false;
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const last = out[out.length - 1];
      const next = list[i + 1];
      if (p.same === undefined && last && last.same === undefined) {
        out[out.length - 1] = { old: last.old + p.old, new: last.new + p.new };
        again = true;
      } else if (p.same !== undefined && last && last.same !== undefined) {
        out[out.length - 1] = { same: last.same + p.same };
      } else if (
        p.same !== undefined && last && last.same === undefined && next && next.same === undefined &&
        !ENDS.test(p.same) &&
        (!p.same.trim() || (countWords(p.same) <= 4 && p.same.length <= size(last) && p.same.length <= size(next)))
      ) {
        out[out.length - 1] = { old: last.old + p.same + next.old, new: last.new + p.same + next.new };
        i++;
        again = true;
      } else {
        out.push(p);
      }
    }
    list = out;
  }
  return list;
}

/** Leave shared spaces at the edges of a change outside it. */
function trim(pieces) {
  const out = [];
  const same = (text) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last?.same !== undefined) last.same += text;
    else out.push({ same: text });
  };
  for (const p of pieces) {
    if (p.same !== undefined) {
      same(p.same);
      continue;
    }
    let { old, new: put } = p;
    const lead = old && put ? commonSpace(old, put) : "";
    old = old.slice(lead.length);
    put = put.slice(lead.length);
    const tail = old && put ? [...commonSpace([...old].reverse().join(""), [...put].reverse().join(""))].reverse().join("") : "";
    same(lead);
    if (old.length > tail.length || put.length > tail.length) {
      out.push({ old: old.slice(0, old.length - tail.length), new: put.slice(0, put.length - tail.length) });
    }
    same(tail);
  }
  return out;
}

function commonSpace(a, b) {
  let i = 0;
  while (i < a.length && a[i] === b[i] && /\s/.test(a[i])) i++;
  return a.slice(0, i);
}

export function diff(before, after) {
  const pieces = [];
  // Line up whole lines first, then words inside the lines that differ.
  for (const p of pair(chunks(before), chunks(after))) {
    if (p.same !== undefined || !p.old || !p.new) pieces.push(p);
    else pieces.push(...pair(tokens(p.old), tokens(p.new)));
  }
  let at = 0;
  let id = 0;
  return trim(settle(pieces)).map((p) => {
    const here = at;
    at += (p.same ?? p.old).length;
    return p.same !== undefined ? { same: p.same, at: here } : { id: id++, old: p.old, new: p.new, at: here };
  });
}

/** The text with some changes left out. `skip` holds the ids to leave as they were. */
export function compose(pieces, skip = new Set()) {
  return pieces.map((p) => p.same ?? (skip.has(p.id) ? p.old : p.new)).join("");
}

/** The same edit as the smallest list of changes, in the old text's offsets. */
export function asChanges(before, after, base = 0) {
  return diff(before, after)
    .filter((p) => p.same === undefined)
    .map((p) => ({ from: base + p.at, to: base + p.at + p.old.length, insert: p.new }));
}

const alike = (s) => plain(s).toLowerCase();

/** How many of a text's sentences are still there, word for word, in another. */
export function keptSentences(before, after) {
  const pool = new Map();
  for (const s of sentences(after)) pool.set(alike(s.text), (pool.get(alike(s.text)) ?? 0) + 1);
  const gone = [];
  let total = 0;
  for (const s of sentences(before)) {
    const key = alike(s.text);
    if (!key) continue;
    total++;
    const left = pool.get(key) ?? 0;
    if (left) pool.set(key, left - 1);
    else gone.push(s);
  }
  return { kept: total - gone.length, total, gone };
}

/** Changes that landed outside the passage that was meant to change. */
export function strays(before, after, { from, to }) {
  return diff(before, after).filter((p) => {
    if (p.same !== undefined) return false;
    const end = p.at + p.old.length;
    return p.old ? end <= from || p.at >= to : p.at < from || p.at > to;
  });
}
