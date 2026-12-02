/**
 * The composer: the one line the user types into, and the dock slot that lets a
 * picker or a pending card take its place.
 *
 * Two things live here because they are the same surface. The `PromptEditor`
 * owns the draft, history and submit gestures; the `ComposerSlot` swaps the
 * whole input block for a panel without the dock ever losing its row — which is
 * why a picker and an approval or question waiting to be answered are not
 * overlays: they keep the layout stable and return the composer in the same tick
 * they close.
 *
 * The theme is here too. Both the composer and the transcript read it, but the
 * editor's colour set is what the composer is built from, so it is resolved once
 * with the composer rather than passed around.
 *
 * @module hulala-cli/tui/plugins/composer
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Component } from '@earendil-works/pi-tui'
import { buildTheme, faintCursorSgr, type ThemeSet } from '../view/theme.js'
import { PromptEditor } from '../view/promptEditor.js'
import { ComposerSlot } from '../view/composerSlot.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The input line, its theme, and the dock slot a picker can borrow. */
    hulalaComposer: TuiComposer
  }
}

/** What the rest of the client may do with the composer. */
export interface TuiComposer {
  /** The component that occupies `dock.input`, and the panel it can lend it to. */
  readonly slot: ComposerSlot
  /** The editor inside it; focus target and draft owner. */
  readonly editor: PromptEditor
  /** Resolved colour set, shared with the transcript. */
  readonly theme: ThemeSet
  /**
   * Run one panel in the composer's place.
   *
   * Two callers use it: a selector the user asked for (`/model`, `/login`,
   * `/permission`), and a pending card the agent is waiting to have answered (an
   * approval, a question). Both are the same gesture from the frame's side — the
   * composer steps aside, the keyboard goes to what replaced it, and the dock
   * grows by that panel's own height instead of a dialog covering the transcript.
   *
   * The panel takes focus and keeps the app's global keys (interrupt, double
   * `Esc`, pane chords) out of the way until it resolves; the composer comes
   * back in the same tick, so the dock never loses its slot.
   * @param build - receives the resolver the panel calls when it is done.
   * @param options - where the keyboard goes back to, when not the composer.
   * @returns the panel's result.
   */
  panel<T>(
    build: (done: (value: T) => void) => Component,
    options?: DockPanelOptions,
  ): Promise<T>
}

/** How a panel borrowing the dock ends. */
export interface DockPanelOptions {
  /**
   * Take the keyboard back when the panel closes.
   *
   * A command ends in the composer — that is where the user typed it and where
   * the next one goes. A pending card is not a command: it arrived while the
   * user was somewhere else, and answering it must not move the caret out of a
   * column or put the composer in front of the Session rail. The owner of the
   * dock restores that surface itself, through the focus service, because it is
   * the one that knows which panel had the keyboard before the card arrived.
   */
  readonly restore?: () => void
}

/** Colour flag for the terminal this client attached to. */
export interface ComposerPluginConfig {
  readonly color: boolean
}

/** Build the composer and claim `dock.input`. */
export function apply(ctx: Context, config: ComposerPluginConfig): void {
  const { screen, focus: focusOn, setPaging, setMenuPaging } = ctx.hulalaTerminal
  const render = ctx.hulalaRender
  const layout = ctx.hulalaLayout
  const nvim = ctx.hulalaEditor
  const overlays = ctx.hulalaOverlays

  const theme = buildTheme(config.color)
  const editor = new PromptEditor(screen, theme.editor, {
    color: config.color,
    faintCursor: () => faintCursorSgr(config.color, nvim.theme.background, nvim.theme.foreground),
    // While the completion menu is up, PageUp/PageDown page its five-row window
    // instead of the transcript — pi's `capturesViewportInput`, arbitrated here
    // because the alt-screen viewport claims those keys before the editor.
    onMenuOpen: open => setMenuPaging(open),
  })
  // `/model` and `/login` take the composer's place in the dock, as pi's
  // pickers do; the layout always holds this slot instead of the editor.
  const slot = new ComposerSlot(editor)

  layout.register('dock.input', { id: 'composer', component: slot })

  const panel = <T>(
    build: (done: (value: T) => void) => Component,
    options: DockPanelOptions = {},
  ): Promise<T> => {
    return new Promise<T>(resolve => {
      let settled = false
      const finish = (value: T): void => {
        if (settled) return
        settled = true
        release()
        slot.restore()
        setPaging(true)
        // The panel is gone from the frame, so the keyboard has to leave it:
        // back to the surface that lent the slot, or to the composer.
        const restore = options.restore
        if (restore !== undefined) restore()
        // A restore that declines — a column that closed, a rail that no longer
        // fits — would leave the keys on a component the frame does not draw.
        if (restore === undefined || screen.getFocusedComponent() === built) focusOn(editor)
        render.reconcile('slot')
        resolve(value)
      }
      const built = build(finish)
      const release = overlays.hold()
      slot.show(built)
      // The panel pages its own content, so the transcript must not claim
      // PageUp/PageDown while it is up.
      setPaging(false)
      focusOn(built)
      render.reconcile('slot')
    })
  }

  ctx.provide('hulalaComposer', { slot, editor, theme, panel })
}

/** Cordis object-form plugin. */
export const composerPlugin = {
  name: 'hulala-composer',
  inject: ['hulalaTerminal', 'hulalaRender', 'hulalaLayout', 'hulalaEditor', 'hulalaOverlays'],
  apply,
}
