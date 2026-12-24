// The writer's rules. Some can be checked by code, exactly and for free. The
// rest go to Claude as guidance with every request.

import { countWords, sentences, blocks, wordsOnly } from "./text.js";

const NOT = String.raw`(?:no|never|avoid|without|ban|don['’]?t(?: use| say| write)?|do not(?: use| say| write)?|stop using|skip)`;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SIGNS = [
  [/\bem[ -]?dash(?:es)?\b/i, /—/g, "em dash"],
  [/\bexclamation (?:marks?|points?)\b/i, /!/g, "exclamation mark"],
  [/\bsemi-?colons?\b/i, /;/g, "semicolon"],
  [/\bemojis?\b/i, /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/gu, "emoji"],
  [/\bellips(?:is|es)\b/i, /…|\.{3}/g, "ellipsis"],
];

// "Never start with", "don't cut", "no more than one": a limit or a
// protection, not a ban. Claude is told about those; code doesn't judge them.
const DOING = /^\s*(?:start|begin|end|open|clos|finish|follow|remov|cut|drop|delet|chang|touch|worry|los|replac|edit|fix|correct|put|surround|spac|mind|add)[a-z]*\b/i;
const LIMITED = /\b(?:more than|unless|except|around|(?:once|twice|times) (?:a|an|per|in)|(?:in|inside|outside) (?:dialogue|speech|narration|titles?|headings?)|at the (?:start|end|beginning))\b/i;

/** What code can check in a rule, read from the writer's own words. Null if it needs judgement. */
export function readCheck(text) {
  const find = [];
  const what = [];
  for (const part of text.split(/(?<=[.!?;])\s+/)) {
    const ban = new RegExp(`(?:^|[\\s(])${NOT}\\b`, "i").exec(part);
    if (!ban) continue;
    if (LIMITED.test(part) || DOING.test(part.slice(ban.index + ban[0].length))) continue;
    const rest = part.slice(ban.index);
    for (const [name, re, label] of SIGNS) {
      if (name.test(rest)) {
        find.push(re);
        what.push(label);
      }
    }
    // Words in quotes after "no" or "never" are banned; before it, they're examples.
    if (/\b(?:instead|rather than)\b/i.test(part)) continue;
    for (const m of rest.matchAll(/["“]([^"“”]{2,60})["”]/g)) {
      const words = m[1].trim().replace(/[,.;]$/, "");
      if (!/[\p{L}\p{N}]/u.test(words)) continue;
      find.push(new RegExp(`(?<![\\p{L}\\p{N}])${esc(words).replace(/['’]/g, "['’]")}(?![\\p{L}\\p{N}])`, "giu"));
      what.push(`“${words}”`);
    }
  }
  const limit = readLimit(text);
  return find.length ? { type: "absent", find, what, ...(limit && { also: limit }) } : limit;
}

function readLimit(text) {
  const most = /\b(?:at most|no more than|under|up to|max(?:imum)?(?: of)?|fewer than|less than|shorter than)\s+(\d{1,5})\s+(words|sentences)\b(?:[^.]*?\b(?:per|a|an|each|every|in a|in each)\s+(sentence|paragraph))?/i.exec(text);
  if (most) {
    const unit = most[3]?.toLowerCase();
    const lead = text.slice(0, most.index);
    if (most[2].toLowerCase() === "words" && (unit === "sentence" || (!unit && /\bsentences?\b/i.test(lead)))) return { type: "most", n: +most[1], of: "words", per: "sentence" };
    if (unit === "paragraph" || /\bparagraphs?\b/i.test(lead)) return { type: "most", n: +most[1], of: most[2].toLowerCase(), per: "paragraph" };
  }
  return null;
}

/** Each place a text breaks a checkable rule. */
export function breaks(text, check, kind = "prose") {
  if (!check) return [];
  if (check.type === "absent") {
    // Signs in an address, a picture mark or a piece of code aren't writing.
    const read = wordsOnly(text).replace(/!(?=\[)/g, " ");
    return check.find
      .flatMap((re, i) => Array.from(read.matchAll(re), (m) => ({ from: m.index, to: m.index + m[0].length, what: check.what[i] })))
      .concat(breaks(text, check.also, kind));
  }
  const units = check.per === "sentence" ? sentences(text) : blocks(text, kind);
  const count = check.of === "words" ? (u) => countWords(u.text) : (u) => sentences(u.text).length;
  return units
    .map((u) => ({ from: u.from, to: u.to, n: count(u) }))
    .filter((u) => u.n > check.n)
    .map((u) => ({ from: u.from, to: u.to, what: `${u.n} ${check.of} in one ${check.per}` }));
}

/** Rules a new passage breaks that the old one didn't break as often. */
export function newBreaks(before, after, rules, kind) {
  const out = [];
  for (const rule of rules) {
    const check = readCheck(rule.text);
    if (!check) continue;
    const now = breaks(after, check, kind);
    const was = breaks(before, check, kind).length;
    if (now.length > was) out.push({ rule, count: now.length - was, hits: now });
  }
  return out;
}

/** Where a rule applies. `where` is "all", a kind, or "project:<id>" / "doc:<id>". */
export function applies(rule, doc) {
  if (rule.on === false) return false;
  const where = rule.where || "all";
  return where === "all" || where === doc.kind || where === `project:${doc.projectId}` || where === `doc:${doc.id}`;
}

/** The rules for a piece, most particular first, then in the writer's order. */
export function rulesFor(rules, doc) {
  const near = (r) => (r.where?.startsWith("doc:") ? 0 : r.where?.startsWith("project:") ? 1 : 2);
  return rules.filter((r) => applies(r, doc)).sort((a, b) => near(a) - near(b) || (a.order ?? 0) - (b.order ?? 0));
}
