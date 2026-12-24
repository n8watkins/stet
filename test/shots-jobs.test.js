import test from "node:test";
import assert from "node:assert/strict";
import { imagePrompt, lookKey, outdated, runTime, shotsCsv, videoPrompt } from "../app/js/engine/shots.js";
import { makeQueue } from "../app/js/engine/jobs.js";

const entries = [
  { id: "1", name: "Oda", also: ["Gran"], look: "71, small, grey braid, green raincoat" },
  { id: "2", name: "Shed", look: "tin roof, one bulb" },
];
const shot = { who: ["Gran"], where: "Shed", size: "close", angle: "low", picture: "Oda holds a dented tin", light: "night, one bulb overhead", action: "She opens it", camera: "slow push in", line: "ODA: It was here", sound: "rain on tin", seconds: 4 };
const look = { entries, style: "Flat colour, thick pencil line" };

test("the image prompt is built from the one place each look is kept", () => {
  assert.equal(
    imagePrompt(shot, look),
    "Close-up, low. Oda holds a dented tin. Oda: 71, small, grey braid, green raincoat. Shed: tin roof, one bulb. Night, one bulb overhead. Flat colour, thick pencil line.",
  );
});

test("the video prompt says only what moves and what is heard", () => {
  const p = videoPrompt(shot);
  assert.equal(p, "She opens it. Camera: slow push in. Spoken: ODA: It was here. Sound: rain on tin.");
  assert.ok(!p.includes("raincoat"));
  assert.ok(videoPrompt({ ...shot, camera: "still" }).includes("The camera stays still."));
});

test("changing the action leaves the look alone; changing the look marks the shot", () => {
  const drawn = { ...shot, lookKey: lookKey(shot, look), sceneHash: "h" };
  assert.equal(outdated({ ...drawn, action: "She drops it" }, { ...look, sceneHash: "h" }), "");
  const recut = { ...look, entries: [{ ...entries[0], look: "71, short white hair" }, entries[1]] };
  assert.match(outdated(drawn, { ...recut, sceneHash: "h" }), /look/);
  assert.match(outdated(drawn, { ...look, sceneHash: "other" }), /scene/);
});

test("running time and the sheet", () => {
  assert.equal(runTime([{ seconds: 4 }, { seconds: 8 }]), "12 s");
  assert.equal(runTime([{ seconds: 60 }, { seconds: 5 }]), "1 min 05 s");
  const csv = shotsCsv([{ ...shot, action: '=SUM(1), "x"' }], look);
  assert.ok(csv.includes(`"'=SUM(1), ""x"""`), csv);
});

const later = () => {
  let go;
  let stop;
  const p = new Promise((a, b) => ([go, stop] = [a, b]));
  return { p, go, stop };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

test("queue: two at a time, higher rank first", async () => {
  const q = makeQueue();
  const started = [];
  const holds = {};
  const add = (name, rank = 0) => {
    holds[name] = later();
    return q.add({ kind: "x", label: name, rank, run: () => (started.push(name), holds[name].p) });
  };
  add("a");
  add("b");
  const c = add("c");
  add("d", 5);
  await tick();
  assert.deepEqual(started, ["d", "a"]);
  holds.d.go(1);
  await tick();
  assert.deepEqual(started, ["d", "a", "b"]);
  holds.a.go();
  holds.b.go();
  await tick();
  holds.c.go("value");
  assert.deepEqual(await c.done, { ok: true, value: "value" });
  assert.equal(q.list().length, 0);
});

test("queue: a waiting job with the same key is replaced", async () => {
  const q = makeQueue({ width: 1 });
  const hold = later();
  q.add({ kind: "x", label: "1", run: () => hold.p });
  await tick();
  const old = q.add({ kind: "check", label: "2", key: "check", run: async () => "old" });
  const fresh = q.add({ kind: "check", label: "3", key: "check", run: async () => "new" });
  assert.equal((await old.done).error.code, "replaced");
  hold.go();
  assert.equal((await fresh.done).value, "new");
});

test("queue: a failure is reported once and never retried", async () => {
  const q = makeQueue();
  let runs = 0;
  const r = await q.add({ kind: "x", label: "x", run: async () => { runs++; throw { code: "upstream_error", message: "m" }; } }).done;
  await tick();
  assert.equal(r.ok, false);
  assert.equal(runs, 1);
  assert.equal((await q.add({ kind: "x", label: "y", run: () => { throw new Error("bug"); } }).done).error.code, "broken");
});

test("queue: a usage limit holds everything back until the writer says go", async () => {
  const q = makeQueue({ width: 1 });
  const a = q.add({ kind: "x", label: "a", run: async () => { throw { code: "rate_limited" }; } });
  let ran = false;
  const b = q.add({ kind: "x", label: "b", run: async () => { ran = true; } });
  await a.done;
  await tick();
  assert.equal(ran, false);
  assert.equal(q.paused.code, "rate_limited");
  q.resume();
  await b.done;
  assert.equal(ran, true);
});

test("queue: stopping a job frees its place and tells the request to stop", async () => {
  const q = makeQueue({ width: 1 });
  let aborted = false;
  const a = q.add({ kind: "x", label: "a", run: ({ signal }) => new Promise((_, no) => signal.addEventListener("abort", () => { aborted = true; no({ code: "cancelled" }); })) });
  const b = q.add({ kind: "x", label: "b", run: async () => 2 });
  await tick();
  q.stop(a.id);
  assert.equal((await a.done).error.code, "cancelled");
  assert.equal(aborted, true);
  assert.equal((await b.done).value, 2);
});
