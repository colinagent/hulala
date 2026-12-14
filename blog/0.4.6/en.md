---
slug: plugins-and-computer-use-in-the-terminal
title: Plugins and computer use in the terminal
description: Hulala 0.4.6 adds a /plugins settings page for built-in Host plugins, lets you enable Computer use on macOS, and bundles the Telegram and Lark bot by default.
date: 2026-12-14
version: 0.4.6
---

If you wanted to turn Computer use on without opening a browser, or wondered why the chat bot needed its own install command, 0.4.6 moves both into the terminal client. `/plugins` is the settings page, and `@colinagent/hulala-bot` is now part of the default Host.

## One page for the settings the Host already owns

Type `/plugins` in the composer. The dialog lists five built-in Host plugins: Subagent, Web search and fetch, Agent loop, Shell, and Computer use. Each row opens the same settings the official Web settings page reads from the Host profile. A fresh profile shows the upstream defaults, not a second set of values maintained by the terminal.

The terminal page does not invent a parallel configuration file. It calls the Host's settings describe and mutate operations, reads the resolved values, and submits path-addressed edits with the section's current revision. If another client changes the same section first, the write is refused rather than overwriting the newer value.

Editing follows the rest of the terminal interface. `Enter` opens a section or toggles a switch, blank numeric input resets a field to its default, and `r` rereads the Host values. Subagent model selection stages the enable switch, allowed model routes, and default route together before one save, so the Host never receives an enabled selector with an empty allow list. The page covers Subagent depth and parallelism limits; web search and fetch providers, DeepSeek API result count and billing mode; the Agent loop parallel-tool cap; Shell timeout and output limits; and the Computer use switches.

## Computer use stays off until you turn it on

The default is unchanged from upstream: Computer use is off. Open Plugins, choose Computer use, and toggle Enable computer use. On macOS the Host then loads the bundled native provider, and the page shows the permission state it reports:

```
Accessibility       Not allowed
Screen Recording    Not allowed
Helper application  DSH Computer Use.app
```

The provider cannot operate applications until both macOS permissions are granted. `Enter` on a permission row asks the Host to run the native permission guide, and `o` opens System Settings for that row. After granting permission, the Computer use tools become available to the Session; in the standard presets the visible tool is `cua_run_code`. Requests to control an application still arrive through the Session's ordinary approval cards, and `blockSystemInput` remains available when you want the agent to see the screen without taking over the mouse and keyboard.

No extra service or port appears on your machine. The native provider is part of the Host process that already runs the Session, and the terminal only reads and edits the settings section over the connection it already has.

## The chat bot stops being a separate install

`@colinagent/hulala-bot` version `0.3.26` is now bundled with Hulala and linked into the default `tui` Host profile automatically. You no longer run `hulala install bot`, and you do not add the package by hand. Updates to Hulala update the bundled copy with it.

A fresh Host still has no Telegram or Lark credentials, so the bot row stays disabled until its configuration file exists. That keeps `/health` clean on a new installation instead of reporting a failed plugin. Write the config once:

```sh
hulala plugin --profile tui exec hulala-bot --init
```

Then restart the Host with `hulala host stop` and `hulala host start`. Telegram uses long polling and Feishu or Lark uses its own long connection, so nothing starts listening on a local port. Tokens and app secrets stay in the operating system keychain; the config file holds references and allow lists. Each chat mounts one Session, approvals arrive as buttons, and `/cwd`, `/switch`, and `/tasks` work from the chat side as well.

## DeepSeek Harness 0.3 underneath

This release moves the embedded DeepSeek Harness from `0.2.2-rc.5` to `0.3.0-rc.2`, and the client carries the upstream skills and tools rather than copying them. The skill catalog now includes `dsh-doc`, `dsh-upgrade-plugin`, and `office`; the standard presets expose read-only `cordis_inspect`, `plugin_manager`, document tools, goals, schedules, subagents, and the Cordis preset. `GET /api/startup` reports the official MCP manager's configured servers together with Hulala's directory-scoped bridge, `@colinagent/dsh-mcp`, which reads `~/.agents/mcp.json` and `<cwd>/.agents/mcp.json`.

The upgrade also raises the Node.js floor to `24.22.3`, follows the new Connection and WebServer authentication seams, and regenerates the local patch for the subprocess runner. The separate Creator mode toggle from earlier releases is gone. DeepSeek Harness 0.3.0 makes the inspect registry part of the standard preset startup, and disabling its host row prevented every standard Session from starting.

## What still needs you

Computer use is not usable until you grant Accessibility and Screen Recording on macOS, and the settings page is truthful about that state rather than hiding the failure. The terminal `/plugins` page covers the five built-in plugin settings listed above; it is not a second Web workbench, and screens that exist only in the browser settings UI are not redrawn here.

Custom Host plugins still use `hulala plugin --profile tui add <package>`, and the bot still needs its credential configuration and allow list. Running `hulala update` cannot supply permissions or tokens for you.

Get this release with `hulala update` or [install Hulala](/download/). The previous release, [0.4.5, organized the Session rail by folder](/blog/a-session-list-that-knows-its-folder/), explained the directory-based Session list.
