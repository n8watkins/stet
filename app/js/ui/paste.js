// Formatted text from a document or a web page, turned into Markdown. The
// page is only read as data: nothing in it runs and nothing is loaded.

const BLOCK = new Set(["P", "DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "FIGURE", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "BODY", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "H1", "H2", "H3", "H4", "H5", "H6"]);
const SKIP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "META", "LINK", "TITLE", "SVG", "IMG", "VIDEO", "IFRAME"]);
const RICH = /<(?:a\s[^>]*href|b|strong|em|i|h[1-6]|li|blockquote|pre|table|hr)\b|font-weight:\s*(?:bold|[6-9]00)|font-style:\s*italic/i;

/** The page's text as Markdown, or "" if there's nothing in it that plain text would lose. */
export function htmlToText(html) {
  if (!RICH.test(html)) return "";
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const out = [];
  let run = "";
  // The marks the last piece of text closed with, and where it ended.
  let last = { sign: "", at: -1 };
  // Where the link goes that whole paragraphs or headings sit in.
  let linkTo = "";
  const flush = (lead = "", tail = "\n\n") => {
    let s = run.replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
    run = "";
    if (s && linkTo) s = `[${s}](${linkTo})`;
    if (s) out.push(lead + s + tail);
  };

  const inline = (node, style) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        const { sign, text } = mark(n.data.replace(/\s+/g, " "), style);
        // Two bold pieces side by side are one bold piece.
        const joins = sign && last.sign === sign && last.at === run.length && text.startsWith(sign);
        run = joins ? run.slice(0, -sign.length) + text.slice(sign.length) : run + text;
        last = { sign: sign && text.endsWith(sign) ? sign : "", at: run.length };
        continue;
      }
      if (n.nodeType !== 1 || SKIP.has(n.tagName)) continue;
      if (n.tagName === "HR") {
        flush();
        out.push("* * *\n\n");
        continue;
      }
      if (n.tagName === "BR") {
        run += "\n";
        continue;
      }
      const css = n.getAttribute("style") ?? "";
      const plain = /font-weight:\s*(?:normal|[1-4]00)/i.test(css);
      const now = {
        bold: !plain && (style.bold || /^(?:B|STRONG)$/.test(n.tagName) || /font-weight:\s*(?:bold|[6-9]00)/i.test(css)),
        em: !/font-style:\s*normal/i.test(css) && (style.em || /^(?:I|EM|CITE)$/.test(n.tagName) || /font-style:\s*italic/i.test(css)),
        head: style.head,
        item: style.item,
      };
      if (BLOCK.has(n.tagName)) block(n, now);
      else if (n.tagName === "A" && /^(?:https?:|mailto:)/i.test(n.getAttribute("href") ?? "")) {
        if ([...n.querySelectorAll("*")].some((x) => BLOCK.has(x.tagName))) {
          flush();
          linkTo = realLink(n.getAttribute("href"));
          inline(n, now);
          flush();
          linkTo = "";
          continue;
        }
        const before = run;
        run = "";
        inline(n, now);
        const words = run.trim();
        const href = realLink(n.getAttribute("href"));
        run = words ? `${before}${/^\s/.test(run) ? " " : ""}[${words}](${href})${/\s$/.test(run) ? " " : ""}` : before;
      } else inline(n, now);
    }
  };

  const block = (n, style = {}, depth = 0) => {
    flush();
    const tag = n.tagName;
    if (/^H[1-6]$/.test(tag)) {
      inline(n, { ...style, head: true });
      flush(style.item ? "" : `${"#".repeat(+tag[1])} `);
    } else if (tag === "PRE") {
      const code = n.textContent.replace(/\s+$/, "").replace(/^\n/, "");
      if (code) out.push(`\`\`\`\n${code}\n\`\`\`\n\n`);
    } else if (tag === "TABLE" && isGrid(n)) {
      const rows = [...n.rows].map((r) => [...r.cells].map((c) => {
        const at = out.length;
        inline(c, { ...style, item: true });
        flush();
        return out.splice(at).join("").trim().replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|");
      }));
      const wide = Math.max(...rows.map((r) => r.length));
      const row = (r) => `| ${Array.from({ length: wide }, (_, i) => r[i] ?? "").join(" | ")} |`;
      out.push(`${[row(rows[0]), `|${" --- |".repeat(wide)}`, ...rows.slice(1).map(row)].join("\n")}\n\n`);
    } else if (tag === "UL" || tag === "OL") {
      let i = Number(n.getAttribute("start")) || 1;
      for (const li of n.children) {
        if (li.tagName !== "LI") {
          block(li, style, depth + 1);
          continue;
        }
        const nested = [...li.children].filter((c) => /^(?:UL|OL)$/.test(c.tagName));
        nested.forEach((c) => c.remove());
        const at = out.length;
        inline(li, { ...style, item: true });
        flush();
        const words = out.splice(at).join("").trim().replace(/\n+/g, " ");
        if (words) out.push(`${"  ".repeat(depth)}${tag === "OL" ? `${i++}.` : "-"} ${words}\n`);
        nested.forEach((c) => block(c, style, depth + 1));
      }
      if (!depth) out.push("\n");
    } else if (tag === "BLOCKQUOTE") {
      const at = out.length;
      inline(n, style);
      flush();
      const words = out.splice(at).join("").trim();
      if (words) out.push(`${words.split("\n").map((l) => `> ${l}`.trimEnd()).join("\n")}\n\n`);
    } else {
      inline(n, style);
      flush();
    }
  };
  block(body);
  return out.join("").replace(/\n{3,}/g, "\n\n").trim();
}

/** A table of facts, and not one that only lays a page out. */
const isGrid = (table) =>
  table.rows.length > 1 && [...table.rows].every((r) => r.cells.length > 1) && !table.querySelector("table, ul, ol, pre, h1, h2, h3") && ![...table.querySelectorAll("td, th")].some((c) => c.querySelectorAll("p, div").length > 2);

function mark(text, { bold, em, head }) {
  if (!text.trim() || (!bold && !em) || (head && !em)) return { sign: "", text };
  const sign = `${bold && !head ? "**" : ""}${em ? "*" : ""}`;
  const [, a, words, b] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  return { sign, text: `${a}${sign}${words}${sign}${b}` };
}

/** Google wraps links in its own redirect; keep where they really go. */
function realLink(href) {
  try {
    const u = new URL(href);
    if (/(^|\.)google\.com$/.test(u.hostname) && u.pathname === "/url") return u.searchParams.get("q") ?? href;
    return href.replace(/\s/g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
  } catch {
    return href;
  }
}
