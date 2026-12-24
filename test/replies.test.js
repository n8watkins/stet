import test from "node:test";
import assert from "node:assert/strict";
import { readConflicts, readEdit, readMap, readNew, readPlaces, readRemarks, readRules, readShotChange, readShots, readWorld } from "../app/js/engine/parse.js";
import { checkPrompt, editPrompt, findPrompt, label, paras, writePrompt } from "../app/js/engine/prompts.js";
import { gather } from "../app/js/engine/context.js";
import { fit, pairKey, stillThere, verify } from "../app/js/engine/findings.js";

const TEXT = "## A\n\nOne line here. It may rain.\n\nTwo is a line.\n\n- x\n- y\n\nEnd.";
const span = (a, b = a) => ({ text: TEXT, kind: "post", from: TEXT.indexOf(a), to: TEXT.indexOf(b) + b.length });

test("edit: a plain replacement, with the line breaks around it dropped", () => {
  assert.deepEqual(readEdit("<replacement>\nTwo was a line.\n</replacement>\n<note>Past tense.</note>", span("Two is a line.")), { after: "Two was a line.", note: "Past tense." });
});

test("edit: chatter around the form is ignored, and a missing form is refused", () => {
  assert.equal(readEdit("Sure!\n<replacement>ok</replacement>\nHope that helps", span("Two is a line.")).after, "ok");
  assert.equal(readEdit("Two was a line.", span("Two is a line.")), null);
  assert.equal(readEdit("<replacement>\nTwo was a", span("Two is a line.")), null);
  assert.equal(readEdit("<replacement>\n\n</replacement>", span("Two is a line.")), null);
});

test("edit: only a note means the passage was left alone", () => {
  assert.deepEqual(readEdit("<note>This paragraph never mentions it.</note>", span("Two is a line.")), { after: "Two is a line.", note: "This paragraph never mentions it." });
});

test("edit: paragraphs left out of a reply stay exactly as they were", () => {
  const r = readEdit(`<para id="1">\nOne line here. It may snow.\n</para><note></note>`, span("One line", "- y"));
  assert.equal(r.after, "One line here. It may snow.\n\nTwo is a line.\n\n- x\n- y");
});

test("edit: adding, removing and joining paragraphs keeps the spacing of the text", () => {
  const s = span("One line", "- x");
  assert.equal(readEdit(`<add after="3">- between</add>`, s).after, "One line here. It may rain.\n\nTwo is a line.\n\n- x\n- between");
  assert.equal(readEdit(`<para id="2"></para>`, s).after, "One line here. It may rain.\n\n- x");
  assert.equal(readEdit(`<para id="1"/>`, s).after, "Two is a line.\n\n- x");
  assert.equal(readEdit(`<add after="0">Zero.</add>`, s).after.startsWith("Zero.\n\nOne line"), true);
});

test("edit: a paragraph number that doesn't exist means the reply can't be trusted", () => {
  assert.equal(readEdit(`<para id="9">x</para>`, span("One line", "- x")), null);
});

test("edit: escaped signs are put back, unless the writer had them", () => {
  assert.equal(readEdit("<replacement>a &amp; b &lt;c&gt;</replacement>", span("Two is a line.")).after, "a & b <c>");
  const t = { text: "a &amp; b", kind: "post", from: 0, to: 9 };
  assert.equal(readEdit("<replacement>c &amp; d</replacement>", t).after, "c &amp; d");
});

test("new text", () => {
  assert.deepEqual(readNew("<new>\nHello.\n\nBye.\n</new><note> n </note>"), { after: "Hello.\n\nBye.", note: "n" });
  assert.equal(readNew("<new></new>"), null);
});

test("places: known paragraphs only, in order, doubles joined", () => {
  const { at } = label([{ id: "d", text: TEXT, kind: "post" }]);
  const got = readPlaces(
    `<place p="[3]"><quote>Two is</quote><why>w</why><change>Second.</change><sure>maybe</sure></place>
     <place p="p2"><quote>rain</quote><why>w</why><change>First.</change><sure>yes</sure></place>
     <place p="2"><change>Also this.</change></place><place p="77"><change>no</change></place>
     <gap after="6"><why>w</why><change>Write a line.</change></gap>`,
    at,
  );
  assert.deepEqual(got.map((p) => [p.p, p.change, p.sure, Boolean(p.gap)]), [["2", "First. Also this.", true, false], ["3", "Second.", false, false], ["6", "Write a line.", true, true]]);
  assert.deepEqual(readPlaces("<none/>", at), []);
  assert.equal(readPlaces("I couldn't find any.", at), null);
});

test("conflicts and remarks: half-made ones are left out", () => {
  const c = readConflicts(`<conflict><title>Rain</title><a p="2">may rain</a><b p="6">End.</b><why>because</why><fix>f</fix><sure>yes</sure></conflict><conflict><title>x</title><a p="2">q</a><why>y</why></conflict>`);
  assert.equal(c.length, 1);
  assert.deepEqual(c[0].b, { p: "6", quote: "End." });
  assert.deepEqual(readConflicts("<none/>"), []);
  assert.equal(readConflicts("No problems!"), null);
  assert.equal(readRemarks(`<remark p="2"><quote>rain</quote><say>s</say><try>t</try></remark>`)[0].fix, "t");
});

test("map, world, rules", () => {
  const parts = [{ i: 0, title: "A", hash: "h" }];
  assert.deepEqual(readMap(`<line id="0">Rain is likely.</line><line id="4">no</line>`, parts), [{ title: "A", hash: "h", line: "Rain is likely." }]);
  const w = readWorld(`<entry type="person"><name>Oda</name><also>Gran; Mrs. Vale</also><fact p="3" quote="Two is">Is 71</fact><look>small</look></entry><entry type="mood"><name>Fog</name><fact p="1">thick</fact></entry>`);
  assert.deepEqual(w.map((e) => [e.type, e.name, e.also, e.facts.length]), [["person", "Oda", ["Gran", "Mrs. Vale"], 1], ["thing", "Fog", [], 1]]);
  assert.equal(readRules(`<rule n="1"><say>Use short words.</say><why>w</why></rule>`)[0].text, "Use short words.");
});

test("shots", () => {
  const s = readShots(`<shot p="3"><who>Oda; Vale</who><where>Shed</where><size>close</size><picture>Oda holds a tin.</picture><action>She opens it.</action><camera>still</camera><line who="ODA">It was here.</line><seconds>4 seconds</seconds></shot><shot><mood>x</mood></shot>`);
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].who, s[0].line, s[0].seconds], [["Oda", "Vale"], "ODA: It was here.", 4]);
  assert.deepEqual(readShotChange("<camera>slow push in</camera><seconds>5</seconds>"), { camera: "slow push in", seconds: 5 });
  assert.equal(readShotChange("ok"), null);
});

const docs = [
  { id: "a", kind: "prose", title: "One", text: "Oda is 71.\n\nThe kit arrives on Tuesday.\n\nShe waits." },
  { id: "b", kind: "prose", title: "Two", text: "On Monday the kit was already open.\n\nOda, 68, laughed." },
];

test("findings: both quotes must be in the text", () => {
  const { at } = label(docs);
  const raw = [
    { a: { p: "1.2", quote: "arrives on Tuesday" }, b: { p: "2.1", quote: "On Monday the kit was already open" }, why: "w" },
    { a: { p: "1.1", quote: "Oda is 71" }, b: { p: "2.2", quote: "Oda is sixty-eight" }, why: "w" },
    { a: { p: "2.2", quote: "Oda is 71" }, b: { p: "2.2", quote: "Oda, 68" }, why: "wrong label, right words" },
  ];
  const { kept, dropped } = verify(raw, docs, at);
  assert.equal(kept.length, 2);
  assert.equal(dropped, 1);
  assert.equal(kept[1].a.docId, "a");
});

test("findings: a pair already settled isn't raised again, either way round", () => {
  const { at } = label(docs);
  const f = { a: { p: "1.1", quote: "Oda is 71" }, b: { p: "2.2", quote: "Oda, 68" }, why: "w" };
  const [first] = verify([f], docs, at).kept;
  const flipped = { a: f.b, b: f.a, why: "w" };
  assert.equal(verify([flipped], docs, at, new Set([pairKey(first)])).kept.length, 0);
  assert.equal(verify([f, flipped], docs, at).kept.length, 1);
});

test("findings: gone when the quoted words change", () => {
  const { at } = label(docs);
  const [f] = verify([{ a: { p: "1.1", quote: "Oda is 71" }, b: { p: "2.2", quote: "Oda, 68" }, why: "w" }], docs, at).kept;
  assert.ok(stillThere(f, docs));
  assert.equal(stillThere(f, [docs[0], { ...docs[1], text: docs[1].text.replace("68", "71") }]), null);
});

test("what doesn't fit is left out by name, and the changed document always comes first", () => {
  const big = [{ id: "1", text: "x".repeat(500) }, { id: "2", text: "x".repeat(500) }, { id: "3", text: "x".repeat(500) }];
  const r = fit(big, 1300, ["3"]);
  assert.deepEqual([r.read.map((d) => d.id), r.left.map((d) => d.id)], [["1", "3"], ["2"]]);
});

test("when not everything fits, what has most to do with the change is read", () => {
  const filler = "The rain went on over the town and nobody went out. ".repeat(6);
  const docs = ["", "", "The lighthouse keeper sold the lantern.", "", "She lit the lantern."].map((s, i) => ({ id: String(i), title: `Ch ${i}`, text: `${s} ${filler}` }));
  const room = docs.reduce((n, d) => n + d.text.length * 1.08 + 80, 0);
  assert.deepEqual(fit(docs, room, ["0"], "the lantern was stolen").read.length, 5);
  const r = fit(docs, room * 0.65, ["0"], "the lantern was stolen from the lighthouse");
  assert.deepEqual(r.read.map((d) => d.id), ["0", "2", "4"]);
  assert.deepEqual(r.left.map((d) => d.id), ["1", "3"]);
  assert.deepEqual(fit(docs, room * 0.65, ["0"]).read.map((d) => d.id), ["0", "1", "2"]);
});

test("prompts: the change comes after the material, and only switched-on items are in it", () => {
  const doc = { id: "d", projectId: "p", kind: "post", title: "T", text: TEXT };
  const { from, to } = span("Two is a line.");
  const items = gather({ doc, from, to, use: { "rule:2": false } }, { docs: [doc], rules: [{ id: 1, text: "Keep it plain" }, { id: 2, text: "Be loud" }], entries: [] });
  const p = editPrompt({ doc, from, to, ask: "Make it three." }, items);
  assert.ok(p.includes("Keep it plain"));
  assert.ok(!p.includes("Be loud"));
  assert.ok(p.indexOf("<passage>") < p.indexOf("<rules>") && p.indexOf("<rules>") < p.indexOf("<change>"));
  assert.ok(p.includes("<replacement>"));
  assert.ok(!p.includes("partway through"));
  assert.ok(editPrompt({ doc, from: from + 4, to, ask: "x" }, items).includes("partway through"));
});

test("prompts: several paragraphs are numbered, unless the writer wants a rework", () => {
  const doc = { id: "d", projectId: "p", kind: "post", title: "T", text: TEXT };
  const { from, to } = span("One line", "- y");
  assert.equal(paras(TEXT, from, to, "post").length, 4);
  assert.ok(editPrompt({ doc, from, to, ask: "x" }, []).includes(`<para id="4">`));
  assert.ok(!editPrompt({ doc, from, to, ask: "x", touch: "free" }, []).includes("<para"));
  assert.ok(writePrompt({ doc, ask: "x" }, []).includes("<your_text_goes_here/>"));
});

test("prompts: a check after a change asks only about that change", () => {
  const p = checkPrompt({ marked: "[1] x", brief: "b", changes: [{ p: "1", before: "old", after: "new" }], settled: ["It is meant"] });
  assert.ok(p.includes("<before>old</before>") && p.includes("It is meant"));
  assert.ok(!checkPrompt({ marked: "[1] x", brief: "b" }).includes("just_changed"));
  assert.ok(findPrompt({ marked: "[1] x", idea: "i" }).includes("<idea>"));
});

test("a copied quote may hold quotation marks of its own", () => {
  const w = readWorld(`<entry type="person"><name>Oda</name><fact p="4" quote="She said "not today" and shut the door">Shuts the door on him</fact><fact quote='it's late' p='5'>Goes to bed</fact></entry>`);
  assert.deepEqual(w[0].facts.map((f) => [f.quote, f.p]), [['She said "not today" and shut the door', "4"], ["it's late", "5"]]);
});
