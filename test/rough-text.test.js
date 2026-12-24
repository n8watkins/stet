// Writing with code, tables, links and odd marks in it, and answers that
// aren't quite in the form asked for. Each case here once went wrong.

import test from "node:test";
import assert from "node:assert/strict";
import { cleanImport } from "../app/js/engine/markdown.js";
import { blocks, countWords, findQuote, sentences } from "../app/js/engine/text.js";
import { readConflicts, readEdit, readNew, readWorld } from "../app/js/engine/parse.js";
import { breaks, readCheck } from "../app/js/engine/rules.js";
import { sections } from "../app/js/engine/outline.js";
import { toHtml } from "../app/js/engine/export.js";
import { readIn } from "../app/js/app/shelf.js";
import { desk, doc, project, until } from "./help.js";

const F = "```";
const split = (s) => sentences(s).map((x) => x.text);
const whole = (text, reply, kind = "post") => readEdit(reply, { text, from: 0, to: text.length, kind })?.after ?? null;

test("bringing text in leaves code, tables and scene breaks alone", () => {
  const code = `Match it with \`/\\.js$/\`, inside a \`<b>\` tag.\n\n${F}html\n<p>Hello</p>\n\n\n<b>x</b>\n${F}\n\n___\n\nEnd.`;
  assert.equal(cleanImport(code), code);
  assert.equal(cleanImport("One\n\n*****\n\nTwo\n\n** **\n\nThree"), "One\n\n*****\n\nTwo\n\nThree");
  const wide = (n) => `| ${"name ".repeat(n).trim()} | ${"value ".repeat(n).trim()} |`;
  const wrapped = `This paragraph has been wrapped by hand at a width that is quite usual in\nsource files, so its lines have to be joined up again when it comes in, and\nnothing else in the file ought to move when that happens to these lines.\n\n${F}python\nfor name in sorted(os.listdir(source_directory)):  # each file\n    shutil.copy(name, destination_directory_for_everything)\n${F}\n\n${wide(5)}\n${wide(5)}\n${wide(6)}`;
  const got = cleanImport(wrapped);
  assert.ok(got.startsWith("This paragraph has been wrapped by hand at a width that is quite usual in source files, so"));
  assert.equal(got.slice(got.indexOf(F)), wrapped.slice(wrapped.indexOf(F)));
  const long = `${"A long paragraph with plenty of words in it. ".repeat(6).trim()}\n${"Another one, just as long as the last. ".repeat(6).trim()}\n${wide(9)}\n${wide(9)}\n${wide(9)}`;
  assert.equal(cleanImport(long).split("\n\n").length, 2);
});

test("a block of code is one paragraph, and nothing in it is a heading", () => {
  const post = `# My post\n\n## Install\n\n${F}bash\n# get the code\ngit clone x\n\n# build it\nmake\n${F}\n\nThen:\n\n## Use\n\nRun it.`;
  assert.equal(readIn(post, "post.md").map((d) => d.title).join(), "Install,Use");
  const { text } = readIn(post, "post.md", { split: false })[0];
  assert.deepEqual(sections(text, "post").map((s) => s.title), ["Install", "Use"]);
  assert.ok(blocks(text, "post").some((b) => b.text.startsWith(F) && b.text.endsWith(F)));
  assert.ok(toHtml(text).includes("<pre><code># get the code\ngit clone x\n\n# build it\nmake</code></pre>"));
  // A fence that never closes is only a line.
  assert.equal(blocks(`a\n\n${F}\n\nb\n\nc`, "post").length, 4);
});

test("copied formatting: lists inside lists, counting on, brackets in links, escaped signs", () => {
  assert.equal(toHtml("- a\n  - b\n  - c\n- d").replace(/\n/g, ""), "<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul>");
  assert.equal(toHtml("1. a\n2. b\n\nBetween.\n\n3. c").replace(/\n/g, ""), '<ol><li>a</li><li>b</li></ol><p>Between.</p><ol start="3"><li>c</li></ol>');
  assert.equal(toHtml("5 \\* 3 [x](https://e.org/a_(b))"), '<p>5 * 3 <a href="https://e.org/a_(b)">x</a></p>');
});

test("sentences end where they end, whatever marks are around them", () => {
  assert.deepEqual(split("“So.” *Why now?* she thought. See [it](https://x.com/find?q=a.b) today."), ["“So.” *Why now?* she thought.", "See [it](https://x.com/find?q=a.b) today."].flatMap((s) => (s.startsWith("“So.”") ? ["“So.”", "*Why now?* she thought."] : [s])));
  assert.deepEqual(split("**It works.** Then it stops."), ["**It works.**", "Then it stops."]);
  assert.deepEqual(split("It fell by half.[^1] Nobody knew."), ["It fell by half.[^1]", "Nobody knew."]);
  assert.deepEqual(split("“No. I have work.” See No. 7 for more."), ["“No.", "I have work.”", "See No. 7 for more."]);
  assert.equal(countWords("In [the report](https://www.example.com/blog/2024/05/how-we-cut-costs) today"), 4);
});

test("a quote is found when a model retypes its signs, and only then", () => {
  assert.ok(findQuote("She said “not today” and shut the door.", "She said 'not today' and shut the door"));
  assert.ok(findQuote("He waited -- for an hour.", "He waited — for an hour"));
  assert.ok(findQuote("The kit from the shop arrives on Tuesday.", "The kit [...] arrives on Tuesday"));
  assert.equal(findQuote("The kit arrives on Tuesday.", "The kit arrives on Monday"), null);
  assert.equal(readConflicts('<conflict><title>t</title><a p="1">Barnes &amp; Noble closed</a><b p="2">it opened</b><why>w</why></conflict>')[0].a.quote, "Barnes & Noble closed");
  assert.equal(readWorld('<entry type="person"><name>Oda</name><fact p="1" quote="She said &quot;not today&quot; and left">Refused</fact></entry>')[0].facts[0].quote, 'She said "not today" and left');
});

test("an answer in a muddled form is turned down", () => {
  const three = "One.\n\nTwo.\n\nThree.";
  assert.equal(whole(three, "<replacement>\nFirst try.\n</replacement>\nWait. Corrected:\n<replacement>\nSecond.\n</replacement>"), null);
  assert.equal(whole("One.", "I'll put the text in <replacement> tags.\n<replacement>\nNew.\n</replacement>"), null);
  assert.equal(whole(three, '<para id="1">\nOne new.\n<para id="2">\nTwo new.\n</para>'), null);
  assert.equal(whole(three, '<para id="1">\nOne new.\n</para>\n<para id="2">\nTwo new.'), null);
  assert.equal(readNew("<new>a</new> or <new>b</new>"), null);
});

test("writing about the tags themselves comes through", () => {
  const text = "First.\n\nWe ask for `<replacement>x</replacement>` back.\n\nLast.";
  assert.equal(whole(text, '<para id="2">\nWe always ask for `<replacement>x</replacement>` back.\n</para>'), text.replace("We ask", "We always ask"));
});

test("an item keeps its place in the list, and code that was asked for stays code", () => {
  const list = "- Fruit\n  - old apples\n  - pears\n- Veg";
  const from = list.indexOf("  - old");
  assert.equal(readEdit("<replacement>\n  - new apples\n</replacement>", { text: list, from, to: from + 14, kind: "post" }).after, "  - new apples");
  assert.equal(whole(list, '<para id="2">\n- new apples\n</para>'), list.replace("old", "new"));
  assert.equal(whole("Run npm install.", `<replacement>\n${F}bash\nnpm install\n${F}\n</replacement>`), `${F}bash\nnpm install\n${F}`);
  assert.equal(readNew("<new>\nWrite `&lt;b&gt;` for a tag &amp; more\n</new>").after, "Write `&lt;b&gt;` for a tag & more");
  assert.equal(whole("Hello there.", `<replacement>\n${F}markdown\nHello.\n${F}\n</replacement>`), "Hello.");
});

test("a rule that limits or protects isn't read as a ban", () => {
  for (const r of ["Never start a sentence with “And”.", "No more than one em dash per paragraph", "Don't put spaces around em dashes.", "Don't remove em dashes", "Never cut the word “maybe” from my sentences", "Don’t say “very” more than once a page.", "No em dashes in dialogue"]) assert.equal(readCheck(r), null, r);
  for (const r of ["No em dashes.", "Never use “radio”.", "Avoid exclamation marks", "Don't write “delve”"]) assert.equal(readCheck(r)?.type, "absent", r);
  const two = readCheck("No em dashes. Keep sentences under 5 words.");
  assert.equal(breaks("This one has rather too many words. A dash — here.", two).length, 2);
  assert.deepEqual(breaks("Acme™ ↔ © fine 🙂", readCheck("No emoji")).length, 1);
  assert.deepEqual(breaks("![chart](https://a.b/c!d) and `a!` are fine", readCheck("No exclamation marks")), []);
});

test("an idea's places show only words that are in the text", async () => {
  const d = doc("p", "The shop is blue.\n\nThe van is red.\n\nIt opens at nine.");
  const app = await desk({
    seed: { "projects/p": project(), "docs/d": d }, open: "d",
    reply: () => '<place p="2"><quote>her bakery van</quote><why>w</why><change>Make it a boat.</change></place><place p="1"><quote>It opens at nine</quote><why>w</why><change>Noon.</change></place>',
  });
  await app.desk.findPlaces("doc", "a boat");
  const { list } = app.S().places;
  assert.deepEqual(list.map((x) => [x.before, x.quote, x.on]).sort(), [["It opens at nine.", "It opens at nine", true], ["The van is red.", "", false]]);
});

test("putting somebody new in a shot doesn't make it out of date", async () => {
  const shot = { projectId: "p", docId: "d", scene: "S", order: 0, who: ["Oda"], where: "pier", picture: "x", seconds: 3 };
  const app = await desk({
    seed: { "projects/p": project({ story: true }), "docs/d": doc("p", "Text."), "entries/o": { projectId: "p", type: "person", name: "Oda", also: [], facts: [], look: "tall" }, "entries/v": { projectId: "p", type: "person", name: "Vale", also: [], facts: [], look: "short" }, "shots/s": shot },
    open: "d", reply: () => "<who>Oda; Vale</who>",
  });
  app.board.stands(app.S().shots.s);
  const stale = () => app.board.stale(app.S().shots.s, null, app.board.look("p"));
  assert.equal(stale(), "");
  const was = await app.board.change("s", "put Vale in too");
  assert.deepEqual(app.S().shots.s.who, ["Oda", "Vale"]);
  assert.equal(stale(), "");
  app.board.keep("s", was);
  assert.deepEqual([app.S().shots.s.who, stale()], [["Oda"], ""]);
  app.library.put("entries/o", { look: "taller" });
  assert.notEqual(stale(), "");
  app.board.keep("s", { who: ["Vale"] });
  assert.notEqual(stale(), "");
  await until(() => true);
});
