// Every request stet makes, in one file, in plain words. Each is complete in
// itself: Claude remembers nothing between them. Long material comes first
// and the one thing being asked comes last.

import { blocks } from "./text.js";

export const KIND = {
  post: "a blog post, in Markdown",
  prose: "a story or a chapter of one, in Markdown",
  script: "a screenplay in Fountain, the plain-text script format",
  notes: "working notes, in Markdown",
};

const box = (name, body, attrs = "") => (body && body.trim() ? `<${name}${attrs}>\n${body.trim()}\n</${name}>\n\n` : "");
const numbered = (list) => list.map((s, i) => `${i + 1}. ${s}`).join("\n");
const pick = (items, group) => items.filter((i) => i.on && i.group === group).map((i) => i.text);
const one = (items, id) => items.find((i) => i.on && i.id === id)?.text ?? "";

const SCRIPT = "Keep the script's form: scene headings, action, and names in capitals on their own line with the speech right under them.";

function material(doc, items) {
  return (
    box("piece", `“${doc.title || "Untitled"}”, ${KIND[doc.kind] ?? KIND.prose}${one(items, "aim") ? `\nWhat it is for: ${one(items, "aim")}` : ""}`) +
    box("other_documents", one(items, "others")) +
    box("whole_piece", one(items, "whole")) +
    box("outline", one(items, "outline") && `The parts in order. The place to work on is in the part marked >>.\n${one(items, "outline")}`) +
    box("facts", pick(items, "facts").join("\n")) +
    box("rest_of_this_part", one(items, "section"))
  );
}

const rulesBox = (items) => {
  const rules = pick(items, "rules");
  return rules.length ? box("rules", `The writer's own rules for every sentence you write:\n${numbered(rules)}`) : "";
};

/** The paragraphs of a passage, numbered from 1, cut to its edges. */
export function paras(text, from, to, kind) {
  return blocks(text, kind)
    .filter((b) => b.from < to && b.to > from)
    .map((b, i) => {
      const f = Math.max(b.from, from);
      const t = Math.min(b.to, to);
      return { id: i + 1, from: f, to: t, text: text.slice(f, t) };
    });
}

/**
 * Change a passage. With `touch` "light", sentences that can stay must stay;
 * with "free", the passage may be recast. A light change to several
 * paragraphs asks for only those that change, so the rest can't drift.
 */
export function editPrompt({ doc, from, to, ask, keep, idea, last, touch = "light", held = [] }, items) {
  const passage = doc.text.slice(from, to);
  const list = paras(doc.text, from, to, doc.kind);
  const split = touch === "light" && list.length > 1;
  const inside = blocks(doc.text, doc.kind).some((b) => (b.from < from && b.to > from) || (b.from < to && b.to > to));
  const story = doc.kind === "prose" || doc.kind === "script";
  const keeps = [keep?.trim(), ...held.map((q) => `These words must be there, exactly as they are: ${q}`)].filter(Boolean).join("\n");

  const how = [
    split
      ? "Send back only the paragraphs that have to change. In those, a sentence that can stay as it is comes back word for word, with its punctuation and its quirks, even where you would have written it differently."
      : touch === "light"
        ? "A sentence that can stay as it is comes back word for word, with its punctuation and its quirks, even where you would have written it differently."
        : "You may recast the whole passage to do it. Keep what it says and the facts in it, apart from what the change is about.",
    "Leave every claim as strong or as careful as the writer made it. Words like “may”, “some” and “I think” are there on purpose.",
    story
      ? "Invent only what the change calls for, and nothing that goes against the facts above."
      : "Add no fact, figure, name, link or quotation that isn't in the material above or in the request.",
    "Write in the voice of the passage and the text around it, and keep its formatting.",
    inside && "The passage starts or ends partway through a paragraph, so your text has to read straight on from <text_before> and into <text_after>.",
    doc.kind === "script" && SCRIPT,
    "If the change can't be made here, or this passage doesn't need it, send the passage back as it is and say why in the note.",
  ].filter(Boolean);

  const reply = split
    ? `Reply in this form and add nothing else. Paragraphs you leave out stay as they are.
<para id="2">
the new text of paragraph 2
</para>
<note>One or two short sentences to the writer: what you changed, and anything elsewhere in the piece that no longer fits because of it. Leave it empty if there is nothing worth saying.</note>

To put a new paragraph after paragraph 2, use <add after="2">…</add>. To take paragraph 3 out, send <para id="3"></para>.`
    : `Reply in this form and add nothing else.
<replacement>
the new passage
</replacement>
<note>One or two short sentences to the writer: what you changed, and anything elsewhere in the piece that no longer fits because of it. Leave it empty if there is nothing worth saying.</note>`;

  return (
    "A writer is changing one passage of a longer piece. A program will take your text and put it where the passage is now. Everything outside the passage stays exactly as it is, whatever you write.\n\n" +
    material(doc, items) +
    box("text_before", one(items, "before")) +
    box("passage", split ? list.map((p) => `<para id="${p.id}">\n${p.text}\n</para>`).join("\n") : passage) +
    box("text_after", one(items, "after")) +
    rulesBox(items) +
    box("keep", keeps && `Still true of the passage afterwards:\n${keeps}`) +
    box("wider_change", idea && `This is one step of a larger change to the piece, which other paragraphs are getting too:\n${idea}`) +
    lastTry(last) +
    box("change", ask) +
    `Make the change in <change>, in this passage, and make no other.\n${how.map((h) => `- ${h}`).join("\n")}\n\n${reply}`
  );
}

const lastTry = (last) =>
  last?.after ? box("turned_down", `An earlier try, which the writer turned down:\n<try>\n${last.after}\n</try>\n${last.said ? `What they said about it: ${last.said}` : "They didn't say why, so do it differently."}`) : "";

const LENGTH = {
  line: "One or two sentences.",
  para: "One paragraph.",
  few: "Two to four paragraphs.",
  scene: "A full scene or section, as long as it needs and no longer.",
};

/** Write something new at one spot. */
export function writePrompt({ doc, ask, keep, last, length = "para" }, items) {
  const story = doc.kind === "prose" || doc.kind === "script";
  return (
    "A writer wants new text at one spot in a longer piece. A program will put your text in at that spot. Everything already there stays exactly as it is.\n\n" +
    material(doc, items) +
    box("text_before", one(items, "before")) +
    "<your_text_goes_here/>\n\n" +
    box("text_after", one(items, "after")) +
    rulesBox(items) +
    box("keep", keep) +
    lastTry(last) +
    box("request", ask) +
    `Write what <request> asks for, to go at that spot. ${LENGTH[length] ?? LENGTH.para}
- Read on from <text_before> and into <text_after> without repeating either of them.
- Write in the voice of the text around it, and keep its formatting.
- ${story ? "Nothing may go against the facts above. Prefer the particular detail to the general one, and leave out anything the reader can already tell." : "Add no figure, name, link or quotation that isn't in the material above or in the request. Where the piece needs one, write [needed: what it is] so the writer can fill it in."}
${doc.kind === "script" ? `- ${SCRIPT}\n` : ""}
Reply in this form and add nothing else.
<new>
the new text
</new>
<note>One or two short sentences to the writer about a choice you made or something they should check. Leave it empty if there is nothing worth saying.</note>`
  );
}

/** Answer a question. Changes nothing. */
export function askPrompt({ doc, ask }, items) {
  return (
    "A writer has a question about a piece they are working on. You are only answering; nothing you say changes the text.\n\n" +
    material(doc, items) +
    box("text_before", one(items, "before")) +
    box("passage", one(items, "passage")) +
    box("text_after", one(items, "after")) +
    rulesBox(items) +
    box("question", ask) +
    "Answer the question directly and briefly, starting with the answer. Quote a few words of the text when you point at something in it. If you suggest wording, give short options and leave the choosing to the writer. If what you were shown isn't enough to answer, say what else you'd need to see. Use plain text with no headings and no bold."
  );
}

// ---- reading whole texts ---------------------------------------------------

/** Number every paragraph across one or more documents, so answers can point at them. */
export function label(docs) {
  const at = new Map();
  const many = docs.length > 1;
  const text = docs
    .map((d, n) => {
      const body = blocks(d.text, d.kind)
        .map((b) => {
          const id = many ? `${n + 1}.${b.i + 1}` : `${b.i + 1}`;
          at.set(id, { docId: d.id, from: b.from, to: b.to, i: b.i });
          return `[${id}] ${b.text}`;
        })
        .join("\n\n");
      return many ? `<document n="${n + 1}" title="${(d.title || "Untitled").replace(/"/g, "'")}">\n${body}\n</document>` : body;
    })
    .join("\n\n");
  return { text, at };
}

const factsBox = (entries) => box("facts", entries.length && `What the writer has set down as true:\n${entries.join("\n")}`);

/** Find what a change of idea would touch. */
export function findPrompt({ marked, facts = [], idea, notRead = "" }) {
  return (
    "A writer wants to change an idea that runs through a piece. Rewrite nothing. Find the paragraphs that would have to change, so the writer can decide about each one.\n\n" +
    box("text", marked) +
    box("not_shown", notRead) +
    factsBox(facts) +
    box("idea", idea) +
    `Go through every paragraph in order, headings, captions and passing mentions included. List a paragraph if, once the idea has changed, a careful reader would find it wrong, out of date, or pointing at something no longer there. Leave out paragraphs that only touch the same subject and would still be true.

For each, write one instruction that somebody could follow with only that paragraph in front of them, so say who or what is meant and what is now the case.

Reply in this form and add nothing else.
<place p="4">
<quote>the few words in it that no longer fit, copied exactly</quote>
<why>one short sentence</why>
<change>the instruction</change>
<sure>yes or maybe</sure>
</place>

If the change also needs new text where there is none, add <gap after="9"><why>one short sentence</why><change>what to write there</change></gap>. If nothing has to change, reply <none/>.`
  );
}

const settledBox = (settled) => box("settled", settled.length && `The writer has already said these are meant. Don't raise them again:\n${settled.map((s) => `- ${s}`).join("\n")}`);

const PAIR = `<conflict>
<title>what disagrees, in eight words or fewer</title>
<a p="3">words from one passage, copied exactly</a>
<b p="17">words from the other, copied exactly</b>
<why>why both can't be right, in one or two short sentences</why>
<fix>one instruction that would bring b in line with a, written so it can be followed with only b's paragraph in view</fix>
<sure>yes or maybe</sure>
</conflict>`;

/** Look for passages that can't both be true. With `changes`, only what those changes caused. */
export function checkPrompt({ marked, facts = [], settled = [], changes = [], brief, notRead = "" }) {
  const after = changes.length > 0;
  return (
    (after
      ? "A writer has just changed part of a piece. Read all of it and find where the rest no longer agrees with the new text.\n\n"
      : "Read a piece for a writer and find passages that can't both be right.\n\n") +
    box("text", marked) +
    box("not_shown", notRead) +
    factsBox(facts) +
    settledBox(settled) +
    (after
      ? box("just_changed", changes.map((c) => `<changed p="${c.p}">\n<before>${c.before || "(nothing was here)"}</before>\n<now>${c.after || "(taken out)"}</now>\n</changed>`).join("\n"))
      : "") +
    box("look_for", brief) +
    `${after ? "Work out what is different about the piece now: what the change added, took away or altered. Then go through the rest and look for text that still assumes the old version." : "Go through the piece and compare each statement with the others it bears on."}
Before you list a pair, check it: read both passages again and ask whether they can both be true as written. Leave it out if they can, if the text explains it, or if it reads as something that changed over time, a character being wrong, or a lie. Matters of style are not conflicts.
It is common to find nothing, and that is a good answer.

Reply with one of these for each conflict and add nothing else. ${after ? "Put the new text in <a> and the older text in <b>. " : ""}If there is none, reply <none/>.
${PAIR}`
  );
}

/** A reader who leaves remarks in the margin and changes nothing. */
export function readPrompt({ marked, facts = [], settled = [], brief, notRead = "" }) {
  return (
    "Read a piece for a writer and leave remarks in the margin. You change nothing; the writer decides what to do with each one.\n\n" +
    box("text", marked) +
    box("not_shown", notRead) +
    factsBox(facts) +
    settledBox(settled) +
    box("look_for", brief) +
    `Report only what <look_for> asks about, only where you are confident, and at most eight remarks, most useful first. It is common to find nothing, and that is a good answer.

Reply with one of these for each remark and add nothing else. If there is none, reply <none/>.
<remark p="4">
<quote>the words it is about, copied exactly</quote>
<say>the remark, in one or two plain sentences</say>
<try>one instruction that would deal with it, written so it can be followed with only that paragraph in view</try>
</remark>`
  );
}

/** One line on what each part says. */
export function mapPrompt({ doc, parts }) {
  return (
    `Someone will change single passages of ${KIND[doc.kind] ?? KIND.prose}, called “${doc.title || "Untitled"}”, without being able to see the rest of it. Write one line on each part below that tells them what they need to know.\n\n` +
    parts.map((p) => box("part", p.text, ` id="${p.i}" title="${p.title.replace(/"/g, "'")}"`)).join("") +
    `For each part, one sentence of at most 30 words: ${doc.kind === "post" || doc.kind === "notes" ? "the point it makes and any claim, number or term that other parts rely on" : "what happens, who is there, and what is different by the end of it"}. Say it plainly and as fact, with no opinion of the writing and no “this section”.

Reply in this form and add nothing else.
<line id="0">…</line>`
  );
}

/** Gather the people, places and things a story has to keep straight. */
export function worldPrompt({ marked, known = [], story = true }) {
  return (
    `Read ${story ? "a story" : "a piece of writing"} and list what its writer has to keep consistent, so it can be looked up later.\n\n` +
    box("text", marked) +
    box("already_listed", known.join("\n")) +
    `${story ? "List the people, places, things, organisations and made-up terms that come up more than once or that later events depend on. Leave out passers-by and anything mentioned once and never needed again." : "List the people, products, named things, terms the writer defines, and figures that the piece relies on."}

For each, give the facts the writer would have to look up to avoid a mistake: age, family, work, home, what they own, how a thing works, what has happened to them and when. At most eight, most important first. Each fact must make sense read alone, so write “Leaves his bag at the shop in chapter 2”, not “left it there”. Give only what the text states, with no guesses, themes or judgements, and copy the words that say so into the quote. If something is already listed, give only facts that are missing there, under the same name.

Reply with one of these for each and add nothing else. If there is nothing to add, reply <none/>.
<entry type="person">
<name>the name used most</name>
<also>other names for them in the text, separated by ;</also>
<fact p="3" quote="words copied exactly">the fact, in a few plain words</fact>
<look>what the text says they look like, only if it does</look>
</entry>
Types: person, place, thing, idea, event.`
  );
}

/** Turn a scene into shots. */
export function shotsPrompt({ doc, marked, facts = [], ask = "" }) {
  return (
    `Break a scene into shots for a storyboard. ${doc.kind === "script" ? "It is a screenplay in Fountain." : "It is prose, so choose what the camera would show."}\n\n` +
    box("scene", marked) +
    factsBox(facts) +
    box("request", ask) +
    `Cover the scene in order with as few shots as tell it clearly. Give each shot one action and at most one camera move. Describe what can be seen or heard, never what someone feels or means. Don't describe how a person or place looks if the facts already say so; name them and the program will add it. Don't name a drawing style.

Reply with one of these for each shot and add nothing else.
<shot p="3">
<who>names of the people in frame, separated by ;</who>
<where>the place</where>
<size>wide, full, medium, close or detail</size>
<angle>eye level, high, low, over the shoulder, from behind, from above</angle>
<picture>the still moment the shot opens on: who is where, doing what, what they hold</picture>
<light>time of day and where the light comes from</light>
<action>the one thing that happens</action>
<camera>still, or one move</camera>
<line who="NAME">words spoken in the shot, copied from the scene</line>
<sound>sounds, if any</sound>
<seconds>a whole number from 1 to 12</seconds>
</shot>
The p is the number of the paragraph the shot comes from. Leave out <line> and <sound> when there are none.`
  );
}

/** Change one shot and leave the rest of the board alone. */
export function shotPrompt({ shot, ask, facts = [] }) {
  const fields = ["who", "where", "size", "angle", "picture", "light", "action", "camera", "line", "sound", "seconds"];
  return (
    "A director is changing one shot of a storyboard. A program will replace only the fields you send back; the others, and every other shot, stay as they are.\n\n" +
    box("shot", fields.map((f) => `<${f}>${shot[f] ?? ""}</${f}>`).join("\n")) +
    factsBox(facts) +
    box("change", ask) +
    "Make that change and no other. Send back only the fields that have to change, each in its own tag, and nothing else. Keep one action and at most one camera move, and describe only what can be seen or heard."
  );
}

/** Work out what rules a writer's own corrections point to. */
export function learnPrompt({ pairs, rules = [] }) {
  return (
    "A writer corrected some text by hand. Work out which lasting preferences their corrections show.\n\n" +
    pairs.map((p, i) => box("correction", `<was>\n${p.was}\n</was>\n<made_it>\n${p.now}\n</made_it>`, ` n="${i + 1}"`)).join("") +
    box("rules_they_have", numbered(rules)) +
    `Suggest a rule only if a correction clearly shows it and it would help with other passages too, not just this one. Skip corrections of fact and anything their rules already cover. Suggest at most three, fewer is better.

Write each as an instruction of one short sentence that says what to do rather than what to avoid, where that is possible.

Reply with one of these for each and add nothing else. If the corrections show no lasting preference, reply <none/>.
<rule n="numbers of the corrections that show it"><say>the rule</say><why>what they changed, in a few words</why></rule>`
  );
}

/** The usual way: hand over everything and ask for everything back. Only used to show the difference. */
export function wholePrompt({ doc, passage, ask }) {
  return `Here is ${KIND[doc.kind] ?? KIND.prose}:\n\n<piece>\n${doc.text}\n</piece>\n\nPlease make this change to the paragraph that starts “${passage.trim().slice(0, 80)}”: ${ask}\n\nDon't change anything else. Reply with the full text of the piece and nothing else.`;
}
