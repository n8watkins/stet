// Drives the real page in a real browser, with the pretend Claude behind it.
//   npm run test:page            everything, a few at a time
//   npm run test:page -- phone   only the tests with that word in their name
// It needs Playwright: npm i -g playwright && npx playwright install chromium

import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { serve } from "../../scripts/serve.mjs";
import { tests } from "./tests.mjs";

const SHOTS = fileURLToPath(new URL("./shots/", import.meta.url));
const AT_ONCE = 5;
const TOO_LONG = 30_000;

function playwright() {
  const places = [() => import.meta.url, () => join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "x.js")];
  for (const place of places) {
    try {
      return createRequire(place())("playwright");
    } catch {
      // Not there. Try the next place.
    }
  }
  console.error("These tests need Playwright: npm i -g playwright && npx playwright install chromium");
  process.exit(2);
}

const wanted = process.argv.slice(2).filter((a) => !a.startsWith("--")).join(" ").toLowerCase();
const list = tests.filter((t) => t.name.toLowerCase().includes(wanted));
const { chromium } = playwright();
const [server, browser] = await Promise.all([serve(0), chromium.launch()]);
const started = Date.now();
let bad = 0;

async function one({ name, run, width = 1360, height = 900, phone = false, query = "", rows = null }) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, permissions: ["clipboard-read", "clipboard-write"] });
  const troubles = [];
  const open = async (more = query) => {
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on("console", (m) => m.type() === "error" && troubles.push(m.text()));
    page.on("pageerror", (e) => troubles.push(e.stack ?? String(e)));
    await page.goto(server.url + more);
    return page;
  };
  // The type comes from Google's servers. The tests don't look at it, so they don't wait for it.
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ contentType: "text/css", body: "" }));
  if (rows) await context.addInitScript((r) => localStorage.getItem("stet:pretend-db") ?? localStorage.setItem("stet:pretend-db", JSON.stringify(r)), Object.entries(rows));
  const from = Date.now();
  let page;
  let timer;
  try {
    page = await open();
    await Promise.race([
      run({ page, open, context }),
      new Promise((_, no) => (timer = setTimeout(() => no(new Error(`It took longer than ${TOO_LONG / 1000} s`)), TOO_LONG))),
    ]);
    if (troubles.length) throw new Error(`The page reported:\n${troubles.slice(0, 3).join("\n")}`);
    console.log(`ok    ${name} (${((Date.now() - from) / 1000).toFixed(1)} s)`);
  } catch (error) {
    bad++;
    mkdirSync(SHOTS, { recursive: true });
    const shot = join(SHOTS, `${name.replace(/[^\w]+/g, "-").slice(0, 60)}.png`);
    await page?.screenshot({ path: shot }).catch(() => {});
    console.log(`FAIL  ${name}\n${String(error.stack ?? error).split("\n").slice(0, 14).map((l) => `      ${l}`).join("\n")}${troubles.length ? `\n      Page: ${troubles[0]}` : ""}\n      Picture: ${shot}`);
  } finally {
    clearTimeout(timer);
    await context.close();
  }
}

const waiting = [...list];
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (waiting.length) await one(waiting.shift());
}));
await browser.close();
server.close();
console.log(`\n${list.length - bad} of ${list.length} passed in ${Math.round((Date.now() - started) / 1000)} s`);
process.exit(bad || !list.length ? 1 : 0);
