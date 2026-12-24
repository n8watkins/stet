import test from "node:test";
import assert from "node:assert/strict";
import { blocks, blockAt, sentences, countWords, findQuote, tighten, hash, plain } from "../app/js/engine/text.js";

const POST = `# Quiet tools

Most tools shout. Mine should not.

- One thing at a time
- Say what changed

***

The end, for now.`;

test("paragraphs: headings, list items and scene breaks stand alone", () => {
  assert.deepEqual(blocks(POST).map((b) => b.text), [
    "# Quiet tools",
    "Most tools shout. Mine should not.",
    "- One thing at a time",
    "- Say what changed",
    "***",
    "The end, for now.",
  ]);
  for (const b of blocks(POST)) assert.equal(POST.slice(b.from, b.to), b.text);
});

test("paragraphs: text right under a heading is its own paragraph", () => {
  assert.deepEqual(blocks("## A\nline one\nline two").map((b) => b.text), ["## A", "line one\nline two"]);
});

test("script: a cue keeps its dialogue, and a two-space line stays inside the speech", () => {
  const s = "INT. SHED - NIGHT\n\nRain.\n\nODA\n(quiet)\nIt was here.\n  \nIt was.\n\nShe leaves.";
  assert.deepEqual(blocks(s, "script").map((b) => b.text), [
    "INT. SHED - NIGHT",
    "Rain.",
    "ODA\n(quiet)\nIt was here.\n  \nIt was.",
    "She leaves.",
  ]);
});

test("the paragraph at an offset, or the nearest", () => {
  const s = "one\n\n\n\ntwo";
  assert.equal(blockAt(s, 0).text, "one");
  assert.equal(blockAt(s, 6).text, "two");
  assert.equal(blockAt("", 0), null);
});

test("sentences survive titles, abbreviations and speech tags", () => {
  const s = `Mr. Vale met Dr. Oda at 5 p.m. on Friday. "Is it done?" she asked. It was. See e.g. the old shed.\n\nNew one.`;
  const got = sentences(s);
  assert.deepEqual(got.map((x) => x.text), [
    "Mr. Vale met Dr. Oda at 5 p.m. on Friday.",
    `"Is it done?" she asked.`,
    "It was.",
    "See e.g. the old shed.",
    "New one.",
  ]);
  for (const x of got) assert.equal(s.slice(x.from, x.to), x.text);
});

test("words", () => {
  assert.equal(countWords("It’s a well-known 3.5% rise"), 5);
  assert.equal(countWords("日本語"), 3);
  assert.equal(countWords(" \n "), 0);
});

test("a quote is found through curly quotes, dashes, spacing and Markdown", () => {
  const s = "First.\n\nHe said “go — now” and **left** the\nroom. Then “go — now” again.";
  const at = findQuote(s, `"go - now" and left the room`);
  assert.equal(s.slice(at.from, at.to), "go — now” and **left** the\nroom");
  assert.equal(at.exact, false);
  assert.equal(findQuote(s, "go - later and left"), null);
});

test("a quote with a gap needs both ends, in order and close together", () => {
  const s = "She put the key in the blue tin and then she shut the lid.";
  const at = findQuote(s, "put the key ... shut the lid");
  assert.equal(s.slice(at.from, at.to), "put the key in the blue tin and then she shut the lid");
  assert.equal(findQuote(s, "shut the lid ... put the key"), null);
});

test("a repeated quote picks the copy nearest to where it is expected", () => {
  const s = "the tin. ".repeat(6);
  assert.equal(findQuote(s, "the tin.", 30).from, 27);
});

test("a very short scrap is not evidence", () => {
  assert.equal(findQuote("a b — c", "b – c"), null);
});

test("tighten, hash, plain", () => {
  assert.deepEqual(tighten("  ab \n", 0, 6), { from: 2, to: 4 });
  assert.equal(hash("a"), hash("a"));
  assert.notEqual(hash("a"), hash("b"));
  assert.equal(plain("## A **bold** [link](https://x.test/a)"), "A bold link");
});
