// The blue sheet: what Claude is told besides the passage. The writer can
// read and change every word of it.

import { resolve } from "../engine/findings.js";
import { readCheck, applies } from "../engine/rules.js";
import { depths, sections, withLines } from "../engine/outline.js";
import { countWords } from "../engine/text.js";
import { jump } from "./actions.js";
import { Choices, Fold, Grow, IconButton, Inline, Sure, Tick, Working, cx, num, plural } from "./bits.js";
import { app, html, say, set, use, useDoc, useEffect, useMemo, useProject, useRef, useState } from "./use.js";

export function Context() {
  const part = use((s) => s.part);
  const doc = useDoc();
  const project = useProject();
  if (!doc || !project) return null;
  const parts = [{ id: "world", label: project.story ? "People & places" : "Names & facts" }, { id: "rules", label: "Rules" }, { id: "map", label: "Map" }];
  const Part = { world: World, rules: Rules, map: Map_ }[part] ?? World;
  return html`
    <${Choices} kind="modes" label="Part of the context" value=${part} options=${parts} onPick=${(id) => set({ part: id })} />
    <${Part} doc=${doc} project=${project} />
  `;
}

// ---- people, places, facts --------------------------------------------------------

const TYPES = [{ id: "person", label: "Person", many: "People" }, { id: "place", label: "Place", many: "Places" }, { id: "thing", label: "Thing", many: "Things" }, { id: "idea", label: "Idea or term", many: "Ideas and terms" }, { id: "event", label: "Event", many: "Events" }];
const SEND = [{ id: "named", label: "When the name comes up" }, { id: "always", label: "Always" }, { id: "never", label: "Never" }];

function World({ doc, project }) {
  const { entries, found, docs } = use((s) => ({ entries: s.entries, found: s.found, docs: s.docs }));
  const [open, setOpen] = useState(null);
  const mine = Object.values(entries).filter((e) => e.projectId === project.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const story = project.story;
  const add = () => setOpen(app.library.add("entries", { projectId: project.id, type: story ? "person" : "thing", name: "", also: [], facts: [], look: "", send: "named", order: Date.now() }));
  const several = Object.values(docs).filter((d) => d.projectId === project.id && d.text.trim()).length > 1;
  if (found?.projectId === project.id) return html`<${Found} found=${found} docs=${docs} />`;
  return html`
    <p class="soft">When one of these names comes up in or near a passage, what’s written here goes along with the request.</p>
    ${TYPES.map((t) => {
      const some = mine.filter((e) => e.type === t.id);
      return some.length > 0 && html`
        <section class="entries" key=${t.id}><h3>${t.many}</h3><ul>${some.map((e) => html`<${Entry} key=${e.id} e=${e} story=${story} docs=${docs} open=${open === e.id} onOpen=${() => setOpen(open === e.id ? null : e.id)} />`)}</ul></section>`;
    })}
    <div class="actions">
      <button type="button" class=${mine.length ? "quiet" : "primary"} disabled=${!doc.text.trim()} onClick=${() => app.notebook.read(project.id, story ? null : doc.id)}>${story && several ? "Read them out of the whole story" : "Read them out of the text"}</button>
      <button type="button" class="quiet" onClick=${add}>Add one by hand</button>
    </div>
  `;
}

function Entry({ e, story, docs, open, onOpen }) {
  const keep = (patch) => app.library.put(`entries/${e.id}`, patch);
  const box = useRef();
  useEffect(() => {
    if (open && !e.name) box.current?.querySelector("textarea")?.focus();
  }, [open]);
  const line = e.facts[0]?.text || e.look || "Nothing written down yet";
  if (!open) return html`<li><button type="button" class="entry" aria-expanded="false" onClick=${onOpen}><span>${e.name || "No name yet"}</span><small>${line}</small></button></li>`;
  const pool = Object.values(docs).filter((d) => d.projectId === e.projectId);
  const setFact = (i, patch) => keep({ facts: patch ? e.facts.map((f, j) => (j === i ? { ...f, ...patch } : f)) : e.facts.filter((_, j) => j !== i) });
  return html`
    <li class="entry-open" ref=${box}>
      <div class="entry-top"><${Inline} value=${e.name} keep=${Boolean(e.name)} onSave=${(name) => keep({ name })} placeholder="Name" label="Name" class="entry-name" /><${IconButton} icon="close" label="Close" onClick=${onOpen} /></div>
      <ul class="facts">
        ${e.facts.map((f, i) => {
          const at = f.quote ? resolve({ quote: f.quote, p: "" }, [...pool].sort((a, b) => (b.id === f.docId) - (a.id === f.docId))) : null;
          return html`
            <li key=${`${i}-${f.text}`}>
              <${Inline} area value=${f.text} onSave=${(text) => setFact(i, text ? { text } : null)} label="Fact" />
              ${at && html`<button type="button" class="link source" onClick=${() => jump(at)}>Show it in the text</button>`}
              ${f.quote && !at && html`<p class="trouble">The text no longer says this in the same words. <button type="button" class="link" onClick=${() => setFact(i, { quote: "", docId: "", from: 0 })}>It still holds</button></p>`}
            </li>`;
        })}
        <li><${NewFact} onAdd=${(text) => keep({ facts: [...e.facts, { text, quote: "", docId: "", from: 0 }] })} /></li>
      </ul>
      ${(story || e.look) && html`<div class="field"><span class="label">What it looks like</span><${Inline} area value=${e.look ?? ""} onSave=${(look) => keep({ look })} placeholder="Goes into every image prompt this one is in" label="What it looks like" class="boxed" /></div>`}
      <div class="field"><span class="label">Other names</span><${Inline} value=${(e.also ?? []).join(", ")} onSave=${(v) => keep({ also: v.split(",").map((x) => x.trim()).filter(Boolean) })} placeholder="Separated by commas" label="Other names" class="boxed" /></div>
      <div class="field"><span class="label">Kind</span><${Choices} label="Kind" value=${e.type} options=${TYPES} onPick=${(type) => keep({ type })} /></div>
      <div class="field"><span class="label">Send it along</span><${Choices} label="When to send it along" value=${e.send ?? "named"} options=${SEND} onPick=${(send) => keep({ send })} /></div>
      <${Sure} class="link" ask="Press again to delete it" onSure=${() => app.library.remove(`entries/${e.id}`)}>Delete ${e.name || "this"}<//>
    </li>
  `;
}

function NewFact({ onAdd }) {
  const [text, setText] = useState("");
  const save = () => {
    if (text.trim()) onAdd(text.trim());
    setText("");
  };
  return html`<${Grow} class="inline" value=${text} onInput=${setText} onBlur=${save} onKeyDown=${(e) => e.key === "Enter" && (e.preventDefault(), save())} placeholder="Add a fact" aria-label="Add a fact" />`;
}

/** What was read out of the text, to go through before any of it is kept. */
function Found({ found, docs }) {
  const close = () => {
    app.desk.queue.stopAll((j) => j.kind === "world");
    set({ found: null });
  };
  if (found.state === "working") return html`<${Working}>Reading for people, places and facts<//><p class="soft">You’ll get a list to go through. Nothing is added until you say so.</p><div class="actions"><button type="button" class="quiet" onClick=${close}>Stop</button></div>`;
  if (found.state === "failed") return html`<p class="trouble">${found.why}</p><div class="actions"><button type="button" class="quiet" onClick=${close}>Close</button></div>`;
  const dropped = found.dropped > 0 && html`<p class="soft">${plural(found.dropped, "fact")} ${found.dropped === 1 ? "was" : "were"} thrown out because the words it was meant to come from aren’t in the text.</p>`;
  if (!found.list.length) return html`<p>Nothing new was found.</p>${dropped}<div class="actions"><button type="button" class="quiet" onClick=${close}>Close</button></div>`;
  const flip = (key, on) => set((s) => ({ found: { ...s.found, list: s.found.list.map((x) => (x.key === key ? { ...x, on } : x)) } }));
  const without = (key, i) => set((s) => ({ found: { ...s.found, list: s.found.list.map((x) => (x.key === key ? { ...x, facts: x.facts.filter((_, j) => j !== i) } : x)) } }));
  const on = found.list.filter((x) => x.on).length;
  return html`
    <p>Tick what’s worth keeping. Tap a fact to see where it comes from.</p>
    <ul class="found">
      ${found.list.map((x) => html`
        <li key=${x.key} class=${cx(!x.on && "off")}>
          <${Tick} on=${x.on} onChange=${(v) => flip(x.key, v)} label=${`Keep ${x.name}`}><b>${x.name}</b>${x.also.length > 0 && ` (${x.also.join(", ")})`}${x.kind === "more" && html` <small>adds to what you have</small>`}<//>
          <ul>
            ${x.facts.map((f, i) => html`<li key=${f.text}><button type="button" class="plain" title=${`“${f.quote}”`} onClick=${() => jump({ docId: f.docId, from: f.from, to: f.from + f.quote.length })}>${f.text}</button><${IconButton} icon="close" label=${`Leave out: ${f.text}`} onClick=${() => without(x.key, i)} /></li>`)}
            ${x.look && html`<li><span>Looks like: ${x.look}</span></li>`}
          </ul>
        </li>`)}
    </ul>
    ${dropped}
    ${found.left.length > 0 && html`<p class="hint">Too long to read in one go, so these weren’t read: ${found.left.join(", ")}.</p>`}
    <div class="actions stick"><button type="button" class="primary" disabled=${!on} onClick=${() => say(`${plural(app.notebook.keepFound(), "name")} kept.`)}>Keep ${on || ""}</button><button type="button" class="quiet" onClick=${close}>Throw away</button></div>
  `;
}

// ---- rules ----------------------------------------------------------------------------

const whereList = (doc, project) => [
  { id: "all", label: "Everything I write" },
  { id: "post", label: "Posts" },
  { id: "prose", label: "Stories" },
  { id: "script", label: "Scripts" },
  { id: `project:${project.id}`, label: "Only this project" },
  { id: `doc:${doc.id}`, label: "Only this document" },
];

const Where = ({ value, list, onPick, id }) => html`
  <select id=${id} aria-label="Where this rule applies" value=${value} onChange=${(e) => onPick(e.currentTarget.value)}>
    ${list.map((w) => html`<option key=${w.id} value=${w.id} selected=${w.id === value}>${w.label}</option>`)}
    ${!list.some((w) => w.id === value) && html`<option value=${value} selected>Somewhere else</option>`}
  </select>`;

function Rules({ doc, project }) {
  const { rules, learned } = use((s) => ({ rules: s.rules, learned: s.learned }));
  const list = whereList(doc, project);
  const all = Object.values(rules).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const here = all.filter((r) => applies({ ...r, on: true }, doc));
  const away = all.filter((r) => !here.includes(r));
  const sent = here.filter((r) => r.on !== false);
  const words = sent.reduce((n, r) => n + countWords(r.text), 0);
  const row = (r) => html`<${Rule} key=${r.id} r=${r} list=${list} />`;
  return html`
    <p class="soft">${sent.length ? `${plural(sent.length, "rule")}, ${plural(words, "word")}, go along with every request here.` : "Rules go along with every request."} Short, plain rules work best. The more there are, the more get missed${sent.length > 15 ? ", and this is a lot of them" : ""}.</p>
    <ul class="rules">${here.map(row)}</ul>
    <${NewRule} list=${list} start=${doc.kind === "notes" ? "all" : doc.kind} />
    <${Learned} learned=${learned?.projectId === project.id ? learned : null} project=${project} kind=${doc.kind} />
    ${away.length > 0 && html`<${Fold} id="away" title="Rules for other work" count=${away.length}><ul class="rules">${away.map(row)}</ul><//>`}
  `;
}

function Rule({ r, list }) {
  const keep = (patch) => app.library.put(`rules/${r.id}`, patch);
  const check = useMemo(() => readCheck(r.text), [r.text]);
  return html`
    <li class=${cx("rule", r.on === false && "off")}>
      <${Tick} on=${r.on !== false} onChange=${(on) => keep({ on })} label=${`Use the rule “${r.text}”`} />
      <div>
        <${Inline} area keep value=${r.text} onSave=${(text) => keep({ text })} label="Rule" />
        <div class="rule-foot">
          <${Where} value=${r.where || "all"} list=${list} onPick=${(where) => keep({ where })} />
          ${check && html`<span class="coded" title="Claude is told this rule, and code checks every answer for it.">Checked by code</span>`}
          <${Sure} class="link" ask="Sure?" onSure=${() => app.library.remove(`rules/${r.id}`)}>Delete<//>
        </div>
      </div>
    </li>
  `;
}

function NewRule({ list, start }) {
  const [text, setText] = useState("");
  const [where, setWhere] = useState(start);
  const save = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    app.notebook.addRule(text, where);
    setText("");
  };
  return html`
    <form class="new-rule" onSubmit=${save}>
      <label for="new-rule">Add a rule</label>
      <${Grow} id="new-rule" value=${text} onInput=${setText} placeholder="Never use “leverage” as a verb." onKeyDown=${(e) => e.key === "Enter" && !e.shiftKey && save(e)} />
      ${text.trim() && html`<div class="rule-foot"><${Where} id="new-rule-where" value=${where} list=${list} onPick=${setWhere} /><button type="submit" class="primary small">Add</button></div>`}
    </form>
  `;
}

/** Rules suggested by what the writer rewrote in text Claude wrote. */
function Learned({ learned, project, kind }) {
  const close = () => {
    app.desk.queue.stopAll((j) => j.kind === "learn");
    set({ learned: null });
  };
  const drop = (key) => set((s) => ({ learned: { ...s.learned, list: s.learned.list.filter((x) => x.key !== key) } }));
  if (!learned) return html`<button type="button" class="link" onClick=${() => app.notebook.learn(project.id)}>Suggest rules from my own corrections</button>`;
  if (learned.state === "working") return html`<${Working}>Looking at what you changed in the text Claude wrote<//><button type="button" class="link" onClick=${close}>Stop</button>`;
  if (learned.state === "few") return html`<p class="soft">There isn’t enough to go on yet. Accept some changes, reword them the way you’d say it, and try this again.</p><button type="button" class="link" onClick=${close}>Close</button>`;
  if (learned.state === "failed") return html`<p class="trouble">${learned.why}</p><button type="button" class="link" onClick=${close}>Close</button>`;
  if (!learned.list.length) return html`<p class="soft">Nothing in ${plural(learned.n, "correction")} pointed to a rule.</p><button type="button" class="link" onClick=${close}>Close</button>`;
  return html`
    <section class="learned">
      <h3>From ${plural(learned.n, "correction")} you made</h3>
      <ul>${learned.list.map((x) => html`
        <li key=${x.key}><p><b>${x.text}</b></p><p class="soft">${x.why}</p>
          <div class="actions"><button type="button" class="quiet small" onClick=${() => (app.notebook.addRule(x.text, kind === "notes" ? "all" : kind), drop(x.key))}>Add it</button><button type="button" class="link" onClick=${() => drop(x.key)}>No</button></div>
        </li>`)}</ul>
      <button type="button" class="link" onClick=${close}>Close</button>
    </section>
  `;
}

// ---- the map ------------------------------------------------------------------------------

function Map_({ doc }) {
  const busy = use((s) => s.jobs.find((j) => j.key === `map:${doc.id}`));
  const parts = useMemo(() => withLines(sections(doc.text, doc.kind), doc.map), [doc.text, doc.kind, doc.map]);
  const inset = useMemo(() => depths(parts), [parts]);
  const words = parts.reduce((n, p) => n + countWords(p.line), 0);
  const open = parts.filter((p) => p.words > 3);
  const none = open.every((p) => !p.line);
  const due = open.filter((p) => !p.line || p.old).length;
  const setLine = (p, line) => {
    // Two parts can share a title; the other one keeps its line.
    const others = new Set(parts.filter((q) => q.i !== p.i).map((q) => q.hash));
    const rest = (doc.map ?? []).filter((l) => l.hash !== p.hash && (l.title !== p.title || others.has(l.hash)));
    app.library.put(`docs/${doc.id}`, { map: line ? [...rest, { title: p.title, hash: p.hash, line }] : rest });
  };
  return html`
    <p class="soft">The map tells Claude what the rest of the piece says without sending all of it.${words > 0 && ` Yours is ${plural(words, "word")} for a text of ${num(countWords(doc.text))}.`}</p>
    <div class="field">
      <label class="label">What this piece is for</label>
      <${Inline} area value=${doc.aim ?? ""} onSave=${(aim) => app.library.put(`docs/${doc.id}`, { aim })} placeholder="Who it’s for, and what they should do or feel at the end" label="What this piece is for" class="boxed" />
    </div>
    ${open.length > 0 && html`
      <ol class="map">
        ${parts.map((p) => html`
          <li key=${`${p.i}-${p.title}`} class=${cx(p.old && "old")} style=${`--in:${inset[p.i]}`}>
            <button type="button" class="map-title" onClick=${() => jump({ docId: doc.id, from: p.from, to: p.from })}>${p.title}</button>
            ${(p.line || !none) && html`<${Inline} area value=${p.line} onSave=${(line) => setLine(p, line)} placeholder="No line yet" label=${`What “${p.title}” says`} />`}
            ${p.old && html`<small>Written before you changed this part</small>`}
          </li>`)}
      </ol>`}
    ${busy
      ? html`<${Working}>Writing a line on each part<//>`
      : due > 0 && html`<div class="actions"><button type="button" class=${none ? "primary" : "quiet"} onClick=${() => app.checks.updateMap(doc.id)}>${none ? "Write a line on each part" : `Update ${plural(due, "line")}`}</button></div>`}
  `;
}
