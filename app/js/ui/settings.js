import { download, downloadBook } from "./actions.js";
import { Inline, Sure, Tick, plural } from "./bits.js";
import { app, get, html, use, useProject } from "./use.js";

export function Settings() {
  const project = useProject();
  const { settings, docs, files, saves } = use((s) => ({ settings: s.settings.app ?? null, docs: s.docs, files: s.can.files, saves: s.saves }));
  const on = (key, otherwise = true) => settings?.[key] ?? otherwise;
  const put = (key) => (v) => app.library.setSetting({ [key]: v });
  const n = project ? Object.values(docs).filter((d) => d.projectId === project.id).length : 0;
  return html`
    <div class="view">
      <header class="view-top"><h1>Settings</h1></header>
      <section>
        <h2>After you accept a change</h2>
        <${Tick} on=${on("auto")} onChange=${put("auto")}>Read the rest for anything that no longer fits<//>
        <${Tick} on=${on("map")} onChange=${put("map")}>Keep the map up to date, if there is one<//>
        <${Tick} on=${on("strong", false)} onChange=${put("strong")}>Use the strongest model for reading<small>Slower, and it uses more of your Claude limit.</small><//>
      </section>
      ${project && html`
        <section>
          <h2>This project</h2>
          <div class="field"><span class="label">Name</span><${Inline} keep value=${project.name} onSave=${(name) => app.library.put(`projects/${project.id}`, { name })} label="Project name" class="boxed" /></div>
          <${Tick} on=${project.story} onChange=${(story) => app.library.put(`projects/${project.id}`, { story })}>Its documents tell one story<small>They’re checked against each other, and each one is told what happens in the rest.</small><//>
          <div class="actions">
            ${files && html`<button type="button" class="quiet" onClick=${() => downloadBook(project.id)}>Download it as one file</button>`}
            <${Sure} class="quiet grave" ask=${`Press again to delete ${plural(n, "document")}`} onSure=${() => app.shelf.removeProject(project.id)}>Delete this project<//>
          </div>
        </section>`}
      <section>
        <h2>Where your writing goes</h2>
        <p>${saves ? "Your writing is saved with this page. Sharing the page doesn’t share your writing: only people you allow to edit the page can read what’s saved in it." : "Nothing is being saved right now. What you type is gone when this page closes."}</p>
        <p>Text goes to Claude when you send a request, and when a reader reads. “See the list” on the Change sheet shows what a request will send.</p>
        ${files && html`<div class="actions"><button type="button" class="quiet" onClick=${backup}>Download a copy of everything</button></div>`}
      </section>
    </div>
  `;
}

/** Everything saved, in one file that other programs can read. */
async function backup() {
  app.library.sync();
  const { projects, docs, rules, entries, edits, findings, readers, shots, settings } = get();
  const all = Object.fromEntries(Object.entries({ projects, docs, rules, entries, edits, findings, readers, shots, settings }).map(([k, v]) => [k, Object.values(v)]));
  await download({ name: `stet-${new Date().toISOString().slice(0, 10)}.json`, data: JSON.stringify(all, null, 1) });
}
