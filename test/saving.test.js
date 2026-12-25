// What happens to words when saving goes wrong: refused, late, crossed with
// another window, or cut off by closing the page.

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { makeApp } from "../app/js/app/make.js";
import { memoryDb } from "../app/js/platform/memory.js";
import { joined } from "../app/js/engine/splice.js";
import { doc, project, tick, until } from "./help.js";

const device = new Map();
globalThis.localStorage = {
  getItem: (k) => device.get(k) ?? null,
  setItem: (k, v) => device.set(k, String(v)),
  removeItem: (k) => device.delete(k),
  key: (i) => [...device.keys()][i] ?? null,
  get length() {
    return device.size;
  },
};
beforeEach(() => device.clear());
console.warn = () => {};

const T = "One here.\n\nTwo here.\n\nThree here.";
const seed = (body = {}) => ({ "projects/p": project(), "docs/d": doc("p", T, body) });

/** A window on the saved work. Tests save by hand, so nothing goes out by itself in between. */
async function open(db) {
  const said = [];
  const app = makeApp({ ai: async () => null, say: (text) => said.push(text), wait: () => tick(), settle: 1e6 });
  app.library.open(db);
  await until(() => app.store.get().phase === "ready", "the saved work");
  return Object.assign(app, { said, S: app.store.get, text: (id = "d") => app.library.doc(id)?.text });
}
const type = (app, find, put, id = "d") => {
  const { text } = app.library.doc(id);
  const from = text.indexOf(find);
  app.library.setText(id, text.replace(find, put), [{ from, to: from + find.length, insert: put }]);
};
const stuck = (app) => until(() => app.S().saving === "stuck", "the save to fail");
const calm = (...apps) => until(() => apps.every((a) => a.S().saving === "saved"), "everything saved", 6000);
const versions = (db) => Object.entries(db.all()).filter(([k]) => k.startsWith("versions/")).map(([, v]) => v.text);
const refuse = (code) => () => Promise.reject({ code });

test("words that couldn't be saved go back into the text on the next visit", async () => {
  const db = memoryDb(seed());
  const { update } = db;
  const a = await open(db);
  db.update = refuse("quota_exceeded");
  type(a, "Two", "Precious");
  a.library.saveNow();
  await stuck(a);
  db.update = update;
  const b = await open(db);
  await until(() => b.said.length, "a word about it");
  assert.match(b.text(), /Precious here/);
  assert.match(b.said[0], /back in the text/);
  await calm(b);
  assert.match(db.all()["docs/d"].text, /Precious here/);
  assert.equal([...device.keys()].filter((k) => k.startsWith("stet:docs/")).length, 0);
});

test("if the text has moved on since, they go to History, whatever the clock says", async () => {
  const db = memoryDb(seed());
  const { update } = db;
  const a = await open(db);
  db.update = refuse("x");
  type(a, "Two", "Precious");
  a.library.saveNow();
  await stuck(a);
  db.update = update;
  await db.update("docs/d", { text: T.replace("Three", "Other"), rev: 1, by: "phone", at: Date.now() + 9e6 });
  const b = await open(db);
  await until(() => b.said.length, "a word about it");
  assert.match(b.said[0], /in History/);
  assert.ok(versions(db).some((t) => t.includes("Precious")));
  assert.match(b.text(), /Other here/);
});

test("the copy on the device stays until History really has it", async () => {
  const db = memoryDb(seed());
  const { set, update } = db;
  const a = await open(db);
  db.update = refuse("x");
  type(a, "Two", "Precious");
  a.library.saveNow();
  await stuck(a);
  db.update = update;
  await db.update("docs/d", { text: "All new.", rev: 1, by: "phone", at: Date.now() });
  db.set = refuse("quota_exceeded");
  const b = await open(db);
  await until(() => b.S().left.length, "the words to be offered");
  assert.match(b.S().left[0].text, /Precious/);
  assert.ok(!b.said.some((s) => /in History/.test(s)));
  assert.ok([...device.values()].some((v) => v.includes("Precious")));
  db.set = set;
  const c = await open(db);
  await until(() => versions(db).length, "the version");
  assert.match(versions(db)[0], /Precious/);
  b.library.letGo(b.S().left[0].id);
  assert.equal(b.S().left.length, 0);
  assert.ok(c.S().left.length === 0);
});

test("a new document whose first save failed comes back as a document", async () => {
  const db = memoryDb(seed());
  const { set } = db;
  const a = await open(db);
  db.set = refuse("x");
  a.shelf.newDoc("p", { title: "Fresh", kind: "prose", text: "Pasted in." });
  await stuck(a);
  db.set = set;
  const b = await open(db);
  await until(() => Object.keys(b.S().docs).length === 2, "the document");
  const back = Object.values(b.S().docs).find((d) => d.title === "Fresh");
  assert.deepEqual([back.text, back.kind, back.projectId], ["Pasted in.", "prose", "p"]);
});

test("a deleted document doesn't come back", async () => {
  const db = memoryDb({ ...seed(), "docs/e": doc("p", "Other") });
  const a = await open(db);
  type(a, "Two", "Too");
  a.library.saveNow();
  a.library.removeDoc("d");
  await calm(a);
  const b = await open(db);
  await tick(30);
  assert.deepEqual(Object.keys(b.S().docs), ["e"]);
});

test("a document deleted in another window while it's being typed in is kept", async () => {
  const db = memoryDb({ ...seed(), "docs/e": doc("p", "Other") });
  const a = await open(db);
  type(a, "Two", "Precious");
  await db.remove("docs/d");
  await until(() => db.all()["docs/d"], "it to be saved again");
  assert.match(a.text(), /Precious here/);
  assert.equal(db.all()["docs/d"].projectId, "p");
  assert.match(a.said[0], /brought back/);
});

test("a save that was stuck doesn't write over what another device did since", async () => {
  const db = memoryDb(seed());
  const { update } = db;
  const a = await open(db);
  db.update = refuse("x");
  type(a, "One", "Uno");
  a.library.saveNow();
  await stuck(a);
  db.update = update;
  await update("docs/d", { text: "A day of work.", rev: 5, by: "phone", past: ["0:"], at: Date.now() });
  a.library.tryAgain();
  await calm(a);
  const all = [db.all()["docs/d"].text, ...versions(db)].join("\n");
  assert.match(all, /A day of work/);
  assert.match(all, /Uno here/);
});

test("changes in different places are both kept, and a retry looks before it writes", async () => {
  const db = memoryDb(seed());
  const { update, watch } = db;
  // This window hears nothing from the saved copy after the first time.
  let deaf = false;
  db.watch = (name, next, ...rest) => watch(name, (rows, how) => !deaf && next(rows, how), ...rest);
  const a = await open(db);
  deaf = true;
  let once = true;
  db.update = async (...args) => {
    if (once) {
      once = false;
      await update("docs/d", { text: T.replace("Three", "Phone"), rev: 1, by: "phone", past: ["0:"], at: 1 });
      throw { code: "unavailable" };
    }
    return update(...args);
  };
  type(a, "One", "Uno");
  a.library.saveNow();
  await until(() => /Uno/.test(db.all()["docs/d"].text), "the save");
  assert.equal(db.all()["docs/d"].text, "Uno here.\n\nTwo here.\n\nPhone here.");
});

test("nothing is written until the saved copy itself has been read", async () => {
  const db = memoryDb(seed());
  const { watch } = db;
  const late = [];
  db.watch = (name, next, ...rest) => watch(name, (rows, how) => (name === "docs" ? (next(rows, { fresh: false }), late.push(() => next(rows, how))) : next(rows, how)), ...rest);
  await db.update("docs/d", { text: T });
  const a = await open(db);
  let wrote = 0;
  const { update } = db;
  db.update = (...args) => (wrote++, update(...args));
  type(a, "One", "Uno");
  a.library.saveNow();
  await tick(20);
  assert.equal(wrote, 0);
  assert.equal(a.S().saving, "saving");
  assert.ok([...device.values()].some((v) => v.includes("Uno")), "it's on the device meanwhile");
  late.at(-1)();
  await calm(a);
  assert.match(db.all()["docs/d"].text, /Uno/);
});

test("a lock is saved with the text it was put on", async () => {
  const db = memoryDb(seed());
  const { update } = db;
  const a = await open(db);
  const b = await open(db);
  db.update = async (...args) => (await tick(15), update(...args));
  type(b, "Three", "Windowed");
  b.library.saveNow();
  await tick(3);
  a.library.setLocks("d", [{ id: "k", from: 0, to: 9, quote: "One here." }]);
  await calm(a, b);
  type(a, "Two", "Deux");
  a.library.saveNow();
  await calm(a, b);
  const all = [db.all()["docs/d"].text, ...versions(db)].join("\n");
  assert.match(all, /Windowed/);
  assert.match(all, /Deux/);
});

test("a record that would be refused for its size says so before it's sent", async () => {
  const long = `${"“Yes.”\n".repeat(20000)}end`;
  const db = memoryDb(seed({ text: long }));
  const a = await open(db);
  a.library.setLocks("d", [{ id: "k", from: 0, to: long.length - 3, quote: long.slice(0, -3) }]);
  assert.equal(a.S().saving, "stuck");
  assert.match(a.S().stuck, /too long/);
});

test("a version that can't be kept is an error, not a silence", async () => {
  const db = memoryDb(seed());
  const a = await open(db);
  db.set = refuse("quota_exceeded");
  await assert.rejects(a.library.keepVersion("d", "why"));
});

test("two changes to one text join only when they're in different places", () => {
  assert.equal(joined("a b c", "x b c", "a b y").text, "x b y");
  assert.equal(joined("a b c", "a x c", "a y c"), null);
  assert.equal(joined("a b c", "a b c", "a y c").text, "a y c");
});

test("two windows typing at once never lose a word, and end up the same", async () => {
  let n = 11;
  const roll = (max) => ((n = (n * 1103515245 + 12345) & 0x7fffffff), Math.floor((n / 0x80000000) * max));
  await Promise.all(Array.from({ length: 12 }, async () => {
    const base = memoryDb(seed());
    const slow = () => {
      const lag = roll(12);
      let line = Promise.resolve();
      return {
        ...base,
        update: async (...x) => (await tick(roll(8)), await base.update(...x), tick(roll(8))),
        watch: (name, next, ...r) => base.watch(name, (rows, how) => (line = line.then(() => tick(lag)).then(() => next(rows, how))), ...r),
      };
    };
    const windows = [await open(slow()), await open(slow())];
    const typed = [];
    for (let k = 0; k < 10; k++) {
      const w = roll(2);
      const word = `<${w}.${k}>`;
      const text = windows[w].text();
      const at = w ? text.length : 0;
      windows[w].library.setText("d", text.slice(0, at) + word + text.slice(at), [{ from: at, to: at, insert: word }]);
      typed.push(word);
      if (roll(2)) windows[w].library.saveNow();
      await tick(roll(25));
    }
    let quiet = Date.now();
    const end = Date.now() + 15000;
    while (Date.now() - quiet < 250) {
      if (windows.some((a) => a.S().saving !== "saved")) quiet = Date.now();
      assert.ok(Date.now() < end, "the windows never settled");
      await tick(5);
    }
    const all = [base.all()["docs/d"].text, ...versions(base)].join("\n");
    assert.deepEqual(typed.filter((t) => !all.includes(t)), []);
    assert.deepEqual(windows.map((a) => a.text()), Array(2).fill(base.all()["docs/d"].text));
  }));
});
