// Small pieces used all over the page.

import { diff, keptSentences } from "../engine/diff.js";
import { toPlain } from "../engine/markdown.js";
import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from "./use.js";

export const cx = (...names) => names.filter(Boolean).join(" ");
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
export const num = (n) => n.toLocaleString("en-US");
export const short = (s, n = 90) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, "").replace(/[,;:.]$/, "")}…`;
};

/** A few of the writer's words, without their Markdown. */
export const glimpse = (s, n) => short(toPlain(s.replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")), n);

const PATHS = {
  menu: "M3 5.5h14M3 10h14M3 14.5h14",
  close: "M5 5l10 10M15 5L5 15",
  more: "M4.5 10h.01M10 10h.01M15.5 10h.01",
  down: "M5.5 8l4.5 4.5L14.5 8",
  back: "M12 5l-5 5 5 5",
  next: "M8 5l5 5-5 5",
  plus: "M10 4v12M4 10h12",
  mic: "M10 3a2.4 2.4 0 0 1 2.4 2.4v4.2a2.4 2.4 0 0 1-4.8 0V5.4A2.4 2.4 0 0 1 10 3zM5 9.5a5 5 0 0 0 10 0M10 14.5V17",
  lock: "M5.5 9h9v7h-9zM7.25 9V6.5a2.75 2.75 0 0 1 5.5 0V9",
  tick: "M4.5 10.5l3.5 3.5 7.5-8",
};
export const Icon = ({ name, size = 20 }) => html`
  <svg class=${`icon icon-${name}`} width=${size} height=${size} viewBox="0 0 20 20" aria-hidden="true"><path d=${PATHS[name]} /></svg>
`;

/** An icon on its own always says what it does. */
export const IconButton = ({ icon, label, ...rest }) => html`<button type="button" class=${cx("icon-button", rest.class)} aria-label=${label} title=${label} ...${{ ...rest, class: undefined }}><${Icon} name=${icon} /></button>`;

/** A row of choices where one is on. */
export function Choices({ label, value, options, onPick, kind = "chips" }) {
  const move = (event) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const open = options.filter((o) => !o.off);
    const at = open.findIndex((o) => o.id === value);
    const next = open[(at + by + open.length) % open.length];
    onPick(next.id);
    event.currentTarget.querySelector(`[data-id="${next.id}"]`)?.focus();
  };
  return html`
    <div class=${kind} role="radiogroup" aria-label=${label} onKeyDown=${move}>
      ${options.map((o) => html`
        <button type="button" role="radio" key=${o.id} data-id=${o.id} aria-checked=${o.id === value ? "true" : "false"} tabindex=${o.id === value ? 0 : -1} disabled=${o.off} title=${o.title} onClick=${() => onPick(o.id)}>
          ${o.label}
        </button>
      `)}
    </div>
  `;
}

export const Tick = ({ on, onChange, label, children, ...rest }) => html`
  <label class="tick" ...${rest}>
    <input type="checkbox" checked=${on} aria-label=${label} onChange=${(e) => onChange(e.currentTarget.checked)} />
    <span class="box"><${Icon} name="tick" size=${16} /></span>
    <span class="tick-words">${children}</span>
  </label>
`;

/** A text box that grows with what's in it. */
export function Grow({ value, onInput, rows = 1, inputRef, ...rest }) {
  const own = useRef();
  const ref = inputRef ?? own;
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  };
  useLayoutEffect(fit, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const watch = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        fit();
      }
    });
    watch.observe(el);
    document.fonts?.ready.then(fit);
    return () => watch.disconnect();
  }, []);
  return html`<textarea ref=${ref} rows=${rows} value=${value} onInput=${(e) => onInput(e.currentTarget.value)} ...${rest}></textarea>`;
}

/** Text the writer changes in place, saved when they leave it. */
export function Inline({ value, onSave, area = false, placeholder = "", label, class: cls, keep = false }) {
  const [draft, setDraft] = useState(value);
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setDraft(value);
    }
  }, [value]);
  const save = () => {
    const v = area ? draft.trim() : draft.replace(/\s+/g, " ").trim();
    if (!v && keep) return setDraft(value);
    if (v !== value) {
      last.current = v;
      onSave(v);
    }
  };
  const keys = (e) => {
    if (e.key === "Enter" && !area) {
      e.preventDefault();
      e.currentTarget.blur();
    }
    if (e.key === "Escape") {
      e.stopPropagation();
      setDraft(value);
      setTimeout(() => e.target.blur());
    }
  };
  return html`<${Grow} class=${cx("inline", cls)} value=${draft} onInput=${setDraft} onBlur=${save} onKeyDown=${keys} placeholder=${placeholder} aria-label=${label} />`;
}

/** A heading that opens and closes what's under it. */
export function Fold({ title, count, open: start = false, children, id }) {
  const [open, setOpen] = useState(start);
  return html`
    <section class=${cx("fold", open && "open")}>
      <h3><button type="button" aria-expanded=${open ? "true" : "false"} aria-controls=${id} onClick=${() => setOpen(!open)}><${Icon} name="down" size=${18} /><span>${title}</span>${count !== undefined && html`<span class="count">${count}</span>`}</button></h3>
      ${open && html`<div id=${id} class="fold-body">${children}</div>`}
    </section>
  `;
}

/** A small menu that hangs from a button. */
export function Menu({ label, icon = "more", text, items, align = "right", class: cls }) {
  const [open, setOpen] = useState(false);
  const box = useRef();
  useEffect(() => {
    if (!open) return;
    const away = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !box.current?.contains(e.target)) {
        if (e.type === "keydown") {
          e.stopPropagation();
          box.current?.querySelector("button")?.focus();
        }
        setOpen(false);
      }
    };
    addEventListener("pointerdown", away, true);
    addEventListener("keydown", away, true);
    box.current?.querySelector(".menu-list button")?.focus();
    return () => {
      removeEventListener("pointerdown", away, true);
      removeEventListener("keydown", away, true);
    };
  }, [open]);
  const pick = (i) => {
    // The item goes with the menu, so the keyboard goes back to what opened it.
    box.current?.querySelector("button")?.focus({ preventScroll: true });
    setOpen(false);
    i.act();
  };
  const walk = (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const all = [...box.current.querySelectorAll(".menu-list button")];
    all[(all.indexOf(document.activeElement) + by + all.length) % all.length]?.focus();
  };
  return html`
    <div class=${cx("menu", cls)} ref=${box}>
      <button type="button" class=${text ? "menu-open" : "icon-button"} aria-haspopup="true" aria-expanded=${open ? "true" : "false"} aria-label=${label} title=${text ? undefined : label} onClick=${() => setOpen(!open)}>
        ${text ? html`<span>${text}</span><${Icon} name="down" size=${18} />` : html`<${Icon} name=${icon} />`}
      </button>
      ${open && html`
        <ul class=${`menu-list from-${align}`} onKeyDown=${walk}>
          ${items.filter(Boolean).map((i) => i.line ? html`<li class="menu-line" key=${i.line} role="separator"></li>` : html`
            <li key=${i.label}><button type="button" class=${cx(i.on && "on", i.grave && "grave")} onClick=${() => pick(i)}>${i.label}${i.note && html`<small>${i.note}</small>`}</button></li>
          `)}
        </ul>
      `}
    </div>
  `;
}

/** A button that asks once more before it does something that can't be undone. */
export function Sure({ children, ask, onSure, class: cls = "quiet" }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 5000);
    return () => clearTimeout(t);
  }, [asking]);
  return html`<button type="button" class=${cx(cls, asking && "asking")} onClick=${() => (asking ? onSure() : setAsking(true))} onBlur=${() => setAsking(false)}>${asking ? ask : children}</button>`;
}

const DAY = 86400000;
export function ago(at) {
  const d = Date.now() - at;
  if (d < 60000) return "just now";
  if (d < 3600000) return `${Math.round(d / 60000)} min ago`;
  const time = new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const midnight = new Date().setHours(0, 0, 0, 0);
  if (at >= midnight) return `today at ${time}`;
  if (at >= midnight - DAY) return `yesterday at ${time}`;
  return `${new Date(at).toLocaleDateString([], { month: "short", day: "numeric", ...(d > 300 * DAY ? { year: "numeric" } : {}) })} at ${time}`;
}

/** Bold and italics as they'll look. A mark whose other half is elsewhere stays in view. */
function rich(s) {
  const out = [];
  let at = 0;
  for (const m of s.matchAll(/\*\*(?=[^\s*])([^*\n]*[^\s*])\*\*|\*(?=[^\s*])([^*\n]*[^\s*])\*/g)) {
    out.push(s.slice(at, m.index), m[1] ? html`<strong>${m[1]}</strong>` : html`<em>${m[2]}</em>`);
    at = m.index + m[0].length;
  }
  return at ? [...out, s.slice(at)] : s;
}
const shown = (s) => rich(s.replace(/\n/g, "\u200b\n"));
const soloBreak = (s) => /^\n+$/.test(s);

/**
 * What a change does, marked up on the text: taken-out words struck, new
 * words underlined. Tapping one leaves it out, or puts it back.
 */
export function Redline({ before, after, skip, onSkip, view = "marked", script = false }) {
  const pieces = useMemo(() => diff(before, after), [before, after]);
  const cls = cx("paper", script && "paper-script");
  if (view === "before") return html`<div class=${cls}>${before ? rich(before) : html`<i>Nothing was here.</i>`}</div>`;
  if (view === "new") return html`<div class=${cls}>${rich(pieces.map((p) => p.same ?? (skip?.has(p.id) ? p.old : p.new)).join("").replace(/^\n+|\n+$/g, ""))}</div>`;
  return html`
    <div class=${cls}>
      ${pieces.map((p) => {
        if (p.same !== undefined) return rich(p.same);
        const off = skip?.has(p.id);
        const body = html`
          ${p.old && html`<del>${soloBreak(p.old) ? "¶" : shown(p.old)}</del>`}${p.new && html`<ins>${soloBreak(p.new) ? "¶" : ""}${shown(p.new)}</ins>`}
        `;
        if (!onSkip) return html`<span class="change" key=${p.id}>${body}</span>`;
        const words = `${p.old.trim() ? `Take out “${short(p.old, 60)}”. ` : ""}${p.new.trim() ? `Put in “${short(p.new, 60)}”. ` : ""}`;
        const flip = () => onSkip(p.id);
        return html`<span class=${cx("change", off && "off")} key=${p.id} role="checkbox" tabindex="0" aria-checked=${off ? "false" : "true"} aria-label=${words} onClick=${flip} onKeyDown=${(e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), flip())}>${body}</span>`;
      })}
    </div>
  `;
}

/** "3 of 4 sentences kept word for word", or "" when there's nothing to keep. */
export function keptLine(before, after) {
  const { kept, total } = keptSentences(before, after);
  if (total < 2) return "";
  if (kept === total) return after.trim().length > before.trim().length ? `All ${total} sentences are still there, word for word.` : "";
  return `${kept} of ${total} sentences kept word for word.`;
}

/** Copy something, and say so in the button for a moment. */
export function Copy({ children, text, class: cls = "quiet", done = "Copied" }) {
  const [state, setState] = useState("");
  const copy = async () => {
    try {
      const value = typeof text === "function" ? text() : text;
      if (value && typeof value === "object") {
        await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([value.html], { type: "text/html" }), "text/plain": new Blob([value.text], { type: "text/plain" }) })]);
      } else await navigator.clipboard.writeText(value);
      setState(done);
    } catch {
      setState("Couldn’t copy");
    }
    setTimeout(() => setState(""), 1800);
  };
  return html`<button type="button" class=${cls} onClick=${copy} aria-live="polite">${state || children}</button>`;
}

/** Three dots that say something is still going on. */
export const Working = ({ children }) => html`<p class="working" role="status"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span>${children}</span></p>`;
