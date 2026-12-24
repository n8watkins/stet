// The left side: which project, which document, and where in it.

import { depths, sectionAt, sections } from "../engine/outline.js";
import { jump } from "./actions.js";
import { Icon, Menu, cx, plural } from "./bits.js";
import { app, html, set, use, useMemo } from "./use.js";

export function Nav() {
  const { projects, docs, projectId, docId, sel, view, edits, findings } = use((s) => ({
    projects: s.projects, docs: s.docs, projectId: s.projectId, docId: s.docId, sel: s.sel, view: s.view, edits: s.edits, findings: s.findings,
  }));
  const project = projects[projectId];
  const list = useMemo(() => (project ? app.shelf.docsOf(projectId) : []), [docs, projectId]);
  const doc = docs[docId];
  const parts = useMemo(() => (doc ? sections(doc.text, doc.kind) : []), [doc?.text, doc?.kind]);
  const inset = useMemo(() => depths(parts), [parts]);
  const here = sectionAt(parts, sel.from);
  const ready = useMemo(() => Object.values(edits).filter((e) => e.open && e.status === "ready"), [edits]);
  const open = useMemo(() => Object.values(findings).filter((f) => f.status === "open"), [findings]);
  const others = app.shelf.projects().filter((p) => p.id !== projectId);
  const go = (patch) => set({ navOpen: false, ...patch });

  return html`
    <a class="wordmark" href="#" onClick=${(e) => (e.preventDefault(), go({ view: project ? "text" : "start" }))}>stet</a>
    ${project && html`
      <${Menu} label="Change project" text=${project.name} align="left" class="projects" items=${[
        ...others.map((p) => ({ label: p.name, act: () => app.shelf.openProject(p.id) })),
        others.length > 0 && { line: "a" },
        { label: "New project", act: () => go({ view: "start", into: null }) },
        { label: `Bring something into “${project.name}”`, act: () => go({ view: "start", into: projectId }) },
      ]} />
      <ul class="docs">
        ${list.map((d) => {
          const on = d.id === docId;
          const waits = ready.filter((e) => e.docId === d.id).length;
          const flags = open.filter((f) => f.a.docId === d.id || f.b?.docId === d.id).length;
          return html`
            <li key=${d.id}>
              <button type="button" class=${cx("doc", on && "on")} aria-current=${on && view !== "start" ? "page" : undefined} onClick=${() => app.shelf.open(d.id, { view: on || !["shots", "history"].includes(view) ? "text" : view })}>
                <span>${d.title || "Untitled"}</span>
                ${waits > 0 && html`<i class="flag yellow" title=${`${plural(waits, "change")} ready for you`}>${waits}</i>`}
                ${flags > 0 && html`<i class="flag pink" title=${`${plural(flags, "finding")} open`}>${flags}</i>`}
              </button>
              ${on && parts.length > 1 && html`
                <ul class="parts">${parts.map((p) => html`<li key=${p.i} style=${`--in:${Math.min(inset[p.i], 2)}`}><button type="button" class=${cx(p.i === here?.i && "on")} onClick=${() => (go({}), jump({ docId, from: p.from, to: p.from }))}>${p.title}</button></li>`)}</ul>`}
            </li>`;
        })}
        <li><button type="button" class="doc new" onClick=${() => { app.shelf.open(app.shelf.newDoc(projectId)); setTimeout(() => document.getElementById("title")?.focus(), 60); }}><${Icon} name="plus" size=${18} /><span>New document</span></button></li>
      </ul>
      <ul class="elsewhere">
        <li><button type="button" class=${cx("doc", view === "limits" && "on")} onClick=${() => go({ view: "limits" })}>What Claude gets wrong</button></li>
        <li><button type="button" class=${cx("doc", view === "settings" && "on")} onClick=${() => go({ view: "settings" })}>Settings</button></li>
      </ul>`}
  `;
}
