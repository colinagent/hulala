/**
 * Footer row under the columns: the checkout's branch on the left, the
 * readings and model in the middle, and the rotating usage hint on the right.
 *
 * The row is the frame's bottom band — a full-width surface in the status
 * colour — rather than a rule under the composer. That is what lets the column
 * dividers stop above it: a horizontal rule here would meet every divider, and
 * the band separates the footer from the columns without drawing a line at all.
 * The readings: context occupancy
 * (`14.2%/1.0M`), decode speed (`269 tok/s`), session tokens (`118M tok`) and
 * the cache-hit share of prompt-side input. All four are the Host's own figures
 * — `contextPressure`, `sessionStats` and `tokenUsage` — so this band can be
 * compared with DSH's stats table without a second opinion about what a step's
 * output tokens were timed against. Nothing stands in for them: an empty band
 * until the first provider report is honest, and the version is not something
 * the footer has to carry. The working directory is the rail's header, not the
 * band's.
 *
 * The centre slot continues into the model and the thinking level it runs at
 * (`deepseek-flash • max`). The provider stays out of it: `deepseek-official`
 * is the same word for every Session of a setup, and on a narrow terminal it
 * was the first thing the band had to cut. The full route is still printed by
 * `/model` and by `/status`. The level is `reasoningEffort` when `/model`
 * recorded one, else the catalog default the Host would apply; a model that
 * does not reason adds nothing.
 *
 * The left slot names the open directory's checked-out Git branch (`⎇ main`)
 * when the Host reports one. There is no placeholder outside Git: the slot is
 * simply empty and the centre keeps its distance from the band's edge.
 *
 * The Session's permission preset is not a reading and is not shown here: it
 * belongs to `/permission` and to `/status`, which is where the user asks for
 * configuration rather than for the running figures.
 *
 * @module hulala-cli/tui/view/statusBar
 */
import type { Component } from '@earendil-works/pi-tui'
import { visibleWidth } from '@earendil-works/pi-tui'
import { cacheHitPercent, formatTokens, tokensPerSecond } from '../data/viewModel.js'
import { actionHint } from '../../keymap.js'
import type { TerminalMetrics } from '../data/remote.js'
import { buildStyles } from './theme.js'
import { padEnd, shortenFromStart, truncateLeftText } from './pathText.js'
import { hintLine, usageHint, type UsageHint } from './hints.js'
import { t } from '../i18n/index.js'

export interface StatusState {
  metrics: TerminalMetrics
  model?: { provider: string; model: string }
  /** Thinking level in effect for `model`; absent when the model does not reason. */
  thinkingLevel?: string
  /** Checked-out Git branch of the open directory; absent outside a Git checkout. */
  branch?: string
  disconnected: boolean
  /** Newer release found by the background check, shown as a persistent hint. */
  update?: string
  /** Pending approvals and questions waiting in Sessions this window is not showing. */
  pendingInteractions?: number
  /** Pending questions of the open Session that the user put away. */
  parkedInteractions?: number
}

export class StatusBar implements Component {
  constructor(
    private readonly state: () => StatusState,
    private readonly color: boolean,
    /** The hint for the right slot; defaults to the clock-driven rotation. */
    private readonly hint: () => UsageHint = () => usageHint(Date.now()),
  ) {}

  invalidate(): void {}

  render(width: number): string[] {
    const styles = buildStyles(this.color)
    const state = this.state()
    // The band's edges are visible, so its text keeps one cell of surface on
    // either side. Below eight columns there is no room for a gutter.
    const gutter = width >= 8 ? 1 : 0
    // The band is the frame's bottom row, so it stops one cell short of the
    // terminal's last column. A row that reaches the final cell leaves the
    // cursor in "wrap pending"; if this terminal counts a cell wider than
    // `visibleWidth` did (an ambiguous-width `…`, `—`, `•`, a CJK glyph), that
    // one extra glyph wraps — and a wrap on the last row scrolls the whole
    // screen, which no model on this side can observe afterwards. Losing a cell
    // of padding is cheaper than a one-row shift nobody can repair.
    const usable = Math.max(1, width - 1 - gutter)
    const band = (text: string): string[] => [
      styles.band(`${' '.repeat(gutter)}${padEnd(text, usable)}`),
    ]

    if (state.disconnected) return band(t('status.disconnected', { restart: '/restart' }))

    const branch = state.branch?.trim() ?? ''
    const branchDesired = branch === '' ? '' : `⎇ ${branch}`
    // The centre slot keeps the end of the model first: a clipped terminal
    // leaves the thinking level readable at the end of the model label.
    const modelLabel = state.model === undefined
      ? ''
      : `${state.model.model}${state.thinkingLevel === undefined ? '' : ` • ${state.thinkingLevel}`}`
    const readings = this.readings(state)
    const centreDesired = readings === ''
      ? modelLabel
      : modelLabel === '' ? readings : `${readings} · ${modelLabel}`

    // A parked interaction outranks the rotating usage hint: it is the one
    // thing the user has to act on before a blocked turn can continue.
    // A parked card is the more local fact — it is in the Session on screen, and
    // one chord reopens it — so it outranks a count that needs a Session switch.
    const parked = state.parkedInteractions ?? 0
    const waiting = state.pendingInteractions ?? 0
    const hint = parked > 0
      ? t('status.parkedInteractions', { n: parked, key: actionHint('app.interactions') })
      : waiting > 0
        ? t('status.pendingInteractions', { n: waiting })
        : hintLine(this.hint())

    // Fit the three slots: the hint gives way first, then the branch, while the
    // centre keeps the tail of its readings and model.
    let leftWidth = Math.min(visibleWidth(branchDesired), usable)
    let centreWidth = Math.min(visibleWidth(centreDesired), usable)
    let rightWidth = Math.min(visibleWidth(hint), usable)
    const totalWidth = (): number => {
      const occupied = (leftWidth > 0 ? 1 : 0) + (centreWidth > 0 ? 1 : 0) + (rightWidth > 0 ? 1 : 0)
      return leftWidth + centreWidth + rightWidth + Math.max(0, occupied - 1)
    }
    if (totalWidth() > usable) {
      const next = Math.max(0, rightWidth - (totalWidth() - usable))
      rightWidth = next >= 6 ? next : 0
    }
    if (totalWidth() > usable) {
      const next = Math.max(0, leftWidth - (totalWidth() - usable))
      leftWidth = next >= 2 ? next : 0
    }
    if (totalWidth() > usable) {
      centreWidth = Math.max(0, centreWidth - (totalWidth() - usable))
    }

    const leftText = leftWidth > 0 ? truncateLeftText(branchDesired, leftWidth) : ''
    const centreText = centreWidth > 0 ? shortenFromStart(centreDesired, centreWidth) : ''
    const rightText = rightWidth > 0 ? truncateLeftText(hint, rightWidth) : ''
    const left = visibleWidth(leftText)
    const centre = visibleWidth(centreText)
    const right = visibleWidth(rightText)
    const minCentre = left > 0 ? left + 1 : 0
    const maxCentre = Math.max(minCentre, usable - (right > 0 ? right + 1 : 0) - centre)
    const preferredCentre = Math.floor((usable - centre) / 2)
    const centreStart = Math.max(minCentre, Math.min(preferredCentre, maxCentre))

    // All three slots carry the band's own ink. A hint is no less important
    // than a reading, and dimming it was the only thing that made the row look
    // like two different surfaces.
    let row = leftText
    let cursor = left
    if (centre > 0) {
      const start = Math.max(cursor, centreStart)
      row += `${' '.repeat(start - cursor)}${centreText}`
      cursor = start + centre
    }
    if (right > 0) {
      const rightStart = usable - right
      row += `${' '.repeat(Math.max(0, rightStart - cursor))}${rightText}`
    }
    return band(row)
  }

  /** The readings line: context occupancy, speed, tokens, cache hit, update hint. */
  private readings(state: StatusState): string {
    const parts: string[] = []
    const contextTokens = state.metrics.contextTokens ?? 0
    const contextLimit = state.metrics.contextLimit
    if (contextLimit !== undefined && contextLimit > 0) {
      const percent = ((contextTokens / contextLimit) * 100).toFixed(1).replace(/\.0$/, '')
      parts.push(`${percent}%/${formatTokens(contextLimit)}`)
    }
    const speed = tokensPerSecond(state.metrics)
    if (speed !== undefined) parts.push(`${Math.round(speed)} tok/s`)
    const total = state.metrics.totalTokens ?? 0
    if (total > 0) parts.push(`${formatTokens(total)} tok`)
    const cacheHit = cacheHitPercent(state.metrics)
    if (cacheHit !== undefined) parts.push(t('status.cacheHit', { percent: cacheHit }))
    const line = parts.join(' · ')
    if (state.update === undefined) return line
    return line === '' ? t('status.update', { version: state.update }) : `${line} · ${t('status.update', { version: state.update })}`
  }
}
