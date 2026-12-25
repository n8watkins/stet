// What a request will send, listed before it goes. Everything but the passage
// itself can be switched off, or on.

import { countWords } from "../engine/text.js";
import { gather, weigh } from "../engine/context.js";
import { aimOf, homeOf, isWide, modeOf } from "../app/aim.js";
import { anchorAt } from "../engine/splice.js";
import { fill } from "./actions.js";
import { Copy, Tick, cx, num, plural } from "./bits.js";
import { app, html, use, useEffect, useMemo, useState } from "./use.js";

const GROUPS = { passage: "The passage", near: "Around it", map: "The map", facts: "Names and facts", rules: "Your rules", more: "Left out unless you add it" };

function Item({ item }) {
  const [open, setOpen] = useState(false);
  const same = item.text === item.label;
  const flip = (on) => fill({ use: { ...app.store.get().draft.use, [item.id]: on } });
  const name = html`<span>${item.label}</span><small>${item.why}</small>`;
  return html`
    <li class=${cx("sent", !item.on && "off")}>
      ${item.fixed ? html`<span class="sent-fixed" aria-hidden="true"></span>` : html`<${Tick} on=${item.on} onChange=${flip} label=${`Send “${item.label}”`} />`}
      ${same ? html`<div class="sent-name">${name}</div>` : html`<button type="button" class="sent-name" aria-expanded=${open ? "true" : "false"} onClick=${() => setOpen(!open)}>${name}</button>`}
      <span class="sent-words">${num(item.words)}</span>
      ${open && html`<div class="sent-text">${item.text}</div>`}
    </li>
  `;
}

function Group({ id, items }) {
  const [all, setAll] = useState(false);
  // Entries that don't come up here are only worth listing if the writer asks.
  const away = id === "facts" ? items.filter((i) => !i.on && !i.named) : [];
  const near = items.filter((i) => all || !away.includes(i));
  return html`
    <h4>${GROUPS[id]}</h4>
    <ul>
      ${near.map((i) => html`<${Item} key=${i.id} item=${i} />`)}
      ${!all && away.length > 0 && html`<li><button type="button" class="link" onClick=${() => setAll(true)}>${plural(away.length, "name")} that ${away.length === 1 ? "doesn’t" : "don’t"} come up here</button></li>`}
    </ul>
  `;
}

export function Receipt() {
  const now = use((s) => ({ doc: s.docs[homeOf(s.draft, s.docs, s.docId)], draft: s.draft, sel: s.sel, rules: s.rules, entries: s.entries }));
  const [last, settle] = useState(now);
  const [open, setOpen] = useState(false);
  const [exact, setExact] = useState(false);
  // Counting everything on every key would slow the typing down, so that waits
  // for a pause. Anything clicked shows at once.
  const typed = now.doc?.text !== last.doc?.text || ["ask", "keep"].some((k) => now.draft[k] !== last.draft[k]);
  const clicked = now.doc?.id !== last.doc?.id || ["use", "mode", "scope", "touch", "length", "inline"].some((k) => now.draft[k] !== last.draft[k]);
  const at = typed && !clicked ? last : now;
  useEffect(() => {
    const t = setTimeout(() => settle(now), at === now ? 0 : 200);
    return () => clearTimeout(t);
  }, [now]);

  const { doc, draft } = at;
  const aim = doc && aimOf(doc, draft, at.sel);
  const wide = aim && isWide(aim.scope);
  const items = useMemo(() => {
    if (!doc || wide) return [];
    return gather({ doc, from: aim.from, to: aim.to, ask: draft.ask, keep: draft.keep, use: draft.use }, app.desk.worldOf(doc));
  }, [at]);
  if (!doc) return null;

  const mode = modeOf(doc, draft);
  if (wide) {
    const docs = aim.scope === "story" ? app.library.docsOf(doc.projectId) : [doc];
    const words = plural(docs.reduce((n, d) => n + countWords(d.text), 0), "word");
    return html`<p class="receipt">${mode === "ask" ? `This sends all ${words} with your question.` : `This reads ${words} and rewrites none of them. You get a list to choose from.`}</p>`;
  }

  const { total } = weigh(items);
  const whole = countWords(doc.text);
  const request = () => {
    const { from, to } = aim;
    const e = { docId: doc.id, mode, from, to, before: doc.text.slice(from, to), anchor: anchorAt(doc.text, from), ask: draft.ask || "(what you ask for)", keep: draft.keep, use: draft.use, touch: draft.touch, length: draft.length };
    return app.desk.exact(e);
  };
  return html`
    <div class="receipt">
      <p>
        This sends ${plural(total, "word")}.${whole > total && html` The whole piece is ${num(whole)}.`}${" "}
        <button type="button" class="link" aria-expanded=${open ? "true" : "false"} onClick=${() => setOpen(!open)}>${open ? "Hide the list" : "See the list"}</button>
      </p>
      ${open && html`
        <div class="sent-list">
          ${Object.keys(GROUPS).map((g) => {
            const some = items.filter((i) => i.group === g);
            return some.length > 0 && html`<${Group} key=${g} id=${g} items=${some} />`;
          })}
          <p><button type="button" class="link" aria-expanded=${exact ? "true" : "false"} onClick=${() => setExact(!exact)}>${exact ? "Hide the exact request" : "See the exact request"}</button></p>
          ${exact && html`<div class="exact"><pre tabindex="0">${request()}</pre><${Copy} text=${request}>Copy it<//></div>`}
        </div>
      `}
    </div>
  `;
}
