---
slug: link-line-numbers-open-the-file
title: A link with a line number opens the file
description: Hulala 0.4.3 splits #L8-L14 and :24 off a clicked link, so the Host is asked about the file itself and the editor lands on that passage.
date: 2026-12-04
version: 0.4.3
---

If clicking `notes/a.md#L8-L14` in Hulala's conversation did nothing but print that no such file exists, 0.4.3 is the fix. The line is no longer part of the name: the Host is asked about `notes/a.md`, and the editor opens at line 8.

## The line was never part of the name

An answer from an agent that has been writing files reads like this:

```
见 [analysis-20261203.md](复盘/analysis-20261203.md#L8-L14)
```

The `#L8-L14` is where the interesting table sits. GitHub renders it that way, the editor writes `a.md:12` and `a.md:12:5` the same way, and the Web client of the same Session resolves both. The terminal client treated the whole string as one filename, so the Host was asked for `复盘/analysis-20261203.md#L8-L14`, answered "no entry exists at that path", and the click ended there. The file was on disk the whole time.

That is a link-parsing bug with a misleading error: the notice named a path that looks almost right, so the reasonable conclusion was that the agent had written a bad link.

## One address grammar for both clients

0.4.3 resolves a link the way the Web client does, because it is the same link:

- `#L24` and `#L24-L30` name a line and a range. A range opens at its first line.
- `:24`, `:24-30` and `:24:5` are the same thing written the way editors write it. The column is consumed and not selected.
- A fragment that is not a line (`#install`) opens the file at the top; an impossible line (`#L0`) does the same rather than refusing the click.
- Percent-encoded names are decoded once: `docs/a%20b.md` and `%E5%A4%8D%E7%9B%98/a.md` reach the Host as the names the filesystem actually holds.
- A `file:///path` URL is the path it carries, resolved by the Host like every other path. A `file:` URL naming another machine is refused, because this attachment cannot answer for that machine's disk.

Fragments on `http` and `https` links are untouched. `https://example.com/a#L8` is still a URL to the browser in front of you.

## The file still belongs to the Host

Nothing about the ownership changed, which is why the fix is small. The client still does not look at the filesystem: it takes the location off the address, asks the Host's `workspaceFiles` service to resolve the remaining path against the Session's directory, and opens the canonical absolute path the Host answered with.

The line then travels beside the path, as a second argument to the same call that opens the buffer in the Host's Neovim. Not typed into an Ex command, where a `%` or a `#` in a filename means something else. The line is clamped to the buffer: a reference to line 900 in a file that has since been shortened opens the file and lands at its end, instead of failing with an error nobody reads.

Over SSH the same click works, and it is the same click: the Host is the far machine, so the path, the existence check and the editor are all on that side.

## What still does not work

A link that names the wrong relative path still fails, and 0.4.3 does not guess. If the agent writes `[analysis](analysis-20261203.md)` while the file is in `复盘/`, there is nothing to resolve it against; the notice names the path the Host looked for, so the mismatch is at least visible.

Clicking needs a terminal that forwards OSC 8 hyperlinks. Ghostty, kitty, WezTerm, iTerm2, Warp and Windows Terminal do; a plain tmux without `hyperlinks` and Terminal.app do not, and there a link is styled text you can copy but not click.

Directories and binary files still go to the editor column, where Neovim decides what to do with them.

To get it, [install Hulala](/download/) or run `hulala update`. The previous release, [0.4.2, gave Ctrl-F back to the composer](/blog/ctrl-f-moves-the-cursor-again/).
