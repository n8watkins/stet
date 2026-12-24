// The page names every library it loads by address. A missing or stale line
// there breaks everything at once, so the list is checked against the files.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const page = readFileSync(join(ROOT, "app/index.html"), "utf8");
const { imports } = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(page)[1]);
const { devDependencies } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const CDN = "https://cdn.jsdelivr.net/npm/";
const parts = (url) => /^((?:@[^/]+\/)?[^/@]+)@([^/]+)\/(.+)$/.exec(url.slice(CDN.length));

/** What a file imports, leaving out anything inside comments. */
const importsOf = (file) =>
  [...readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "").matchAll(/(?:^|[;}\s])(?:import|export)\b[^'"`;()]*?from\s*["']([^"']+)["']|(?:^|[;\s])import\s*["']([^"']+)["']/g)].map((m) => m[1] ?? m[2]);

test("every library the page needs has an address, and no address is unused", () => {
  const used = new Set();
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    assert.ok(existsSync(file), `${file} is imported and isn't there`);
    for (const name of importsOf(file)) {
      if (name.startsWith(".")) walk(resolve(dirname(file), name));
      else {
        assert.ok(imports[name], `${file} imports ${name}, which the page has no address for`);
        used.add(name);
        const [, pkg, , path] = parts(imports[name]);
        walk(join(ROOT, "node_modules", pkg, path));
      }
    }
  };
  walk(join(ROOT, "app/js/main.js"));
  assert.deepEqual(Object.keys(imports).filter((n) => !used.has(n)), []);
});

test("addresses are pinned to the versions that are tested", () => {
  const preloads = [...page.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(preloads.length);
  for (const url of preloads) assert.ok(Object.values(imports).includes(url), `${url} is loaded early but never used`);
  for (const url of Object.values(imports)) {
    const [, pkg, version] = parts(url);
    assert.equal(devDependencies[pkg], version, pkg);
    assert.equal(JSON.parse(readFileSync(join(ROOT, "node_modules", pkg, "package.json"), "utf8")).version, version, pkg);
  }
});
