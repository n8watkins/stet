// What is known about where these models go wrong, with sources, and what
// stet does about each. Figures are as the authors report them.

export const AS_OF = "December 2026";

export const LIMITS = [
  {
    title: "Give it the whole document and it changes more than you asked",
    says: "In a stress test of long chains of edits, three leading models had damaged about a quarter of the documents’ content by the end. The authors point out that it was built to be hard, and that checking each step helps.",
    does: "Claude only ever writes the passage you point at. Code puts it in place, and refuses if a single character outside it would move.",
    source: "DELEGATE-52, April 2026",
    url: "https://arxiv.org/abs/2604.15597",
  },
  {
    title: "More context isn’t better context",
    says: "All 18 models in one test answered better from a short prompt that held only what mattered than from a very long one with the same words buried in it. Adding text that was close to the subject but wrong, the way an old draft is, made them worse.",
    does: "A request carries the passage, the text on either side of it, and only the people, facts and rules that apply. You can see the list, and switch things off, before you send.",
    source: "Chroma, July 2025",
    url: "https://research.trychroma.com/context-rot",
  },
  {
    title: "Rules pile up until some get missed",
    says: "With 80 rules in one prompt, none of the five models in one test followed them all even once.",
    does: "Only the rules for this kind of piece go along. Any rule that code can check, like “no em dashes”, is checked by code on every answer.",
    source: "Prompt Design at Scale, July 2026",
    url: "https://arxiv.org/abs/2607.19257",
  },
  {
    title: "Rewriting makes you sound surer than you are",
    says: "One model made 20% of medical statements more certain in a single rewrite, and 40% of them after five.",
    does: "Words like “may”, “often” and “I think” are watched. If a change loses one, the answer says so before you accept it.",
    source: "From “May” to “Is”, EMNLP 2026",
    url: "https://aclanthology.org/2026.emnlp-main.931/",
  },
  {
    title: "It pulls your voice toward its own",
    says: "Three current models moved 300 personal stories toward the same style. Telling them to keep the writer’s voice made the shift about a third smaller, but didn’t stop it.",
    does: "Sentences that can stay come back word for word, and you see how many did. You can leave out any part of a change.",
    source: "Voice Under Revision, April 2026",
    url: "https://arxiv.org/abs/2604.22142",
  },
  {
    title: "It misses the knock-on changes",
    says: "Told to change one fact, the best of five systems still missed about 30% of the other sentences that depended on it, on the hard cases.",
    does: "Changing an idea starts with a list of the places it touches. You tick the ones to change, and each becomes its own small edit.",
    source: "EditPropBench, May 2026",
    url: "https://arxiv.org/abs/2605.02083",
  },
  {
    title: "It misses contradictions, and imagines some",
    says: "The best model in one test found 64% of the contradictions planted in long documents. On real papers, about 3 in 10 of the problems it reported weren’t problems.",
    does: "A finding has to quote both passages, and code checks that the words are there. What you leave as it is stays settled. Nothing here will tell you a piece has no conflicts.",
    source: "FIND, ACL 2026",
    url: "https://aclanthology.org/2026.findings-acl.1675/",
  },
  {
    title: "Long chats go wrong and stay wrong",
    says: "The same task given over several messages scored 39% lower on average than when it was given in one.",
    does: "There’s no chat to get lost in. Every request is complete in itself, and “Try again” starts fresh with what you didn’t like.",
    source: "LLMs Get Lost in Multi-Turn Conversation, ICLR 2026",
    url: "https://iclr.cc/virtual/2026/poster/10009146",
  },
];
