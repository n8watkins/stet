// Getting work back out: Markdown, Fountain, plain text, and formatted text
// that can be pasted into a document or a blog editor.

import { blocks } from "./text.js";
import { toPlain } from "./markdown.js";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Inline Markdown to HTML. Everything is escaped first; only our own tags come back. */
function inline(s) {
  const held = [];
  const hold = (html) => `\u0000${held.push(html) - 1}\u0000`;
  let t = s.replace(/`([^`\n]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`));
  t = t.replace(/!?\[([^\]\n]*)\]\(\s*<?(https?:\/\/[^\s)>]+|mailto:[^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/g, (_, words, url) => hold(`<a href="${esc(url)}">${marks(esc(words))}</a>`));
  t = marks(esc(t));
  for (let i = 0; i < 3 && /\u0000/.test(t); i++) t = t.replace(/\u0000(\d+)\u0000/g, (_, n) => held[+n]);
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
  let open = "";
  const list = (tag) => {
    if (open === tag) return;
    if (open) out.push(`</${open}>`);
    if (tag) out.push(`<${tag}>`);
    open = tag;
  };
  for (const { text: b } of blocks(text, "post")) {
    const head = /^(#{1,6})\s+(.*?)\s*#*$/.exec(b);
    const item = /^\s*(?:[-*+]|(\d+)[.)])\s+([\s\S]*)$/.exec(b);
    if (item && !/^\s*(?:[-*_]\s*){3,}$/.test(b)) {
      list(item[1] ? "ol" : "ul");
      out.push(`<li>${inline(item[2].replace(/\n\s+/g, " "))}</li>`);
      continue;
    }
    list("");
    if (head) out.push(`<h${head[1].length}>${inline(head[2])}</h${head[1].length}>`);
    else if (/^\s*(?:[-*_]\s*){3,}$/.test(b)) out.push("<hr>");
    else if (/^\s*>/.test(b)) out.push(`<blockquote>${b.replace(/^\s*>\s?/gm, "").split(/\n{2,}|\n\s*\n/).map((p) => `<p>${inline(p.trim())}</p>`).join("")}</blockquote>`);
    else out.push(`<p>${inline(b)}</p>`);
  }
  list("");
  return out.join("\n");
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
