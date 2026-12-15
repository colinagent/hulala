/**
 * Everything that takes the keyboard away from the composer.
 *
 * One counter decides whether the app's global keys are live: while any modal or
 * in-dock panel is up, `open > 0` and the input listener stops interpreting
 * chords, double-`Esc` and interrupts. That is why the counter has to have one
 * owner — the editor's own dialogs once leaked a count and the composer looked
 * dead, which is the failure this plugin exists to make impossible.
 *
 * Three ways a surface takes the keyboard away from the composer:
 *
 * - `dialog()` — a client dialog (settings, help, palette, language, a remote
 *   or update confirmation). Like pi's editor-slot dialogs it takes the
 *   composer's place in the dock when the window has one on screen; `modal()`
 *   is only the fallback for a frame with no composer (e.g. `/chat`).
 * - `present()` — a pending card (an approval or a question). It stands in the
 *   composer's dock when the window has one on screen, and floats above the
 *   frame (`modal()`) when it does not.
 * - `hold()` — a panel that occupies the composer's own slot: a selector the
 *   user ran (`/model`, `/login`), a dialog, or a pending card `present()` stood
 *   in it. It only reserves the count; drawing it is the composer plugin's
 *   business.
 *
 * @module hulala-cli/tui/plugins/overlays
 */
import type { Context } from '@deepseek-ai/cordis'
import { ApprovalOverlay, type ApprovalDecision } from '../view/overlays/approval.js'
import { QuestionOverlay, type QuestionResult } from '../view/overlays/question.js'
import type { TerminalApproval, TerminalQuestion, TerminalQuestionAnswer } from '../data/remote.js'
import type { Component, OverlayHandle, OverlayOptions } from '@earendil-works/pi-tui'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The composer-slot panels, their no-dock fallback, and their keyboard hold. */
    hulalaOverlays: TuiOverlays
  }
}

/** How a stack of question cards ended. */
export type QuestionPresentation =
  /** Every question of the request was answered, in order. */
  | { kind: 'answered'; answers: TerminalQuestionAnswer[] }
  /** The user dismissed a blocking card, or the request aborted under it. */
  | { kind: 'cancelled' }
  /** A timed card's window closed; the Host keeps the call answerable. */
  | { kind: 'timed-out' }
  /** The user put a timed card away; it is still pending. */
  | { kind: 'parked' }
  /** The user handed the request to another answerer. */
  | { kind: 'delegate' }

/** What a question presentation knows about the request behind it. */
export interface QuestionPresentationOptions {
  /** Cancellation lifetime of the pending request. */
  readonly signal?: AbortSignal
  /** Wall-clock deadline of a timed call, when the Host gave one. */
  readonly deadline?: number
  /** `Esc` parks the card instead of cancelling it. */
  readonly parkable?: boolean
  /** The card reopens a call whose foreground window already closed. */
  readonly continued?: boolean
}

/** What the rest of the client may do with overlays. */
export interface TuiOverlays {
  /** How many keyboard-owning surfaces are up. Non-zero silences global keys. */
  readonly open: number
  /**
   * Reserve the keyboard without drawing anything.
   * @returns idempotent release.
   */
  hold(): () => void
  /**
   * Show a component above the frame and resolve when it settles.
   *
   * Only used when the frame has no composer dock to stand in; client dialogs
   * call {@link dialog} so they render in the dock like pi's editor-slot
   * panels.
   * @param build - receives the resolver the component calls when it is done.
   * @param options - pi-tui overlay placement.
   * @param cancel - the value an editor-owned dialog resolves to when its
   *   column disappears; omitted for dialogs the client itself owns.
   */
  modal<T>(
    build: (done: (value: T) => void) => Component,
    options?: OverlayOptions,
    cancel?: { value: T },
  ): Promise<T>
  /**
   * Show a client dialog in the composer's dock, replacing the input like pi's
   * editor-slot dialogs. Falls back to a bottom overlay only when no composer is
   * on screen.
   * @param build - receives the resolver the component calls when it is done.
   * @param options - `cancel` settles an editor-owned dialog when its column
   *   disappears, matching {@link modal}.
   * @returns the dialog's result.
   */
  dialog<T>(
    build: (done: (value: T) => void) => Component,
    options?: { cancel?: { value: T } },
  ): Promise<T>
  /** Settle every dialog an editor column owned (its process exited). */
  cancelEditorModals(): void
  showApproval(request: TerminalApproval): Promise<ApprovalDecision>
  /** One question card, for the caller that drives a request itself. */
  showQuestion(
    question: TerminalQuestion,
    options?: QuestionPresentationOptions,
  ): Promise<QuestionResult>
  /**
   * Ask every question in order.
   *
   * A dump of the first card ends the whole presentation: the caller has either
   * parked it, timed it out, or handed the request on, and asking the next
   * question of a request nobody is showing would be answering on their behalf.
   */
  handleQuestions(
    questions: readonly TerminalQuestion[],
    options?: QuestionPresentationOptions,
  ): Promise<QuestionPresentation>
  /** The conflict dialog autosave raises when a buffer and the disk diverged. */
}

/** Colour flag plus the debug sink; both belong to the client, not the plugin. */
export interface OverlaysPluginConfig {
  readonly color: boolean
  readonly debug: (message: string) => void
}

/** Provide the overlay surface. */
export function apply(ctx: Context, config: OverlaysPluginConfig): void {
  const { terminal, screen, announce, refreshIme, releaseHeldFocus } = ctx.hulalaTerminal
  const render = ctx.hulalaRender
  let open = 0
  /** Dialogs the editor column owns; settled when that column disappears. */
  const editorModals = new Set<() => void>()

  const hold = (): (() => void) => {
    open += 1
    let released = false
    return () => {
      if (released) return
      released = true
      open -= 1
    }
  }

  const modal = <T>(
    build: (done: (value: T) => void) => Component,
    options: OverlayOptions = {},
    cancel?: { value: T },
  ): Promise<T> => {
    config.debug('modal open')
    return new Promise<T>(resolve => {
      let handle: OverlayHandle | undefined
      let settled = false
      const release = hold()
      const finish = (value: T): void => {
        if (settled) return
        settled = true
        release()
        editorModals.delete(cancelWith)
        handle?.hide()
        // A panel that asked for the keyboard while the dialog was up gets it
        // now; the overlay's own restore target would otherwise be a surface the
        // layout has already taken away.
        releaseHeldFocus()
        // The keyboard is back on whatever the overlay covered: say what that
        // surface reads, so a dialog over the composer gives English back.
        refreshIme()
        // Rows the dialog covered are painted again from the frame under it, not
        // from the dialog: the model held the composited screen, so every row it
        // touched is repainted rather than diffed against a layer that is gone.
        render.reconcile('overlay')
        resolve(value)
      }
      const cancelWith = (): void => { if (cancel !== undefined) finish(cancel.value) }
      if (cancel !== undefined) editorModals.add(cancelWith)
      const overlay = build(finish)
      handle = screen.showOverlay(overlay, options)
      // An overlay is pushed onto the screen's stack rather than focused through
      // the terminal, so it reports itself here: a confirmation is a command
      // surface, a question with a free-text answer is not. A non-capturing
      // overlay never took the keyboard, so it has nothing to report.
      if (screen.getFocusedComponent() === overlay) announce(overlay)
    })
  }

  /** The dock restoration that matches where the keyboard was before opening. */
  const restoreFocus = (): { restore?: () => void } => {
    const focus = ctx.get('hulalaFocus')
    const was = focus?.panel ?? 'composer'
    const kind = ctx.get('hulalaPanes')?.visible
    return was === 'rail'
      ? { restore: () => { focus?.rail() } }
      : was === 'pane' && kind !== undefined
        ? { restore: () => { focus?.pane(kind) } }
        : {}
  }

  /**
   * Draw a pending card where the user is already looking.
   *
   * An approval and a question are both something the user has to answer before
   * the turn can go on, and the composer is the surface that answer belongs to:
   * drawn in its place the card keeps the conversation above it readable, and the
   * dock grows by exactly the card's own height instead of burying the transcript
   * under a dialog in the middle of the frame.
   *
   * A frame with no composer on screen has no dock to stand in — `/chat` and
   * Neovim-only mode put the conversation away — so the card floats above that
   * frame instead. A blocking question with no visible card would hang the turn
   * with nothing to press.
   *
   * The same applies to a dock a selector is already using: taking the slot from
   * `/model`, `/login` or `/permission` would drop the picker for good, and its
   * own settlement — the keyboard hold it owns — would never run.
   * @param build - receives the resolver the card calls when it is done.
   * @returns the card's result.
   */
  const present = <T>(build: (done: (value: T) => void) => Component): Promise<T> => {
    // Read lazily: the composer injects this plugin, so asking for it during
    // apply() would close the cycle the injection graph already refuses.
    const composer = ctx.get('hulalaComposer')
    if (
      composer === undefined
      || composer.slot.replaced
      || ctx.get('hulalaLayout')?.conversationShown !== true
    ) {
      return modal(build, { anchor: 'bottom-center', width: 72 })
    }
    // The answer is typed into the dock, so the dock owns the keyboard while the
    // card is up. A column holding it must let go first: the frame draws the
    // dock faint whenever a panel other than the composer has the keys, and a
    // faint card is a card that reads as already dismissed.
    const focus = ctx.get('hulalaFocus')
    const was = focus?.panel ?? 'composer'
    const restore = restoreFocus()
    if (was !== 'composer') focus?.composer()
    config.debug('dock open')
    return composer.panel(build, restore)
  }

  const dialog = <T>(
    build: (done: (value: T) => void) => Component,
    options: { cancel?: { value: T } } = {},
  ): Promise<T> => {
    const composer = ctx.get('hulalaComposer')
    if (
      composer === undefined
      || composer.slot.replaced
      || ctx.get('hulalaLayout')?.conversationShown !== true
    ) {
      return modal(build, { anchor: 'bottom-center', width: 72 }, options.cancel)
    }
    const focus = ctx.get('hulalaFocus')
    const restore = restoreFocus()
    if ((focus?.panel ?? 'composer') !== 'composer') focus?.composer()
    config.debug('dock open')
    let cancelWith: (() => void) | undefined
    const result = composer.panel<T>(done => {
      const finish = (value: T): void => {
        if (cancelWith !== undefined) editorModals.delete(cancelWith)
        done(value)
      }
      if (options.cancel !== undefined) {
        cancelWith = () => { finish(options.cancel!.value) }
        editorModals.add(cancelWith)
      }
      return build(finish)
    }, restore)
    void result.finally(() => {
      if (cancelWith !== undefined) editorModals.delete(cancelWith)
    })
    return result
  }

  const showApproval = (request: TerminalApproval): Promise<ApprovalDecision> => {
    const signal = request.signal
    return present<ApprovalDecision>(done => {
      if (signal !== undefined) signal.addEventListener('abort', () => done('cancelled'), { once: true })
      return new ApprovalOverlay({
        toolName: request.toolName,
        ...(request.reason === undefined ? {} : { reason: request.reason }),
        color: config.color,
        // A getter, read at render time: the card's height is the dock's, so a
        // window resized while it waits has to change its ceiling too.
        rows: () => terminal.rows,
        onDecide: done,
      })
    })
  }

  const showQuestion = (
    question: TerminalQuestion,
    options: QuestionPresentationOptions = {},
  ): Promise<QuestionResult> => {
    const signal = options.signal
    return present<QuestionResult>(done => {
      /** One settle path: every way out has to stop the timer and the clock. */
      let timer: ReturnType<typeof setTimeout> | undefined
      let ticker: ReturnType<typeof setInterval> | undefined
      const finish = (result: QuestionResult): void => {
        if (timer !== undefined) clearTimeout(timer)
        if (ticker !== undefined) clearInterval(ticker)
        timer = undefined
        ticker = undefined
        done(result)
      }
      if (signal !== undefined) signal.addEventListener('abort', () => finish({ kind: 'cancel' }), { once: true })
      if (options.deadline !== undefined) {
        // The time left is the Host's own reading, so the card closes when the
        // Host's deadline says it does — not a second after a local guess.
        const remaining = options.deadline - Date.now()
        if (remaining <= 0) queueMicrotask(() => finish({ kind: 'timeout' }))
        else timer = setTimeout(() => finish({ kind: 'timeout' }), remaining)
        ticker = setInterval(() => render.repaint(), 1_000)
        ticker.unref?.()
      }
      return new QuestionOverlay({
        question,
        color: config.color,
        // Read per frame, so a resize while the card is up is respected.
        rows: () => terminal.rows,
        ...(options.deadline === undefined ? {} : { deadline: options.deadline }),
        ...(options.parkable === undefined ? {} : { parkable: options.parkable }),
        ...(options.continued === undefined ? {} : { continued: options.continued }),
        onResult: finish,
      })
    })
  }

  ctx.effect(() => () => {
    for (const cancel of [...editorModals]) cancel()
    editorModals.clear()
    render.reconcile('overlay')
  }, 'hulala: settle editor dialogs')

  ctx.provide('hulalaOverlays', {
    get open() { return open },
    hold,
    modal,
    dialog,
    cancelEditorModals: () => { for (const cancel of [...editorModals]) cancel() },
    showApproval,
    showQuestion,
    handleQuestions: async (questions, options = {}) => {
      const answers: TerminalQuestionAnswer[] = []
      for (const question of questions) {
        const result = await showQuestion(question, options)
        if (result.kind === 'answer') {
          answers.push({ id: question.id, ...result.answer })
          continue
        }
        if (result.kind === 'cancel') return { kind: 'cancelled' }
        if (result.kind === 'timeout') return { kind: 'timed-out' }
        if (result.kind === 'park') return { kind: 'parked' }
        return { kind: 'delegate' }
      }
      return { kind: 'answered', answers }
    },
  })
}

/** Cordis object-form plugin. */
export const overlaysPlugin = { name: 'hulala-overlays', inject: ['hulalaTerminal', 'hulalaRender'], apply }
