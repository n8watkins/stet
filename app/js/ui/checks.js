// The pink sheet: what the readers found, and who reads for what. Nothing
// here ever changes the text by itself.

import { breaks, readCheck, rulesFor } from "../engine/rules.js";
import { jump } from "./actions.js";
import { Choices, Fold, Grow, Icon, Inline, Sure, Working, ago, cx, plural } from "./bits.js";
import { app, html, set, use, useDoc, useEffect, useMemo, useProject, useRef, useState } from "./use.js";

export function Checks() {
  const doc = useDoc();
  const project = useProject();
  const { findings, docs } = use((s) => ({ findings: s.findings, docs: s.docs }));
  if (!doc || !project) return null;
  const mine = Object.values(findings).filter((f) => f.projectId === project.id && (project.story || f.a.docId === doc.id));
  const open = mine.filter((f) => f.status === "open").sort((a, b) => b.at - a.at);
  const left = mine.filter((f) => f.status === "left").sort((a, b) => b.at - a.at);
  return html`
    <${Status} doc=${doc} project=${project} open=${open.length} />
    ${open.length > 0 && html`<ul class="findings">${open.map((f) => html`<${Finding} key=${f.id} f=${f} docs=${docs} many=${project.story} />`)}</ul>`}
    <${Broken} doc=${doc} />
    <${Readers} doc=${doc} project=${project} />
    ${left.length > 0 && html`
      <${Fold} id="left" title="Left as is" count=${left.length}>
        <ul class="left">${left.map((f) => html`
          <li key=${f.id}><p><b>${f.title || "A remark"}.</b> ${f.why}</p><button type="button" class="link" onClick=${() => app.checks.raise(f.id)}>Raise it again</button></li>`)}
        </ul>
      <//>`}
  `;
}

/** When this was last read, what has changed since, and a way to have it read now. */
function Status({ doc, project, open }) {
  const { jobs, unread, off } = use((s) => ({ jobs: s.jobs, unread: s.unread, off: s.settings.app?.auto === false }));
  const reading = jobs.filter((j) => j.kind === "check" && j.about.projectId === project.id);
  const reads = Object.values(project.reads ?? {}).filter((r) => !r.failed && (!r.docId || r.docId === doc.id));
  const last = Math.max(0, ...reads.map((r) => r.at));
  const drift = useMemo(() => app.checks.drift(doc.id), [doc.id, doc.text, last]);
  const readNow = () => {
    if (unread) app.checks.go({ now: true });
    else for (const r of app.checks.readersOf(project.id)) if (r.when === "change") app.checks.read(r, { docId: doc.id });
  };

  if (reading.length) {
    return html`
      <div class="status">
        ${reading.map((j) => html`<${Working} key=${j.id}>${j.state === "waiting" ? "Next" : "Reading"}: ${j.label}<//>`)}
        <div class="actions"><button type="button" class="quiet" onClick=${() => reading.forEach((j) => app.desk.queue.stop(j.id))}>Stop</button></div>
      </div>`;
  }
  const since = last > performance.timeOrigin ? "since then" : "since you opened it";
  return html`
    <div class="status" aria-live="polite">
      <p>
        ${!last ? "Nothing has read this yet." : `Last read ${ago(last)}.`}${" "}
        ${unread ? `${plural(unread, "change")} ${unread === 1 ? "hasn’t" : "haven’t"} been read against the rest.` : drift ? `${plural(drift, "sentence")} changed ${since}.` : ""}
      </p>
      ${last > 0 && !open && html`<p class="soft">Nothing is waiting for you. That isn’t proof there’s nothing wrong: checks miss things.</p>`}
      ${!last && html`<p class="soft">${off ? "Reading after each change is switched off in Settings, so it waits for you to ask." : "After every change you accept, Claude reads the rest and points out what no longer fits. It never changes anything itself."}</p>`}
      <div class="actions"><button type="button" class=${last ? "quiet" : "primary"} onClick=${readNow}>${project.story ? "Read the whole story now" : "Read it now"}</button></div>
    </div>
  `;
}

function Finding({ f, docs, many }) {
  const pointed = use((s) => s.pointed === f.id);
  const at = useMemo(() => app.checks.spots(f), [f, docs]);
  const box = useRef();
  useEffect(() => {
    if (pointed) box.current?.scrollIntoView({ block: "nearest" });
  }, [pointed]);
  if (!at) return null;
  const side = (name) => html`
    <div class="side">
      <button type="button" class="target" onClick=${() => jump(at[name])} title="Show it in the text">
        ${many && html`<small>${docs[at[name].docId]?.title || "Untitled"}</small>`}
        <span>${f[name].quote}</span>
      </button>
      <button type="button" class="link" onClick=${() => app.checks.fix(f.id, name)}>${f.b ? "Change this one" : "Change it"}</button>
    </div>`;
  return html`
    <li class=${cx("finding", pointed && "pointed")} ref=${box}>
      <h3>${f.title || "Something to look at"}${!f.sure && html` <span class="maybe">Not sure</span>`}</h3>
      <p>${f.why}</p>
      ${side("a")}
      ${f.b && side("b")}
      ${f.fix && html`<p class="soft">One way out: ${f.fix}</p>`}
      <button type="button" class="link" onClick=${() => app.checks.leave(f.id)}>Leave it as it is</button>
    </li>
  `;
}

/** Rules that code can count, and does, over the whole text. */
function Broken({ doc }) {
  const rules = use((s) => s.rules);
  const at = useRef({});
  const list = useMemo(
    () => rulesFor(Object.values(rules), doc).map((r) => ({ r, hits: breaks(doc.text, readCheck(r.text), doc.kind) })).filter((x) => x.hits.length),
    [rules, doc.text, doc.kind],
  );
  if (!list.length) return null;
  const next = ({ r, hits }) => {
    const i = (at.current[r.id] ?? -1) + 1;
    at.current[r.id] = i % hits.length;
    jump({ docId: doc.id, ...hits[i % hits.length] });
  };
  return html`
    <section class="broken">
      <h3>Rules broken in this text</h3>
      <ul>${list.map((x) => html`<li key=${x.r.id}><button type="button" class="broken-rule" onClick=${() => next(x)}><span>${x.r.text}</span><small>${plural(x.hits.length, "place")}. ${x.hits.length > 1 ? "Show the next" : "Show it"}</small></button></li>`)}</ul>
    </section>
  `;
}

const WHEN = [{ id: "change", label: "After every change" }, { id: "ask", label: "When I ask" }];

function Readers({ doc, project }) {
  const { stored, jobs, docs } = use((s) => ({ stored: s.readers, jobs: s.jobs, docs: s.docs }));
  const [adding, setAdding] = useState(false);
  const list = useMemo(() => app.checks.readersOf(project.id), [project, stored, docs]);
  return html`
    <section class="readers">
      <h3>Readers</h3>
      <p class="soft">Each reads for one thing only, which works better than one that looks for everything.</p>
      <ul>${list.map((r) => html`<${Reader} key=${r.id} r=${r} doc=${doc} project=${project} busy=${jobs.some((j) => j.about.reader === r.id)} />`)}</ul>
      ${adding ? html`<${NewReader} project=${project} onDone=${() => setAdding(false)} />` : html`<button type="button" class="link" onClick=${() => setAdding(true)}><${Icon} name="plus" size=${18} />Add a reader</button>`}
    </section>
  `;
}

function Reader({ r, doc, project, busy }) {
  const [open, setOpen] = useState(false);
  const own = !r.built;
  const reworded = use((s) => !own && Boolean(s.readers[`${project.id}-${r.id}`]));
  const last = project.reads?.[r.id];
  const here = last && (!last.docId || last.docId === doc.id) ? last : null;
  const keep = (patch) => {
    if (own) return app.library.put(`readers/${r.id}`, patch);
    const { name, brief, pairs, when } = r;
    app.library.put(`readers/${project.id}-${r.id}`, { projectId: project.id, base: r.id, name, brief, pairs, when, ...patch }, "set");
  };
  const result = !here ? "Hasn’t read this yet." : here.failed ? here.failed : `Read ${ago(here.at)}. ${here.found ? plural(here.found, r.pairs ? "conflict" : "remark") : `No ${r.pairs ? "conflicts" : "remarks"}`}.`;
  return html`
    <li class="reader">
      <div class="reader-top">
        <button type="button" class="reader-name" aria-expanded=${open ? "true" : "false"} onClick=${() => setOpen(!open)}><span>${r.name}</span><small class=${cx(here?.failed && "trouble")}>${result}</small></button>
        <button type="button" class="quiet small" disabled=${busy} onClick=${() => app.checks.read(r, { docId: doc.id })}>${busy ? "Reading" : "Read now"}</button>
      </div>
      ${open && html`
        <div class="reader-body">
          <label class="label" for=${`brief-${r.id}`}>What it looks for</label>
          <${Inline} area keep value=${r.brief} onSave=${(brief) => keep({ brief })} label=${`What “${r.name}” looks for`} class="boxed" />
          <span class="label">When it reads</span>
          <${Choices} label="When it reads" value=${r.when} options=${WHEN} onPick=${(when) => keep({ when })} />
          ${here && !here.failed && html`
            <p class="soft">
              It read ${here.docs > 1 ? `${plural(here.docs, "document")}, ` : ""}${plural(here.words, "word")}.
              ${here.dropped > 0 && ` ${plural(here.dropped, "claim")} ${here.dropped === 1 ? "was" : "were"} thrown out because the words quoted aren’t in the text.`}
              ${here.left?.length > 0 && ` Not read, for lack of room: ${here.left.join(", ")}.`}
            </p>`}
          ${own && html`<${Sure} class="link" ask="Press again to delete it" onSure=${() => app.library.remove(`readers/${r.id}`)}>Delete this reader<//>`}
          ${reworded && html`<button type="button" class="link" onClick=${() => app.library.remove(`readers/${project.id}-${r.id}`)}>Put it back as it was</button>`}
        </div>`}
    </li>
  `;
}

const SORTS = [{ id: "two", label: "Two places that clash" }, { id: "one", label: "One place at a time" }];

function NewReader({ project, onDone }) {
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");
  const [sort, setSort] = useState("one");
  const save = (e) => {
    e.preventDefault();
    if (!brief.trim()) return;
    app.library.add("readers", { projectId: project.id, name: name.trim() || "My reader", brief: brief.trim(), pairs: sort === "two", when: "ask" });
    onDone();
  };
  return html`
    <form class="boxed-form" onSubmit=${save}>
      <div class="field"><label for="reader-name">Name</label><input id="reader-name" value=${name} onInput=${(e) => setName(e.currentTarget.value)} placeholder="Weather" /></div>
      <div class="field"><label for="reader-brief">What should it look for?</label><${Grow} id="reader-brief" rows=${3} value=${brief} onInput=${setBrief} placeholder="Look for weather that changes in the middle of a scene." /></div>
      <div class="field"><span class="label">What does it point at?</span><${Choices} label="What it points at" value=${sort} options=${SORTS} onPick=${setSort} /></div>
      <div class="actions"><button type="submit" class="primary" disabled=${!brief.trim()}>Add it</button><button type="button" class="quiet" onClick=${onDone}>Cancel</button></div>
    </form>
  `;
}

/** A finding was tapped in the text. */
export const pointAt = (id) => set({ sheet: "checks", sheetOpen: true, pointed: id });
