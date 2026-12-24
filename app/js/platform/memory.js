// A stand-in for the saved database, with the same shape. Used when the page
// runs somewhere that can't save, and in tests.

export function memoryDb(seed = {}) {
  const rows = new Map(Object.entries(seed).map(([path, body]) => [path, structuredClone(body)]));
  const watchers = new Set();

  const read = (name, field, value) =>
    [...rows]
      .filter(([path, body]) => path.startsWith(`${name}/`) && (!field || body[field] === value))
      .map(([path, body]) => ({ id: path.slice(name.length + 1), ...structuredClone(body) }));
  const tell = (path) => {
    for (const w of watchers) if (path.startsWith(`${w.name}/`)) queueMicrotask(() => watchers.has(w) && w.next(read(w.name, w.field, w.value), { fresh: true }));
  };
  const merge = (into, from) => {
    for (const [k, v] of Object.entries(from)) {
      if (v && typeof v === "object" && !Array.isArray(v) && into[k] && typeof into[k] === "object" && !Array.isArray(into[k])) merge(into[k], v);
      else into[k] = v;
    }
    return into;
  };

  return {
    kind: "memory",
    watch(name, next, _fail, field, value) {
      const w = { name, next, field, value };
      watchers.add(w);
      queueMicrotask(() => watchers.has(w) && next(read(name, field, value), { fresh: true }));
      return () => watchers.delete(w);
    },
    get: async (path) => (rows.has(path) ? { id: path.split("/")[1], ...structuredClone(rows.get(path)) } : null),
    async set(path, body) {
      rows.set(path, structuredClone(body));
      tell(path);
    },
    async update(path, patch) {
      if (!rows.has(path)) throw { code: "invalid_argument", message: `Nothing saved at ${path}` };
      merge(rows.get(path), structuredClone(patch));
      tell(path);
    },
    async remove(path) {
      rows.delete(path);
      tell(path);
    },
    list: async (name, field, value) => read(name, field, value),
    all: () => Object.fromEntries(rows),
  };
}
