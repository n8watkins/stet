// One plain object holds what the page shows. Everything reads it through
// selectors, so a keystroke doesn't redraw the whole page.

export function makeStore(start) {
  let state = start;
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      const p = typeof patch === "function" ? patch(state) : patch;
      if (!p) return;
      state = { ...state, ...p };
      for (const fn of [...subs]) fn(state);
    },
    on(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export function same(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => Object.is(a[k], b[k]));
}

let n = 0;
/** A short id that sorts by time. */
export const newId = () => Date.now().toString(36) + (n++ % 1296).toString(36).padStart(2, "0") + Math.random().toString(36).slice(2, 7);
