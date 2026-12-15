---
slug: dialogs-in-the-composer-dock
title: Dialogs that stay in the composer dock
description: Hulala 0.4.7 moves terminal dialogs and slash-command completion into the composer dock, and fixes the Computer use and web provider settings in /plugins.
date: 2026-12-15
version: 0.4.7
---

A terminal AI agent popup in the middle of the screen hides the conversation you were reading and lands in a different place from the input. Hulala 0.4.7 moves dialogs and the `/` completion menu into the composer dock, so the answer stays where you were already typing.

## The composer becomes the dialog

Open `/plugins`, `/help`, the command palette with `Shift-Cmd-K`, `/language`, or a remote and update confirmation. Each one now replaces the input box instead of floating over the transcript. A full-width rule above the title and another below the footer mark the panel, the same way the rest of the terminal frame is divided. There is no side border and no centered rectangle.

The completion menu follows the same rule from the other direction. Previously a `/` typed at the start of the input opened a menu above the composer, over the last lines of the conversation. Now the five-row menu sits directly below the input box, inside the composer block, exactly where a terminal editor puts it. `Up` and `Down` still move through the matches, `Tab` accepts the highlighted command, and `Enter` submits it. The wheel and mouse hit testing moved with the menu, so clicking a row in its new position selects that row rather than the transcript behind it.

Approvals, questions, the Session picker, and the unsaved-buffer confirmation were already docked or now use the same ruled panel. The transcript stays visible above the panel, and the dock grows by the card's own height instead of covering the screen. When a dialog closes, the keyboard returns to the rail or column that held it before the dialog opened, not always to the composer.

## What it looks like in practice

A small terminal makes the difference obvious. Before 0.4.7, opening `/plugins` in a 100-column window drew a box in the middle of the frame; the command menu could cover the last assistant message while you were choosing a command. Now the dock takes the place of the input line:

```
────────────────────────────────────────
Built-in plugin settings › Computer use
...
────────────────────────────────────────
↑↓/Ctrl-N/P move · Enter edit/permission · Esc back
────────────────────────────────────────
```

The panel has to fit the terminal height. The body reserves rows for its title, footer, the status band, and at least one transcript row; a short terminal drops trailing detail rows instead of hiding the footer or pushing the bottom rule off screen. At narrow widths labels are clipped with an ellipsis and values stay inside the panel width. The same bounds cover `/plugins` lists, the key reference in `/help`, the command palette, and question cards.

## Why not keep the centered box

A centered modal is easy to implement and wrong for a terminal that already has a permanent input position. It hides the context above it, moves the reader's eye away from the line they were editing, and makes the wheel and click targets disagree with what is under the pointer. Shrinking the box does not fix that; the popup still competes with the transcript for the middle of the screen.

Putting the dialog in the composer also matches the interaction model the client already uses for `/model`, `/login`, and `/permission`. Those selectors borrowed the dock from the beginning. Extending the same slot to every client dialog means one focus rule, one height budget, and one visual language instead of two kinds of overlays with different escape behavior. The alternative was to render separate overlay copies of every panel; we rejected it because a second layout path drifts from the composer and makes every new dialog twice as much work.

## The settings fixes that came with it

`/plugins` gets several corrections in this release. The three Computer use preference switches read a block flag where `true` means Off, then passed an already inverted value into a helper that inverted it again. Every press reported Saved while writing the old value back. Allow requests to use the system mouse and keyboard, Show live previews, and Show operation animations now flip the stored flag correctly.

The page also reads the native provider's effective system-input policy through the Host instead of trusting only the profile value. If a provider pins `blockSystemInput`, the row shows `Off · fixed by provider config` and refuses edits; if the provider has no system-input route, the row is hidden. On macOS, pressing Enter on an allowed Accessibility or Screen Recording row opens System Settings for review, while pressing it on a missing permission requests the native permission guide.

Web search and fetch settings follow the official behaviour more closely too. The provider menus list the built-in providers first in the official order, keep Automatic when the deployment composes no provider, and clear the stored override when you pick Automatic or the composed provider itself. Billing menus clear an override the same way, and a capability with a configured endpoint URL or API key reference shows `set by endpoint config` instead of offering a menu that cannot change the effective value.

## What still needs you

A frame without a composer still has no dock. If you hide the conversation with `/chat`, or use a Neovim-only layout, a blocking dialog falls back to a bottom overlay so it remains answerable. The dock also consumes vertical space from the transcript while it is open; on a very short terminal the panel shows fewer rows rather than shrinking below the point where its footer is readable.

Computer use still depends on macOS permissions you grant in System Settings, and the terminal `/plugins` page still covers the five built-in settings groups rather than every screen in the official Web workbench. Custom Host plugins continue to install through `hulala plugin --profile tui add <package>`.

Run `hulala update` or [install Hulala](/download/) to get 0.4.7. The previous release, [0.4.6, added the `/plugins` page and enabled Computer use from the terminal](/blog/plugins-and-computer-use-in-the-terminal/).
