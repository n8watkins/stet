// Starting something: what it is, and any writing to bring along.

import { countWords } from "../engine/text.js";
import { namesChapter } from "../engine/markdown.js";
import { readIn, tooLong } from "../app/shelf.js";
import { htmlToText } from "./paste.js";
import { Tick, cx, plural } from "./bits.js";
import { app, html, say, set, use, useMemo, useRef, useState } from "./use.js";

const SORTS = [
  { story: false, title: "Posts or essays", note: "Each document stands on its own." },
  { story: true, title: "A story", note: "A novel, short stories or scripts. Documents share the same people, places and events." },
];

export function Start() {
  const { into, any } = use((s) => ({ into: s.projects[s.into] ?? null, any: Object.keys(s.projects).length > 0 }));
  const [story, setStory] = useState(false);
  const [name, setName] = useState("");
  const [pasted, setPasted] = useState("");
  const [files, setFiles] = useState([]);
  const [cut, setCut] = useState(null);
  const picker = useRef();
  const tells = into ? into.story : story;

  const read = (split) => [...(pasted.trim() ? readIn(pasted, "", { split }) : []), ...files.flatMap((f) => readIn(f.text, f.name, { split }))];
  const found = useMemo(() => read(true), [pasted, files]);
  // A post has headings too, and it's still one post.
  const split = cut ?? (tells || found.some((d) => namesChapter(d.title)));
  const book = found.find((d) => d.book)?.book ?? "";
  const docs = useMemo(() => (split ? found : read(false)), [found, split]);
  const sources = (pasted.trim() ? 1 : 0) + files.length;
  const words = docs.reduce((n, d) => n + countWords(d.text), 0);
  const long = docs.filter((d) => tooLong(d.text));

  const paste = (e) => {
    const rich = e.clipboardData?.getData("text/html");
    const text = rich ? htmlToText(rich) : "";
    if (!text) return;
    e.preventDefault();
    const { selectionStart: a, selectionEnd: b } = e.currentTarget;
    setPasted(pasted.slice(0, a) + text + pasted.slice(b));
  };
  const pick = async (list) => {
    const got = await Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() })));
    const bad = got.filter((f) => f.text.includes("\u0000"));
    if (bad.length) say(`${bad.map((f) => f.name).join(", ")} can’t be read here. Open it, copy the text and paste it in instead.`);
    setFiles((was) => [...was, ...got.filter((f) => !bad.includes(f) && f.text.trim())]);
  };
  const make = (e) => {
    e.preventDefault();
    if (long.length) return;
    // The book's own title names the project, or stays at the top of the first chapter.
    const named = !into && (!name.trim() || name.trim() === book);
    const ready = docs.map(({ book: title, ...d }) => (title && !(named && title === book) ? { ...d, text: `# ${title}\n\n${d.text}` } : d)).map((d) => ({ ...d, kind: d.kind === "script" || d.kind === "notes" ? d.kind : tells ? "prose" : "post" }));
    if (into) {
      const ids = app.shelf.bringIn(into.id, ready);
      app.shelf.open(ids[0]);
    } else app.shelf.newProject({ name: name.trim() || (split ? book : ""), story, docs: ready });
    set({ into: null });
  };

  return html`
    <div class="view start">
      <form onSubmit=${make}>
        ${into
          ? html`<h1>Bring something into ${into.name}</h1>`
          : html`
            <h1>What are you writing?</h1>
            <div class="sorts" role="radiogroup" aria-label="What are you writing?">
              ${SORTS.map((s) => html`<label key=${s.title} class=${cx("sort", s.story === story && "on")}><input type="radio" name="sort" checked=${s.story === story} onChange=${() => setStory(s.story)} /><b>${s.title}</b><span>${s.note}</span></label>`)}
            </div>
            <div class="field"><label for="project-name">Name</label><input id="project-name" value=${name} onInput=${(e) => setName(e.currentTarget.value)} placeholder=${(split && book) || (story ? "The night ferry" : "Posts")} /></div>`}
        <div class="field">
          <label for="bring">${into ? "Paste it here" : "Bring something in, if you have it"}</label>
          <textarea id="bring" rows=${into ? 10 : 5} value=${pasted} onInput=${(e) => setPasted(e.currentTarget.value)} onPaste=${paste} placeholder="Paste a draft from Google Docs, Word or Notion. Headings, bold and links come along."></textarea>
          <p class="files">
            <button type="button" class="link" onClick=${() => picker.current.click()}>Open files instead</button>
            <span class="soft">Text, Markdown or Fountain</span>
            <input ref=${picker} type="file" multiple hidden accept=".txt,.md,.markdown,.fountain,.text,text/plain,text/markdown" onChange=${(e) => (pick(e.currentTarget.files), (e.currentTarget.value = ""))} />
          </p>
          ${files.map((f) => html`<p class="file" key=${f.name}>${f.name} <button type="button" class="link" onClick=${() => setFiles(files.filter((x) => x !== f))}>Leave out</button></p>`)}
        </div>
        ${docs.length > 0 && html`<p>${plural(words, "word")}${docs.length > 1 ? ` in ${plural(docs.length, "document")}` : ""}.</p>`}
        ${found.length > sources && html`<${Tick} on=${split} onChange=${setCut}>Make each ${tells ? "chapter" : "part"} its own document<small>${plural(found.length, tells ? "chapter" : "part")} found. ${tells ? "Shorter documents are easier to work on, and they’re still checked against each other." : "Leave this off to keep it as one piece."}</small><//>`}
        ${long.length > 0 && html`<p class="trouble">${long.map((d) => `“${d.title || "Your text"}”`).join(", ")} ${long.length === 1 ? "is" : "are"} too long for one document. Split it into parts of about 40,000 words and bring those in.</p>`}
        <div class="actions">
          <button type="submit" class="primary" disabled=${long.length > 0 || (into && !docs.length)}>${into ? "Bring it in" : "Start"}</button>
          ${any ? html`<button type="button" class="quiet" onClick=${() => set({ view: "text", into: null })}>Cancel</button>` : html`<button type="button" class="quiet" onClick=${() => app.shelf.addSample()}>Look around with a sample</button>`}
        </div>
      </form>
    </div>
  `;
}
