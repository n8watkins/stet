// Storyboards. Looks and style live in one place each, and the prompts are
// put together by code, so changing what happens in a shot can't change who
// is in it.

import { hash } from "./text.js";

const stop = (s) => (s && !/[.!?…]["”’')\]]*$/.test(s.trim()) ? `${s.trim()}.` : (s ?? "").trim());
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");

/** The entry a shot means by a name, by any of its names. */
export function entryFor(name, entries) {
  const n = name.trim().toLowerCase();
  return entries.find((e) => [e.name, ...(e.also ?? [])].some((x) => x?.trim().toLowerCase() === n)) ?? null;
}

const looks = (shot, entries) => {
  const out = [];
  for (const name of [...(shot.who ?? []), shot.where].filter(Boolean)) {
    const e = entryFor(name, entries);
    if (e?.look?.trim() && !out.some((x) => x.id === e.id)) out.push(e);
  }
  return out;
};

/** The still frame a shot opens on. */
export function imagePrompt(shot, { entries = [], style = "" }) {
  const known = looks(shot, entries);
  return [
    stop([cap([shot.size, "shot"].filter(Boolean).join(" ").replace(/^(wide|full|medium|close|detail) shot$/i, (m, s) => (s.toLowerCase() === "close" ? "close-up" : m))), shot.angle].filter(Boolean).join(", ")),
    stop(shot.picture),
    ...known.map((e) => stop(`${e.name}: ${e.look.trim()}`)),
    shot.where && !entryFor(shot.where, known) ? stop(`Setting: ${shot.where}`) : "",
    shot.light ? stop(cap(shot.light)) : "",
    stop(style),
  ].filter(Boolean).join(" ");
}

/** What moves. The start frame already shows how everything looks. */
export function videoPrompt(shot) {
  const still = !shot.camera || /^(?:still|static|none|locked)/i.test(shot.camera);
  return [
    stop(cap(shot.action)),
    still ? "The camera stays still." : stop(`Camera: ${shot.camera}`),
    shot.line ? stop(`Spoken: ${shot.line}`) : "",
    shot.sound ? stop(`Sound: ${shot.sound}`) : "",
  ].filter(Boolean).join(" ");
}

/** A fingerprint of everything a shot's picture depends on besides itself. */
export function lookKey(shot, { entries = [], style = "" }) {
  return hash(looks(shot, entries).map((e) => `${e.id}:${e.look.trim()}`).join("|") + "#" + style.trim());
}

/** Why a shot may be out of date, or "". */
export function outdated(shot, { entries, style, sceneHash }) {
  if (shot.sceneHash && sceneHash !== undefined && shot.sceneHash !== sceneHash) return sceneHash ? "The scene has changed since this was drawn up." : "The scene it came from is gone.";
  if (shot.lookKey && shot.lookKey !== lookKey(shot, { entries, style })) return "A look or the style has changed since this was drawn up.";
  return "";
}

export function runTime(shots) {
  const total = shots.reduce((n, s) => n + (Number(s.seconds) || 0), 0);
  const m = Math.floor(total / 60);
  return m ? `${m} min ${String(total % 60).padStart(2, "0")} s` : `${total} s`;
}

const cell = (v) => {
  const s = String(v ?? "");
  // A leading = + - or @ would run as a formula when the sheet is opened.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function shotsCsv(shots, look) {
  const head = ["Shot", "Seconds", "Who", "Where", "Size", "Angle", "Action", "Camera", "Dialogue", "Sound", "Image prompt", "Video prompt"];
  const rows = shots.map((s, i) => [i + 1, s.seconds, (s.who ?? []).join("; "), s.where, s.size, s.angle, s.action, s.camera, s.line, s.sound, imagePrompt(s, look), videoPrompt(s)]);
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}

export function shotsText(shots, look, title = "") {
  return (
    (title ? `${title}, ${shots.length} shots, ${runTime(shots)}\n\n` : "") +
    shots.map((s, i) => `Shot ${i + 1}, ${s.seconds} s\nImage: ${imagePrompt(s, look)}\nVideo: ${videoPrompt(s)}`).join("\n\n")
  );
}
