---
slug: the-file-opens-in-front-of-the-tree
title: The file opens in front of the tree
description: Hulala 0.4.4 puts a link's file in the editing window and the keyboard there, instead of letting the file tree keep both.
date: 2026-12-04
version: 0.4.4
---

If clicking a file link left the file hidden behind the file tree with your keys still typing into the sidebar, 0.4.4 is the fix. The file opens in the editing window, the cursor goes to the line, and the keyboard follows it.

## The tree is a window too

The editor column starts Neovim on the Session's directory, and the bundled explorer answers a directory by opening its tree on the left. So at the moment a click arrives, the window Neovim considers current is not always the one that shows a file: the tree, its list and its rename prompt are windows of their own, and one of them can hold both the current window and the keyboard.

Neovim's `:edit` and `nvim_win_set_cursor` act on the current window. In 0.4.3 that meant a click could load the file into the tree's window, or load it correctly and then move the cursor inside the sidebar. The file was open, the transcript notice said nothing was wrong, and the screen showed a tree over an empty page. Two things were wrong at once, and only one of them was visible.

## What 0.4.4 changes

The click now picks the window that will hold the file before it edits anything: the current one when it is an ordinary window, otherwise the largest ordinary window on screen. Buffers with a `nofile` or `prompt` type, which is what the tree and its prompt are, are never candidates.

The file is opened in that window, the cursor is placed in it, and the viewport is centred on the line. All three are window-scoped, so they hold even while the tree keeps the keyboard. Moving the keyboard to the file is scheduled for after the tree's first layout, because that layout runs on the same event loop as the click's request and would otherwise take focus straight back.

The visible result is the arrangement the editor column already uses: the tree on the left, the file filling the rest, the caret on the line the link named.

## What stays the same

The address rules from 0.4.3 are unchanged: `#L24`, `#L24-L30`, `:24` and `:24:30` are split off the name, the Host resolves the path against the Session's directory, and the client never touches the filesystem.

The tree is not closed when you open a file. It is a split window, not a popup, and it stays where you left it, at the width you dragged it to.

A stale line still opens the file. `#L900` in a file that has since become 200 lines lands at the end instead of failing.

## How to get it

Run `hulala update` or [install Hulala](/download/). This release also carries everything in [0.4.3, the release that made line-numbered links open the right file](/blog/link-line-numbers-open-the-file/).
