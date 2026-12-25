// The storyboard: one row for each shot, laid out the way anime studios do
// it, with the prompts put together by code from the looks in Context.

import { imagePrompt, runTime, shotsCsv, shotsText, videoPrompt } from "../engine/shots.js";
import { download, jump } from "./actions.js";
import { Copy, Grow, Icon, Inline, Menu, Sure, Working, cx, plural } from "./bits.js";
import { app, html, say, set, use, useDoc, useMemo, useProject, useState } from "./use.js";

const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "shots";

export function Shots() {
  const doc = useDoc();
  const project = useProject();
  const { shots, entries, jobs, files } = use((s) => ({ shots: s.shots, entries: s.entries, jobs: s.jobs, files: s.can.files }));
  const board = useMemo(() => doc && app.board.scenesOf(doc), [doc?.id, doc?.text, doc?.kind, shots]);
  const known = useMemo(() => project && app.board.look(project.id), [project?.id, project?.style, entries]);
  if (!doc || !project) return null;
  const all = board.list.flatMap((s) => s.shots);
  const looks = known.entries.filter((e) => e.look?.trim()).length;
  return html`
    <div class="view wide">
      <header class="view-top">
        <h1>Storyboard for ${doc.title || "this document"}</h1>
        ${all.length > 0 && html`
          <p>${plural(all.length, "shot")}, ${runTime(all)}.</p>
          <div class="actions">
            <${Copy} text=${() => shotsText(all, known, doc.title)}>Copy every prompt<//>
            ${files && html`<button type="button" class="quiet" onClick=${() => download({ name: `${slug(doc.title)}-shots.csv`, data: shotsCsv(all, known) })}>Download as a spreadsheet</button>`}
          </div>`}
      </header>
      <section class="style-line">
        <label class="label">Style for every shot</label>
        <${Inline} area value=${project.style ?? ""} onSave=${(style) => app.library.put(`projects/${project.id}`, { style })} placeholder="Hand-drawn 2D anime, thin ink line, flat colour" label="Style for every shot" class="boxed" />
        <p class="soft">This line and the looks written down in Context go into each image prompt word for word${looks ? "" : ", so write down what your people and places look like first"}. Changing what happens in a shot can’t change who’s in it.${" "}
          <button type="button" class="link" onClick=${() => set({ view: "text", sheet: "context", sheetOpen: true, part: "world" })}>${looks ? `See the ${plural(looks, "look")}` : "Open Context"}</button></p>
      </section>
      ${!board.list.length && html`<p>There’s nothing here to draw yet. Write a scene first.</p>`}
      ${board.list.map((scene) => html`<${Scene} key=${scene.key} doc=${doc} scene=${scene} known=${known} busy=${jobs.find((j) => j.kind === "shots" && j.about.docId === doc.id && j.about.scene === scene.key)} jobs=${jobs} />`)}
      ${board.lost.length > 0 && html`
        <section class="scene">
          <header><h2>Shots whose scene is gone</h2></header>
          <p class="soft">The heading they belonged to was renamed or taken out.</p>
          <${Rows} list=${board.lost} scene=${null} known=${known} jobs=${jobs} />
        </section>`}
    </div>
  `;
}

function Scene({ doc, scene, known, busy, jobs }) {
  const [asking, setAsking] = useState(false);
  const [ask, setAsk] = useState("");
  const n = scene.shots.length;
  const draw = async () => {
    setAsking(false);
    const got = await app.board.draw(doc.id, scene, ask.trim());
    if (got) {
      setAsk("");
      say(`${plural(got, "shot")} drawn up.`);
    }
  };
  return html`
    <section class="scene">
      <header>
        <h2><button type="button" onClick=${() => jump({ docId: doc.id, from: scene.from, to: scene.from })} title="Show it in the text">${scene.title}</button></h2>
        <p class="soft">${n ? `${plural(n, "shot")}, ${runTime(scene.shots)}` : plural(scene.words, "word")}</p>
      </header>
      ${n > 0 && html`<${Rows} list=${scene.shots} scene=${scene} known=${known} jobs=${jobs} />`}
      ${busy
        ? html`<${Working}>${busy.state === "waiting" ? "Waiting its turn" : "Working out the shots"}<//><div class="actions"><button type="button" class="quiet" onClick=${() => app.desk.queue.stop(busy.id)}>Stop</button></div>`
        : html`
          ${asking && html`<div class="field"><label for=${`draw-${scene.i}`}>Anything it should know?</label><${Grow} id=${`draw-${scene.i}`} value=${ask} onInput=${setAsk} placeholder="Six shots at most. Start on the lamp." /></div>`}
          <div class="actions">
            ${n
              ? html`<${Sure} ask=${`Press again to replace ${n === 1 ? "this shot" : `these ${n} shots`}`} onSure=${draw}>Draw the scene again<//>`
              : html`<button type="button" class="primary" onClick=${draw}>Break it into shots</button>`}
            ${!asking && html`<button type="button" class="quiet" onClick=${() => setAsking(true)}>Say how</button>`}
            <button type="button" class="quiet" onClick=${() => app.board.add(doc.id, scene, scene.shots.at(-1))}>Add a shot by hand</button>
          </div>`}
    </section>
  `;
}

const Rows = ({ list, scene, known, jobs }) => html`
  <div class="board" role="list">
    <div class="board-head" aria-hidden="true"><span>Shot</span><span>Picture</span><span>Action and camera</span><span>Words and sound</span><span>Seconds</span></div>
    ${list.map((s, i) => html`<${Shot} key=${s.id} s=${s} n=${i + 1} scene=${scene} known=${known} busy=${jobs.some((j) => j.about.shot === s.id)} />`)}
  </div>`;

const FIELDS = { who: "who’s in it", where: "place", size: "size", angle: "angle", picture: "picture", light: "light", action: "action", camera: "camera", line: "words", sound: "sound", seconds: "length" };

const NO_PICTURE = {
  unsupported_type: "That kind of picture can’t be saved here. Use a JPEG or PNG.",
  too_large: "That picture is over 32 MB. Use a smaller one.",
  quota_or_state: "There’s no room left for pictures on this page. Take some out of other shots first.",
};

function Shot({ s, n, scene, known, busy }) {
  const pictures = use((st) => Boolean(st.can.pictures));
  const [more, setMore] = useState(false);
  const [asking, setAsking] = useState(false);
  const [ask, setAsk] = useState("");
  const keep = (patch) => app.board.keep(s.id, patch);
  const stale = app.board.stale(s, scene, known);
  const cell = (key, label, placeholder, rest = {}) => html`<${Inline} area value=${String(s[key] ?? "")} onSave=${(v) => keep({ [key]: v })} label=${label} placeholder=${placeholder} ...${rest} />`;
  const change = async (e) => {
    e?.preventDefault();
    if (!ask.trim()) return;
    setAsking(false);
    const was = await app.board.change(s.id, ask.trim());
    if (!was) return;
    setAsk("");
    const names = Object.keys(was).map((k) => FIELDS[k]).filter(Boolean).join(", ");
    say(names ? `Shot ${n} changed: ${names}.` : `Shot ${n} was left as it is.`, names ? { label: "Undo", act: () => app.library.put(`shots/${s.id}`, was) } : null);
  };
  const upload = async (file) => {
    if (!file) return;
    try {
      const { id } = await app.pictures.upload(file, { type: file.type });
      keep({ picture_id: id });
    } catch (error) {
      say(NO_PICTURE[error?.code] ?? "That picture couldn’t be saved. Try again in a moment.");
    }
  };
  return html`
    <article class=${cx("shot", busy && "busy")} role="listitem" aria-label=${`Shot ${n}`}>
      <div class="shot-no"><span>${n}</span>
        <${Menu} label=${`More for shot ${n}`} align="left" items=${[
          { label: "Add a shot after this one", act: () => app.board.add(s.docId, scene, s) },
          s.picture_id && { label: "Take the picture out", act: () => keep({ picture_id: "" }) },
          { label: "Delete this shot", grave: true, act: () => { const { id, ...rest } = s; app.library.remove(`shots/${id}`); say(`Shot ${n} deleted.`, { label: "Undo", act: () => app.library.put(`shots/${id}`, rest, "set") }); } },
        ].filter((x) => x && (scene || !x.label.startsWith("Add")))} />
      </div>
      <div class="shot-picture">
        ${s.picture_id
          ? html`<img src=${`/_blob/${s.picture_id}`} alt=${s.picture} loading="lazy" />`
          : pictures && html`<label class="frame"><input type="file" accept="image/*" onChange=${(e) => (upload(e.currentTarget.files[0]), (e.currentTarget.value = ""))} /><${Icon} name="plus" /><span>Put a picture in</span></label>`}
        <p class="soft">${[s.size, s.angle].filter(Boolean).join(", ")}</p>
        ${cell("picture", "What the shot opens on", "What the shot opens on")}
      </div>
      <div class="shot-action"><span class="cell-name">Action and camera</span>${cell("action", "Action", "What happens")}${cell("camera", "Camera", "What the camera does", { class: "camera" })}</div>
      <div class="shot-sound"><span class="cell-name">Words and sound</span>${cell("line", "Words spoken", "No words", { class: "line" })}${cell("sound", "Sound", "No sound noted")}</div>
      <div class="shot-seconds"><input type="number" min="1" max="60" step="1" value=${s.seconds} aria-label=${`Seconds for shot ${n}`} onChange=${(e) => keep({ seconds: Math.min(60, Math.max(1, Math.round(+e.currentTarget.value) || 1)) })} /><span class="cell-name">seconds</span></div>
      <div class="shot-foot">
        ${stale && html`<p class="stale">${stale}${scene && html` <button type="button" class="link" onClick=${() => app.board.stands(s, scene)}>It still holds</button>`}</p>`}
        ${busy ? html`<${Working}>Changing this shot only<//>` : asking
          ? html`<form class="shot-ask" onSubmit=${change}><${Grow} value=${ask} onInput=${setAsk} aria-label=${`What to change in shot ${n}`} placeholder="From below, and closer" onKeyDown=${(e) => e.key === "Enter" && !e.shiftKey && change(e)} /><button type="submit" class="primary small">Change it</button><button type="button" class="quiet small" onClick=${() => setAsking(false)}>Cancel</button></form>`
          : html`<div class="shot-actions">
              <button type="button" class="link" onClick=${() => setAsking(true)}>Change this shot</button>
              <${Copy} class="link" text=${() => imagePrompt(s, known)}>Copy image prompt<//>
              <${Copy} class="link" text=${() => videoPrompt(s)}>Copy video prompt<//>
              <button type="button" class="link" aria-expanded=${more ? "true" : "false"} onClick=${() => setMore(!more)}>${more ? "Less" : "More"}</button>
            </div>`}
        ${more && html`
          <div class="shot-more">
            <label><span class="label">Who’s in it</span><${Inline} value=${(s.who ?? []).join(", ")} onSave=${(v) => keep({ who: v.split(",").map((x) => x.trim()).filter(Boolean) })} label="Who’s in it" placeholder="Nobody" class="boxed" /></label>
            <label><span class="label">Place</span>${cell("where", "Place", "", { class: "boxed", area: false })}</label>
            <label><span class="label">Size</span>${cell("size", "Size", "medium", { class: "boxed", area: false })}</label>
            <label><span class="label">Angle</span>${cell("angle", "Angle", "eye level", { class: "boxed", area: false })}</label>
            <label><span class="label">Light</span>${cell("light", "Light", "", { class: "boxed", area: false })}</label>
            <div class="prompt"><span class="label">Image prompt</span><p>${imagePrompt(s, known)}</p></div>
            <div class="prompt"><span class="label">Video prompt</span><p>${videoPrompt(s)}</p></div>
          </div>`}
      </div>
    </article>
  `;
}
