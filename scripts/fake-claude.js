// A pretend Claude for working on the page without an account. It keeps what
// is saved in this browser, and it answers in the right form with changes
// made by code, so every part can be tried. It understands nothing.
//
// Tests give it their own answers with fake.reply = (prompt) => "…", where
// undefined falls back to these. ?without=sample,db takes services away.

(() => {
  const KEY = "stet:pretend-db";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const fake = (window.fake = { reply: null, delay: 400, pace: 25, sent: [], saved: [], rows: new Map() });
  const without = new Set((new URLSearchParams(location.search).get("without") ?? "").split(","));

  // ---- the saved database -------------------------------------------------------

  const load = () => (fake.rows = new Map(JSON.parse(localStorage.getItem(KEY) ?? "[]")));
  load();
  const watchers = new Set();
  const tell = (test) => watchers.forEach((w) => test(w) && setTimeout(() => watchers.has(w) && w.send(), 4));
  const changed = (path) => {
    localStorage.setItem(KEY, JSON.stringify([...fake.rows]));
    tell((w) => path.startsWith(`${w.name}/`));
  };
  addEventListener("storage", (e) => e.key === KEY && (load(), tell(() => true)));

  const merge = (into, from) => {
    for (const [k, v] of Object.entries(from)) {
      const both = [v, into[k]].every((x) => x && typeof x === "object" && !Array.isArray(x));
      if (both) merge(into[k], v);
      else into[k] = v;
    }
    return into;
  };
  const snap = (id, body) => ({ id, exists: body !== undefined, data: () => body && structuredClone(body) });
  const query = (name, tests = []) => {
    const docs = () => [...fake.rows].filter(([path, body]) => path.startsWith(`${name}/`) && tests.every(([f, , v]) => body[f] === v)).map(([path, body]) => snap(path.slice(name.length + 1), body));
    return {
      where: (...test) => query(name, [...tests, test]),
      get: async () => ({ docs: docs(), metadata: { fromCache: false } }),
      onSnapshot(next) {
        const w = { name, send: () => next({ docs: docs(), metadata: { fromCache: false } }) };
        watchers.add(w);
        setTimeout(w.send, 20);
        return () => watchers.delete(w);
      },
    };
  };
  const db = {
    collection: (name) => query(name),
    doc: (path) => ({
      get: async () => snap(path.split("/").pop(), fake.rows.get(path)),
      async set(body) {
        await wait(15);
        fake.rows.set(path, structuredClone(body));
        changed(path);
      },
      async update(patch) {
        await wait(15);
        if (!fake.rows.has(path)) throw { code: "invalid_argument", message: `Nothing is saved at ${path}` };
        merge(fake.rows.get(path), structuredClone(patch));
        changed(path);
      },
      async delete() {
        await wait(15);
        fake.rows.delete(path);
        changed(path);
      },
    }),
  };

  // ---- answers --------------------------------------------------------------------

  async function sample(prompt, { onText, signal } = {}) {
    const stopped = () => {
      if (signal?.aborted) throw { code: "cancelled", message: "" };
    };
    stopped();
    fake.sent.push(prompt);
    await wait(fake.delay);
    const reply = (await fake.reply?.(prompt)) ?? pretend(prompt);
    if (reply.code) throw reply;
    for (let i = 1; i <= 10; i++) {
      await wait(fake.pace);
      stopped();
      onText?.({ text: reply.slice(0, Math.ceil((reply.length * i) / 10)) });
    }
    return { text: reply, truncated: false };
  }
  sample.limits = async () => ({ maxPromptBytes: 262144, modelTiers: ["quick", "default", "complex", "inherit"] });

  const inside = (s, tag) => new RegExp(`<${tag}(?:\\s[^>]*)?>\\n?([\\s\\S]*?)\\n?</${tag}>`).exec(s)?.[1] ?? "";
  const cut = (s) => {
    const list = s.match(/[^.!?]+[.!?]+["”’*]*\s*/g) ?? [s];
    return list.length > 1 ? list.slice(0, -1).join("").trim() : s.replace(/\b(the|a)\b/, (w) => (w === "the" ? "that" : "one"));
  };
  const paragraphs = (s) => [...s.matchAll(/^\[([\d.]+)\] ([\s\S]*?)(?=\n\n\[|\n<\/document>|$(?![\s\S]))/gm)].map(([, id, text]) => ({ id, text }));
  const NOTE = "<note>This is the pretend Claude, which only knows how to cut a sentence.</note>";

  function pretend(prompt) {
    if (prompt.includes("<your_text_goes_here/>")) return `<new>\nThe pretend Claude would have written something here about this: ${inside(prompt, "request").toLowerCase()}\n</new>`;
    if (prompt.includes("<question>")) return "This is the pretend Claude, so there’s no real answer. The real one would reply here, and your text would stay as it is.";
    if (prompt.includes("<idea>")) {
      const words = inside(prompt, "idea").toLowerCase().match(/\p{L}{4,}/gu) ?? [];
      const hits = paragraphs(inside(prompt, "text")).filter((p) => words.some((w) => p.text.toLowerCase().includes(w)));
      return hits.slice(0, 6).map((p, i) => `<place p="${p.id}"><quote>${p.text.split(/\s+/).slice(0, 6).join(" ")}</quote><why>It shares a word with the idea.</why><change>Bring this in line with the new idea.</change><sure>${i % 3 === 2 ? "maybe" : "yes"}</sure></place>`).join("\n") || "<none/>";
    }
    if (prompt.includes("<look_for>")) {
      const text = inside(prompt, "text");
      if (!prompt.includes("can't both be") && !prompt.includes("<just_changed>")) return "<none/>";
      if (!/stubby green thing/.test(text) || !/blue hull slid/.test(text) || /<settled>/.test(prompt)) return "<none/>";
      return "<conflict><title>The colour of the ferry</title><a>The ferry was a stubby green thing</a><b>the blue hull slid past her</b><why>The ferry is green when it’s introduced and its hull is blue on the breakwater.</why><fix>Make the hull green.</fix><sure>yes</sure></conflict>";
    }
    if (prompt.includes("<part id=")) return [...prompt.matchAll(/<part id="(\d+)" title="([^"]*)">\n([\s\S]*?)\n<\/part>/g)].map(([, id, , text]) => `<line id="${id}">${text.replace(/^#+ .*\n+/, "").split(/(?<=[.!?])\s/)[0]}</line>`).join("\n");
    if (prompt.includes("<piece>\n") && prompt.includes("Reply with the full text")) {
      let n = 0;
      return inside(prompt, "piece").replace(/ and /g, (w) => (++n % 9 === 4 ? " as well as " : w));
    }
    if (prompt.startsWith("Break a scene")) {
      return paragraphs(inside(prompt, "scene")).slice(1, 5).map((p, i) => `<shot p="${p.id}"><who>${[...new Set(p.text.match(/\b[A-Z]{4,}\b/g))].join("; ")}</who><where></where><size>${["wide", "medium", "close", "detail"][i]}</size><angle>eye level</angle><picture>${cut(p.text)}</picture><light>night</light><action>${p.text.split(/(?<=[.!?])\s/)[0]}</action><camera>${i ? "still" : "slow push in"}</camera><sound></sound><seconds>${3 + i}</seconds></shot>`).join("\n");
    }
    if (prompt.includes("<shot>")) return "<angle>low</angle>";
    if (prompt.includes("<change>")) {
      const passage = inside(prompt, "passage");
      const first = /<para id="(\d+)">\n([\s\S]*?)\n<\/para>/.exec(passage);
      return first ? `<para id="${first[1]}">\n${cut(first[2])}\n</para>\n${NOTE}` : `<replacement>\n${cut(passage)}\n</replacement>\n${NOTE}`;
    }
    return "<none/>";
  }

  // ---- microphone, files, pictures ----------------------------------------------------

  const heard = { partial: new Set(), final: new Set(), state: new Set() };
  const on = (set) => (fn) => (set.add(fn), () => set.delete(fn));
  const send = (set, value) => set.forEach((fn) => fn(value));
  let speaking = [];
  const dictation = {
    onPartial: on(heard.partial),
    onFinal: on(heard.final),
    onState: on(heard.state),
    async start() {
      send(heard.state, { state: "listening" });
      speaking = [
        setTimeout(() => send(heard.partial, { text: "make it" }), 300),
        setTimeout(() => (send(heard.partial, { text: "" }), send(heard.final, { text: "Make it shorter." })), 900),
      ];
    },
    async stop() {
      speaking.forEach(clearTimeout);
      send(heard.partial, { text: "" });
      send(heard.state, { state: "idle", reason: "stopped" });
    },
  };
  const downloads = {
    async save({ filename, data }) {
      fake.saved.push({ filename, data });
      if (navigator.webdriver) return;
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([data])), download: filename });
      a.click();
    },
  };
  const assets = {
    upload: async (blob, { type }) => {
      const id = await (await fetch("/_blob/", { method: "POST", headers: { "content-type": type }, body: blob })).text();
      return { id, url: `/_blob/${id}` };
    },
  };

  const all = { db, sample, dictation, downloads, assets };
  window.claude = {
    async use(name) {
      await wait(30);
      return without.has(name) ? null : (all[name] ?? null);
    },
  };
})();
