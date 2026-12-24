// How the parts of the page get at the app and its state.

import { html, render, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "htm/preact";
import { same } from "../app/store.js";

export { html, render, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState };

/** Everything made in main.js: store, library, desk, checks, notebook, board, editor. */
export let app = null;
export const bind = (made) => (app = made);

/** Read part of the state, and redraw only when that part changes. */
export function use(select) {
  const [, redraw] = useState(0);
  const box = useRef({});
  const value = select(app.store.get());
  if (!("value" in box.current) || !same(box.current.value, value)) box.current.value = value;
  box.current.select = select;
  useLayoutEffect(() => {
    const look = (s) => {
      if (!same(box.current.select(s), box.current.value)) redraw((n) => n + 1);
    };
    look(app.store.get());
    return app.store.on(look);
  }, []);
  return box.current.value;
}

export const set = (patch) => app.store.set(patch);
export const get = () => app.store.get();

/** The project and document on screen. */
export const useDoc = () => use((s) => s.docs[s.docId] ?? null);
export const useProject = () => use((s) => s.projects[s.projectId] ?? null);

let toastTimer;
/** A short message at the foot of the page, with one thing to do about it at most. */
export function say(text, action = null) {
  clearTimeout(toastTimer);
  set({ toast: { text, action, key: Date.now() } });
  toastTimer = setTimeout(() => set({ toast: null }), action ? 9000 : 6000);
}
