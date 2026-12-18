/**
 * Archived user message.
 *
 * Claude Code keeps the operator's own prompts visually separate from the
 * assistant transcript by drawing them as a full-width row with a background
 * colour. This component does the same: every wrapped line is padded to the
 * terminal width and filled with the panel colour, the first line carries a
 * muted `❯` arrow, and continuation lines indent under the message text so a
 * wrapped prompt still reads as one block.
 *
 * The block is padded vertically with two *panel* rows, not page rows — pi's
 * user message is a `Markdown` with `paddingY: 1` and a background, and the tool
 * card here draws its own fill above and below for the same reason. A one-row
 * chip with page-coloured gaps reads as a highlighted line rather than as the
 * operator's own turn.
 *
 * A prompt longer than five visual lines is folded to its first five, followed
 * by a counted hint row, the way a tool card folds a long body. The transcript
 * treats the panel as a disclosure target while it folds something, so a click
 * or `Ctrl-O` opens the whole prompt and another click closes it again. The
 * budget is visual lines, not source lines: one pasted log line that wraps
 * across the column must not fill the conversation either.
 *
 * The band, its text and the arrow all come from `buildStyles`: the band is the
 * editor's `##` heading band — the terminal's page moved a tenth of the way
 * towards the palette's yellow, which is the hue `nvimConfig` gives level 2 — the
 * text is that heading's own yellow ink, and the arrow is that ink blended back
 * towards the page, the fade the heading's delimiters get. Colour derivations live
 * there so one terminal answer places every surface; with colour disabled
 * (`NO_COLOR`) this degrades to plain text.
 *
 * @module hulala-cli/tui/view/userMessage
 */
import { visibleWidth, wrapTextWithAnsi, type Component } from '@earendil-works/pi-tui'
import { activeLanguage, t } from '../i18n/index.js'
import { buildStyles } from './theme.js'

/** One arrow (or two indent spaces) plus a leading and trailing pad column. */
const PREFIX_WIDTH = 3
/** Keep one panel column of padding on the right, like the transcript body. */
const RIGHT_PADDING = 1
/** Visual lines a folded prompt keeps before the counted hint row. */
const PREVIEW_LINES = 5

export class UserMessage implements Component {
  private readonly styles: ReturnType<typeof buildStyles>
  /** The wrapped body for one width; a frame in a long transcript asks again and again. */
  private wrappedCache: { width: number; lines: string[] } | undefined
  /** The panel for one width, disclosure state and language. */
  private cached: {
    width: number
    expanded: boolean
    language: string
    lines: string[]
  } | undefined

  constructor(
    private readonly text: string,
    color: boolean,
    /** Whether the transcript currently opens the whole prompt. */
    private readonly expanded: () => boolean = () => false,
  ) {
    this.styles = buildStyles(color)
  }

  invalidate(): void {
    this.wrappedCache = undefined
    this.cached = undefined
  }

  /**
   * Whether this prompt has more than five visual lines at `width`.
   *
   * The transcript uses this to decide whether the panel is a disclosure target:
   * a short prompt ignores the pointer exactly as a plain message does.
   * @param width - the transcript column width.
   * @returns true when the body would fold at that width.
   */
  foldsAt(width: number): boolean {
    return this.wrapped(width).length > PREVIEW_LINES
  }

  render(width: number): string[] {
    const expanded = this.expanded()
    const language = activeLanguage()
    const cached = this.cached
    if (
      cached !== undefined
      && cached.width === width
      && cached.expanded === expanded
      && cached.language === language
    ) return cached.lines
    const lines = this.wrapped(width)
    const folded = !expanded && lines.length > PREVIEW_LINES
    const shown = folded ? lines.slice(0, PREVIEW_LINES) : lines
    const hidden = lines.length - shown.length
    // Bracket the panel with a blank row of its own fill, so the block reads as
    // its own turn instead of running into the transcript around it, and the
    // prompt is not squeezed against the chip's edge.
    const blank = this.styles.userPanel(' '.repeat(Math.max(0, width)))
    const body = shown.map((line, index) => this.panelLine(line, index === 0, width))
    if (folded) {
      const hint = `${this.styles.userArrow('▸')} ${this.styles.dim(t('user.moreLines', { n: hidden }))}`
      body.push(this.panelLine(hint, false, width))
    }
    const rendered = [blank, ...body, blank]
    this.cached = { width, expanded, language, lines: rendered }
    return rendered
  }

  /** Wrap the tabs-expanded prompt at this panel's text width, cached by width. */
  private wrapped(width: number): string[] {
    const cached = this.wrappedCache
    if (cached !== undefined && cached.width === width) return cached.lines
    const contentWidth = Math.max(1, width - PREFIX_WIDTH - RIGHT_PADDING)
    const lines = wrapTextWithAnsi(this.text.replace(/\t/gu, '   '), contentWidth)
    this.wrappedCache = { width, lines }
    return lines
  }

  private panelLine(text: string, first: boolean, width: number): string {
    const marker = first ? `${this.styles.userArrow('❯')} ` : '  '
    const body = ` ${marker}${text}`
    const missing = width - visibleWidth(body)
    const padded = missing > 0 ? body + ' '.repeat(missing) : body
    return this.styles.userPanel(padded)
  }
}
