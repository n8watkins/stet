// The page being written: its title, a line about it, and the editor.

import { countWords } from "../engine/text.js";
import { KINDS } from "./actions.js";
import { Grow, num, plural } from "./bits.js";
import { app, html, use, useDoc, useEffect, useMemo, useRef } from "./use.js";

export function Manuscript({ hidden }) {
  const doc = useDoc();
  const sel = use((s) => s.sel);
  const home = useRef();
  useEffect(() => {
    app.editor.mount(home.current);
  }, []);
  const words = useMemo(() => (doc ? countWords(doc.text) : 0), [doc?.text]);
  const some = doc && sel.to > sel.from ? countWords(doc.text.slice(sel.from, sel.to)) : 0;
  const toText = (e) => {
    if (e.key !== "Enter" && e.key !== "ArrowDown") return;
    if (e.key === "ArrowDown" && e.currentTarget.selectionStart < e.currentTarget.value.length) return;
    e.preventDefault();
    app.editor.focus();
  };
  return html`
    <section class="page" data-scroll hidden=${hidden} aria-label="Manuscript">
      <div class=${`sheet-of-paper kind-${doc?.kind ?? "post"}`}>
        ${doc && html`
          <${Grow} id="title" class="title" key=${doc.id} value=${doc.title} onInput=${(title) => app.library.put(`docs/${doc.id}`, { title: title.replace(/\n/g, " ") })} onKeyDown=${toText} placeholder="Untitled" aria-label="Title" />
          <p class="meta">${KINDS[doc.kind]}, ${some ? `${num(some)} of ${plural(words, "word")} selected` : plural(words, "word")}${doc.skip ? ", left out of readings" : ""}</p>`}
        <div class="editor" ref=${home}></div>
        <div class="under" onClick=${() => { app.editor.end(); }}></div>
      </div>
    </section>
  `;
}
