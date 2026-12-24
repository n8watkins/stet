import test from "node:test";
import { corrections } from "../app/js/engine/learn.js";
import assert from "node:assert/strict";
import { grow, lostFacts, sortFound } from "../app/js/engine/world.js";
import { toBook, toFile, toHtml } from "../app/js/engine/export.js";
import { label } from "../app/js/engine/prompts.js";

const docs = [{ id: "a", kind: "prose", text: "Oda is 71 and keeps bees.\n\nHer son Vale lives by the road." }];
const { at } = label(docs);
const entries = [{ id: "1", name: "Oda", also: ["Gran"], facts: [{ text: "Is 71." }] }];

test("world: facts join the entry they belong to, by any of its names", () => {
  const r = sortFound(
    [
      { type: "person", name: "Gran", also: ["Mrs. Vale"], facts: [{ text: "is 71", quote: "Oda is 71", p: "1" }, { text: "Keeps bees", quote: "keeps bees", p: "1" }], look: "small" },
      { type: "person", name: "Vale", also: [], facts: [{ text: "Is Oda's son", quote: "Her son Vale", p: "2" }, { text: "Is 40", quote: "Vale, forty", p: "2" }], look: "" },
    ],
    entries, docs, at,
  );
  assert.deepEqual(r.more.map((m) => [m.id, m.facts.map((f) => f.text), m.also, m.look]), [["1", ["Keeps bees"], ["Mrs. Vale"], "small"]]);
  assert.deepEqual(r.fresh.map((e) => [e.name, e.facts.length]), [["Vale", 1]]);
  assert.equal(r.dropped, 1);
  assert.equal(grow(entries[0], r.more[0]).facts.length, 2);
});

test("world: a fact is marked when the words it came from are gone", () => {
  const e = { facts: [{ text: "Keeps bees", quote: "keeps bees" }, { text: "Mine, not from the text" }] };
  assert.equal(lostFacts(e, docs).length, 0);
  assert.equal(lostFacts(e, [{ ...docs[0], text: "Oda is 71 and keeps goats." }]).length, 1);
});

test("html: headings, lists, links, quotes and emphasis", () => {
  const html = toHtml(`## A **b**\n\nOne *two* [three](https://example.com/a?b=1&c=2).\n\n- x\n- y\n\n1. z\n\n> Quoted\n\n---\n\nEnd`);
  assert.equal(
    html,
    `<h2>A <strong>b</strong></h2>\n<p>One <em>two</em> <a href="https://example.com/a?b=1&amp;c=2">three</a>.</p>\n<ul>\n<li>x</li>\n<li>y</li>\n</ul>\n<ol>\n<li>z</li>\n</ol>\n<blockquote><p>Quoted</p></blockquote>\n<hr>\n<p>End</p>`,
  );
});

test("html: nothing in the text can become a tag or a script link", () => {
  const html = toHtml(`<img src=x onerror=alert(1)> [a](javascript:alert(1)) [b](https://x.y/"onmouseover="z) \`<b>\` 5 * 3 * 2`);
  assert.ok(!/<img|href="javascript|<b>/.test(html), html);
  assert.ok(!/" ?onmouseover="/.test(html), html);
  assert.ok(html.includes("5 * 3 * 2"));
});

test("files", () => {
  assert.deepEqual(toFile({ title: "The Tin!", kind: "post", text: "Hi\n" }), { name: "the-tin.md", data: "# The Tin!\n\nHi\n" });
  assert.equal(toFile({ title: "", kind: "script", text: "INT. X - DAY" }).data, "Title: Untitled\n\nINT. X - DAY\n");
  assert.equal(toBook("B", [{ title: "1", kind: "prose", text: "a" }, { title: "2", kind: "prose", text: "b" }]).data, "# 1\n\na\n\n\n# 2\n\nb\n");
});

test("corrections: finds text Claude wrote that the writer reworded since", () => {
  const doc = { id: "a", kind: "post", text: "Something else entirely about the weather in the north of the country.\n\nTests catch the bugs you thought of, and your users will happily catch the rest." };
  const edits = [
    { docId: "a", after: "Tests catch the bugs you thought of. Users, however, will inevitably catch the rest.", at: 2 },
    { docId: "a", after: "Something else entirely about the weather in the north of the country.", at: 1 },
    { docId: "gone", after: "Tests catch the bugs you thought of.", at: 3 },
  ];
  assert.deepEqual(corrections(edits, [doc]), [{ was: edits[0].after, now: "Tests catch the bugs you thought of, and your users will happily catch the rest." }]);
});
