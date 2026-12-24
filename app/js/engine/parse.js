// Reading Claude's replies. Nothing here trusts them: a reply that isn't in
// the form asked for is turned down, never guessed at.

import { paras } from "./prompts.js";
import { countWords } from "./text.js";

// A quote copied from the text can hold quotation marks of its own, so a value
// only ends at a mark with another attribute, or nothing, after it.
const ATTR = /([\w-]+)\s*=\s*(?:"((?:[^"]|"(?!\s*(?:\/?$|[\w-]+\s*=)))*)"|'((?:[^']|'(?!\s*(?:\/?$|[\w-]+\s*=)))*)')/g;
const attrs = (s) => Object.fromEntries([...s.matchAll(ATTR)].map((m) => [m[1], m[2] ?? m[3]]));

/** Everything between the first opening tag and the last closing one, or null. */
export function inner(text, name) {
  const open = new RegExp(`<${name}(?:\\s[^>]*)?>`).exec(text);
  if (!open) return null;
  const from = open.index + open[0].length;
  const to = text.lastIndexOf(`</${name}>`);
  return to < from ? null : text.slice(from, to);
}

/** Each <name …>body</name>, in order. */
export function each(text, name) {
  const re = new RegExp(`<${name}((?:\\s[^>]*?)?)(?:/>|>([\\s\\S]*?)</${name}>)`, "g");
  return [...text.matchAll(re)].map((m) => ({ attrs: attrs(m[1]), body: m[2] ?? "" }));
}

const field = (body, name) => clean(each(body, name)[0]?.body ?? "");
const SIGNS = { lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", amp: "&" };
const plainSigns = (s) => s.replace(/&(lt|gt|quot|#39|apos|amp);/g, (_, n) => SIGNS[n]);
const clean = (s) => plainSigns(s).replace(/\s+/g, " ").trim();
const names = (s) => s.split(/\s*[;,]\s*/).map((x) => x.trim()).filter((x) => x && !/^(?:none|n\/a|-)$/i.test(x));

/** Tidy a returned passage without touching what the writer would see as text. */
function body(s, was) {
  let t = s.replace(/\r\n/g, "\n").trim();
  // A whole answer wrapped as a block of Markdown. Any other block of code was asked for.
  const fence = /^```(?:markdown|md|text|fountain)[ \t]*\n([\s\S]*?)\n```$/i.exec(t);
  if (fence && !was.includes("```")) t = fence[1].trim();
  if (!/&(?:amp|lt|gt|quot|#39|apos);/.test(was)) t = t.split(/(```[\s\S]*?```|`[^`\n]+`)/).map((x, i) => (i % 2 ? x : plainSigns(x))).join("");
  // An item inside a list keeps the space that puts it there.
  return t && /^[ \t]*/.exec(was)[0] + t;
}

const FORM = /<\/?(?:replacement|para|add)\b/;
const count = (s, re) => s.match(re)?.length ?? 0;
/** Whether every <name> in a reply is closed once, so there's no doubt what is meant. */
const paired = (s, name) => count(s, new RegExp(`<${name}(?:\\s[^>]*)?(?<!/)>`, "g")) === count(s, new RegExp(`</${name}>`, "g"));

/**
 * The new text of a passage from an edit reply.
 * Returns { after, note } or null when the reply can't be used.
 */
export function readEdit(reply, { text, from, to, kind }) {
  const note = noteAfter(reply, ["replacement", "para", "add"]);
  const was = text.slice(from, to);
  // Whichever form comes first is the one that was used. Writing about these
  // very tags is allowed to hold them; otherwise a stray one means trouble.
  const form = /<(replacement|para|add)\b/.exec(reply)?.[1];
  const about = FORM.test(was);
  if (form === "replacement") {
    const whole = inner(reply, "replacement");
    if (whole === null || (!about && FORM.test(whole))) return null;
    const after = body(whole, was);
    return after || !was ? { after, note } : null;
  }
  if (!about && !(paired(reply, "para") && paired(reply, "add"))) return null;
  const got = each(reply, "para");
  const adds = each(reply, "add");
  // Only a note: Claude chose to leave the passage alone and says why.
  if (!got.length && !adds.length) return note ? { after: was, note } : null;
  if (!about && [...got, ...adds].some((g) => FORM.test(g.body))) return null;
  if (new Set(got.map((g) => g.attrs.id)).size < got.length) return null;
  const list = paras(text, from, to, kind);
  const known = new Set(list.map((p) => String(p.id)));
  if (got.some((g) => !known.has(g.attrs.id)) || adds.some((a) => !known.has(a.attrs.after) && a.attrs.after !== "0")) return null;

  const own = new Map(list.map((p) => [String(p.id), p.text]));
  const next = new Map(got.map((g) => [g.attrs.id, body(g.body, own.get(g.attrs.id))]));
  const following = /^[ \t]*\n\s*(?=\S)/.exec(text.slice(to))?.[0].match(/\n/g)?.join("");
  const gap = (i) => (i + 1 < list.length ? text.slice(list[i].to, list[i + 1].from) : (following ?? "\n\n"));
  let after = "";
  const put = (s, before) => {
    if (s) after += (after ? before : "") + s;
  };
  const extra = (id, before) => {
    for (const a of adds) if (a.attrs.after === id) put(body(a.body, own.get(id) ?? ""), before);
  };
  extra("0", "\n\n");
  list.forEach((p, i) => {
    put(next.has(String(p.id)) ? next.get(String(p.id)) : p.text, i ? gap(i - 1) : "\n\n");
    extra(String(p.id), gap(i));
  });
  return after ? { after, note } : null;
}

export function readNew(reply) {
  const s = inner(reply, "new");
  if (s === null || !s.trim() || /<\/?new\b/.test(s)) return null;
  return { after: body(s, ""), note: noteAfter(reply, ["new"]) };
}

/** The note that follows the text, so that a <note> inside the writing is left alone. */
function noteAfter(reply, closers) {
  const end = Math.max(...closers.map((n) => reply.lastIndexOf(`</${n}>`)));
  return clean(inner(reply.slice(Math.max(0, end)), "note") ?? "");
}

const none = (reply) => /<none\s*\/?>/.test(reply);

/** Places an idea touches. Null if the reply can't be read. */
export function readPlaces(reply, at) {
  const places = each(reply, "place")
    .map((p) => ({ p: idOf(p.attrs.p), quote: field(p.body, "quote"), why: field(p.body, "why"), change: field(p.body, "change"), sure: !/maybe/i.test(field(p.body, "sure")) }))
    .filter((p) => at.has(p.p) && p.change);
  const gaps = each(reply, "gap")
    .map((g) => ({ p: idOf(g.attrs.after), gap: true, quote: "", why: field(g.body, "why"), change: field(g.body, "change"), sure: true }))
    .filter((g) => at.has(g.p) && g.change);
  if (!places.length && !gaps.length) return none(reply) ? [] : null;
  const once = new Map();
  for (const x of [...places, ...gaps]) {
    const key = `${x.p}${x.gap ? "+" : ""}`;
    const had = once.get(key);
    if (had) {
      if (had.change !== x.change) had.change += ` ${x.change}`;
    } else once.set(key, x);
  }
  return [...once.values()].sort((a, b) => order(at, a.p) - order(at, b.p));
}
const idOf = (s = "") => s.replace(/[[\]p\s]/gi, "").split(/[-–,]/)[0];
const order = (at, id) => [...at.keys()].indexOf(id);

export function readConflicts(reply) {
  const got = each(reply, "conflict").map((c) => {
    const a = each(c.body, "a")[0];
    const b = each(c.body, "b")[0];
    return {
      title: field(c.body, "title"),
      a: a && { p: idOf(a.attrs.p), quote: clean(a.body) },
      b: b && { p: idOf(b.attrs.p), quote: clean(b.body) },
      why: field(c.body, "why"),
      fix: field(c.body, "fix"),
      sure: !/maybe/i.test(field(c.body, "sure")),
    };
  });
  if (!got.length) return none(reply) ? [] : null;
  return got.filter((c) => c.a?.quote && c.b?.quote && c.why);
}

export function readRemarks(reply) {
  const got = each(reply, "remark").map((r) => ({
    a: { p: idOf(r.attrs.p), quote: field(r.body, "quote") },
    why: field(r.body, "say"),
    fix: field(r.body, "try"),
    sure: true,
  }));
  if (!got.length) return none(reply) ? [] : null;
  return got.filter((r) => r.a.quote && r.why);
}

export function readMap(reply, parts) {
  const byId = new Map(parts.map((p) => [String(p.i), p]));
  const got = each(reply, "line")
    .filter((l) => byId.has(l.attrs.id) && clean(l.body))
    .map((l) => ({ title: byId.get(l.attrs.id).title, hash: byId.get(l.attrs.id).hash, line: clean(l.body) }));
  return got.length ? got : null;
}

const TYPES = new Set(["person", "place", "thing", "idea", "event"]);

export function readWorld(reply) {
  const got = each(reply, "entry").map((e) => ({
    type: TYPES.has(e.attrs.type) ? e.attrs.type : "thing",
    name: field(e.body, "name"),
    also: names(field(e.body, "also")),
    facts: each(e.body, "fact").map((f) => ({ text: clean(f.body), quote: clean(f.attrs.quote ?? ""), p: idOf(f.attrs.p) })).filter((f) => f.text),
    look: field(e.body, "look"),
  }));
  if (!got.length) return none(reply) ? [] : null;
  return got.filter((e) => e.name && (e.facts.length || e.look));
}

const seconds = (s) => {
  const n = Math.round(Number.parseFloat(s));
  return Number.isFinite(n) ? Math.min(60, Math.max(1, n)) : 3;
};

export function readShots(reply) {
  const got = each(reply, "shot").map((s) => {
    // One speaker's words can come back in several pieces; join them.
    const said = [];
    for (const l of each(s.body, "line")) {
      const who = clean(l.attrs.who ?? "");
      const words = clean(l.body);
      if (!words) continue;
      if (said.at(-1)?.who === who) said.at(-1).words += ` ${words}`;
      else said.push({ who, words });
    }
    return {
      p: idOf(s.attrs.p),
      who: names(field(s.body, "who")),
      where: field(s.body, "where"),
      size: field(s.body, "size"),
      angle: field(s.body, "angle"),
      picture: field(s.body, "picture"),
      light: field(s.body, "light"),
      action: field(s.body, "action"),
      camera: field(s.body, "camera"),
      line: said.map((l) => (l.who ? `${l.who}: ${l.words}` : l.words)).join(" / "),
      sound: field(s.body, "sound"),
      seconds: seconds(field(s.body, "seconds")),
    };
  });
  const good = got.filter((s) => s.picture || s.action);
  return good.length ? good : null;
}

export function readShotChange(reply) {
  const out = {};
  for (const f of ["where", "size", "angle", "picture", "light", "action", "camera", "line", "sound"]) {
    const m = each(reply, f)[0];
    if (m) out[f] = clean(m.body);
  }
  const who = each(reply, "who")[0];
  if (who) out.who = names(clean(who.body));
  const s = each(reply, "seconds")[0];
  if (s) out.seconds = seconds(s.body);
  return Object.keys(out).length ? out : null;
}

export function readRules(reply) {
  const got = each(reply, "rule").map((r) => ({ text: field(r.body, "say"), why: field(r.body, "why") })).filter((r) => r.text && countWords(r.text) < 60);
  return got.length ? got.slice(0, 3) : none(reply) ? [] : null;
}

/** Text returned in full, for the side-by-side lab. */
export function readWhole(reply) {
  const s = inner(reply, "piece") ?? reply;
  return body(s, "") || null;
}
