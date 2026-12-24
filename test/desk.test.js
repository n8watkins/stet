import { test } from "node:test";
import assert from "node:assert/strict";
import { desk, doc, project, tick, until } from "./help.js";
import { aimOf } from "../app/js/app/aim.js";

const TEXT = `# Bread

I bake on Sundays. It takes about five hours, and most of that is waiting.

The starter lives in the fridge. I feed it on Fridays with rye flour. It may sulk for a day.

Buy a scale. Cups lie.`;
const seed = () => ({ "projects/p": project(), "docs/d": doc("p", TEXT, { title: "Bread" }) });
const at = (text, part) => ({ from: text.indexOf(part), to: text.indexOf(part) + part.length });
const para = "The starter lives in the fridge. I feed it on Fridays with rye flour. It may sulk for a day.";

const ask = (app, words, sel, more = {}) => {
  app.store.set((s) => ({ sel, draft: { ...s.draft, ask: words, ...more } }));
  return app.desk.submit();
};
const textOf = (app) => app.library.doc("d").text;

test("a change goes out alone and touches nothing but its passage", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: () => `<replacement>\nThe starter lives in the fridge. I feed it on Mondays with rye flour. It may sulk for a day.\n</replacement>\n<note>Moved the day.</note>` });
  const id = ask(app, "Change the feeding day to Monday", { from: at(TEXT, "I feed").from, to: at(TEXT, "I feed").from });
  await until(() => app.S().edits[id]?.status === "ready", "the answer");
  const e = app.S().edits[id];
  assert.equal(e.before, para);
  assert.equal(e.note, "Moved the day.");
  assert.equal(app.S().showing, id);
  assert.ok(!app.sent[0].includes("Cups lie") || app.sent[0].indexOf("Cups lie") > app.sent[0].indexOf("<text_after>"));

  assert.equal(app.desk.accept(id), true);
  assert.equal(textOf(app), TEXT.replace("Fridays", "Mondays"));
  assert.deepEqual([app.S().report.touched, app.S().report.stands], [1, 3]);
  assert.equal(app.S().edits[id].status, "accepted");

  assert.equal(app.desk.undo(id), true);
  assert.equal(textOf(app), TEXT);
  assert.equal(app.S().edits[id].status, "ready");
  assert.equal(app.S().showing, id);
});

test("writing goes on while a request is out, and the answer still lands in the right place", async () => {
  let answer;
  const app = await desk({ seed: seed(), open: "d", reply: () => new Promise((r) => (answer = r)) });
  const id = ask(app, "Change the day", at(TEXT, para));
  await until(() => answer, "the request to go out");
  const typed = TEXT.replace("I bake on Sundays.", "I bake on Sundays, whatever the weather.");
  app.library.setText("d", typed, [{ from: TEXT.indexOf(" It takes") - 1, to: TEXT.indexOf(" It takes") - 1, insert: ", whatever the weather" }]);
  answer("<replacement>The starter lives in the fridge. I feed it on Mondays with rye flour. It may sulk for a day.</replacement><note></note>");
  await until(() => app.S().edits[id].status === "ready", "the answer");
  app.desk.accept(id);
  assert.equal(textOf(app), typed.replace("Fridays", "Mondays"));
});

test("an answer to a passage that was rewritten in the meantime is not put in", async () => {
  let answer;
  const app = await desk({ seed: seed(), open: "d", reply: () => new Promise((r) => (answer = r)) });
  const id = ask(app, "Change the day", at(TEXT, para));
  await until(() => answer, "the request to go out");
  const { from, to } = at(TEXT, "rye flour");
  app.library.setText("d", TEXT.slice(0, from) + "spelt" + TEXT.slice(to), [{ from, to, insert: "spelt" }]);
  answer("<replacement>The starter lives in the fridge. I feed it on Mondays with rye flour. It may sulk for a day.</replacement>");
  await until(() => app.S().edits[id].status === "ready", "the answer");
  assert.equal(app.desk.accept(id), false);
  assert.match(textOf(app), /Fridays with spelt/);
  assert.equal(app.S().edits[id].status, "failed");
});

test("parts of a change can be left out", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: () => "<replacement>The starter lives in the cellar. I feed it on Mondays with rye flour. It may sulk for a day.</replacement>" });
  const id = ask(app, "Change things", at(TEXT, para));
  await until(() => app.S().edits[id].status === "ready", "the answer");
  assert.equal(app.desk.accept(id, new Set([0])), true);
  assert.equal(textOf(app), TEXT.replace("Fridays", "Mondays"));
});

test("a locked line can't be changed, and says so before accepting", async () => {
  const locked = { ...at(TEXT, "It may sulk for a day."), id: "k", quote: "It may sulk for a day." };
  const s = seed();
  s["docs/d"].locks = [locked];
  const app = await desk({ seed: s, open: "d", reply: () => "<replacement>The starter lives in the fridge. I feed it on Fridays. It will sulk.</replacement>" });
  const id = ask(app, "Shorten", at(TEXT, para));
  await until(() => app.S().edits[id].status === "ready", "the answer");
  assert.match(app.sent[0], /These words must be there, exactly as they are: It may sulk for a day\./);
  assert.equal(app.S().edits[id].held, "It may sulk for a day.");
  assert.equal(app.desk.accept(id), false);
  assert.equal(textOf(app), TEXT);
});

test("rules code can check are checked, and a lost “may” is pointed out", async () => {
  const s = seed();
  s["rules/r"] = { text: "No em dashes.", where: "all", on: true, order: 0 };
  const app = await desk({ seed: s, open: "d", reply: () => "<replacement>The starter lives in the fridge — I feed it on Fridays with rye flour. It sulks for a day.</replacement>" });
  const id = ask(app, "Tighten", at(TEXT, para));
  await until(() => app.S().edits[id].status === "ready", "the answer");
  assert.match(app.sent[0], /1\. No em dashes\./);
  assert.deepEqual(app.S().edits[id].broke, [{ text: "No em dashes.", count: 1, what: "em dash" }]);
  assert.ok(app.S().edits[id].remarks.some((r) => r.kind === "sure"));
});

test("trying again sends what was turned down and why", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: (_p, _o, n) => `<replacement>The starter lives in the fridge. Try ${n}.</replacement>` });
  const id = ask(app, "Shorten", at(TEXT, para));
  await until(() => app.S().edits[id].status === "ready", "the answer");
  app.desk.again(id, "Keep the rye");
  await until(() => app.sent.length === 2 && app.S().edits[id].status === "ready", "another go");
  assert.match(app.sent[1], /<turned_down>[\s\S]*Try 1\.[\s\S]*Keep the rye/);
  assert.match(app.S().edits[id].after, /Try 2/);
});

test("a stopped request goes back to being a note, and a failed one says why", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: (p) => (p.includes("Stop me") ? new Promise(() => {}) : Promise.reject({ code: "upstream_error" })) });
  const a = ask(app, "Stop me", at(TEXT, para));
  await until(() => app.sent.length === 1, "the request to go out");
  app.desk.stop(a);
  await until(() => app.S().edits[a].status === "note" && !app.S().jobs.length, "it to stop");
  const b = ask(app, "Fail", at(TEXT, para));
  await until(() => app.S().edits[b].status === "failed", "it to fail");
  assert.match(app.S().edits[b].why, /Nothing was changed/);
  assert.equal(textOf(app), TEXT);
});

test("a reply in the wrong form changes nothing", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: () => "Sure! Here’s your new paragraph: blah" });
  const id = ask(app, "Shorten", at(TEXT, para));
  await until(() => app.S().edits[id].status === "failed", "it to be turned down");
  assert.match(app.S().edits[id].why, /couldn’t be used safely/);
});

test("without Claude, notes still work and sending says what to do", async () => {
  const app = await desk({ seed: seed(), open: "d", ai: async () => null });
  app.store.set((s) => ({ sel: at(TEXT, para), draft: { ...s.draft, ask: "Later" } }));
  const id = app.desk.submit({ asNote: true });
  assert.equal(app.S().edits[id].status, "note");
  app.desk.send(id);
  await until(() => app.S().edits[id].status === "failed", "an answer");
  assert.equal(app.S().ai, "off");
});

test("new text goes in as its own paragraph and the rest stands", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: () => "<new>Salt goes in last.</new><note></note>" });
  const id = ask(app, "A line on salt", at(TEXT, para), { mode: "write", length: "line" });
  await until(() => app.S().edits[id].status === "ready", "the answer");
  assert.equal(app.desk.accept(id), true);
  assert.equal(textOf(app), TEXT.replace(para, `${para}\n\nSalt goes in last.`));
  assert.equal(app.S().report.stands, 4);
  assert.equal(app.S().report.added, true);
  app.desk.undo(id);
  assert.equal(textOf(app), TEXT);
});

test("asking for a change to the whole piece looks for the places and rewrites nothing by itself", async () => {
  const app = await desk({
    seed: seed(),
    open: "d",
    reply: (p) =>
      p.includes("<idea>")
        ? `<place p="3"><quote>feed it on Fridays</quote><why>Names the day.</why><change>Say the starter is fed on Mondays.</change><sure>yes</sure></place>
           <place p="4"><quote>Buy a scale</quote><why>Might matter.</why><change>Say to buy two scales.</change><sure>maybe</sure></place>`
        : `<replacement>The starter lives in the fridge. I feed it on Mondays with rye flour. It may sulk for a day.</replacement>`,
  });
  ask(app, "Feeding day is Monday", { from: 0, to: 0 }, { scope: "piece" });
  await until(() => app.S().places?.state === "ready", "the places");
  const { places } = app.S();
  assert.deepEqual(places.list.map((p) => [p.p, p.on]), [["3", true], ["4", false]]);
  assert.equal(textOf(app), TEXT);
  assert.equal(app.desk.sendPlaces(), 1);
  assert.equal(app.S().places, null);
  await until(() => Object.values(app.S().edits).some((e) => e.status === "ready"), "the edit");
  const [e] = Object.values(app.S().edits);
  assert.equal(e.before, para);
  assert.equal(e.idea, "Feeding day is Monday");
  assert.ok(e.ideaId);
  assert.match(app.sent[1], /<wider_change>[\s\S]*Feeding day is Monday/);
});

test("a question is answered without touching anything", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: (_p, { onText }) => (onText("On"), "On Fridays.") });
  ask(app, "When is it fed?", { from: 0, to: 0 }, { mode: "ask", scope: "piece" });
  await until(() => app.S().answer?.state === "done", "the answer");
  assert.equal(app.S().answer.text, "On Fridays.");
  assert.match(app.sent[0], /\[4\] Buy a scale/);
  assert.equal(textOf(app), TEXT);
  assert.equal(Object.keys(app.S().edits).length, 0);
});

test("a request can be put back in the form and sent again", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: () => "" });
  app.store.set((s) => ({ sel: at(TEXT, para), draft: { ...s.draft, ask: "Shorten", keep: "the rye" } }));
  const id = app.desk.submit({ asNote: true });
  app.desk.reopen(id);
  assert.equal(app.S().edits[id], undefined);
  const { draft } = app.S();
  assert.deepEqual([draft.ask, draft.keep, draft.at.scope], ["Shorten", "the rye", "selection"]);
  assert.equal(TEXT.slice(draft.at.from, draft.at.to), para);
});

test("accepting several at once leaves each in its own place", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: (p) => (p.includes("Cups lie.\n</passage>") ? "<replacement>Buy a scale. Cups fib.</replacement>" : "<replacement>I bake on Mondays. It takes about five hours, and most of that is waiting.</replacement>") });
  const a = ask(app, "Monday", at(TEXT, "I bake on Sundays. It takes about five hours, and most of that is waiting."));
  const b = ask(app, "Fib", at(TEXT, "Buy a scale. Cups lie."));
  await until(() => [a, b].every((id) => app.S().edits[id].status === "ready"), "both answers");
  assert.deepEqual(app.desk.readyIn("d").map((e) => e.id), [a, b]);
  assert.equal(app.desk.acceptAll([a, b]), 2);
  assert.equal(textOf(app), TEXT.replace("Sundays", "Mondays").replace("Cups lie", "Cups fib"));
  await tick(5);
  assert.equal((await app.library.pastEdits("d")).length, 2);
});

test("an accepted change can be undone after it has been saved, by button or by keyboard", async () => {
  const app = await desk({ seed: seed(), open: "d", reply: () => `<replacement>${para.replace("Fridays", "Mondays")}</replacement>` });
  const id = ask(app, "Change the day", at(TEXT, para));
  await until(() => app.S().edits[id]?.status === "ready", "the answer");
  app.desk.accept(id);
  const saved = async () => {
    await until(() => app.S().saving === "saved", "the save");
    // The next thing to happen in the list leaves out what is settled.
    await app.db.set("edits/other", { docId: "z", projectId: "p", open: true, status: "note", from: 0, to: 0, before: "" });
    await until(() => !app.S().edits[id], "the settled change to leave the list");
  };
  app.library.saveNow();
  await saved();
  assert.equal(app.desk.undo(id), true);
  assert.equal(app.library.doc("d").text, TEXT);
  assert.equal(app.S().edits[id].status, "ready");

  app.desk.accept(id);
  app.library.saveNow();
  await saved();
  const { text } = app.library.doc("d");
  const e = app.db.all()[`edits/${id}`];
  app.library.setText("d", TEXT, [{ from: e.from, to: e.to, insert: e.before }]);
  app.desk.undone(id, false);
  assert.equal(app.S().edits[id].status, "ready");
  app.library.setText("d", text, [{ from: e.from, to: e.from + e.before.length, insert: e.after }]);
  app.desk.undone(id, true);
  assert.equal(app.S().edits[id].status, "accepted");
});

test("the words shown as the exact request are the words that go out", async () => {
  const s = seed();
  s["rules/r"] = { text: "No exclamation marks.", where: "all", on: true, order: 0 };
  s["entries/e"] = { projectId: "p", type: "thing", name: "starter", also: [], facts: [{ text: "Is seven years old", quote: "", docId: "", from: 0 }], look: "", send: "named", order: 0 };
  const app = await desk({ seed: s, open: "d", reply: () => "<replacement>x</replacement>" });
  const spot = at(TEXT, para);
  for (const [mode, more] of [["change", { touch: "light", keep: "the rye" }], ["write", { length: "para", inline: false }], ["ask", {}]]) {
    const was = app.sent.length;
    const use = mode === "change" ? { "rule:r": false } : {};
    const { from, to } = aimOf(app.library.doc("d"), { mode, scope: null, at: null, inline: false }, spot);
    const shown = app.desk.exact({ docId: "d", mode, from, to, before: TEXT.slice(from, to), anchor: "", ask: "About the starter", keep: "", use, ...more });
    ask(app, "About the starter", spot, { mode, scope: null, use, ...more });
    await until(() => app.sent.length > was, `the ${mode} request`);
    assert.equal(app.sent.at(-1), shown, mode);
    assert.match(shown, /seven years old/);
  }
});

test("the comparison finds what the long way round changed, and shows the short way changes nothing else", async () => {
  const app = await desk({
    seed: seed(), open: "d",
    reply: (p) => (p.includes("Reply with the full text") ? TEXT.replace("Fridays", "Mondays").replace("about five", "roughly five").replace("Cups lie", "Cups will lie") : `<replacement>${para.replace("Fridays", "Mondays")}</replacement>`),
  });
  await app.lab.run("d", at(TEXT, para), "Change the day");
  const { whole, small } = app.S().lab;
  assert.deepEqual(whole.strays.map((x) => [x.old.trim(), x.new.trim()]), [["about", "roughly"], ["", "will"]]);
  assert.deepEqual(small.strays, []);
  assert.equal(small.after, para.replace("Fridays", "Mondays"));
  assert.equal(textOf(app), TEXT, "neither way changes the document");
  app.lab.stop();
  assert.equal(app.S().lab, null);
});

test("going back to an older text is one step, and locks follow their words", async () => {
  const s = seed();
  s["docs/d"].locks = [{ id: "k", ...at(TEXT, "Cups lie."), quote: "Cups lie." }];
  const app = await desk({ seed: s, open: "d" });
  const older = TEXT.replace("It takes about five hours, and most of that is waiting.", "It takes all day.");
  app.replace("d", older);
  const { text, locks } = app.library.doc("d");
  assert.equal(text, older);
  assert.equal(text.slice(locks[0].from, locks[0].to), "Cups lie.");
  const steps = [];
  app.screen = { docId: "d", apply: (changes) => steps.push(changes) };
  app.replace("d", older);
  assert.equal(steps.length, 0, "nothing to do when it is the same");
  app.replace("d", TEXT);
  assert.equal(steps.length, 1);
});
