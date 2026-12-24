// A made-up story to look around in. Two details in it disagree on purpose,
// so there is something for the checks to find.

export const SAMPLE = {
  name: "The night ferry",
  style: "Hand-drawn 2D anime, thin ink line, flat colour, deep green nights with orange lamplight, light film grain",
  rules: ["No em dashes.", "Keep speech tags to “said”.", "Say what people do and let the reader work out what they feel."],
  entries: [
    {
      type: "person",
      name: "Odile",
      facts: [
        { text: "Runs the ticket hut on the pier", quote: "She sat in the ticket hut" },
        { text: "Kesh’s older sister", quote: "Before that he had been her little brother" },
        { text: "Leaves her whistle on its hook before she walks out along the breakwater", quote: "left her whistle on its hook in the hut" },
      ],
      look: "26, short and broad-shouldered, black hair cut at the jaw, knee-length yellow oilskin, heavy boots",
    },
    {
      type: "person",
      name: "Kesh",
      facts: [
        { text: "Skipper of the Patience for two years", quote: "He had been skipper for two years." },
        { text: "Can’t swim", quote: "What he couldn’t do was swim." },
      ],
      look: "24, tall and thin, navy jumper with a hole at one elbow, woollen hat pushed back",
    },
    {
      type: "thing",
      name: "the Patience",
      also: ["Patience"],
      facts: [
        { text: "The last ferry, due out at 9:40", quote: "The last ferry left at 9:40" },
        { text: "Small, with a green hull", quote: "a stubby green thing called the *Patience*" },
      ],
      look: "stubby old ferry, green hull, white wheelhouse with one round window, rust under the name",
    },
    {
      type: "place",
      name: "the breakwater",
      also: ["breakwater"],
      facts: [{ text: "Four hundred metres of wet stone with a lamp at the far end", quote: "The breakwater was four hundred metres of wet stone." }],
      look: "a long wall of wet black stone running out into dark water, one lamp on an iron post at the end",
    },
  ],
  docs: [
    {
      title: "The 9:40",
      kind: "prose",
      aim: "Meet Odile and Kesh, make the pier feel ordinary, then put the lamp out.",
      text: `The last ferry left at 9:40, and Odile had never once seen it leave on time.

She sat in the ticket hut with the heater on her shins and counted the evening’s coins into paper sleeves. Eleven passengers out, four back. The ferry was a stubby green thing called the *Patience*, and it came round the point the way it always did, a little sideways, as if it had changed its mind.

“You’re late,” she said to the radio.

“I’m consistent,” said Kesh.

He had been skipper for two years. Before that he had been her little brother, and before that, according to their mother, a surprise. He could bring the *Patience* in with one hand on the wheel and a sandwich in the other. What he couldn’t do was swim.

Odile wrote 9:52 in the log, because the log was the one thing on the pier that didn’t lie.

Then the lamp at the end of the breakwater went out.`,
    },
    {
      title: "The breakwater",
      kind: "prose",
      aim: "Get Odile out on the stones alone, and end on somebody coming up out of the water.",
      text: `Nobody had touched the lamp in thirty years. It ran off its own battery and a small solar plate that the gulls used as a toilet.

Odile took the torch and the spare fuse and left her whistle on its hook in the hut. The breakwater was four hundred metres of wet stone. She walked it the way their father had taught her, weight on the heels, never looking at the water.

Halfway along she heard the engine. It was ten past ten, and the *Patience* should have been tied up with the kettle on. Instead the blue hull slid past her in the dark with nobody at the wheel.

She blew her whistle until her ears rang.

“Kesh,” she said into the radio, and then, since that hadn’t worked, she said it the way their mother used to.

Behind her, very close, somebody came up out of the water and swam for the steps.`,
    },
    {
      title: "Cold open",
      kind: "script",
      aim: "The first two minutes of the pilot.",
      text: `INT. TICKET HUT - NIGHT

A bar heater glows orange. ODILE slides coins into a paper sleeve. Rain ticks on the glass.

The radio crackles.

ODILE
You’re late.

KESH (V.O.)
I’m consistent.

She writes 9:52 in a ruled logbook. Stops. Looks up.

Through the window, far out, the lamp on the breakwater flickers and dies.

EXT. BREAKWATER - NIGHT

Wet black stone, running out into nothing. Odile walks it with a torch, weight on her heels.

An engine, close. She turns the torch on the water.

The PATIENCE slides past, green hull shining. Its wheel turns a little by itself. Nobody is there.

ODILE
Kesh?

Behind her, a hand comes out of the water and takes hold of the step.`,
    },
  ],
};
