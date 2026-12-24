// The readers that come with stet. A writer can reword any of them, switch
// them off, or write their own.

export const READERS = [
  {
    id: "agrees",
    for: ["essays"],
    name: "Does it agree with itself?",
    brief: "Look for claims, numbers, names, dates, examples and terms that are stated one way in one place and another way somewhere else, for promises the piece makes and doesn’t keep, and for references to something that isn’t there.",
    pairs: true,
    when: "change",
  },
  {
    id: "facts",
    for: ["story"],
    name: "Facts and timeline",
    brief: "Look for people, dates, times, ages, places, objects, events, numbers and names that are given one way in one place and another way somewhere else, and for things that happen before they could have.",
    pairs: true,
    when: "change",
  },
  {
    id: "knows",
    for: ["story"],
    name: "Who knows what",
    brief: "Look for people who know, own or mention something before they could have learned or got it, and for people who seem to have forgotten something they know.",
    pairs: true,
    when: "ask",
  },
  {
    id: "steps",
    for: ["story"],
    name: "Missing steps",
    brief: "Look for people, places and situations that are different from one scene to the next with nothing in the text to account for it, and for things set up with some weight and never used again. Quote the place where the reader would first notice.",
    pairs: false,
    when: "ask",
  },
  {
    id: "support",
    for: ["essays"],
    name: "Claims with nothing behind them",
    brief: "Point at claims of fact that a doubtful reader would want a source, a number or an example for, and that have none. Leave opinions alone when they are said as opinions.",
    pairs: false,
    when: "ask",
  },
  {
    id: "twice",
    for: ["essays"],
    name: "Says it twice",
    brief: "Point at places that make a point the piece has already made, in nearly the same terms, without adding to it. Quote the later one and say where the first one is. Leave deliberate echoes and summaries alone.",
    pairs: false,
    when: "ask",
  },
  {
    id: "first",
    for: ["essays", "story"],
    name: "First-time reader",
    brief: "Read as somebody seeing this for the first time. Say where you got lost, where you got bored, and where you stopped believing it.",
    pairs: false,
    when: "ask",
  },
  {
    id: "shown",
    for: ["script"],
    name: "Can it be shown?",
    brief: "Point at action lines that a camera or microphone couldn’t record, such as thoughts, feelings, backstory or anything the audience has no way to know.",
    pairs: false,
    when: "ask",
  },
];

/** The readers for a project, with the writer's own changes on top. */
export function readersFor(project, stored, kinds = []) {
  if (!project) return [];
  const own = Object.values(stored);
  const type = project.story ? "story" : "essays";
  const base = READERS.filter((r) => r.for.includes(type) || (r.for.includes("script") && kinds.includes("script")));
  const mine = (id) => own.find((o) => o.id === `${project.id}-${id}`);
  return [
    ...base.map((r) => ({ ...r, ...mine(r.id), id: r.id, built: true })),
    ...own.filter((o) => o.projectId === project.id && !o.base).sort((a, b) => a.at - b.at),
  ].filter((r) => !r.gone);
}
