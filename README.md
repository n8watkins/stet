# stet

A writing tool for long pieces: posts, stories and scripts. You point at a passage and say what should change. Claude answers for that passage only, and code puts the answer in, so nothing else can move.

*Stet* is the proofreader's mark for "let it stand".

## What it does

- **Changes one passage.** The answer comes back marked up against your words. Take all of it, tap out the parts you don't want, or try again and say what was wrong.
- **Shows what gets sent.** Before a request goes, you can see every piece of context in it, why it's there and how long it is, and switch any of it off. You can read the exact request too.
- **Keeps your rules.** Say once that you don't want em dashes or that sentences stay under 25 words. Code checks the rules it can. The rest go along with each request.
- **Changes an idea.** Say what's different now, and it lists the passages that no longer fit, across every document in a story. You choose which ones to change, and each becomes its own small edit.
- **Reads the rest afterwards.** Once you accept a change, it reads everything else for conflicts and quotes both places word for word. It never edits on its own.
- **Remembers your world.** People, places and facts, each with the line it came from. The ones named in a passage go along with it.
- **Locks lines.** A locked line can't be changed by Claude, by typing or by undo.
- **Draws up scenes as shots.** Each shot can be changed alone. Image and video prompts are put together from one description per character, so a look stays the same from shot to shot.
- **Says what these models get wrong**, with sources, and lets you try it on your own text.

## Try it on your computer

You need Node 20 or newer.

```bash
npm install
```

```bash
npm start
```

Open the address it prints. A pretend Claude answers here, and all it can do is cut sentences, so this is for looking around and for working on the code. What you type stays in your browser.

## Use it for real

stet runs as a private page on claude.ai (an artifact), which gives it Claude, a place to save, dictation, downloads and pictures. Publish the files in `app/` with `index.html` as the page, and declare these capabilities:

| Capability | What it's for |
| --- | --- |
| `sample` | Asking Claude |
| `db`, with read and write for `admin` only | Saving your work where only you can read it |
| `dictation` | Speaking a request |
| `downloads` | Saving documents, storyboards and prompts as files |
| `assets` | Pictures on a storyboard |

Any of them can be missing. The page says what it can't do and carries on.

## Tests

```bash
npm test
```

```bash
npm run test:page
```

The second one drives the page in a real browser and needs [Playwright](https://playwright.dev). It takes under half a minute.

## Where things are

- `app/js/engine/` is the part that has to be right: splitting text, splicing, comparing, reading answers, building requests. It has no idea there's a page.
- `app/js/app/` holds the writer's work: saving, the queue of requests, checks, storyboards.
- `app/js/ui/` is what you see.
- `app/js/platform/` is the only code that knows it's running inside Claude.
- `docs/design.md` says why it works the way it does, and what it can't do.
