// Reading Fountain, the plain-text screenplay format (fountain.io/syntax).

import { lines } from "./text.js";

const SCENE = /^(?:INT|EXT|EST|INT\.?\/EXT|EXT\.?\/INT|I\/E)[. ]/i;
const KEY = /^(?:title|credit|authors?|source|draft date|date|contact|copyright|notes|revision|format)\s*:/i;
const hasLetter = (s) => /\p{L}/u.test(s);
const shouts = (s) => hasLetter(s) && !/\p{Ll}/u.test(s);

/** Every line with its part in the script. */
export function readScript(text) {
  const all = lines(text);
  const blank = (i) => i < 0 || i >= all.length || /^[ \t]?$/.test(all[i].text);
  const out = [];
  let title = KEY.test(all[0]?.text ?? "");
  let cut = false;
  let speech = false;
  all.forEach((line, i) => {
    const raw = line.text;
    const s = raw.trim();
    const put = (type) => out.push({ ...line, type });
    if (title) {
      if (!blank(i)) return put("title");
      title = false;
    }
    if (cut || s.startsWith("/*")) {
      cut = !s.includes("*/");
      return put("cut");
    }
    if (blank(i)) {
      speech = false;
      return put("blank");
    }
    if (speech) return put(/^\(.*\)$/.test(s) ? "aside" : raw.startsWith("~") ? "lyric" : "speech");
    if (/^={3,}$/.test(s)) return put("page");
    if (/^#{1,6}\s*\S/.test(s)) return put("part");
    if (/^=[^=]/.test(s)) return put("gist");
    if (/^\[\[.*\]\]$/.test(s)) return put("note");
    if (s.startsWith("!")) return put("action");
    if (s.startsWith("~")) return put("lyric");
    if (/^>.*<$/.test(s)) return put("center");
    if (s.startsWith(">")) return put("cut-to");
    if (/^\.[^.\s]/.test(s) || (SCENE.test(s) && blank(i - 1) && blank(i + 1))) return put("scene");
    if (blank(i - 1) && blank(i + 1) && shouts(s) && /TO:$/.test(s)) return put("cut-to");
    const cue = s.replace(/\s*\^$/, "").replace(/\s*\([^)]*\)\s*$/, "");
    if (blank(i - 1) && !blank(i + 1) && (s.startsWith("@") || (shouts(cue) && !/[.!?:]$/.test(cue)))) {
      speech = true;
      return put("cue");
    }
    put("action");
  });
  return out;
}

const headingText = (s) => s.trim().replace(/^\./, "").replace(/\s*#[^#]*#\s*$/, "");

/** Scenes in order, with where each starts and stops. */
export function scenes(text) {
  const heads = readScript(text).filter((l) => l.type === "scene");
  return heads.map((h, i) => ({
    title: headingText(h.text),
    from: h.from,
    to: i + 1 < heads.length ? heads[i + 1].from : text.length,
  }));
}

/** Names of everyone who speaks, in order of appearance. */
export function speakers(text) {
  const names = new Set();
  for (const l of readScript(text)) {
    if (l.type === "cue") names.add(l.text.trim().replace(/^@/, "").replace(/\s*\^$/, "").replace(/\s*\([^)]*\)\s*$/, "").trim());
  }
  return [...names].filter(Boolean);
}
