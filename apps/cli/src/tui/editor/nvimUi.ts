/**
 * The editor column as a Neovim UI: cells, highlight attributes and input.
 *
 * This is the client half of the UI protocol. Neovim owns the buffer, the
 * layout and the keys; this module owns what a UI owns — a grid of cells with
 * attribute ids, the cursor, and the mapping from terminal bytes back into key
 * notation. The column keeps rendering through {@link PaneScreen}, so the editor
 * and the terminal share one renderer, one theme and one focus model.
 *
 * @module hulala-cli/tui/editor/nvimUi
 */
import {
  CURSOR_MARKER,
  Image,
  allocateImageId,
  getCapabilities,
  truncateToWidth,
  visibleWidth,
} from '@earendil-works/pi-tui'
import { cropKittyImageLine } from '@earendil-works/pi-tui/dist/terminal-image.js'
import { PASTE_IMAGE_LUA } from '@hulala/editor-home'
import { Grid } from './grid.js'
import { imageMediaTypeOf, type ClipboardImageMediaType } from '../clipboard.js'
import { createPngTranscoder, type PngTranscoder } from '../view/pngTranscoder.js'
import { decodeKeys, keyNotation, notationOf, type KeyInput } from '../input/keys.js'
import { decodeMsgpack, encodeMsgpack, type Msgpack } from './msgpack.js'
import { sgrSequence } from '../pane/ghosttyVt.js'
import type { CaretShape, CursorKind } from '../pane/screenSession.js'

const RESET = '\u001b[0m'

/** Highlight attributes Neovim defined, in RGB terms. */
interface Attributes {
  foreground?: number
  background?: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  undercurl?: boolean
  strikethrough?: boolean
  reverse?: boolean
  /** Characters of the cell (a space) that a list-style highlight paints. */
  blend?: number
}

/** What one UI session needs from its transport. */
export interface NvimUiChannel {
  send(chunk: Uint8Array): void
  /** End the channel; the Host terminates the Neovim it started for it. */
  close(): void
}

export interface NvimUiOptions {
  readonly channel: NvimUiChannel & {
    onData(handler: (chunk: Uint8Array) => void): void
    onExit(handler: (event: { code: number | null }) => void): void
    onProblem(handler: (text: string) => void): void
    /** A dropped socket came back to the editor the Host kept. */
    onReconnect?(handler: () => void): void
  }
  readonly cols: number
  readonly rows: number
  /** Whether the terminal can paint 24-bit colour. */
  readonly color: boolean
  /** Called after a `flush`: the grid changed and a repaint is due. */
  readonly onScreen: () => void
  /** Called once when Neovim is gone. */
  readonly onExit: (exitCode: number) => void
  /** Called when the mode changes, so the column can follow it with the input source. */
  readonly onMode?: (mode: string) => void
  /** Neovim rang its bell. */
  readonly onBell?: () => void
  /** Neovim's window title, e.g. when its `titlestring` changes. */
  readonly onTitle?: (title: string) => void
  /**
   * Read one local image the Markdown preview points at.
   *
   * The path is on the Host, where Neovim parsed the link; the client asks the
   * Host's workspace-files route for the bytes. Absent when the terminal has no
   * graphics protocol or the Host cannot read files, and then the preview stays
   * plain Markdown.
   */
  readonly readImage?: (path: string) => Promise<Uint8Array>
  /**
   * Neovim's diagnostics.
   *
   * A warning on stderr is not a failure: Neovim keeps running and the column
   * stays usable, so this is something to show, not something to end. A session
   * that really ended announces that through `onExit`.
   */
  readonly onProblem?: (text: string) => void
}

/** Pad or truncate one rendered row to exactly `width` visible cells. */
function fit(line: string, width: number): string {
  const current = visibleWidth(line)
  if (current === width) return line
  if (current > width) return truncateToWidth(line, width, '')
  return line + ' '.repeat(width - current)
}

/** Translate one 0xRRGGBB integer into SGR parameters. */
function colorSgr(select: 38 | 48, value: number): string {
  return `;${select};2;${(value >> 16) & 0xff};${(value >> 8) & 0xff};${value & 0xff}`
}

/** The SGR parameters for one attribute set, with the leading separator `sgrSequence` expects. */
function sgrOf(attributes: Attributes | undefined, color: boolean): string {
  if (attributes === undefined) return ''
  let sgr = ''
  if (attributes.bold === true) sgr += ';1'
  if (attributes.italic === true) sgr += ';3'
  if (attributes.underline === true || attributes.undercurl === true) sgr += ';4'
  if (attributes.strikethrough === true) sgr += ';9'
  if (attributes.reverse === true) sgr += ';7'
  if (!color) return sgr
  if (attributes.foreground !== undefined) sgr += colorSgr(38, attributes.foreground)
  if (attributes.background !== undefined) sgr += colorSgr(48, attributes.background)
  return sgr
}

/** Read one integer field from a decoded map without trusting its type. */
function numberOf(value: Msgpack | undefined): number | undefined {
  return typeof value === 'number' ? value : undefined
}

/** One local image preview Neovim placed placeholder rows for. */
interface EditorImagePreview {
  readonly id: number
  readonly path: string
  readonly rows: number
  readonly cols: number
  readonly label?: string
}

/** What the client knows about one image file, shared by every preview of it. */
type PreviewPathState =
  | { readonly status: 'pending' }
  | { readonly status: 'ready'; readonly base64: string; readonly mediaType: ClipboardImageMediaType }
  | { readonly status: 'failed' }

/** One preview's placement identity and cached Image component. */
interface PreviewImageEntry {
  readonly imageId: number
  component?: Image
  componentKey?: string
}

/**
 * One Neovim UI session.
 *
 * Messages arrive as channel chunks that may split a message, so bytes that do
 * not decode yet are kept and prepended to the next chunk. Every request this
 * client sends is a `nvim_input`/`nvim_paste`/`nvim_ui_try_resize` call; Neovim's
 * responses are ignored, because a UI has nothing to do with them.
 */
export class NvimUi {
  private readonly options: NvimUiOptions
  private readonly attributes = new Map<number, Attributes>()
  private readonly defaultColors = { foreground: 0xffffff, background: 0x000000 }
  private grid: Grid
  private cols: number
  private rows: number
  /** Bytes of an incomplete message held for the next chunk. */
  private pending = new Uint8Array()
  private cursor = { row: 0, col: 0 }
  /** Neovim's last reported mode; undefined until it reports one. */
  private mode: string | undefined
  private cursorStyles: Array<{ shape: 'block' | 'bar' | 'underline' }> = []
  private modeIndex = 0
  /** Column Neovim's file tree ends at, when it reports one. */
  private tree: number | undefined
  /** Whether Neovim wants pointer reports; it says so with `mouse_on`/`mouse_off`. */
  private mouseEnabled = false
  private nextRequest = 0
  private disposed = false
  /** Preview metadata Neovim sent, keyed by its marker id. */
  private readonly imagePreviews = new Map<number, EditorImagePreview>()
  /** Which preview ids each buffer last reported, so a stale one can be dropped. */
  private readonly imagePreviewsByBuffer = new Map<number, Set<number>>()
  /** Image bytes on their way back from the Host, shared by previews of one path. */
  private readonly imagePaths = new Map<string, PreviewPathState>()
  /** Allocation and converted component per preview id. */
  private readonly imageEntries = new Map<number, PreviewImageEntry>()
  /** Loads the PNG converter the first time a non-PNG image is drawn. */
  private readonly transcoder: PngTranscoder

  constructor(options: NvimUiOptions) {
    this.options = options
    this.cols = options.cols
    this.rows = options.rows
    this.grid = new Grid(options.cols, options.rows)
    this.transcoder = createPngTranscoder()
    // The session owns its channel's plumbing: a column that forgot to subscribe
    // would render a blank grid forever, which is a failure with no symptom.
    options.channel.onData(chunk => this.feed(chunk))
    // One `vim.notify` from a plugin must not close the column: the exit event is
    // what ends a session, and it follows a real failure on its own.
    options.channel.onProblem(text => this.options.onProblem?.(text))
    options.channel.onExit(event => this.fail(event.code ?? -1))
    // The Host keeps the editor across a dropped socket. Coming back means this
    // grid is missing everything that happened while it was away, so it is reset
    // and Neovim is asked for the screen again — a UI attach always replays it.
    options.channel.onReconnect?.(() => {
      if (this.disposed) return
      this.grid.reset(this.cols, this.rows)
      this.cursor = { row: 0, col: 0 }
      this.request('nvim_ui_attach', [this.cols, this.rows, { ext_linegrid: true, rgb: this.options.color }])
      if (this.options.readImage !== undefined) {
        // The replay carries the image placeholder rows; ask the editor to send
        // its preview metadata again so they can be replaced by the pictures.
        this.request('nvim_exec_lua', [
          'local refresh = rawget(_G, "HulalaImagePreviewRefresh")\n'
          + 'if type(refresh) == "function" then\n'
          + '  for _, win in ipairs(vim.api.nvim_list_wins()) do\n'
          + '    pcall(refresh, vim.api.nvim_win_get_buf(win))\n'
          + '  end\n'
          + 'end',
          [],
        ])
      }
      this.options.onScreen()
    })
    // The first thing a UI does: become a UI. The channel buffers this until the
    // Host's `ready`, so constructing the grid and opening the column stay one
    // synchronous step.
    this.request('nvim_ui_attach', [options.cols, options.rows, { ext_linegrid: true, rgb: options.color }])
  }

  /**
   * Feed one channel chunk.
   * @param chunk - bytes Neovim wrote to its channel.
   */
  feed(chunk: Uint8Array): void {
    if (this.disposed) return
    const merged = new Uint8Array(this.pending.length + chunk.length)
    merged.set(this.pending)
    merged.set(chunk, this.pending.length)
    const { values, consumed } = decodeMsgpack(merged)
    this.pending = merged.subarray(consumed)
    for (const value of values) this.handle(value)
  }

  /** Report a transport or Neovim failure and end the session. */
  fail(exitCode = -1): void {
    if (this.disposed) return
    this.disposed = true
    this.options.onExit(exitCode)
  }

  /**
   * Route one decoded message: `[2, "redraw", …]` is the only one a UI acts on.
   *
   * Each redraw group is `[name, set1, set2, …]`, and every set is the flat
   * parameter list of one event. `grid_line` batches a whole screen this way, so
   * the sets are applied in order rather than reading `group.slice(1)` as one
   * parameter list — the mistake that leaves a grid blank while events arrive.
   */
  private handle(message: Msgpack): void {
    if (!Array.isArray(message)) return
    const [type, method, payload] = message
    if (type !== 2) return
    if (method === 'hulala_images') {
      if (this.mergeImagePreviews(payload ?? null)) this.options.onScreen()
      return
    }
    if (method !== 'redraw') return
    if (!Array.isArray(payload)) return
    for (const group of payload) {
      if (!Array.isArray(group)) continue
      const [name, ...sets] = group
      for (const set of sets) {
        if (Array.isArray(set)) this.apply(String(name), set)
      }
    }
    this.options.onScreen()
  }

  /**
   * Replace one buffer's preview metadata from a `hulala_images` notification.
   *
   * Lua sends the metadata as the notification's argument list, so the map is
   * the first argument. Unknown fields are ignored rather than trusted: the
   * sender is Neovim, but every number here sizes a placement and every path
   * becomes a Host read.
   * @param payload - the RPC notification arguments.
   * @returns whether anything changed.
   */
  private mergeImagePreviews(payload: Msgpack): boolean {
    const args = Array.isArray(payload) ? payload : [payload]
    const record = args[0]
    if (record === null || typeof record !== 'object' || Array.isArray(record) || record instanceof Uint8Array) {
      return false
    }
    const fields = record as Record<string, Msgpack>
    const buf = numberOf(fields.buf) ?? 0
    const list = Array.isArray(fields.images) ? fields.images : []
    const next = new Set<number>()
    for (const item of list) {
      if (item === null || typeof item !== 'object' || Array.isArray(item) || item instanceof Uint8Array) continue
      const entry = item as Record<string, Msgpack>
      const id = numberOf(entry.id)
      const rows = numberOf(entry.rows)
      const cols = numberOf(entry.cols)
      const path = entry.path
      const label = entry.label
      if (id === undefined || !Number.isSafeInteger(id) || id <= 0) continue
      if (typeof path !== 'string' || path === '' || path.length > 4096) continue
      if (rows === undefined || !Number.isSafeInteger(rows) || rows < 1 || rows > 64) continue
      if (cols === undefined || !Number.isSafeInteger(cols) || cols < 1 || cols > 500) continue
      if (label !== undefined && (typeof label !== 'string' || label.length > 4096)) continue
      this.imagePreviews.set(id, {
        id,
        path,
        rows,
        cols,
        ...(typeof label === 'string' ? { label } : {}),
      })
      next.add(id)
    }
    const previous = this.imagePreviewsByBuffer.get(buf)
    if (previous !== undefined) {
      for (const id of previous) {
        if (next.has(id)) continue
        this.imagePreviews.delete(id)
        this.imageEntries.delete(id)
      }
    }
    this.imagePreviewsByBuffer.set(buf, next)
    return true
  }

  /**
   * Find the marker a virtual placeholder row carries.
   *
   * Every row of a preview block carries its own id and row index, so a block
   * whose top has scrolled above the viewport can still be cropped onto the rows
   * that remain visible. Only a marker whose id is in the current metadata is a
   * placeholder: ordinary document text that happens to contain the prefix stays
   * untouched.
   */
  private previewMarker(row: number): { id: number; index: number; col: number } | undefined {
    const cells = this.grid.row(row)?.cells
    if (cells === undefined) return undefined
    for (let col = 0; col < cells.length; col += 1) {
      const first = cells[col]?.text ?? ''
      if (!first.startsWith('H')) continue
      let text = ''
      for (let at = col; at < cells.length && at < col + 48; at += 1) text += cells[at]?.text ?? ''
      const match = /^HULALA_IMAGE:(\d+):(\d+)/u.exec(text)
      if (match === null) continue
      const id = Number(match[1])
      if (!this.imagePreviews.has(id)) continue
      return { id, index: Number(match[2]), col }
    }
    return undefined
  }

  /** Start one image file's read, or return the read already running. */
  private imagePathState(preview: EditorImagePreview): PreviewPathState {
    const existing = this.imagePaths.get(preview.path)
    if (existing !== undefined) return existing
    const pending: PreviewPathState = { status: 'pending' }
    this.imagePaths.set(preview.path, pending)
    const readImage = this.options.readImage
    if (readImage === undefined) {
      this.imagePaths.set(preview.path, { status: 'failed' })
      return { status: 'failed' }
    }
    void Promise.resolve()
      .then(() => readImage(preview.path))
      .then(
        (bytes) => {
          if (this.disposed) return
          const mediaType = imageMediaTypeOf(bytes)
          this.imagePaths.set(preview.path, mediaType === undefined
            ? { status: 'failed' }
            : { status: 'ready', base64: Buffer.from(bytes).toString('base64'), mediaType })
          this.options.onScreen()
        },
        () => {
          if (this.disposed) return
          this.imagePaths.set(preview.path, { status: 'failed' })
          this.options.onScreen()
        },
      )
    return pending
  }

  /** The Image component for one preview, rebuilt when its box changes. */
  private imageComponent(preview: EditorImagePreview, state: Extract<PreviewPathState, { status: 'ready' }>): Image {
    let entry = this.imageEntries.get(preview.id)
    if (entry === undefined) {
      entry = { imageId: allocateImageId() }
      this.imageEntries.set(preview.id, entry)
    }
    const key = `${preview.path}|${String(preview.cols)}x${String(preview.rows)}`
    if (entry.component === undefined || entry.componentKey !== key) {
      entry.component = new Image(
        state.base64,
        state.mediaType,
        { fallbackColor: (text: string) => text },
        {
          maxWidthCells: preview.cols,
          maxHeightCells: preview.rows,
          imageId: entry.imageId,
          ...(preview.label === undefined ? {} : { filename: preview.label }),
        },
      )
      entry.componentKey = key
    }
    return entry.component
  }

  /** Redraw once the PNG converter settles, dropping cached fallback lines. */
  private settleTranscoder(): void {
    for (const entry of this.imageEntries.values()) entry.component?.invalidate()
    if (!this.disposed) this.options.onScreen()
  }

  /**
   * Turn every visible placeholder block into the image rows the renderer draws.
   *
   * Kitty placements start at the anchor row and extend downward, so a block
   * whose top is clipped is cropped with `cropKittyImageLine` instead of being
   * dropped. iTerm2 cannot crop a placement; it is drawn only while its top row
   * is visible.
   */
  private planImages(width: number, height: number): Map<number, string> {
    const overrides = new Map<number, string>()
    const markers: Array<{ row: number; id: number; index: number; col: number }> = []
    for (let row = 0; row < height; row += 1) {
      const marker = this.previewMarker(row)
      if (marker !== undefined) markers.push({ row, ...marker })
    }
    if (markers.length === 0) return overrides
    const put = (row: number, line: string): void => { overrides.set(row, fit(line, width)) }
    const blank = (row: number): void => { put(row, '') }
    let at = 0
    while (at < markers.length) {
      const first = markers[at]!
      const run = [first]
      let next = at + 1
      while (next < markers.length) {
        const candidate = markers[next]!
        if (candidate.id !== first.id || candidate.row !== run[run.length - 1]!.row + 1) break
        run.push(candidate)
        next += 1
      }
      at = next
      const preview = this.imagePreviews.get(first.id)
      if (preview === undefined) {
        for (const marker of run) blank(marker.row)
        continue
      }
      const startCol = Math.min(Math.max(0, first.col), Math.max(0, width - 1))
      const available = Math.max(1, width - startCol)
      const fallback = (): void => {
        const label = preview.label ?? preview.path
        put(first.row, ' '.repeat(startCol) + truncateToWidth(label, available, '…'))
        for (let index = 1; index < run.length; index += 1) blank(run[index]!.row)
      }
      const state = this.imagePathState(preview)
      if (state.status === 'pending') {
        for (const marker of run) blank(marker.row)
        continue
      }
      if (state.status === 'failed') {
        fallback()
        continue
      }
      const graphics = getCapabilities().images
      if (graphics === 'kitty' && state.mediaType !== 'image/png') {
        const ready = this.transcoder.ensure(() => { this.settleTranscoder() })
        if (ready === 'loading') {
          for (const marker of run) blank(marker.row)
          continue
        }
        if (ready === 'unavailable') {
          fallback()
          continue
        }
      }
      let lines: readonly string[]
      try {
        lines = this.imageComponent(preview, state).render(available)
      } catch {
        lines = []
      }
      if (lines.length === 0) {
        fallback()
        continue
      }
      if (graphics === 'kitty') {
        const total = lines.length
        const hidden = first.index
        if (hidden < 0 || hidden >= total) {
          for (const marker of run) blank(marker.row)
          continue
        }
        const visible = Math.min(run.length, total - hidden)
        if (visible <= 0) {
          for (const marker of run) blank(marker.row)
          continue
        }
        let sequence = lines[0] ?? ''
        if (sequence === '') {
          fallback()
          continue
        }
        if (hidden > 0 || visible < total) sequence = cropKittyImageLine(sequence, hidden, visible)
        put(first.row, ' '.repeat(startCol) + sequence)
        for (let index = 1; index < run.length; index += 1) blank(run[index]!.row)
      } else if (graphics === 'iterm2') {
        const total = lines.length
        if (first.index !== 0 || run.length < total) {
          for (const marker of run) blank(marker.row)
          continue
        }
        for (let index = 0; index < run.length; index += 1) {
          if (index < total) put(run[index]!.row, ' '.repeat(startCol) + (lines[index] ?? ''))
          else blank(run[index]!.row)
        }
      } else {
        fallback()
      }
    }
    return overrides
  }

  /** Apply one UI event. */
  private apply(name: string, args: Msgpack[]): void {
    switch (name) {
      case 'grid_resize': {
        const cols = numberOf(args[1]) ?? this.cols
        const rows = numberOf(args[2]) ?? this.rows
        this.cols = cols
        this.rows = rows
        this.grid.reset(cols, rows)
        return
      }
      case 'grid_clear':
        this.grid.clear()
        return
      case 'grid_cursor_goto':
        this.cursor = { row: numberOf(args[1]) ?? 0, col: numberOf(args[2]) ?? 0 }
        return
      case 'mouse_on':
        this.mouseEnabled = true
        return
      case 'mouse_off':
        this.mouseEnabled = false
        return
      case 'grid_scroll': {
        const top = numberOf(args[1])
        const bottom = numberOf(args[2])
        const left = numberOf(args[3])
        const right = numberOf(args[4])
        if (top === undefined || bottom === undefined || left === undefined || right === undefined) return
        this.grid.scroll(top, bottom, left, right, numberOf(args[5]) ?? 0, numberOf(args[6]) ?? 0)
        return
      }
      case 'grid_line': {
        const row = numberOf(args[1])
        const start = numberOf(args[2])
        const cells = args[3]
        if (row === undefined || start === undefined || !Array.isArray(cells)) return
        const text = cells.filter((cell): cell is Msgpack[] => Array.isArray(cell))
          .map(cell => cell.map(value => (typeof value === 'string' || typeof value === 'number' ? value : undefined)))
          .map(cell => cell.filter((value): value is string | number => value !== undefined))
        this.grid.line(row, start, text, args[4] === true)
        return
      }
      case 'hl_attr_define': {
        const id = numberOf(args[0])
        const rgb = args[1]
        if (id === undefined || rgb === null || typeof rgb !== 'object' || Array.isArray(rgb)) return
        const record = rgb as Record<string, Msgpack>
        const foreground = numberOf(record.foreground)
        const background = numberOf(record.background)
        const blend = numberOf(record.blend)
        this.attributes.set(id, {
          ...(foreground === undefined ? {} : { foreground }),
          ...(background === undefined ? {} : { background }),
          ...(record.bold === true ? { bold: true } : {}),
          ...(record.italic === true ? { italic: true } : {}),
          ...(record.underline === true ? { underline: true } : {}),
          ...(record.undercurl === true ? { undercurl: true } : {}),
          ...(record.strikethrough === true ? { strikethrough: true } : {}),
          ...(record.reverse === true ? { reverse: true } : {}),
          ...(blend === undefined ? {} : { blend }),
        })
        return
      }
      case 'default_colors_set': {
        const foreground = numberOf(args[0])
        const background = numberOf(args[1])
        if (foreground !== undefined) this.defaultColors.foreground = foreground
        if (background !== undefined) this.defaultColors.background = background
        return
      }
      case 'bell':
        this.options.onBell?.()
        return
      case 'set_title': {
        const title = args[0]
        if (typeof title === 'string' && title !== '') this.options.onTitle?.(title)
        return
      }
      case 'mode_info_set': {
        const styles = args[1]
        this.cursorStyles = Array.isArray(styles)
          ? styles.map(style => {
            const shape = style !== null && typeof style === 'object' && !Array.isArray(style)
              ? (style as Record<string, Msgpack>).cursor_shape
              : undefined
            return { shape: shape === 'vertical' ? 'bar' as const : shape === 'horizontal' ? 'underline' as const : 'block' as const }
          })
          : []
        return
      }
      case 'mode_change': {
        this.mode = typeof args[0] === 'string' ? modeLetter(args[0]) : undefined
        this.modeIndex = numberOf(args[1]) ?? 0
        if (this.mode !== undefined) this.options.onMode?.(this.mode)
        return
      }
      default:
        return
    }
  }

  /**
   * Resize the grid the pane gives us.
   *
   * The pane and Neovim are told the same size; when the pane wins a frame, the
   * grid is reshaped here so nothing is drawn outside the column.
   */
  resize(cols: number, rows: number): void {
    if (this.disposed || (cols === this.cols && rows === this.rows)) return
    this.grid.resize(cols, rows)
    this.cols = cols
    this.rows = rows
    this.request('nvim_ui_try_resize', [cols, rows])
  }

  /**
   * Render the grid for {@link PaneScreen}.
   * @param width - pane width in cells.
   * @param height - pane height in rows.
   * @param cursor - how to paint the cell Neovim's cursor is on.
   * @param faintSgr - SGR for the dim block; `''` falls back to the hollow glyph.
   * @returns one styled line per row.
   */
  renderScreen(width: number, height: number, cursor: CursorKind, faintSgr: string): string[] {
    if (this.disposed) return []
    this.resize(width, height)
    const where = cursor === 'none' ? undefined : this.cursor
    const overrides = this.planImages(width, height)
    const lines: string[] = []
    for (let row = 0; row < height; row += 1) {
      const overridden = overrides.get(row)
      if (overridden !== undefined) {
        lines.push(overridden)
        continue
      }
      const cells = this.grid.row(row)?.cells ?? []
      let line = ''
      let open = ''
      for (let col = 0; col < width; col += 1) {
        const cell = cells[col]
        // A cell's text is drawn verbatim: `''` is the right half of the wide
        // character before it, and turning it into a space would push the rest
        // of the line two cells to the right of where Neovim put it.
        const text = cell?.text ?? ' '
        const sgr = sgrOf(this.attributes.get(cell?.hl ?? 0), this.options.color)
        if (where !== undefined && where.row === row && where.col === col) {
          // The caret is the terminal's own cursor painted over the cell, so the
          // glyph stays and the marker goes in front of it; a column without
          // focus paints a ghost instead, which is why the SGR and the glyph are
          // both replaced here.
          if (cursor === 'focused') line += `${CURSOR_MARKER}${sgrSequence(sgr)}${text}${RESET}`
          else if (faintSgr === '') line += `${RESET}□`
          else line += `${RESET}${faintSgr}${text}${RESET}`
          open = ''
          continue
        }
        if (sgr !== open) {
          line += RESET + sgrSequence(sgr)
          open = sgr
        }
        line += text
      }
      lines.push(fit(line + RESET, width))
    }
    return lines
  }

  /**
   * Where Neovim's file tree ends, in pane columns.
   *
   * The tree is a split inside Neovim, so only Neovim knows the boundary; the
   * Host reads its report and forwards it, which is what lets the client give
   * that rule the same pointer shape as its own dividers.
   */
  treeEdge(): number | undefined {
    return this.tree
  }

  /** Accept the Host's tree-boundary report. */
  setTreeEdge(column: number | undefined): void {
    this.tree = column
  }

  /** The pane's background: Neovim paints every cell it owns. */
  backgroundAnsi(): string {
    return ''
  }

  /**
   * The editor never owns the alternate screen: it *is* the column, and the
   * column's own frame decides what is behind it.
   */
  alternateScreen(): false {
    return false
  }

  /** The caret shape Neovim asked for in the current mode. */
  caretShape(): CaretShape {
    return this.cursorStyles[this.modeIndex]?.shape ?? 'block'
  }

  /** The mode Neovim last reported, for the input-source policy. */
  currentMode(): string | undefined {
    return this.mode
  }

  /**
   * Whether Neovim asked for pointer reports.
   *
   * It says so with `mouse_on`/`mouse_off`, which follow its `mouse` option and
   * the buffer it is in. A UI that forwards clicks while the option is off moves
   * the cursor in places a real terminal would leave alone.
   */
  mouseTracking(): boolean {
    return this.mouseEnabled && !this.disposed
  }

  /**
   * Forward one keystroke or paste.
   *
   * Printable text goes as text; everything else is key notation, because that
   * is the only form `nvim_input` understands. A bracketed paste becomes
   * `nvim_paste`, which keeps Neovim's own paste semantics (indent, formatting)
   * instead of feeding thousands of `nvim_input` calls.
   */
  input(data: string): void {
    if (this.disposed || data === '') return
    // One decoder owns what the bytes mean: a mouse report is a call, a key is
    // notation, and an unknown sequence is dropped rather than typed.
    let keys = ''
    for (const event of decodeKeys(data)) {
      if (event.kind === 'mouse') {
        const mouse = mouseRequest(event.code, event.x, event.y, event.pressed)
        if (mouse !== undefined) this.request('nvim_input_mouse', mouse)
        continue
      }
      if (event.kind === 'paste') {
        this.request('nvim_paste', [event.text, false, -1])
        continue
      }
      keys += notationOf(event)
    }
    if (keys !== '') this.request('nvim_input', [keys])
  }

  /**
   * Send key notation verbatim.
   *
   * For commands the client itself types into Neovim (leave, discard, save all),
   * where the bytes are already notation and running them through the terminal
   * mapping would turn a leading escape into an Alt chord.
   * @param notation - the keys, in `nvim_input` notation.
   */
  inputNotation(notation: string): void {
    if (this.disposed || notation === '') return
    this.request('nvim_input', [notation])
  }

  /**
   * Save one clipboard image beside the current file on the Host and insert its
   * link at the cursor.
   *
   * The client read the clipboard because it is the reader's own; the request
   * carries the bytes to the Neovim that owns the buffer, so a local Host and an
   * SSH Host take the same path. The script computes the destination relative to
   * the open file, so the client never guesses at a filesystem it cannot see.
   * @param image - base64 payload and media type of the clipboard image.
   */
  pasteImage(image: { readonly data: string; readonly mediaType: string }): void {
    if (this.disposed) return
    this.request('nvim_exec_lua', [PASTE_IMAGE_LUA, [image.data, image.mediaType]])
  }

  /**
   * Open one file in the column.
   *
   * The name is a path on the machine running Neovim, because that is where the
   * column's files are: a client that resolved it itself would be answering for
   * a filesystem it cannot see. Vim escapes the name, so a space, `%`, `#` or
   * `|` in a filename needs no quoting from here, and one request carries the
   * whole command — a name can never be read as a sequence of keystrokes.
   *
   * A link into a passage names a line too. Positioning happens in the same Lua
   * call, after the edit, so the buffer the reader sees is the one the link
   * meant and never the previous file's cursor; the line is clamped to the
   * buffer, because a stale reference (`#L900` in a shortened file) should still
   * open the file rather than error in a notification nobody reads.
   *
   * The file must land in a window that shows files, and the keyboard must end
   * there. The editor column starts with `.`, and the vendored explorer answers
   * that by opening its tree, so the current window at this moment can be the
   * tree's own float — `edit` and `nvim_win_set_cursor` would then act on the
   * tree and leave the reader looking at a sidebar with the file hidden behind
   * it. The placement is scheduled because the tree's first layout runs on the
   * same event loop as this call, after it.
   * @param path - absolute path on the Host.
   * @param line - first line to show, when the link named one.
   */
  editFile(path: string, line?: number): void {
    if (this.disposed || path === '') return
    if (line === undefined || !Number.isSafeInteger(line) || line < 1) {
      this.request('nvim_exec_lua', ['vim.api.nvim_command("edit " .. vim.fn.fnameescape(...))', [path]])
      return
    }
    this.request('nvim_exec_lua', [
      'local path, line = ...\n'
      // A file window: the current one when it is ordinary, else the largest
      // ordinary window on screen. The tree, its list and every prompt are
      // nofile/prompt buffers and are never candidates.
      + 'local function file_window()\n'
      + '  local win = vim.api.nvim_get_current_win()\n'
      + '  if vim.bo[vim.api.nvim_win_get_buf(win)].buftype == "" then return win end\n'
      + '  local best, area = win, -1\n'
      + '  for _, candidate in ipairs(vim.api.nvim_list_wins()) do\n'
      + '    if vim.bo[vim.api.nvim_win_get_buf(candidate)].buftype == "" then\n'
      + '      local size = vim.api.nvim_win_get_width(candidate) * vim.api.nvim_win_get_height(candidate)\n'
      + '      if size > area then best, area = candidate, size end\n'
      + '    end\n'
      + '  end\n'
      + '  return best\n'
      + 'end\n'
      + 'local win = file_window()\n'
      + 'vim.api.nvim_win_call(win, function()\n'
      + '  vim.api.nvim_command("edit " .. vim.fn.fnameescape(path))\n'
      + 'end)\n'
      + 'local buf = vim.api.nvim_win_get_buf(win)\n'
      // Window-scoped, so the placement holds even when the tree keeps the
      // keyboard; the focus move is scheduled because the tree's first layout
      // runs on this same event loop, after this call.
      + 'vim.api.nvim_win_set_cursor(win, { math.min(line, vim.api.nvim_buf_line_count(buf)), 0 })\n'
      + 'vim.api.nvim_win_call(win, function() vim.api.nvim_command("normal! zz") end)\n'
      + 'vim.schedule(function()\n'
      + '  if vim.api.nvim_win_is_valid(win) then vim.api.nvim_set_current_win(win) end\n'
      + 'end)',
      [path, line],
    ])
  }

  /** Send one request and ignore its response. */
  private request(method: string, params: Msgpack[]): void {
    this.nextRequest += 1
    this.options.channel.send(encodeMsgpack([0, this.nextRequest, method, params]))
  }

  /**
   * Stop feeding this grid and end the channel.
   *
   * Closing the socket is what ends Neovim: the process belongs to the Host and
   * lives exactly as long as its column, so a disposed pane must not leave a
   * channel behind.
   */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.options.channel.close()
  }
}

/**
 * Translate one SGR mouse report into `nvim_input_mouse` parameters.
 *
 * The report carries a button byte with modifier and motion bits, and one-based
 * coordinates local to the pane; Neovim wants a button name, an action, a
 * modifier string and zero-based grid coordinates.
 * @param code - the SGR button byte.
 * @param x - one-based column.
 * @param y - one-based row.
 * @param pressed - true for `M` (press or motion), false for `m` (release).
 * @returns the call parameters, or undefined when the report is not one Neovim takes.
 */
export function mouseRequest(code: number, x: number, y: number, pressed: boolean): Msgpack[] | undefined {
  const modifiers = `${(code & 4) !== 0 ? 'S' : ''}${(code & 16) !== 0 ? 'C' : ''}${(code & 8) !== 0 ? 'A' : ''}`
  const wheel = (code & 64) !== 0
  if (wheel) {
    if (!pressed) return undefined
    return ['wheel', (code & 1) === 0 ? 'up' : 'down', modifiers, 0, y - 1, x - 1]
  }
  const button = (code & 3) === 0 ? 'left' : (code & 3) === 1 ? 'middle' : (code & 3) === 2 ? 'right' : 'move'
  const action = !pressed ? 'release' : (code & 32) !== 0 ? 'drag' : 'press'
  return [button, action, modifiers, 0, y - 1, x - 1]
}

/**
 * Neovim's UI mode name as the single-letter mode the rest of the client knows.
 *
 * The UI protocol names modes (`normal`, `insert`, …) while the editor's old
 * marker file carried `vim.v.event.new_mode` letters, and the input-source and
 * escape rules are written against those letters. One translation here keeps
 * both readers — and their tests — untouched.
 * @param mode - the name from `mode_change`.
 * @returns the letter, or the name itself when it has no single-letter form.
 */
export function modeLetter(mode: string): string {
  switch (mode) {
    case 'normal':
    case 'cmdline_normal':
    case 'showmatch':
    case 'more':
    case 'operator':
    case 'confirm':
      return 'n'
    case 'insert':
    case 'cmdline_insert':
      return 'i'
    case 'replace':
      return 'R'
    case 'visual':
      return 'v'
    case 'visual_line':
      return 'V'
    case 'visual_block':
      return '\u0016'
    default:
      return mode
  }
}

/**
 * Terminal bytes as Neovim key notation.
 *
 * Re-exported from the input decoder so the column and the pty branch read the
 * same vocabulary: there is one answer to "what did the user press".
 */
export { keyNotation }

