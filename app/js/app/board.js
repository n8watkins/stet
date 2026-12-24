// Storyboards: a scene drawn up as shots, each of which can be changed
// without touching the others.

import { label, shotPrompt, shotsPrompt } from "../engine/prompts.js";
import { readShotChange, readShots } from "../engine/parse.js";
import { lookKey, outdated } from "../engine/shots.js";
import { sections } from "../engine/outline.js";
import { explain } from "../platform/claude.js";

const QUIET = new Set(["cancelled", "replaced"]);

export function makeBoard({ store, library, desk, say }) {
  const S = store.get;

  const look = (projectId) => ({
    entries: Object.values(S().entries).filter((e) => e.projectId === projectId),
    style: S().projects[projectId]?.style ?? "",
  });
  const shotsOf = (docId, scene) =>
    Object.values(S().shots).filter((s) => s.docId === docId && (scene === undefined || s.scene === scene)).sort((a, b) => a.order - b.order);

  /** The scenes of a document with their shots, and any shots whose scene is gone. */
  function scenesOf(doc) {
    const count = new Map();
    const list = sections(doc.text, doc.kind)
      .filter((s) => s.words > 3)
      .map((s) => {
        // Two scenes can share a heading, so number the repeats.
        const n = (count.get(s.title) ?? 0) + 1;
        count.set(s.title, n);
        const key = n > 1 ? `${s.title} (${n})` : s.title;
        return { ...s, key, shots: shotsOf(doc.id, key) };
      });
    const known = new Set(list.map((s) => s.key));
    const lost = shotsOf(doc.id).filter((s) => !known.has(s.scene));
    return { list, lost };
  }

  /** Draw a scene up as shots, in place of any it had. */
  async function draw(docId, scene, ask = "") {
    library.sync();
    const doc = library.doc(docId);
    const text = doc.text.slice(scene.from, scene.to);
    const { text: marked } = label([{ ...doc, text }]);
    const r = await desk.run({
      kind: "shots", label: scene.title, rank: 8, key: `shots:${docId}:${scene.key}`, about: { docId, scene: scene.key },
      prompt: shotsPrompt({ doc, marked, facts: desk.factsFor(doc.projectId, `${text}\n${ask}`), ask }),
    });
    const got = r.ok ? readShots(r.value) : null;
    if (!got) {
      const error = r.ok ? { code: "unreadable" } : r.error;
      if (!QUIET.has(error.code)) say(explain(error));
      return 0;
    }
    const known = look(doc.projectId);
    for (const s of shotsOf(docId, scene.key)) library.remove(`shots/${s.id}`);
    const start = scene.i * 1000;
    got.forEach(({ p, ...s }, i) => library.add("shots", { projectId: doc.projectId, docId, scene: scene.key, sceneHash: scene.hash, order: start + i, picture_id: "", ...s, lookKey: lookKey(s, known) }));
    return got.length;
  }

  /**
   * Save a change to a shot. New people or a new place bring other looks with
   * them, which doesn't make the shot out of date.
   */
  function keep(id, patch) {
    const shot = S().shots[id];
    const known = look(shot.projectId);
    const fresh = ("who" in patch || "where" in patch) && !("lookKey" in patch) && shot.lookKey === lookKey(shot, known);
    library.put(`shots/${id}`, { ...patch, ...(fresh && { lookKey: lookKey({ ...shot, ...patch }, known) }) });
  }

  /** Change one shot. The rest of the board isn't sent and can't move. */
  async function change(id, ask) {
    const shot = S().shots[id];
    const facts = desk.factsFor(shot.projectId, [...(shot.who ?? []), shot.where, ask].join("\n"));
    const r = await desk.run({ kind: "shot", label: ask, rank: 9, key: `shot:${id}`, about: { shot: id }, prompt: shotPrompt({ shot: { ...shot, who: (shot.who ?? []).join("; ") }, ask, facts }) });
    const got = r.ok ? readShotChange(r.value) : null;
    if (!got) {
      const error = r.ok ? { code: "unreadable" } : r.error;
      if (!QUIET.has(error.code)) say(explain(error));
      return null;
    }
    if (!S().shots[id]) return null;
    const was = Object.fromEntries([...Object.keys(got), "lookKey"].map((k) => [k, S().shots[id][k] ?? ""]));
    keep(id, got);
    return was;
  }

  const stale = (shot, scene, known) => outdated(shot, { ...known, sceneHash: scene ? scene.hash : "" });

  /** The writer has looked at a shot and it still holds. */
  function stands(shot, scene) {
    library.put(`shots/${shot.id}`, { sceneHash: scene?.hash ?? shot.sceneHash, lookKey: lookKey(shot, look(shot.projectId)) });
  }

  function add(docId, scene, after) {
    const doc = library.doc(docId);
    const list = shotsOf(docId, scene.key);
    const i = after ? list.findIndex((s) => s.id === after.id) : list.length - 1;
    const order = !list.length ? scene.i * 1000 : i + 1 < list.length ? (list[i].order + list[i + 1].order) / 2 : list[i].order + 1;
    const s = { who: [], where: list[i]?.where ?? "", size: "medium", angle: "eye level", picture: "", light: list[i]?.light ?? "", action: "", camera: "still", line: "", sound: "", seconds: 3 };
    return library.add("shots", { projectId: doc.projectId, docId, scene: scene.key, sceneHash: scene.hash, order, picture_id: "", ...s, lookKey: lookKey(s, look(doc.projectId)) });
  }

  return { look, scenesOf, draw, change, keep, stale, stands, add };
}
