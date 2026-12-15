/**
 * Dock-style panel lines shared by the client's dialogs and cards.
 *
 * The client's pickers (`/model`, `/login`, `/resume`, …) take the composer's
 * place in the dock, framed by a full-width rule above and below like pi's
 * `DynamicBorder`. Every other dialog uses this same shape: a rule, a title, the
 * wrapped body, the footer, and closing rule — never a boxed window floating in
 * the middle of the frame or a popup outside the input dock.
 *
 * Body and footer lines wrap at the panel's inner width instead of being clipped:
 * a Host's approval reason is a sentence, and a sentence cut at the panel edge
 * reads as a denial of everything after the cut. `truncateToWidth` still guards
 * every row, because pi-tui rejects a line wider than the width it asked for and
 * a single grapheme can be.
 *
 * A caller that knows the terminal's height passes `maxBodyRows`; the body then
 * stops growing and the last row is a `…`, so a long reason cannot push the
 * panel's own title and keys off screen.
 *
 * Pure string layout over pi-tui's width helpers; no terminal writes.
 *
 * @module hulala-cli/tui/view/overlays/panel
 */
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui'
import { buildStyles } from '../theme.js'

/** What a panel may spend its height on. */
export interface PanelOptions {
  /**
   * Body rows before the panel stops growing. Omitted means the body decides,
   * which is right for a fixed set of labels and wrong for text a model wrote.
   */
  readonly maxBodyRows?: number
  /** Colour flag for the rules and title; absent means plain text. */
  readonly color?: boolean
}

function clip(text: string, width: number): string {
  return truncateToWidth(text, width)
}

function pad(text: string, width: number): string {
  const missing = width - visibleWidth(text)
  return missing > 0 ? text + ' '.repeat(missing) : text
}

/** One input line as the rows it occupies at `width`. */
function wrap(line: string, width: number): string[] {
  const rows = wrapTextWithAnsi(line, width)
  return rows.length === 0 ? [''] : rows
}

/**
 * The body as rows, capped when the caller gave a budget.
 *
 * The cap keeps the panel's frame, title and footer on screen; the `…` says the
 * body is shorter than what the Host sent, rather than pretending it ended.
 */
function bodyRows(body: readonly string[], width: number, maxRows: number | undefined): string[] {
  const rows = body.flatMap((line) => wrap(line, width))
  if (maxRows === undefined || rows.length <= maxRows) return rows
  return [...rows.slice(0, Math.max(0, maxRows - 1)), '…']
}

/** Compose a titled, full-width dock panel with top and bottom rules. */
export function panel(
  width: number,
  title: string,
  body: readonly string[],
  footer: readonly string[] = [],
  options: PanelOptions = {},
): string[] {
  const s = buildStyles(options.color ?? false)
  const columns = Math.max(1, width)
  // Match the composer's side padding when the terminal has room for it; a
  // very narrow frame gives the cells to the content instead of overflowing.
  const gutter = Math.min(2, Math.max(0, Math.floor((columns - 1) / 2)))
  const inner = Math.max(1, columns - gutter * 2)
  const left = ' '.repeat(gutter)
  const lines: string[] = [s.dim('─'.repeat(columns))]
  if (title !== '') {
    const clipped = clip(title, inner)
    lines.push(`${left}${pad(s.accent(s.bold(clipped)), inner)}${left}`)
  }
  const rows = bodyRows(body, inner, options.maxBodyRows)
  // The footer is one line per entry by contract (the keys), and a wrapped key
  // row would move the panel's floor; it wraps anyway rather than losing a key.
  const footerRows = footer.flatMap((line) => wrap(line, inner))
  for (const line of [...rows, ...footerRows]) {
    lines.push(`${left}${pad(clip(line, inner), inner)}${left}`)
  }
  lines.push(s.dim('─'.repeat(columns)))
  return lines
}
