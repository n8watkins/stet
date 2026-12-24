// The only file that knows it is running inside Claude. Each service arrives
// on its own, late or never, and the rest of the app works without it.

import { bytes } from "../engine/text.js";

const use = async (name) => {
  try {
    return (await window.claude?.use?.(name)) ?? null;
  } catch {
    return null;
  }
};

export const services = {
  db: async () => wrapDb(await use("db")),
  ai: async () => wrapAi(await use("sample")),
  mic: () => use("dictation"),
  files: async () => wrapFiles(await use("downloads")),
  pictures: () => use("assets"),
};

function wrapDb(db) {
  if (!db) return null;
  const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const query = (name, field, value) => (field ? db.collection(name).where(field, "==", value) : db.collection(name));
  return {
    kind: "claude",
    watch: (name, next, fail, field, value) => query(name, field, value).onSnapshot((s) => next(rows(s), { fresh: !s.metadata.fromCache }), fail),
    get: async (path) => {
      const snap = await db.doc(path).get();
      const body = snap.data();
      return body ? { id: snap.id, ...body } : null;
    },
    set: (path, body) => db.doc(path).set(body),
    update: (path, patch) => db.doc(path).update(patch),
    remove: (path) => db.doc(path).delete(),
    list: async (name, field, value) => rows(await query(name, field, value).get()),
  };
}

function wrapAi(sample) {
  if (!sample) return null;
  let limits;
  const look = () => (limits ??= sample.limits().catch(() => ({})));
  return {
    /** Ask once. Resolves with the reply, or rejects with { code, message }. */
    async ask(prompt, { signal, onText, strong = false } = {}) {
      const { maxPromptBytes = 262144, modelTiers } = await look();
      if (bytes(prompt) > maxPromptBytes) throw { code: "prompt_too_large", message: "" };
      // Every request is one the writer made just now, so an answer from a minute ago won't do.
      const opts = { signal, cache: false };
      if (onText) opts.onText = ({ text }) => onText(text);
      if (strong) opts.modelTier = "complex";
      else if (modelTiers?.includes("inherit")) opts.modelTier = "inherit";
      const { text, truncated } = await sample(prompt, opts);
      if (truncated) throw { code: "cut_short", message: "" };
      return text;
    },
  };
}

function wrapFiles(downloads) {
  if (!downloads) return null;
  return { save: (name, data) => downloads.save({ filename: name, data }) };
}

/** What went wrong with a request, and what to do about it. */
export function explain(error) {
  switch (error?.code) {
    case "rate_limited":
      return error.reason === "usage_limit" ? "You’ve reached your Claude usage limit. Nothing was lost. Send it again once your limit resets." : "Claude is taking too many requests from this page right now. Wait a minute, then carry on.";
    case "not_granted":
    case "sampling_disabled":
    case "not_declared":
    case "capability_disabled":
    case "capability_removed":
      return "Claude isn’t allowed to answer from this page. Reload it and choose Allow when it asks. Writing, notes and rules still work.";
    case "session_expired":
      return "You’ve been signed out of Claude. Sign in again, then send this once more.";
    case "refused":
      return "Claude wouldn’t answer this one. Try putting it another way.";
    case "prompt_too_large":
      return "That’s more text than Claude can take in one request. Pick a smaller part.";
    case "cut_short":
      return "The answer was cut off before the end, so it wasn’t used. Ask about a smaller part.";
    case "empty_completion":
      return "Claude sent nothing back. Try asking for less at once.";
    case "unreadable":
      return "The answer came back in a form that couldn’t be used safely, so nothing was changed. Try again.";
    case "too_much":
      return "That’s too long for one change. Pick a smaller part.";
    case "moved":
      return "This passage has changed since you asked, so there’s nowhere to put the answer.";
    default:
      return "The connection to Claude failed. Nothing was changed. Try again.";
  }
}

/** Errors that mean Claude can't be used for the rest of this visit. */
export const isOff = (error) => ["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"].includes(error?.code);
