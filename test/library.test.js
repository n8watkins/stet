import { test } from "node:test";
import assert from "node:assert/strict";
import { desk, doc, project, tick, until } from "./help.js";
import { readIn } from "../app/js/app/shelf.js";
import { SAMPLE } from "../app/js/app/sample.js";

const TEXT = "One here.\n\nTwo here.\n\nThree here.";
const seed = (more = {}) => ({ "projects/p": project(), "docs/d": doc("p", TEXT), ...more });
const type = (app, find, put) => {
  const { text } = app.library.doc("d");
  const from = text.indexOf(find);
  app.library.setText("d", text.slice(0, from) + put + text.slice(from + find.length), [{ from, to: from + find.length, insert: put }]);
};

test("typing is kept at once and saved a moment later", async () => {
  const app = await desk({ seed: seed(), open: "d" });
  type(app, "Two", "Deux");
  assert.match(app.library.doc("d").text, /Deux here/);
  app.library.saveNow();
  await until(() => app.S().saving === "saved", "the save");
  assert.match(app.db.all()["docs/d"].text, /Deux here/);
  assert.equal(app.db.all()["docs/d"].rev, 1);
});

test("locks and open changes move along with the typing before them", async () => {
  const s = seed({ "edits/e": { docId: "d", projectId: "p", open: true, status: "note", from: 11, to: 20, before: "Two here.", anchor: "", ask: "x" } });
  s["docs/d"].locks = [{ id: "k", from: 22, to: 33, quote: "Three here." }];
  const app = await desk({ seed: s, open: "d" });
  type(app, "One", "The first one is");
  app.library.sync();
  const { text, locks } = app.library.doc("d");
  assert.equal(text.slice(locks[0].from, locks[0].to), "Three here.");
  const e = app.S().edits.e;
  assert.equal(text.slice(e.from, e.to), "Two here.");
});

test("a passage a request is pinned to moves along too", async () => {
  const app = await desk({ seed: seed(), open: "d" });
  app.store.set((s) => ({ draft: { ...s.draft, ask: "x", at: { scope: "paragraph", from: 11, to: 20 } } }));
  type(app, "One", "Number one is");
  app.library.sync();
  const { at } = app.S().draft;
  assert.equal(app.library.doc("d").text.slice(at.from, at.to), "Two here.");
});

test("text changed in another window comes in, unless something is being typed here", async () => {
  const app = await desk({ seed: seed(), open: "d" });
  const seen = [];
  app.screen = { docId: "d", foreign: (changes) => seen.push(changes) };
  await app.db.update("docs/d", { text: TEXT.replace("Three", "Four"), rev: 4, by: "someone" });
  await until(() => /Four/.test(app.library.doc("d").text), "the other text");
  app.library.setText("d", app.library.doc("d").text.replace("One", "Uno"), [{ from: 0, to: 3, insert: "Uno" }]);
  assert.match(app.library.doc("d").text, /^Uno[\s\S]*Four/);

  await app.db.update("docs/d", { text: "All gone.", rev: 5, by: "someone" });
  await until(() => app.said.length, "a word about it");
  assert.match(app.library.doc("d").text, /^Uno/);
  await until(() => Object.keys(app.db.all()).some((k) => k.startsWith("versions/")), "a copy");
  const kept = Object.entries(app.db.all()).find(([k]) => k.startsWith("versions/"))[1];
  assert.equal(kept.text, "All gone.");
  app.library.saveNow();
  await until(() => app.S().saving === "saved", "the save");
  assert.match(app.db.all()["docs/d"].text, /^Uno/);
});

test("a save that fails is tried again, and one that can’t work says so", async () => {
  const app = await desk({ seed: seed(), open: "d" });
  const { update } = app.db;
  let fails = 2;
  app.db.update = (...a) => (fails-- > 0 ? Promise.reject({ code: "unavailable" }) : update(...a));
  type(app, "One", "Uno");
  app.library.saveNow();
  await until(() => app.S().saving === "saved", "the save");
  assert.match(app.db.all()["docs/d"].text, /^Uno/);

  app.db.update = () => Promise.reject({ code: "quota_exceeded" });
  type(app, "Uno", "Ein");
  app.library.saveNow();
  await until(() => app.S().saving === "stuck", "the trouble");
  assert.match(app.S().stuck, /size limit/);
  type(app, "Two", "Zwei");
  app.db.update = update;
  app.library.saveNow();
  await until(() => app.S().saving === "saved", "the save");
  assert.match(app.db.all()["docs/d"].text, /^Ein[\s\S]*Zwei/);
});

test("versions keep the last twenty, and all that were named", async () => {
  const app = await desk({ seed: seed(), open: "d" });
  await app.library.keepVersion("d", "Named", { named: true, text: "first" });
  for (let i = 0; i < 25; i++) {
    await app.library.keepVersion("d", "auto", { text: `text ${i}` });
    await tick(2);
  }
  await tick(5);
  const all = await app.library.versions("d");
  assert.equal(all.filter((v) => !v.named).length, 20);
  assert.equal(all.filter((v) => v.named).length, 1);
  assert.equal(all[0].text, "text 24");
});

test("throwing a document away takes its versions, changes and findings with it", async () => {
  const app = await desk({
    seed: seed({
      "docs/e": doc("p", "Other", { order: 1 }),
      "edits/x": { docId: "d", projectId: "p", open: false, status: "accepted", from: 0, to: 1, before: "a", after: "b" },
      "findings/f": { projectId: "p", status: "open", why: "w", a: { docId: "d", quote: "One here.", from: 0, to: 9 }, b: null },
      "versions/v": { docId: "d", text: "old", at: 1 },
    }),
    open: "d",
  });
  app.shelf.removeDoc("d");
  assert.equal(app.S().docId, "e");
  await until(() => app.S().saving === "saved", "the save");
  await tick(10);
  assert.deepEqual(Object.keys(app.db.all()).sort(), ["docs/e", "projects/p"]);
});

test("throwing a project away takes everything in it", async () => {
  const app = await desk({ seed: seed() });
  app.shelf.addSample();
  const id = app.S().projectId;
  await until(() => app.S().saving === "saved", "the save");
  app.shelf.removeProject(id);
  await until(() => app.S().saving === "saved", "the save");
  await tick(10);
  assert.deepEqual(Object.keys(app.db.all()).sort(), ["docs/d", "projects/p"]);
  assert.equal(app.S().docId, "d");
});

test("documents can be put in another order", async () => {
  const app = await desk({ seed: seed({ "docs/e": doc("p", "E", { order: 1 }), "docs/f": doc("p", "F", { order: 2 }) }) });
  app.shelf.move("f", -1);
  assert.deepEqual(app.shelf.docsOf("p").map((d) => d.id), ["d", "f", "e"]);
  assert.equal(app.shelf.move("d", -1), false);
});

test("a book comes in as one document for each chapter, a post as one", () => {
  const book = "# The book\n\n## Chapter One\n\nIt began.\n\n## Chapter Two\n\nIt went on.";
  assert.deepEqual(readIn(book).map((d) => [d.title, d.kind, d.text]), [["Chapter One", "prose", "It began."], ["Chapter Two", "prose", "It went on."]]);
  assert.equal(readIn(book, "", { split: false }).length, 1);
  const [post] = readIn("Plain words with a [link](https://example.com) in them.", "my-first_post.md");
  assert.deepEqual([post.title, post.kind], ["my first post", "post"]);
  const [script] = readIn("Title: _**Night**_\nAuthor: Someone\n\nINT. HUT - NIGHT\n\nRain.\n\nEXT. PIER - DAY\n\nSun.", "x.fountain");
  assert.deepEqual([script.title, script.kind], ["Night", "script"]);
});

test("the sample holds together", async () => {
  const app = await desk({ seed: {} });
  app.shelf.addSample();
  const all = SAMPLE.docs.map((d) => d.text).join("\n");
  for (const e of SAMPLE.entries) for (const f of e.facts) assert.ok(all.includes(f.quote), f.quote);
  assert.ok(!/—/.test(JSON.stringify(SAMPLE)));
  assert.equal(app.S().view, "text");
  assert.equal(app.library.docsOf(app.S().projectId).length, 3);
});

test("text from another window reaches a page where nothing has been typed yet", async () => {
  const app = await desk({ seed: seed(), open: "d" });
  const seen = [];
  app.screen = { docId: "d", foreign: (changes) => seen.push(...changes) };
  await app.db.update("docs/d", { text: TEXT.replace("Three", "Four"), rev: 1, by: "someone" });
  await until(() => seen.length, "the change on the page");
  const [c] = seen;
  assert.equal(TEXT.slice(0, c.from) + c.insert + TEXT.slice(c.to), TEXT.replace("Three", "Four"));
});

test("a book is parted at its chapters, with or without a title of its own", () => {
  const book = "# Chapter 1: Salt\n\nThe bell rang.\n\n# Chapter 2: Rope\n\nNobody came.";
  const chapters = [["Chapter 1: Salt", "The bell rang."], ["Chapter 2: Rope", "Nobody came."]];
  assert.deepEqual(readIn(book).map((d) => [d.title, d.text]), chapters);
  assert.deepEqual(readIn(`# The Tin\n\n${book.replace(/^# /gm, "## ")}`).map((d) => [d.title, d.text]), chapters);
  assert.deepEqual(readIn("# Chapter 1: Salt\n\nThe bell rang.").map((d) => [d.title, d.text]), [chapters[0]]);
});
