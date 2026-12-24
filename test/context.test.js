import test from "node:test";
import assert from "node:assert/strict";
import { around, gather, mentions, weigh } from "../app/js/engine/context.js";

const TEXT = `## The yard

Rain fell on the yard all day. The gate stayed shut.

Oda kept the key in the blue tin.

Nobody called before dark.

## The road

Vale walked back along the road and thought about supper, and about the letter, and about how long it had been since anyone said his name out loud in that house.

He did not hurry.

## The house

${"The house had its own weather, and nobody in it said so. ".repeat(12).trim()}

${"Upstairs a tap ran for no reason that anyone could find. ".repeat(12).trim()}`;

const doc = { id: "d1", projectId: "p1", kind: "prose", title: "The tin", text: TEXT };
const passage = "Oda kept the key in the blue tin.";
const from = TEXT.indexOf(passage);
const to = from + passage.length;
const world = {
  docs: [doc],
  story: true,
  rules: [
    { id: "r1", text: "No em dashes", where: "all" },
    { id: "r2", text: "Scene headings in capitals", where: "script" },
  ],
  entries: [
    { id: "e1", projectId: "p1", name: "Oda", also: ["Grandmother"], facts: [{ text: "Is 71" }] },
    { id: "e2", projectId: "p1", name: "Vale", facts: [{ text: "Is her son" }] },
    { id: "e3", projectId: "p1", name: "The tin", send: "always", facts: [{ text: "Blue, dented on one side" }] },
    { id: "e4", projectId: "p2", name: "Oda", facts: [{ text: "Someone else" }] },
    { id: "e5", projectId: "p1", name: "Will", facts: [{ text: "The neighbour" }] },
  ],
};
const get = (items, id) => items.find((i) => i.id === id);

test("the passage is always sent, with its neighbours and the reason for each item", () => {
  const items = gather({ doc, from, to, ask: "make it colder" }, world);
  assert.equal(get(items, "passage").text, passage);
  assert.equal(get(items, "passage").on, true);
  assert.ok(get(items, "before").text.includes("Rain fell"));
  assert.ok(get(items, "after").text.startsWith("Nobody called"));
  assert.ok(items.every((i) => i.why && i.label));
});

test("people come along when they're named, and stay behind when they're not", () => {
  const items = gather({ doc, from, to, ask: "" }, world);
  assert.equal(get(items, "entry:e1").on, true);
  assert.equal(get(items, "entry:e1").why, "“Oda” is in the passage");
  assert.equal(get(items, "entry:e3").on, true);
  assert.equal(get(items, "entry:e4"), undefined);
  assert.equal(get(items, "entry:e5").on, false);
});

test("naming someone in the instruction brings them in", () => {
  const items = gather({ doc, from, to, ask: "Have Vale find it" }, world);
  assert.equal(get(items, "entry:e2").on, true);
});

test("names match as names: capitals matter, script cues count, parts of words don't", () => {
  assert.equal(mentions("he will go", { name: "Will" }), "");
  assert.equal(mentions("WILL\nNo.", { name: "Will" }), "Will");
  assert.equal(mentions("Willow’s", { name: "Will" }), "");
  assert.equal(mentions("Will’s hat", { name: "Will" }), "Will");
  assert.equal(mentions("ask Grandmother", world.entries[0]), "Grandmother");
});

test("only rules for this kind of piece are listed", () => {
  const items = gather({ doc, from, to }, world);
  assert.deepEqual(items.filter((i) => i.group === "rules").map((i) => i.id), ["rule:r1"]);
});

test("the writer's own choices win over the defaults, except for the passage", () => {
  const items = gather({ doc, from, to, use: { "entry:e1": false, "entry:e5": true, whole: true, passage: false } }, world);
  assert.equal(get(items, "entry:e1").on, false);
  assert.equal(get(items, "entry:e5").on, true);
  assert.equal(get(items, "whole").on, true);
  assert.equal(get(items, "passage").on, true);
});

test("the whole piece is offered but not sent", () => {
  const items = gather({ doc, from, to }, world);
  assert.equal(get(items, "whole").on, false);
  const w = weigh(items);
  assert.equal(w.passage, 8);
  assert.ok(w.total < 120);
});

test("a passage inside a paragraph sees the rest of its own paragraph", () => {
  const word = TEXT.indexOf("supper");
  const n = around(TEXT, word, word + 6, "prose");
  assert.ok(n.before.endsWith("thought about"), n.before);
  assert.ok(n.after.startsWith(", and about the letter"), n.after);
});

test("a spot between paragraphs has neighbours on both sides", () => {
  const spot = TEXT.indexOf("\n\nNobody");
  const n = around(TEXT, spot, spot, "prose");
  assert.ok(n.before.endsWith("in the blue tin."), n.before);
  assert.ok(n.after.startsWith("Nobody called"), n.after);
});

test("an empty text is fine", () => {
  assert.deepEqual(around("", 0, 0, "prose"), { before: "", after: "" });
  assert.ok(Array.isArray(gather({ doc: { ...doc, text: "" }, from: 0, to: 0 }, world)));
});
