// The saved thing is always a plain string. Everything in the engine points
// into that string with offsets: `from` is included, `to` is not.

const LIST = /^ {0,3}(?:[-*+•]|\d{1,3}[.)])[ \t]+/;
const HEAD = /^ {0,3}#{1,6}[ \t]/;
export const BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|#)[ \t]*$/;
const FENCE = /^[ \t]*(`{3,}|~{3,})/;
const TITLES = /(?:^|[\s("“'‘])(?:Mr|Mrs|Ms|Mx|Dr|Prof|Sr|Jr|St|Rev|Gen|Col|Lt|Sgt|Capt|vs)\.\s*$/;
const NUMBERED = /(?:^|[\s("“'‘])(?:No|Fig|Vol)\.\s*$/;
const ABBR = /(?:\betc|\be\.g|\bi\.e|\ba\.m|\bp\.m|\bapprox|\bInc|\bLtd|\bCo|\bU\.S|\bU\.K)\.\s*$/;

/** Every line with its place. `to` leaves out the newline. */
export function lines(text) {
  const out = [];
  let from = 0;
  for (;;) {
    const nl = text.indexOf("\n", from);
    const to = nl < 0 ? text.length : nl;
    out.push({ from, to, text: text.slice(from, to) });
    if (nl < 0) return out;
    from = nl + 1;
  }
}

/** Blocks of code between ``` marks, as ranges. One that never closes isn't one. */
export function fences(text) {
  if (!/^[ \t]*(?:```|~~~)/m.test(text)) return [];
  const out = [];
  const all = lines(text);
  for (let i = 0; i < all.length; i++) {
    const mark = FENCE.exec(all[i].text)?.[1];
    if (!mark) continue;
    const end = all.findIndex((l, j) => j > i && l.text.trim().startsWith(mark) && !l.text.trim().replaceAll(mark[0], ""));
    if (end < 0) continue;
    out.push({ from: all[i].from, to: all[end].to });
    i = end;
  }
  return out;
}

/**
 * Paragraphs, the unit people and Claude point at: runs of lines with text in
 * them. In prose, a heading, a list item, a scene break and a block of code
 * each stand alone.
 * In a script, a cue and its dialogue stay together.
 */
export function blocks(text, kind = "prose") {
  const script = kind === "script";
  const out = [];
  let cur = null;
  let closed = false;
  const code = script ? [] : fences(text);
  for (const line of lines(text)) {
    const inside = code.find((c) => line.from >= c.from && line.to <= c.to);
    if (inside) {
      if (line.from === inside.from) out.push({ i: out.length, from: inside.from, to: inside.to, text: "" });
      cur = null;
      closed = true;
      continue;
    }
    // In Fountain, a line of two spaces is a kept gap inside a speech.
    if (script ? /^[ \t]?$/.test(line.text) : !line.text.trim()) {
      cur = null;
      closed = false;
      continue;
    }
    const alone = !script && (HEAD.test(line.text) || BREAK.test(line.text));
    if (!cur || closed || alone || (!script && LIST.test(line.text))) {
      cur = { i: out.length, from: line.from, to: line.to, text: "" };
      out.push(cur);
    } else {
      cur.to = line.to;
    }
    closed = alone;
  }
  for (const b of out) b.text = text.slice(b.from, b.to);
  return out;
}

/** The paragraph at an offset, or the nearest one. Null in an empty text. */
export function blockAt(text, pos, kind) {
  let best = null;
  let gap = Infinity;
  for (const b of blocks(text, kind)) {
    const d = pos < b.from ? b.from - pos : pos > b.to ? pos - b.to : 0;
    if (d < gap) [best, gap] = [b, d];
    if (!d) break;
  }
  return best;
}

let segmenter;
function rawSentences(text) {
  segmenter ??= typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("en", { granularity: "sentence" }) : null;
  if (segmenter) return Array.from(segmenter.segment(text), (s) => s.segment);
  return text.match(/[^.!?\n]*(?:[.!?]+["”’')\]]*|\n+|$)\s*/g)?.filter(Boolean) ?? [];
}

const CODE = /```[\s\S]*?```|`[^`\n]+`/g;
const TARGET = /(?<=\])\((?:[^()\s]|\([^()\s]*\))*(?:[ \t]+"[^"\n]*")?\)/g;

/** The same text at the same length, with code and link addresses blanked out. */
export const wordsOnly = (text, put = " ") => text.replace(CODE, (m) => put.repeat(m.length)).replace(TARGET, (m) => put.repeat(m.length));

/**
 * A copy for finding where sentences end. Marks that close after a full stop,
 * like the stars in **this.** or a footnote, are moved in front of it.
 */
const forEnds = (text) =>
  wordsOnly(text, "x").replace(/([.!?…]+["”’')\]]*)((?:\[\^[^\]\s]+\]|[*_]{1,3})+)(?=\s|$)/g, (_, stop, marks) => "x".repeat(marks.length) + stop);

/** Sentences with offsets. Spaces between them belong to neither. */
export function sentences(text, base = 0) {
  const out = [];
  let at = 0;
  let open = "";
  let openAt = 0;
  const push = (raw, from) => {
    const lead = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (body) out.push({ from: base + from + lead, to: base + from + lead + body.length, text: body });
  };
  const parts = [];
  let cut = 0;
  for (const s of rawSentences(forEnds(text))) parts.push(text.slice(cut, (cut += s.length)));
  parts.forEach((part, i) => {
    if (!open) openAt = at;
    open += part;
    at += part.length;
    const next = parts[i + 1];
    const goesOn = next !== undefined && !/\n\s*$/.test(open) &&
      (TITLES.test(open) ||
        (NUMBERED.test(open) && /^\s*\d/.test(next)) ||
        (ABBR.test(open) && /^\s*[\p{Ll}\d(]/u.test(next)) ||
        (/["”’'»」*_]\s*$/.test(open) && /^\s*\p{Ll}/u.test(next)));
    if (!goesOn) {
      push(open, openAt);
      open = "";
    }
  });
  if (open) push(open, openAt);
  return out;
}

const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:['’.-][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*/gu;

export function countWords(text) {
  return (text.includes("](") ? text.replace(TARGET, " ") : text).match(WORD)?.length ?? 0;
}

export function wordsOf(text) {
  return text.match(WORD) ?? [];
}

/** A short fingerprint, for noticing that text has changed. Not for security. */
export function hash(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Pull a range in so that it neither starts nor ends on white space. */
export function tighten(text, from, to) {
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  return { from, to };
}

export function bytes(text) {
  return new TextEncoder().encode(text).length;
}

// ---- finding a quote -------------------------------------------------------

const SAME = { '"': "'", "“": "'", "”": "'", "„": "'", "«": "'", "»": "'", "‘": "'", "’": "'", "`": "", "*": "", "_": "", "\\": "", "–": "-", "—": "-", "‑": "-", "…": "..." };

function squash(text) {
  let out = "";
  const at = [];
  let gap = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      gap = out.length > 0;
      continue;
    }
    const put = ch in SAME ? SAME[ch] : ch;
    // Two hyphens typed for a dash count as one.
    if (!put || (put === "-" && !gap && out.endsWith("-"))) continue;
    if (gap) {
      out += " ";
      at.push(i - 1);
      gap = false;
    }
    for (const c of put) {
      out += c;
      at.push(i);
    }
  }
  return { out, at };
}

const seen = new Map();
function squashed(text) {
  let s = seen.get(text);
  if (!s) {
    s = squash(text);
    seen.set(text, s);
    if (seen.size > 40) seen.delete(seen.keys().next().value);
  }
  return s;
}

function nearest(text, part, near) {
  let best = -1;
  for (let i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + 1)) {
    if (best < 0 || Math.abs(i - near) < Math.abs(best - near)) best = i;
    if (i > near && best >= 0 && i - near > Math.abs(best - near)) break;
  }
  return best;
}

/**
 * Where a quote sits in a text, or null. Curly quotes, dashes, spacing and
 * Markdown marks may differ, because people and models both retype them. The
 * words may not.
 */
export function findQuote(text, quote, near = 0) {
  const want = quote.trim();
  if (!want) return null;
  const direct = nearest(text, want, near);
  if (direct >= 0) return { from: direct, to: direct + want.length, exact: true };

  const hay = squashed(text);
  const pieces = squash(want.replace(/\[\s*(?:\.{3}|…)\s*\]/g, "...")).out
    .replace(/^'+|'+$/g, "")
    .split(/\s*\.{3}\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length > 1);
  if (!pieces.length || pieces.join(" ").length < 6) return null;
  const nearSquashed = near ? Math.max(0, hay.at.findIndex((i) => i >= near)) : 0;
  const first = nearest(hay.out, pieces[0], nearSquashed);
  if (first < 0) return null;
  let end = first + pieces[0].length;
  for (const piece of pieces.slice(1)) {
    const i = hay.out.indexOf(piece, end);
    if (i < 0 || i - first > 1500) return null;
    end = i + piece.length;
  }
  return { from: hay.at[first], to: hay.at[end - 1] + 1, exact: false };
}

/** Text without markup, for comparing sentences and reading aloud. */
export function plain(text) {
  return squash(
    text
      .replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, "$1")
      .replace(/^ {0,3}#{1,6}[ \t]+/gm, "")
      .replace(/^ {0,3}(?:[-*+•]|\d{1,3}[.)]|>)[ \t]+/gm, "")
  ).out;
}
