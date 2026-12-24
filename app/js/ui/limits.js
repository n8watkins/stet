// What these models get wrong, what stet does about it, and a way to try it
// on your own words.

import { countWords } from "../engine/text.js";
import { AS_OF, LIMITS } from "../app/evidence.js";
import { MOST_WORDS } from "../app/lab.js";
import { aimAt } from "../app/aim.js";
import { Grow, Redline, Working, glimpse, num, plural } from "./bits.js";
import { app, html, use, useDoc, useMemo, useState } from "./use.js";

export const Limits = () => html`
  <div class="view">
    <header class="view-top">
      <h1>What Claude gets wrong</h1>
      <p>These are the known weak spots of current models, and what this page does about each one. The figures are as their authors reported them, as of ${AS_OF}. Newer models may do better.</p>
    </header>
    <${Lab} />
    <ul class="limits">
      ${LIMITS.map((l) => html`
        <li key=${l.title}>
          <h2>${l.title}</h2>
          <div class="limit"><div><p>${l.says}</p><p class="soft"><a href=${l.url} target="_blank" rel="noopener noreferrer">${l.source}</a></p></div><div class="does"><h3>What happens here</h3><p>${l.does}</p></div></div>
        </li>`)}
    </ul>
  </div>
`;

function Lab() {
  const doc = useDoc();
  const { sel, lab } = use((s) => ({ sel: s.sel, lab: s.lab }));
  const [ask, setAsk] = useState("");
  const words = useMemo(() => (doc ? countWords(doc.text) : 0), [doc?.text]);
  if (!doc || words < 40) return null;
  const aim = aimAt(doc, sel, "paragraph");
  const passage = doc.text.slice(aim.from, aim.to);
  const go = (e) => {
    e.preventDefault();
    if (ask.trim()) app.lab.run(doc.id, aim, ask.trim());
  };
  return html`
    <section class="lab">
      <h2>Try it on your own words</h2>
      ${words > MOST_WORDS
        ? html`<p>“${doc.title || "This document"}” has ${num(words)} words. The test asks Claude to write the whole document out again, so it only works up to ${num(MOST_WORDS)}. Open a shorter one to try it.</p>`
        : html`
          <p>The same request goes to Claude twice. Once with the whole document, the way most people ask in a chat, and once with only the passage. Then code compares what came back with what you had. Your text isn’t changed.</p>
          <form onSubmit=${go}>
            <p class="target still"><span>${glimpse(passage, 180)}</span></p>
            <p class="soft">That’s the paragraph your cursor is in, in “${doc.title || "this document"}”.</p>
            <div class="field"><label for="lab-ask">What should change in it?</label><${Grow} id="lab-ask" value=${ask} onInput=${setAsk} placeholder="Cut it by a third." /></div>
            <div class="actions"><button type="submit" class="primary" disabled=${!ask.trim() || Boolean(lab && (lab.whole.state === "working" || lab.small.state === "working"))}>Ask both ways</button><span class="soft">Sends about ${num(words)} words, and has Claude write as many back.</span></div>
          </form>`}
      ${lab?.docId === doc.id && html`<${Result} lab=${lab} />`}
    </section>
  `;
}

function Result({ lab }) {
  const cell = (side, pick) => (lab[side].state === "done" ? pick(lab[side]) : lab[side].state === "working" ? "…" : "–");
  const row = (name, pick) => html`<tr><th scope="row">${name}</th><td>${cell("whole", pick)}</td><td>${cell("small", pick)}</td></tr>`;
  const { whole, small } = lab;
  const busy = whole.state === "working" || small.state === "working";
  const n = whole.strays?.length ?? 0;
  return html`
    <div class="lab-result" aria-live="polite">
      ${busy && html`<${Working}>${whole.state === "working" ? "Claude is writing the whole document out again. That can take a few minutes." : "Waiting for the second answer"}<//><div class="actions"><button type="button" class="quiet" onClick=${app.lab.stop}>Stop</button></div>`}
      <div class="scroll"><table>
        <thead><tr><td></td><th scope="col">Whole document</th><th scope="col">Only the passage</th></tr></thead>
        <tbody>
          ${row("Words sent", (r) => num(r.sent))}
          ${row("Words Claude had to write", (r) => num(r.wrote))}
          ${row("Changes outside the passage", (r) => num(r.strays.length))}
          ${row("Seconds", (r) => num(r.seconds))}
        </tbody>
      </table></div>
      ${[whole, small].map((r) => r.state === "failed" && html`<p class="trouble">${r.why}</p>`)}
      ${whole.state === "done" && (n
        ? html`<p>Asked for the whole document, Claude also changed ${plural(n, "place")} you didn’t mention:</p>
            <ul class="strays">${whole.strays.slice(0, 12).map((p) => html`<li key=${p.id}><${Redline} before=${p.old} after=${p.new} /></li>`)}</ul>
            ${n > 12 && html`<p class="soft">And ${n - 12} more.</p>`}`
        : html`<p>This time it left the rest alone. That gets less likely with a longer text and with every round, and you’d have to reread ${num(whole.wrote)} words to be sure.</p>`)}
    </div>
  `;
}
