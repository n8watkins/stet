import test from "node:test";
import assert from "node:assert/strict";
import { applyEdit, locate, mapPos, mapRange, smallestChange, standing, anchorAt, fitIn } from "../app/js/engine/splice.js";

const TEXT = "One stays.\n\nTwo changes here.\n\nThree stays.\n\nTwo is a common word.";
const at = (part, from = TEXT.indexOf(part)) => ({ from, to: from + part.length, before: part });

test("only the passage changes; everything around it is byte for byte the same", () => {
  const e = { ...at("changes"), after: "moves" };
  const r = applyEdit(TEXT, e);
  assert.equal(r.ok, true);
  assert.equal(r.text, TEXT.replace("changes", "moves"));
  assert.equal(r.stands, 3);
  assert.equal(r.touched, 1);
});

test("a passage that moved is followed, if there is only one of it", () => {
  const moved = "New first line.\n\n" + TEXT;
  const r = applyEdit(moved, { ...at("Two changes here."), anchor: "One stays.\n\n", after: "Two moves." });
  assert.equal(r.ok, true);
  assert.ok(r.text.startsWith("New first line.\n\nOne stays.\n\nTwo moves.\n\nThree"));
  // The same short words after something else may be other words.
  assert.equal(locate("One went.\n\nTwo changes here.", { ...at("Two changes here."), anchor: "One stays.\n\n" }), null);
});

test("a passage that changed since is refused", () => {
  const changed = TEXT.replace("Two changes here.", "Two changed there.");
  const r = applyEdit(changed, { ...at("Two changes here."), after: "x" });
  assert.deepEqual(r, { ok: false, why: "moved" });
});

test("a passage that moved and now has a twin is refused, not guessed", () => {
  const twin = "x\n\nOne stays.\n\nOne stays.";
  assert.equal(locate(twin, { from: 0, to: 10, before: "One stays." }), null);
});

test("offsets that make no sense are refused", () => {
  for (const [from, to] of [[NaN, NaN], [-1, 3], [4, 2], [0, 9999], [undefined, undefined]]) {
    assert.equal(applyEdit(TEXT, { from, to, before: "", after: "x" }).ok, false);
  }
  assert.equal(applyEdit("", { from: 0, to: 0, before: "", after: "First words." }).text, "First words.");
});

test("locks: words inside must come back as they were", () => {
  const lock = { from: TEXT.indexOf("Two changes"), to: TEXT.indexOf("Two changes") + 11 };
  const whole = at("Two changes here.");
  assert.equal(applyEdit(TEXT, { ...whole, after: "Now Two changes there." }, { locks: [lock] }).ok, true);
  const bad = applyEdit(TEXT, { ...whole, after: "Two moves there." }, { locks: [lock] });
  assert.equal(bad.why, "locked");
  assert.equal(bad.lock, lock);
});

test("locks: a lock over the edge of the passage pins that edge", () => {
  const lock = { from: 0, to: 14 };
  const passage = at("Two changes here.");
  assert.equal(applyEdit(TEXT, { ...passage, after: "Two gone." }, { locks: [lock] }).ok, true);
  assert.equal(applyEdit(TEXT, { ...passage, after: "A Two." }, { locks: [lock] }).ok, false);
});

test("locks: nothing can be put inside one, and beside one is fine", () => {
  const lock = { from: 0, to: 10 };
  assert.equal(applyEdit(TEXT, { from: 5, to: 5, before: "", after: "x" }, { locks: [lock] }).ok, false);
  assert.equal(applyEdit(TEXT, { from: 10, to: 10, before: "", after: "x" }, { locks: [lock] }).ok, true);
});

test("locks: two locked lines must both survive, in order", () => {
  const s = "A b C d";
  const locks = [{ from: 0, to: 1 }, { from: 4, to: 5 }];
  const whole = { from: 0, to: 7, before: s };
  assert.equal(applyEdit(s, { ...whole, after: "A x C y" }, { locks }).ok, true);
  assert.equal(applyEdit(s, { ...whole, after: "C x A y" }, { locks }).ok, false);
});

test("putting in new text touches nothing that was there", () => {
  const spot = TEXT.indexOf("\n\nThree");
  assert.deepEqual(standing(TEXT, spot, spot), { stands: 4, touched: 0 });
});

test("offsets follow typing before, inside, after and at the edges", () => {
  const r = { from: 10, to: 20 };
  assert.deepEqual(mapRange(r, [{ from: 2, to: 2, insert: "abc" }]), { from: 13, to: 23 });
  assert.deepEqual(mapRange(r, [{ from: 12, to: 14, insert: "x" }]), { from: 10, to: 19 });
  assert.deepEqual(mapRange(r, [{ from: 25, to: 26, insert: "zzz" }]), { from: 10, to: 20 });
  assert.deepEqual(mapRange(r, [{ from: 10, to: 10, insert: "ab" }]), { from: 12, to: 22 });
  assert.deepEqual(mapRange(r, [{ from: 20, to: 20, insert: "ab" }]), { from: 10, to: 20 });
  assert.deepEqual(mapRange(r, [{ from: 5, to: 25, insert: "" }]), { from: 5, to: 5 });
  assert.equal(mapPos(4, [{ from: 0, to: 2, insert: "" }, { from: 3, to: 3, insert: "xx" }]), 4);
});

test("a range replaced exactly follows its replacement or closes, never spills", () => {
  const got = mapRange({ from: 3, to: 6 }, [{ from: 3, to: 6, insert: "abcdef" }]);
  assert.ok(got.from >= 3 && got.to <= 9 && got.from <= got.to);
});

test("the smallest change between two texts", () => {
  assert.equal(smallestChange("abc", "abc"), null);
  assert.deepEqual(smallestChange("aaa", "aa"), { from: 2, to: 3, insert: "" });
  for (const [a, b] of [["one two", "one 2 two"], ["", "x"], ["xx", ""], ["abab", "ab"]]) {
    const c = smallestChange(a, b);
    assert.equal(a.slice(0, c.from) + c.insert + a.slice(c.to), b);
  }
});

test("a thousand random edits: the rest never moves", () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  let text = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} says ${"word ".repeat(1 + rnd(9))}and stops.`).join("\n\n");
  for (let i = 0; i < 1000; i++) {
    const from = rnd(text.length + 1);
    const to = Math.min(text.length, from + rnd(60));
    const after = "z".repeat(rnd(64));
    const r = applyEdit(text, { from, to, before: text.slice(from, to), after });
    assert.equal(r.ok, true);
    assert.equal(r.text.slice(0, from), text.slice(0, from));
    assert.equal(r.text.slice(from + after.length), text.slice(to));
    text = r.text;
  }
});

test("locate: a spot with no words of its own is found by the words before it", () => {
  const text = "One.\n\nTwo.\n\nThree.";
  const pos = text.indexOf("\n\nThree");
  const edit = { from: pos, to: pos, before: "", anchor: anchorAt(text, pos) };
  assert.deepEqual(locate(text, edit), { from: pos, to: pos });
  assert.deepEqual(locate("Zero.\n\n" + text, { ...edit, anchor: "Two." }), { from: pos + 7, to: pos + 7 });
  assert.equal(locate("Two. Two.", { ...edit, anchor: "Two." }), null);
});

test("new text is padded to stand as its own paragraph, or to read on in a line", () => {
  assert.equal(fitIn("One.\n\nTwo.", 4, "New."), "\n\nNew.");
  assert.equal(fitIn("One.\n\nTwo.", 6, "New."), "New.\n\n");
  assert.equal(fitIn("One.\n\nTwo.", 5, "New."), "\nNew.\n");
  assert.equal(fitIn("", 0, "New."), "New.");
  assert.equal(fitIn("One two.", 3, "and a half", true), " and a half");
  assert.equal(fitIn("One two.", 4, "and a half", true), "and a half ");
  assert.equal(fitIn("One two.", 7, ", three", true), ", three");
});

test("locate: words that stand twice are told apart by what led up to them", () => {
  const text = "He nodded. Yes.\n\nShe waited. Yes.";
  const from = text.lastIndexOf("Yes.");
  const edit = { from, to: from + 4, before: "Yes.", anchor: "She waited. " };
  assert.deepEqual(locate("New start.\n\n" + text, edit), { from: from + 12, to: from + 16 });
  assert.equal(locate("New start.\n\n" + text, { ...edit, anchor: "" }), null);
});
