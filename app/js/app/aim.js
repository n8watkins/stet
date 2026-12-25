// Working out which words the writer means: the selection, or the sentence,
// paragraph or section around the cursor.

import { blockAt, blocks, sentences, tighten } from "../engine/text.js";
import { sectionAt, sections } from "../engine/outline.js";

const SCOPES = {
  selection: "Selection",
  sentence: "Sentence",
  paragraph: "Paragraph",
  section: "Section",
  piece: "Whole piece",
  story: "Whole story",
};
const SCRIPT = { paragraph: "Speech or action", section: "Scene", piece: "Whole script" };
export const scopeName = (scope, kind) => (kind === "script" && SCRIPT[scope]) || SCOPES[scope];

export const isScope = (scope) => scope in SCOPES;

/** A scope that takes in everything, so nothing is rewritten, only looked for. */
export const isWide = (scope) => scope === "piece" || scope === "story";

const hasWords = (text, sel) => sel.to > sel.from && Boolean(text.slice(sel.from, sel.to).trim());

/** { scope, from, to } for a scope, or for the best guess when none is given. */
export function aimAt(doc, sel, scope) {
  const { text, kind } = doc;
  const end = text.length;
  const s = { from: Math.min(sel?.from ?? 0, end), to: Math.min(sel?.to ?? 0, end) };
  const pick = scope === "selection" && !hasWords(text, s) ? null : scope;
  const want = pick ?? (hasWords(text, s) ? "selection" : "paragraph");
  if (isWide(want)) return { scope: want, ...tighten(text, 0, end) };
  if (!text.trim()) return { scope: want, from: 0, to: 0 };
  if (want === "selection") return { scope: want, ...tighten(text, s.from, s.to) };
  if (want === "section") {
    const part = sectionAt(sections(text, kind), s.from);
    return { scope: want, ...tighten(text, part.from, part.to) };
  }
  const over = blocks(text, kind).filter((b) => b.from < s.to && b.to > s.from);
  const first = over[0] ?? blockAt(text, s.from, kind);
  const last = over.at(-1) ?? first;
  if (want === "sentence") {
    const list = sentences(text.slice(first.from, last.to), first.from);
    const hit = list.find((x) => s.from >= x.from && s.from <= x.to) ?? list.find((x) => x.from >= s.from) ?? list.at(-1);
    if (hit) return { scope: want, from: hit.from, to: hit.to };
  }
  return { scope: want, from: first.from, to: last.to };
}

/** Where new text goes: at the cursor, or as a new paragraph after this one. */
export function spotAt(doc, sel, inline) {
  const { text, kind } = doc;
  const pos = Math.min(sel?.to ?? text.length, text.length);
  if (inline) return { from: pos, to: pos };
  const at = blockAt(text, pos, kind)?.to ?? text.length;
  return { from: at, to: at };
}

/** The document a request is about. Once something is typed it stays there, whatever is opened to read. */
export const homeOf = (draft, docs, docId) => (draft.ask.trim() && docs[draft.docId] ? draft.docId : docId);

/** With nothing written yet there is nothing to change, only something to write. */
export const modeOf = (doc, draft) => (draft.mode === "change" && !doc.text.trim() ? "write" : draft.mode);

/**
 * What a request in the form is about, as the text stands. Once something is
 * typed the place is pinned, so clicking about doesn't move it, but a pinned
 * paragraph still means the whole paragraph if it has grown since.
 */
export function aimOf(doc, draft, sel) {
  const at = draft.docId && draft.docId !== doc.id ? null : draft.at;
  const from = at ?? sel;
  if (modeOf(doc, draft) === "write") return { scope: draft.inline ? "cursor" : "after", ...spotAt(doc, from, draft.inline) };
  if (at?.scope === "selection" && at.from < at.to) return at;
  return aimAt(doc, from, at?.scope ?? draft.scope);
}

/**
 * A half-written request, pointed at another place. Selected words are taken
 * as they are; a tap means the sentence, paragraph or section it landed in.
 */
export function aimAgain(doc, draft, sel) {
  if (sel.from < sel.to) return { ...draft, docId: doc.id, scope: null, at: { scope: "selection", from: sel.from, to: sel.to } };
  const was = draft.at?.scope ?? draft.scope;
  if (isWide(was)) return draft;
  const { scope, from, to } = aimOf(doc, { ...draft, scope: isScope(was) ? was : null, at: null }, sel);
  return { ...draft, docId: doc.id, at: { scope, from, to } };
}
