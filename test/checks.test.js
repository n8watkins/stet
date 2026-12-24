import { test } from "node:test";
import assert from "node:assert/strict";
import { desk, doc, project, tick, until } from "./help.js";

const ONE = `The ferry has a green hull. It leaves at nine.

Kesh can’t swim.`;
const TWO = `The green hull slid past at ten.

Kesh waved from the wheel.`;
const seed = (more = {}) => ({
  "projects/p": project({ story: true }),
  "docs/a": doc("p", ONE, { title: "One", kind: "prose", order: 0 }),
  "docs/b": doc("p", TWO, { title: "Two", kind: "prose", order: 1 }),
  ...more,
});
const at = (text, part) => ({ from: text.indexOf(part), to: text.indexOf(part) + part.length });
const HULL = `<conflict><title>Colour of the hull</title><a p="1.1">The ferry has a blue hull.</a><b p="2.1">The green hull slid past at ten.</b><why>It can’t be both.</why><fix>Make the hull blue.</fix><sure>yes</sure></conflict>`;

/** Accept one edit that turns the hull blue in the first document. */
async function paintItBlue(app) {
  app.store.set((s) => ({ sel: at(ONE, "The ferry"), draft: { ...s.draft, ask: "Blue hull", scope: "paragraph" } }));
  const id = app.desk.submit();
  await until(() => app.S().edits[id].status === "ready", "the edit");
  app.desk.accept(id);
  return id;
}
const reply = (found) => (p) => {
  if (p.includes("<look_for>")) return typeof found === "function" ? found(p) : found;
  if (p.includes("<part ")) return '<line id="0">The hull is blue.</line>';
  if (p.includes("The green hull slid past at ten.\n</passage>")) return "<replacement>The blue hull slid past at ten.</replacement>";
  return "<replacement>The ferry has a blue hull. It leaves at nine.</replacement>";
};
const open = (app) => Object.values(app.S().findings).filter((f) => f.status === "open");

test("after a change, the rest of the story is read and a conflict is found with both quotes", async () => {
  const app = await desk({ seed: seed(), open: "a", reply: reply(HULL) });
  await paintItBlue(app);
  assert.equal(app.S().unread, 1);
  await until(() => open(app).length === 1, "the finding");
  const [f] = open(app);
  assert.equal(f.a.quote, "The ferry has a blue hull.");
  assert.equal(f.b.docId, "b");
  assert.equal(f.after, true);
  assert.equal(app.S().unread, 0);
  const check = app.sent.find((p) => p.includes("<just_changed>"));
  assert.match(check, /<changed p="1\.1">\n<before>The ferry has a green hull/);
  const read = app.S().projects.p.reads.facts;
  assert.deepEqual([read.docs, read.found, read.dropped, read.changes, read.failed], [2, 1, 0, 1, ""]);
});

test("a conflict whose words aren’t in the text is dropped and counted", async () => {
  const app = await desk({ seed: seed(), open: "a", reply: reply(HULL.replace("The green hull slid past at ten.", "The red hull slid past.")) });
  await paintItBlue(app);
  await until(() => app.S().projects.p.reads?.facts, "the reading");
  assert.equal(open(app).length, 0);
  assert.equal(app.S().projects.p.reads.facts.dropped, 1);
});

test("one press asks for the edit that settles a conflict, and accepting it clears the finding", async () => {
  let checks = 0;
  const app = await desk({ seed: seed(), open: "a", reply: reply(() => (checks++ ? "<none/>" : HULL)) });
  await paintItBlue(app);
  await until(() => open(app).length === 1, "the finding");
  const id = app.checks.fix(open(app)[0].id, "b");
  assert.equal(app.S().docId, "b");
  await until(() => app.S().edits[id].status === "ready", "the edit");
  assert.equal(app.S().edits[id].ask, "Make the hull blue.");
  app.desk.accept(id);
  assert.equal(app.library.doc("b").text, TWO.replace("green", "blue"));
  assert.equal(open(app).length, 0);
  await until(() => checks === 2, "another reading");
});

test("fixing the other side says what it has to agree with", async () => {
  const app = await desk({ seed: seed(), open: "a", reply: reply(HULL) });
  await paintItBlue(app);
  await until(() => open(app).length === 1, "the finding");
  const id = app.checks.fix(open(app)[0].id, "a");
  assert.match(app.S().edits[id].ask, /stays as it is: “The green hull slid past at ten\.”/);
});

test("what the writer leaves as it is isn’t raised again", async () => {
  const app = await desk({ seed: seed(), open: "a", reply: reply(HULL) });
  await paintItBlue(app);
  await until(() => open(app).length === 1, "the finding");
  app.checks.leave(open(app)[0].id);
  const facts = app.checks.readersOf("p").find((r) => r.id === "facts");
  assert.equal(await app.checks.read(facts, { docId: "a" }), 0);
  assert.equal(open(app).length, 0);
  assert.match(app.sent.at(-1), /<settled>[\s\S]*Colour of the hull/);
});

test("a finding goes away once its words are gone, whoever changed them", async () => {
  const app = await desk({ seed: seed(), open: "a", reply: reply(HULL) });
  await paintItBlue(app);
  await until(() => open(app).length === 1, "the finding");
  const spot = at(TWO, "green");
  app.library.setText("b", TWO.replace("green", "blue"), [{ ...spot, insert: "blue" }]);
  assert.equal(app.checks.tidy("p"), 1);
  assert.equal(open(app).length, 0);
});

test("steps of one idea are read together, once the last is decided", async () => {
  const app = await desk({
    seed: seed(),
    open: "a",
    reply: (p) => {
      if (p.includes("<idea>")) return `<place p="1.1"><quote>green</quote><why>w</why><change>Blue hull.</change></place><place p="2.1"><quote>green</quote><why>w</why><change>Blue hull here.</change></place>`;
      return reply("<none/>")(p);
    },
  });
  app.store.set((s) => ({ draft: { ...s.draft, ask: "The hull is blue", scope: "story" } }));
  app.desk.submit();
  await until(() => app.S().places?.state === "ready", "the places");
  app.desk.sendPlaces();
  const edits = () => Object.values(app.S().edits);
  await until(() => edits().length === 2 && edits().every((e) => e.status === "ready"), "both edits");
  const [first, second] = edits();
  app.desk.accept(first.id);
  await tick(30);
  assert.ok(!app.sent.some((p) => p.includes("<just_changed>")));
  app.desk.accept(second.id);
  await until(() => app.sent.some((p) => p.includes("<just_changed>")), "the reading");
  assert.equal(app.sent.find((p) => p.includes("<just_changed>")).match(/<changed /g).length, 2);
});

test("a change taken back before it was read isn’t read about", async () => {
  const app = await desk({ seed: seed(), open: "a", settle: 40, reply: reply(HULL) });
  const id = await paintItBlue(app);
  app.desk.undo(id);
  assert.equal(app.S().unread, 0);
  await tick(60);
  assert.ok(!app.sent.some((p) => p.includes("<just_changed>")));
});

test("nothing is read by itself when that is switched off", async () => {
  const app = await desk({ seed: seed({ "settings/app": { auto: false } }), open: "a", reply: reply(HULL) });
  await paintItBlue(app);
  await tick(30);
  assert.equal(app.S().unread, 1);
  assert.ok(!app.sent.some((p) => p.includes("<just_changed>")));
  app.checks.go({ now: true });
  await until(() => open(app).length === 1, "the finding");
});

test("a failed reading says so and leaves no findings", async () => {
  const app = await desk({ seed: seed(), open: "a", reply: (p) => (p.includes("<just_changed>") ? Promise.reject({ code: "upstream_error" }) : reply("")(p)) });
  await paintItBlue(app);
  await until(() => app.S().projects.p.reads?.facts?.failed, "the failure");
  assert.match(app.S().projects.p.reads.facts.failed, /Try again/);
});

test("in a set of posts, only the post that changed is read", async () => {
  const s = seed({ "projects/p": project({ story: false }) });
  const app = await desk({ seed: s, open: "a", reply: reply("<none/>") });
  await paintItBlue(app);
  await until(() => app.S().projects.p.reads?.agrees, "the reading");
  assert.ok(!app.sent.find((p) => p.includes("<just_changed>")).includes("Kesh waved"));
  assert.equal(app.S().projects.p.reads.agrees.docId, "a");
});

test("changed sentences are counted since the last reading", async () => {
  const app = await desk({ seed: seed(), open: "a", reply: reply("<none/>") });
  assert.equal(app.checks.drift("a"), 0);
  const { from, to } = at(ONE, "nine");
  app.library.setText("a", ONE.replace("nine", "ten"), [{ from, to, insert: "ten" }]);
  assert.equal(app.checks.drift("a"), 1);
  await app.checks.read(app.checks.readersOf("p")[0], { docId: "a" });
  assert.equal(app.checks.drift("a"), 0);
});

test("the map keeps lines for parts that haven’t changed", async () => {
  const text = "# One\n\nA long enough part to have a line.\n\n# Two\n\nAnother long enough part here.";
  const app = await desk({
    seed: { "projects/p": project(), "docs/d": doc("p", text) },
    open: "d",
    reply: (p) => [...p.matchAll(/<part id="(\d+)" title="([^"]+)">/g)].map((m) => `<line id="${m[1]}">About ${m[2]}, written ${app.sent.length}.</line>`).join("\n"),
  });
  assert.equal(await app.checks.updateMap("d"), 2);
  assert.deepEqual(app.S().docs.d.map.map((l) => l.line), ["About One, written 1.", "About Two, written 1."]);
  const { from, to } = at(text, "Another");
  app.library.setText("d", text.replace("Another", "One more"), [{ from, to, insert: "One more" }]);
  assert.equal(await app.checks.updateMap("d"), 1);
  assert.deepEqual(app.S().docs.d.map.map((l) => l.line), ["About One, written 1.", "About Two, written 2."]);
  assert.equal(await app.checks.updateMap("d"), 0);
});

test("remarks from a reader carry one quote and can become an edit", async () => {
  const app = await desk({
    seed: seed(),
    open: "a",
    reply: (p) => (p.includes("<look_for>") ? `<remark p="1.2"><quote>Kesh can’t swim.</quote><say>Why not?</say><try>Say why he never learned.</try></remark>` : "<replacement>Kesh never learned to swim.</replacement>"),
  });
  const first = app.checks.readersOf("p").find((r) => r.id === "first");
  assert.equal(await app.checks.read(first, { docId: "a" }), 1);
  const [f] = open(app);
  assert.equal(f.b, null);
  const id = app.checks.fix(f.id, "a");
  assert.equal(app.S().edits[id].ask, "Say why he never learned.");
});

test("a remark that suggests nothing can still become an edit", async () => {
  const app = await desk({ seed: seed(), open: "a", reply: (p) => (p.includes("<look_for>") ? '<remark p="1.2"><quote>Kesh can’t swim.</quote><say>Nothing comes of it.</say></remark>' : "<replacement>Kesh can’t swim, and never told her.</replacement>") });
  await app.checks.read(app.checks.readersOf("p").find((r) => !r.pairs), { docId: "a" });
  const [f] = open(app);
  assert.equal(f.fix, "");
  const id = app.checks.fix(f.id, "a");
  await until(() => app.S().edits[id].status === "ready", "the edit");
  assert.match(app.S().edits[id].ask, /Nothing comes of it/);
});
