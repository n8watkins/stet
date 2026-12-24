import test from "node:test";
import assert from "node:assert/strict";
import { asChanges, compose, diff, keptSentences, strays } from "../app/js/engine/diff.js";

const all = (pieces) => new Set(pieces.filter((p) => p.same === undefined).map((p) => p.id));
const show = (pieces) => pieces.map((p) => (p.same !== undefined ? p.same : `[${p.old}|${p.new}]`)).join("");

function check(a, b) {
  const p = diff(a, b);
  assert.equal(compose(p), b, "taking every change gives the new text");
  assert.equal(compose(p, all(p)), a, "taking none gives the old text");
  for (const x of p) assert.equal(a.slice(x.at, x.at + (x.same ?? x.old).length), x.same ?? x.old);
  return p;
}

test("one word", () => {
  assert.equal(show(check("The red door is open.", "The blue door is open.")), "The [red|blue] door is open.");
});

test("nothing, everything, empty", () => {
  assert.equal(show(check("same", "same")), "same");
  assert.equal(show(check("", "new")), "[|new]");
  assert.equal(show(check("old", "")), "[old|]");
  assert.deepEqual(diff("", ""), []);
});

test("a rewritten sentence reads as one change, not confetti", () => {
  const p = check(
    "I built the tool in a weekend. It was slow. People liked it.",
    "The first version took me two evenings of a long weekend. It was slow. People liked it.",
  );
  assert.equal(p.filter((x) => x.same === undefined).length <= 2, true, show(p));
  assert.ok(show(p).endsWith("It was slow. People liked it."));
});

test("a kept sentence between two rewritten ones stays visible as kept", () => {
  const p = check(
    "Rain fell on the yard all day. She kept the key in the blue tin. Nobody called before dark.",
    "All day the yard took the rain. She kept the key in the blue tin. The phone stayed quiet until dark.",
  );
  assert.ok(p.some((x) => x.same?.includes("She kept the key in the blue tin.")), show(p));
});

test("two changed sentences next to each other stay two changes", () => {
  const p = check("The start is fine. Fix this one please.", "The start is great. Mend this one please.");
  assert.deepEqual(p.filter((x) => x.same === undefined).map((x) => [x.old, x.new]), [["fine", "great"], ["Fix", "Mend"]]);
});

test("paragraphs that did not change are not touched by one that did", () => {
  const a = "One here.\n\nTwo here.\n\nThree here.";
  const p = check(a, "One here.\n\nTwo is longer here.\n\nThree here.");
  assert.deepEqual(p.filter((x) => x.same === undefined).map((x) => [x.old, x.new.trim()]), [["", "is longer"]]);
});

test("take one change and leave another", () => {
  const p = diff("The red door and the old key.", "The blue door and the new key.");
  const [first, second] = p.filter((x) => x.same === undefined);
  assert.equal(compose(p, new Set([second.id])), "The blue door and the old key.");
  assert.equal(compose(p, new Set([first.id])), "The red door and the new key.");
});

test("Japanese splits by character", () => {
  assert.equal(show(check("彼は家に帰る。", "彼は駅に帰る。")), "彼は[家|駅]に帰る。");
});

test("random texts always rebuild both sides", () => {
  let seed = 11;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const vocab = ["a", "the", "tin", "key", "ran", "blue", ".", ",", "\n\n", " ", "—", "“", "”", "don’t"];
  for (let i = 0; i < 400; i++) {
    const make = () => Array.from({ length: rnd(40) }, () => vocab[rnd(vocab.length)]).join(rnd(2) ? " " : "");
    check(make(), make());
  }
});

test("long texts with small changes are quick", () => {
  const a = Array.from({ length: 1500 }, (_, i) => `Line ${i} has a few words in it, number ${i * 7}.`).join("\n\n");
  const b = a.replace("Line 700 has", "Line 700 had").replace("number 7000.", "number 7001.");
  const t = performance.now();
  const p = check(a, b);
  assert.equal(p.filter((x) => x.same === undefined).length, 2);
  assert.ok(performance.now() - t < 1500);
});

test("two unrelated long texts give up neatly instead of hanging", () => {
  const word = (i, s) => s + ((i * 7919) % 9973);
  const a = Array.from({ length: 6000 }, (_, i) => word(i, "a")).join(" ");
  const b = Array.from({ length: 6000 }, (_, i) => word(i, "b")).join(" ");
  const t = performance.now();
  check(a, b);
  assert.ok(performance.now() - t < 6000);
});

test("sentences kept: retyped quotes and Markdown don't count as changes", () => {
  const r = keptSentences(`He said "go". **She** went. It rained.`, `He said “go”. She went. It poured.`);
  assert.deepEqual([r.kept, r.total], [2, 3]);
  assert.equal(r.gone[0].text, "It rained.");
});

test("strays: what changed outside the passage that was asked about", () => {
  const before = "The start is fine. Fix this one please. The end is fine too.";
  const from = before.indexOf("Fix");
  const to = from + "Fix this one please.".length;
  const after = "The start is great. Fixed this one. The end is fine too.";
  const s = strays(before, after, { from, to });
  assert.deepEqual(s.map((p) => [p.old, p.new]), [["fine", "great"]]);
});

test("asChanges: small changes that add up to the new text", () => {
  const before = "The shop opened in May. It sold bread. Nobody came.";
  const after = "The shop opened in June. It sold bread and jam. Nobody came.";
  const list = asChanges(before, after, 10);
  let text = "0123456789" + before;
  for (const c of [...list].reverse()) text = text.slice(0, c.from) + c.insert + text.slice(c.to);
  assert.equal(text, "0123456789" + after);
  assert.ok(list.length > 1 && list.every((c) => c.to - c.from < 12), JSON.stringify(list));
  assert.deepEqual(asChanges("Same.", "Same."), []);
});
