---
slug: a-session-list-that-knows-its-folder
title: A session list that knows its folder
description: Hulala lists the agent Sessions of the directory you are working in first, and folds every other project under one row in the rail.
date: 2026-12-07
version: 0.4.5
---

AI agent Sessions from every project, all in one list: to get back to the terminal client you were typing in ten minutes ago, you scroll past yesterday's website work. Hulala's rail lists the Sessions of the directory you are in first and folds every other project under one `all` row.

## The first row is a directory

The rail is the left column, 18 to 24 columns wide. Its first line is a path, not a heading: `~/note/projects/hulala`, written with `~` for home and cut between segments when the column is narrow (`…/projects/hulala`), so a long path loses its head and keeps the part that tells folders apart. Under it come the filter box, a `+ new session` row, and then the list.

```
~/note/projects/hulala
> search
+ new session
⠋ approval card copy  1m
  rail, grouped by d… 3m
  file tree focus     2h
▸ all
```

Each row is a marker, a title, and how long ago it moved. A running Session turns a braille spinner; a Session waiting for your approval keeps a `!` in that column instead, because the spinner says "busy" and the `!` says "this one is asking you something". The time on the right is relative: `now`, `5m`, `3h`, `2d`, `4mo`, `1y`. The Session you have open is marked by the colour of its title and nothing else, so the column stays quiet when nothing is happening.

The last row is `▸ all`. Folded, it is the only line that mentions other directories. Unfold it and the rest of the Host's Sessions appear under the directory's page, newest first.

## A Session has a directory before it has a title

`hulala` starts a Session in the directory you ran it from. That is the fact the rail is built on, and it is why the head of the column follows the Session and not your shell: you can `cd` somewhere else in another tab and the rail still shows where the open conversation lives.

Open a Session from another folder out of `all` and the rail moves with you: the header becomes that path, that folder's Sessions become the page, and the one you left joins the folded rest. The editor and terminal columns restart on the switch, because a column was opened on a tree that another Session owns.

The unit is the working directory, not the repository. `hulala` started in `apps/server` and in `apps/cli` are two folders in the rail even though they share one git remote, and that is the right default: they are two jobs, with different files open and different tests to run.

`/resume` is the same idea as a dialog: two tabs, Current folder and All folders, `Tab` to move between them, typing that filters on the directory and the id, and `Ctrl-F` when you want the Host to search conversation content rather than titles.

## Why not tags, or a list sorted by time

Recency is correct inside one directory and useless across ten: the newest Session in the wrong repository still sits above the one you want. Tags would work, and we did not add them, because they are a second thing to maintain for a fact the Session already carries. Search as the only index is worse than either, because it turns every switch into a recall exercise: you have to remember a word from a title before you can go back to work.

So the directory is the index, recency orders what is inside it, and the filter narrows it. The filter also stays inside the current directory while `all` is folded, which is deliberate: a query typed at one folder should not quietly answer with another project's Session. Unfold `all` and the same query searches the whole Host.

## Where the page ends

The current directory shows up to 30 rows, then a `↓ More · 7` row inside the scroll, one line past the page. A running Session, the open one, or one with a pending approval that sits past that page pulls the limit out to include itself, up to 50, so a background turn or a parked approval is never hidden under a fold. Open a section longer than 30 rows and that row becomes `↑ Less`. A filter shows every match instead of a page, because typing is already a request for all of them.

`Ctrl-,` and `Ctrl-.` open the previous and next Session in the rail's order: this directory first, then every other directory, each newest first. The order does not depend on the fold, so the keys keep walking while the rail shows one folder, and they wrap at both ends. Other spellings exist (`Ctrl-Up`, `Ctrl-Down`, `Shift-Cmd-Up`, `Shift-Cmd-Down`) for terminals that do not report the punctuation.

## What it does not do

There is no `/cd`. A directory earns its place by having a Session, so you start `hulala` in the folder once and it is there afterwards; the rail never invents a working directory for you. There is no tree of directories either, only two sections: this folder, and the rest. `all` carries no count, so it says other Sessions exist without saying how many.

The column also needs width. It takes 15% of the terminal, at least 18 and at most 24 columns, and when the frame cannot spare it that many columns it reports `the Session rail needs a wider terminal; close the editor column first` rather than squeezing titles into three letters. At 24 columns a long title still ends in an ellipsis; the marker on the left and the time on the right are what keep the row readable at that width.

## Using it

`Ctrl-D` hands the keyboard to the rail, and puts the rail away when it already has it. Arrows or `j`/`k` move, Enter opens, `n` starts a Session in this directory, `/` filters, `r` rereads the Host's list, `→` unfolds `all`, `←` folds it back. `/keys` prints the bindings your client is actually using, which stays true after you edit `keybindings.json`.

Run `hulala update` or [install Hulala](/download/). This release also fixes an update that could end in `belongs to another program` when a `HULALA_HOME` was left in the environment. If you are new to the client, [0.4.4 stopped a clicked file from opening behind the file tree](/blog/the-file-opens-in-front-of-the-tree/).
