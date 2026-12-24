// Work that goes on while the writer keeps writing. At most two requests run
// at once. Nothing is ever retried by itself: a failed job says so and waits.

export function makeQueue({ width = 2, onChange = () => {} } = {}) {
  let jobs = [];
  let paused = null;
  let count = 0;

  const changed = () => onChange(api.list(), paused);
  const next = () => {
    if (paused) return;
    while (jobs.filter((j) => j.state === "working").length < width) {
      const job = jobs.filter((j) => j.state === "waiting").sort((a, b) => b.rank - a.rank || a.n - b.n)[0];
      if (!job) return;
      start(job);
    }
  };

  async function start(job) {
    job.state = "working";
    job.ctl = new AbortController();
    changed();
    try {
      const value = await job.run({ signal: job.ctl.signal, tell: (note) => { job.note = note; changed(); } });
      if (job.ctl.signal.aborted) throw { code: "cancelled" };
      finish(job, "done", value);
    } catch (error) {
      if (job.state === "stopped") return;
      const e = error?.code ? error : { code: "broken", message: String(error?.message ?? error) };
      if (e.code === "rate_limited") paused = e;
      finish(job, e.code === "cancelled" ? "stopped" : "failed", e);
    }
  }

  function finish(job, state, value) {
    job.state = state;
    if (state === "done") job.resolve({ ok: true, value });
    else job.resolve({ ok: false, error: value });
    jobs = jobs.filter((j) => j !== job);
    changed();
    next();
  }

  const api = {
    /**
     * Add a job: { kind, label, run({signal, tell}), rank, key }.
     * A waiting job with the same key is replaced by the new one.
     * Resolves { ok, value } or { ok: false, error }; it never rejects.
     */
    add({ kind, label, run, rank = 0, key = "", about = {} }) {
      if (key) {
        for (const j of jobs.filter((x) => x.key === key && x.state === "waiting")) {
          j.state = "stopped";
          j.resolve({ ok: false, error: { code: "replaced" } });
          jobs = jobs.filter((x) => x !== j);
        }
      }
      const job = { id: `j${++count}`, n: count, kind, label, run, rank, key, about, state: "waiting", note: "" };
      const done = new Promise((resolve) => (job.resolve = resolve));
      jobs.push(job);
      // Let the caller finish its own work before anything starts.
      queueMicrotask(() => { changed(); next(); });
      return { id: job.id, done };
    },
    stop(id) {
      const job = jobs.find((j) => j.id === id);
      if (!job) return;
      const was = job.state;
      job.state = "stopped";
      if (was === "working") job.ctl.abort();
      finish(job, "stopped", { code: "cancelled" });
    },
    stopAll(test = () => true) {
      for (const j of jobs.filter(test)) api.stop(j.id);
    },
    resume() {
      paused = null;
      changed();
      next();
    },
    list: () => jobs.map(({ id, kind, label, state, note, about, key }) => ({ id, kind, label, state, note, about, key })),
    get paused() {
      return paused;
    },
  };
  return api;
}
