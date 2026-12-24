// Getting work back out: Markdown, Fountain, plain text, and formatted text
// that can be pasted into a document or a blog editor.

import { blocks } from "./text.js";
import { toPlain } from "./markdown.js";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const ITEM = /^([ \t]*)(?:[-*+•]|(\d{1,3})[.)])\s+([\s\S]*)$/;

/** Inline Markdown to HTML. Everything is escaped first; only our own tags come back. */
function inline(s) {
  const held = [];
  const hold = (html) => `\u0000${held.push(html) - 1}\u0000`;
  let t = s.replace(/`([^`\n]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`));
  t = t.replace(/\\([\\`*_{}[\]()#+\-.!~|<>])/g, (_, c) => hold(esc(c)));
  t = t.replace(/!?\[([^\]\n]*)\]\(\s*<?((?:https?:\/\/|mailto:)(?:[^\s()<>]|\([^\s()]*\))+)>?(?:\s+"[^"]*")?\s*\)/g, (_, words, url) => hold(`<a href="${esc(url)}">${marks(esc(words))}</a>`));
  t = marks(esc(t));
  for (let i = 0; i < 4 && /\u0000/.test(t); i++) t = t.replace(/\u0000(\d+)\u0000/g, (_, n) => held[+n]);
  return t.replace(/\n/g, "<br>");
}
const marks = (t) =>
  t
    .replace(/\*\*\*(?=\S)([^*]+?)(?<=\S)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, "<strong>$1</strong>")
    .replace(/(?<![*\w])\*(?=\S)([^*]+?)(?<=\S)\*(?![*\w])/g, "<em>$1</em>")
    .replace(/(?<![_\w])_(?=\S)([^_]+?)(?<=\S)_(?![_\w])/g, "<em>$1</em>");

/** Markdown to simple HTML for pasting. */
export function toHtml(text) {
  const out = [];
  const open = [];
  const shut = () => out.push(`</li>\n</${open.pop().tag}>`);
  const item = (line) => {
    const m = ITEM.exec(line);
    const depth = m[1].replace(/\t/g, "    ").length;
    const tag = m[2] ? "ol" : "ul";
    while (open.length && (depth < open.at(-1).depth || (depth < open.at(-1).depth + 2 && tag !== open.at(-1).tag))) shut();
    if (!open.length || depth > open.at(-1).depth + 1) {
      out.push(`<${tag}${m[2] && +m[2] !== 1 ? ` start="${+m[2]}"` : ""}>`);
      open.push({ tag, depth });
    } else out.push("</li>");
    out.push(`<li>${inline(m[3])}`);
  };
  for (const { text: b } of blocks(text, "post")) {
    const rule = /^\s*(?:[-*_]\s*){3,}$/.test(b);
    if (ITEM.test(b) && !rule) {
      // An item can carry deeper ones, and lines that belong to it.
      const list = [];
      for (const l of b.split("\n")) {
        if (ITEM.test(l)) list.push(l);
        else list[list.length - 1] += ` ${l.trim()}`;
      }
      list.forEach(item);
      continue;
    }
    while (open.length) shut();
    const head = /^\s*(#{1,6})\s+(.*?)\s*#*$/.exec(b);
    const code = /^[ \t]*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n?[ \t]*\1[`~]*[ \t]*$/.exec(b);
    if (code) out.push(`<pre><code>${esc(code[2])}</code></pre>`);
    else if (head) out.push(`<h${head[1].length}>${inline(head[2])}</h${head[1].length}>`);
    else if (rule) out.push("<hr>");
    else if (/^\s*>/.test(b)) out.push(`<blockquote>${b.replace(/^\s*>\s?/gm, "").split(/\n{2,}|\n\s*\n/).map((p) => `<p>${inline(p.trim())}</p>`).join("")}</blockquote>`);
    else out.push(`<p>${inline(b)}</p>`);
  }
  while (open.length) shut();
  return out.join("\n").replace(/\n(?=<\/li>)/g, "");
}

const slug = (s) => s.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().toLowerCase().replace(/[\s_-]+/g, "-").slice(0, 60) || "untitled";

/** A document as a file to keep: { name, data }. */
export function toFile(doc) {
  if (doc.kind === "script") return { name: `${slug(doc.title)}.txt`, data: `Title: ${doc.title || "Untitled"}\n\n${doc.text.trim()}\n` };
  return { name: `${slug(doc.title)}.md`, data: `${doc.title ? `# ${doc.title}\n\n` : ""}${doc.text.trim()}\n` };
}

/** A whole project in one file, documents in order. */
export function toBook(name, docs) {
  return { name: `${slug(name)}.md`, data: docs.map((d) => toFile({ ...d, kind: d.kind === "script" ? "prose" : d.kind }).data.trim()).join("\n\n\n") + "\n" };
}

export const toWords = (doc) => (doc.kind === "script" ? doc.text.trim() : toPlain(doc.text));
