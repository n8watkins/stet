// Projects and the documents in them: making, opening, ordering, throwing away.

import { cleanImport, guessKind, namesChapter, splitChapters, takeTitle } from "../engine/markdown.js";
import { MOST_BYTES, weigh } from "./library.js";
import { SAMPLE } from "./sample.js";

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.made ?? 0) - (b.made ?? 0);
const TITLE_LINE = /^title:[ \t]*(.+)$/im;

/**
 * What a pasted text or a file would become: [{ title, kind, text }], one for
 * each chapter if `split` is on and there are any. The first then has the
 * name of the whole in `book`, if it had one.
 */
export function readIn(raw, name = "", { split = true } = {}) {
  const kind = guessKind(raw, name);
  const named = name.replace(/\.[a-z]{1,8}$/i, "").replace(/[_-]+/g, " ").trim();
  if (kind === "script") {
    const text = cleanImport(raw, "script");
    const head = text.slice(0, Math.max(0, text.search(/\n[ \t]*\n/)));
    return [{ title: TITLE_LINE.exec(head)?.[1].replace(/[*_]/g, "").trim() || named, kind, text }];
  }
  const all = cleanImport(raw);
  const got = takeTitle(all);
  // A book can open on its first chapter, with no title of its own.
  const parts = split ? splitChapters(namesChapter(got.title) ? all : got.text) : [];
  if (parts.length) return parts.map((p, i) => ({ ...p, kind: "prose", ...(!i && got.title && !namesChapter(got.title) && { book: got.title }) }));
  return [{ title: got.title || named, kind, text: got.text }];
}

export const tooLong = (text) => weigh(text) > MOST_BYTES - 5000;

export function makeShelf({ store, library }) {
  const S = store.get;
  const projects = () => Object.values(S().projects).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  const docsOf = (projectId) => Object.values(S().docs).filter((d) => d.projectId === projectId).sort(byOrder);

  const usualKind = (projectId) => docsOf(projectId).at(-1)?.kind ?? (S().projects[projectId]?.story ? "prose" : "post");

  function newDoc(projectId, { title = "", kind = usualKind(projectId), text = "" } = {}) {
    const now = Date.now();
    const order = Math.max(-1, ...docsOf(projectId).map((d) => d.order ?? 0)) + 1;
    return library.add("docs", { projectId, title, kind, text, order, made: now, rev: 0, by: library.me, aim: "", map: [], locks: [] });
  }

  function newProject({ name = "", story = false, docs = [] }) {
    const projectId = library.add("projects", { name: name.trim() || (story ? "Untitled story" : "Posts"), story, style: "", reads: {} });
    const ids = (docs.length ? docs : [{}]).map((d) => newDoc(projectId, d));
    open(ids[0]);
    return projectId;
  }

  /** Put texts in as new documents at the end of a project. Returns their ids. */
  const bringIn = (projectId, docs) => docs.map((d) => newDoc(projectId, d));

  function open(docId, { view = "text" } = {}) {
    library.sync();
    const doc = S().docs[docId];
    if (!doc) return;
    const s = S();
    const moved = s.docId !== docId;
    store.set({
      docId, projectId: doc.projectId, view, navOpen: false,
      ...(moved && { showing: null, report: null, sel: { from: 0, to: 0 } }),
      // A request that's half written stays with the text it's about.
      ...(moved && !s.draft.ask.trim() && { draft: { ...s.draft, docId, at: null, scope: null, use: {} } }),
      ...(moved && s.answer?.state !== "working" && { answer: null }),
      ...(s.projectId !== doc.projectId && { found: null, learned: null }),
    });
  }

  /** Open a project at the document that was worked on last. */
  function openProject(projectId) {
    const last = [...docsOf(projectId)].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
    open(last?.id ?? newDoc(projectId));
  }

  /** Swap a document with the one before or after it. */
  function move(docId, by) {
    const list = docsOf(S().docs[docId].projectId);
    const i = list.findIndex((d) => d.id === docId);
    if (!list[i + by]) return false;
    const next = [...list];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    next.forEach((d, order) => d.order !== order && library.put(`docs/${d.id}`, { order }));
    return true;
  }

  function removeDoc(docId) {
    const { projectId } = S().docs[docId];
    const list = docsOf(projectId);
    const i = list.findIndex((d) => d.id === docId);
    const next = list[i + 1] ?? list[i - 1];
    if (S().docId === docId) open(next?.id ?? newDoc(projectId));
    library.removeDoc(docId);
  }

  /** Throw away a project and everything in it. */
  function removeProject(projectId) {
    const s = S();
    const next = projects().find((p) => p.id !== projectId);
    if (s.projectId === projectId) {
      if (next) openProject(next.id);
      else store.set({ projectId: null, docId: null, view: "text", showing: null, report: null, answer: null, places: null });
    }
    for (const d of docsOf(projectId)) library.removeDoc(d.id);
    for (const name of ["entries", "findings", "readers", "edits", "shots"]) {
      for (const x of Object.values(S()[name])) if (x.projectId === projectId) library.remove(`${name}/${x.id}`);
    }
    for (const r of Object.values(S().rules)) if (r.where === `project:${projectId}`) library.remove(`rules/${r.id}`);
    library.remove(`projects/${projectId}`);
  }

  /** A made-up story and script to look around in. */
  function addSample() {
    const projectId = library.add("projects", { name: SAMPLE.name, story: true, style: SAMPLE.style, reads: {} });
    const ids = SAMPLE.docs.map((d) => newDoc(projectId, d));
    SAMPLE.docs.forEach((d, i) => d.aim && library.put(`docs/${ids[i]}`, { aim: d.aim }));
    SAMPLE.entries.forEach((e, order) => library.add("entries", { projectId, order, also: [], facts: [], look: "", send: "named", ...e }));
    SAMPLE.rules.forEach((text, i) => library.add("rules", { text, where: `project:${projectId}`, on: true, order: i }));
    open(ids[0]);
    return projectId;
  }

  return { projects, docsOf, newDoc, newProject, bringIn, open, openProject, move, removeDoc, removeProject, addSample };
}
