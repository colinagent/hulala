/**
 * The sidebar: one child program in a pty, rendered as terminal cells.
 *
 * The column shows either the built-in terminal (`Ctrl-T`) or Hulala's Neovim
 * (`Ctrl-G`); at most one is painted at a time, but neither process is the
 * other's casualty. Switching columns, losing focus to the composer and hiding
 * the sidebar all keep the shell's jobs and Neovim's buffers alive. A process
 * ends when it exits on its own, when `Ctrl-G` asks Neovim to leave, when the
 * Session changes, or when the window closes.
 *
 * That ownership is the reason this is a plugin. A pty is the one resource in this
 * client that survives everything else: hiding the sidebar or losing focus keeps
 * both processes alive on purpose, switching Sessions must kill them, and a
 * window that ends for any reason must not leave a `node-pty` child behind. Here
 * the rule is one `ctx.effect`, which is the only form of cleanup that cannot be
 * forgotten.
 *
 * @module hulala-cli/tui/plugins/panes
 */
import { statSync } from 'node:fs'
import type { Context } from '@deepseek-ai/cordis'
import { getCapabilities, type Component } from '@earendil-works/pi-tui'
import type { PtyModule } from '../editor/pty.js'
import { loadNodePty } from '../editor/pty.js'
import { hostPty } from '../editor/hostPty.js'
import { NvimUi } from '../editor/nvimUi.js'
import { modeReadsText, paneOwnsEscape, type PaneKind } from '../pane/focus.js'
import { startShellSession } from '../pane/shellSession.js'
import { ScreenSession } from '../pane/screenSession.js'
import { faintCursorSgr } from '../view/theme.js'
import { splitDivider } from '../view/splitDivider.js'
import { ScreenPane } from '../view/screenPane.js'
import { DIVIDER_STEP, SPLIT_MIN_SIZE } from '../view/layout.js'
import { ConfirmOverlay, type ConfirmChoice } from '../view/overlays/confirm.js'
import { t } from '../i18n/index.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The sidebar's processes, geometry and focus. */
    hulalaPanes: TuiPanes
  }
}

/** Narrowest terminal that fits a conversation and a column side by side. */
const MIN_SPLIT_COLUMNS = 82

/** The column's identity in the frame and in diagnostics. */
const SIDEBAR_ID = 'sidebar'

/** A running column: its process and the view that paints it. */
interface PaneRuntime {
  readonly kind: PaneKind
  /**
   * The program's screen. A shell renders bytes through the VT engine, the
   * editor receives cells from Neovim's UI protocol; both answer the same
   * questions, which is what keeps one renderer for the two columns.
   */
  readonly session: ScreenSession | NvimUi
  readonly view: ScreenPane
}

/** What the client asks the sidebar for. */
export interface TuiPanes {
  /** At least one column has a live process (it may be hidden). */
  readonly running: boolean
  /** The column the sidebar is showing, if any. */
  readonly visible: PaneKind | undefined
  /** The visible column is painted at this terminal width. */
  readonly shown: boolean
  /** The keyboard is in the visible column. */
  readonly focused: boolean
  /**
   * Run `kind` in `cwd`, reusing a live process.
   * @returns true when a process is running afterwards.
   */
  open(kind: PaneKind, cwd: string): boolean
  /**
   * `Ctrl-T` / `Ctrl-G`: open `kind` and focus it, or put it away when it is the
   * column holding the keyboard.
   *
   * The cycle itself lives in the command surface (`commands.focusPanel`),
   * because it has to count the panels the frame draws before hiding one; this
   * is the column's half. Hiding only answers while the column has the keyboard,
   * so a column that is merely painted is never closed behind the user's back.
   */
  hide(kind: PaneKind): void
  /** Show `kind` and put the keyboard there, starting it if needed. */
  focus(kind: PaneKind, cwd: string): void
  /**
   * Open one file in the editor column, starting the column if needed.
   *
   * The path is the Host's, absolute: the column's Neovim runs where the file is,
   * so this only hands it over. A location the link named travels with it, and
   * the buffer is positioned there once it is open. A column that cannot start
   * has already said why (`pane.noEditor`, `pane.tooNarrow`), so a refusal here
   * adds no second notice.
   * @param path - absolute path on the Host.
   * @param line - first line to show, when the link named one.
   * @returns false when no column could take it.
   */
  openFile(path: string, line?: number): boolean
  /** Hide the sidebar; both processes keep running. */
  close(): void
  /** Move the keyboard back to the composer; the sidebar stays visible. */
  blur(): void
  /**
   * Let go of the keyboard without saying where it goes next.
   *
   * The focus moving to another panel is what hands it on, so this only retires
   * what belonged to the column: the paging override, the mode watch, the title,
   * the divider hover. Focusing the composer here would put a panel in between
   * two owners and, worse, would bring a deliberately hidden conversation back.
   */
  unfocus(): void
  /** Give the keyboard to a column that is already painted, without opening one. */
  refocus(kind: PaneKind): void
  /** Kill one column's process and hide the sidebar if that column is shown. */
  drop(kind: PaneKind): void
  /** Drop both columns and hide, e.g. because the Session changed. */
  reset(): void
  /** Drop both without repainting: the window is going away. */
  dispose(): void
  /** Write a key into the visible column's process. */
  input(data: string): void
  /**
   * Save one clipboard image beside the editor's current file and link it.
   *
   * The clipboard was read on this machine, while the buffer and its files live
   * on the Host; the image crosses as bytes so a local and an SSH Host take the
   * same path. False when no editor column is running.
   * @param image - base64 payload and media type of the clipboard image.
   * @returns whether the editor took the image.
   */
  pasteImage(image: { readonly data: string; readonly mediaType: string }): boolean
  /** Whether the focused program keeps `Esc`, which it shares no chord with. */
  ownsEscape(): boolean
  /** Ask Neovim to leave, settling a refusal with a dialog. */
  leave(): Promise<boolean>
  /**
   * Write every buffer Neovim can write, without asking about the ones it cannot.
   *
   * A forced restart has no dialog to fall back on: `:wall` flushes the last
   * second of typing that the debounced autosave has not seen yet, and the
   * buffers it refuses (unnamed, read-only, changed on disk) stay as they are
   * rather than blocking the swap.
   */
  saveAll(): Promise<void>
  /** The one-column drag target the frame draws beside the sidebar. */
  readonly divider: Component
  setDividerHover(hovered: boolean): void
  dragDividerTo(screenX: number): void
  /**
   * Move the divider one keyboard step without a pointer.
   *
   * The key names the divider's direction, not the column's width: `-1` moves the
   * boundary left, which widens the column, and `1` moves it right, which
   * narrows it — the same thing a drag of that many cells does. A no-op while no
   * column is painted: there is no divider to move, and no width the
   * conversation could trade against.
   */
  moveDivider(direction: -1 | 1): void
  /**
   * Hand the frame's divider key to the editor's own divider.
   *
   * With the conversation and the rail put away there is one column left and no
   * frame boundary to move, so the key has nowhere to land. The only boundary on
   * screen is then the editor's own — Neovim's file tree — and its generated
   * config binds that to Ctrl-Left / Ctrl-Right. Kept here rather than in the
   * client's keymap because only this plugin knows which column is painted and
   * whether the program in it has a boundary of its own.
   * @param direction - `-1` moves the boundary left, `1` moves it right.
   * @returns whether the key was handed over; false leaves it to the frame.
   */
  handOffDivider(direction: -1 | 1): boolean
  /** The component focus returns to when a column lets go. */
  setComposer(composer: Component): void
}

/** Colour flag, the pty module, and the debug sink. */
export interface PanesPluginConfig {
  readonly color: boolean
  /** Injected by tests so no real shell or editor starts. */
  readonly pty?: PtyModule
  readonly debug: (message: string) => void
}

/** Whether a path is a plain local directory a process can start in. */
function isLocalDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** Provide the sidebar. */
export function apply(ctx: Context, config: PanesPluginConfig): void {
  const { terminal, focus: focusOn, refreshIme, setPaging } = ctx.hulalaTerminal
  const render = ctx.hulalaRender
  const layout = ctx.hulalaLayout
  const overlays = ctx.hulalaOverlays
  const nvim = ctx.hulalaEditor
  const { reducer } = ctx.hulalaViewModel
  // The terminal column's process belongs to the Host, so this plugin needs the
  // attachment, not the client's cwd. The owning Session is read at open time:
  // injecting it would make this plugin and the session plugin depend on each
  // other, because the session plugin already injects this one.
  const backend = ctx.backend
  const sessionId = (): string | undefined => ctx.get('hulalaSession')?.id

  /** Live column processes, keyed by kind. A hidden column keeps its process. */
  const runtimes = new Map<PaneKind, PaneRuntime>()
  /** Seat removal per kind; replaced when another column takes the seat. */
  const seats = new Map<PaneKind, () => void>()
  /** The column painted in the sidebar; it stays visible when the composer has focus. */
  let visibleKind: PaneKind | undefined
  /** The keyboard is in the visible column. */
  let focused = false
  /** Stops hearing Neovim's mode; set only while the editor column has the keys. */
  let stopModeWatch: (() => void) | undefined
  let composer: Component | undefined
  let dividerHovered = false
  /** The pointer rests on the editor's own tree boundary. */
  let treeHovered = false
  /** The shape the terminal is currently showing. */
  let pointerResize = false
  /**
   * The title the program in the editor column asked for.
   *
   * Neovim reports its `titlestring`; the client's title names the Session, so
   * the program's is shown only while its column holds the keyboard.
   */
  let editorTitle: string | undefined
  /**
   * Width share per column, kept across closing and resizes. Both columns start
   * at a third of the terminal: the conversation keeps two thirds of the reading
   * width, and the divider still drags both ways.
   */
  const ratios: Record<PaneKind, number> = { terminal: 1 / 3, editor: 1 / 3 }

  // The frame owns the last row: the status band under the columns.
  const rows = (): number => Math.max(1, terminal.rows - 1)

  const columns = (kind: PaneKind): number => {
    const wanted = Math.round(terminal.columns * ratios[kind])
    return Math.max(SPLIT_MIN_SIZE, Math.min(terminal.columns - SPLIT_MIN_SIZE - 1, wanted))
  }

  const ptyModule = (): PtyModule | undefined => config.pty ?? loadNodePty()

  /**
   * The pty a column starts its program in.
   *
   * The terminal column runs on the Host whenever the attachment can carry a
   * terminal, which is what makes a local and a remote Host the same code path;
   * the editor column keeps the local pty until its UI attachment lands.
   * @param kind - the column asking.
   * @param report - called with the reason when the Host refuses the terminal.
   * @returns the pty module, or undefined when this attachment has none.
   */
  const moduleFor = (kind: PaneKind, report: (message: string) => void): PtyModule | undefined => {
    if (config.pty !== undefined) return config.pty
    if (kind === 'terminal') {
      const terminals = backend.terminal
      const owner = sessionId()
      if (terminals === undefined || owner === undefined) return undefined
      return hostPty({ terminal: terminals, sessionId: owner, onFailure: report })
    }
    return loadNodePty()
  }

  const dragDividerTo = (screenX: number): void => {
    const kind = visibleKind
    if (kind === undefined) return
    const width = terminal.columns
    if (width <= 0) return
    // The pointer is on the divider column, so the column starts one cell after.
    ratios[kind] = Math.min(0.75, Math.max(0.25, (width - screenX - 1) / width))
    const paneWidth = columns(kind)
    layout.resizePane(paneWidth)
    // The program is told directly: a repaint that happens to carry a new width
    // must not be the only way a column learns its size, or a program that owns
    // its own grid (Neovim) would keep drawing at the old one.
    runtimes.get(kind)?.session.resize(paneWidth, rows())
    render.request()
  }

  /**
   * One keyboard step of the divider.
   *
   * The step goes through the same arithmetic as the pointer: the pointer's
   * column is derived from the width the column has now, so a key and a drag
   * can never disagree about where the boundary sits, and both share the same
   * limits. Which column the resize lands on is the painted one, because that
   * is the column the divider belongs to.
   * @param direction - `-1` moves the boundary left (the column widens), `1`
   * moves it right (the column narrows).
   */
  const moveDivider = (direction: -1 | 1): void => {
    const kind = visibleKind
    if (kind === undefined || layout.paneId === undefined) return
    const width = terminal.columns
    if (width <= 0) return
    dragDividerTo(width - columns(kind) - 1 + direction * DIVIDER_STEP)
  }

  /**
   * Give the divider key to the painted editor, which has a boundary of its own.
   *
   * The bytes are the legacy encoding of Ctrl-Left / Ctrl-Right, the pair the
   * generated Neovim config binds to the file tree's edge: the column's program
   * speaks the same legacy encoding a terminal would send it.
   * @param direction - `-1` moves the boundary left, `1` moves it right.
   * @returns whether the editor took the key.
   */
  const handOffDivider = (direction: -1 | 1): boolean => {
    if (!focused || visibleKind !== 'editor') return false
    const runtime = runtimes.get('editor')
    if (runtime === undefined) return false
    runtime.session.input(direction < 0 ? '\u001b[1;5D' : '\u001b[1;5C')
    return true
  }

  /**
   * The pointer shape the terminal shows: a resize cursor while it rests on any
   * divider, whether the frame draws it or the program in the column does.
   *
   * OSC 22 is how a terminal program asks for a pointer shape (Ghostty, kitty,
   * xterm); terminals without it simply ignore the sequence.
   */
  /** Show the editor's title while it holds the keyboard, the Session's otherwise. */
  const applyTitle = (): void => {
    const held = focused && visibleKind === 'editor'
    terminal.setOverlayTitle(held ? editorTitle : undefined)
  }

  const applyPointerShape = (): void => {
    const resize = dividerHovered || treeHovered
    if (resize === pointerResize) return
    pointerResize = resize
    terminal.write(resize ? '\u001b]22;ew-resize\u001b\\' : '\u001b]22;default\u001b\\')
    render.request()
  }

  const setDividerHover = (hovered: boolean): void => {
    if (dividerHovered === hovered) return
    dividerHovered = hovered
    applyPointerShape()
  }

  /** The tree's own rule, which Neovim draws and resizes but cannot shape. */
  const treeDivider = {
    // Only the editor column knows: the Host forwards the boundary Neovim
    // reports, and a column that is not open has no tree to point at.
    column: () => {
      const runtime = runtimes.get('editor')
      return runtime?.session instanceof NvimUi ? runtime.session.treeEdge() : undefined
    },
    hovered: () => treeHovered,
    setHovered: (hovered: boolean) => {
      if (treeHovered === hovered) return
      treeHovered = hovered
      applyPointerShape()
    },
  }

  const divider = splitDivider({
    rows,
    color: config.color,
    background: () => {
      const runtime = visibleKind === undefined ? undefined : runtimes.get(visibleKind)
      return runtime?.session.backgroundAnsi() ?? ''
    },
    onDrag: dragDividerTo,
    onHover: setDividerHover,
  })
  /** The visible column's runtime, if one is painted. */
  const visibleRuntime = (): PaneRuntime | undefined => visibleKind === undefined ? undefined : runtimes.get(visibleKind)

  /**
   * Retire everything that belonged to the column's ownership of the keyboard.
   *
   * Deliberately says nothing about where focus goes: the new owner sets it, so
   * a click on another panel does not pass through the composer on its way and
   * does not re-show a conversation the user put away on purpose.
   */
  const unfocus = (): void => {
    if (!focused) return
    focused = false
    // Nobody is asking what Neovim's mode means any more, and a hidden column
    // must not move the input source under whoever does hold the keyboard.
    stopModeWatch?.()
    stopModeWatch = undefined
    setPaging(true)
    setDividerHover(false)
    applyTitle()
    render.request()
  }

  const blur = (): void => {
    config.debug(`blurPane focused=${String(focused)} visible=${String(visibleKind)} overlays=${overlays.open}`)
    if (!focused) return
    unfocus()
    // Leaving the column returns to the conversation, bringing it back if it was
    // put away with `/chat`: the composer has to be on screen to take the
    // keyboard. The sidebar itself stays open.
    if (!layout.conversationShown) layout.setConversationVisible(true)
    if (composer !== undefined) focusOn(composer)
    render.request()
  }

  const close = (): void => {
    config.debug(`closePane visible=${String(visibleKind)} focused=${String(focused)} overlays=${overlays.open}`)
    if (layout.paneId === undefined) return
    const hadFocus = focused
    blur()
    visibleKind = undefined
    applyTitle()
    layout.setPane(undefined)
    // `blur()` brings a hidden conversation back when the sidebar had the
    // keyboard. Without focus, the rail keeps the keyboard it had; a frame with
    // no side column left restores the conversation in the layout itself.
    if (hadFocus) focusOn(composer!)
    render.request()
  }

  /** Put a runtime's view in the pane seat, replacing whichever column was there. */
  const registerSeat = (kind: PaneKind, runtime: PaneRuntime): void => {
    seats.get(kind)?.()
    seats.set(kind, layout.register('pane', {
      id: SIDEBAR_ID,
      component: runtime.view,
      divider: divider.component,
      width: () => columns(kind),
      // When the conversation is put away the rail absorbs the leftover width,
      // so the rail's divider is the pane's right edge and this seat owns it.
      onResize: (width: number) => dragDividerTo(terminal.columns - Math.round(width) - 1),
      onConversationPointer: () => {
        divider.setHovered(false)
        treeDivider.setHovered(false)
      },
    }))
  }

  /**
   * Ask the editor column to run one command line.
   *
   * A pty editor reads the bytes a terminal would send; a UI editor takes
   * notation, where `\u001b` would otherwise read as an Alt chord.
   * @param session - the editor column's screen.
   * @param line - the Ex command line, without the colon or terminator.
   */
  const editorCommand = (session: ScreenSession | NvimUi, line: string): void => {
    if (session instanceof NvimUi) session.inputNotation(`<Esc>:${line}<CR>`)
    else session.input(`\u001b:${line}\r`)
  }

  /**
   * Forget a column whose process exited.
   * @param kind - the column that is gone.
   */
  const drop = (kind: PaneKind): void => {
    config.debug(`dropPane kind=${kind} visible=${String(visibleKind)} focused=${String(focused)} overlays=${overlays.open}`)
    const runtime = runtimes.get(kind)
    if (runtime === undefined) return
    runtimes.delete(kind)
    seats.get(kind)?.()
    seats.delete(kind)
    // The process is this plugin's, so killing it is this plugin's too: `drop`
    // runs both when the program exited on its own (nothing to kill) and when
    // the client abandons it (everything to kill).
    runtime.session.dispose()
    if (kind === 'editor') {
      // The process can exit while its dialog is still up (a slow quit beats the
      // grace period); settle it instead of leaving the keyboard disabled.
      overlays.cancelEditorModals()
    }
    if (visibleKind === kind) close()
    render.request()
  }

  const mount = (kind: PaneKind, session: ScreenSession | NvimUi): PaneRuntime => {
    const view = new ScreenPane({
      screen: session,
      // Only a shell needs the column's own history; Neovim owns its scrolling.
      ...(kind === 'terminal' && session instanceof ScreenSession ? { scroll: session } : {}),
      rows,
      color: config.color,
      faintCursor: () => faintCursorSgr(config.color, nvim.theme.background, nvim.theme.foreground),
      // The column's caret is the terminal's own cursor, so the shape Neovim asks
      // for with DECSCUSR is passed on with the frame that carries the caret.
      onCaret: shape => ctx.hulalaTerminal.setCaretShape(shape),
      // The program decides whether it gets pointer reports; both columns ask
      // their own session, so a shell that never enabled tracking receives
      // nothing and a `nvim` inside the terminal column receives everything.
      mouse: true,
      ...(kind === 'editor' ? { divider: treeDivider } : {}),
      onScroll: () => { if (visibleKind === kind) render.request() },
      onPointer: () => layout.clearDividerHover(),
      // A dialog on screen means this column is not the current surface: it is
      // drawn faint and keeps its hands off the terminal's cursor.
      covered: () => ctx.get('hulalaFocus')?.modal === true,
      // The click names the column, so the coordinator clears whichever panel
      // held the keyboard and this column takes it; the gesture still falls
      // through to the program (or to the frame's own selection) afterwards.
      onFocus: () => ctx.get('hulalaFocus')?.pane(kind),
    })
    const runtime: PaneRuntime = { kind, session, view }
    runtimes.set(kind, runtime)
    return runtime
  }

  /**
   * Report why a column cannot start, naming the column the key chose.
   *
   * A Host older than this client answers an unknown Remote namespace with an
   * opaque gateway fault, which reads as a transport bug. It is not: the Host
   * simply predates the pane, and the way out is an update.
   */
  const unavailable = (kind: PaneKind, reason: string): false => {
    const pane = t(kind === 'editor' ? 'pane.editor' : 'pane.terminal')
    const stale = /transport failure|gateway\/internal/u.test(reason)
    reducer.addNotice(stale
      ? t('pane.hostBehind', { pane })
      : t('pane.unavailable', { pane, reason }))
    render.repaint()
    return false
  }

  const openNow = (kind: PaneKind, cwd: string): boolean | 'deferred' => {
    config.debug(`openPane kind=${kind} cwd=${cwd} running=${String(runtimes.has(kind))}`)
    if (runtimes.has(kind)) return true
    // A Host-owned column is created in the Session's own directory, which the
    // Host validates: over SSH that directory is on the other machine, so a local
    // `stat` here would refuse a path that exists exactly where it matters.
    const hosted = config.pty === undefined
      && (kind === 'terminal' ? backend.terminal !== undefined : backend.editor !== undefined)
    if (!hosted) {
      const pty = moduleFor(kind, message => unavailable(kind, message))
      if (pty === undefined) {
        // Only when this attachment has no terminal at all (no Host terminal, no
        // Bun and no node-pty).
        return unavailable(kind, t('pane.noPty'))
      }
      if (!isLocalDirectory(cwd)) return unavailable(kind, t('pane.notDirectory', { path: cwd }))
    }
    if (terminal.columns < MIN_SPLIT_COLUMNS) {
      return unavailable(kind, t('pane.tooNarrow', { columns: MIN_SPLIT_COLUMNS }))
    }
    if (kind === 'editor') {
      const hostEditor = backend.editor
      if (hostEditor === undefined) return unavailable(kind, t('pane.noEditor'))
      // The Host owns Neovim, so the column is a UI: open the channel, then draw
      // whatever cells Neovim sends. A failure arrives as a notice and drops the
      // column instead of leaving an empty frame.
      const channel = hostEditor.connect()
      const cols = columns('editor')
      const height = rows()
      // Inline Markdown images need both sides: the terminal has to paint a
      // graphics placement, and the Host has to read the file Neovim resolved.
      // Without either, Neovim keeps the source and never reserves image rows.
      const owner = sessionId()
      const readBytes = backend.workspaceFiles?.readBytes
      const images = getCapabilities().images !== null && owner !== undefined && readBytes !== undefined
      const readImage = images && owner !== undefined && readBytes !== undefined
        ? (path: string): Promise<Uint8Array> => readBytes.call(backend.workspaceFiles, owner, path)
        : undefined
      // The mode drives the input source, and it arrives with the grid, so the
      // view is captured rather than looked up: a mode event can land before
      // this function returns.
      let runtime: PaneRuntime | undefined
      let session: NvimUi | undefined
      channel.onTree(column => { session?.setTreeEdge(column) })
      session = new NvimUi({
        channel,
        cols,
        rows: height,
        color: config.color,
        ...(readImage === undefined ? {} : { readImage }),
        onScreen: () => { if (visibleKind === 'editor') render.request() },
        onExit: (exitCode) => {
          config.debug(`paneExit kind=editor code=${exitCode}`)
          drop('editor')
        },
        onMode: mode => {
          if (runtime === undefined) return
          runtime.view.imePolicy = modeReadsText(mode) ? 'text' : 'command'
          refreshIme()
        },
        // Diagnostics are worth seeing and not worth ending a column over: a
        // plugin's warning on stderr used to close the editor without a word.
        onProblem: text => config.debug(`editorProblem ${text.trim()}`),
        // Neovim's bell is the terminal's bell: the client is the terminal here,
        // and a complete screen does not tell a reader that a key was refused.
        onBell: () => { if (visibleKind === 'editor') terminal.write('\u0007') },
        onTitle: title => {
          editorTitle = title
          applyTitle()
        },
      })
      runtime = mount('editor', session)
      runtime.view.imePolicy = modeReadsText(session.currentMode()) ? 'text' : 'command'
      // The id is what lets a reconnect reach the editor the Host kept instead of
      // starting one that has none of the user's buffers.
      void channel.open({ id: crypto.randomUUID(), cwd, cols, rows: height, theme: nvim.theme, images })
        .catch((caught: unknown) => {
          drop('editor')
          unavailable('editor', caught instanceof Error ? caught.message : String(caught))
        })
      return true
    } else {
      // The terminal column still needs a pty module: a Host terminal reaches it
      // through `hostPty`, a test through its own.
      const pty = moduleFor('terminal', message => unavailable('terminal', message))
      if (pty === undefined) {
        // A Host terminal needs the Session id, which arrives with the boot. A
        // Ctrl-T pressed before it landed used to fail silently with "no pty":
        // the open is deferred and the whole focus retried, so the user's one
        // keypress ends with the column open and holding the keyboard.
        if (backend.terminal !== undefined && sessionId() === undefined) {
          return 'deferred'
        }
        return unavailable('terminal', t('pane.noPty'))
      }
      try {
        // A hosted pty ignores the command: the Host's execution world picks the
        // shell, because a client `$SHELL` names a path on the wrong machine.
        const session = startShellSession({
          pty,
          cwd,
          cols: columns('terminal'),
          rows: rows(),
          onScreen: () => { if (visibleKind === 'terminal') render.request() },
          onExit: (exitCode) => {
            config.debug(`paneExit kind=terminal code=${exitCode}`)
            drop('terminal')
          },
        })
        mount('terminal', session)
      } catch (caught) {
        // A missing or unusable `$SHELL` throws from the pty spawn.
        return unavailable(kind, caught instanceof Error ? caught.message : String(caught))
      }
    }
    return true
  }

  /**
   * Let Neovim decide whether this column reads text or commands.
   *
   * Insert mode is the user writing, so it takes their own input source; normal,
   * visual, command-line and terminal modes are instructions. The mode arrives as
   * a `mode_change` event on the column's own channel, so this only reads what
   * Neovim last said rather than watching a file.
   * @param runtime - the column that just took the keyboard.
   */
  const followEditorMode = (runtime: PaneRuntime): void => {
    stopModeWatch?.()
    stopModeWatch = undefined
    if (!(runtime.session instanceof NvimUi)) return
    runtime.view.imePolicy = modeReadsText(runtime.session.currentMode()) ? 'text' : 'command'
  }

  /**
   * Retry a focus whose pane needs a fact that has not landed yet.
   *
   * Only one fact is deferred: the Session id the Host terminal is scoped to.
   * The retry re-runs the whole `focus`, so the open, the seat and the keyboard
   * all happen together instead of opening a column nobody is typing into.
   * @param kind - the column the user asked for.
   * @param cwd - the Session's directory.
   * @param attempt - retries so far; boot is seconds on a remote Host.
   */
  const deferFocus = (kind: PaneKind, cwd: string, attempt: number): void => {
    if (attempt >= 40) {
      unavailable(kind, t('pane.noPty'))
      return
    }
    setTimeout(() => {
      if (shut) return
      const outcome = openNow(kind, cwd)
      if (outcome === false) return
      if (outcome === 'deferred') {
        deferFocus(kind, cwd, attempt + 1)
        return
      }
      finishFocus(kind)
    }, 100)
  }

  const finishFocus = (kind: PaneKind): void => {
    const runtime = runtimes.get(kind)
    if (runtime === undefined) return
    visibleKind = kind
    focused = true
    setPaging(false)
    // Register before showing so the pane seat already holds this column when
    // the frame is rebuilt; registering alone does not paint a hidden sidebar.
    registerSeat(kind, runtime)
    layout.setPane(SIDEBAR_ID)
    followEditorMode(runtime)
    applyTitle()
    focusOn(runtime.view)
    render.repaint()
  }

  /**
   * Hand the keyboard to a column the frame already drew.
   *
   * A click can only land on a painted column, so there is nothing to start and
   * no working directory to choose; the process, its buffer and its scroll
   * position are all already there.
   * @param kind - the painted column the pointer was in.
   */
  const refocus = (kind: PaneKind): void => {
    if (focused && visibleKind === kind) return
    finishFocus(kind)
  }

  const focus = (kind: PaneKind, cwd: string): void => {
    config.debug(`focusPane kind=${kind} overlay=${overlays.open}`)
    const outcome = openNow(kind, cwd)
    if (outcome === false) return
    if (outcome === 'deferred') {
      deferFocus(kind, cwd, 1)
      return
    }
    finishFocus(kind)
  }

  const open = (kind: PaneKind, cwd: string): boolean => openNow(kind, cwd) !== 'deferred'

  /**
   * Open one file in the editor column.
   *
   * The column is started in the Session's own directory, exactly as `/editor`
   * starts it: that is the directory the Host validated, and over SSH it is a
   * path only the Host can see. A column that is already running takes the file
   * directly, so the buffers the user has open are the ones it lands beside.
   * @param path - absolute path on the Host.
   * @param line - first line to show, when the link named one.
   * @returns false when no column could take it.
   */
  const openFile = (path: string, line?: number): boolean => {
    const cwd = ctx.get('hulalaSession')?.cwd
    if (cwd === undefined || cwd === '') return false
    focus('editor', cwd)
    const runtime = runtimes.get('editor')
    // The editor column is a UI over the Host's Neovim, never a pty: an older
    // attachment has no editor at all, and `openNow` has said so.
    if (runtime === undefined || !(runtime.session instanceof NvimUi)) return false
    runtime.session.editFile(path, line)
    return true
  }

  const hide = (kind: PaneKind): void => {
    if (visibleKind !== kind || layout.paneId === undefined) return
    if (kind === 'editor') void leave()
    else close()
  }

  /** Resolve once Neovim is gone. */
  const gone = async (graceMs: number): Promise<boolean> => {
    const deadline = Date.now() + graceMs
    while (runtimes.has('editor')) {
      if (Date.now() >= deadline) return false
      await new Promise(resolve => setTimeout(resolve, 40))
    }
    return true
  }

  /**
   * End the editor column, asking only when Neovim refuses to leave.
   *
   * `:qa` is the question: Neovim exits when every buffer can be written and
   * refuses (E37) when one cannot — an unnamed draft, a read-only file, a
   * directory that disappeared. Autosave already wrote everything it could, so
   * a refusal is the one case worth a dialog. No step may leave Neovim waiting
   * on a prompt, or the column would look frozen: every write is `silent!`, and
   * the failure is reported in the dialog.
   */
  const leave = async (): Promise<boolean> => {
    let failedSave = false
    for (;;) {
      const editor = runtimes.get('editor')
      if (editor === undefined) return true
      editorCommand(editor.session, 'qa')
      // A UI column reports its exit, so waiting costs nothing and a slow quit
      // finishes without a dialog; a pty column keeps the old short grace, where
      // "gone" is the only signal there is.
      const grace = editor.session instanceof NvimUi ? (failedSave ? 1_500 : 1_500) : failedSave ? 1_500 : 1_200
      if (await gone(grace)) return true
      const choice = await overlays.dialog<ConfirmChoice>(
        done => new ConfirmOverlay({ color: config.color, failedSave, onChoose: done }),
        { cancel: { value: 'cancel' } },
      )
      if (choice === 'cancel') return false
      const session = runtimes.get('editor')?.session
      if (session === undefined) return true
      if (choice === 'discard') {
        editorCommand(session, 'qa!')
        return await gone(800)
      }
      editorCommand(session, 'silent! wall')
      failedSave = true
    }
  }

  const reset = (): void => {
    close()
    for (const kind of [...runtimes.keys()]) drop(kind)
  }

  const saveAll = async (): Promise<void> => {
    const editor = runtimes.get('editor')
    if (editor === undefined) return
    // `silent!` keeps a refusal (an unnamed buffer) from painting over the frame;
    // the wait is the pty round trip, not the size of the file.
    editorCommand(editor.session, 'silent! wall')
    await new Promise(resolve => setTimeout(resolve, 250))
  }

  /** Stop every process without repainting: the window is going away. */
  const dispose = (): void => {
    focused = false
    visibleKind = undefined
    for (const kind of [...runtimes.keys()]) {
      const runtime = runtimes.get(kind)
      seats.get(kind)?.()
      seats.delete(kind)
      runtime?.session.dispose()
    }
    runtimes.clear()
  }

  let shut = false
  ctx.effect(() => () => {
    shut = true
    dispose()
    layout.setPane(undefined)
  }, 'hulala: pane processes')

  ctx.provide('hulalaPanes', {
    get running() { return runtimes.size > 0 },
    get visible() { return visibleKind },
    get shown() { return layout.paneId === SIDEBAR_ID },
    get focused() { return focused },
    open,
    hide,
    focus,
    openFile,
    close,
    blur,
    unfocus,
    refocus,
    drop,
    reset,
    dispose,
    input: (data: string) => { visibleRuntime()?.session.input(data) },
    pasteImage: image => {
      const runtime = runtimes.get('editor')
      if (runtime === undefined || !(runtime.session instanceof NvimUi)) return false
      runtime.session.pasteImage(image)
      return true
    },
    ownsEscape: () => {
      const runtime = focused ? visibleRuntime() : undefined
      if (runtime === undefined) return false
      return paneOwnsEscape(runtime.kind, {
        editorMode: runtime.kind === 'editor' && runtime.session instanceof NvimUi
          ? runtime.session.currentMode()
          : undefined,
        alternateScreen: runtime.kind === 'terminal' && runtime.session.alternateScreen(),
      })
    },
    leave,
    saveAll,
    get divider() { return divider.component },
    setDividerHover,
    dragDividerTo,
    moveDivider,
    handOffDivider,
    setComposer: (component: Component) => { composer = component },
  })
}

/** Cordis object-form plugin. */
export const panesPlugin = {
  name: 'hulala-panes',
  inject: ['hulalaTerminal', 'hulalaRender', 'hulalaLayout', 'hulalaOverlays', 'hulalaEditor', 'hulalaViewModel', 'backend'],
  apply,
}
