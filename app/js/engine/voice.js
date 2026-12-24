// Small things a rewrite tends to lose. Code notices them, so the writer
// doesn't have to spot a missing "often" by eye.

import { countWords } from "./text.js";

const words = (list) => new RegExp(`(?<![\\p{L}'’])(?:${list})(?![\\p{L}'’])`, "giu");
const CARE = words("may|might|could|often|sometimes|usually|generally|mostly|probably|perhaps|maybe|likely|seems?|appears?|tends? to|some|many|most|about|around|roughly|almost|nearly|I think|I believe|I doubt|I suspect|I guess|in my experience|as far as I know|for me");
const SURE = words("always|never|every|everyone|nobody|all|must|clearly|certainly|definitely|undoubtedly|obviously|proven|proves|guarantees?|guaranteed|inevitably|without (?:a )?doubt");
const SHORT = /(?<![\p{L}])(?:I['’](?:m|ve|d|ll)|\p{L}+n['’]t|(?:it|that|there|what|who|he|she|you|we|they|let)['’](?:s|re|ve|ll|d))(?![\p{L}])/giu;
const NUMBER = /(?<![\p{L}\d])[$€£¥]?\d[\d,]*(?:\.\d+)?(?:\s?%|(?:st|nd|rd|th|x|k|m|bn)\b)?/giu;
const LINK = /https?:\/\/[^\s)>\]]+/g;

const tally = (text, re) => {
  const out = new Map();
  for (const m of text.matchAll(re)) {
    const key = m[0].toLowerCase().replace(/’/g, "'").replace(/,(?=\d{3})/g, "").replace(/\s+/g, " ");
    const had = out.get(key);
    if (had) had.n++;
    else out.set(key, { n: 1, as: m[0] });
  }
  return out;
};
const minus = (a, b) => [...a].filter(([k, v]) => v.n > (b.get(k)?.n ?? 0)).map(([, v]) => v.as);
const list = (items, n = 3) => items.slice(0, n).map((w) => `“${w}”`).join(", ") + (items.length > n ? ` and ${items.length - n} more` : "");

/**
 * Plain remarks on what else a change did. `source` is everything Claude was
 * shown, so a number that came from the instruction isn't called new.
 */
export function remarks(before, after, source = "") {
  const out = [];
  const say = (kind, text) => out.push({ kind, text });
  const known = tally(`${source}\n${before}`, NUMBER);
  const added = [...tally(after, NUMBER)].filter(([k]) => !known.has(k)).map(([, v]) => v.as);
  if (added.length) say("number", `New number: ${list(added)}. It wasn’t in anything Claude was shown.`);
  const lostNumbers = minus(tally(before, NUMBER), tally(after, NUMBER));
  if (before.trim() && lostNumbers.length) say("number", `Gone: ${list(lostNumbers)}.`);

  const links = [...tally(after, LINK)].filter(([k]) => !tally(`${source}\n${before}`, LINK).has(k)).map(([, v]) => v.as);
  if (links.length) say("link", `New link: ${links[0]}. Check that it’s real.`);
  if (!before.trim()) return out;

  const care = minus(tally(before, CARE), tally(after, CARE));
  const sure = minus(tally(after, SURE), tally(before, SURE));
  if (care.length || sure.length) {
    const parts = [];
    if (care.length) parts.push(`lost ${list(care)}`);
    if (sure.length) parts.push(`gained ${list(sure)}`);
    say("sure", `It ${parts.join(" and ")}, so it may sound surer than you meant.`);
  }
  const short = (t) => [...t.matchAll(SHORT)].length;
  if (short(before) >= 2 && short(after) <= short(before) / 3) say("voice", "It dropped your contractions.");
  const a = countWords(before);
  const b = countWords(after);
  if (a >= 25 && b > a * 1.4) say("length", `It’s ${b - a} words longer.`);
  if (a >= 25 && b < a * 0.6) say("length", `It’s ${a - b} words shorter.`);
  return out;
}
