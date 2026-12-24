// The shape of a piece, read from the text itself: headings in a post or
// chapter, scene headings in a script, scene breaks where there is neither.

import { blocks, countWords, hash, tighten } from "./text.js";
import { scenes } from "./fountain.js";

const HEAD = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*$/;
const BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|#)[ \t]*$/;

const strip = (s) => s.replace(/[*_`]/g, "").trim();
const opening = (text) => {
  const w = strip(text).split(/\s+/).filter(Boolean);
  if (!w.length) return "Empty";
  return w.length > 7 ? `${w.slice(0, 7).join(" ").replace(/[,;:.]$/, "")}…` : w.join(" ");
};

/** [{ i, title, level, from, to, words, hash }], covering all the text in order. */
export function sections(text, kind = "prose") {
  const marks = [];
  if (kind === "script") {
    for (const s of scenes(text)) marks.push({ from: s.from, title: s.title, level: 1 });
  } else {
    const all = blocks(text, kind);
    for (const b of all) {
      const m = HEAD.exec(b.text);
      if (m && strip(m[2])) marks.push({ from: b.from, title: strip(m[2]), level: m[1].length });
    }
    if (!marks.length) {
      for (const b of all) if (BREAK.test(b.text)) marks.push({ from: b.from, title: "", level: 1 });
    }
  }
  if (!marks.length || text.slice(0, marks[0].from).trim()) {
    marks.unshift({ from: 0, title: marks.length && marks[0].title ? "Opening" : "", level: 1 });
  }
  return marks.map((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].from : text.length;
    const { to } = tighten(text, m.from, end);
    const body = text.slice(m.from, to);
    return {
      i,
      title: m.title || opening(body.replace(BREAK_LINE, "")),
      level: m.level,
      from: m.from,
      to,
      words: countWords(body),
      hash: hash(body),
    };
  });
}
const BREAK_LINE = /^ {0,3}[*\-_# \t]+\n/;

export function sectionAt(list, pos) {
  let found = list[0] ?? null;
  for (const s of list) if (s.from <= pos) found = s;
  return found;
}

/**
 * The outline with a line on what each part says, where one has been written.
 * A line written for older text is marked `old`.
 */
export function withLines(list, lines = []) {
  const byHash = new Map(lines.map((l) => [l.hash, l]));
  const byTitle = new Map(lines.map((l) => [l.title, l]));
  return list.map((s) => {
    const exact = byHash.get(s.hash);
    const near = exact ?? byTitle.get(s.title);
    return { ...s, line: near?.line ?? "", old: Boolean(near && !exact) };
  });
}

/** How far in each section sits: the number of larger headings it is under. */
export function depths(parts) {
  const above = [];
  return parts.map((p) => {
    while (above.length && above.at(-1) >= p.level) above.pop();
    above.push(p.level);
    return above.length - 1;
  });
}
