/**
 * The Session rail: the left column, its filter, its fold state and its clock.
 *
 * The rail owns no Session data — it renders the list the session plugin keeps
 * and asks it to open a row. What it does own is the part that is genuinely its
 * own: which directory's `More` row was taken, whether everything is expanded,
 * the current filter, and whether the keyboard is inside it.
 *
 * Its clock is the reason it is a plugin rather than a view: a running Session
 * animates at ten frames a second and an idle one needs a tick per second to
 * keep relative times honest, so there is a timer whose interval changes with
 * the content. That timer is an effect, so a window that ends for any reason
 * stops it.
 *
 * @module hulala-cli/tui/plugins/rail
 */
import type { Context } from '@deepseek-ai/cordis'
import { t } from '../i18n/index.js'
import { SessionRail, railLists } from '../view/sessionRail.js'
import { splitDivider } from '../view/splitDivider.js'
import { DIVIDER_STEP, railFits, railWidthFor } from '../view/layout.js'

/**
 * How often the visible rail re-reads the open directory's Git branch.
 *
 * The checkout can move under the window (the agent or the shell column runs
 * `git switch`) and no Host event names that, so a quiet poll keeps the row
 * honest; switching Sessions, pressing `r` and regaining window focus refresh
 * it sooner.
 */
const BRANCH_REFRESH_MS = 5_000

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The left column: list, filter, fold state and clock. */
    hulalaRail: TuiRail
  }
}

/** What the client asks the rail for. */
export interface TuiRail {
  /** The keyboard is inside the rail. */
  readonly focused: boolean
  /** The rail is drawn at this terminal width. */
  readonly shown: boolean
  /**
   * `Ctrl-D`: put the rail away and hand the keyboard back.
   *
   * Called only while the rail has the keyboard: `Ctrl-D` is a cycle, and a rail
   * that has kept the keyboard is the one the key takes away. The composer is
   * the keyboard's home, so it takes the keyboard back — brought on screen again
   * when it had been put away. Whether the rail fits is the layout's decision, so
   * this never closes a rail that only a resize removed.
   */
  hide(): void
  /** Move the keyboard to the rail, showing it if it was hidden. */
  focus(): void
  /** Move the keyboard back to the composer; the rail stays visible. */
  blur(): void
  /**
   * `Shift-Cmd-N` / `Shift-Cmd-P`: open the Session below or above this one.
   *
   * The walk follows the list's order, not what the column is painting, so the
   * key is the same gesture whether the rail is shown, hidden or folded. The
   * keyboard stays where it is — this moves Sessions, not focus.
   * @param direction - `1` for the next Session, `-1` for the previous one.
   */
  step(direction: -1 | 1): void
  /**
   * Let go of the keyboard without saying where it goes next.
   *
   * The focus moving to another panel is what hands it on, so the rail only
   * drops its own state: the cursor keeps its row, the filter is cleared, and a
   * conversation that was deliberately put away stays away.
   */
  unfocus(): void
  /** The rail's filter box has the keyboard, not the list. */
  readonly filterFocused: boolean
  /** One raw key event, while the rail owns the keyboard. */
  handleInput(data: string): void
  /** Re-decide the repaint cadence (called after a geometry change). */
  sync(): void
  /**
   * Move the rail's divider one step.
   *
   * `-1` moves the boundary left (the rail narrows), `1` moves it right (the
   * rail widens). A no-op while the rail is not drawn.
   */
  moveDivider(direction: -1 | 1): void
}

/** Colour flag, the closing predicate, and the notice sink. */
export interface RailPluginConfig {
  readonly color: boolean
  /** Whether the window is closing; the rail refuses to take focus then. */
  isClosing: () => boolean
}

/** Provide the left column. */
export function apply(ctx: Context, config: RailPluginConfig): void {
  const render = ctx.hulalaRender
  const layout = ctx.hulalaLayout
  const session = ctx.hulalaSession
  const backend = ctx.backend
  const { terminal, focus: focusOn } = ctx.hulalaTerminal
  const { reducer } = ctx.hulalaViewModel
  const composer = ctx.hulalaComposer

  let focused = false
  let query = ''
  let allExpanded = false
  /** The current directory's `More` row was taken; reset when that directory changes. */
  let revealed = false
  let timer: ReturnType<typeof setInterval> | undefined
  let timerMs = 0
  let lastCwd = session.cwd
  /** The open directory's branch, absent outside a Git checkout. */
  let branch: string | undefined
  /** The directory the newest branch read names, and when it started. */
  let branchCwd: string | undefined
  let branchReadAt = 0
  /** Dropped out-of-order answers: only the newest read may fill the row. */
  let branchGeneration = 0
  let railWasShown = false

  // One row belongs to the frame: the status band under the columns.
  const pageRows = (): number => Math.max(1, (terminal.rows - 1) - 3)

  /**
   * Read the branch of the open directory, when it changed or when forced.
   *
   * A changed directory clears the old branch before the read so another tree's
   * branch never sits under this directory's name while the Host answers. Every
   * failure is "no branch row", never an error in the rail.
   */
  const loadBranch = (force = false): void => {
    const target = session.cwd
    const changed = branchCwd !== target
    if (!force && !changed) return
    branchCwd = target
    if (changed && branch !== undefined) {
      branch = undefined
      render.request()
    }
    const generation = ++branchGeneration
    branchReadAt = Date.now()
    const read = backend.gitBranch
    if (read === undefined) {
      if (branch !== undefined) {
        branch = undefined
        render.request()
      }
      return
    }
    void read.call(backend, target)
      .then((value) => {
        if (generation !== branchGeneration) return
        branch = value
        render.request()
      })
      .catch(() => {
        if (generation !== branchGeneration) return
        branch = undefined
        render.request()
      })
  }

  const rail = new SessionRail({
    state: () => ({
      sessions: session.sessions,
      cwd: session.cwd,
      currentId: session.id,
      query,
      allExpanded,
      revealed,
      // Rows between the header and the `all` row, minus the `+ new session` row.
      pageRows: pageRows(),
      now: Date.now(),
      ...(branch === undefined ? {} : { branch }),
      pendingInteractions: ctx.get('hulalaInteractions')?.pendingSessions,
    }),
    rows: () => Math.max(4, terminal.rows - 1),
    color: config.color,
    // A modal owns the keyboard without being a panel, so the rail is not the
    // current surface while one is up: it fades with the rest of the frame.
    focused: () => focused && ctx.get('hulalaFocus')?.modal !== true,
    onOpen: id => { void session.open(id).finally(() => blur()) },
    onNew: () => { void session.startNew().finally(() => blur()) },
    onQuery: (next: string) => { query = next; render.request() },
    onAllExpanded: (expanded: boolean) => { allExpanded = expanded; syncTimer(); render.request() },
    onRevealed: (next: boolean) => { revealed = next; render.request() },
    onRefresh: () => { void session.refresh(); loadBranch(true) },
    // The pointer sits on a column, not on the rule beside it.
    onPointer: () => layout.clearDividerHover(),
    // A press is the user pointing at the list: the coordinator clears whichever
    // column had the keyboard, then this rail takes it.
    onFocus: () => ctx.get('hulalaFocus')?.rail(),
  })
  /** The rule is already hovered; its pointer shape needs no second write. */
  let dividerHovered = false
  /**
   * The side effect of the rule's hover state: the pointer shape and a repaint.
   *
   * The glyph belongs to the divider itself; OSC 22 asks the terminal for a
   * resize pointer (Ghostty, kitty, xterm) and the others ignore the sequence.
   */
  const setDividerHover = (hovered: boolean): void => {
    if (dividerHovered === hovered) return
    dividerHovered = hovered
    terminal.write(hovered ? '\u001b]22;ew-resize\u001b\\' : '\u001b]22;default\u001b\\')
    render.request()
  }
  /**
   * The rail's rule is a real drag target.
   *
   * The rail used to be a fixed share, so its rule was painted with no pointer
   * handling. It is a column the user can size now, which makes this the same
   * divider as the sidebar's: the drag reports how far it moved and the frame
   * decides what that means for the columns on either side.
   */
  const divider = splitDivider({
    rows: () => Math.max(1, terminal.rows - 1),
    color: config.color,
    // The conversation beside the rail carries the terminal's own background.
    background: () => '',
    onDrag: screenX => layout.moveRailDivider(screenX - layout.railDividerColumn),
    onHover: setDividerHover,
  })

  layout.register('rail', {
    id: 'sessions',
    component: rail,
    divider: divider.component,
    width: () => railWidthFor(terminal.columns),
    onConversationPointer: () => divider.setHovered(false),
  })

  const shown = (): boolean => layout.railShown

  /** One keyboard step of the rail's divider, in the key's direction. */
  const moveDivider = (direction: -1 | 1): void => {
    layout.moveRailDivider(direction * DIVIDER_STEP)
  }

  const hasRunning = (): boolean => {
    if (!shown()) return false
    const lists = railLists({
      sessions: session.sessions,
      cwd: session.cwd,
      currentId: session.id,
      query,
      allExpanded,
      revealed,
      pageRows: pageRows(),
      now: 0,
    })
    return [...lists.current, ...lists.foreign].some(row => row.running)
  }

  /**
   * Repaint cadence for the rail.
   *
   * A running Session animates at ten frames a second; otherwise the rail only
   * needs the relative-time labels to stay current, which is a one-second tick.
   * Nothing ticks while the rail is put away.
   */
  const syncTimer = (): void => {
    const wanted = shown() ? (hasRunning() ? 100 : 1_000) : undefined
    if (wanted === undefined) {
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
      timerMs = 0
      return
    }
    if (timer !== undefined && timerMs === wanted) return
    if (timer !== undefined) clearInterval(timer)
    timerMs = wanted
    timer = setInterval(() => {
      if (backend.gitBranch !== undefined && Date.now() - branchReadAt >= BRANCH_REFRESH_MS) loadBranch(true)
      render.request()
    }, wanted)
  }

  /** Drop the rail's claim on the keyboard, leaving focus to the next owner. */
  const unfocus = (): void => {
    if (!focused) return
    focused = false
    query = ''
    render.request()
  }

  const blur = (): void => {
    if (!focused) return
    unfocus()
    // The composer is the keyboard's home. If the conversation was put away,
    // leaving the rail brings it back rather than focusing a column that is not
    // painted; the rail itself stays open.
    if (!layout.conversationShown) layout.setConversationVisible(true)
    focusOn(composer.editor)
    render.request()
  }

  const focus = (): void => {
    if (config.isClosing()) return
    if (!railFits(terminal.columns, layout.paneId !== undefined, layout.railWidth)) {
      reducer.addNotice(t('rail.tooNarrow'))
      render.repaint()
      return
    }
    focused = true
    query = ''
    loadBranch(true)
    // The rail reads keys, not text (`imePolicy` on `SessionRail`), so focus is
    // what switches the input source to English — here and only here.
    rail.startEditing(session.id)
    layout.setRailVisible(true)
    focusOn(rail)
    syncTimer()
    render.request()
  }

  /**
   * `Ctrl-D`: a rail with the keyboard is put away; a hidden one comes back.
   *
   * The panel key cycle lives in the command surface (`commands.focusPanel`),
   * because it has to count the panels the frame is drawing; this is the rail's
   * half of it. The composer is the keyboard's home, so the rail hands it back
   * on the way out.
   */
  const hide = (): void => {
    if (config.isClosing()) return
    if (!layout.railShown) return
    const hadKeyboard = focused
    focused = false
    query = ''
    layout.setRailVisible(false)
    // Putting the rail away can leave the frame without the conversation; the
    // layout refuses to draw an empty frame, so bring it back before focusing.
    if (!layout.conversationShown) layout.setConversationVisible(true)
    if (hadKeyboard) focusOn(composer.editor)
    syncTimer()
    render.request()
  }

  // A geometry change can take the rail's columns away; the keyboard must not
  // stay on a column that is no longer painted.
  layout.onChange(() => {
    if (focused && !layout.railShown) {
      focused = false
      // The rail can be taken away by a narrow terminal. The keyboard cannot stay
      // on a column that is not painted, so it returns to the composer.
      if (!layout.conversationShown) layout.setConversationVisible(true)
      focusOn(composer.editor)
    } else if (focused) {
      focusOn(rail)
    }
    const visible = layout.railShown
    if (visible && !railWasShown) loadBranch(true)
    railWasShown = visible
    syncTimer()
  })

  // The rail's cursor follows the open Session, and its fold state is per
  // directory: a Session that moved somewhere else starts collapsed again.
  ctx.on('hulala/session-opened', id => {
    blur()
    rail.selectCurrent(id)
    if (lastCwd !== session.cwd) revealed = false
    lastCwd = session.cwd
    loadBranch(true)
    syncTimer()
    render.request()
  })
  ctx.on('hulala/session-changed', () => {
    rail.selectCurrent(session.id)
    loadBranch()
    syncTimer()
  })
  // A window that just came back to the front is the one moment a checkout made
  // elsewhere is likely to have moved; read it before the next frame.
  ctx.hulalaTerminal.observeFocus((focusedNow) => {
    if (focusedNow) loadBranch(true)
  })

  loadBranch()
  render.onSync(syncTimer)

  ctx.effect(() => () => {
    branchGeneration += 1
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
    timerMs = 0
  }, 'hulala: rail clock')

  ctx.provide('hulalaRail', {
    get focused() { return focused },
    get shown() { return shown() },
    get filterFocused() { return rail.filterFocused },
    hide,
    focus,
    blur,
    unfocus,
    step: (direction: -1 | 1) => { rail.step(direction) },
    handleInput: (data: string) => { rail.handleInput(data) },
    sync: syncTimer,
    moveDivider,
  })
}

/** Cordis object-form plugin. */
export const railPlugin = {
  name: 'hulala-rail',
  inject: ['backend', 'hulalaRender', 'hulalaLayout', 'hulalaSession', 'hulalaTerminal', 'hulalaViewModel', 'hulalaComposer'],
  apply,
}
