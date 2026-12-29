---
slug: markdown-images-in-terminal-editor
title: Render Markdown images in the terminal editor
description: Hulala 0.4.12 draws local Markdown images inside its Neovim editor column on Kitty and iTerm2 terminals, for local and SSH Hosts.
date: 2026-12-29
version: 0.4.12
---

If you write Markdown notes in a terminal editor, a line like `![](assets/screenshot.png)` stays text. Hulala 0.4.12 shows the picture inline in the editor column when your terminal speaks the Kitty or iTerm2 graphics protocol, and keeps the Markdown source everywhere else.

## Paste an image and see it

Open a Markdown note in the editor column (`Ctrl-G` or `/editor`) and press `Ctrl-V` with an image on your clipboard. Hulala saves the file beside the note as `assets/20261229-204041.png` (the name is a timestamp, and you can change the folder and template with `g:hulala_paste_image_dir` and `g:hulala_paste_image_name`), inserts the Markdown link at the cursor, and draws the image under that link right away.

Links you write yourself work the same way. The editor resolves them relative to the note's own directory, reads the PNG, JPEG, GIF or WebP header for the pixel size, and fits the picture into the width of the column: at most 60 columns and 20 rows, assuming a 9×18 cell. Files up to 10 MB are previewed. Non-PNG images are converted for the Kitty protocol by the PNG converter the transcript already uses.

A standalone link line is hidden while its picture is drawn, so the image takes the row the Markdown used to occupy. Put the cursor back on that line, or enter insert mode, and the source returns while the picture stays below it. A link on the very last line of a file keeps its source visible with the picture underneath, because the image rows need a line to hang from. Text on the same line as a link keeps its source as well.

## Which terminals can draw it

The client paints the picture, not Neovim, so the graphics protocol has to be supported by the terminal you are looking at. Kitty graphics works in Ghostty, kitty, WezTerm and other terminals that implement it; iTerm2's protocol works in iTerm2. Inside tmux, and in Terminal.app, the editor leaves the link as plain Markdown. Those terminals reserve no blank rows and send no image bytes, and an image line stays readable text instead of turning into an empty line.

## How the bytes reach the window

Neovim runs on the Host, which may be this machine or a machine at the far end of `hulala ssh`. It knows which buffer line holds a link and how many rows the picture needs, so it sends placeholder rows and a small list of paths to the terminal client. The client does not read your disk for the path: it asks the same Host for the bytes through the Session's workspace files route, which confines reads to the Session's workspace and applies its size limits. Remote Hosts therefore behave exactly like local ones.

The client swaps each marked block for a Kitty placement (or an iTerm2 image). When you scroll so the top of a picture leaves the viewport, the visible part is cropped with a Kitty source rectangle instead of disappearing. If a file is missing, unreadable, outside the workspace, or cannot be decoded, the line falls back to its Markdown source. Nothing about the document changes; the preview is only a view.

## What still does not work

Links that point at `http://` or `https://` addresses are left alone, and so are paths outside the Session's workspace. Only local PNG, JPEG, GIF and WebP files are drawn; SVG and PDF are not. There are no per-image size or caption controls beyond the Markdown link itself, and a terminal that offers neither graphics protocol gets the source, never a reserved blank block.

## The rest of 0.4.12

The footer now carries more of the context in one line: the open directory's Git branch moved from the Session rail to the left side, the context, speed, token and cache-hit readings sit in the middle with the model and thinking level, and the rotating usage hint stays on the right. The whole-log cache-hit share joined the footer as well.

The editor's file tree also stopped painting untracked files, dotfiles, picker paths and its result counter in the near-invisible border ink. Git statuses and its own text now use readable colours, and the row under the keyboard uses ink instead of a filled band.

Hulala 0.4.12 carries DeepSeek Harness 0.4.0-rc.1, the current stable release, with Cordis 4.3.0. The bundled directory-scoped MCP bridge (`@colinagent/dsh-mcp` 0.2.2) and chat bot (`@colinagent/hulala-bot` 0.3.28) were rebuilt against the same DSH release, and Session content search now reads results from DSH's streamed `session/searchStream` endpoint.

[Install Hulala from the download page](/download/) to pick up 0.4.12, or run `hulala update` on an existing install. The [0.4.11 release note about the Git branch in the rail](/blog/git-branch-in-session-rail/) covers the previous update.
