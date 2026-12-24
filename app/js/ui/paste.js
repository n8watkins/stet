// Formatted text from a document or a web page, turned into Markdown. The
// page is only read as data: nothing in it runs and nothing is loaded.

const BLOCK = new Set(["P", "DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "FIGURE", "TABLE", "TBODY", "TR", "BODY", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "H1", "H2", "H3", "H4", "H5", "H6"]);
const SKIP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "META", "LINK", "TITLE", "SVG", "IMG", "VIDEO", "IFRAME"]);
const RICH = /<(?:a\s[^>]*href|b|strong|em|i|h[1-6]|li|blockquote)\b|font-weight:\s*(?:bold|[6-9]00)|font-style:\s*italic/i;

/** The page's text as Markdown, or "" if there's nothing in it that plain text would lose. */
export function htmlToText(html) {
  if (!RICH.test(html)) return "";
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const out = [];
  let run = "";
  const flush = (lead = "", tail = "\n\n") => {
    const s = run.replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
    run = "";
    if (s) out.push(lead + s + tail);
  };

  const inline = (node, style) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        run += mark(n.data.replace(/\s+/g, " "), style);
        continue;
      }
      if (n.nodeType !== 1 || SKIP.has(n.tagName)) continue;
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
      };
      if (BLOCK.has(n.tagName)) block(n, now);
      else if (n.tagName === "A" && /^(?:https?:|mailto:)/i.test(n.getAttribute("href") ?? "")) {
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
      flush(`${"#".repeat(+tag[1])} `);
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
        inline(li, style);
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
  return out.join("").replace(/\*\*\*\*/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

function mark(text, { bold, em, head }) {
  if (!text.trim() || (!bold && !em) || (head && !em)) return text;
  const sign = `${bold && !head ? "**" : ""}${em ? "*" : ""}`;
  const [, a, words, b] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  return `${a}${sign}${words}${[...sign].reverse().join("")}${b}`;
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
