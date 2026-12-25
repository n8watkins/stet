// The yellow sheet: asking for a change, and deciding about the answer.

import { countWords } from "../engine/text.js";
import { diff } from "../engine/diff.js";
import { sections } from "../engine/outline.js";
import { aimOf, homeOf, isWide, modeOf, scopeName } from "../app/aim.js";
import { askHere, fill, jump, refocus, turnTo } from "./actions.js";
import { Choices, Copy, Grow, Icon, IconButton, Redline, Tick, Working, cx, glimpse, keptLine, num, plural, short } from "./bits.js";
import { Receipt } from "./receipt.js";
import { app, get, html, say, set, use, useEffect, useMemo, useRef, useState } from "./use.js";

/** A rule's words, to sit inside a sentence. */
const bareRule = (text, n) => short(text, n).replace(/\.$/, "");

export function Change() {
  const at = use((s) => ({
    card: s.edits[s.showing],
    places: Boolean(s.places && !s.places.aside && s.places.projectId === s.projectId),
    report: Boolean(s.report),
    answer: Boolean(s.answer),
  }));
  if (at.places) return html`<${Places} />`;
  if (at.card) return html`<${Card} key=${`${at.card.id}/${at.card.after?.length}`} e=${at.card} />`;
  return html`
    ${at.report && html`<${Report} />`}
    ${at.answer && html`<${Answer} />`}
    <${Form} />
    <${Waiting} />
  `;
}

// ---- asking --------------------------------------------------------------------

const EXAMPLE = {
  change: "Cut it by half and start with the number.",
  wide: "The shop closes on Mondays now, not Sundays.",
  write: "A short example here, before the list starts.",
  ask: "Does this repeat something I said earlier?",
};
const TOLD = {
  change: "Slow this down. She hasn’t seen the letter yet.",
  wide: "They’re cousins, not brother and sister.",
  write: "They talk about the weather and mean the money.",
  ask: "Would she really say this out loud?",
};
const LENGTHS = [{ id: "line", label: "A line" }, { id: "para", label: "A paragraph" }, { id: "few", label: "A few paragraphs" }, { id: "scene", label: "A full section" }];
const LONG = 350;

function Form() {
  const { doc, away, draft, sel, story, docs, aside } = use((s) => {
    const doc = s.docs[homeOf(s.draft, s.docs, s.docId)] ?? null;
    return {
      doc,
      away: Boolean(doc && doc.id !== s.docId),
      draft: s.draft,
      sel: s.sel,
      story: Boolean(s.projects[doc?.projectId]?.story),
      docs: Object.values(s.docs).filter((d) => d.projectId === doc?.projectId).length,
      aside: s.places?.aside && s.places.projectId === s.projectId ? s.places : null,
    };
  });
  const [keeping, setKeeping] = useState(Boolean(draft.keep));
  const parts = useMemo(() => (doc ? sections(doc.text, doc.kind).length : 0), [doc?.text, doc?.kind]);
  if (!doc) return null;

  const blank = !doc.text.trim();
  const mode = modeOf(doc, draft);
  const aim = aimOf(doc, draft, sel);
  const wide = mode !== "write" && isWide(aim.scope);
  const chosen = sel.to > sel.from && doc.text.slice(sel.from, sel.to).trim();
  const scopes = ["selection", "sentence", "paragraph", "section", "piece", "story"].filter(
    (id) => (id !== "selection" || chosen || aim.scope === id) && (id !== "section" || parts > 1) && (id !== "story" || (story && docs > 1)),
  );
  const passage = doc.text.slice(aim.from, aim.to);
  const words = mode === "change" && !wide ? countWords(passage) : 0;

  const send = (asNote = false) => {
    if (!draft.ask.trim()) return document.getElementById("ask")?.focus();
    app.desk.submit({ asNote });
    setKeeping(false);
    if (asNote) say("Kept as a note on that passage.");
  };
  const keys = (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      send(e.shiftKey && mode !== "ask" && !wide);
    }
  };

  return html`
    <form class="ask" onSubmit=${(e) => (e.preventDefault(), send())} onKeyDown=${keys} onfocusin=${() => set({ aiming: true })} onfocusout=${() => set({ aiming: false })}>
      ${aside && html`<p class="aside"><button type="button" class="link" onClick=${() => set({ places: { ...aside, aside: false } })}>${aside.state === "working" ? "Still looking for places" : `${plural(aside.list.length, "place")} to look through`}</button> for “${short(aside.idea, 60)}”</p>`}
      ${away && html`<p class="aside">This one is about “${short(doc.title || "Untitled", 60)}”. <button type="button" class="link" onClick=${askHere}>Ask it here instead</button></p>`}
      <${Choices}
        kind="modes" label="What to do" value=${mode} onPick=${(id) => fill({ mode: id })}
        options=${[{ id: "change", label: "Change", off: blank }, { id: "write", label: "Write" }, { id: "ask", label: "Ask", off: blank }]}
      />
      ${mode === "write"
        ? !blank && html`
          <div class="field">
            <${Choices} label="Where it goes" value=${draft.inline ? "in" : "after"} onPick=${(id) => fill({ inline: id === "in" })} options=${[{ id: "after", label: "After this paragraph" }, { id: "in", label: "At the cursor" }]} />
            <${Spot} doc=${doc} pos=${aim.from} inline=${draft.inline} />
          </div>`
        : html`
          <div class="field">
            <${Choices} label=${mode === "ask" ? "What it’s about" : "What may change"} value=${aim.scope} onPick=${(scope) => fill({ scope })} options=${scopes.map((id) => ({ id, label: scopeName(id, doc.kind) }))} />
            ${!wide && passage && html`<button type="button" class=${cx("target", doc.kind === "script" && "paper-script")} onClick=${() => jump({ docId: doc.id, from: aim.from, to: aim.to })} title="Show it in the text"><span>${glimpse(passage, 130)}</span></button>`}
          </div>`}
      <div class="field">
        <div class="label-row"><label for="ask">${mode === "ask" ? "What do you want to know?" : mode === "write" ? "What should it say?" : wide ? "What idea should change?" : "What should change?"}</label><${Mic} /></div>
        <${Grow} id="ask" rows=${3} value=${draft.ask} onInput=${(ask) => fill({ ask })} placeholder=${(doc.kind === "prose" || doc.kind === "script" ? TOLD : EXAMPLE)[wide && mode === "change" ? "wide" : mode]} />
      </div>
      ${mode !== "ask" && !wide && html`
        ${keeping || draft.keep
          ? html`<div class="field"><label for="keep">What has to stay?</label><${Grow} id="keep" value=${draft.keep} onInput=${(keep) => fill({ keep })} placeholder="The number, and the joke at the end." /></div>`
          : html`<button type="button" class="link add-keep" onClick=${() => (setKeeping(true), setTimeout(() => document.getElementById("keep")?.focus()))}>Say what has to stay</button>`}
        <div class="field">
          <span class="label">${mode === "write" ? "How long?" : "How far may it go?"}</span>
          ${mode === "write"
            ? html`<${Choices} label="How long" value=${draft.length} onPick=${(length) => fill({ length })} options=${LENGTHS} />`
            : html`<${Choices} label="How far it may go" value=${draft.touch} onPick=${(touch) => fill({ touch })} options=${[{ id: "light", label: "Only what the change needs" }, { id: "free", label: "Rework the passage" }]} />`}
        </div>`}
      ${words > LONG && html`<p class="hint">That’s ${num(words)} words in one go. Long passages drift more, so a smaller part usually comes back closer to yours.</p>`}
      <${Receipt} />
      <div class="actions stick">
        <button type="submit" class="primary" title="Ctrl or ⌘ and Enter">${mode === "ask" ? "Ask" : mode === "write" ? "Write it" : wide ? "Find the places" : "Send"}</button>
        ${mode !== "ask" && !wide && html`<button type="button" class="quiet" onClick=${() => send(true)}>Keep as a note</button>`}
      </div>
    </form>
  `;
}

/** Where new text will go, by the words on either side. */
function Spot({ doc, pos, inline }) {
  const before = doc.text.slice(Math.max(0, pos - 90), pos).trim().replace(/^\S*\s/, "");
  const after = doc.text.slice(pos, pos + 70).trim().replace(/\s\S*$/, "");
  return html`<button type="button" class="target" onClick=${() => jump({ docId: doc.id, from: pos, to: pos })} title="Show it in the text">
    <span>${before && `…${before} `}<b class="caret" aria-label="new text goes here"></b>${inline && after && ` ${after}…`}</span>
  </button>`;
}

const HEARD = {
  not_granted: "Dictation is off for this page. You can allow it in the page’s permissions.",
  unavailable: "Dictation doesn’t work in this browser. Your keyboard’s own microphone still does.",
  rate_limited: "The microphone is busy. Try again in a moment.",
  upstream_error: "Dictation stopped working. Try again in a moment.",
  time_limit: "Dictation stops after an hour. Press the microphone to go on.",
};

/** Speak a request instead of typing it. */
function Mic() {
  const on = use((s) => Boolean(s.can.mic));
  const [state, setState] = useState("idle");
  const [guess, setGuess] = useState("");
  const ended = (why) => {
    setGuess("");
    if (HEARD[why]) say(HEARD[why]);
    if (why === "unavailable" || why === "not_granted") set((s) => ({ can: { ...s.can, mic: false } }));
  };
  useEffect(() => {
    if (!on) return;
    const off = [
      app.mic.onPartial(({ text }) => setGuess(text)),
      app.mic.onFinal(({ text }) => {
        const { ask } = get().draft;
        fill({ ask: ask ? ask + (/^\s|^[,.;:!?]/.test(text) || /\s$/.test(ask) ? text : ` ${text}`) : text.trimStart() });
      }),
      app.mic.onState((now) => {
        setState(now.state);
        if (now.state === "idle") ended(now.reason);
      }),
    ];
    return () => {
      off.forEach((stop) => stop());
      app.mic.stop().catch(() => {});
    };
  }, [on]);
  if (!on) return null;
  const busy = state !== "idle";
  return html`
    <button type="button" class=${cx("mic", busy && "on")} aria-pressed=${busy ? "true" : "false"} onClick=${() => (busy ? app.mic.stop().catch(() => {}) : app.mic.start().catch((e) => ended(e?.code)))}>
      <${Icon} name="mic" size=${18} />${state === "listening" ? "Stop" : busy ? "One moment" : "Speak"}
    </button>
    ${guess && html`<p class="guess" aria-live="polite">${guess}</p>`}
  `;
}

// ---- one request and its answer ----------------------------------------------------

const BACK = () => set({ showing: null });

/**
 * A decision about what's on the sheet. The next answer can take this one's
 * place at once, so the second half of a double click is not a decision.
 */
const decide = (act) => (e) => {
  if (e.detail > 1) return;
  act();
  refocus();
};

function Card({ e }) {
  const { job, connecting, others } = use((s) => ({
    job: s.jobs.find((j) => j.about.editId === e.id),
    connecting: s.ai === "waiting",
    others: Object.values(s.edits).filter((x) => x.docId === e.docId && x.open && x.status === "ready").sort((a, b) => a.from - b.from).map((x) => x.id).join(),
  }));
  const ready = others ? others.split(",") : [];
  const i = ready.indexOf(e.id);
  const to = (by) => app.desk.look(ready[(i + by + ready.length) % ready.length]);
  return html`
    <div class="card-top">
      <button type="button" class="link back" onClick=${BACK}><${Icon} name="back" size=${18} />${e.status === "ready" ? "Ask for something else" : "Back"}</button>
      ${i >= 0 && ready.length > 1 && html`<div class="walk"><${IconButton} icon="back" label="The one before" onClick=${() => to(-1)} /><span>${i + 1} of ${ready.length}</span><${IconButton} icon="next" label="The next one" onClick=${() => to(1)} /></div>`}
    </div>
    <h2 class="asked" tabindex="-1">${e.ask}</h2>
    ${e.idea && e.idea !== e.ask && html`<p class="soft">Part of “${short(e.idea, 90)}”</p>`}
    ${job
      ? html`
        <${Passage} e=${e} />
        <${Working}>${connecting ? "Connecting to Claude" : job.state === "waiting" ? "Waiting its turn" : job.note || "Claude is thinking. This can take a minute."}<//>
        <p class="soft">Keep writing. The answer waits here and changes nothing until you accept it.</p>
        <div class="actions"><button type="button" class="quiet" onClick=${() => app.desk.stop(e.id)}>Stop</button></div>`
      : e.status === "ready"
        ? html`<${Proposal} e=${e} />`
        : html`
          <${Passage} e=${e} />
          ${e.keep && html`<p><b>Has to stay:</b> ${e.keep}</p>`}
          ${e.status === "failed" && html`<p class="trouble">${e.why}</p>`}
          <div class="actions">
            <button type="button" class="primary" onClick=${() => app.desk.send(e.id)}>${e.status === "failed" ? "Try again" : "Send"}</button>
            <button type="button" class="quiet" onClick=${() => app.desk.reopen(e.id)}>Edit</button>
            <button type="button" class="quiet" onClick=${decide(() => app.desk.drop(e.id))}>Delete</button>
          </div>`}
  `;
}

const Passage = ({ e }) => html`<button type="button" class="target" onClick=${() => jump(e)} title="Show it in the text"><span>${e.before.trim() ? glimpse(e.before, 220) : html`New text after “${glimpse(e.anchor.slice(-60), 60)}”`}</span></button>`;

const VIEWS = [{ id: "marked", label: "Marked up" }, { id: "new", label: "New" }, { id: "before", label: "Before" }];

function Proposal({ e }) {
  const [skip, setSkip] = useState(() => new Set());
  const [view, setView] = useState("marked");
  const [trying, setTrying] = useState(false);
  const [said, setSaid] = useState("");
  const script = use((s) => s.docs[e.docId]?.kind === "script");
  const pieces = useMemo(() => diff(e.before, e.after).filter((p) => p.same === undefined).length, [e.before, e.after]);
  const fresh = !e.before.trim();
  const flip = (id) => setSkip((was) => {
    const next = new Set(was);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const same = e.after === e.before;
  const none = skip.size > 0 && skip.size === pieces;
  const kept = fresh ? "" : keptLine(e.before, e.after);

  if (same) {
    return html`
      <p><b>Claude left this as it is.</b></p>
      ${e.note && html`<p class="note">${e.note}</p>`}
      ${trying
        ? html`<${Retry} said=${said} setSaid=${setSaid} id=${e.id} onCancel=${() => setTrying(false)} />`
        : html`<div class="actions"><button type="button" class="primary" onClick=${decide(() => app.desk.drop(e.id))}>Fine</button><button type="button" class="quiet" onClick=${() => setTrying(true)}>Ask again</button></div>`}
    `;
  }
  return html`
    ${!fresh && html`<${Choices} kind="views" label="How to show it" value=${view} onPick=${setView} options=${VIEWS} />`}
    <${Redline} before=${e.before} after=${e.after} skip=${skip} onSkip=${fresh || pieces < 2 ? null : flip} view=${fresh ? "new" : view} script=${script} />
    <p class="soft">
      ${kept} ${!fresh && view === "marked" && pieces > 1 && (skip.size ? `${skip.size} of ${pieces} changes left out. Tap one to put it back.` : "Tap a change to leave it out.")}
    </p>
    ${e.note && html`<p class="note">${e.note}</p>`}
    ${(e.held || e.broke.length > 0 || e.remarks.length > 0) && html`
      <ul class="notices">
        ${e.held && html`<li class="grave">This would change a line you locked: “${short(e.held, 90)}”. Unlock it, or try again.</li>`}
        ${e.broke.map((b) => html`<li class="grave" key=${b.text}>It breaks one of your rules${b.count === 1 ? "" : ` ${b.count} times`}: ${bareRule(b.text, 80)}${/^\d/.test(b.what) ? ` (${b.what})` : ""}.</li>`)}
        ${e.remarks.map((r) => html`<li key=${r.text}>${r.text}</li>`)}
      </ul>`}
    ${trying
      ? html`<${Retry} said=${said} setSaid=${setSaid} id=${e.id} onCancel=${() => setTrying(false)} />`
      : html`
        <div class="actions stick">
          <button type="button" class="primary" disabled=${Boolean(e.held) || none} onClick=${decide(() => app.desk.accept(e.id, skip))}>${skip.size && !none ? `Accept ${pieces - skip.size} of ${pieces}` : "Accept"}</button>
          <button type="button" class="quiet" onClick=${decide(() => app.desk.drop(e.id))}>Reject</button>
          <button type="button" class="quiet" onClick=${() => setTrying(true)}>Try again</button>
        </div>`}
  `;
}

function Retry({ id, said, setSaid, onCancel }) {
  const go = () => app.desk.again(id, said.trim());
  const box = useRef();
  useEffect(() => box.current?.focus(), []);
  return html`
    <div class="field">
      <label for="said">What should be different this time?</label>
      <${Grow} id="said" inputRef=${box} rows=${2} value=${said} onInput=${setSaid} placeholder="You can leave this empty." onKeyDown=${(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && go()} />
    </div>
    <div class="actions"><button type="button" class="primary" onClick=${go}>Try again</button><button type="button" class="quiet" onClick=${onCancel}>Cancel</button></div>
  `;
}

// ---- after a change ------------------------------------------------------------------

function Report() {
  const { r, reading, unread, off, reads, steps, stale } = use((s) => ({
    r: s.report,
    reading: s.jobs.some((j) => j.kind === "check"),
    unread: s.unread,
    off: s.settings.app?.auto === false,
    reads: s.projects[s.projectId]?.reads,
    steps: s.report.ideaId ? Object.values(s.edits).filter((x) => x.open && x.ideaId === s.report.ideaId && x.status !== "failed").length : 0,
    stale: Object.values(s.shots).filter((x) => x.docId === s.report.docId).length,
  }));
  const last = app.checks.readersOf(get().projectId).filter((x) => x.when === "change").map((x) => reads?.[x.id]).find((x) => x && x.at >= r.at);
  const what = r.added ? "New text is in." : `${plural(r.touched, "paragraph")} changed.`;
  const read = unread
    ? off ? "The rest hasn’t been read against it yet." : steps ? `The rest gets read once you’ve decided on the other ${steps === 1 ? "step" : `${steps} steps`}.` : "The rest will be read against it in a moment."
    : reading ? "Reading the rest for anything that no longer fits."
    : last?.failed ? last.failed
    : last ? `Read ${last.docs > 1 ? `${plural(last.docs, "document")}, ` : ""}${plural(last.words, "word")}: ${last.found ? plural(last.found, "conflict") : "no conflicts found, though it can miss some"}.` : "";
  return html`
    <section class="report" aria-live="polite">
      <div class="report-top"><h2 tabindex="-1">${what} <span class="stands">${num(r.stands)} ${r.stands === 1 ? "stands" : "stand"}.</span></h2><${IconButton} icon="close" label="Put this away" onClick=${() => set({ report: null })} /></div>
      <ul>
        <li>Outside the passage every character is the same. Code compared them.</li>
        ${r.broke.length > 0 && html`<li class="grave">It breaks ${plural(r.broke.length, "rule")}: ${r.broke.map((b) => bareRule(b, 60)).join("; ")}.</li>`}
        ${r.coded + r.judged > 0 && html`<li>${[r.coded && `${plural(r.coded, "rule")} checked by code`, r.judged && `${r.coded ? r.judged : plural(r.judged, "rule")} that only you can judge`].filter(Boolean).join(", ")}.</li>`}
        ${read && html`<li class=${cx(reading && "busy")}>${read}</li>`}
        ${stale > 0 && html`<li>Its storyboard may be out of date.</li>`}
      </ul>
      <div class="actions">
        <button type="button" class="quiet" onClick=${decide(() => app.desk.undo(r.editId))}>Undo</button>
        ${last?.found > 0 && html`<button type="button" class="quiet" onClick=${() => turnTo("checks")}>See ${last.found === 1 ? "the conflict" : "the conflicts"}</button>`}
        ${unread > 0 && (off || steps > 0) && html`<button type="button" class="quiet" onClick=${() => app.checks.go({ now: true })}>Read it now</button>`}
      </div>
    </section>
  `;
}

function Answer() {
  const a = use((s) => s.answer);
  return html`
    <section class="answer" aria-live="polite">
      <div class="report-top"><h2>${a.ask}</h2><${IconButton} icon="close" label=${a.state === "working" ? "Stop" : "Put this away"} onClick=${app.desk.dropAnswer} /></div>
      ${a.text && html`<div class="said">${a.text.split(/\n{2,}/).map((p) => html`<p>${p}</p>`)}</div>`}
      ${a.state === "working" && !a.text && html`<${Working}>Claude is thinking. This can take a minute.<//>`}
      ${a.state === "failed" && html`<p class="trouble">${a.why}</p>`}
      ${a.state === "done" && a.left.length > 0 && html`<p class="soft">Not read, for lack of room: ${a.left.join(", ")}.</p>`}
      ${a.state === "done" && html`<div class="actions"><${Copy} text=${a.text}>Copy<//></div>`}
    </section>
  `;
}

// ---- a change of idea ------------------------------------------------------------------

function Places() {
  const { p, docs } = use((s) => ({ p: s.places, docs: s.docs }));
  const edit = (id, patch) => set((s) => ({ places: { ...s.places, list: s.places.list.map((x) => (x.id === id ? { ...x, ...patch } : x)) } }));
  const on = p.list.filter((x) => x.on).length;
  const many = p.read > 1;
  if (p.state !== "ready") {
    return html`
      <h2 class="asked">${p.idea}</h2>
      ${p.state === "working"
        ? html`<${Working}>Going through ${plural(p.words, "word")} for places this touches<//><p class="soft">Nothing is being rewritten. You’ll get a list to choose from.</p>
          <div class="actions"><button type="button" class="quiet" onClick=${app.desk.dropPlaces}>Stop</button><button type="button" class="quiet" onClick=${() => set({ places: { ...p, aside: true } })}>Do something else meanwhile</button></div>`
        : html`<p class="trouble">${p.why}</p><div class="actions"><button type="button" class="primary" onClick=${() => app.desk.findPlaces(p.scope, p.idea, p.docId)}>Try again</button><button type="button" class="quiet" onClick=${app.desk.dropPlaces}>Close</button></div>`}
    `;
  }
  if (!p.list.length) {
    return html`<h2 class="asked">${p.idea}</h2><p>Nothing in ${plural(p.words, "word")} looked like it would have to change. It can miss passing mentions, so search for a word or two yourself before you rely on that.</p>
      <div class="actions"><button type="button" class="primary" onClick=${app.desk.dropPlaces}>Close</button></div>`;
  }
  let shown = "";
  return html`
    <h2 class="asked">${p.idea}</h2>
    <p>${plural(p.list.length, "place")} may have to change. Each one you tick gets its own small edit, which you accept or reject. It can miss some, so look for the ones you know.</p>
    <ul class="places">
      ${p.list.map((x) => {
        const head = many && x.docId !== shown ? docs[x.docId]?.title || "Untitled" : "";
        shown = x.docId;
        return html`
          ${head && html`<li class="places-doc" key=${`d${x.docId}`}>${head}</li>`}
          <li class=${cx("place", !x.on && "off")} key=${x.id}>
            <${Tick} on=${x.on} onChange=${(v) => edit(x.id, { on: v })} label=${`Change this place: ${short(x.quote || x.change, 60)}`} />
            <div>
              <button type="button" class="target" onClick=${() => jump(x)} title="Show it in the text"><span>${x.gap ? "New text after this paragraph" : x.quote || glimpse(x.before, 90)}</span></button>
              <p class="soft">${x.why}${!x.sure && " This one is a maybe."}</p>
              <${Grow} value=${x.change} onInput=${(change) => edit(x.id, { change })} aria-label="What to change here" />
            </div>
          </li>`;
      })}
    </ul>
    ${p.left.length > 0 && html`<p class="hint">Too long to read in one go, so these weren’t looked at: ${p.left.map((t) => t || "Untitled").join(", ")}.</p>`}
    <div class="actions stick">
      <button type="button" class="primary" disabled=${!on} onClick=${app.desk.sendPlaces}>${on ? `Make ${plural(on, "edit")}` : "Tick a place first"}</button>
      <button type="button" class="quiet" onClick=${() => set({ places: { ...p, aside: true } })}>Later</button>
      <button type="button" class="quiet" onClick=${app.desk.dropPlaces}>Throw away</button>
    </div>
  `;
}

// ---- what's waiting ------------------------------------------------------------------------

const row = (e, docs, here) => html`
  <li key=${e.id}><button type="button" class="waiting" onClick=${() => app.desk.look(e.id)}>
    <span>${short(e.ask, 80)}</span>
    <small>${e.docId !== here ? `${docs[e.docId]?.title || "Untitled"}: ` : ""}${e.before.trim() ? `“${glimpse(e.before, 60)}”` : "New text"}</small>
  </button></li>`;

function Waiting() {
  const { edits, jobs, docs, here, project } = use((s) => ({ edits: s.edits, jobs: s.jobs, docs: s.docs, here: s.docId, project: s.projectId }));
  const busy = new Set(jobs.map((j) => j.about.editId));
  const all = Object.values(edits)
    .filter((e) => e.open && e.projectId === project)
    .sort((a, b) => (b.docId === here) - (a.docId === here) || (docs[a.docId]?.order ?? 0) - (docs[b.docId]?.order ?? 0) || a.from - b.from);
  const lists = {
    ready: all.filter((e) => e.status === "ready"),
    working: all.filter((e) => busy.has(e.id)),
    notes: all.filter((e) => e.status === "note" && !busy.has(e.id)),
    failed: all.filter((e) => e.status === "failed" && !busy.has(e.id)),
  };
  if (!all.length) return null;
  const list = (title, items, more) => items.length > 0 && html`<section class="waiting-list"><div class="waiting-top"><h3>${title} <span class="count">${items.length}</span></h3>${more}</div><ul>${items.map((e) => row(e, docs, here))}</ul></section>`;
  return html`
    ${list("Ready for you", lists.ready, lists.ready.length > 1 && html`<button type="button" class="link" onClick=${() => {
      const ids = lists.ready.filter((e) => !e.held && !e.broke.length).map((e) => e.id);
      const n = app.desk.acceptAll(ids);
      say(n === lists.ready.length ? `${plural(n, "change")} accepted.` : `${plural(n, "change")} accepted. The rest need a look first.`);
    }}>Accept all</button>`)}
    ${list("Being worked on", lists.working)}
    ${list("Notes", lists.notes, html`<button type="button" class="link" onClick=${() => lists.notes.forEach((e) => app.desk.send(e.id))}>${lists.notes.length > 1 ? "Send them all" : "Send it"}</button>`)}
    ${list("Didn’t work", lists.failed, lists.failed.length > 1 && html`<button type="button" class="link" onClick=${() => lists.failed.forEach((e) => app.desk.send(e.id))}>Try them all again</button>`)}
  `;
}
