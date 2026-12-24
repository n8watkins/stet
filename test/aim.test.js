import test from "node:test";
import assert from "node:assert/strict";
import { aimAgain, aimAt, aimOf, isWide, modeOf, spotAt } from "../app/js/app/aim.js";

const TEXT = `# First

One cat sat. Two cats ran! Did three?

A second paragraph here.

# Second

The last one.`;
const doc = { id: "d", kind: "post", text: TEXT };
const draft = { mode: "change", scope: null, ask: "", keep: "", touch: "light", inline: false, length: "para", at: null };
const at = (words, by = 1) => ({ from: TEXT.indexOf(words) + by, to: TEXT.indexOf(words) + by });
const said = (aim, d = doc) => d.text.slice(aim.from, aim.to);

test("a cursor means its paragraph, and a selection means itself without loose spaces", () => {
  assert.equal(said(aimAt(doc, at("cats ran"))), "One cat sat. Two cats ran! Did three?");
  const from = TEXT.indexOf(" Two cats");
  const aim = aimAt(doc, { from, to: from + " Two cats ran! ".length });
  assert.deepEqual([aim.scope, said(aim)], ["selection", "Two cats ran!"]);
});

test("a sentence, a section and the whole piece can be asked for by name", () => {
  assert.equal(said(aimAt(doc, at("cats ran"), "sentence")), "Two cats ran!");
  assert.equal(said(aimAt(doc, at("cats ran"), "section")), "# First\n\nOne cat sat. Two cats ran! Did three?\n\nA second paragraph here.");
  assert.equal(said(aimAt(doc, at("cats ran"), "piece")), TEXT);
  assert.ok(isWide("piece") && isWide("story") && !isWide("section"));
});

test("a selection over parts of two paragraphs, asked for as paragraphs, takes both whole", () => {
  const sel = { from: TEXT.indexOf("Did three"), to: TEXT.indexOf("second para") };
  assert.equal(said(aimAt(doc, sel, "paragraph")), "One cat sat. Two cats ran! Did three?\n\nA second paragraph here.");
});

test("asking for a selection when nothing is selected falls back to the paragraph", () => {
  assert.equal(aimAt(doc, at("cats ran"), "selection").scope, "paragraph");
  assert.equal(aimAt({ ...doc, text: "" }, { from: 0, to: 0 }).to, 0);
});

test("new text goes after the paragraph, or right at the cursor", () => {
  const cursor = at("cats ran");
  assert.equal(spotAt(doc, cursor, false).from, TEXT.indexOf("Did three?") + "Did three?".length);
  assert.equal(spotAt(doc, cursor, true).from, cursor.to);
  assert.equal(modeOf({ ...doc, text: "  " }, draft), "write");
});

test("once something is typed, moving the cursor no longer moves the request", () => {
  const pinned = { ...draft, ask: "Cut it", at: { scope: "paragraph", ...at("cats ran") } };
  assert.equal(said(aimOf(doc, pinned, at("last one"))), "One cat sat. Two cats ran! Did three?");
  assert.equal(said(aimOf(doc, draft, at("last one"))), "The last one.");
});

test("a pinned paragraph that has grown is still the whole paragraph", () => {
  const text = TEXT.replace("Did three?", "Did three? Four did.");
  const pinned = { ...draft, ask: "Cut it", at: { scope: "paragraph", from: TEXT.indexOf("One cat"), to: TEXT.indexOf("Did three?") + 10 } };
  assert.equal(said(aimOf({ ...doc, text }, pinned), { text }), "One cat sat. Two cats ran! Did three? Four did.");
});

test("a request that's half written can be pointed somewhere else", () => {
  const pinned = { ...draft, ask: "Cut it", at: { scope: "sentence", from: TEXT.indexOf("Two cats"), to: TEXT.indexOf(" Did three") } };
  const tapped = aimAgain(doc, pinned, at("last one"));
  assert.deepEqual([tapped.ask, tapped.at.scope, said(aimOf(doc, tapped, at("One cat")))], ["Cut it", "sentence", "The last one."]);

  const words = { from: TEXT.indexOf("second"), to: TEXT.indexOf("second") + 6 };
  assert.equal(said(aimOf(doc, aimAgain(doc, tapped, words), at("One cat"))), "second");
  // A tap after a selection goes back to the paragraph it lands in.
  const again = aimAgain(doc, aimAgain(doc, tapped, words), at("cats ran"));
  assert.deepEqual([again.at.scope, said(again.at)], ["paragraph", "One cat sat. Two cats ran! Did three?"]);
  // Tapping about while asking about the whole piece leaves it at the whole piece.
  const wide = { ...draft, ask: "They closed", at: { scope: "piece", from: 0, to: TEXT.length } };
  assert.equal(aimAgain(doc, wide, at("cats ran")), wide);
});

test("in writing, a tap moves the place the new text goes", () => {
  const writing = { ...draft, mode: "write", ask: "A line", at: { scope: "after", ...spotAt(doc, at("cats ran"), false) } };
  const moved = aimAgain(doc, writing, at("last one"));
  assert.deepEqual([moved.at.scope, moved.at.from], ["after", TEXT.length]);
});
