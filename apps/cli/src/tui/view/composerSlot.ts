/**
 * The dock slot that holds the composer, a selector, or a pending card.
 *
 * pi replaces its editor with the model/login pickers instead of floating a
 * dialog over the conversation (`editorContainer` in `interactive-mode`). The
 * same swap happens here: the layout always contains this slot, and `/model`,
 * `/login` and an approval or question waiting to be answered put their panel in
 * it so it frames itself with its own rules where the composer was. The card
 * above all else gains from it: the conversation keeps the rows a floating
 * dialog would have covered.
 *
 * @module hulala-cli/tui/view/composerSlot
 */
import type { Component } from '@earendil-works/pi-tui'

export class ComposerSlot implements Component {
  private readonly composer: Component
  private active: Component

  constructor(composer: Component) {
    this.composer = composer
    this.active = composer
  }

  /** Whether a selector currently owns the slot. */
  get replaced(): boolean {
    return this.active !== this.composer
  }

  /** Put `component` where the composer was. */
  show(component: Component): void {
    this.active = component
  }

  /** Put the composer back. */
  restore(): void {
    this.active = this.composer
  }

  render(width: number): readonly string[] {
    return this.active.render(width)
  }

  invalidate(): void {
    this.active.invalidate()
  }
}
