// Reading that goes on after a change, and readers the writer can call on.
// They only ever leave findings. They never touch the text.

import { bytes, countWords } from "../engine/text.js";
import { checkPrompt, label, mapPrompt, readPrompt } from "../engine/prompts.js";
import { readConflicts, readMap, readRemarks } from "../engine/parse.js";
import { fit, pairKey, stillThere, verify } from "../engine/findings.js";
import { linesOf, sections, withLines } from "../engine/outline.js";
import { keptSentences } from "../engine/diff.js";
import { explain } from "../platform/claude.js";
import { ROOM } from "./desk.js";
import { readersFor } from "./readers.js";

const SETTLE = 4000;
const QUIET = new Set(["cancelled", "replaced"]);

export function makeChecks({ store, library, desk, say, settle = SETTLE }) {
  const S = store.get;
  let waiting = [];
  let timer = null;
  const queued = new Map();
  /** Each document as it was when something last read it, for this visit. */
  const seen = new Map();

  const settings = () => S().settings.app ?? {};
  const readersOf = (projectId) => readersFor(S().projects[projectId], S().readers, library.docsOf(projectId).map((d) => d.kind));
  const count = () => store.set({ unread: waiting.length });

  /** A change has gone in. Read the rest once things have settled. */
  function after(change) {
    waiting.push(change);
    count();
    if (change.findingId && S().findings[change.findingId]) library.remove(`findings/${change.findingId}`);
    tidy(change.projectId);
    arm();
  }

  /** A change was taken back out before anything read it. */
  function before(editId) {
    waiting = waiting.filter((c) => c.editId !== editId);
    count();
  }

  function arm() {
    clearTimeout(timer);
    if (settings().auto !== false && S().ai === "ready" && waiting.length) timer = setTimeout(go, settle);
  }

  /** Whether the writer is still deciding on other steps of the same idea. */
  function undecided() {
    const ideas = new Set(waiting.map((c) => c.ideaId).filter(Boolean));
    return ideas.size > 0 && Object.values(S().edits).some((e) => e.open && ideas.has(e.ideaId) && e.status !== "failed");
  }

  function go({ now = false } = {}) {
    clearTimeout(timer);
    if (!waiting.length || (!now && undecided())) return;
    const batch = waiting;
    waiting = [];
    count();
    for (const projectId of new Set(batch.map((c) => c.projectId))) {
      const mine = batch.filter((c) => c.projectId === projectId);
      for (const r of readersOf(projectId)) if (r.when === "change") read(r, { docId: mine.at(-1).docId, changes: mine });
      if (settings().map !== false) for (const id of new Set(mine.map((c) => c.docId))) if (library.doc(id)?.map?.length) updateMap(id);
    }
  }

  /** Have one reader read. With `changes`, only for what those changes caused. */
  async function read(reader, { docId, changes = [] }) {
    library.sync();
    const here = library.doc(docId);
    const { projectId } = here;
    const story = Boolean(S().projects[projectId]?.story);
    const key = `check:${projectId}:${reader.id}`;
    // A reading that hasn't started yet is replaced by this one, so take on its changes.
    const all = changes.length ? [...(queued.get(key) ?? []), ...changes] : [];
    queued.set(key, all);

    const pool = story ? library.docsOf(projectId).filter((d) => !d.skip || d.id === docId) : [here];
    const { read: docs, left } = fit(pool, ROOM, [docId, ...all.map((c) => c.docId)], all.map((c) => `${c.before}\n${c.after}`).join("\n"));
    const { text, at } = label(docs);
    const known = Object.values(S().findings).filter((f) => f.projectId === projectId);
    const settled = known.filter((f) => f.status === "left").map((f) => `${f.title || f.why} (“${f.a.quote}”${f.b ? ` and “${f.b.quote}”` : ""})`);
    // Many changes at once share the room there is, so the request still fits.
    const most = Math.max(200, Math.min(4000, Math.floor(8000 / Math.max(1, all.length))));
    const marked = all.map((c) => {
      const doc = docs.find((d) => d.id === c.docId);
      const found = c.after.trim() ? (doc?.text.indexOf(c.after.trim()) ?? -1) : -1;
      const pos = found < 0 ? c.from : found;
      const p = [...at].find(([, v]) => v.docId === c.docId && pos <= v.to)?.[0] ?? "";
      return { p, before: c.before.trim().slice(0, most), after: c.after.trim().slice(0, most) };
    });
    const ask = { marked: text, facts: desk.factsFor(projectId, text), settled, brief: reader.brief, notRead: left.length ? `Left out for lack of room: ${left.map((d) => d.title || "Untitled").join(", ")}` : "" };
    const r = await desk.run({
      kind: "check", label: reader.name, rank: all.length ? 2 : 5, key, about: { reader: reader.id, projectId, docId }, strong: Boolean(settings().strong),
      prompt: reader.pairs ? checkPrompt({ ...ask, changes: marked }) : readPrompt(ask),
    });
    if (r.error?.code === "replaced") return null;
    if (queued.get(key) === all) queued.delete(key);
    if (!S().projects[projectId]) return null;
    const about = { docId: story ? "" : docId };
    const raw = r.ok ? (reader.pairs ? readConflicts : readRemarks)(r.value) : null;
    if (!raw) {
      const error = r.ok ? { code: "unreadable" } : r.error;
      if (!QUIET.has(error.code)) note(projectId, reader.id, { ...about, failed: explain(error) });
      return null;
    }
    for (const d of docs) seen.set(d.id, d.text);
    library.sync();
    tidy(projectId);
    const open = Object.values(S().findings).filter((f) => f.projectId === projectId);
    const { kept, dropped } = verify(raw, docs.map((d) => library.doc(d.id)).filter(Boolean), at, new Set(open.map(pairKey)));
    for (const f of kept) {
      library.add("findings", { projectId, reader: reader.id, title: f.title ?? "", why: f.why, fix: f.fix ?? "", sure: f.sure, a: place(f.a), b: f.b ? place(f.b) : null, status: "open", after: all.length > 0 });
    }
    note(projectId, reader.id, { ...about, failed: "", docs: docs.length, words: docs.reduce((n, d) => n + countWords(d.text), 0), left: left.map((d) => d.title || "Untitled"), found: kept.length, dropped, changes: all.length });
    return kept.length;
  }
  const place = ({ docId, from, to, quote }) => ({ docId, from, to, quote });

  function note(projectId, readerId, body) {
    const p = S().projects[projectId];
    library.put(`projects/${projectId}`, { reads: { ...(p.reads ?? {}), [readerId]: { ...body, at: Date.now() } } });
  }

  /** Clear findings whose words are no longer in the text. Returns how many. */
  function tidy(projectId) {
    library.sync();
    const docs = library.docsOf(projectId);
    let gone = 0;
    for (const f of Object.values(S().findings)) {
      if (f.projectId !== projectId || stillThere(f, docs)) continue;
      library.remove(`findings/${f.id}`);
      if (f.status === "open") gone++;
    }
    return gone;
  }

  const leave = (id) => library.put(`findings/${id}`, { status: "left" });
  const raise = (id) => library.put(`findings/${id}`, { status: "open" });
  const forget = (id) => library.remove(`findings/${id}`);

  /** Where a finding's words are now. */
  function spots(f) {
    return stillThere(f, library.docsOf(f.projectId));
  }

  /** Ask for the edit that would settle a finding, on one side of it or the other. */
  function fix(id, side) {
    library.sync();
    const f = S().findings[id];
    const spot = f && spots(f);
    if (!spot) {
      if (f) tidy(f.projectId);
      say("That text has already changed, so this one was cleared.");
      return null;
    }
    const at = spot[side];
    const doc = library.doc(at.docId);
    const block = desk.blockOf(doc, at);
    const other = side === "a" ? f.b : f.a;
    const ask = f.fix && (!f.b || side === "b") ? f.fix : other ? `Bring this in line with another passage, which stays as it is: “${other.quote}”. The conflict: ${f.why}` : `Fix what a reader pointed out here: ${f.why}`;
    const editId = desk.makeEdit(doc, { from: block.from, to: Math.max(block.to, at.to), ask, findingId: id });
    store.set({ report: null });
    desk.look(editId);
    desk.send(editId);
    return editId;
  }

  /** How many sentences are different from when something last read a document, on this visit. */
  function drift(docId) {
    const doc = library.doc(docId);
    if (!doc) return 0;
    if (!seen.has(docId)) seen.set(docId, doc.text);
    const was = seen.get(docId);
    if (was === doc.text) return 0;
    return Math.max(keptSentences(doc.text, was).gone.length, keptSentences(was, doc.text).gone.length);
  }

  /** One line on what each part says, for the parts that have changed or have none. */
  async function updateMap(docId, { all = false } = {}) {
    library.sync();
    const doc = library.doc(docId);
    let room = ROOM;
    const parts = withLines(sections(doc.text, doc.kind), doc.map)
      .filter((s) => s.words > 3 && !s.mine && (all || !s.line || s.old))
      .map((s) => ({ ...s, text: doc.text.slice(s.from, s.to) }))
      .filter((s) => (room -= bytes(s.text) * 1.08 + 80) > 0);
    if (!parts.length) return 0;
    const r = await desk.run({ kind: "map", label: "A line on each part", rank: 1, key: `map:${docId}`, about: { docId }, prompt: mapPrompt({ doc, parts }) });
    const lines = r.ok ? readMap(r.value, parts) : null;
    if (!lines) {
      const error = r.ok ? { code: "unreadable" } : r.error;
      if (!QUIET.has(error.code)) say(explain(error));
      return 0;
    }
    const now = library.doc(docId);
    if (!now) return 0;
    const shape = sections(now.text, now.kind);
    const had = withLines(shape, now.map);
    // A line the writer wrote stays theirs, however old it is.
    const got = withLines(shape, lines.map((l) => ({ ...l, i: -1 })));
    const best = got.map((g, i) => (g.line && !had[i].mine && (!had[i].line || had[i].old) ? g : had[i]));
    library.put(`docs/${docId}`, { map: linesOf(best) });
    return lines.length;
  }

  return { after, before, arm, go, read, tidy, leave, raise, forget, fix, spots, drift, updateMap, readersOf };
}
