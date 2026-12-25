import { test } from "node:test";
import assert from "node:assert/strict";
import { desk, doc, project, tick, until } from "./help.js";
import { SAMPLE } from "../app/js/app/sample.js";

async function sample(reply) {
  const app = await desk({ seed: {}, reply });
  app.shelf.addSample();
  return app;
}
const ENTRY = `<entry type="person"><name>Kesh</name><also>the skipper</also><fact p="1.6" quote="He could bring the *Patience* in with one hand on the wheel">Steers one-handed</fact><fact p="1.6" quote="He had a wooden leg">Has a wooden leg</fact></entry>
<entry type="thing"><name>the log</name><fact p="1.7" quote="Odile wrote 9:52 in the log">Odile writes the ferry’s time in it</fact></entry>`;

test("people and places are read out as suggestions, and facts with made-up sources are dropped", async () => {
  const app = await sample(() => ENTRY);
  const { projectId } = app.S();
  const before = Object.keys(app.S().entries).length;
  await app.notebook.read(projectId);
  const { found } = app.S();
  assert.equal(found.state, "ready");
  assert.equal(found.dropped, 1);
  assert.deepEqual(found.list.map((e) => [e.kind, e.name]), [["new", "the log"], ["more", "Kesh"]]);
  assert.equal(Object.keys(app.S().entries).length, before);
  app.store.set({ found: { ...found, list: found.list.map((e) => (e.name === "the log" ? { ...e, on: false } : e)) } });
  assert.equal(app.notebook.keepFound(), 1);
  const kesh = Object.values(app.S().entries).find((e) => e.name === "Kesh");
  assert.ok(kesh.facts.some((f) => f.text === "Steers one-handed"));
  assert.deepEqual(kesh.also, ["the skipper"]);
  assert.equal(kesh.facts.length, 3);
});

test("rules are suggested from what the writer put right by hand", async () => {
  const was = ["The harbour was quiet, as though the whole town had been holding its breath for hours.", "The gulls were loud, as though every one of them had something urgent to say to her."];
  const now = ["The harbour was quiet. The whole town had been holding its breath for hours.", "The gulls were loud. Every one of them had something urgent to say to her."];
  const app = await desk({
    seed: {
      "projects/p": project({ story: true }),
      "docs/d": doc("p", now.join("\n\n"), { kind: "prose" }),
      "edits/a": { docId: "d", projectId: "p", open: false, status: "accepted", before: "x", after: was[0], at: 1, from: 0, to: 1 },
      "edits/b": { docId: "d", projectId: "p", open: false, status: "accepted", before: "y", after: was[1], at: 2, from: 0, to: 1 },
    },
    open: "d",
    reply: () => `<rule n="1;2"><say>State the picture straight, without “as though”.</say><why>You cut it twice.</why></rule>`,
  });
  await app.notebook.learn("p");
  assert.equal(app.S().learned.list[0].text, "State the picture straight, without “as though”.");
  assert.match(app.sent[0], /<correction n="1">/);
  app.notebook.addRule(app.S().learned.list[0].text, "prose");
  assert.equal(Object.values(app.S().rules).length, 1);
});

test("with too few corrections nothing is sent", async () => {
  const app = await sample(() => "");
  await app.notebook.learn(app.S().projectId);
  assert.equal(app.S().learned.state, "few");
  assert.equal(app.sent.length, 0);
});

const SHOTS = `<shot p="1"><who>Odile</who><where>ticket hut</where><size>medium</size><angle>eye level</angle><picture>Odile at the counter, coins in one hand</picture><light>night, orange heater glow</light><action>She slides coins into a paper sleeve.</action><camera>still</camera><sound>rain on glass</sound><seconds>4</seconds></shot>
<shot p="6"><who>Odile</who><where>ticket hut</where><size>close</size><angle>high</angle><picture>The logbook under her pencil</picture><light>night</light><action>She writes 9:52.</action><camera>slow push in</camera><line who="ODILE">You’re late.</line><seconds>3</seconds></shot>`;

test("a scene is drawn up as shots, and one shot changes without the others", async () => {
  const app = await sample((p) => (p.includes("<shot>") ? "<angle>low</angle>" : SHOTS));
  const script = app.library.docsOf(app.S().projectId).find((d) => d.kind === "script");
  const [first] = app.board.scenesOf(script).list;
  assert.equal(first.title, "INT. TICKET HUT - NIGHT");
  assert.equal(await app.board.draw(script.id, first), 2);
  const shots = () => app.board.scenesOf(app.library.doc(script.id)).list[0].shots;
  const [a, b] = shots();
  assert.equal(b.line, "ODILE: You’re late.");
  const was = await app.board.change(a.id, "From below");
  assert.deepEqual(was, { angle: "eye level" });
  assert.equal(shots()[0].angle, "low");
  assert.equal(shots()[0].picture, a.picture);
  assert.deepEqual(shots()[1], b);

  const known = app.board.look(app.S().projectId);
  assert.equal(app.board.stale(shots()[0], first, known), "");
  const odile = known.entries.find((e) => e.name === "Odile");
  app.library.put(`entries/${odile.id}`, { look: "taller now" });
  assert.match(app.board.stale(shots()[0], first, app.board.look(app.S().projectId)), /A look or the style/);
  app.board.stands(shots()[0], first);
  assert.equal(app.board.stale(shots()[0], first, app.board.look(app.S().projectId)), "");

  const id = app.board.add(script.id, first, shots()[0]);
  assert.deepEqual(shots().map((s) => s.id), [a.id, id, b.id]);
});

test("a shot is out of date once its scene has changed, or is gone", async () => {
  const app = await sample(() => SHOTS);
  const script = app.library.docsOf(app.S().projectId).find((d) => d.kind === "script");
  const [first] = app.board.scenesOf(script).list;
  await app.board.draw(script.id, first);
  const { text } = app.library.doc(script.id);
  const set = (find, put) => {
    const from = app.library.doc(script.id).text.indexOf(find);
    const now = app.library.doc(script.id).text;
    app.library.setText(script.id, now.slice(0, from) + put + now.slice(from + find.length), [{ from, to: from + find.length, insert: put }]);
  };
  set("9:52", "9:55");
  const known = app.board.look(app.S().projectId);
  let { list } = app.board.scenesOf(app.library.doc(script.id));
  assert.match(app.board.stale(list[0].shots[0], list[0], known), /scene has changed/);
  set("INT. TICKET HUT - NIGHT", "INT. BOAT SHED - NIGHT");
  const after = app.board.scenesOf(app.library.doc(script.id));
  assert.equal(after.lost.length, 0, "a renamed scene keeps its shots");
  assert.match(app.board.stale(after.list[0].shots[0], after.list[0], known), /scene has changed/);
  app.board.stands(after.list[0].shots[0], after.list[0]);
  const held = app.board.scenesOf(app.library.doc(script.id)).list[0];
  assert.equal(held.shots.length, 2, "saying one still holds keeps the others with it");
  assert.equal(app.board.stale(held.shots[0], held, known), "");
  assert.match(app.board.stale(held.shots[1], held, known), /scene has changed/);
  assert.match(app.board.stale(held.shots[1], null, known), /gone/);
  assert.ok(text);
});

test("the sample’s planted conflict is really there", () => {
  const [one, two] = SAMPLE.docs;
  assert.match(one.text, /stubby green thing/);
  assert.match(two.text, /blue hull/);
});
