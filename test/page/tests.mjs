// What a writer does with the page, one thing at a time.

import assert from "node:assert/strict";

const TICKET = "She sat in the ticket hut";
const SKIPPER = "He had been skipper";
const LATE = "“You’re late,” she said to the radio.";

// ---- getting about -----------------------------------------------------------------

const button = (page, name) => page.getByRole("button", { name, exact: typeof name === "string" });
const press = (page, name) => button(page, name).first().click();
const line = (page, words) => page.locator(".cm-line", { hasText: words });
const tab = (page, name) => page.locator(`.tab.${name}`);
const target = (page) => page.locator(".ask .target").innerText();

async function sample(page) {
  await press(page, "Look around with a sample");
  await line(page, TICKET).waitFor();
}
/** Ask for something and wait until its answer can be decided on. */
async function ask(page, words, where) {
  if (where) await line(page, where).click();
  await page.locator("#ask").fill(words);
  await press(page, "Send");
  await button(page, "Accept").waitFor();
}
const answer = (page, reply) => page.evaluate((r) => (window.fake.reply = () => r), reply);

/** Wait until something about the page or what it saved is true. */
async function until(page, test, arg, what = "that") {
  await page.waitForFunction(test, arg, { polling: 40, timeout: 9000 }).catch(() => {
    throw new Error(`Never saw ${what}`);
  });
}
/** A saved document, by its title. Waits for the page to say everything is saved. */
async function doc(page, title) {
  await page.waitForTimeout(170);
  await page.evaluate(() => dispatchEvent(new Event("pagehide")));
  await until(page, () => document.querySelector(".saved")?.textContent !== "Saving", null, "everything saved");
  return page.evaluate((t) => {
    const hit = [...window.fake.rows].find(([path, body]) => path.startsWith("docs/") && body.title === t);
    return hit && { id: hit[0].slice(5), ...hit[1] };
  }, title);
}
const text = async (page, title = "The 9:40") => (await doc(page, title)).text;
const saved = (page, list) => page.evaluate((l) => [...window.fake.rows].filter(([path]) => path.startsWith(`${l}/`)).map(([path, body]) => ({ id: path.split("/")[1], ...body })), list);
const others = (s, words) => s.split("\n\n").filter((p) => !p.startsWith(words));

export const tests = [];
const test = (name, more, run) => tests.push({ name, ...(run ? more : {}), run: run ?? more });

// ---- changing one passage --------------------------------------------------------------

test("a change touches its own paragraph and nothing else, and Undo puts it back", async ({ page }) => {
  await sample(page);
  const was = await text(page);
  await ask(page, "Cut the last bit.", TICKET);
  assert.equal(await text(page), was, "an answer changes nothing by itself");
  await press(page, "Accept");
  await page.getByText("1 paragraph changed.").waitFor();
  assert.ok((await page.locator(".mk-stand").count()) > 5, "dots run under what stands");
  const now = await text(page);
  assert.notEqual(now, was);
  assert.deepEqual(others(now, "She sat"), others(was, "She sat"));
  await press(page, "Undo");
  assert.equal(await text(page), was);
  await button(page, "Accept").waitFor();
});

test("typing a request straight after a click is about the paragraph that was clicked", async ({ page }) => {
  await sample(page);
  for (const words of [SKIPPER, TICKET, "Then the lamp"]) {
    await line(page, words).click();
    await page.locator("#ask").pressSequentially("x");
    assert.match(await target(page), new RegExp(`^${words}`));
    await page.locator("#ask").fill("");
  }
});

test("a change can be taken in part, and the words left alone get their dots", async ({ page }) => {
  await sample(page);
  await answer(page, "<replacement>“You’re late again,” she told the radio.</replacement>");
  await ask(page, "Sharper", LATE);
  const pieces = page.locator(".paper .change");
  assert.equal(await pieces.count(), 2);
  await pieces.first().click();
  assert.equal(await page.locator(".paper .change.off").count(), 1);
  await press(page, "Accept 1 of 2");
  assert.ok((await text(page)).includes("“You’re late,” she told the radio."));
});

test("Claude can leave a passage as it is, and says why", async ({ page }) => {
  await sample(page);
  await answer(page, "<note>It already does that.</note>");
  await line(page, LATE).click();
  await page.locator("#ask").fill("Make her say it to the radio");
  await press(page, "Send");
  await page.getByText("Claude left this as it is.").waitFor();
  await page.getByText("It already does that.").waitFor();
  await press(page, "Fine");
  assert.equal(await page.locator(".tab-count").count(), 0);
});

test("an answer in the wrong form is turned down and changes nothing", async ({ page }) => {
  await sample(page);
  const was = await text(page);
  await answer(page, "Sure! Here is a better version of the whole story: …");
  await line(page, TICKET).click();
  await page.locator("#ask").fill("Shorter");
  await press(page, "Send");
  await tab(page, "change").waitFor();
  await page.locator(".waiting", { hasText: "Shorter" }).click();
  await page.getByText("couldn’t be used safely").waitFor();
  assert.equal(await text(page), was);
});

test("asking again sends what was wrong the last time", async ({ page }) => {
  await sample(page);
  await ask(page, "Shorter", TICKET);
  await press(page, "Try again");
  await page.locator("#said").fill("Keep the coins");
  await press(page, "Try again");
  await until(page, () => window.fake.sent.length === 2, null, "a second request");
  const second = await page.evaluate(() => window.fake.sent[1]);
  assert.match(second, /Keep the coins/);
  await button(page, "Accept").waitFor();
});

test("several changes can wait while the writing goes on, and still land where they belong", async ({ page }) => {
  await sample(page);
  for (const words of [SKIPPER, TICKET]) {
    await line(page, words).click();
    await page.locator("#ask").fill("Cut the last bit.");
    await press(page, "Send");
  }
  await line(page, "The last ferry left").click();
  await page.keyboard.press("Home");
  await page.keyboard.type("It was raining. ");
  await until(page, () => document.querySelector(".tab.change .tab-count")?.textContent === "2", null, "two answers ready");
  await press(page, "Ask for something else");
  await press(page, "Accept all");
  const now = await text(page);
  assert.ok(now.startsWith("It was raining. The last ferry left at 9:40"));
  assert.ok(!now.includes("changed its mind") && !now.includes("was swim"));
  assert.ok(now.includes("Eleven passengers out, four back.\n\n“You’re late,”"));
});

// ---- notes, locks, ideas -------------------------------------------------------------------

test("a note stays on its passage until it is sent", async ({ page }) => {
  await sample(page);
  await line(page, SKIPPER).click();
  await page.locator("#ask").fill("Cut the last bit.");
  await press(page, "Keep as a note");
  await page.getByText("Kept as a note").waitFor();
  assert.equal(await page.evaluate(() => window.fake.sent.length), 0);
  assert.equal(await page.locator(".mk-note").count() > 0, true);
  await page.reload();
  await page.locator(".waiting", { hasText: "Cut the last bit." }).waitFor();
  await press(page, "Send it");
  await until(page, () => document.querySelector(".tab.change .tab-count")?.textContent === "1", null, "the answer");
});

test("locked words can't be typed over, and an answer that changes them can't be accepted", async ({ page }) => {
  await sample(page);
  const was = await text(page);
  await line(page, "I’m consistent").click({ clickCount: 3 });
  await page.keyboard.press("Control+Shift+L");
  await page.getByText("Locked.").waitFor();
  await line(page, "I’m consistent").click({ clickCount: 3 });
  await page.keyboard.type("No");
  await page.getByText("Those words are locked.").waitFor();
  assert.equal(await text(page), was);
  await page.evaluate(() => (window.fake.reply = () => "<replacement>“Always,” said Kesh.</replacement>"));
  await page.locator("#ask").fill("Shorter");
  await press(page, "Send");
  await page.getByText("This would change a line you locked").waitFor();
  assert.ok(await button(page, "Accept").isDisabled());
  assert.match(await page.evaluate(() => window.fake.sent.at(-1)), /consistent/);
});

test("undoing doesn't reach into a locked line either", async ({ page }) => {
  await sample(page);
  await line(page, "Then the lamp").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" It thundered.");
  await line(page, "It thundered.").click({ clickCount: 3 });
  await page.keyboard.press("Control+Shift+L");
  await page.getByText("Locked.").waitFor();
  await page.keyboard.press("Control+Z");
  await page.getByText("Those words are locked.").waitFor();
  assert.match(await text(page), /went out\. It thundered\.$/);
  await press(page, "Unlock");
  await line(page, "It thundered.").click();
  await page.keyboard.press("Control+Z");
  assert.match(await text(page), /went out\.$/);
});

test("the text can be copied out for another place, or saved as a file", async ({ page }) => {
  await sample(page);
  await press(page, "More for this document");
  const names = await page.locator(".menu-list button").allInnerTexts();
  assert.ok(names.some((n) => /^Copy/.test(n)) && names.some((n) => /^Download/.test(n)), names.join(", "));
  await page.locator(".menu-list button", { hasText: /^Copy/ }).first().click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /The last ferry left at 9:40/);
  await press(page, "More for this document");
  await page.locator(".menu-list button", { hasText: /^Download/ }).first().click();
  await until(page, () => window.fake.saved.length === 1, null, "the file");
});

test("a changed idea is looked for in every document, and each place gets its own edit", async ({ page }) => {
  await sample(page);
  await page.getByRole("radio", { name: "Whole story" }).click();
  await page.locator("#ask").fill("The radio is broken from the start.");
  await press(page, "Find the places");
  await page.locator(".place").first().waitFor();
  const found = await page.locator(".place").count();
  assert.ok(found >= 2);
  assert.ok((await page.locator(".places-doc").count()) >= 2, "places in more than one document");
  assert.equal((await saved(page, "edits")).length, 0);
  for (const box of await page.locator(".place .tick input").all()) if (await box.isChecked()) await box.uncheck({ force: true });
  await page.locator(".place .tick input").first().check({ force: true });
  await press(page, "Make 1 edit");
  await until(page, () => document.querySelector(".tab.change .tab-count")?.textContent === "1", null, "one answer");
  assert.equal((await saved(page, "edits")).length, 1);
});

test("a question is answered beside the text and changes nothing", async ({ page }) => {
  await sample(page);
  const was = await text(page);
  await page.getByRole("radio", { name: "Ask" }).click();
  await page.locator("#ask").fill("Is Kesh older?");
  await press(page, "Ask");
  await page.locator(".said").waitFor();
  await page.locator(".answer .actions").waitFor();
  assert.equal(await text(page), was);
  assert.equal((await saved(page, "edits")).length, 0);
});

test("new text goes in after the paragraph, with room around it", async ({ page }) => {
  await sample(page);
  await answer(page, "<new>\nThe kettle clicked off.\n</new>");
  await line(page, "I’m consistent").click();
  await page.getByRole("radio", { name: "Write" }).click();
  await page.locator("#ask").fill("The kettle");
  await press(page, "Write it");
  await press(page, "Accept");
  assert.ok((await text(page)).includes("“I’m consistent,” said Kesh.\n\nThe kettle clicked off.\n\nHe had been skipper"));
});

// ---- reading the rest ------------------------------------------------------------------------

test("after a change is accepted, the rest is read by itself and a conflict shows both places", async ({ page }) => {
  await sample(page);
  await ask(page, "Shorter", SKIPPER);
  await press(page, "Accept");
  await tab(page, "checks").locator(".tab-count").waitFor({ timeout: 9000 });
  await page.getByText(/^Read 3 documents, [\d,]+ words: 1 conflict\./).waitFor();
  await press(page, "See the conflict");
  assert.equal(await page.locator(".finding .side").count(), 2);
  assert.ok((await page.locator(".mk-flag").count()) > 0);
  await page.locator(".finding .side").nth(1).getByRole("button", { name: "Change this one" }).click();
  await button(page, "Accept").waitFor();
  await until(page, () => document.querySelector(".cm-content")?.textContent.includes("blue hull"), null, "the other document");
  await press(page, "Accept");
  await until(page, () => ![...window.fake.rows.keys()].some((k) => k.startsWith("findings/")), null, "the finding cleared");
});

test("what is left as it is stays put away, and can be raised again", async ({ page }) => {
  await sample(page);
  await tab(page, "checks").click();
  await press(page, "Read the whole story now");
  await page.locator(".finding").waitFor();
  await press(page, "Leave it as it is");
  assert.equal(await page.locator(".finding").count(), 0);
  await press(page, /^Left as is/);
  await press(page, "Raise it again");
  await page.locator(".finding").waitFor();
});

test("facts are read out with their sources, and only kept once ticked", async ({ page }) => {
  await sample(page);
  const before = (await saved(page, "entries")).length;
  await answer(page, '<entry type="thing"><name>the log</name><also></also><fact p="1.6" quote="the log was the one thing on the pier that didn’t lie">Never lies</fact><fact p="1.6" quote="words that are nowhere">Made up</fact></entry>');
  await tab(page, "context").click();
  await press(page, /^Read them out/);
  await page.getByText("1 fact was thrown out").waitFor();
  assert.equal((await saved(page, "entries")).length, before);
  await press(page, "Keep 1");
  await until(page, (n) => [...window.fake.rows.keys()].filter((k) => k.startsWith("entries/")).length === n + 1, before, "the new entry");
  await page.locator(".entry", { hasText: "the log" }).click();
  await press(page, "Show it in the text");
  await page.locator(".mk-flash").first().waitFor();
});

test("a rule goes along with the next request, and code checks the answer for it", async ({ page }) => {
  await sample(page);
  await tab(page, "context").click();
  await page.getByRole("radio", { name: "Rules" }).click();
  await page.locator("#new-rule").fill("Never use “radio”.");
  await press(page, "Add");
  await tab(page, "change").click();
  await answer(page, "<replacement>“Late,” she told the radio, and the radio sulked.</replacement>");
  await ask(page, "More bite", LATE);
  assert.match(await page.evaluate(() => window.fake.sent.at(-1)), /Never use “radio”/);
  await page.getByText("It breaks one of your rules: Never use “radio”.").waitFor();
});

test("what a request sends can be read before it goes, and switched off", async ({ page }) => {
  await sample(page);
  await line(page, SKIPPER).click();
  await press(page, "See the list");
  await page.locator("#ask").fill("Shorter");
  const odd = page.locator(".sent", { hasText: "Say what people do" });
  await odd.locator("input").uncheck({ force: true });
  await press(page, "See the exact request");
  const shown = await page.locator(".exact pre").innerText();
  assert.ok(!shown.includes("Say what people do") && shown.includes("No em dashes."));
  await press(page, "Send");
  await button(page, "Accept").waitFor();
  const sent = await page.evaluate(() => window.fake.sent.at(-1));
  assert.equal(sent.replace(/\s+/g, " ").trim(), shown.replace(/\s+/g, " ").trim(), "what was shown is what was sent");
});

// ---- shots -----------------------------------------------------------------------------------

test("a scene becomes shots, and changing one leaves the others alone", async ({ page }) => {
  await sample(page);
  await page.locator(".docs .doc", { hasText: "Cold open" }).click();
  await press(page, "Shots");
  await press(page, "Break it into shots");
  await page.locator(".shot").nth(3).waitFor();
  const before = await saved(page, "shots");
  assert.equal(before.length, 4);
  const first = page.locator(".shot").first();
  await first.getByRole("button", { name: "Change this shot" }).click();
  await first.locator(".shot-ask textarea").fill("From below");
  await first.getByRole("button", { name: "Change it" }).click();
  await page.getByText("Shot 1 changed: angle.").waitFor();
  await until(page, () => [...window.fake.rows].some(([k, v]) => k.startsWith("shots/") && v.angle === "low"), null, "the new angle");
  const after = await saved(page, "shots");
  const changed = after.filter((s) => JSON.stringify(s) !== JSON.stringify(before.find((b) => b.id === s.id)));
  assert.deepEqual(changed.map((s) => s.angle), ["low"]);
  await first.getByRole("button", { name: "Copy image prompt" }).click();
  await first.getByRole("button", { name: "Copied" }).waitFor();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(prompt, /Hand-drawn 2D anime/);
  assert.match(prompt, /black hair cut at the jaw/);
  await press(page, "Download as a spreadsheet");
  await until(page, () => window.fake.saved.length === 1, null, "the download");
});

// ---- bringing in, keeping, going back -----------------------------------------------------------

const BOOK = `# Chapter 1: Salt\n\nThe **bell** rang twice.\n\n# Chapter 2: Rope\n\nNobody came.`;

test("a pasted book becomes one document for each chapter", async ({ page }) => {
  await page.getByText("A story").click();
  await page.locator("#project-name").fill("Salt");
  await page.locator("#bring").fill(BOOK);
  await page.getByText("2 chapters found").waitFor();
  await press(page, "Start");
  await page.locator(".docs .doc").nth(1).waitFor();
  const docs = await saved(page, "docs");
  assert.deepEqual(docs.map((d) => [d.kind, d.text]).sort(), [["prose", "Nobody came."], ["prose", "The **bell** rang twice."]]);
});

test("a formatted paste comes in as Markdown", async ({ page }) => {
  await press(page, "Start");
  await page.locator(".cm-content").click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/html", '<h2>Rope</h2><p>One <b>bold</b> word and <a href="https://example.com/x">a link</a>.</p><ul><li>first</li><li>second</li></ul>');
    data.setData("text/plain", "Rope One bold word");
    document.querySelector(".cm-content").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await until(page, () => document.querySelector(".cm-content").textContent.includes("second"), null, "the pasted text");
  await page.locator("#title").fill("Pasted");
  assert.equal(await text(page, "Pasted"), "## Rope\n\nOne **bold** word and [a link](https://example.com/x).\n\n- first\n- second");
});

test("everything is still there after a reload, and an old change can be taken out", async ({ page }) => {
  await sample(page);
  const was = await text(page);
  await ask(page, "Shorter", TICKET);
  await press(page, "Accept");
  const now = await text(page);
  await page.reload();
  await line(page, TICKET).waitFor();
  assert.equal(await text(page), now);
  await press(page, "History");
  await page.locator(".past button").first().click();
  await press(page, "Take it back out");
  await line(page, "changed its mind").waitFor();
  assert.equal(await text(page), was);
});

test("an older version can be compared and brought back", async ({ page }) => {
  await sample(page);
  const was = await text(page);
  await press(page, "History");
  await page.locator("#version-name").fill("Before the storm");
  await press(page, "Keep it as it is now");
  await page.locator(".version", { hasText: "Before the storm" }).waitFor();
  await press(page, "Text");
  await line(page, "Then the lamp").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" It thundered.");
  assert.notEqual(await text(page), was);
  await press(page, "History");
  await page.locator(".version", { hasText: "Before the storm" }).click();
  await press(page, "Bring this version back");
  await press(page, "Press again to bring it back");
  await line(page, "Then the lamp").waitFor();
  assert.equal(await text(page), was);
});

test("two windows on one document keep up with each other, and lose nothing when both are typing", async ({ page, open }) => {
  await sample(page);
  await text(page);
  const other = await open();
  await line(other, "Then the lamp").click();
  await other.keyboard.press("End");
  await other.keyboard.type(" Rain.");
  await line(page, "Then the lamp at the end of the breakwater went out. Rain.").waitFor();
  // Now both at once: whichever copy loses is kept in History.
  await line(page, "The last ferry").click();
  await page.keyboard.press("Home");
  await line(other, "Then the lamp").click();
  await other.keyboard.press("End");
  await Promise.all([page.keyboard.type("Fog. "), other.keyboard.type(" Hail.")]);
  await page.waitForTimeout(1800);
  const kept = [await text(page), ...(await saved(page, "versions")).map((v) => v.text)];
  assert.ok(kept.some((t) => t.startsWith("Fog. ")) && kept.some((t) => t.includes(" Hail.")), "both windows' words are kept somewhere");
  assert.equal(await line(page, "Then the lamp").innerText(), await line(other, "Then the lamp").innerText());
});

// ---- by hand, by voice, by keyboard -----------------------------------------------------------------

test("a change can be asked for and accepted from the keyboard", async ({ page }) => {
  await sample(page);
  await line(page, TICKET).click();
  await page.keyboard.press("Control+K");
  await until(page, () => document.activeElement?.id === "ask", null, "the form ready to type in");
  await page.keyboard.type("Shorter");
  await page.keyboard.press("Control+Enter");
  await button(page, "Accept").waitFor();
  await button(page, "Accept").focus();
  await page.keyboard.press("Enter");
  await page.getByText("1 paragraph changed.").waitFor();
  await line(page, SKIPPER).click();
  await page.keyboard.press("Control+Z");
  await button(page, "Accept").waitFor();
  assert.ok((await text(page)).includes("changed its mind"));
});

test("a request can be spoken", async ({ page }) => {
  await sample(page);
  await press(page, "Speak");
  await until(page, () => document.getElementById("ask").value === "Make it shorter.", null, "the spoken words");
  await press(page, "Stop");
  await button(page, "Speak").waitFor();
});

test("the same request made both ways says what else changed", async ({ page }) => {
  await sample(page);
  await line(page, SKIPPER).click();
  await press(page, "What Claude gets wrong");
  await page.locator("#lab-ask").fill("Cut it by a third.");
  await page.evaluate(() => (window.fake.reply = (p) => (p.includes("Reply with the full text") ? /<piece>\n([\s\S]*?)\n<\/piece>/.exec(p)[1].replace("Odile wrote 9:52", "Odile noted 9:52") : undefined)));
  await press(page, "Ask both ways");
  await page.getByText("Claude also changed 1 place you didn’t mention").waitFor();
  const row = page.locator("tr", { hasText: "Changes outside the passage" });
  assert.deepEqual(await row.locator("td").allInnerTexts(), ["1", "0"]);
});

// ---- where the keyboard and the pointer are left ------------------------------------------------------

/** Two answers waiting, with the first one on the sheet. */
async function two(page) {
  await sample(page);
  for (const where of [TICKET, SKIPPER]) {
    await line(page, where).click();
    await page.locator("#ask").fill("Shorter");
    await press(page, "Keep as a note");
  }
  await press(page, "Send them all");
  await page.getByText("1 of 2").waitFor();
}

test("a double click on Accept decides about one answer, not two", async ({ page }) => {
  await two(page);
  await button(page, "Accept").dblclick();
  await page.waitForTimeout(200);
  assert.equal((await saved(page, "edits")).filter((e) => e.open).length, 1);
});

test("a double click on Reject throws away one answer, not two", async ({ page }) => {
  await two(page);
  await button(page, "Reject").dblclick();
  await page.waitForTimeout(200);
  assert.equal((await saved(page, "edits")).filter((e) => e.open).length, 1);
});

test("after a decision or a question the keyboard stays where the writer was", async ({ page }) => {
  await two(page);
  await button(page, "Accept").focus();
  await page.keyboard.press("Enter");
  await until(page, () => document.activeElement?.matches("#sheet h2"), null, "the next answer's heading in focus");
  await button(page, "More for this document").click();
  await press(page, /^Delete this document/);
  await until(page, () => document.activeElement?.textContent === "Cancel", null, "Cancel in focus first");
  await page.keyboard.press("Enter");
  await until(page, () => document.activeElement?.getAttribute("aria-label") === "More for this document", null, "the menu button in focus again");
  assert.ok(await doc(page, "The 9:40"));
});

test("an answer that arrives while the form is in use waits its turn", async ({ page }) => {
  await sample(page);
  await page.evaluate(() => (window.fake.delay = 900));
  await line(page, TICKET).click();
  await page.locator("#ask").fill("Shorter");
  await press(page, "Send");
  await line(page, SKIPPER).click();
  await page.locator("#ask").click();
  await page.locator(".waiting-list", { hasText: "Ready for you" }).waitFor();
  await page.keyboard.type("And this one");
  assert.equal(await page.locator("#ask").inputValue(), "And this one");
});

test("a half-written request says which document it's about, and can be moved to this one", async ({ page }) => {
  await sample(page);
  await line(page, SKIPPER).click();
  await page.locator("#ask").fill("Shorter");
  const was = await target(page);
  await page.locator(".docs .doc").nth(1).click();
  await page.getByText("This one is about “The 9:40”.").waitFor();
  assert.equal(await target(page), was);
  await press(page, "Ask it here instead");
  assert.notEqual(await target(page), was);
  assert.equal(await page.locator("#ask").inputValue(), "Shorter");
});

test("a list of places stays with its own project", async ({ page }) => {
  await sample(page);
  await page.getByRole("radio", { name: "Whole story" }).click();
  await page.locator("#ask").fill("The lamp is red now.");
  await press(page, "Find the places");
  await page.locator(".place").first().waitFor();
  await button(page, "Change project").click();
  await press(page, "New project");
  await press(page, "Start");
  await page.locator("#ask").waitFor();
  assert.equal(await page.locator(".place").count(), 0);
});

test("a microphone that can't start says so, and a picture that's refused says why", async ({ page }) => {
  await sample(page);
  await page.evaluate(async () => ((await window.claude.use("dictation")).start = () => Promise.reject({ code: "not_granted" })));
  await press(page, "Speak");
  await page.getByText("Dictation is off for this page.").waitFor();
  assert.equal(await button(page, "Speak").count(), 0);
  await page.evaluate(async () => ((await window.claude.use("assets")).upload = () => Promise.reject({ code: "too_large" })));
  await page.locator(".docs .doc", { hasText: "Cold open" }).click();
  await press(page, "Shots");
  await press(page, "Break it into shots");
  await page.locator(".shot input[type=file]").first().setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await page.getByText("over 32 MB").waitFor();
});

test("a book's title is kept, and a post with headings stays one post", async ({ page }) => {
  await page.locator("#bring").fill("# How it went\n\nFirst.\n\n## The problem\n\nSalt.\n\n## The answer\n\nRope.");
  assert.equal(await page.getByRole("checkbox").isChecked(), false);
  await page.getByText("A story").click();
  await page.locator("#bring").fill("# The Salt Road\n\n## Chapter 1\n\nSalt.\n\n## Chapter 2\n\nRope.");
  assert.equal(await page.getByRole("checkbox").isChecked(), true);
  await press(page, "Start");
  await page.locator(".docs .doc").nth(1).waitFor();
  assert.deepEqual((await saved(page, "projects")).map((p) => p.name), ["The Salt Road"]);
});

test("scene breaks and tables in a formatted paste survive", async ({ page }) => {
  await press(page, "Start");
  await page.locator(".cm-content").click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/html", "<p>She <i>left</i>.</p><hr><p>Two years on.</p><table><tr><td>One</td><td>Two</td></tr><tr><td>Three</td><td>Four</td></tr></table>");
    data.setData("text/plain", "She left.");
    document.querySelector(".cm-content").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await page.locator("#title").fill("Pasted");
  assert.equal(await text(page, "Pasted"), "She *left*.\n\n* * *\n\nTwo years on.\n\n| One | Two |\n| --- | --- |\n| Three | Four |");
});

test("paragraphs cut and pasted inside the text are the same words", async ({ page }) => {
  await press(page, "Start");
  await page.locator(".cm-content").click();
  await page.keyboard.insertText("Aaa\n\nBbb\n\nCcc\n\nDdd");
  await page.keyboard.press("Control+Home");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Control+X");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Home");
  await page.keyboard.press("Control+V");
  await page.locator("#title").fill("Moved");
  assert.equal(await text(page, "Moved"), "Ccc\n\nAaa\n\nBbb\n\nDdd");
});

test("bringing back an older version without a locked line says so", async ({ page }) => {
  await sample(page);
  await press(page, "History");
  await page.locator("#version-name").fill("Early");
  await press(page, "Keep it as it is now");
  await page.locator(".version", { hasText: "Early" }).waitFor();
  await press(page, "Text");
  await line(page, "Then the lamp").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" It thundered.");
  for (let i = 0; i < 13; i++) await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Control+Shift+L");
  await page.getByText("Locked.").waitFor();
  await press(page, "History");
  await page.locator(".version", { hasText: "Early" }).click();
  await press(page, "Bring this version back");
  await press(page, "Press again to bring it back");
  await page.getByText("1 locked line isn’t in the older text").waitFor();
  assert.deepEqual((await doc(page, "The 9:40")).locks, []);
});

// ---- when things are missing or break -------------------------------------------------------------

test("with Claude and the saved work both out of reach, writing still works and says so", { query: "?without=sample,db" }, async ({ page }) => {
  await sample(page);
  await page.getByText("Nothing is being saved.").waitFor();
  await page.getByText("Claude can’t answer from this page").waitFor();
  await line(page, "Then the lamp").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" It thundered.");
  await line(page, "It thundered.").waitFor();
});

test("at the usage limit, what's waiting stays until the writer carries on", async ({ page }) => {
  await sample(page);
  await page.evaluate(() => (window.fake.reply = () => ({ code: "rate_limited", reason: "usage_limit", message: "" })));
  await line(page, TICKET).click();
  await page.locator("#ask").fill("Shorter");
  await press(page, "Send");
  await page.getByText("You’ve reached your Claude usage limit.").first().waitFor();
  await page.evaluate(() => (window.fake.reply = null));
  await press(page, "Carry on");
  await until(page, () => document.querySelector(".tab.change .tab-count")?.textContent === "1" || document.querySelector(".waiting-list"), null, "the request again");
});

test("a long book stays quick to type in", async ({ page }) => {
  const para = "The rope went over the side and the bell rang twice, which meant nothing to anyone but her. ";
  const book = Array.from({ length: 400 }, (_, i) => `${i % 20 ? "" : `## Part ${i / 20 + 1}\n\n`}${para.repeat(5)}`).join("\n\n");
  await page.locator("#bring").fill(book);
  await press(page, "Start");
  await page.locator(".cm-content").click();
  await page.waitForTimeout(400);
  const from = Date.now();
  await page.keyboard.type("Quick brown foxes jump over it all.");
  await until(page, () => document.querySelector(".cm-content").textContent.includes("over it all."), null, "the typed words");
  const took = Date.now() - from;
  assert.ok(took < 3500, `35 keys took ${took} ms in ${book.split(/\s+/).length} words`);
});

// ---- small screens -----------------------------------------------------------------------------------

test("on a phone, a tap picks the paragraph, before and after typing", { width: 390, height: 800, phone: true }, async ({ page }) => {
  await sample(page);
  await tab(page, "change").tap();
  await page.locator("#ask").waitFor();
  assert.equal(await page.locator(".cm-content").getAttribute("inputmode"), "none", "a tap brings up no keyboard");
  for (const words of [TICKET, SKIPPER, TICKET]) {
    await line(page, words).scrollIntoViewIfNeeded();
    await line(page, words).tap({ position: { x: 60, y: 12 } });
    await page.locator("#ask").tap();
    await page.locator("#ask").pressSequentially("x");
    assert.match(await target(page), new RegExp(`^${words}`));
  }
});

test("on a phone, the buttons that decide are in reach without scrolling", { width: 390, height: 800, phone: true }, async ({ page }) => {
  await sample(page);
  await answer(page, "<replacement>The last ferry left at 9:40.</replacement>");
  await tab(page, "change").tap();
  await page.locator("#ask").fill("Shorter");
  const inView = async (name) => {
    const b = await button(page, name).first().boundingBox();
    const tabs = await page.locator(".tabs").boundingBox();
    assert.ok(b && b.y + b.height <= tabs.y + 1, `“${name}” sits above the tabs`);
  };
  await inView("Send");
  await button(page, "Send").tap();
  await button(page, "Accept").waitFor();
  await inView("Accept");
  await button(page, "Accept").tap();
  await page.getByText("1 paragraph changed.").waitFor();
  await tab(page, "change").tap();
  assert.equal(await page.locator("#sheet").count(), 0, "tapping the open tab puts the sheet away");
  assert.equal(await page.locator(".cm-content").getAttribute("inputmode"), null);
});

for (const [width, height, phone] of [[340, 700, true], [430, 900, true], [720, 900, false], [1080, 760, false], [1720, 1000, false]]) {
  test(`nothing runs off the side at ${width} wide`, { width, height, phone }, async ({ page }) => {
    await sample(page);
    const check = async (where) => {
      const over = await page.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll(".app *")) {
          if (el.closest(".nav, .scroll, pre, .hidden, .cm-cursorLayer, .cm-selectionLayer, svg, [hidden]") || !el.getClientRects().length) continue;
          const r = el.getBoundingClientRect();
          if (r.width && (r.right > innerWidth + 1 || r.left < -1)) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} ${Math.round(r.left)}..${Math.round(r.right)}`);
        }
        return out.slice(0, 4);
      });
      assert.deepEqual(over, [], where);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where} scrolls sideways`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), `${where} stretches the page`);
    };
    await check("text");
    for (const name of ["change", "checks", "context"]) {
      if ((await tab(page, name).getAttribute("aria-pressed")) !== "true") await tab(page, name).click();
      await check(name);
    }
    for (const view of ["Shots", "History"]) {
      await press(page, view);
      if (view === "Shots") {
        await press(page, "Break it into shots");
        await page.locator(".shot").first().waitFor();
        await page.locator(".shot").first().getByRole("button", { name: "More", exact: true }).click();
      }
      await check(view);
    }
    for (const place of ["What Claude gets wrong", "Settings"]) {
      if (width < 1080) await press(page, "Documents");
      await press(page, place);
      await page.waitForTimeout(260);
      await check(place);
    }
  });
}
