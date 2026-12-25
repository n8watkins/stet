// What is marked in the text. Each mark takes the colour of the sheet it
// belongs to: yellow for changes, pink for checks, blue for context.

import { breaks, readCheck, rulesFor } from "../engine/rules.js";
import { aimOf, homeOf, isWide } from "../app/aim.js";

export function marksFor(s, doc, spotsOf) {
  const out = doc.locks.map((k) => ({ from: k.from, to: k.to, cls: "mk-lock" }));
  const front = s.sheetOpen ? s.sheet : "";
  const busy = new Set(s.jobs.map((j) => j.about.editId));
  const add = (at, cls, data) => out.push({ from: at.from, to: at.to, spot: at.from === at.to, cls, data });

  for (const e of Object.values(s.edits)) {
    if (e.docId !== doc.id || !e.open) continue;
    const state = front === "change" && e.id === s.showing ? "showing" : busy.has(e.id) ? "working" : e.status;
    add(e, `mk-${state}`, { "data-edit": e.id });
  }

  if (front === "change" && s.places && !s.places.aside && s.places.projectId === doc.projectId) {
    for (const p of s.places.list) if (p.docId === doc.id) add(p, p.on ? "mk-place" : "mk-place mk-off");
  } else if (front === "change" && !s.showing && homeOf(s.draft, s.docs, doc.id) === doc.id && (s.aiming || s.phone || s.draft.ask.trim())) {
    const aim = aimOf(doc, s.draft, s.sel);
    if (!isWide(aim.scope)) add(aim, "mk-target");
  }

  for (const f of Object.values(s.findings)) {
    if (f.status !== "open" || (f.a.docId !== doc.id && f.b?.docId !== doc.id)) continue;
    const at = spotsOf(f);
    for (const side of [at?.a, at?.b]) if (side?.docId === doc.id) add(side, "mk-flag", { "data-finding": f.id });
  }
  if (front === "checks") {
    for (const r of rulesFor(Object.values(s.rules), doc)) for (const b of breaks(doc.text, readCheck(r.text), doc.kind)) add(b, "mk-break");
  }
  if (s.flash?.docId === doc.id) add(s.flash, "mk-flash");
  return out;
}
