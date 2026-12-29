# Hulala CLI

`hulala` attaches to the local Hulala Host (starting a detached one when none
answers) and opens the terminal client. The Host is one DeepSeek Harness process
per state root; closing the terminal only detaches, and running turns continue.

```sh
hulala                              # attach to the Host and open the terminal client
hulala --resume <session-id>        # continue a saved Session
hulala remote <ssh-host>            # open the client on another machine's Host
hulala ssh <ssh-host>               # the same command, spelled like the ssh you use
hulala remote                       # list the machines in ~/.ssh/config
hulala host start|stop|status       # manage the shared Host daemon
hulala install|update|rollback|uninstall|doctor [options]
```

`hll` is installed alongside `hulala` as a shorthand for the same command.

`remote` and `ssh` are one command: the destination is an alias from your own
`~/.ssh/config`. The Host there is started when it is stopped, installed or
upgraded through the same website script `/remote` uses when it is missing or
behind, and reported instead of changed when it is unreachable or newer than
this client. Nothing is copied and no second Host is created here — the window
is the same client attached through one loopback forward. Inside a running
window `/remote` makes the same choice, and `/remote local` comes back.

The terminal client performs the DSH `/connect?token=...` exchange for a signed
Cookie, then uses the native `/api` Remote calls and `/api/remote.mux` event
streams. It does not start a private Agent Runtime and there is no second REST
surface. A dropped forward is rebuilt on the port it already had and the token
is exchanged again — a Cookie is retired with the socket that owned its Peer —
so a slept laptop or a roamed network reconnects this window instead of ending
it; a Host that was replaced underneath the window (an update, a restart) is
re-attached as a new process. `/help` inside the client lists `/sessions`,
`/new`, `/model`, `/permission`, `/thinking`, `/reasoning`, `/cancel`,
`/status`, `/plugins`, `/editor`, `/terminal`, `/language` and `/quit`.
`/plugins` opens built-in plugin settings over the Host's profile sections:
Subagent limits and model selection, web search/fetch providers, Agent loop
parallel calls, Shell limits, and Computer use. The page keeps upstream defaults
(Computer use is off until enabled), saves single fields with revision fencing,
and shows macOS Accessibility and Screen Recording status with actions to request
each permission or open System Settings.
`Shift-Tab` cycles the thinking level in place, and the footer names the level in
effect next to the model; a choice made there (or in `/model`) is also the default
DeepSeek Harness saves for new Sessions. `/permission` takes no argument and lists the
presets the Host offers: `Enter` switches this Session, `Ctrl-S` also stores the
choice as the default for new Sessions, and the list ticks the current preset and
badges the default (`default for new Sessions`). A preset the Host only
registered at runtime — Auto review, for instance — is marked `this Session only`:
`Ctrl-S` cannot store it, because the Host resolves a default against its
configured preset table. The notice after `Enter` names both facts — the preset
this Session now runs at, and the preset a new Session still starts at — with
`Ctrl-S` as the key that changes the second one; `/status` lists the same pair as
`permission` and `default`.

The list above is the client's own commands. The Host's command catalog sits
alongside it: every command the Session's agent registers appears in the `/`
menu and the palette, is dispatched to the Host with its arguments, and reports
back as a step row in the conversation. `/compact` is one of them — it condenses
older history on demand, and its row says how many history items and roughly how
many tokens it shadowed, with the summary one fold away. The Chinese spellings
the Harness accepts work too: `/压缩` reaches `/compact`. A word the client
already owns (`/permission`) runs the client's version.

The interface language is English or Chinese. A first launch with no saved
choice asks once; `/language` (or `/language en` / `/language zh-CN`) changes it
at any time and remembers the answer. `HULALA_LANG=en|zh-CN` overrides the saved
choice for one run without writing it. The language applies to the client's own
copy only: Session titles, prompts, assistant output and tool results stay in
the language they arrived in.

The frame has three columns: the Session rail on the left, the conversation in
the middle, and one sidebar column on the right — the built-in terminal or
Neovim. Three panels have a key, and the key is a cycle; the conversation is home
and is put away by its command:

| Keys | Panel |
|---|---|
| `Ctrl-D` | the Session rail |
| `/chat` | the conversation |
| `Ctrl-T` | the built-in terminal column |
| `Ctrl-G` | the Neovim column |
| `Ctrl-;` / `Ctrl-'` | one painted panel left / right |

A panel that does not have the keyboard takes it when its key is pressed, a panel
that has it is put away by the same key, and a panel that is away comes back with
the keyboard on it. So from the composer `Ctrl-D` enters the rail, `Ctrl-D` again
closes it, and `Ctrl-D` a third time reopens it with the cursor on the list. The
keys answer from anywhere — a focused column included — and they are single
control letters, so no Command chord and no Kitty keyboard report is needed to
move between panels.

The conversation has no key of its own: `Ctrl-F` is the caret's `forward-char` in
the composer (as in every readline prompt) and page-down in Neovim, so the frame
never takes it. `/chat` is how the conversation goes away, and a click on it is the
pointer's version of the same gesture.

`Ctrl-;` and `Ctrl-'` walk instead of naming a place: one painted panel left and
right, over the rail, the conversation and the open column, and no wrap at either
end — one press is one panel. The conversation is always on that walk even while
`/chat` has it away, so stepping onto it is how it comes back without closing the
rail. Both chords are punctuation with Control: no readline prompt, shell or
Neovim configuration claims either, and like `Ctrl-,` / `Ctrl-.` they exist only
under the Kitty keyboard protocol. A terminal without it types the character, so
the panel keys stay the way across that needs no report.

The frame never loses its last panel: hiding any panel other than the conversation
returns the keyboard to the conversation, which comes back on screen if it had been
put away — that is how a conversation hidden with `/chat` comes back when it left
the rail alone in the frame. Hiding the conversation refuses when it is the only
surface left, and otherwise hands the keyboard to the rail, or to the column when
the rail is closed.

`Ctrl-Shift-G` is the exception to the cycle: it puts the rail and the
conversation away and leaves Neovim alone — "just the editor" — and the next press
restores the layout from before. `Ctrl-H` stays out of the frame: it is `<C-h>`,
the alternate backspace, so the composer deletes a character with it exactly as a
shell does. `Ctrl-Q` exits, in the slot pi gives `Ctrl-D`, and still asks a dirty
Neovim before leaving.

The terminal window title names the product, the directory the open Session works
in and, once the Host has named the Session, that title —
`Hulala - hulala-dev - fix the rail fold` — so a tab stays identifiable among shells
and other windows. A remote workspace shows the path the Host reports, so the
tab names the directory the turn is actually running in.

The panel keys are plain control letters, so every terminal reports them — over
ssh and in tmux too. The Command chords still need a terminal that speaks the
Kitty keyboard protocol (Ghostty, kitty, WezTerm, iTerm2; Terminal.app does not),
so each one has a slash-command equal: `/nvim`, `/commands`, and the panel
commands `/rail`, `/chat`, `/terminal` and `/editor` for when you would rather
type the destination than press its key. A panel command takes the keyboard to
that panel, and the key that took it there is also what puts it away. `/chat` is
the exception: the composer is the only place a command can be typed, so it can
only put the conversation *away* — and it is the only way to do that, because
`Ctrl-F` stays the composer's `forward-char` and a column program's own byte.

## Completing commands

A `/` at the start of the composer opens the command menu below the input box, inside the composer block, as in pi.
The menu shows up to five rows at a time and slides with the selection, so every
match stays reachable; while more matches remain it ends with a `(n/total)`
counter.
`Up`/`Down` (or `Ctrl-P`/`Ctrl-N`) move one row and wrap at both ends,
`PageUp`/`PageDown` move a whole window, the wheel moves one row per notch, and
`Tab` accepts the highlighted command. `Enter` on a slash command accepts it and
submits, so `/quit` + `Enter` still leaves in one gesture. While the menu is up,
`PageUp`/`PageDown` page the menu instead of the conversation; `Esc` closes the
menu and leaves the draft alone.

## Interrupting a turn

`Esc` aborts the running turn, like pi's `app.interrupt`: the Host cancels the
request and any tool call in flight, the text already streamed stays in the
transcript, and the turn closes with a `Turn cancelled` notice instead of a new
attempt. The queue comes back first, the way pi's
`restoreQueuedMessagesToEditor({ abort: true })` does: the Host keeps the inbox on
a cancel, so every queued message is read back out of it and into the composer
before the turn is stopped — otherwise a stop would leave the reader's own queued
text where they cannot reach it (`Alt-Up` is the same move on its own; rows
carrying attachments the terminal cannot hold stay queued and say so). `Ctrl-C`
does the same while a turn runs; on an idle composer it clears the input first and
then quits on the second press. `/cancel` sends the same request.

An `Esc` press belongs elsewhere in two cases. While the completion menu is open
it only closes the menu, and while a column has focus it belongs to the program
whenever the program has something to cancel — a full-screen terminal program, or
Neovim outside normal mode. Everywhere else it is the interrupt key and nothing
more: it cancels the running turn, leaves whatever draft the composer holds, and
never moves the keyboard between panels — a panel is named with its own key. On
an idle empty composer a second `Esc` within half a second opens the searchable
Session picker (`/sessions`). `Ctrl-D` is the explicit way to the rail and back,
and `/rail` is the same cycle typed from the composer. Neovim's `<C-s>` is
untouched: no panel key is a Ctrl letter with Shift, so the shipped config's
`:write` binding still reaches the editor wherever the keyboard is. A bare
`Ctrl-S` is nobody's either — in a shell it is the shell's own flow-control byte.

`Ctrl-[` is deliberately not a binding anywhere: it is the `0x1b` byte of `Esc` on
a terminal that answers no keyboard report, so a chord there would be
indistinguishable from the interrupt key and would abort a running turn. The
chords that need more than one modifier are Command chords instead, and the
client asks for the disambiguation report on startup so a terminal that took it
(Ghostty, kitty, WezTerm, foot) reports them as their own keys. `Ctrl-H` and
`Ctrl-L` stay out of the frame altogether: `<C-h>` is the alternate backspace
readline has always honoured, so the composer deletes a character with it and a
program in a column receives it unchanged, and `Ctrl-L` remains the program's own
(Neovim's redraw).

`Shift-Cmd-↓` / `Shift-Cmd-↑` open the next or previous Session from wherever the
keyboard is, and `Ctrl-Shift-↓` / `Ctrl-Shift-↑` are the same pair for a terminal
that keeps `Cmd`+arrows for itself or cannot deliver a Command chord. The walk is
the rail's own order — this directory first, then the rest, newest first, blank
Sessions skipped — and it does not depend on whether the rail is shown or folded,
so the key is the same gesture in every layout. Inside the rail, `Ctrl-N` /
`Ctrl-P` still move the cursor: one pair moves Sessions, the other moves a
highlight.

A terminal consumes a chord it has its own binding for, so `Shift-Cmd-↑`/`↓`
arrives only where nothing claims it. Ghostty 1.4 binds both to
`jump_to_prompt`, which is why the `Ctrl-Shift` spelling ships alongside; adding
these two lines to `~/.config/ghostty/config` gives the Command pair back:

```ini
keybind = super+shift+arrow_up=unbind
keybind = super+shift+arrow_down=unbind
```

`Ctrl-Shift-↑`/`↓` needs no such help: it is `ESC [ 1 ; 6 A` and `B`, which every
terminal reports, Terminal.app included. pi-tui binds that pair to a prompt jump
that looks for an OSC 133 marker this transcript never emits, so the client
releases those two ids (`RELEASED_PI_KEYS` in `tui/keys.ts`) instead of leaving
them to eat the key.

## Reading the conversation

A step row is a title on the page and, under it, a card holding a preview of
what it did — folded to a line budget that a short body never reaches. A call
with nothing to preview is the title alone. In detail:

- a command row prints the command it ran under the title
  (`$ bun test tests`) and keeps the **start** of its output — six body rows in
  total, with a count of the rest. A command with no description already reads as
  the title, so it is not printed twice;
- a search or generic row keeps the **start** of its result (six lines, with a
  count of the rest) — the first line says what the output is;
- a `read` row keeps its header, now carrying the window it asked for
  (`a.ts (10-14)`), and shows the file when opened;
- a row whose result carries an image draws the **picture itself** under the
  title, read back from the Host's attachment store: a pasted screenshot or a
  QR code is looked at on screen instead of in another program. The terminal has
  to speak the kitty graphics protocol (Ghostty, kitty, WezTerm, Warp); anywhere
  else the row prints the reference (`[Image: shot.png [image/png] 800x600]`) and
  the bytes are never requested. Kitty only transmits PNG, so a JPEG, WebP or GIF
  is re-encoded once by a WebAssembly converter (and rotated upright when
  its EXIF says so) before it is placed; a converter that cannot load, or an
  image it cannot decode, leaves the reference line;
- a `write`, `edit` or `apply_patch` row draws the **change itself**: one path
  header per file, `-`/`+` lines with three lines of context, `⋯` between hunks,
  and a `+N -M` count in the title. A changed line wraps at the column rather
  than ending in a cut mark, so a long signature is read where it sits; the fold
  counts those drawn lines: up to sixteen are shown whole, a longer change keeps
  its first eight and last eight lines with the hidden count between them, so a
  change near either end keeps the context on both sides. The file's own hunks
  come from the tool result, so what you see is what landed on disk;
- a thought shows `✳ Think` and the **last** five lines it has reached, with a
  count of the rest. A short thought shows every line, and the block does not
  grow or move when the thought settles.

Clicking a row opens one; `Ctrl-O` opens every tool row and every thought at
once, and clicking again closes one. `/reasoning` cycles thoughts between the
folded tail, the full text, and hidden. A row that folds answers anywhere on
itself — a card's body is a disclosure as much as its title is, and a thought's
folded block *is* the row — while the press stays with the screen's own
selection, so a drag across a card still selects its text and only a click that
moved nowhere folds it.

## Selecting and copying text

The client owns the mouse: clicking a panel moves the keyboard to it. The
conversation, the Session rail and the open column are three panels with one
owner, so a click is the pointer's version of the panel keys (`Ctrl-D`, `/chat`,
`Ctrl-G`) and the panels that do not hold the keyboard are drawn faint — the same signal a terminal's own
split gives. The click is a focus move only; it still does what the cell said:
clicking a step row's `▸` folds it, and a drag across the conversation is the
client's own selection — the text is drawn in reverse video, and letting go
copies it (copy-on-select) — while the terminal's native selection needs its
bypass key, `Shift` on most terminals (`Option` in Terminal.app and iTerm2 by
default). A drag that starts anywhere on a step row is a selection too; the
row only folds on a completed click that moved nowhere.

A column running a program is that program's terminal: the same click is also a
pointer report to it when it asked for one, which is what lets Neovim's tree and
text respond to the pointer. The wheel never moves the keyboard — it belongs to
whatever is under it. A dialog panel, selector or pending card that has taken the
composer's place, or a no-dock overlay fallback, keeps the keyboard until it closes.

Where the copy lands depends on where you sit. On your own machine the client
writes the system clipboard (`pbcopy` on macOS, `wl-copy` or `xclip`/`xsel` on
Linux). Over SSH or mosh the client writes `OSC 52` instead, which reaches the
clipboard of the machine your terminal runs on — never the remote box. A
terminal that refuses `OSC 52` will leave the paste empty, so allow clipboard
access there: iTerm2's *Applications in terminal may access clipboard*,
Ghostty/kitty/WezTerm by default, or `set -g set-clipboard on` in tmux. Set
`HULALA_CLIPBOARD=terminal` when a remote session hides the SSH markers (a
multiplexer attach, an IDE daemon). The client writes the sequence and cannot
verify it; when a local copy fails for real it says why instead of reporting a
false `Copied!`.

`Ctrl-V` is the other direction and follows pi: it puts **text** in the draft.
Clipboard file URLs (a Finder copy) keep their own paths when the Host is this
machine; a screenshot, and any file that has to cross to another machine, is
written into the Host's own temp directory first (`$TMPDIR/hulala-pastes/`,
`/tmp/hulala-pastes/` on Linux) and
its path is inserted, so the model can open exactly the file that was pasted.
A paste is ephemeral: it is never written into the state root, and the OS
reclaims it the way it reclaims every other temp file. The route is
`POST /api/paste` on the Host, behind the same cookie as every other request;
what it accepts is one bounded, canonical base64 body, and the only place it
writes is that directory. Plain text is pasted as text. Copy is unchanged: a
selection goes to the clipboard you paste from.

## The command palette

`Shift-Cmd-K` (or `/commands`) opens the palette: a searchable list of every
command, one row each, with what the command does and its shortcut on the right.
Enter runs the highlighted command without going back to the composer, and a
command that cannot run without an argument (`/rename`) instead brings the
composer forward pre-filled. The palette takes the composer's place in the dock between full-width rules,
so it never floats in the middle of the frame; a frame whose conversation is put
away has no dock, so there it falls back to a bottom overlay and still opens from
the rail, Neovim or the terminal column — which is the point: it is how a
forgotten shortcut (or a terminal that cannot deliver one) still gets the work
done. The composer's `/` menu prints the same rows with the same shortcuts and
opens directly below the input box, as in pi.

### Adding a command

One row in `apps/cli/src/tui/commandCatalog.ts` is the whole registration: the
`/` menu, the palette, `/help`, the startup hints, the completion list and the
dispatcher's whitelist all read that table. The handler goes in
`apps/cli/src/tui/plugins/commands.ts`, in the map keyed by `ClientCommandName` —
a row without a handler is a **compile error**, so a command cannot be offered by
the menu and then answered with "unknown command". Aliases (`/exit`, `/name`,
`/shell`, `/palette`) go in the row's `aliases` and dispatch the same handler
without becoming a second palette row.

A submitted line is a command only when its first word is in that registry, or in
the open Session's Host catalog (plugin rows such as `/compact`); everything else
is a prompt. That is the same rule pi applies, and it is why a pasted path
(`/tmp/hulala-pastes/…png`) reaches the model instead of being read as `/tmp`.

## Custom keybindings

Every chord the client intercepts is an action in
`$HULALA_HOME/config/keybindings.json`:

```json
{
  "panel.chat": ["ctrl+f"],
  "panel.rail": ["ctrl+y"],
  "panel.commands": ["f1"]
}
```

The first line is the one rebinding that is not a matter of taste: `panel.chat`
ships with no key, because `Ctrl-F` is the composer's `forward-char` everywhere
else, and this is where a reader who wants it back takes it — accepting that the
caret then moves only with the arrow keys.

A value is a list of key spellings — modifiers `ctrl`, `alt`, `shift`, `super`
plus a letter, or `escape`, `enter`, `tab`, `space`, `pageup`, `left`, `f1` and
so on. The label form the hints print is a spelling too (`Shift-Cmd-K`,
`Ctrl-Shift-G`), which is what makes `/keys` copy-pasteable. An empty list disables
the action; an action the file does not mention keeps its default. The ids are the ones `/keys` prints next to their
descriptions, and `tui.editor.*` ids from pi-tui's own table are accepted in the
same file for the composer's editing gestures.

A bad key name, an unknown action, one key bound to two actions and a file that
disables every way out are reported in the client (`/keys` and a first-frame
notice) and the rejected line falls back to its default: a broken file never
leaves a window with no way to quit. `/keys` prints the bindings in force and
re-reads the file; the startup hints and `/help` print the effective keys, never
the defaults.

## The Session rail

The left column is the Session list, and it is on by default. It shows the
directory the open Session is in, a filter box, `+ 新会话`, the Sessions of that
directory and a folded `all` section for the Host's other directories:

```
┌ ~/note/projects/hulala ┐┌ the conversation ───────────┐┌ Neovim ─────┐
│ > search               ││                              ││             │
│ + new session          ││                              ││             │
│ ⠋ 修会话面板  3m      ││                              ││             │
│   侧栏焦点方案    1h  ││                              ││             │
│   调试 Host 连接   2d  ││                              ││             │
│ ▸ all                  ││                              ││             │
└────────────────────────┘└──────────────────────────────┘└─────────────┘
```

A running Session carries the same braille spinner the Web sidebar's ongoing
dot stands for, including turns started from another terminal window or aimed at another
Session; the title is the Host's `session-title` projection and the trailing
label is the Web client's relative-time bucket (`now`, `5m`, `3h`, `2d`, `4mo`,
`1y`). The open Session's title is painted in the brand colour — a text
highlight, never a marker glyph, a filled row or a background change; the row
under the keyboard uses the accent colour, never a filled background. Blank Sessions are hidden
unless they are the open one.

When the open directory is a Git checkout, the footer's left edge shows its
checked-out branch (`⎇ main`), beside the context, speed, token and cache-hit
readings and the model in the middle, with the rotating usage hint on the right.
Outside a Git repository the branch is absent. The branch is read on the Host,
so it names the checkout the Session actually runs in, and it refreshes with the
Session, on `r`, when the window regains focus, and periodically.

| Key | Behaviour |
|---|---|
| `Ctrl-D` (or `/rail`) | take the keyboard to the rail (a draft stays where it was); press again to put the rail away, and again to bring it back |
| `/chat` | put the conversation away from the composer (the frame keeps whatever else is drawn); the way back is the panel key of whatever holds the keyboard |
| `Ctrl-G` / `Ctrl-T` | the same cycle for the Neovim column and the built-in terminal column |
| `Esc` | from the composer: cancel the running turn and take the queue back into the composer, and on an idle empty composer open the Session picker on a second press; inside the rail: clear the filter, nothing else (`Ctrl-D` puts the rail away and returns to the composer) |
| `Ctrl-,` / `Ctrl-.` (or `Ctrl-↑` / `Ctrl-↓`) | open the previous / next Session from anywhere; in the rail `Ctrl-N` / `Ctrl-P` move the cursor instead |
| `↑`/`↓`, `j`/`k`, `Ctrl-P`/`Ctrl-N` | move the cursor |
| `Enter` | open the Session (on the `all` row: fold or unfold it) |
| `n` | create a Session in the open Session's directory and switch to it |
| `/` | focus the filter box; `Esc` clears it |
| `←` / `→` | fold / unfold the `all` section |
| `r` | re-read the list (the Host's events keep it current in between) |

The current directory shows one page of at most 30 Sessions, and never more than
the rail can show at once, so `More` always follows the last painted row instead
of a fixed line. The `↓ More · N` row sits inside the scroll, above the global
`all` row, and reveals the rest when taken (it becomes `↑ Less` to fold back). Nothing
is fetched lazily: the Host list already arrives whole over `session/list` and is
kept current by the `api-session/*` events, so paging is a view limit, exactly
like the Web sidebar's watermark. A running Session, or the open one, that sits
past the page pulls it out far enough to stay visible (up to 50 rows), and a
filter shows every match instead of a page.

The rail is a reading aid, so it stays narrow: `clamp(18, 15%, 24)` columns.
Three columns need 86 columns of terminal (conversation 34, sidebar column 32);
below that, opening a sidebar column hides the rail for as long as that column
is open and brings it back when the sidebar closes, so an 80-column terminal
still gets a usable terminal or editor. `/sessions` stays as the searchable
picker and still searches Session content.

## Steering and queueing

A message typed while a turn runs is not a second turn. `Enter` sends it as
steering — the Agent Loop claims it at its next step boundary, so the turn keeps
its clock and its tool state and simply reads what you added. `Alt-Enter` sends
it as a queued message instead, which runs as its own turn after the current one
finishes; on an idle Session both keys open the turn.

Both lists are the Host's durable `inbox` projection, so the pending rows sit
above the composer with what each one will do, and a second client attached to
the same Session sees the same rows. `Alt-Up` is pi's `app.message.dequeue`: it
removes every pending occurrence from the Host and puts the text back in the
composer, steering first, so a draft can be rewritten and sent again. A row that
carries an image or file another client queued is left in the queue and reported,
because the terminal cannot put it back into the composer.

The client is bundled into `dist/cli.js`. The npm launcher verifies and activates
the platform package; the installed program contains the Host and terminal
runtime. User configuration, native credentials and Workspaces survive
uninstall.

`HULALA_HOME` selects an isolated state root. The Host publishes `endpoint.json`
under `$HULALA_HOME/server/host`, and every client discovers the same daemon
through `@hulala/host-client/node`.

## Updates

The terminal client checks the release index in the background — at most once
every six hours, cached under `$HULALA_HOME/cache/update-check.json` — and shows
a one-time transcript notice plus a status-bar hint when a newer release exists.
Set `HULALA_SKIP_UPDATE_CHECK=1` (or `HULALA_OFFLINE=1`) to turn the check off;
`NO_UPDATE_NOTIFIER=1` is honored as well.

`hulala update` always checks the index and installs the result:

- a standalone install downloads the verified archive and activates its
  immutable version directory;
- a global npm, bun or pnpm install runs the matching package-manager command
  with the release pinned and lifecycle scripts disabled;
- an `npx` run prints the `npx hulala@latest` invocation because nothing is
  installed to replace.

Releases are stable-only. Use `hulala update --check` to report without changing
anything and `--version <x>` to install one explicit release. A running Host
keeps the version it loaded; `hulala host stop` and start it again to load the
update. User configuration, credentials and Workspaces are retained. An update
keeps the active version, the previous one `hulala rollback` returns to, and a
version another terminal is still running, then removes the version directories
nothing can reach any more.

The official `install.sh` hands the extracted package to its own
`hulala install`, so a download install and a manual `hulala install` share one
versioned layout (`versions/<id>`, `active.json`, `installation.json`) that
`hulala update` replaces in place. Everything it writes lives under
`$HULALA_HOME`; the command is `$HULALA_HOME/bin/hulala`, and `install` adds that
directory to the profile an interactive terminal reads — `$ZDOTDIR/.zshrc` (else
`~/.zshrc`), `~/.bashrc` or `~/.bash_profile` for bash, `~/.config/fish/config.fish`
for fish, `~/.profile` otherwise — inside a marked block (`--no-add-to-path` skips
it, `hulala uninstall` removes it) so `hulala` runs in the next terminal without
a manual `export PATH`.

## Release package

Build the standalone release package on its target platform:

```sh
bun run scripts/release/packageRelease.ts --version 0.1.6
```

Layout:

```text
bin/hulala                 Node ESM CLI and terminal client
bin/nvim                   bundled Neovim binary
bin/ime                    macOS input-source helper (darwin targets only)
native/<platform>/prebuilds/  clipboard helper (image paste); the bundle cannot inline it
server/hulala-host.mjs     Host wrapper
runtime/host.mjs           compiled Host
runtime/node_modules/      DeepSeek Harness engine and native deps
runtime/editor/nvim/       Neovim runtime tree and tree-sitter parsers
runtime/editor/nvim-plugins/   vendored plugins (snacks.nvim, reader.nvim,
                               render-markdown.nvim)
manifest.json
```

## Updating

`hulala update` fetches the release archive into `~/.hulala/cache/releases/`
and installs it. The transfer **resumes**: an interrupted download keeps its
`.part` file and continues with a `Range` request, and the timeout is a stall
window (90 s without a byte) rather than a limit on the whole transfer, so a
slow but moving download finishes. Its last line names the new version.

Downloads can also happen ahead of time:

| Command | Effect |
|---|---|
| `hulala update --download-only` | fetch this release into the cache and stop |
| `hulala update --background` | the same, in a detached process; run `hulala update` later to install it |

When the package is already downloaded, the terminal client says so on its first
screen — `Update 0.1.16 is downloaded: /update installs it and restarts` — and
`/update` installs it and hands the terminal to the new version with the current
Session resumed, so the switch does not lose the conversation. Cached packages
for other versions are deleted after a successful install; a newer cached
release wins over the one the index advertises, and an unreachable index falls
back to whatever is already downloaded.

## The built-in terminal

`Ctrl-T` shows the user's own shell in a pty, started in the Session's
directory. It is deliberately their environment — their `PATH`, rc files,
aliases and git credentials — unlike the editor column, which runs Hulala's
bundled Neovim with isolated `XDG_*` homes.

| Key | Behaviour |
|---|---|
| `Ctrl-T` | take the keyboard to the terminal, opening it if needed; press it again to put the column away (the shell keeps running) |
| `Ctrl-G` | switch the sidebar to Neovim; the shell keeps running in the background |
| `Shift-PgUp` / `Shift-PgDn` | page the terminal's own history (plain `PageUp`/`PageDown` where the terminal cannot report the modifier) |
| `/terminal` | take the keyboard to the column, like `Ctrl-T` |

The column keeps 1000 lines of history, because a shell is read as much as it is
typed into: the outer terminal's scrollback is unavailable in the alternate
screen. Any other key returns to the live screen first and then reaches the
shell. A full-screen program (`less`, `top`, `fzf`) owns the alternate screen,
so it keeps `Esc` and its paging keys to itself; on the normal screen `Esc`
returns to the composer. Hiding the terminal with its own key leaves the shell
and its jobs alive, and `Ctrl-T` reopens the last column while it is still
running — the column is painted and simply does not have the keyboard, so the
key takes it there instead of closing it.

## The editor column beside the transcript

`Ctrl-G` shows Neovim in the same sidebar; `Ctrl-T` is the other content:

| Key | Behaviour |
|---|---|
| `Ctrl-G` | take the keyboard to the editor, opening it if needed; press it again to close it (Neovim is asked to leave first) |
| `Ctrl-T` | switch the sidebar back to the built-in terminal |
| `Ctrl-Shift-G` (or `/nvim`) | leave only the editor column: the rail and the conversation go away; press again to restore the layout from before |
| `Ctrl+S` | save the current file (works in insert and visual mode too) — no panel key is a Ctrl letter with Shift, so the byte is Neovim's |
| `/editor` | take the keyboard to the column, like `Ctrl-G` |

The file tree is a column of its own inside the editor: drag its boundary with
the mouse, or step it from the tree's own list with `g[` / `g]` or plain `←` /
`→`. The key names the direction the rule moves, so `g[` and `←` take it left
(the tree narrows) and `g]` / `→` take it right — the same reading as the column
divider chord. Those are unmodified keys on purpose: a bare bracket or arrow is
the only spelling every layer between the keyboard and Neovim forwards unchanged,
while a modified arrow is taken by the window manager (`Control-←` switches
spaces on macOS) or encoded differently by each terminal.

With Neovim alone (`Ctrl-Shift-G`) every spelling of the column divider chord moves
this boundary as well — `Ctrl-Cmd-[` / `Ctrl-Cmd-]`, `Ctrl-Shift-[` / `Ctrl-Shift-]`
and `Ctrl-Shift-←` / `Ctrl-Shift-→`: one column means no frame boundary left to
move, so the chord goes to the one rule still on screen. Side by side, the same
chords keep resizing the editor column, and the tree's own keys above move the
tree.

That boundary is the one rule on screen the program draws rather than the frame,
so the client subscribes to it: Neovim reports the column it sits in, and the
pointer turns into a resize cursor over it and the rule takes the accent colour
the other dividers take on hover — and both are held for the whole gesture while
it is dragged, exactly as the frame's own dividers hold theirs, even though the
rule moves out from under the pointer. Dragging it is Neovim's own: the pointer
reports go to the program, which moves the boundary and remembers the width.

The chord is answered by the client and written into the editor's pty, never read
from the terminal, so nothing can take it first: `Control-←/→` belongs to macOS
for switching spaces, and what a terminal sends for `Option-←/→` differs per
setting — one of them arrives as a bare Escape, which closes the tree instead of
moving it. The width the tree is left at is remembered, and it never takes more
than the buffer needs: it stops at 40 columns on the narrow side. Neovim receives
the pointer in this column, so clicking, double-clicking a file and dragging out a
selection all work there as they do in a terminal.

Closing asks Neovim to leave first: it exits when everything can be written, and
when a buffer cannot be written the client asks — `[s] 保存全部` / `[d] 放弃改动`
/ `[Esc] 取消` — instead of killing the process. As with `Ctrl-T`, the key
closes the column while it has the keyboard; `Ctrl-G` takes the keyboard there
without closing anything while the composer still holds it. Files are saved automatically a
second after you stop typing, and immediately when the buffer is left or the
client quits, so the disk the agent reads stays current. `Ctrl-W` is still
Neovim's window prefix; `Ctrl-T` and `Ctrl-G` belong to the two column keys, so
Neovim's `<C-t>` and `<C-g>` are the pair the sidebar takes. `:q` inside Neovim
closes the column on its own.

The focused cell is drawn as a filled block; the composer keeps its cursor on
screen as a ghost of itself while a column has the keyboard (the cursor colour
blended 80% into the background; a hollow glyph when colour is off).

Local Markdown image links are previewed inside the buffer on terminals with
Kitty or iTerm2 graphics: `Ctrl-V` with a clipboard image writes it beside the
note (see [selecting and copying](#selecting-and-copying-text)) and draws the
picture under the inserted link. The
Host reads the image bytes through the Session's workspace route, so the preview
works the same on local and SSH Hosts. A standalone image line keeps its source
hidden while rendered, reveals it when the cursor is on that line or while
inserting, and a terminal without a graphics protocol leaves the Markdown
source untouched.

### Your own Neovim plugins

Every directory under `~/.hulala/config/editor/plugins/` joins the editor's
`runtimepath`, so adding a plugin is dropping its folder there — no config edit,
no plugin manager, and the client never rewrites that directory. Bundled plugins
(`snacks.nvim`, the file tree and pickers) are published beside the editor under
`~/.hulala/runtime/editor/nvim-plugins/`; a plugin you add with the same name wins.

Three plugins ship inside the archive: `snacks.nvim` (file tree, pickers),
`reader.nvim` (the EPUB reader, `:Reader book.epub`) and `render-markdown.nvim`
(Markdown rendered in the buffer: headings, code panels, tables, checkboxes).
Nothing is downloaded at runtime — the release carries them, and an upgrade
republishes the whole plugin directory. Reading EPUB shells out to the `unzip`
command; the installer tries to add it and prints the package command when it
cannot.

Markdown is drawn in place, and the line under the cursor keeps its raw source so
editing is unaffected. Mermaid blocks get a diagram under their fence, drawn by
the same engine the conversation uses; `Space u m` toggles both. Anything the
renderer cannot draw — an unknown diagram type, a syntax error, art wider than the
column — stays source.

The panel keys always come back from a column, and they are single control
letters every terminal reports — so nothing typed inside a program can strand the
window, whether or not the terminal speaks the keyboard protocol. `Esc` is the
exception that needs a rule — the column keeps the key while Neovim has something
to cancel.
Neovim reports its mode (`HULALA_NVIM_MODE_FILE`, written by a `ModeChanged`
autocommand) and keeps `Esc` in insert, visual, command-line and
operator-pending mode. In normal mode, when there is nothing to cancel, `Esc`
moves focus back to the composer.

## The bundled editor

`Ctrl-G` (or `/editor`) opens the Neovim column described above and moves focus
into it; `Esc` or `Ctrl-;` leaves it to the conversation without closing it, and
`Ctrl-G` again closes it after asking about unwritten buffers. The editor ships with the
client — the archive's `bin/nvim`, its runtime
tree and the vendored `snacks.nvim` file tree — so nothing depends on a Neovim
installation or the user's own config:

| Path | Contents |
|---|---|
| `$HULALA_HOME/bin/hulala` | the `hulala` command itself; a small script that starts the active version |
| `$HULALA_HOME/bin/nvim` | the bundled binary, a real file published from the package |
| `$HULALA_HOME/bin/ime` | macOS input-source helper (macOS only; built from the checkout when running from source) |
| `$HULALA_HOME/runtime/editor/nvim/` | `$VIMRUNTIME` tree and tree-sitter parsers |
| `$HULALA_HOME/runtime/editor/nvim-plugins/snacks.nvim/` | vendored plugin |
| `$HULALA_HOME/config/editor/nvim/init.lua` | Hulala's config, written once and then left alone |
| `$HULALA_HOME/cache/editor/` | `XDG_DATA_HOME`/`XDG_STATE_HOME`: undo, shada, plugin state |

Publication happens on the first open after an upgrade, keyed to the package
digest, so rollback and pruning of old versions never break the editor. A
package without a bundled Neovim falls back to `nvim` on `PATH`, which is what
keeps `bun run dev` working. On macOS the input source follows what the focused
surface does with the keys. A surface that reads them as commands switches to an
English layout while it owns the keyboard: the Session rail (its filter box
included), the editor column in normal mode, the shell column, the selectors and
the confirmations. A surface that reads them as text keeps the user's own source:
the composer, a question's free-text answer, and Neovim in insert mode, which the
client learns from `ModeChanged`. Coming back to a text surface gives the source
back, but only when the client moved it and it is still the one the client set: a
source the user picked by hand inside a panel always wins, and a user whose own
default is already English is never switched at all. A machine with no English
layout enabled gets one notice instead of a silently broken switch.
The switch runs through `$HULALA_HOME/bin/ime`. A release package ships it; a
source checkout has no package to publish it from, so the client entry (`hulala`,
and therefore `bun run start` and `bun run start:attach`) compiles
`apps/cli/native/ime.c` into `$HULALA_HOME/bin` once, and again only when the C
file changes. Without the helper nothing breaks: the panels simply keep whatever
source the user has selected. A window whose terminal streams were injected (a
test) leaves the input source alone, because changing it is machine-wide.

The package needs Node.js 24.22.3+ (DeepSeek Harness's own floor), which it does not
carry. `install.sh` takes the machine's own Node when it is new enough, and
otherwise offers to install one (Homebrew, `apt-get`, `apk`, or a SHA-256 verified
standalone archive in `$HULALA_HOME/runtime/node`) before it offers the extracted
package to its own `hulala install`. The archive also carries no dependency tree:
`hulala install` and `hulala update` run `npm ci` from the release's lock (through
the machine's proxy, retrying `registry.npmmirror.com`), apply the release's
patches, and rebuild only the allowlisted native packages. The route is recorded in
`runtime/node_modules/.hulala-runtime.json`; a machine without npm gets a clear
error rather than a dependency-tree download. That command validates `bin/hulala --version` and manages
immutable versions; it never stops a running Host. Use `hulala host stop`
explicitly before starting a new Host version. `install.sh` also copies the
package's binaries into `$HULALA_HOME/bin`, and `hulala install` writes
`$HULALA_HOME/bin/hulala` as the command: a POSIX shell script that picks the
Node runtime (the installer's `runtime/node` first, then `node` on `PATH`) and
starts `launcher.mjs` beside `active.json`, which reads the active version and
runs it. Nothing outside `$HULALA_HOME` describes where the program lives, so
`hulala update` and `hulala rollback` switch what it starts by rewriting that one
file, and deleting `$HULALA_HOME` removes everything Hulala installed. Versions
are additive: an upgrade adds a version directory and never rewrites or deletes
configuration, credentials or Workspaces.

`$HULALA_HOME/bin` holds Hulala's own executables — the command, the bundled
`nvim`, the macOS helpers — and is never added to `PATH`, so the bundled editor
cannot shadow the user's own. The command and its `hll` shorthand are published
the way a Python console script is: two symlinks to `$HULALA_HOME/bin/hulala` in
a directory the user already has on `PATH` (a `~/.local/bin`-style directory, or
a Homebrew `bin`), so installing does not edit a shell profile. `--bin
<directory>` chooses that directory explicitly and `--add-to-path` writes a
marked block into the profile an interactive terminal reads, for the case where
no such directory exists; `hulala uninstall` removes the links and that block
again.
