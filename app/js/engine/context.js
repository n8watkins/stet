// What Claude will see, as a list the writer can read and change before
// anything is sent. Each item says why it is there and how big it is.

import { blocks, countWords, tighten } from "./text.js";
import { sections, sectionAt, withLines } from "./outline.js";
import { rulesFor } from "./rules.js";

const NEAR = 110;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const named = (name) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${escape(name)}|${escape(name.toUpperCase())})(?![\\p{L}\\p{N}])`, "u");

/** The name a text uses for an entry, or "" if it doesn't come up. */
export function mentions(text, entry) {
  for (const name of [entry.name, ...(entry.also ?? [])]) {
    if (name?.trim() && named(name.trim()).test(text)) return name.trim();
  }
  return "";
}

/** Whole paragraphs next to a passage, up to about a hundred words a side. */
export function around(text, from, to, kind) {
  const all = blocks(text, kind);
  const pick = (list) => {
    const got = [];
    let n = 0;
    for (const b of list) {
      if (n >= NEAR || got.length === 4) break;
      got.push(b);
      n += countWords(b.text);
    }
    return got;
  };
  const inside = all.filter((b) => b.from < to && b.to > from);
  const first = inside[0]?.from ?? from;
  const last = inside.at(-1)?.to ?? to;
  const before = pick(all.filter((b) => b.to <= first && b.to <= from).reverse()).at(-1);
  const after = pick(all.filter((b) => b.from >= last && b.from >= to)).at(-1);
  return {
    before: tidy(text, before ? before.from : Math.min(first, from), from),
    after: tidy(text, to, after ? after.to : Math.max(last, to)),
  };
}
const tidy = (text, from, to) => {
  const t = tighten(text, from, to);
  return text.slice(t.from, t.to);
};

export function entryText(e) {
  const also = e.also?.filter(Boolean).length ? ` (also ${e.also.filter(Boolean).join(", ")})` : "";
  const facts = (e.facts ?? []).map((f) => f.text.trim()).filter(Boolean);
  const look = e.look?.trim() ? [`Looks like: ${e.look.trim()}`] : [];
  return `${e.name}${also}: ${[...facts, ...look].map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(" ")}`;
}

/**
 * Build the list for one request.
 * `world` is { docs, rules, entries } for everything in the project;
 * `use` holds the writer's own choices, by item id, over the defaults.
 */
export function gather({ doc, from, to, ask = "", keep = "", use = {} }, world) {
  const items = [];
  const add = (item) => {
    const on = item.fixed || (use[item.id] ?? item.on);
    items.push({ ...item, words: countWords(item.text), on: Boolean(on) });
  };
  const { text, kind } = doc;
  const passage = text.slice(from, to);
  const near = around(text, from, to, kind);
  const parts = withLines(sections(text, kind), doc.map);
  const here = sectionAt(parts, from);
  const siblings = world.docs.filter((d) => d.projectId === doc.projectId && d.id !== doc.id);

  if (passage) add({ id: "passage", group: "passage", label: "The passage", why: "The only part that can change", text: passage, fixed: true, on: true });
  if (near.before) add({ id: "before", group: "near", label: "Just before it", why: "So it joins up", text: near.before, on: true });
  if (near.after) add({ id: "after", group: "near", label: "Just after it", why: "So it joins up", text: near.after, on: true });

  if (doc.aim?.trim()) add({ id: "aim", group: "map", label: "What this piece is for", why: "You wrote it", text: doc.aim.trim(), on: true });
  if (parts.length > 2) {
    const line = (s) => `${s.i === here?.i ? ">> " : ""}${s.title}${s.line ? `: ${s.line}` : ""}`;
    const old = parts.filter((s) => s.old).length;
    const some = parts.some((s) => s.line);
    add({
      id: "outline",
      group: "map",
      label: some ? "A line on each part" : "The headings",
      why: old ? `${old} written before you changed that part` : "So it knows where it is",
      text: parts.map(line).join("\n"),
      on: true,
    });
  }
  const others = siblings.filter((d) => d.map?.length || d.aim).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (world.story && others.length) {
    add({
      id: "others",
      group: "map",
      label: "What happens in the other documents",
      why: "Same story",
      text: others.map((d) => `${d.title}\n${withLines(sections(d.text, d.kind), d.map).filter((s) => s.line).map((s) => `- ${s.line}`).join("\n") || d.aim}`).join("\n\n"),
      on: true,
    });
  }

  const scope = `${near.before}\n${passage}\n${near.after}\n${ask}\n${keep}`;
  for (const e of world.entries) {
    if (e.projectId !== doc.projectId || !(e.facts?.length || e.look)) continue;
    const name = mentions(scope, e);
    const inPassage = name && mentions(`${passage}\n${ask}`, e);
    const send = e.send ?? "named";
    add({
      id: `entry:${e.id}`,
      group: "facts",
      label: e.name,
      why: send === "always" ? "Always sent" : inPassage ? `“${inPassage}” is in the passage` : name ? `“${name}” is close by` : "Not named here",
      text: entryText(e),
      on: send === "always" || (send === "named" && Boolean(name)),
      named: Boolean(name) || send === "always",
    });
  }

  for (const r of rulesFor(world.rules, doc)) {
    if (r.text.trim()) add({ id: `rule:${r.id}`, group: "rules", label: r.text.trim(), why: ruleWhy(r), text: r.text.trim(), on: true });
  }

  const restFrom = here?.from ?? 0;
  const restTo = here?.to ?? text.length;
  if (parts.length > 1 && restTo - restFrom > near.before.length + passage.length + near.after.length + 200) {
    add({ id: "section", group: "more", label: "The rest of this part", why: "Only if the change needs it", text: text.slice(restFrom, restTo), on: false });
  }
  if (text.trim().length > passage.length + near.before.length + near.after.length + 200) {
    add({ id: "whole", group: "more", label: "The whole piece", why: "Rarely helps a small change", text, on: false });
  }
  return items;
}

const ruleWhy = (r) => {
  const w = r.where || "all";
  if (w === "all") return "Applies everywhere";
  if (w.startsWith("doc:")) return "For this piece";
  if (w.startsWith("project:")) return "For this project";
  return { post: "For posts", prose: "For stories", script: "For scripts", notes: "For notes" }[w] ?? "";
};

/** Totals for the line above the list. */
export function weigh(items) {
  const on = items.filter((i) => i.on);
  const total = on.reduce((n, i) => n + i.words, 0);
  const passage = on.find((i) => i.id === "passage")?.words ?? 0;
  return { total, passage, count: on.length };
}
