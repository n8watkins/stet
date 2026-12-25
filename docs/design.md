# How stet works, and why

## The problem

Ask a chat model to fix one paragraph of a long draft and it writes the whole draft out again. Most of it comes back the same. Some of it doesn't, and finding out which means rereading everything. Do that ten times and the draft has drifted somewhere nobody chose.

Two things cause this. The model is given far more text than the change needs, and it's trusted to copy the rest. stet does neither.

## One change

1. **The passage is picked by the writer**: a sentence, a paragraph, a section or a selection.
2. **The request is built from a list.** The passage, a hundred words or so on each side, a line on what each part of the piece says, the facts about anybody named nearby, and the rules. Everything but the passage can be switched off. The text around it is labelled as reading matter.
3. **Claude returns the passage only.** An answer in any other form is thrown away.
4. **Code splices it in** (`engine/splice.js`). It checks that the passage still reads exactly as it did when the request went out, wherever it has moved to since. The same words after a different sentence don't count as the passage. If it was rewritten in the meantime, the answer is refused, and trying again asks about it as it reads now. Then it compares the text before and after the passage with what was there, character for character.
5. **The writer decides**, piece by piece if they like. Accepting is one step that can be undone.

New text that was asked for goes after its paragraph as that paragraph stands when you accept. If a second try fails, the first answer comes back.

Requests run beside the writing. You can keep typing, or send five at once and go through the answers later. A comment can also be kept as a note and sent when it suits.

## A change of idea

Some changes run through the whole piece: a character's job, a claim, an ending. For those, stet doesn't rewrite anything. It asks for a list of the passages that no longer fit, each with a quote and one line on what to do. It checks the quotes, drops any that aren't in the text, and shows the list. Each one the writer keeps goes through the steps above on its own.

This is also where today's models are weakest. They miss places. The list is a start and not a promise.

## Reading the rest

Four seconds after the last accepted change, a reader goes through the rest of the piece, or the rest of the story, looking for conflicts with what changed. Steps of one idea are read together, once the last of them is decided.

A conflict has to quote both places word for word. Code looks the quotes up, and a conflict with a quote that isn't there is dropped and counted. Readers leave findings. They can't edit. "Leave it as it is" is remembered, so the same thing isn't raised again.

Other readers only read when asked: who knows what, missing steps, claims with nothing behind them, a first-time reader. They can be reworded, and you can write your own.

## Rules

Rules are written in plain words. Code reads them for things it can check exactly: banned words and punctuation, and limits on the length of sentences and paragraphs. The rest go to Claude as guidance, and only the writer can judge those.

The best evidence of what a writer wants is what they do to Claude's words afterwards. Ask, and stet compares the passages Claude wrote with what they say now, and suggests rules from the difference. You choose which to keep.

## Storyboards

A scene becomes a list of shots with a picture, an action, a camera move, dialogue, sound and a length. The prompts are put together by code from three places: the shot, one description per character or place, and one line on style. So changing the action in shot 4 can't change what anybody looks like, and changing a coat changes it in every shot. Shots say so when the scene or a look has changed since they were drawn up. They stay with their scene when it's renamed.

## Where work is kept

Documents are plain text: Markdown for prose, Fountain for scripts. What you see is only a way of showing it.

Everything is saved in the page's own database, a moment after each change. A copy goes into History before the first change on each visit.

The rule for saving (`app/js/app/library.js`) is that no words may be missing from both the text and History:

- **Every save names the ones it was built on.** That's how a window can tell a text that carries its own words on from one that never saw them.
- **Two windows on one document** have their changes joined when they're in different places. When they're in the same place, one stays in the text, the other goes into History, and the page says so.
- **A save looks first** if it's a retry, or if nothing has been heard from the saved copy for a few seconds. Nothing is written until the saved copy has been read at least once.
- **Unsaved words stay on the device** until they're known to be saved. If the page is closed first, the next visit puts them back in the text, or in History if the text has moved on. A document that never got saved comes back as a document.

A test opens two windows on a slow database, types in both at random, and counts the words afterwards.

## What it can't do

- **Judge the writing.** It keeps changes where you put them. Whether they're any good is still up to you.
- **Find every conflict.** The models miss some and are wrong about others. That's why it always shows the quotes.
- **Check a very long book in one go.** One reading takes about 200 KB, around 35,000 words of English. Other scripts take more room for each word. Beyond that it reads the document that changed and the ones that have most in common with the change, and says which it left out.
- **Hold a document over about 245 KB.** Keep a book as one document for each chapter. Pasting in a story with chapter headings does that for you.
- **Make the pictures.** It writes the prompts and keeps them in order. You take them to an image or video tool.
- **Work with two writers on one sentence at once.** It loses nothing, but one of them has to fetch their version from History.

## Decisions worth knowing about

- **No build step.** The files in `app/` are what runs. Libraries come from a CDN by exact version, and a test checks that they match `package.json`.
- **Splicing over trust.** Anywhere code can check something exactly, it does, and the model isn't asked.
- **Answers are read strictly.** An answer that doesn't parse is a failure the writer can see and retry. It's never patched up and used.
- **The pretend Claude is dull on purpose.** It can cut a sentence and find one planted conflict. That's enough to test everything around it.
