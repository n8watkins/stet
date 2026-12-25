// Bringing writing in from other places, and handing it back out.

import { BREAK, fences, lines } from "./text.js";
import { readScript } from "./fountain.js";

const TAGS = [
  [/<\/?(?:b|strong)>/gi, "**"],
  [/<\/?(?:i|em)>/gi, "*"],
  [/<br\s*\/?>/gi, "\n"],
  [/<\/?p\s*\/?>/gi, "\n\n"],
  [/<\/?(?:u|span|div|font|sup|sub)(?:\s[^>]*)?>/gi, ""],
];

/** Clean text pasted or exported from Google Docs, Notion, Word or a chat. */
export function cleanImport(raw, kind = "prose") {
  let s = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\u00A0/g, " ").replace(/[\u200B\u2060]/g, "");
  if (kind === "script") return s.replace(/[ \t]+$/gm, (m, i) => (m === "  " && s[i - 1] === "\n" ? m : "")).trim();

  // Code is held aside while the rest is tidied.
  const held = [];
  const hold = (code) => `\u0001${held.push(code) - 1}\u0001`;
  for (const f of fences(s).reverse()) s = s.slice(0, f.from) + hold(s.slice(f.from, f.to)) + s.slice(f.to);
  s = s.replace(/`[^`\n]+`/g, (code) => `\u0002${held.push(code) - 1}\u0002`);

  // Notion wraps a page in tags; keep what is inside.
  const page = /<content>([\s\S]*?)<\/content>/.exec(s);
  if (page) s = page[1];
  s = s.replace(/^[ \t]*<quote>([\s\S]*?)<\/quote>/gm, (_, q) => q.trim().replace(/^/gm, "> "));
  for (const [tag, put] of TAGS) s = s.replace(tag, put);

  s = s
    .replace(/^\[[^\]]+\]:\s*<?data:[^\n]*$/gm, "")
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, "")
    .replace(/\\([[\](){}\-.!&+~=|#>"'$%:;,/<^@])/g, "$1")
    .replace(/[ \t]+$/gm, "");
  s = lines(s)
    .map(({ text }) => {
      // Some writers mark a scene break with one star.
      if (/^ {0,3}\*$/.test(text)) return "* * *";
      const head = /^( {0,3}#{1,6})[ \t]+(.*)$/.exec(text);
      // Marks with nothing between them go, apart from a scene break. Four stars are an empty bold.
      if (!head) return /^\s*[*_][*_\s]*$/.test(text) && (!BREAK.test(text) || /^\s*\*\*\s*\*\*$/.test(text)) ? "" : text;
      const words = head[2].replace(/\s*\{#[^}]*\}$/, "").replace(/^\*{2,3}(.*?)\*{2,3}$/, "$1").trim();
      return words ? `${head[1].trim()} ${words}` : "";
    })
    .join("\n");
  return chapters(spread(s).replace(/\n{3,}/g, "\n\n").trim()).replace(/([\u0001\u0002])(\d+)\1/g, (_, m, n) => held[+n]);
}

const CHAPTER = /^(?:chapter|part|book|act|prologue|epilogue|interlude|afterword|foreword)\b/i;

/** A line in bold that names a chapter becomes a heading, at the level the others use. */
function chapters(s) {
  const at = /^(#{1,3}) (?:chapter|part|act|prologue|epilogue)\b/im.exec(s);
  const mark = at ? at[1] : "##";
  return s.replace(/^\*\*([^*\n]{3,80})\*\*$(\n(?=[^\n]))?/gm, (line, words, tight) => (CHAPTER.test(words.trim()) ? `${mark} ${words.trim()}${tight ? "\n\n" : ""}` : line));
}

/**
 * Split a long text at its chapter headings, for one document per chapter.
 * Returns [] when there is nothing sensible to split at.
 */
export function splitChapters(text) {
  const code = fences(text);
  const heads = lines(text).flatMap((l) => {
    const m = !code.some((c) => l.from >= c.from && l.to <= c.to) && /^(#{1,3}) +(.+?)\s*#*$/.exec(l.text);
    return m ? [{ level: m[1].length, title: m[2].replace(/[*_]/g, ""), from: l.from, to: l.to }] : [];
  });
  const named = heads.filter((h) => CHAPTER.test(h.title));
  const level = named.length >= 2 ? named[0].level : Math.min(...heads.map((h) => h.level));
  const cuts = heads.filter((h) => h.level === level);
  if (cuts.length < 2) return [];
  const out = cuts.map((h, i) => ({ title: h.title, text: text.slice(h.to, cuts[i + 1]?.from ?? text.length).trim() }));
  const lead = text.slice(0, cuts[0].from).trim();
  if (lead.replace(/^#+ .*$/gm, "").trim()) out.unshift({ title: "Opening", text: lead });
  return out;
}

// A held piece of code, a row of a table or indented code: lines that stay lines.
const FIXED = /^(?:\u0001|\s*\||(?: {4}|\t)\s*(?![-*+•\d]))/;
const ITEM = /^\s*(?:[-*+•]|\d{1,3}[.)])\s/;

/** Give each paragraph its blank line, whatever the source used. */
function spread(s) {
  const all = s.split("\n");
  const full = all.filter((l) => l.trim() && !FIXED.test(l));
  if (full.length < 2) return s;
  const gaps = (s.match(/\n[ \t]*\n/g) ?? []).length;
  const long = full.filter((l) => l.length > 90).length;
  const wrapped = full.filter((l) => l.length > 50 && l.length <= 90).length;
  // Paragraphs parted by a single return: few blank lines, and lines too long to be wrapped by hand.
  const part = gaps < full.length / 6 && long >= Math.max(1, full.length / 5);
  // Lines wrapped by hand at a fixed width: join them again.
  const join = !part && gaps >= 1 && !long && wrapped > full.length * 0.6;
  if (!part && !join) return s;
  const alone = (l) => /^#/.test(l) || BREAK.test(l);
  return all.reduce((out, l, i) => {
    const was = all[i - 1];
    if (!was.trim() || !l.trim() || FIXED.test(was) || FIXED.test(l) || ITEM.test(l)) return `${out}\n${l}`;
    if (part) return `${out}\n\n${l}`;
    return alone(was) || alone(l) || (/^\s*>/.test(l) && !/^\s*>/.test(was)) ? `${out}\n${l}` : `${out} ${l.replace(/^\s*>\s?/, "")}`;
  });
}

export function guessKind(text, name = "") {
  if (/\.fountain$/i.test(name)) return "script";
  const heads = readScript(text.replace(/\r\n?/g, "\n")).filter((l) => l.type === "scene").length;
  if (heads >= 2 || (heads === 1 && text.length < 4000)) return "script";
  return /^#{1,6}\s/m.test(text) || /\]\(https?:/.test(text) ? "post" : "prose";
}

/** Whether a heading names a chapter, a part or an act. */
export const namesChapter = (title) => CHAPTER.test(title);

/** A title found in the text: a first-line heading, which then leaves the body. */
export function takeTitle(text) {
  const m = /^#[ \t]+(.+?)[ \t]*(?:\n+|$)/.exec(text);
  return m ? { title: m[1].replace(/[*_`]/g, "").trim(), text: text.slice(m[0].length) } : { title: "", text };
}

/** Plain text for places without formatting, such as X. */
export function toPlain(text) {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, words, url) => (words === url ? url : `${words} (${url})`))
    .replace(/^ {0,3}#{1,6}[ \t]+/gm, "")
    .replace(/^ {0,3}[*+][ \t]+/gm, "- ")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(^|[\s(“"‘'])([*_])(?=\S)([^*_\n]*\S)\2(?=$|[\s).,;:!?”"’'])/gm, "$1$3")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\\([*_\\`])/g, "$1");
}
