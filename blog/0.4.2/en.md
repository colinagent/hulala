---
slug: ctrl-f-moves-the-cursor-again
title: Ctrl-F moves the cursor again
description: Hulala 0.4.2 gives Ctrl-F back to the composer, where it moves the caret, and moves the panel walk onto Ctrl-; and Ctrl-'.
date: 2026-12-03
version: 0.4.2
---

If Ctrl-F in Hulala's composer put your conversation away instead of moving the caret, 0.4.2 is the fix. Ctrl-F is forward-char again, the conversation goes away with `/chat`, and the keyboard walks between panels on Ctrl-; and Ctrl-'.

## A panel key that was never free

Since 0.3.36 every panel has had one key, and each key is a cycle: Ctrl-D the Session rail, Ctrl-F the conversation, Ctrl-T the terminal column, Ctrl-G Neovim. The reasoning was sound for three of those four letters. A panel key has to be a single control letter so that every terminal sends it, over SSH and inside tmux, without the Kitty keyboard protocol; and a cycle is one rule you learn once and use from anywhere.

Ctrl-F was the one letter in that set that already belonged to somebody. In every readline prompt Ctrl-F is forward-char. pi-tui, the editor behind the composer, binds it next to the right arrow. In Neovim `<C-f>` scrolls a screen forward. In a shell in the terminal column it is readline again.

So the cost was not a missing shortcut elsewhere. It was that the reflex "move the caret forward" deleted the thing you were typing. You write a long prompt, notice a typo three words back, press Ctrl-F twice, and the conversation leaves the frame. The draft survives and comes back, but the surface you were editing does not.

## What 0.4.2 changes

`panel.chat` now ships with no key at all. The action still exists, so `/keys` lists it, `keybindings.json` accepts it, and `/chat` runs it, but nothing in the frame answers Ctrl-F and the byte reaches the composer.

The conversation is put away with `/chat` from the composer, or with a click, the way a click on any panel has always worked.

Hiding something else is unchanged. Ctrl-D puts the rail away, Ctrl-T and Ctrl-G put their column away, and all three hand the keyboard back to the conversation, bringing it on screen if it was hidden. What did change there is a corner that used to trap you: with `/chat` hiding the conversation and the rail the only thing left on screen, the rail refused to close as "the last panel", and there was no way home at all. Now the rail closes and the conversation comes back, because putting a panel away always hands the keyboard home.

If you would rather have a global key for the conversation, one line gives it back:

```json
{ "panel.chat": ["ctrl+f"] }
```

That is a real trade, not a warning label. The caret then moves with the arrow keys only.

## Walking instead of naming

Removing a key exposed a gap in the other three. They name a place and toggle it, and none of them could take you from the rail to the conversation while leaving the rail open.

0.4.2 adds a walk: Ctrl-; one painted panel left, Ctrl-' one panel right, over the rail, the conversation and the open column. The ends clamp, so one press is one panel and no press wraps around. The conversation is always on that walk, even while `/chat` has it off screen, so stepping onto it is how it comes back without closing the rail.

Why those two chords? Because nothing else claims them. `Ctrl-;` and `Ctrl-'` mean nothing in a readline prompt, in a shell, or in a Neovim configuration, and the terminal has no legacy byte for either: without the Kitty keyboard protocol, pressing the chord types the character instead of moving focus. That puts them in the same family as Ctrl-, and Ctrl-., which already open the previous and next Session, and under the same limit. Ghostty, kitty, WezTerm and iTerm2 deliver them; Terminal.app does not, and there the panel keys remain the way across.

The earlier layout used Ctrl-H and Ctrl-L for this walk. That cannot come back. A legacy terminal sends `<C-h>` as `0x08`, the same byte an old Backspace sends, and Hulala relies on that byte to delete a character in the composer, in the rail's filter and in every picker; `0x0C` is Neovim's redraw and a shell's clear-screen.

## What still does not work

Directional movement needs the keyboard report. On a terminal that does not send it, Ctrl-; inserts a semicolon and the panel keys are the way between panels. The walk is also only about panels that are already painted: it will not start a column, and it will not open a rail you put away.

With the conversation off screen there is no composer to type in, so `/chat` cannot be reached from there. The way back is Ctrl-' from the rail, or Ctrl-D, which puts the rail away and hands the keyboard home.

Ctrl-D, Ctrl-T and Ctrl-G still take their letters from a program that has the keyboard: Neovim's half-screen scroll, a shell's end-of-file, readline's transpose-chars. Esc leaves a column without closing it, and the column keeps its process.

Everything else is where it was. To try it, [install Hulala](/download/) or run `hulala update`; the previous release, [0.4.1, is about Esc handing your queued messages back](/blog/esc-stops-and-returns-the-queue/).
