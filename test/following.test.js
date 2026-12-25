// Requests, outlines and storyboards while the writing goes on around them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { locate } from "../app/js/engine/splice.js";
import { fit } from "../app/js/engine/findings.js";
import { linesOf, sections, withLines } from "../app/js/engine/outline.js";
import { cleanImport } from "../app/js/engine/markdown.js";
import { readIn } from "../app/js/app/shelf.js";
import { ROOM } from "../app/js/app/desk.js";
import { desk, doc, project, until } from "./help.js";

const T = "The bell rang.\n\nNobody came down.\n\nShe waited.";
const seed = (more = {}) => ({ "projects/p": project(), "docs/d": doc("p", T), ...more });
const edited = (words) => `<replacement>\n${words}\n</replacement>`;
const type = (app, find, put, id = "d") => {
  const { text } = app.library.doc(id);
  const from = text.indexOf(find);
  app.library.setText(id, text.replace(find, put), [{ from, to: from + find.length, insert: put }]);
};
const request = (app, words, body = {}) => {
  const d = app.library.doc("d");
  const from = d.text.indexOf(words);
  return app.desk.makeEdit(d, { from, to: from + words.length, ask: "Shorter.", ...body });
};
const now = (app, id) => app.S().edits[id];

test("the same words after something else aren't taken for the passage", () => {
  const text = "Yes.\n\nHe left.\n\nYes, maybe.";
  assert.equal(locate(text, { from: 16, to: 20, before: "Yes.", anchor: "Yes.\n\nHe left.\n\n" }), null);
});

test("Undo leaves the text alone once the changed words were rewritten, even if they stand elsewhere", async () => {
  const text = "Yes.\n\nHe left.\n\nNo.\n\nWhy.";
  const app = await desk({ seed: seed({ "docs/d": doc("p", text) }), open: "d", settle: 50 });
  const id = request(app, "No.", { status: "ready", after: "Yes." });
  assert.ok(app.desk.accept(id));
  type(app, "He left.\n\nYes.", "He left.\n\nYes, maybe.");
  const was = app.library.doc("d").text;
  assert.equal(app.desk.undo(id), false);
  assert.equal(app.library.doc("d").text, was);
});

test("new text goes after the paragraph, however much was typed on it while waiting", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: () => "<new>\nA door shut.\n</new>" });
  const at = T.indexOf("\n\nShe");
  const id = app.desk.makeEdit(app.library.doc("d"), { from: at, to: at, ask: "More.", mode: "write", length: "para", inline: false });
  const sent = app.desk.send(id);
  type(app, "came down.", "came down. The stairs were dark.");
  await sent;
  assert.ok(app.desk.accept(id));
  assert.equal(app.library.doc("d").text, "The bell rang.\n\nNobody came down. The stairs were dark.\n\nA door shut.\n\nShe waited.");
  assert.ok(app.desk.undo(id));
  assert.ok(app.desk.accept(id), "and it goes in the same way a second time");
  assert.equal(app.library.doc("d").text, "The bell rang.\n\nNobody came down. The stairs were dark.\n\nA door shut.\n\nShe waited.");
});

test("a passage edited since is asked about as it reads now", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: () => edited("Nobody at all came.") });
  const id = request(app, "Nobody came down.");
  type(app, "came down", "came down at first");
  await app.desk.send(id);
  assert.equal(now(app, id).status, "ready");
  assert.equal(now(app, id).before, "Nobody came down at first.");
  assert.ok(app.sent[0].includes("Nobody came down at first."));
  // Changed again before the answer is taken: refused, and Try again works.
  type(app, "at first", "at last");
  assert.equal(app.desk.accept(id), false);
  await app.desk.send(id);
  assert.ok(app.desk.accept(id));
  assert.equal(app.library.doc("d").text, "The bell rang.\n\nNobody at all came.\n\nShe waited.");
});

test("Edit puts the passage as it reads now back in the form, and an empty one is never sent", async () => {
  const app = await desk({ seed: seed(), open: "d" });
  const id = request(app, "Nobody came down.");
  type(app, "came down", "came up");
  app.desk.reopen(id);
  const { at } = app.S().draft;
  assert.equal(app.library.doc("d").text.slice(at.from, at.to), "Nobody came up.");
  app.store.set({ draft: { ...app.S().draft, docId: "d", at: { scope: "selection", from: 14, to: 14 } } });
  app.desk.submit({ asNote: true });
  for (const e of Object.values(app.S().edits)) assert.ok(e.before.trim(), "no change is about nothing");
});

test("Edit doesn't throw away another request that's half written", async () => {
  const app = await desk({ seed: seed(), open: "d" });
  const id = request(app, "She waited.");
  app.store.set({ draft: { ...app.S().draft, docId: "d", ask: "A long and careful request" } });
  app.desk.reopen(id);
  assert.equal(app.S().draft.ask, "Shorter.");
  assert.match(app.said.at(-1), /set aside/);
});

test("an answer comes back if the next try fails or is stopped", async () => {
  let n = 0;
  const app = await desk({ seed: seed(), open: "d", reply: () => {
    if (n++) throw { code: "upstream_error" };
    return edited("No one came.");
  } });
  const id = request(app, "Nobody came down.");
  await app.desk.send(id);
  app.desk.again(id, "warmer");
  await until(() => n === 2 && !app.S().jobs.length, "the second try");
  assert.equal(now(app, id).status, "ready");
  assert.equal(now(app, id).after, "No one came.");
  assert.match(app.said.at(-1), /still here/);
});

test("an answer doesn't open over a form that's being used", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: () => edited("No one came.") });
  const id = request(app, "Nobody came down.");
  const sent = app.desk.send(id);
  app.store.set({ aiming: true });
  await sent;
  assert.equal(app.S().showing, null);
});

test("a half-written request stays with its document while another is open", async () => {
  const app = await desk({ seed: seed({ "docs/e": doc("p", "Elsewhere entirely.") }), open: "d", reply: () => edited("No one.") });
  const from = T.indexOf("Nobody");
  app.store.set({ draft: { ...app.S().draft, docId: "d", ask: "Shorter.", at: { scope: "paragraph", from, to: from + 17 } } });
  app.shelf.open("e");
  const id = app.desk.submit({ asNote: true });
  assert.equal(now(app, id).docId, "d");
  assert.equal(now(app, id).before, "Nobody came down.");
});

test("a story in any script is cut to what one request can hold", () => {
  const docs = Array.from({ length: 5 }, (_, i) => ({ id: String(i), title: "", text: "雨が降っていた。".repeat(2500) }));
  const { read, left } = fit(docs, ROOM);
  assert.ok(read.length && left.length);
  assert.ok(new TextEncoder().encode(read.map((d) => d.text).join("")).length < 200_000);
});

test("a line of the outline follows its part when the first words change", () => {
  const text = "He came in late and sat down by the fire again.\n\n* * *\n\nMorning came and nothing at all had moved in the yard.";
  const before = sections(text, "prose");
  const lines = linesOf(withLines(before).map((p, i) => ({ ...p, line: `Line ${i}`, mine: i === 0 })));
  const after = withLines(sections(`That night ${text}`, "prose"), lines);
  assert.deepEqual(after.map((p) => [p.line, p.old, p.mine]), [["Line 0", true, true], ["Line 1", false, false]]);
  const older = lines.map(({ title, hash, line }) => ({ title, hash, line }));
  assert.equal(withLines(sections(`That night ${text}`, "prose"), older)[0].line, "Line 0", "lines saved before they had a place too");
});

test("a line the writer wrote isn't replaced", async () => {
  const text = "## One\n\nThe first part has some words in it.\n\n## Two\n\nThe second part has some words as well.";
  const map = linesOf(withLines(sections(text, "post")).map((p, i) => ({ ...p, line: `Line ${i}`, mine: i === 0 })));
  const app = await desk({ seed: seed({ "docs/d": doc("p", text, { map }) }), open: "d", reply: (p) => [...p.matchAll(/<part id="(\d+)"/g)].map(([, i]) => `<line id="${i}">New ${i}</line>`).join("") });
  type(app, "The first part has", "The first part still has");
  type(app, "The second part has", "The second part still has");
  await app.checks.updateMap("d");
  assert.deepEqual(app.library.doc("d").map.map((l) => l.line), ["Line 0", "New 1"]);
  assert.ok(!app.sent[0].includes("The first part still"));
});

test("a book keeps its title, and a lone star is a scene break", () => {
  const got = readIn("# The Salt Road\n\n## Chapter 1\n\nSalt.\n\n## Chapter 2\n\nRoad.", "");
  assert.deepEqual(got.map((d) => [d.title, d.book]), [["Chapter 1", "The Salt Road"], ["Chapter 2", undefined]]);
  assert.equal(cleanImport("She left.\n\n*\n\nTwo years on."), "She left.\n\n* * *\n\nTwo years on.");
});
