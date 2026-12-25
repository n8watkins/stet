// The manuscript: a plain-text editor that shows Markdown and Fountain the
// way they read. How it looks never changes what is saved.

import { Annotation, Compartment, EditorSelection, EditorState, StateEffect, StateField, Transaction } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, placeholder, showTooltip } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, invertedEffects, isolateHistory } from "@codemirror/commands";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { readScript } from "../engine/fountain.js";
import { smallestChange } from "../engine/splice.js";
import { fences } from "../engine/text.js";
import { cleanImport } from "../engine/markdown.js";
import { htmlToText } from "./paste.js";

const HEAD = /^ {0,3}(#{1,6})[ \t]+/;
const QUOTE = /^ {0,3}>[ \t]?/;
const ITEM = /^( *)([-*+•]|\d{1,3}[.)])([ \t]+)/;
const BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|#)[ \t]*$/;
const LINK = /!?\[([^\]\n]*)\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+"[^"]*")?\)/y;

class Sign extends WidgetType {
  constructor(text, cls, data = {}) {
    super();
    Object.assign(this, { text, cls, data });
  }
  eq(o) {
    return o.text === this.text && o.cls === this.cls && JSON.stringify(o.data) === JSON.stringify(this.data);
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.cls;
    el.textContent = this.text;
    for (const [name, value] of Object.entries(this.data)) el.setAttribute(name, value);
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

// ---- how the text looks ----------------------------------------------------

/** Emphasis, code and links in one line, as { from, to, open, close, cls }. */
function spansIn(s, script) {
  const out = [];
  const scan = (from, to) => {
    for (let i = from; i < to; ) {
      const c = s[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === "`") {
        const end = s.indexOf("`", i + 1);
        if (end > i + 1 && end < to) {
          out.push({ from: i, to: end + 1, open: 1, close: 1, cls: "cm-code" });
          i = end + 1;
          continue;
        }
      }
      if (c === "[" || (c === "!" && s[i + 1] === "[")) {
        LINK.lastIndex = i;
        const m = LINK.exec(s);
        if (m && LINK.lastIndex <= to) {
          const open = c === "!" ? 2 : 1;
          out.push({ from: i, to: LINK.lastIndex, open, close: m[0].length - open - m[1].length, cls: "cm-a" });
          scan(i + open, i + open + m[1].length);
          i += m[0].length;
          continue;
        }
      }
      if (c === "*" || c === "_") {
        let n = 1;
        while (n < 3 && s[i + n] === c) n++;
        const end = closing(s, c, n, i + n, to);
        if (end > 0 && !(c === "_" && /[\p{L}\p{N}]/u.test(s[i - 1] ?? " "))) {
          out.push({ from: i, to: end + n, open: n, close: n, cls: script && c === "_" ? "cm-under" : n === 1 ? "cm-em" : n === 2 ? "cm-strong" : "cm-strong cm-em" });
          scan(i + n, end);
          i = end + n;
          continue;
        }
        i += n;
        continue;
      }
      i++;
    }
  };
  scan(0, s.length);
  return out;
}

function remember(view) {
  const { from, to } = view.state.selection.main;
  copied = view.state.sliceDoc(from, to);
  return false;
}

function closing(s, c, n, from, to) {
  if (from >= to || /\s/.test(s[from])) return -1;
  for (let i = from + 1; i + n <= to; i++) {
    if (s[i] !== c || s[i - 1] === c || /\s/.test(s[i - 1])) continue;
    let run = 1;
    while (s[i + run] === c) run++;
    if (run >= n && (run === n || n < 3) && !(c === "_" && /[\p{L}\p{N}]/u.test(s[i + run] ?? " "))) return i + (run - n);
    i += run - 1;
  }
  return -1;
}

const hidden = Decoration.replace({});
const sign = Decoration.mark({ class: "cm-sign" });
const line = (cls) => Decoration.line({ class: cls });
const isBlank = (doc, n) => n < 1 || n > doc.lines || !doc.line(n).text.trim();

/** A blank line that only parts two paragraphs, not an empty paragraph of its own. */
const isGap = (doc, l) => !l.text.trim() && l.number < doc.lines && (!isBlank(doc, l.number - 1) || !isBlank(doc, l.number + 1));

/** Where the blocks of code are, worked out once for each state of the text. */
const codeOf = new WeakMap();
function codeIn(doc) {
  if (!codeOf.has(doc)) codeOf.set(doc, fences(doc.toString()));
  return codeOf.get(doc);
}

/** What was last copied from the page, so that pasting it back changes nothing. */
let copied = "";

function drawLooks(view, script) {
  const { doc, selection } = view.state;
  const out = [];
  const touched = (from, to) => view.hasFocus && selection.ranges.some((r) => r.from <= to && r.to >= from);
  const types = script ? typesOf(doc) : null;
  const code = script ? [] : codeIn(doc);
  const spans = (l, base) => {
    for (const s of spansIn(l.text.slice(base), script)) {
      const from = l.from + base + s.from;
      const to = l.from + base + s.to;
      const show = touched(from, to);
      const mark = show ? sign : hidden;
      out.push(mark.range(from, from + s.open), mark.range(to - s.close, to));
      if (to - s.close > from + s.open) out.push(Decoration.mark({ class: s.cls }).range(from + s.open, to - s.close));
    }
  };
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const l = doc.lineAt(pos);
      pos = l.to + 1;
      if (script) {
        const type = types[l.number - 1]?.type ?? "action";
        out.push(line(`cm-s cm-s-${type}`).range(l.from));
        if (l.length) spans(l, 0);
        continue;
      }
      if (code.some((c) => l.from >= c.from && l.to <= c.to)) {
        out.push(line("cm-block").range(l.from));
        continue;
      }
      if (!l.text.trim()) {
        if (isGap(doc, l)) out.push(line("cm-gap").range(l.from));
        continue;
      }
      const here = touched(l.from, l.to);
      const head = HEAD.exec(l.text);
      const quote = !head && QUOTE.exec(l.text);
      const item = !head && !quote && !BREAK.test(l.text) && ITEM.exec(l.text);
      if (head) {
        out.push(line(`cm-h cm-h${Math.min(head[1].length, 4)}`).range(l.from));
        out.push((here ? sign : hidden).range(l.from, l.from + head[0].length));
        spans(l, head[0].length);
      } else if (BREAK.test(l.text)) {
        out.push(line("cm-break").range(l.from));
        if (!here) out.push(Decoration.replace({ widget: new Sign("*  *  *", "cm-stars") }).range(l.from, l.to));
      } else if (quote) {
        out.push(line("cm-quote").range(l.from));
        out.push((here ? sign : hidden).range(l.from, l.from + quote[0].length));
        spans(l, quote[0].length);
      } else if (item) {
        const end = l.from + item[0].length;
        out.push(Decoration.line({ class: "cm-item", attributes: { style: `--in:${Math.floor(item[1].length / 2)}` } }).range(l.from));
        if (/\d/.test(item[2])) out.push(Decoration.mark({ class: "cm-num" }).range(l.from + item[1].length, end));
        else if (!touched(l.from, end - 1)) out.push(Decoration.replace({ widget: new Sign("•", "cm-bullet") }).range(l.from, end));
        spans(l, item[0].length);
      } else spans(l, 0);
    }
  }
  return Decoration.set(out, true);
}

const scripts = new WeakMap();
function typesOf(doc) {
  let t = scripts.get(doc);
  if (!t) scripts.set(doc, (t = readScript(doc.toString())));
  return t;
}

const looks = (script) =>
  ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = drawLooks(view, script);
      }
      update(u) {
        if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged) this.decorations = drawLooks(u.view, script);
      }
    },
    { decorations: (p) => p.decorations },
  );

// ---- typing ------------------------------------------------------------------

/** Where a single line break was asked for, so typing there isn't pushed apart. */
const setSoft = StateEffect.define();
const soft = StateField.define({
  create: () => null,
  update(at, tr) {
    for (const e of tr.effects) if (e.is(setSoft)) return e.value;
    if (at === null) return null;
    const now = tr.changes.mapPos(at, 1);
    return tr.state.doc.lineAt(now).number === tr.state.doc.lineAt(tr.state.selection.main.head).number ? now : null;
  },
});

const alone = (state) => state.selection.ranges.length === 1 && !state.readOnly;

function put(view, from, to, insert, cursor = from + insert.length, more = {}) {
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: cursor }, scrollIntoView: true, userEvent: "input.type", ...more });
  return true;
}

function enter(view) {
  const { state } = view;
  if (!alone(state)) return false;
  const { from, to } = state.selection.main;
  const l = state.doc.lineAt(from);
  const item = from === to && ITEM.exec(l.text);
  if (item && from >= l.from + item[0].length) {
    if (!l.text.slice(item[0].length).trim()) {
      const lead = isBlank(state.doc, l.number - 1) ? "" : "\n";
      return put(view, l.from, l.to, lead);
    }
    const n = /^\d+/.exec(item[2]);
    const next = n ? item[2].replace(/^\d+/, String(+n[0] + 1)) : item[2];
    return put(view, from, to, `\n${item[1]}${next}${item[3]}`);
  }
  if (!l.text.trim()) return put(view, from, to, "\n");
  // The spaces on either side of the cursor belong to neither paragraph.
  let a = from;
  let b = to;
  while (a > l.from && /[ \t]/.test(state.sliceDoc(a - 1, a))) a--;
  while (b < state.doc.length && /[ \t]/.test(state.sliceDoc(b, b + 1))) b++;
  if (a === l.from) a = from;
  return put(view, a, b, "\n\n");
}

function softEnter(view) {
  const { state } = view;
  if (!alone(state)) return false;
  const { from, to } = state.selection.main;
  const quote = QUOTE.exec(state.doc.lineAt(from).text);
  const insert = quote ? `\n${quote[0]}` : "\n";
  return put(view, from, to, insert, from + insert.length, { effects: setSoft.of(from + insert.length) });
}

function backspace(view) {
  const { state } = view;
  const { from, empty } = state.selection.main;
  if (!alone(state) || !empty) return false;
  const l = state.doc.lineAt(from);
  const lead = (HEAD.exec(l.text) ?? QUOTE.exec(l.text) ?? ITEM.exec(l.text))?.[0];
  const erase = (a, b) => {
    view.dispatch({ changes: { from: a, to: b }, scrollIntoView: true, userEvent: "delete.backward" });
    return true;
  };
  if (lead && from === l.from + lead.length) return erase(l.from, from);
  if (from !== l.from || l.number === 1 || !l.text.trim() || state.doc.line(l.number - 1).text.trim()) return false;
  let n = l.number - 1;
  while (n > 1 && !state.doc.line(n).text.trim()) n--;
  return erase(state.doc.line(n).to, from);
}

function remove(view) {
  const { state } = view;
  const { from, empty } = state.selection.main;
  if (!alone(state) || !empty) return false;
  const l = state.doc.lineAt(from);
  if (from !== l.to || !l.text.trim() || l.number >= state.doc.lines || state.doc.line(l.number + 1).text.trim()) return false;
  let n = l.number + 1;
  while (n < state.doc.lines && !state.doc.line(n).text.trim()) n++;
  view.dispatch({ changes: { from, to: state.doc.line(n).from }, scrollIntoView: true, userEvent: "delete.forward" });
  return true;
}

/** Arrow keys step over the gap between two paragraphs, as they would on a page. */
function stepOver(move) {
  return (view) => {
    const { state } = view;
    const r = state.selection.main;
    if (!alone(state) || !r.empty) return false;
    const next = move(view, r);
    if (next.head === r.head || !isGap(state.doc, state.doc.lineAt(next.head))) return false;
    const again = move(view, next);
    if (again.head === next.head) return false;
    view.dispatch({ selection: EditorSelection.create([again]), scrollIntoView: true, userEvent: "select" });
    return true;
  };
}
const vertical = (forward) => stepOver((view, r) => view.moveVertically(r, forward));
const sideways = (forward) => stepOver((view, r) => view.moveByChar(r, forward));

/** Put marks around the selection, or take them off again. */
function wrap(mark) {
  return (view) => {
    const { state } = view;
    if (state.readOnly) return false;
    view.dispatch(
      state.changeByRange((r) => {
        const n = mark.length;
        const has = state.sliceDoc(r.from - n, r.from) === mark && state.sliceDoc(r.to, r.to + n) === mark;
        const changes = has ? [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }] : [{ from: r.from, insert: mark }, { from: r.to, insert: mark }];
        const by = has ? -n : n;
        return { changes, range: EditorSelection.range(r.anchor + by, r.head + by) };
      }),
      { userEvent: "input", scrollIntoView: true },
    );
    return true;
  };
}

/** Whether the cursor is in the gap between two paragraphs, where new words need room of their own. */
function inGap(state) {
  const { from, empty } = state.selection.main;
  if (!empty || state.field(soft) !== null) return false;
  const l = state.doc.lineAt(from);
  return !l.text && !isBlank(state.doc, l.number - 1) && !isBlank(state.doc, l.number + 1);
}

const roomToType = [
  soft,
  EditorView.inputHandler.of((view, from, to, text) => {
    if (view.composing || from !== to || !alone(view.state) || !inGap(view.state) || text.includes("\n")) return false;
    return put(view, from, to, `\n${text}\n`, from + 1 + text.length);
  }),
  EditorView.domEventHandlers({
    compositionstart(_, view) {
      view.stetGap = alone(view.state) && inGap(view.state);
    },
    compositionend(_, view) {
      if (!view.stetGap) return;
      view.stetGap = false;
      setTimeout(() => {
        const l = view.state.doc.lineAt(view.state.selection.main.head);
        if (!l.text.trim()) return;
        view.dispatch({ changes: [{ from: l.from, insert: "\n" }, { from: l.to, insert: "\n" }], userEvent: "input.type" });
      });
    },
  }),
];

const prose = [
  looks(false),
  roomToType,
  keymap.of([
    { key: "Enter", run: enter, shift: softEnter },
    { key: "Backspace", run: backspace },
    { key: "Delete", run: remove },
    { key: "ArrowUp", run: vertical(false) },
    { key: "ArrowDown", run: vertical(true) },
    { key: "ArrowLeft", run: sideways(false) },
    { key: "ArrowRight", run: sideways(true) },
    { key: "Mod-b", run: wrap("**") },
    { key: "Mod-i", run: wrap("*") },
  ]),
];
const script = [looks(true), keymap.of([{ key: "Mod-b", run: wrap("**") }, { key: "Mod-i", run: wrap("*") }, { key: "Mod-u", run: wrap("_") }])];
const kindParts = (kind) => (kind === "script" ? script : prose);

// ---- marks laid over the text --------------------------------------------------

const layMarks = StateEffect.define();
const layDots = StateEffect.define();
const field = (effect) =>
  StateField.define({
    create: () => Decoration.none,
    update(set, tr) {
      let next = set.map(tr.changes);
      for (const e of tr.effects) if (e.is(effect)) next = build(tr.state, e.value);
      return next;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
function build(state, list) {
  const end = state.doc.length;
  const out = [];
  for (const m of list) {
    const from = Math.max(0, Math.min(m.from, end));
    const to = Math.max(from, Math.min(m.to, end));
    if (from < to) out.push(Decoration.mark({ class: m.cls, attributes: m.data ?? {} }).range(from, to));
    else if (m.spot) out.push(Decoration.widget({ widget: new Sign("", `mk-spot ${m.cls}`, m.data), side: 1 }).range(from));
  }
  return Decoration.set(out, true);
}
const marksField = field(layMarks);
const dotsField = field(layDots);

/** Marks a transaction as stet's own, so it isn't treated as typing. */
const ours = Annotation.define();
/** Notes in the undo history that a proposal went in, or came back out. */
const settles = StateEffect.define();
const settlesUndo = invertedEffects.of((tr) => tr.effects.filter((e) => e.is(settles)).map((e) => settles.of({ id: e.value.id, on: !e.value.on })));

/**
 * `on` holds the calls out: text(docId, text, changes), select({from,to}, byHand),
 * settled(id, on), locked(lock), tap({edit, finding}), and menu() for the
 * buttons beside a selection. `locksOf(docId)` gives the locked lines.
 */
export function makeEditor({ on, locksOf }) {
  const kindBox = new Compartment();
  const states = new Map();
  let docId = null;
  let kind = null;
  let dotsTimer;
  let pointerDown = false;
  let picking = false;
  const fine = () => matchMedia("(pointer: fine)").matches;

  // A few buttons beside the selection, once it has stopped moving.
  const setMenu = StateEffect.define();
  const menu = StateField.define({
    create: () => null,
    update(tip, tr) {
      for (const e of tr.effects) if (e.is(setMenu)) return e.value;
      if (tr.docChanged || (tr.selection && tr.state.selection.main.empty)) return null;
      return tip;
    },
    provide: (f) => showTooltip.from(f),
  });
  let menuTimer;
  function offerMenu(v) {
    clearTimeout(menuTimer);
    const { main } = v.state.selection;
    if (main.empty || !fine()) return;
    menuTimer = setTimeout(() => {
      const r = v.state.selection.main;
      if (pointerDown || r.empty || !v.hasFocus || !v.state.sliceDoc(r.from, r.to).trim()) return;
      v.dispatch({ effects: setMenu.of({ pos: r.from, above: true, arrow: false, create: () => ({ dom: on.menu({ from: r.from, to: r.to }), offset: { x: 0, y: 6 } }) }) });
    }, 160);
  }

  const parts = [
    history(),
    settlesUndo,
    EditorView.lineWrapping,
    EditorState.phrases.of({ Find: "Find", next: "Next", previous: "Previous", "match case": "Match case", regexp: "Pattern", "by word": "Whole words", close: "Close" }),
    search({ top: true }),
    marksField,
    dotsField,
    menu,
    placeholder("Start writing, or paste something in."),
    EditorView.contentAttributes.of(() => ({ spellcheck: "true", autocorrect: "on", autocapitalize: "sentences", "aria-label": "Text", ...(picking && { inputmode: "none" }) })),
    EditorView.domEventHandlers({
      pointerdown() {
        pointerDown = true;
        addEventListener("pointerup", () => ((pointerDown = false), offerMenu(view)), { once: true });
      },
      click(event) {
        const el = event.target.closest?.("[data-edit],[data-finding]");
        if (el && view.state.selection.main.empty) on.tap(el.dataset);
      },
      copy: (_, v) => remember(v),
      cut: (_, v) => remember(v),
      paste(event, v) {
        const html = event.clipboardData?.getData("text/html");
        const plain = event.clipboardData?.getData("text/plain") ?? "";
        if (kind === "script") return false;
        const ours = copied && plain.replace(/\r\n/g, "\n") === copied;
        const rich = html && !ours ? htmlToText(html) : "";
        if (!rich && !plain.includes("\n")) return false;
        const text = ours ? copied : cleanImport(rich || plain, kind);
        if (!text) return false;
        event.preventDefault();
        const gap = inGap(v.state);
        const insert = gap ? `\n${text}\n` : text;
        const { from, to } = v.state.selection.main;
        put(v, from, to, insert, from + insert.length - (gap ? 1 : 0), { userEvent: "input.paste" });
        return true;
      },
    }),
    keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) {
        const changes = [];
        u.changes.iterChanges((from, to, _a, _b, insert) => changes.push({ from, to, insert: insert.toString() }));
        if (!u.transactions.some((t) => t.annotation(Transaction.remote))) on.text(docId, u.state.doc.toString(), changes);
      }
      for (const t of u.transactions) {
        if (!t.isUserEvent("undo") && !t.isUserEvent("redo")) continue;
        for (const e of t.effects) if (e.is(settles)) queueMicrotask(() => on.settled(e.value.id, e.value.on));
      }
      if (u.selectionSet || u.docChanged || u.focusChanged) {
        const { from, to } = u.state.selection.main;
        on.select({ from, to }, u.transactions.some((t) => t.isUserEvent("select")) && (from < to || picking));
        if (u.selectionSet) offerMenu(u.view);
      }
    }),
  ];

  const create = (doc) => EditorState.create({ doc: doc.text, extensions: [kindBox.of(kindParts(doc.kind)), parts] });

  /** The locked line a step would change, if there is one. */
  function lockedBy(tr) {
    const locks = tr.docChanged && !tr.annotation(ours) ? locksOf(docId) : [];
    let hit = null;
    if (locks.length) {
      tr.changes.iterChangedRanges((a, b) => {
        hit ??= locks.find((k) => (a === b ? k.from < a && a < k.to : a < k.to && b > k.from)) ?? null;
      });
    }
    return hit;
  }

  const view = new EditorView({
    state: EditorState.create({ doc: "" }),
    // Nothing typed, pasted, dragged or undone gets into a locked line. The whole
    // step is refused, so the next key doesn't land beside it either.
    dispatchTransactions(steps, v) {
      const hit = steps.map(lockedBy).find(Boolean);
      if (hit) queueMicrotask(() => on.locked(hit));
      else v.update(steps);
    },
  });
  const scroller = () => view.dom.closest("[data-scroll]");

  return {
    view,
    get docId() {
      return docId;
    },
    get kind() {
      return kind;
    },
    mount: (parent) => parent.appendChild(view.dom),

    /** Show a document. Each keeps its own undo history and place for as long as the page is open. */
    open(doc) {
      if (docId && docId !== doc.id) states.set(docId, { state: view.state, kind, top: scroller()?.scrollTop ?? 0 });
      const was = docId === doc.id && kind ? { state: view.state, kind, top: scroller()?.scrollTop ?? 0 } : states.get(doc.id);
      let state = was?.kind === doc.kind ? was.state : null;
      if (!state) state = create(doc);
      else if (state.doc.toString() !== doc.text) {
        state = state.update({ changes: smallestChange(state.doc.toString(), doc.text), annotations: Transaction.addToHistory.of(false), filter: false }).state;
      }
      docId = doc.id;
      kind = doc.kind;
      view.setState(state);
      const top = was?.top ?? 0;
      requestAnimationFrame(() => scroller()?.scrollTo(0, top));
    },
    close(id) {
      states.delete(id);
      if (docId === id) docId = null;
    },

    /** Put stet's own change in, as one step the writer can undo. */
    apply(changes, settled) {
      view.dispatch({
        changes,
        annotations: [ours.of(true), isolateHistory.of("full"), Transaction.userEvent.of("input.stet")],
        effects: settled ? settles.of({ id: settled, on: true }) : [],
        filter: false,
      });
    },
    /** Text that came from another window. */
    foreign(changes) {
      view.dispatch({ changes, annotations: [ours.of(true), Transaction.remote.of(true), Transaction.addToHistory.of(false)], filter: false });
    },

    /** While picking, a tap on a phone chooses a paragraph and brings up no keyboard. */
    pick(on) {
      if (on === picking) return;
      picking = on;
      view.dispatch({});
    },

    marks: (list) => view.dispatch({ effects: layMarks.of(list) }),
    /** Dots under everything that was left alone, for a moment. */
    dots(ranges, ms) {
      clearTimeout(dotsTimer);
      view.dispatch({ effects: layDots.of(ranges.filter((r) => r.to > r.from).map((r) => ({ ...r, cls: "mk-stand" }))) });
      dotsTimer = setTimeout(() => view.dispatch({ effects: layDots.of([]) }), ms);
    },
    reveal(from, to = from, { select = false, y = "center" } = {}) {
      const end = view.state.doc.length;
      const range = EditorSelection.range(Math.min(from, end), Math.min(to, end));
      view.dispatch({ effects: EditorView.scrollIntoView(range, { y, yMargin: 40 }), ...(select ? { selection: range } : {}) });
    },
    selection: () => view.state.selection.main,
    collapse: () => view.dispatch({ selection: { anchor: view.state.selection.main.to } }),
    hideMenu: () => view.dispatch({ effects: setMenu.of(null) }),
    focus: () => view.focus(),
    /** Put the cursor at the end, for a tap on the empty page below the text. */
    end() {
      view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
      view.focus();
    },
    find: () => openSearchPanel(view),
  };
}
