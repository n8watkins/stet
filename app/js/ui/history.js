// What a document used to say, and each change that was accepted into it.

import { countWords } from "../engine/text.js";
import { keptSentences } from "../engine/diff.js";
import { Copy, Fold, Redline, Sure, Working, ago, num, plural, short } from "./bits.js";
import { app, html, say, set, useDoc, useEffect, useMemo, useState } from "./use.js";

export function History() {
  const doc = useDoc();
  const [list, setList] = useState(null);
  const [past, setPast] = useState(null);
  const [open, setOpen] = useState(null);
  const [name, setName] = useState("");
  const load = () => {
    app.library.versions(doc.id).then(setList, () => setList([]));
    app.library.pastEdits(doc.id).then(setPast, () => setPast([]));
  };
  useEffect(() => {
    if (!doc) return;
    setList(null);
    setPast(null);
    setOpen(null);
    load();
  }, [doc?.id]);
  if (!doc) return null;
  const chosen = list?.find((v) => v.id === open);
  const keep = async (e) => {
    e.preventDefault();
    try {
      const id = await app.library.keepVersion(doc.id, name.trim() || "Kept by you", { named: true });
      say(id ? "Kept. It stays here until you delete it." : "There’s nothing to keep yet.");
      setName("");
    } catch {
      say("That couldn’t be kept. Try again in a moment.");
    }
    load();
  };
  const goBack = async (v) => {
    const kept = await app.library.keepVersion(doc.id, "Before going back to an older version").then(() => true, () => false);
    if (!kept) return say("What you have now couldn’t be kept in History, so nothing was changed. Try again in a moment.");
    const locks = app.library.doc(doc.id).locks.length;
    app.replace(doc.id, v.text);
    app.library.sync();
    const gone = locks - app.library.doc(doc.id).locks.length;
    set({ view: "text" });
    say(`The older text is back. What you had is in History.${gone ? ` ${plural(gone, "locked line")} ${gone === 1 ? "isn’t" : "aren’t"} in the older text, so ${gone === 1 ? "that lock is" : "those locks are"} gone.` : ""}`);
  };
  const undo = (e) => {
    app.library.sync();
    // The record on the page is gone once a change is settled, so hand it over.
    if (!app.desk.undo(e.id, e)) return;
    set({ view: "text", sheet: "change", sheetOpen: true });
  };

  if (chosen) return html`<${Compare} doc=${doc} v=${chosen} onClose=${() => setOpen(null)} onBack=${() => goBack(chosen)} />`;
  return html`
    <div class="view">
      <header class="view-top"><h1>History of ${doc.title || "this document"}</h1></header>
      <section>
        <h2>Versions</h2>
        <p class="soft">A copy is kept before the first change on each visit, and whenever two windows disagree. The last 20 stay. Copies you name stay until you delete them.</p>
        <form class="keep-version" onSubmit=${keep}>
          <label class="hidden" for="version-name">Name for this version</label>
          <input id="version-name" value=${name} onInput=${(e) => setName(e.currentTarget.value)} placeholder="Name this version" />
          <button type="submit" class="quiet">Keep it as it is now</button>
        </form>
        ${!list ? html`<${Working}>Fetching the versions<//>` : !list.length ? html`<p>No versions yet.</p>` : html`
          <ul class="versions">${list.map((v) => html`<${Version} key=${v.id} v=${v} now=${doc.text} onOpen=${() => setOpen(v.id)} onDrop=${() => app.library.dropVersion(v.id).then(load, load)} />`)}</ul>`}
      </section>
      <section>
        <h2>Changes you accepted</h2>
        ${!past ? html`<${Working}>Fetching the changes<//>` : !past.length ? html`<p>None yet.</p>` : html`
          <ul class="past">${past.map((e) => html`
            <li key=${e.id}><${Fold} id=${`past-${e.id}`} title=${html`${short(e.ask, 110)} <small>${ago(e.at)}</small>`}>
              <${Redline} before=${e.before} after=${e.after} script=${doc.kind === "script"} />
              ${doc.text.includes(e.after) ? html`<div class="actions"><button type="button" class="quiet" onClick=${() => undo(e)}>Take it back out</button></div>` : html`<p class="soft">This passage has been changed since, so it can’t be taken out in one step.</p>`}
            <//></li>`)}
          </ul>`}
      </section>
    </div>
  `;
}

function Version({ v, now, onOpen, onDrop }) {
  const same = useMemo(() => keptSentences(v.text, now), [v.text, now]);
  return html`
    <li>
      <button type="button" class="version" onClick=${onOpen}>
        <span>${v.why}</span>
        <small>${ago(v.at)}. ${v.text === now ? "The same as now." : `${plural(countWords(v.text), "word")}. ${num(same.kept)} of ${plural(same.total, "sentence")} still there word for word.`}</small>
      </button>
      ${v.named && html`<${Sure} class="link" ask="Sure?" onSure=${onDrop}>Delete<//>`}
    </li>
  `;
}

function Compare({ doc, v, onClose, onBack }) {
  return html`
    <div class="view">
      <header class="view-top">
        <button type="button" class="link" onClick=${onClose}>Back to History</button>
        <h1>${v.why}</h1>
        <p>${ago(v.at)}. Struck words were taken out since then, and underlined words were put in.</p>
        <div class="actions"><${Sure} class="primary" ask="Press again to bring it back" onSure=${onBack}>Bring this version back<//><${Copy} text=${v.text}>Copy the older text<//></div>
      </header>
      <${Redline} before=${v.text} after=${doc.text} script=${doc.kind === "script"} />
    </div>
  `;
}
