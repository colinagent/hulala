/**
 * The `hulala` skill: what this product is, written for the model that runs in it.
 *
 * A session's system prompt is deliberately short — the identity line and the
 * tool guidance that DSH owns. Everything a reader needs to answer questions
 * *about* Hulala (the projects, the state layout, the commands, every shortcut)
 * would be noise there, so it ships as a skill instead: DSH's skill provider
 * discovers `~/.agents/skills/hulala/SKILL.md`, lists it in the catalog, and the
 * model loads the body only when a question calls for it.
 *
 * The file is generated, not authored on the user's disk. The Host rewrites it on
 * start whenever the rendered text differs, which is how the version and the
 * tables here stay in step with the release — see `managedSkill.ts`. That makes
 * this module the single source of the skill's text, and it stays pure (no
 * `node:fs`, no environment) so a test can compare it with the client's own
 * command and keymap tables.
 *
 * `tests/hulalaSkillContract.test.ts` is that comparison: every command and every
 * default binding the client defines must appear here, with the keymap's own
 * labels. Adding a command or rebinding a default fails the build until this
 * table follows.
 *
 * @module hulala-server/skills/hulala-skill
 */

/** One default binding, as the client prints it. */
export interface SkillShortcut {
  /** Keymap action id — also the key `keybindings.json` uses. */
  readonly action: string
  /** The default chords, already formatted the way the terminal prints them. */
  readonly keys: string
  /** What the action does, in the client's words. */
  readonly description: string
}

/** Every binding the client defines out of the box, in the client's order. */
export const HULALA_SHORTCUTS: readonly SkillShortcut[] = [
  { action: 'app.quit', keys: 'Ctrl-Q', description: 'quit: the window closes, the Host keeps running' },
  { action: 'app.interrupt', keys: 'Esc', description: 'cancel the running turn; twice on an idle composer, pick a Session' },
  { action: 'app.cancel', keys: 'Ctrl-C', description: 'clear the draft, then cancel the turn; twice quits' },
  { action: 'app.thinking', keys: 'Shift-Tab', description: 'cycle the thinking level' },
  { action: 'app.dequeue', keys: 'Alt-↑', description: 'take queued messages back into the composer' },
  { action: 'app.pasteImage', keys: 'Ctrl-V', description: 'paste clipboard text or a file path into the prompt, or an image beside the note in the editor' },
  { action: 'app.expand', keys: 'Ctrl-O', description: 'expand or collapse every detail row' },
  { action: 'app.interactions', keys: 'Alt-G', description: 'reopen the question this Session is waiting on' },
  { action: 'app.redraw', keys: 'Cmd-L / Ctrl-Shift-L', description: 'redraw the frame' },
  {
    action: 'session.previous',
    keys: 'Ctrl-, / Ctrl-↑ / Shift-Cmd-↑ / Ctrl-Shift-↑',
    description: 'open the previous Session in the rail order',
  },
  {
    action: 'session.next',
    keys: 'Ctrl-. / Ctrl-↓ / Shift-Cmd-↓ / Ctrl-Shift-↓',
    description: 'open the next Session in the rail order',
  },
  { action: 'panel.rail', keys: 'Ctrl-D', description: 'go to the Session rail, or put it away' },
  { action: 'panel.chat', keys: '', description: 'go to the conversation, or put it away (/chat; it has no key of its own, because Ctrl-F is the composer\'s forward-char)' },
  { action: 'panel.terminal', keys: 'Ctrl-T', description: 'go to the terminal column, or put it away' },
  { action: 'panel.editor', keys: 'Ctrl-G', description: 'go to the Neovim column, or put it away' },
  { action: 'panel.focusLeft', keys: 'Ctrl-;', description: 'move the keyboard one panel left' },
  { action: 'panel.focusRight', keys: "Ctrl-'", description: 'move the keyboard one panel right' },
  {
    action: 'panel.editorOnly',
    keys: 'Ctrl-Shift-G',
    description: 'Neovim only: hide the rail and the conversation; press again to restore',
  },
  { action: 'panel.commands', keys: 'Shift-Cmd-K / Ctrl-Shift-P', description: 'open the command palette' },
  {
    action: 'panel.dividerLeft',
    keys: 'Ctrl-Shift-← / Ctrl-Shift-[ / Ctrl-Cmd-[',
    description: 'move the divider beside the focused column left',
  },
  {
    action: 'panel.dividerRight',
    keys: 'Ctrl-Shift-→ / Ctrl-Shift-] / Ctrl-Cmd-]',
    description: 'move the divider beside the focused column right',
  },
]

/** One client command the skill documents. */
export interface SkillCommand {
  /** The word after `/`. */
  readonly name: string
  /** How it is written, including its argument and aliases. */
  readonly usage: string
  /** What it does, in the client's words. */
  readonly description: string
}

/** Every command the client registers, in the order `/help` lists them. */
export const HULALA_COMMANDS: readonly SkillCommand[] = [
  { name: 'help', usage: '/help', description: 'show commands' },
  { name: 'sessions', usage: '/sessions', description: 'list and switch Sessions' },
  { name: 'new', usage: '/new', description: 'start a new Session in this directory' },
  { name: 'resume', usage: '/resume [id]', description: 'pick or open a saved Session' },
  { name: 'model', usage: '/model [provider/model]', description: 'select the model' },
  { name: 'thinking', usage: '/thinking [level]', description: 'set the thinking level' },
  {
    name: 'permission',
    usage: '/permission',
    description: 'switch this Session\'s permission preset; Ctrl-S also stores it as the default',
  },
  { name: 'login', usage: '/login [provider]', description: 'add a provider API key' },
  { name: 'rename', usage: '/rename <title> (alias /name)', description: 'rename the current Session' },
  { name: 'cancel', usage: '/cancel', description: 'cancel the running turn' },
  { name: 'status', usage: '/status', description: 'show Session and turn state' },
  { name: 'plugins', usage: '/plugins', description: 'open built-in plugin settings' },
  { name: 'changelog', usage: '/changelog [version|all]', description: 'show what changed in this release' },
  { name: 'editor', usage: '/editor', description: 'go to the Neovim column, or put it away' },
  {
    name: 'terminal',
    usage: '/terminal (alias /shell)',
    description: 'go to the built-in terminal column, or put it away',
  },
  { name: 'nvim', usage: '/nvim', description: 'Neovim only: hide the rail and the conversation' },
  { name: 'rail', usage: '/rail', description: 'go to the Session rail, or put it away' },
  { name: 'chat', usage: '/chat', description: 'put the conversation away (it has no key of its own)' },
  {
    name: 'commands',
    usage: '/commands (alias /palette)',
    description: 'open the command palette from anywhere',
  },
  { name: 'keys', usage: '/keys', description: 'show the key bindings, then reload the file' },
  { name: 'reasoning', usage: '/reasoning', description: 'cycle reasoning display mode' },
  { name: 'clear', usage: '/clear', description: 'clear the transcript' },
  { name: 'update', usage: '/update', description: 'install the newer release and restart' },
  {
    name: 'restart',
    usage: '/restart',
    description: 'reopen this window on the installed release, resuming the Session',
  },
  {
    name: 'remote',
    usage: '/remote [ssh-host|local]',
    description: 'attach this window to a Host on another machine, or come back to this one',
  },
  { name: 'language', usage: '/language [en|zh-CN]', description: 'change the interface language' },
  {
    name: 'create-auto-task',
    usage: '/create-auto-task [requirements]',
    description: 'create a scheduled task (fills the requirements draft)',
  },
  { name: 'quit', usage: '/quit (alias /exit)', description: 'detach (the Host keeps running)' },
]

/**
 * One Markdown table cell.
 *
 * A command's usage contains alternatives (`/changelog [version|all]`), and an
 * unescaped pipe ends the cell in every GFM table renderer — including the
 * terminal client's. The backslash stays outside the code span, where the pipe
 * is escaped and still drawn literally.
 * @param text - the cell's text.
 * @returns the same text, table-safe.
 */
function cell(text: string): string {
  return text.replaceAll('|', '\\|')
}

/**
 * Render the managed skill for one release.
 *
 * The version is written twice on purpose: as a YAML field so a reader (and the
 * Host's own writer) can tell which release generated the file, and in prose so a
 * model quoting the document says which Hulala it describes.
 * @param version - the running Hulala release, e.g. `0.3.39`.
 * @returns the complete `SKILL.md` text, newline-terminated.
 */
export function renderHulalaSkill(version: string): string {
  const commands = HULALA_COMMANDS
    .map(command => `| \`${cell(command.usage)}\` | ${cell(command.description)} |`)
    .join('\n')
  const shortcuts = HULALA_SHORTCUTS
    .map(shortcut => `| \`${cell(shortcut.keys)}\` | ${cell(shortcut.description)} |`)
    .join('\n')
  return `---
name: hulala
description: What Hulala is and how to use it.
metadata:
  hulala-version: "${version}"
  generator: hulala-host
---

# Hulala

Hulala is a local-first AI coding agent that runs in the terminal. This document
is generated by Hulala v${version}: the Host rewrites it when the installed
release changes, so edits here are replaced. Read it before answering questions
about Hulala, its configuration or its shortcuts, and answer in the user's
language.

## What Hulala is

- The **terminal client** is the product surface: the conversation, the Session
  rail, a built-in terminal column and a Neovim column in one window.
- One **Host** daemon owns one state root and does the work — agent loop, tools,
  editor and terminal processes. The client attaches over loopback HTTP/WebSocket
  and **detaches** on quit: closing the window never stops the Host or a running
  turn. Only \`hulala host stop\`, \`hulala update\` or \`/restart\` stops it.
- It is local-first: no account, no cloud, no sync, no multi-tenancy. A remote
  Host is the user's own machine reached over SSH (\`/remote <ssh-host>\`).
- Platforms: macOS (Apple silicon and Intel) and Linux (x64 and arm64). There is
  no Windows build.

## Hulala and DeepSeek Harness

- **DeepSeek Harness (DSH)** is the agent runtime: the Cordis tree, the agent
  loop, the tools, the prompt registry and the Session store. Hulala composes
  published \`@deepseek-ai/dsh*\` packages. It is not a fork of DSH and ships no
  patched copy of it.
- Hulala boots DSH's own \`web\` profile bundles (\`@deepseek-ai/dsh-base\` and
  \`@deepseek-ai/dsh-web-app\`), so DSH's official tools, skills and agent presets
  arrive with that composition. The Host profile patch changes only three
  upstream rows: DeepSeek's plugin inventory and session-log upload are off, and
  \`harness-dev-context\` (the Web-UI prompt about developing DSH itself) is off.
- Hulala adds one assembly plugin on that same context (\`hulalaHost\`): the
  authenticated HTTP/WebSocket carrier, the terminal/editor/git/paste surfaces,
  the directory-scoped MCP bridge and the optional chat-bot plugin.
- Hulala **is not** DeepSeek Harness and **is not** DeepSeek the model provider.
  When asked who you are, answer Hulala. Which model answers is the Session's
  model selection, not this document.
- A product difference is never an edit to \`node_modules\` or to the generated
  profile: it is a Host plugin on DSH's public seams. Do not "fix" Hulala by
  editing an installed package; the next update replaces it.

## Official DeepSeek Harness prompts, skills and plugins

- The skill catalog lists the official skills beside this one; load them when
  their descriptions match the task:
  - \`dsh-doc\` — facts about the installed DSH version and how to design,
    build, install, enable or debug a DSH plugin, bundle, MCP connection, agent
    preset, tool or skill; it also owns the upgrade references.
  - \`dsh-upgrade-plugin\` — diagnose and fix installed DSH plugins that stopped
    loading after a DSH upgrade.
  - \`office\` — create, read, edit, render, convert and validate Word,
    PowerPoint, Excel and PDF files; loading it enables \`document_render\`,
    \`document_convert\` and \`document_recalculate\`.
  - Other entries come from the project, the user, or installed bundles. Load
    them with the \`skill\` tool rather than reading their files by hand.
- The standard and cordis presets include DSH's official read-only
  \`cordis_inspect\` runtime inspection tool. The standard, PTC and cordis presets
  include \`plugin_manager\` for the Host profile's bundles and plugin rows;
  \`plugin_manager\` changes need danger-full-access or approval and affect the
  whole profile. Use the official tools; Hulala does not reimplement them.
- MCP servers have two sources: DSH's official \`mcp-manager\` (the profile's
  \`servers\` settings and plugin registrations, global to the Host) and Hulala's
  bundled directory-scoped \`@colinagent/dsh-mcp\` bridge, which reads
  \`~/.agents/mcp.json\` and \`<cwd>/.agents/mcp.json\` and mounts servers per
  Agent. \`GET /api/startup\` reports the union.
- Host commands such as \`/compact\`, \`/goal\`, \`/feedback\` and \`/export\`
  come from the mounted rows and the open Session's preset, so list the catalog
  with \`/\` before claiming one is absent.
- \`/plugins\` opens Hulala's terminal plugin settings page over the Host's own
  settings sections: Subagent limits and model selection, web search/fetch
  providers, the Agent loop parallel-tool cap, Shell limits, and Computer use.
  Computer use is off by default like upstream; enabling it loads the native
  provider, and the same page shows macOS Accessibility and Screen Recording
  status and can request either permission.

## The projects

| Project | What it is | Repository | License |
| --- | --- | --- | --- |
| Hulala | The terminal client, the Host, the runtime composition, shared contracts and the website | https://github.com/colinagent/hulala | GPL-3.0-only |
| hulala-bot | Bundled Host plugin that mounts Telegram and Lark conversations to Sessions and renders approvals on both channels; its row stays disabled until configured (\`hulala plugin --profile tui exec hulala-bot --init\`) | https://github.com/colinagent/hulala-bot | GPL-3.0-only |
| dsh-mcp | Directory-scoped MCP servers for DSH: reads \`~/.agents/mcp.json\` and \`<cwd>/.agents/mcp.json\` and mounts each server only in the workspace that declares it (npm \`@colinagent/dsh-mcp\`) | https://github.com/colinagent/dsh-mcp | MIT |
| DeepSeek Harness | The upstream agent runtime Hulala is built on | https://github.com/deepseek-ai/deepseek-harness | MIT |

## Exploring the source

The public repositories above may be cloned into a temporary directory when the
answer is in the code rather than in this document — and it usually is, for
anything about a flag, a default or an internal behaviour:

\`\`\`sh
tmp=$(mktemp -d) && git clone --depth 1 https://github.com/colinagent/hulala "$tmp/hulala"
\`\`\`

Read what you cloned; do not modify it, do not clone into the user's working
directory, and clean up only what you created. Hulala's release tooling and
credentials are private and are not in these repositories: do not look for them,
and do not ask the user to expose them.

## Where Hulala keeps its state

\`~/.hulala\` is the state root; the paths below are relative to it.

| Path | Contents |
| --- | --- |
| \`config/client.json\` | Terminal client preferences |
| \`config/keybindings.json\` | Key bindings (JSON; \`/keys\` shows what is in force) |
| \`config/tui/plugins.json\` | Built-in panel configuration |
| \`harness/\` | \`DSH_HOME\`: profiles, Sessions, credentials, attachments, storages |
| \`harness/profiles/tui/\` | The Host's DSH profile — generated, never hand-edited |
| \`logs/\`, \`cache/\`, \`transfers/\`, \`runtime/\`, \`bin/\` | Logs, caches and uploads, runtime bundles, Hulala-owned binaries |

- The user Workspace root is \`~/hulala-workspace\`, whose default Workspace is
  \`~/hulala-workspace/workspace\`.
- Provider credentials belong to the provider's own store, including
  \`harness/.credentials.yaml\`. Never copy a token into settings, prompts or logs.
- Skills are discovered in priority order from \`<projectRoot>/.dsh/skills/\`,
  \`<projectRoot>/.agents/skills/\`, DSH's packaged skills, \`harness/skills/\` and
  \`~/.agents/skills/\`; each skill is \`<name>/SKILL.md\` or \`<name>.md\`. This
  document is generated at \`~/.agents/skills/hulala/SKILL.md\`.
- MCP servers have two sources: the official DSH MCP manager's profile
  \`servers\` configuration and plugin registrations (global to the Host), and the
  directory-scoped bridge reading \`~/.agents/mcp.json\` and
  \`<cwd>/.agents/mcp.json\` (one mount per Agent). \`GET /api/startup\` reports
  the union for a Session.
- Sessions are stored under \`harness/sessions/<workspace-key>/\` and can be
  listed with \`/sessions\` or \`/resume\`.

## Slash commands

A submitted line is a command only when its first word is one of these (or comes
from the Session's own Host catalog); every other line is a prompt. A line
starting with \`!\` runs a shell command instead.

| Command | What it does |
| --- | --- |
${commands}

## Keyboard shortcuts

These are the defaults. The user may rebind any of them in
\`~/.hulala/config/keybindings.json\` (the action ids below are the JSON keys), and
\`/keys\` shows what is actually in force. A disabled action prints no key at all.

| Keys | Action |
| --- | --- |
${shortcuts}

\`Alt-Enter\` queues a message while a turn is running; \`Alt-↑\` takes the queue
back into the composer.

## Install, update and plugins

\`\`\`sh
curl -fsSL https://hulala.ai/install.sh | sh   # install (macOS and Linux)
hulala update                                  # install the newer release
hulala host status                             # what the running Host loaded
hulala plugin add <package> --restart          # install a Host plugin
hulala doctor                                  # check this installation
hulala plugin --profile tui exec hulala-bot --init  # configure the bundled Telegram/Lark bot
\`\`\`

Inside the client, \`/update\` installs a newer release and restarts, and
\`/restart\` reopens the installed release while resuming the Session.

## Rules for answering about Hulala

- Answer as Hulala. Do not claim to be DeepSeek Harness, DeepSeek, or a UI for
  either of them.
- Do not invent paths, flags or features. Check \`hulala --help\`, \`/help\`,
  \`/keys\`, or the cloned source first; for DSH's own behavior, load \`dsh-doc\`
  or inspect the installed version rather than guessing.
- Never edit \`node_modules/\`, \`~/.hulala/harness/\` or any installed package to
  change behaviour: report the problem and point at the repository instead.
- Hulala's source is GPL-3.0-only. The private repository is not part of it.
`
}
