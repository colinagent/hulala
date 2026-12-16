---
slug: paste-screenshots-and-visible-bold-in-editor
title: Paste screenshots into Markdown notes
description: Hulala 0.4.8 saves a clipboard image beside your Markdown note on the Host and inserts the link, and keeps bold text visible without a bold font.
date: 2026-12-16
version: 0.4.8
---

You take a screenshot while writing a note in Hulala's editor column, press `Ctrl-V`, and nothing useful lands in the file. The picture is on the computer in front of you, while the note and Neovim are on the Host, which may be this same computer or a machine reached through `hulala ssh`. Hulala 0.4.8 connects those two sides: the client reads the clipboard image, the Host writes it beside the note, and a Markdown image link appears at the cursor.

## The clipboard is on the wrong machine

The editor column is a real Neovim running on the Host, drawn by the terminal client as a grid. That split is what makes the same window work locally and over SSH. It also means a normal Neovim image-paste plugin is looking at the wrong clipboard in the remote case: `img-clip.nvim` and `clipboard-image.nvim` run `pngpaste`, `xclip` or `wl-paste` on the machine where Neovim runs. The screenshot you just took is not there.

Relying on those tools would also add a per-machine dependency on a desktop session and a helper binary. Hulala already ships a native clipboard helper with the terminal client, so the client reads the image directly and sends its bytes to the Host.

## How paste works in the editor

Put the keyboard in the editor column, open a Markdown file, and press `Ctrl-V` while the clipboard holds an image. The image is sent through the editor channel to Neovim on the Host. Neovim writes it into an `assets/` folder beside the current note, using a timestamp for the name, and inserts the link where the cursor is:

```
assets/20261216-153012.png
![](assets/20261216-153012.png)
```

If a file with that name already exists, the next one gets `-1`, then `-2`, so a quick second paste never overwrites the first screenshot. Insert mode stays active with the cursor after the link, ready for the next sentence. The relative path is computed on the Host from the open buffer, so the link works in a local checkout and in a repository on the other side of an SSH connection. The same bytes and the same request take the same route in both cases.

The default layout follows the `assets/` convention familiar from `img-clip.nvim`, with two settings in `~/.hulala/config/editor/nvim/init.lua` if you want a different folder or filename pattern:

```lua
vim.g.hulala_paste_image_dir = "assets"
vim.g.hulala_paste_image_name = "%Y%m%d-%H%M%S"
vim.g.hulala_paste_image_alt = ""
```

`hulala_paste_image_dir` is resolved relative to the current note unless you give an absolute path. `hulala_paste_image_name` is a strftime template; the extension is added from the image format. `hulala_paste_image_alt` fills the alt text inside `![](...)`, which is empty by default.

Only image content takes this path. If the clipboard holds plain text or a non-image file when you press `Ctrl-V` in the editor, the key is handed back to Neovim unchanged, so visual block and literal insert still behave the way they always did. PNG, JPEG, WebP and GIF are accepted up to 10 MB, matching the paste limit the client already uses for the prompt.

## Why the image is not just a temporary path

The conversation composer already pastes a screenshot as a path in the Host's temp directory. Reusing that path trick in Markdown was tempting because it needs no new route, but it makes a poor note. The OS reclaims the temp directory on its own schedule, and a path under `$TMPDIR` is not portable with the note when it is committed or opened on another machine. Writing a copy beside the Markdown file makes the file self-contained and the relative link meaningful wherever the folder goes.

The other option was to vendor a Neovim plugin and configure an external clipboard command. That keeps the logic in Lua but leaves the local and remote cases on two different paths, and it cannot reach the client's clipboard over SSH. Letting the Host Neovim choose the destination from its own buffer keeps one implementation for both.

## Bold text when the font has no bold face

The same release fixes a smaller but persistent editor problem. Markdown `**text**` is rendered by Neovim with the bold attribute, which a terminal only shows if its font has a real bold face. On a terminal using a single-weight font, concealing the markers leaves the words looking exactly like body text. The fix gives strong text the highlight ink in addition to bold, so the emphasis is visible by colour even when the weight is not. The markers stay faded or concealed, and headings keep their own hues and bands.

## The Session walk stops at the ends

The Session shortcuts (`Ctrl-,` / `Ctrl-.` and the arrow spellings) no longer wrap. Pressing "previous" on the topmost Session, or "next" on the bottom one, leaves the open Session where it is. In a long rail, one extra press used to jump you from one end of the list to the other; now the ends are simply the ends.

## What still does not happen

The editor still does not draw the image pixels inline in the buffer. The inserted text is a normal Markdown image link; `render-markdown.nvim` leaves image rendering to other plugins, and the editor column has no inline image layer. The paste saves a copy, not a link to the original screenshot. And the shortcut is `Ctrl-V`, not the terminal's own `Cmd-V` paste menu, because the client needs to read the clipboard before the terminal turns it into text.

Run `hulala update` or [install Hulala](/download/) to get 0.4.8. The previous release, [0.4.7, moved dialogs and completion into the composer dock](/blog/dialogs-in-the-composer-dock/).
