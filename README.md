<div align="center">
  <img src="assets/brand/hulala-logo-v2.svg" alt="Hulala" width="128" />
  <h1>Hulala</h1>
  <p>Your local personal agent, on DeepSeek Harness.</p>
  <p>One TUI on your machine: the agent, Neovim, a real shell, and a daemon you never babysit.</p>
  <p><a href="README.zh-CN.md">简体中文</a> · <a href="https://hulala.ai/">Website</a></p>
</div>

Hulala puts [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) in
your terminal and leaves the whole client open: the engine is DSH's own Agent
Loop, every panel is a plugin assembled in this repository, and the Host takes
DSH plugins unchanged.

## Install

```sh
curl -fsSL https://hulala.ai/install.sh | sh
```

Then run `hulala` (or its `hll` shorthand) in any terminal — the installer
starts it for you when the shell has not picked up the new command yet. macOS (Apple silicon and Intel) and
Linux (x64 and arm64); Windows is not implemented. Neovim and ripgrep ship with
the release, and so does the Node.js it needs, so there is nothing to install
first. The [install details](#install-details) cover the Node.js fallback,
`hulala update`, `hulala rollback` and what lands in `$HULALA_HOME`.

<p align="center">
  <img src="assets/screens/03-files.png" alt="The editor column on the Session directory: the real file tree with a file open beside it" width="900" />
  <br />
  <sub><code>Ctrl-G</code>: Neovim on the Session directory — the bundled file tree, a file opened from it, and buffers kept while the column is hidden.</sub>
</p>

`Ctrl-G` opens the editor on the Session directory, so it is also the file tree:
the bundled explorer (`apps/cli/vendor/snacks.nvim`) replaces netrw, and picking
a file opens it beside the tree in the same column.

<p align="center">
  <img src="assets/screens/01-conversation.png" alt="The Hulala terminal client: Session rail, the conversation with tool rows, and the composer" width="900" />
  <br />
  <sub>The frame: the Session rail, the conversation with its tool rows, the pending inbox and the composer.</sub>
</p>

## What you get

- **Three columns, one window** — the Session rail on the left, the conversation
  in the middle, and one sidebar on the right: the built-in terminal on `Ctrl+T`,
  Neovim on `Ctrl-G`, and `Ctrl-Shift-G` for Neovim alone.
- **Neovim and ripgrep included** — nothing to install. Every bundled binary is
  a real file in `$HULALA_HOME/bin`, and `bin/` is appended to the children's
  `PATH`, so your own tools still win.
- **A real shell in the Session directory** — a full pty in the right column; jobs
  and buffers survive when the column is hidden.
- **No tmux, no runner script** — the Host is already a daemon. Every window is
  a client that attaches to it; `Ctrl-Q` detaches and the turn keeps running.
- **`Ctrl-V` pastes a path, like pi** — a screenshot, a Finder copy or plain text
  goes into the draft as text. An image or a copied file is stored in the Host's
  own temp directory first (`$TMPDIR/hulala-pastes/`, `/tmp/hulala-pastes/` on
  Linux; the OS reclaims it), so the path names a file the model can open — on
  your machine or, through `hulala ssh`, on the one it actually runs on. In the
  editor column, `Ctrl-V` on a clipboard image saves it beside the current note
  (`assets/`, named `%Y%m%d-%H%M%S`) and inserts `![](assets/…png)` at the
  cursor; `g:hulala_paste_image_dir` and `g:hulala_paste_image_name` override
  the folder and the strftime name template. On a terminal with Kitty or iTerm2
  graphics, the editor draws the image inline under the link, and a standalone
  link's source is concealed while the picture is shown.
- **The Harness surfaces, not a copy** — streaming output, approvals, questions,
  model selection, cancellation, `/connect`, `/api` and `/api/remote.mux`.
- **Plugins are DSH plugins** — a bundle installed into the Host profile with
  `hulala plugin --profile tui add <package>`, exactly like `dsh plugin`.
- **Answers in Telegram and Feishu** — the bundled `@colinagent/hulala-bot` plugin
  mounts a chat conversation to a Session, so the same agent on the same state
  root answers from your phone. See [the chat bot](#the-chat-bot).
- **A window on another machine** — `hulala ssh <host>` opens this window on
  that machine's Host: the aliases are your own `~/.ssh/config`, the keys are the
  ones you already use, the clipboard is this one, and the shell and Neovim run
  over there. See [a window on another machine](#a-window-on-another-machine).
- **Official DSH tools and skills included** — Standard Sessions carry DeepSeek
  Harness's own `dsh-doc`, `dsh-upgrade-plugin` and `office` skills, read-only
  `cordis_inspect` runtime inspection, `plugin_manager`, the document toolchain
  unlocked by `office`, goals and schedules. Hulala boots DSH's `web` profile and
  adds only the terminal product gaps.

One Host daemon owns one state root and runs the Harness engine; there is no
second REST layer and no second Agent Runtime.

## No tmux, no runner script

`hulala` is not a program you launch per window and lose when the window closes.
One Host daemon owns the state root; every terminal window is a client that
attaches to that process, and any number of them can be open at once.

```sh
hulala host start        # the one Host for this state root, detached
hulala                   # attach a window — do this in as many terminals as you like
hulala host status       # what the daemon is doing, and what it loaded
hulala host stop         # the only thing that stops it
```

`host status` prints the facts the daemon published about itself, including a
bounded `plugins` roster and a `degraded` list: every entry the composition
declared and the Loader did not activate, with its module and version. A Host
that booted with something missing still answers, so this is where "it loaded"
is asked rather than inferred from a log line. `hulala doctor` checks the same
facts and exits non-zero — a profile `link:` whose runtime version was pruned, a
Host that reports no roster, or any inactive entry.

Clients discover the daemon through `endpoint.json` in the state root, so a
second window never starts a private rival while a healthy Host answers. Closing
a window (`Ctrl-Q`) detaches: the model call, the tool calls and the Session keep
going, and the next window resumes where the work actually is. `tmux`, `nohup`
and a bare `&` exist to fake exactly this; here it is what the program does by
default, and `hulala host stop` is the explicit way to end it.

The Host *is* DeepSeek Harness: it boots DSH's own `web` profile —
`@deepseek-ai/dsh-base` plus `@deepseek-ai/dsh-web-app` — through DSH's own profile
boot, and this repository's profile patch is three row overrides. Nothing about the
composition is copied here, so upstream's carrier settings and every row a DSH
release adds arrive with it; the Host also serves DSH's browser UI on its loopback
URL behind the launch token, which the terminal client never uses.

That boot reads the layered launch environment, so an `http_proxy`/`https_proxy`
exported where the Host starts — or written into `~/.hulala/harness/.env` — also
covers the agent's own web fetches, provider calls and MCP over HTTP, not just the
`curl` you run yourself.

<p align="center">
  <img src="assets/screens/02-terminal.png" alt="The built-in terminal column: a shell in the Session directory" width="900" />
  <br />
  <sub><code>Ctrl-T</code>: the built-in terminal — your shell in the Session directory, with its own scrollback.</sub>
</p>


## A window on another machine

`hulala ssh <host>` opens this window on that machine's Host, and `<host>` is an
alias you already type: the list comes from your own `~/.ssh/config`, and the
authentication is the ssh you already have — key, agent, `ProxyJump`,
certificate. No password box of its own, and no port opened anywhere: the Host
keeps binding loopback, and the client reaches it through one forwarded socket.

```sh
hulala ssh devbox        # the same command spelled: hulala remote devbox
hulala remote            # the aliases in ~/.ssh/config
```

`/remote` switches a window that is already open, and `/remote local` comes back.
The client does the local half, the Host does everything else, so the machine you
sit at only needs `hulala`:

- **Nothing to set up by hand on the far side** — the client probes it first, and
  when Hulala is missing or behind it runs the same website installer there and
  restarts that Host before attaching; when the machine is unreachable, or its
  Host is newer than this client, it reports instead of changing anything.
- **The shell and Neovim run there** — a pty and a real Neovim on that state
  root, so the terminal column has the remote machine's toolchain and the editor
  column edits the remote machine's tree. Nothing is cloned, rsynced or mounted,
  and a second machine needs no Neovim of its own.
- **Your clipboard still works** — `Ctrl-V` reads this clipboard; an image or a
  copied file is written on the Host first (`$TMPDIR/hulala-pastes/`) and that
  path is what goes into the draft, so the model opens a file that exists where
  its tools run. Plain text is pasted as text.
- **It still looks like this machine** — the client hands the Host this
  terminal's colours, so the Neovim over there is painted with the theme of the
  window you are sitting at instead of the far machine's.
- **One Host, every machine** — Sessions, models, credentials, plugins, Cron
  tasks and the bot belong to that state root, so a second laptop attaches to the
  same work instead of starting its own. `Ctrl-Q` detaches, the turn keeps
  running, and the next attach resumes it.
- **A drop does not end the work** — the forward is rebuilt on the port it
  already had and the token is exchanged again, so a slept laptop or a roamed
  network reconnects this window; a Host replaced underneath it by an update is
  re-attached as a new process.

## Keyboard

The frame is drivable without a mouse:

| Keys | Does |
|---|---|
| `Ctrl-D` | the Session rail: takes the keyboard there, press again to put the rail away, and again to bring it back (a draft stays where it was) |
| `/chat` | puts the conversation away from the composer. It has no key of its own — `Ctrl-F` stays the composer's forward-char — and the way back is the panel key of whatever has the keyboard: `Ctrl-D` on the rail (which puts it away), `Esc` or `Ctrl-G`/`Ctrl-T` on a column |
| `Ctrl-T` | the built-in terminal column: takes the keyboard there, or puts the column away (the shell keeps its jobs) |
| `Ctrl-G` | the Neovim column: takes the keyboard there, or asks Neovim to leave (it asks before dropping unwritten buffers) |
| `Ctrl-;` / `Ctrl-'` | move the keyboard one painted panel left / right — the rail, the conversation, the column — with no wrap (needs the Kitty keyboard protocol; without it the character is typed, and the panel keys above are the way across) |
| `Ctrl-Shift-G` | Neovim only: put the Session rail and the conversation away and leave the editor column alone; press again to restore the layout from before (needs the Kitty keyboard protocol, or `/nvim`) |
| `Shift-Cmd-K` | the command palette: every command, what it does, and its shortcut, from any column and with the conversation put away |
| `Ctrl-,` / `Ctrl-.` | open the previous / next Session from wherever the keyboard is (`Ctrl-↑` / `Ctrl-↓` where the terminal reports no Kitty sequence for the comma and the period) |
| `Ctrl-Q` | detach: the window closes and the Host keeps running the turn |
| `Esc` | stop the running turn, taking the messages queued behind it back into the composer first; twice on an idle empty composer opens the Session picker |
| `Ctrl-C` | stop the running turn; on an idle composer clear the draft, then quit |
| `Enter` | send; while a turn runs, `Alt-Enter` queues the message as the next turn |
| `Alt-Up` | take queued messages back into the composer (stopping the turn does the same on its way out) |
| `Ctrl-O` | expand the tool row under the pointer |
| `Shift-Tab` | cycle the thinking level of the current model; `/thinking` opens the level picker |
| `Ctrl-S` in the Neovim column | write the editor buffer now (it otherwise autosaves) — no panel key is a Ctrl letter with Shift, so the byte is Neovim's |
| `Cmd-L` / `Ctrl-Shift-L` | throw the renderer's copy of the screen away and repaint every row: the manual repair for a frame a lost sequence left wrong (a resize, a reconnect and a wake do the same by themselves) |
| `Cmd-Ctrl-[` / `Cmd-Ctrl-]` | move the divider beside the focused column: the column on its right grows or shrinks |
| `Ctrl-Shift-[` / `Ctrl-Shift-]` | the same move; `Ctrl-Shift-←` / `Ctrl-Shift-→` is the spelling every terminal reports |
| drag the divider | the same move with the pointer, on either side of the frame |
| `Shift-PgUp` / `Shift-PgDn` | page the terminal column's own history |
| `↑` `↓` `j` `k` `Ctrl-P` `Ctrl-N` | move in a list; `Tab` completes, `Enter` opens |
| `/` | a command: `/help`, `/sessions`, `/new`, `/model`, `/thinking`, `/plugins`, `/editor`, `/terminal`, `/nvim`, `/rail`, `/chat`, `/keys`, `/cancel`, `/quit` |

Each panel has one key and the key is a cycle: a panel that does not have the
keyboard takes it, a panel that has it is put away, and a panel that is away comes
back with the keyboard on it. The frame never loses its last panel — the key that
would close the only surface left says so instead. `Ctrl-H` is deliberately not a
layout key: it is `<C-h>`, the alternate backspace, and the composer deletes a
character with it the way a shell does.

The panel keys are single control letters, so every terminal reports them — over
ssh, in tmux and on Terminal.app too. The chords that need more than one
modifier are Command chords (`Shift-Cmd-K` for the palette, `Ctrl-Shift-G` for
Neovim only, the divider chords), and those are delivered only by a terminal that
speaks the Kitty keyboard protocol — Ghostty, kitty, WezTerm and iTerm2 do,
Terminal.app does not — so each one has a slash-command equal and the layout stays
reachable from any terminal: `/nvim`, `/commands`, `/sessions`, and the panel
commands `/rail`, `/chat`, `/terminal` and `/editor`, with a click on the panel to
move the keyboard. `Ctrl-,`/`Ctrl-.` need that protocol to be distinct from the comma
and the period; `Ctrl-↑`/`↓` is the fallback every terminal reports, and
`Shift-Cmd-↑`/`↓` (with `Ctrl-Shift-↑`/`↓`) is the third spelling. A terminal
consumes a chord it has its own binding for: Ghostty 1.4 gives `Cmd`+arrows to
`jump_to_prompt`, so the Command pair arrives after
`keybind = super+shift+arrow_up=unbind` (and the `_down` twin) in its config,
while the Control pairs always arrive. `Ctrl-[` is not bound to anything — it is
the `Esc` byte on a terminal without that report, which is the interrupt key, so
a chord there would abort the running turn instead.

A panel can also be taken with the pointer: clicking the conversation, the
Session rail or the open column moves the keyboard there. The panels that do not
hold it are drawn faint, so a split reads at a glance the way a terminal's own
panes do, and the click still does what the cell said — a step row folds, a drag
across prose selects it, and a click inside the column reaches its program when it
asked for the pointer.

### Custom keybindings

Every chord above can be rebound in `$HULALA_HOME/config/keybindings.json`:

```json
{
  "panel.chat": ["ctrl+f"],
  "panel.rail": ["ctrl+y"],
  "panel.commands": ["shift+super+k", "f1"]
}
```

The first line is the one rebinding worth knowing about: `panel.chat` ships with no
key of its own — `Ctrl-F` stays the composer's forward-char, and `Ctrl-;` / `Ctrl-'`
are the walk that reaches it from the rail — and this is where a reader who wants a
global conversation key takes one, at the price of the caret moving only with the
arrow keys.

A value is a list of key spellings (the same names the tables use: `ctrl`, `alt`,
`shift`, `super`, plus a letter, `escape`, `enter`, `tab`, `space`, `pageup`,
`left`, `f1`…); the label form works too, so `Shift-Cmd-K` and `super+shift+k` are
the same chord. An empty list disables the action, and an action the file does not
mention keeps its default. pi-tui's own composer bindings (`tui.editor.*`) are
accepted in the same file. A typo, an unknown action or one key bound to two
actions is reported in the client and never silently swallowed, and at least one
way to quit always stays bound.

`/keys` prints the bindings in force and re-reads the file; the startup hints and
`/help` always print the keys that are actually bound, never the defaults.

`/help` prints the same list inside the client, which is the version to trust if
a key is swallowed by your terminal or input method.

The footer is one band across the bottom: the checked-out Git branch on the left
when the directory is a repository, the context, speed, token and cache-hit
readings with the model and its thinking level in the middle, and the rotating
usage hint on the right; the working directory is at the top of the Session rail.

## Clients

**Terminal** — `hulala` attaches to the local Host (starting a detached one when
none answers) and opens the terminal client:

```sh
hulala                              # terminal client
hulala --resume <session-id>        # continue a saved Session
hulala ssh <ssh-host>               # this client, on another machine's Host
hulala remote                       # the aliases in ~/.ssh/config
hulala update                       # install the latest release
hulala update --check               # report without installing
```

Inside the terminal, `/help` lists the client commands: Sessions, prompts,
streaming output, approvals, questions, model selection and cancellation.

**Website** — `apps/website` is the public download site; it does not embed an
Agent Runtime.

## Everything is a plugin

One window is one Cordis `Context`, and nothing above the kernel is fixed. The
kernel (`apps/cli/src/tui/kernel.ts`) owns only the `Context` and its disposal;
every feature is a plugin under `apps/cli/src/tui/plugins/`:

```text
kernel            Context creation, plugin loading, disposal
lifecycle         the closing flag
viewModel         Host events folded into transcript items
terminal          the terminal device, its screen, the keybinding table
render            the frame loop and its sync steps
layout            the frame: seven seats and column geometry
editor            the bundled editor: publication, environment, marker files
panes             the right column: a program in a pty
composer          the input line and the dock slot a picker or a pending card borrows
overlays          approvals, questions, and the keyboard hold
session           the open Session, its directory, model and follow stream
rail              the Session list column
focus             which panel owns the keyboard, and click-to-focus
view              the transcript and the dock rows
commands          slash commands and prompt delivery
input             the single input pipeline
update            the release notice and the swap
```

Seats are a closed set — `main`, `dock.pending`, `dock.cwd`, `dock.input`,
`dock.status`, `rail`, `pane` — and a seat declares **content, never geometry**.
Widths, minimums and the narrow-terminal rules stay the frame's business.

Because the client is assembled from plugins, a feature can be replaced without
touching its neighbours, and a failure is contained: one plugin that cannot
activate, or whose `render` throws, costs its own rows and nothing else.

### Plugins

A Hulala plugin is a DeepSeek Harness plugin: a bundle that adds rows to the
Host's root context. It is installed into a profile, never into the client:

```sh
hulala plugin --profile tui add <package>    # same arguments DSH forwards to pnpm
hulala plugin --profile tui list
hulala plugin --profile tui add <package> --restart   # restart, then verify it loaded
```

A Host imports its profile once, at boot, so an install that does not restart it
changes nothing the running process uses. `add` therefore says which version the
running Host has — and `--restart` restarts it and fails when the package is
still not active.

Everything it may do is whatever DSH exposes — sessions, workspaces, approvals,
tools, MCP servers. The client is assembled from plugins internally, but that
kernel is not an extension point: its seats and its rendering are private to this
repository.

### The chat bot

The first-party bot is what a Host plugin can be: `@colinagent/hulala-bot` is
bundled with Hulala and linked into the default `tui` profile automatically, so
there is no separate install step. It mounts a Telegram, Feishu or Lark
conversation to a Session, so the agent that answers here answers from your
phone — same state root, same permissions, and nothing new listening on the
machine (Telegram is long polling, Feishu is its own long connection, no port and
no token exchange).

A fresh Host keeps the bot row disabled until its configuration exists. Write the
config, restart the Host, and it is live:

```sh
hulala plugin --profile tui exec hulala-bot --init    # write its config
hulala host stop && hulala host start                 # restart, and it is live
```

Approvals arrive in the chat as buttons, `/cwd` and `/switch` move the
conversation between Sessions, `/tasks` reads the Host's scheduled tasks, and
credentials stay in the operating system's keychain. One Session per
conversation, so a private chat never echoes into a group. It is its own GPL-3.0
repository: [hulala-bot](https://github.com/colinagent/hulala-bot).


## Install details

`install.sh` resolves the latest release for this machine, checks the archive's
SHA-256, unpacks it under `$HULALA_HOME` and links the `hulala` command and its
`hll` shorthand. Then, in any terminal:

```sh
hulala                  # attach to the Host on this machine
hulala update           # install the latest release
hulala update --check   # report without installing
hulala rollback         # go back to the previous release
hulala host stop        # stop the daemon (the only thing that does)
```

Supported: `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`. Windows is
not implemented. Neovim is bundled; Node.js is not. `install.sh` uses a Node.js
24.22.3+ that the machine already has, and otherwise offers to install one: with
Homebrew, `apt-get` or `apk` when that package manager can supply 24.22.3+, and
with a SHA-256 verified standalone archive under `$HULALA_HOME/runtime/node`
otherwise. A piped install with no terminal never guesses: it stops and prints
the requirement. When the installer runs in a terminal it ends by offering to start the client
(`Start Hulala now? [Y/n]`), so the first run works even before the shell has
picked up a newly registered `PATH`; `HULALA_NO_START=1` skips the question for
scripted installs. The download side is built for networks that need help: the
installer picks up a macOS (`scutil`) or GNOME (`gsettings`) system proxy and
exports it for its own downloads, falls back to the npmmirror, TUNA or Tencent
Node.js mirrors when `nodejs.org` is unreachable, and honours `HTTPS_PROXY`,
`HULALA_NODE_BASE` and `HULALA_NODE_LINE`.

Everything Hulala writes lives under `$HULALA_HOME` (default `~/.hulala`):
`config/`, `desktop/`, `server/`, `runtime/`, `logs/`, `cache/`, `transfers/`
and `bin/`. The installer's only links outside that directory are the `hulala`
command and its `hll` shorthand in a directory you already have on `PATH`; no shell profile is edited
unless you pass `--add-to-path`. When the installer supplied Node, it lives in
`runtime/node/` and the `hulala` command starts it from there, so the command
also works in a shell that never learns about that directory.

The release package layout (neither the runtime nor the dependency tree is part
of it):

```text
hulala-<version>-<target>/
  bin/hulala                 Node CLI and terminal client
  bin/nvim                   bundled Neovim (runtime tree under runtime/editor/)
  bin/ime                    macOS input-source helper (darwin targets only)
  native/<platform>/prebuilds/  clipboard helper (image paste); the TUI bundle cannot inline it
  server/hulala-host.mjs     Host wrapper
  runtime/host.mjs           compiled Host
  runtime/package.json       dependency list this release resolves
  runtime/package-lock.json  the lock `npm ci` uses on your machine
  runtime/editor/            Neovim runtime, tree-sitter parsers, snacks.nvim
  manifest.json
```

The archive is about 10 MB because it carries no `node_modules`: `hulala install`
installs the dependency tree from the release's npm lock with `npm ci` (through the
machine's proxy, with `registry.npmmirror.com` as the retry). The LibreOffice
engine behind DSH's `dsh-office-to-pdf` is not installed at all: it is 140 MB
unpacked, and the terminal client has no document conversion. Packaging prunes it
and boots the packaged Host to prove the rest still starts.

Every bundled binary is a real file, never a symlink: the installer copies them
into `$HULALA_HOME/bin`, and the client republishes them there (with the editor's
runtime data under `$HULALA_HOME/runtime/editor/`) on the first editor open after
an upgrade. `rg` is published the same way from the `@vscode/ripgrep` package the
Harness installs for its own `grep` tool, so the editor's pickers and anything the
model runs through `bash` never need ripgrep on the machine; that directory is
appended to those child processes' `PATH`, so an installed `rg` still wins.

The terminal and the editor columns share one sidebar: only the painted one is
shown, and neither process is closed when the other is. A hidden column keeps its
process, so shell jobs and Neovim buffers survive. See [Keyboard](#keyboard) for
the keys and `apps/cli/README.md` for the full contract.

On macOS the input source follows what the focused surface does with keys. A
surface that reads them as commands switches to English (`com.apple.keylayout.ABC`,
or whatever English layout the machine has enabled) while it owns the keyboard — the
Session rail and its filter box, the editor column in normal mode, the shell column,
selectors, confirmations, the command palette. A surface that reads them as text keeps
the user's own source — the composer, a question's free-text answer, Neovim in insert
mode. Leaving English gives back the source the client found, and only that: it never
restores "Chinese", so a user whose default is already English is never switched, and a
source chosen by hand inside a panel is never overridden. A machine with no English
layout enabled gets one notice saying so instead of a silently broken switch. The
helper that does the switching is `bin/ime`, shipped by the release package and built
from `apps/cli/native/ime.c` on the first start of a source checkout.

## Run from source

Use Bun 1.4.2 and Node.js 24+. The Host runs on Node because DeepSeek Harness
boots through Node's internal module loader: `apps/server` builds with Bun into
`dist/hulala-desktop-server.mjs`, and that entry is started by `node` — which is
what the client's detached launch and `apps/server`'s own `start`/`dev` scripts
do.

```sh
git clone https://github.com/colinagent/hulala.git
cd hulala
bun install --frozen-lockfile
bun run start
```

`bun run start` is the development entry: it stops the Host for this
`HULALA_HOME`, rebuilds `apps/server` and the terminal client bundle from the
working tree, and runs that bundle, so the Host and the client both run the
current checkout — no step reuses a stale build. The bundle is the same artifact
the release copies to `bin/hulala`; dev builds carry an inline sourcemap so their
stack traces still name source files. There is no version comparison — the source
and the installed release share the package version. Because it replaces the
shared daemon, other clients attached to that Host disconnect; use
`bun run start:attach` when you only want to attach.

Useful commands:

```sh
bun run check           # check:patches → typecheck → test → build
bun run check:patches   # prove every patchedDependencies entry is applied
bun run typecheck
bun run test
bun run start:attach   # attach to the running Host without rebuilding it
bun run host:build
bun run website:build
```

`check:patches` runs first on purpose. A `patchedDependencies` entry is keyed by
exact package version; when that key stops matching, bun ignores the patch in
silence and the build carries the unpatched upstream artifact. The check asserts
the installed version matches the key and that every line the patch adds is
present in the installed file.

## Layout

```text
apps/cli        terminal client, plugin host, program lifecycle
apps/server     Hulala Host daemon shell (DSH webServer + connection)
apps/website    public website and download metadata
blog            one release post per version, in English and Chinese
packages/runtime     DSH profile boot plus this repository's profile overrides
packages/host-client discovery, detached startup, shared client contract
packages/desktop-contracts  the Host/client wire contract and state-root paths
packages/distribution  install, update and rollback
```

## License

Hulala first-party code is licensed under GPL-3.0-only. Third-party components
retain their own licenses; see `THIRD_PARTY_NOTICES.md`.
