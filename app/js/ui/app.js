// The whole page: bar, manuscript, the three coloured sheets, and the views
// that take the manuscript's place.

import { KINDS, begin, copyText, downloadDoc, formatted, toggleLock, turnTo } from "./actions.js";
import { Icon, IconButton, Menu, cx } from "./bits.js";
import { Change } from "./change.js";
import { Checks } from "./checks.js";
import { Context } from "./context.js";
import { History } from "./history.js";
import { Limits } from "./limits.js";
import { Manuscript } from "./manuscript.js";
import { Nav } from "./nav.js";
import { Settings } from "./settings.js";
import { Shots } from "./shots.js";
import { Start } from "./start.js";
import { app, html, say, set, use, useDoc, useEffect, useRef, useState } from "./use.js";

const SHEETS = { change: Change, checks: Checks, context: Context };
const FULL = { shots: Shots, history: History, limits: Limits, settings: Settings, start: Start };

export function App() {
  const s = use((x) => ({ phase: x.phase, view: x.view, sheet: x.sheet, open: x.sheetOpen, nav: x.navOpen, doc: Boolean(x.docs[x.docId]), trouble: x.trouble, saves: x.saves, slow: x.slow }));
  if (s.phase === "opening") return html`<${Opening} slow=${s.slow} />`;
  const view = s.doc || s.view === "start" ? s.view : "start";
  const text = view === "text";
  const Full = FULL[view];
  return html`
    <div class=${cx("app", text && "with-tabs", text && s.open && "with-sheet", s.nav && "with-nav")}>
      <nav class="nav" id="nav" aria-label="Documents"><${Nav} /></nav>
      <button type="button" class="scrim" aria-label="Close the menu" tabindex="-1" onClick=${() => set({ navOpen: false })}></button>
      <${Bar} view=${view} />
      ${text && html`<${Tabs} />`}
      <main class="main">
        <${Notices} trouble=${s.trouble} saves=${s.saves} />
        <${Manuscript} hidden=${!text} />
        ${Full && html`<section class="full" key=${view}><${Full} /></section>`}
      </main>
      ${text && s.open && html`<${Sheet} name=${s.sheet} />`}
      <${Touch} />
      <${Toast} />
    </div>
  `;
}

const Opening = ({ slow }) => html`<div class="opening"><p class="wordmark">stet</p><p>${slow ? "Still opening your work. This is taking longer than usual." : "Opening your work"}</p></div>`;

function Notices({ trouble, saves }) {
  const { ai, paused, left } = use((s) => ({ ai: s.ai, paused: s.paused, left: s.left }));
  return html`
    ${trouble && html`<p class="notice grave">${trouble}</p>`}
    ${!trouble && !saves && html`<p class="notice grave">Nothing is being saved. Copy your text out before you close this page.</p>`}
    ${left.map((x) => html`<p class="notice grave" key=${x.id}>There’s another copy of “${x.title || "Untitled"}” that couldn’t be put in History. <button type="button" class="link" onClick=${() => copyText(x.text, "Copied.")}>Copy its text</button> <button type="button" class="link" onClick=${() => app.library.letGo(x.id)}>Let it go</button></p>`)}
    ${ai === "off" && html`<p class="notice">Claude can’t answer from this page right now. Reload it and choose Allow when it asks. Writing, notes and rules still work.</p>`}
    ${paused && html`<p class="notice">${paused.reason === "usage_limit" ? "You’ve reached your Claude usage limit. What’s waiting stays here until you carry on." : "Claude is taking too many requests from this page. Give it a minute."} <button type="button" class="link" onClick=${() => app.desk.queue.resume()}>Carry on</button></p>`}
  `;
}

const VIEWS = [{ id: "text", label: "Text" }, { id: "shots", label: "Shots" }, { id: "history", label: "History" }];

function Bar({ view }) {
  const doc = useDoc();
  const { saving, stuck, story, files, script, projectId, nav } = use((s) => ({
    saving: s.saving, stuck: s.stuck, story: Boolean(s.projects[s.projectId]?.story), files: s.can.files, script: s.docs[s.docId]?.kind === "script", projectId: s.projectId, nav: s.navOpen,
  }));
  const views = VIEWS.filter((v) => v.id !== "shots" || story || script);
  const keep = (patch) => app.library.put(`docs/${doc.id}`, patch);
  const about = doc && ["text", "shots", "history"].includes(view);
  return html`
    <header class="bar">
      <div class="to-nav"><${IconButton} icon="menu" label="Documents" aria-expanded=${nav ? "true" : "false"} aria-controls="nav" onClick=${() => set({ navOpen: !nav })} /></div>
      ${about && html`<div class="views" role="group" aria-label="View">${views.map((v) => html`<button type="button" key=${v.id} aria-pressed=${v.id === view ? "true" : "false"} onClick=${() => set({ view: v.id })}>${v.label}</button>`)}</div>`}
      <div class="bar-end">
        ${doc && html`<${Saved} saving=${saving} stuck=${stuck} />`}
        ${about && html`<${Menu} label="More for this document" items=${[
          { label: "Copy it, formatted", act: () => copyText(formatted(), "Copied. Paste it into your editor or a document.") },
          { label: "Copy as plain Markdown", act: () => copyText(app.library.doc(doc.id).text, "Copied.") },
          files && { label: "Download it", act: () => downloadDoc(app.library.doc(doc.id)) },
          view === "text" && { label: "Find in the text", act: () => app.editor.find() },
          { line: "a" },
          ...Object.entries(KINDS).map(([kind, label]) => ({ label: `Treat it as ${{ post: "a post", prose: "a story", script: "a script", notes: "notes" }[kind]}`, on: doc.kind === kind, act: () => keep({ kind }) })),
          { line: "b" },
          { label: "Move it up", act: () => app.shelf.move(doc.id, -1) },
          { label: "Move it down", act: () => app.shelf.move(doc.id, 1) },
          story && { label: doc.skip ? "Include it in readings" : "Leave it out of readings", note: doc.skip ? "" : "For notes and old drafts", act: () => keep({ skip: !doc.skip }) },
          { line: "c" },
          { label: "Delete this document", grave: true, act: () => set({ asking: { text: `Delete “${doc.title || "Untitled"}” with its history? This can’t be undone.`, yes: "Delete it", act: () => app.shelf.removeDoc(doc.id) } }) },
        ]} />`}
      </div>
      <${Asking} />
    </header>
  `;
}

function Saved({ saving, stuck }) {
  if (saving === "stuck") return html`<button type="button" class="saved grave" onClick=${() => say(stuck, { label: "Try again", act: app.library.tryAgain })}>Not saved</button>`;
  return html`<span class="saved" role="status">${saving === "saving" ? "Saving" : "Saved"}</span>`;
}

/** A question that has to be answered before something can't be undone. */
function Asking() {
  const q = use((s) => s.asking);
  const box = useRef();
  useEffect(() => {
    if (q) box.current?.showModal();
  }, [q]);
  if (!q) return null;
  const close = () => set({ asking: null });
  return html`<dialog ref=${box} class="asking-box" onClose=${close}><p>${q.text}</p><div class="actions"><button type="button" class="primary grave" onClick=${() => (box.current.close(), q.act())}>${q.yes}</button><button type="button" class="quiet" autofocus onClick=${() => box.current.close()}>Cancel</button></div></dialog>`;
}

const TABS = [{ id: "change", label: "Change" }, { id: "checks", label: "Checks" }, { id: "context", label: "Context" }];

function Tabs() {
  const { sheet, open, ready, flags, busy } = use((s) => {
    const mine = (f) => f.status === "open" && f.projectId === s.projectId && (s.projects[s.projectId]?.story || f.a.docId === s.docId);
    return {
      sheet: s.sheet, open: s.sheetOpen,
      ready: Object.values(s.edits).filter((e) => e.open && e.status === "ready" && e.projectId === s.projectId).length,
      flags: Object.values(s.findings).filter(mine).length,
      busy: s.jobs.some((j) => j.about.editId) ? "change" : s.jobs.some((j) => j.kind === "check") ? "checks" : "",
    };
  });
  const count = { change: ready, checks: flags };
  return html`
    <div class="tabs" role="group" aria-label="Sheets">
      ${TABS.map((t) => html`
        <button type="button" key=${t.id} class=${cx("tab", t.id)} aria-pressed=${open && t.id === sheet ? "true" : "false"} aria-controls="sheet" onClick=${() => turnTo(t.id)}>
          <span>${t.label}</span>${count[t.id] > 0 && html`<b class="tab-count" aria-label=${t.id === "change" ? `${count[t.id]} ready` : `${count[t.id]} open`}>${count[t.id]}</b>`}${busy === t.id && !count[t.id] && html`<i class="tab-busy" aria-label="working"></i>`}
        </button>`)}
    </div>
  `;
}

function Sheet({ name }) {
  const showing = use((s) => `${s.showing ?? ""}${s.places && !s.places.aside ? "places" : ""}`);
  const box = useRef();
  useEffect(() => box.current?.scrollTo(0, 0), [name, showing]);
  const Inside = SHEETS[name];
  return html`<aside class=${`sheet ${name}`} id="sheet" tabindex="-1" ref=${box} aria-label=${TABS.find((t) => t.id === name).label}><${Inside} key=${name} /></aside>`;
}

/** With a finger there's no room beside a selection, so its buttons sit at the foot of the page. */
function Touch() {
  const { some, text, sheet, mode } = use((s) => ({ some: s.sel.to > s.sel.from, text: s.view === "text", sheet: s.sheetOpen, mode: s.sheet }));
  const [fine] = useState(() => matchMedia("(pointer: fine)").matches);
  if (fine || !some || !text || (sheet && mode === "change")) return null;
  return html`<div class="touch" onPointerDown=${(e) => e.preventDefault()}><${SelectionButtons} /></div>`;
}

export const SelectionButtons = () => html`
  <button type="button" onClick=${() => begin("change")}>Change</button>
  <button type="button" onClick=${() => begin("ask")}>Ask</button>
  <button type="button" onClick=${() => toggleLock(app.editor.selection())}><${Icon} name="lock" size=${18} />Lock</button>
`;

function Toast() {
  const t = use((s) => s.toast);
  return html`<div class="toasts" role="status">${t && html`<p class="toast" key=${t.key}><span>${t.text}</span>${t.action && html`<button type="button" onClick=${() => (set({ toast: null }), t.action.act())}>${t.action.label}</button>`}<${IconButton} icon="close" label="Dismiss" onClick=${() => set({ toast: null })} /></p>`}</div>`;
}
