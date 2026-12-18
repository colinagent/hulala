---
slug: git-branch-in-session-rail
title: See the Git branch in Hulala's Session rail
description: Hulala 0.4.11 shows the checked-out Git branch under the Session rail and folds long archived prompts to five lines with a click or Ctrl-O.
date: 2026-12-18
version: 0.4.11
---

If you want to see which Git branch a Session is working in without leaving the conversation, Hulala 0.4.11 puts it at the bottom of the left rail, under `all`: `⎇ main`, `⎇ feat/session-rail`. The row appears only when the open directory is a Git checkout.

## Where the branch row comes from

The branch is read on the Host through the existing `hulalaGit` plugin route, not from the machine that runs the terminal client. Attach to a remote Host over SSH and the row names that checkout's branch; the paths on your laptop do not decide it.

Hulala refreshes the value when you switch Session or directory, press `r` in the rail, or bring the window back to the front. It also re-reads every five seconds while the rail is visible, because the branch can move without a Host event: the agent or the built-in terminal can run `git switch` inside the Session. `all` remains the last keyboard stop; the branch line is informational and never takes the cursor.

Outside a Git repository the row is absent and `all` sits at the bottom as before. An older Host, or one that does not answer the Git route, produces the same thing: no row, no error in the rail. The row shows the branch name only, not dirty state, ahead/behind counts, or a branch switcher.

## Long prompts stop filling the conversation

The same release addresses the other thing that makes a long Session hard to scroll: a historical user prompt with a pasted log or stack trace used to occupy every one of its wrapped lines forever. Now a prompt longer than five visual lines is folded to its first five, followed by a counted hint such as `▸ … +3 lines` (or `… +3 行` in Chinese).

The budget counts visual lines, not source lines. One pasted line that wraps across ten rows of a narrow terminal folds the same way as ten short lines. A prompt that fits within five rows renders exactly as before and is not a click target.

Click the folded prompt, or press `Ctrl-O` to open every detail row in the transcript, including the folded prompts. `Ctrl-O` again closes them, and clicking one prompt toggles just that prompt. This uses the same expansion state as tool cards and thoughts, so the conversation has one gesture for showing hidden detail.

## What stays the same

Short prompts, streaming messages, and the composer are untouched; the fold applies to archived user turns in the conversation. The branch row keeps the rail's existing layout and text treatment: muted text, no filled background, no extra cursor stop.

[Install Hulala from the download page](/download/) to pick up 0.4.11, or run `hulala update` on an existing install. The [0.4.10 release note about the `hll` shorthand](/blog/hll-shorter-hulala-command/) covers the previous update.
