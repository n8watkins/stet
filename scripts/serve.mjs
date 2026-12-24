// Runs stet on this computer with a pretend Claude in place of the real one,
// so the page can be worked on and tested without an account. What you type
// is kept in the browser. `npm start`, then open the address it prints.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json" };

export function serve(port = 0) {
  const pictures = new Map();
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (path.startsWith("/_blob/")) return picture(req, res, path.slice(7), pictures);
    const file = path === "/fake-claude.js" ? `scripts${path}` : path.startsWith("/npm/") ? local(path) : join("app", path === "/" ? "index.html" : path);
    try {
      let body = await readFile(join(ROOT, file));
      if (path === "/" || path === "/index.html") {
        // The libraries come from node_modules here, so this works offline too.
        body = String(body)
          .replaceAll("https://cdn.jsdelivr.net/npm/", "/npm/")
          .replace('<script type="module" src="js/main.js">', '<script src="/fake-claude.js"></script>\n$&');
      }
      res.writeHead(200, { "content-type": `${TYPES[extname(file)] ?? "application/octet-stream"}; charset=utf-8`, "cache-control": "no-store" });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}

/** Pictures are kept for as long as the server runs. */
async function picture(req, res, id, pictures) {
  if (req.method === "POST") {
    const parts = [];
    for await (const part of req) parts.push(part);
    const name = `p${pictures.size + 1}`;
    pictures.set(name, { type: req.headers["content-type"], body: Buffer.concat(parts) });
    return res.writeHead(200).end(name);
  }
  const it = pictures.get(id);
  res.writeHead(it ? 200 : 404, it ? { "content-type": it.type } : {}).end(it?.body);
}

/** /npm/@codemirror/state@6.7.6/dist/index.js is node_modules/@codemirror/state/dist/index.js */
const local = (path) => join("node_modules", path.slice(5).replace(/^((?:@[^/]+\/)?[^/@]+)@[^/]+/, "$1"));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await serve(Number(process.env.PORT) || 4173);
  console.log(`stet is at ${url} with a pretend Claude. Ctrl+C stops it.`);
}
