import test from "node:test";
import assert from "node:assert/strict";
import { breaks, newBreaks, readCheck, rulesFor } from "../app/js/engine/rules.js";
import { remarks } from "../app/js/engine/voice.js";

const hits = (rule, text) => breaks(text, readCheck(rule)).map((h) => h.what);

test("rules code can check, read from plain words", () => {
  assert.deepEqual(hits("No em dashes.", "One — two — three - four"), ["em dash", "em dash"]);
  assert.deepEqual(hits("Never use exclamation points", "Yes! No."), ["exclamation mark"]);
  assert.deepEqual(hits("Don't use emoji", "ok 👍"), ["emoji"]);
  assert.deepEqual(hits(`No hype ("revolutionary", "game-changing")`, "A Revolutionary, game-changing revolution."), ["“revolutionary”", "“game-changing”"]);
  assert.deepEqual(hits("No em dashes, no exclamation marks", "Oh — no!"), ["em dash", "exclamation mark"]);
  assert.deepEqual(hits("Avoid “it’s not X”", "It's not X, it is Y"), ["“it’s not X”"]);
});

test("length rules", () => {
  assert.deepEqual(hits("Keep sentences under 5 words", "One two three. One two three four five six."), ["6 words in one sentence"]);
  assert.deepEqual(hits("No more than 2 sentences per paragraph", "A b. C d.\n\nA b. C d. E f."), ["3 sentences in one paragraph"]);
});

test("rules that need judgement are left to Claude", () => {
  for (const r of ["Lead with the point.", "Write “I think” when it’s an opinion", "No corporate voice", "Use “said” instead of “exclaimed”, never the other way", "Sound like a builder", "Say opinions plainly (“I think”, “I doubt”). No cute disclaimers."]) {
    assert.equal(readCheck(r), null, r);
  }
});

test("only what a change added counts against it", () => {
  const rules = [{ id: "a", text: "No em dashes" }];
  assert.equal(newBreaks("a — b", "a — c", rules).length, 0);
  assert.equal(newBreaks("a - b", "a — c — d", rules)[0].count, 2);
});

test("which rules reach a piece, and in what order", () => {
  const doc = { id: "d1", kind: "post", projectId: "p1" };
  const rules = [
    { id: 1, text: "", where: "all", order: 2 },
    { id: 2, text: "", where: "script", order: 0 },
    { id: 3, text: "", where: "doc:d1", order: 9 },
    { id: 4, text: "", where: "project:p1", order: 1 },
    { id: 5, text: "", where: "all", order: 1, on: false },
    { id: 6, text: "", where: "post", order: 1 },
  ];
  assert.deepEqual(rulesFor(rules, doc).map((r) => r.id), [3, 4, 6, 1]);
});

test("remarks: lost care, new certainty, new and lost numbers", () => {
  const r = remarks("Some teams may save about 20% this way, I think.", "Teams always save 35% this way.");
  assert.deepEqual(r.map((x) => x.kind), ["number", "number", "sure"]);
  assert.match(r[0].text, /35%/);
  assert.match(r[1].text, /20%/);
  assert.match(r[2].text, /lost .*“may”.*gained “always”/);
});

test("remarks: a number from the instruction is not new", () => {
  assert.deepEqual(remarks("It took a while.", "It took 3 days.", "say it took 3 days"), []);
  assert.deepEqual(remarks("It took 1,200 hours.", "It took 1200 hours."), []);
});

test("remarks: quiet when a change is clean", () => {
  assert.deepEqual(remarks("The door was red and old.", "The door was blue and old."), []);
});

test("remarks: contractions and length", () => {
  const before = "I don't know if it's right, but we're trying it and that's enough for now, because nobody else in the room has a better idea than this one.";
  const after = "I do not know if it is right, but we are trying it.";
  assert.deepEqual(remarks(before, after).map((x) => x.kind), ["voice", "length"]);
});
