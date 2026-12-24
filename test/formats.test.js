import test from "node:test";
import assert from "node:assert/strict";
import { readScript, scenes, speakers } from "../app/js/engine/fountain.js";
import { depths, sections, sectionAt, withLines } from "../app/js/engine/outline.js";
import { splitChapters, cleanImport, guessKind, takeTitle, toPlain } from "../app/js/engine/markdown.js";

const SCRIPT = `Title: The Tin
Author: Nobody

INT. SHED - NIGHT

Rain on the roof. ODA lifts the lid.

ODA
(quiet)
It was here.
  
It was.

VALE (O.S.) ^
Look again.

CUT TO:

.THE YARD

!SHE RUNS.

@McRae
Stop!

> THE END <`;

test("fountain: each line gets its part", () => {
  const got = readScript(SCRIPT).filter((l) => l.type !== "blank").map((l) => [l.type, l.text.trim()]);
  assert.deepEqual(got, [
    ["title", "Title: The Tin"],
    ["title", "Author: Nobody"],
    ["scene", "INT. SHED - NIGHT"],
    ["action", "Rain on the roof. ODA lifts the lid."],
    ["cue", "ODA"],
    ["aside", "(quiet)"],
    ["speech", "It was here."],
    ["speech", ""],
    ["speech", "It was."],
    ["cue", "VALE (O.S.) ^"],
    ["speech", "Look again."],
    ["cut-to", "CUT TO:"],
    ["scene", ".THE YARD"],
    ["action", "!SHE RUNS."],
    ["cue", "@McRae"],
    ["speech", "Stop!"],
    ["center", "> THE END <"],
  ]);
});

test("fountain: a loud action line is not a character", () => {
  const types = readScript("INT. A - DAY\n\nBANG! THE DOOR GOES.\n\nHe turns.").filter((l) => l.type !== "blank").map((l) => l.type);
  assert.deepEqual(types, ["scene", "action", "action"]);
});

test("fountain: scenes and speakers", () => {
  assert.deepEqual(scenes(SCRIPT).map((s) => s.title), ["INT. SHED - NIGHT", "THE YARD"]);
  assert.deepEqual(speakers(SCRIPT), ["ODA", "VALE", "McRae"]);
});

test("outline: headings, with the words before the first one", () => {
  const s = "Hello there.\n\n## One\n\ntext\n\n### One point one\n\nmore\n\n## Two\n\nend\n";
  const got = sections(s, "post");
  assert.deepEqual(got.map((x) => [x.title, x.level]), [["Opening", 1], ["One", 2], ["One point one", 3], ["Two", 2]]);
  assert.equal(s.slice(got[1].from, got[1].to), "## One\n\ntext");
  assert.equal(sectionAt(got, s.indexOf("more")).title, "One point one");
});

test("outline: scene breaks when there are no headings, and one part when there is nothing", () => {
  const got = sections("Rain fell on the yard all day long.\n\n***\n\nMorning came.", "prose");
  assert.deepEqual(got.map((x) => x.title), ["Rain fell on the yard all day…", "Morning came."]);
  assert.equal(sections("Just this.", "prose").length, 1);
  assert.equal(sections("", "prose").length, 1);
});

test("outline: a summary line goes old when its part changes", () => {
  const a = sections("## One\n\ntext\n\n## Two\n\nend", "post");
  const lines = a.map((s) => ({ title: s.title, hash: s.hash, line: `about ${s.title}` }));
  const b = withLines(sections("## One\n\ntext changed\n\n## Two\n\nend", "post"), lines);
  assert.deepEqual(b.map((s) => [s.line, s.old]), [["about One", true], ["about Two", false]]);
});

test("import: a Google Docs export", () => {
  const raw = "\uFEFF# **Quiet tools**\r\n\r\nMost tools shout\\. Mine \\- I hope \\- won’t\\!  \r\n\r\n## **Why** {#why}\r\n\r\n*\\[Diagram: a loop\\]*\r\n\r\n** **\r\n\r\n![][image1]\r\n\r\n[image1]: <data:image/png;base64,AAAA>\r\n";
  assert.equal(cleanImport(raw), "# Quiet tools\n\nMost tools shout. Mine - I hope - won’t!\n\n## Why\n\n*[Diagram: a loop]*");
});

test("import: a Notion page", () => {
  const raw = `<page url="x"><properties>{"title":"T"}</properties><content>\n<b>Chapter 1</b><br />Rain fell.<p />\n<quote>Old song</quote>\n<i>Then</i> it stopped.\n</content></page>`;
  const got = cleanImport(raw);
  assert.ok(got.startsWith("## Chapter 1\n\nRain fell."), got);
  assert.ok(got.includes("> Old song"));
  assert.ok(got.includes("*Then* it stopped."));
  assert.ok(!got.includes("<"));
});

test("import: paragraphs parted by one return get a blank line; hand-wrapped lines are joined", () => {
  const long = "This is a paragraph that runs well past the width of any line that a person would wrap by hand, so it is one.";
  assert.equal(cleanImport(`${long}\n${long}\n${long}`), [long, long, long].join("\n\n"));
  const wrapped = "This line was wrapped by hand at about seventy characters wide,\nand so was this one, which ends the paragraph right about here.\n\nA second paragraph that is also wrapped by hand at that same width\nand then it ends.";
  assert.equal(cleanImport(wrapped).split("\n").length, 3);
});

test("import: lists and poems keep their lines", () => {
  const s = "Things:\n\n- one\n- two\n\nRoses are red\nviolets are not";
  assert.equal(cleanImport(s), s);
});

test("import: a script keeps its spacing", () => {
  assert.equal(cleanImport("INT. A - DAY\r\n\r\nODA\r\nYes.\r\n  \r\nNo.  \r\n", "script"), "INT. A - DAY\n\nODA\nYes.\n  \nNo.");
});

test("guessing the kind, and lifting the title", () => {
  assert.equal(guessKind("INT. A - DAY\n\nx\n\nEXT. B - DAY\n\ny"), "script");
  assert.equal(guessKind("## Hi\n\ntext"), "post");
  assert.equal(guessKind("Rain fell."), "prose");
  assert.deepEqual(takeTitle("# The *Tin*\n\nRain."), { title: "The Tin", text: "Rain." });
  assert.deepEqual(takeTitle("## Not a title\n\nRain."), { title: "", text: "## Not a title\n\nRain." });
});

test("plain text for X", () => {
  assert.equal(
    toPlain("## Why\n\nI **really** mean *it*, see [the post](https://x.test/a) and snake_case_name.\n\n* one"),
    "Why\n\nI really mean it, see the post (https://x.test/a) and snake_case_name.\n\n- one",
  );
});

test("import: a chapter title in bold becomes a heading, at the level the others use", () => {
  const t = cleanImport("**Chapter One: Rain**\n\nIt rained.\n\n**Not a chapter**\n\n### Chapter Two\n\nIt stopped.");
  assert.equal(t, "### Chapter One: Rain\n\nIt rained.\n\n**Not a chapter**\n\n### Chapter Two\n\nIt stopped.");
});

test("splitting a book into chapters", () => {
  const book = "# The Tin\n\nFor nobody.\n\n## Chapter One\n\nA.\n\n### Later\n\nB.\n\n## Chapter Two\n\nC.";
  assert.deepEqual(splitChapters(book).map((c) => [c.title, c.text]), [["Opening", "# The Tin\n\nFor nobody."], ["Chapter One", "A.\n\n### Later\n\nB."], ["Chapter Two", "C."]]);
  assert.deepEqual(splitChapters("## Only one\n\nA"), []);
  assert.deepEqual(splitChapters("No headings here."), []);
});

test("the outline goes in by nesting, not by the size of the heading", () => {
  const at = (text) => depths(sections(text, "post"));
  assert.deepEqual(at("### Subtitle\n\na\n\n### Short\n\nb\n\n## One\n\nc\n\n### Inside\n\nd\n\n## Two\n\ne"), [0, 0, 0, 1, 0]);
  assert.deepEqual(at("# A\n\na\n\n### B\n\nb\n\n## C\n\nc"), [0, 1, 1]);
});
