import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FALLBACK_THEME, NVIM_BASE_LUA } from '@hulala/editor-home'
import { resetCapabilitiesCache, setCapabilities } from '@earendil-works/pi-tui'
import { NvimUi } from '../../src/tui/editor/nvimUi.ts'

/**
 * The editor column against a real Neovim.
 *
 * The unit tests pin the protocol shapes; these pin the contract with the
 * program itself: a UI attach replays the screen, UTF-8 text and wide
 * characters land in the cells the cursor counts, insert mode is reported,
 * mouse reporting follows Neovim's own option, paste uses `nvim_paste`, and
 * `:q!` ends the channel; and, loaded with the settings Hulala ships, the file
 * tree's own prompt lives exactly as long as the tree. They need no Host and no
 * network, so they are cheap enough to run on every change to the editor,
 * msgpack or grid.
 */

/** Strip SGR and pi-tui's cursor marker; what is left is the visible text. */
function plain(line: string): string {
  return line
    .replace(/\u001b\[[0-9;]*m/gu, '')
    .replace(/\u001b_pi:[a-z]+\u0007/gu, '')
}

function waitFor(check: () => boolean, label: string, timeoutMs = 8_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const tick = (): void => {
      if (check()) { resolve(); return }
      if (Date.now() - started > timeoutMs) { reject(new Error(`timed out waiting for ${label}`)); return }
      setTimeout(tick, 10)
    }
    tick()
  })
}

const nvim = Bun.which('nvim')
const integration = nvim === null ? test.skip : test
if (nvim === null) {
  console.warn('nvim integration: no nvim on PATH; skipping the real-editor contract')
}
const git = Bun.which('git')
const gitIntegration = git === null ? test.skip : integration

/** A `nvim --embed` process with this column's UI attached to it. */
interface Editor {
  readonly ui: NvimUi
  /** Modes Neovim reported, in order. */
  readonly modes: string[]
  /** The visible text of the grid, one line per row. */
  screen(): string[]
  /** What `nvim --embed` returned, once it is gone. */
  exitCode(): number | undefined
  /** End the session and wait for the process to be reaped. */
  stop(): Promise<void>
}

/**
 * Start Neovim and attach, the way the editor column does.
 * @param options - the working directory, extra arguments and environment, and
 *   the grid size.
 * @returns the session the test drives.
 */
function startEditor(options: {
  readonly cwd: string
  readonly args?: readonly string[]
  readonly env?: Record<string, string>
  readonly cols: number
  readonly rows: number
  readonly readImage?: (path: string) => Promise<Uint8Array>
}): Editor {
  const proc = Bun.spawn(
    [nvim ?? 'nvim', '--embed', '--headless', '-u', 'NONE', '-i', 'NONE', '-n', ...(options.args ?? [])],
    {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    },
  )
  let deliver: ((chunk: Uint8Array) => void) | undefined
  const pending: Uint8Array[] = []
  const read = (async () => {
    for await (const chunk of proc.stdout) {
      const bytes = chunk as Uint8Array
      if (deliver === undefined) pending.push(bytes)
      else deliver(bytes)
    }
  })()
  const modes: string[] = []
  let exitCode: number | undefined
  const ui = new NvimUi({
    channel: {
      send: chunk => { proc.stdin.write(chunk) },
      close: () => { try { proc.stdin.end() } catch { /* already gone */ } proc.kill() },
      onData: (handler) => {
        deliver = handler
        for (const chunk of pending.splice(0)) handler(chunk)
      },
      onExit: (handler) => { void proc.exited.then(code => { handler({ code }) }) },
      onProblem: () => undefined,
    },
    cols: options.cols,
    rows: options.rows,
    color: true,
    onScreen: () => undefined,
    onExit: (code) => { exitCode = code },
    onMode: (mode) => { modes.push(mode) },
    ...(options.readImage === undefined ? {} : { readImage: options.readImage }),
  })
  return {
    ui,
    modes,
    screen: () => ui.renderScreen(options.cols, options.rows, 'none', '').map(plain),
    exitCode: () => exitCode,
    stop: async () => {
      try { proc.kill() } catch { /* already exited */ }
      await read.catch(() => undefined)
      await proc.exited.catch(() => undefined)
    },
  }
}

integration('a real nvim --embed session draws text, cursor, mode, mouse and paste, then quits', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-'))
  const editor = startEditor({ cwd, cols: 40, rows: 8 })
  const { ui, modes } = editor
  const screen = (): string[] => editor.screen()

  try {
    await waitFor(() => screen().some(line => line.includes('[No Name]')), 'the initial screen')

    ui.input('i')
    await waitFor(() => modes.includes('i'), 'insert mode')
    ui.input('你好')
    await waitFor(() => screen().some(line => line.includes('你好')), 'the typed wide characters')

    // The cursor is a cell in the same model as the glyphs: two wide characters
    // put it after four cells, not after two UTF-16 code units.
    const focused = ui.renderScreen(40, 8, 'focused', '')
    const raw = focused.find(text => plain(text).includes('你好')) ?? ''
    const textAt = plain(raw).indexOf('你好')
    const markerAt = raw.indexOf('\u001b_pi:c\u0007')
    expect(textAt).toBeGreaterThanOrEqual(0)
    expect(markerAt).toBeGreaterThan(textAt)

    ui.input('\u001b')
    await waitFor(() => modes.includes('n'), 'normal mode')

    ui.inputNotation(':set mouse=a<CR>')
    await waitFor(() => ui.mouseTracking(), 'mouse reporting on')
    ui.inputNotation(':set mouse=<CR>')
    await waitFor(() => !ui.mouseTracking(), 'mouse reporting off')

    ui.input('i')
    ui.input('\u001b[200~pasted 中文\u001b[201~')
    await waitFor(() => screen().some(text => text.includes('pasted 中文')), 'the pasted text')
    ui.input('\u001b')

    ui.inputNotation(':q!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
    expect(editor.exitCode()).toBe(0)
  } finally {
    await editor.stop()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)

integration('a clicked file opens in the column, with its name taken literally', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-open-'))
  // A name a reader would write and a shell or an Ex command would mangle.
  const name = 'a name with % and #.md'
  writeFileSync(join(cwd, name), '# opened by the column\n')
  const editor = startEditor({ cwd, cols: 60, rows: 10 })
  const has = (text: string): boolean => editor.screen().some(line => line.includes(text))

  try {
    await waitFor(() => has('[No Name]'), 'the initial screen')
    editor.ui.editFile(join(cwd, name))
    await waitFor(() => has(`a name with % and #.md`), 'the opened file')
    await waitFor(() => has('opened by the column'), 'its text')

    editor.ui.inputNotation(':q!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
  } finally {
    await editor.stop()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)

integration('a link into a passage opens the file at that line', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-line-'))
  const name = 'notes.md'
  const lines = Array.from({ length: 60 }, (_, index) => `row ${String(index + 1)} of the file`)
  writeFileSync(join(cwd, name), `${lines.join('\n')}\n`)
  const editor = startEditor({ cwd, cols: 40, rows: 10 })
  const has = (text: string): boolean => editor.screen().some(line => line.includes(text))

  try {
    await waitFor(() => has('[No Name]'), 'the initial screen')
    // The reader clicked `notes.md#L42`; the column has the file, not the
    // fragment, and lands the viewport on the line the link named.
    editor.ui.editFile(join(cwd, name), 42)
    await waitFor(() => has('row 42 of the file'), 'the requested line')
    expect(has('row 1 of the file')).toBe(false)

    editor.ui.inputNotation(':q!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
  } finally {
    await editor.stop()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)

integration('concealed Markdown strong text keeps a visible emphasis', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-strong-'))
  const name = 'strong.md'
  writeFileSync(join(cwd, name), 'plain\n\n**aaa**\n')
  const settings = join(cwd, 'hulala.lua')
  writeFileSync(settings, NVIM_BASE_LUA)
  const vendor = join(import.meta.dir, '..', '..', 'vendor')
  const editor = startEditor({
    cwd,
    // `startEditor` opens Neovim with `-u NONE`, so turn on filetype and syntax
    // and source the plugin's entry point the way a normal startup does.
    args: [
      '--cmd', 'filetype plugin indent on',
      '--cmd', 'syntax enable',
      '--cmd', `lua dofile([[${settings}]])`,
      '--cmd', 'runtime plugin/render-markdown.lua',
      name,
    ],
    env: {
      HULALA_NVIM_THEME: JSON.stringify(FALLBACK_THEME),
      HULALA_NVIM_BUNDLED_PLUGINS: vendor,
      HULALA_NVIM_SNACKS: join(vendor, 'snacks.nvim'),
      HULALA_NVIM_PLUGIN_DIR: join(cwd, 'plugins'),
      XDG_STATE_HOME: join(cwd, 'state'),
      XDG_DATA_HOME: join(cwd, 'data'),
      XDG_CACHE_HOME: join(cwd, 'cache'),
    },
    cols: 40,
    rows: 8,
  })
  const has = (text: string): boolean => editor.screen().some(line => line.includes(text))
  const ink = FALLBACK_THEME.highlight
  const [r, g, b] = [ink.slice(1, 3), ink.slice(3, 5), ink.slice(5, 7)].map(part => Number.parseInt(part, 16))

  try {
    // The cursor starts on line 1, so the strong line is rendered: its markers
    // are concealed and the word is drawn in the highlight ink plus bold.
    await waitFor(() => has('aaa') && !has('**aaa**'), 'the rendered strong text')
    const line = editor.ui.renderScreen(40, 8, 'none', '').find(row => plain(row).includes('aaa')) ?? ''
    expect(line).toContain(`\u001b[1;38;2;${r};${g};${b}maaa`)

    editor.ui.inputNotation(':q!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
  } finally {
    await editor.stop()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)

integration('a rendered Markdown heading keeps every marker', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-heading-'))
  const name = 'headings.md'
  writeFileSync(join(cwd, name), '## 策略\n1. 监控交易所u存款利率\n')
  const settings = join(cwd, 'hulala.lua')
  writeFileSync(settings, NVIM_BASE_LUA)
  const vendor = join(import.meta.dir, '..', '..', 'vendor')
  const editor = startEditor({
    cwd,
    args: [
      '--cmd', 'filetype plugin indent on',
      '--cmd', 'syntax enable',
      '--cmd', `lua dofile([[${settings}]])`,
      '--cmd', 'runtime plugin/render-markdown.lua',
      name,
    ],
    env: {
      HULALA_NVIM_THEME: JSON.stringify(FALLBACK_THEME),
      HULALA_NVIM_BUNDLED_PLUGINS: vendor,
      HULALA_NVIM_SNACKS: join(vendor, 'snacks.nvim'),
      HULALA_NVIM_PLUGIN_DIR: join(cwd, 'plugins'),
      XDG_STATE_HOME: join(cwd, 'state'),
      XDG_DATA_HOME: join(cwd, 'data'),
      XDG_CACHE_HOME: join(cwd, 'cache'),
    },
    cols: 40,
    rows: 8,
  })
  const has = (text: string): boolean => editor.screen().some(line => line.includes(text))

  try {
    await waitFor(() => has('## 策略'), 'the raw heading')
    // Leaving the heading line renders it; repainting the line number column
    // must not blank the first marker.
    editor.ui.inputNotation('j')
    await waitFor(() => editor.ui.currentMode() === 'n', 'normal mode')
    await waitFor(() => has('# 策略') && has('策略'), 'the rendered heading')
    expect(has('## 策略')).toBe(true)

    editor.ui.inputNotation(':q!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
  } finally {
    await editor.stop()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)

integration('a clipboard image is saved beside the note and linked at the cursor', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-paste-image-'))
  const name = 'notes.md'
  writeFileSync(join(cwd, name), 'hello\n')
  const settings = join(cwd, 'hulala.lua')
  writeFileSync(settings, NVIM_BASE_LUA)
  const editor = startEditor({
    cwd,
    args: ['--cmd', `lua dofile([[${settings}]])`, name],
    env: {
      XDG_STATE_HOME: join(cwd, 'state'),
      XDG_DATA_HOME: join(cwd, 'data'),
      XDG_CACHE_HOME: join(cwd, 'cache'),
    },
    cols: 120,
    rows: 8,
  })
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
  const image = { data: png.toString('base64'), mediaType: 'image/png' }

  try {
    await waitFor(() => editor.screen().some(line => line.includes('hello')), 'the note')
    // Insert mode, at the end of the line: the link lands at the cursor and
    // Neovim stays in insert mode for the next word.
    editor.ui.inputNotation('A')
    await waitFor(() => editor.ui.currentMode() === 'i', 'insert mode')
    editor.ui.pasteImage(image)
    await waitFor(() => editor.screen().some(line => line.includes('![](assets/')), 'the default image link')
    expect(editor.ui.currentMode()).toBe('i')
    const assets = join(cwd, 'assets')
    const files = readdirSync(assets)
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^\d{8}-\d{6}\.png$/)
    expect(readFileSync(join(assets, files[0]!))).toEqual(png)

    // The folder and the filename template are user settings; a second paste
    // with the same name keeps the first file instead of overwriting it.
    editor.ui.inputNotation('<Esc>:lua vim.g.hulala_paste_image_dir = "images"; vim.g.hulala_paste_image_name = "shot"<CR>')
    await waitFor(() => editor.ui.currentMode() === 'n', 'normal mode for the Ex command')
    editor.ui.inputNotation('A')
    await waitFor(() => editor.ui.currentMode() === 'i', 'insert mode again')
    editor.ui.pasteImage(image)
    await waitFor(() => editor.screen().some(line => line.includes('images/shot.png')), 'the custom image link')
    editor.ui.pasteImage(image)
    await waitFor(() => editor.screen().some(line => line.includes('images/shot-1.png')), 'the collision suffix')
    expect(readFileSync(join(cwd, 'images', 'shot.png'))).toEqual(png)
    expect(readFileSync(join(cwd, 'images', 'shot-1.png'))).toEqual(png)

    editor.ui.inputNotation('<Esc>:q!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
  } finally {
    await editor.stop()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)

integration('a pasted Markdown image is previewed as a kitty placement in the editor column', async () => {
  setCapabilities({ images: 'kitty', trueColor: true, hyperlinks: false })
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-preview-image-'))
  const name = 'notes.md'
  writeFileSync(join(cwd, name), 'hello\n\n')
  const settings = join(cwd, 'hulala.lua')
  writeFileSync(settings, NVIM_BASE_LUA)
  const vendor = join(import.meta.dir, '..', '..', 'vendor')
  // A PNG header with real dimensions: the preview parser reads the IHDR before
  // the client is asked for bytes.
  const png = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0)
  png.writeUInt32BE(13, 8)
  Buffer.from('IHDR').copy(png, 12)
  png.writeUInt32BE(80, 16)
  png.writeUInt32BE(40, 20)
  png[24] = 8
  png[25] = 6
  const image = { data: png.toString('base64'), mediaType: 'image/png' }
  const editor = startEditor({
    cwd,
    args: [
      '--cmd', 'filetype plugin indent on',
      '--cmd', 'syntax enable',
      '--cmd', `lua dofile([[${settings}]])`,
      '--cmd', 'runtime plugin/render-markdown.lua',
      name,
    ],
    env: {
      HULALA_NVIM_THEME: JSON.stringify(FALLBACK_THEME),
      HULALA_NVIM_IMAGES: '1',
      HULALA_NVIM_BUNDLED_PLUGINS: vendor,
      HULALA_NVIM_SNACKS: join(vendor, 'snacks.nvim'),
      HULALA_NVIM_PLUGIN_DIR: join(cwd, 'plugins'),
      XDG_STATE_HOME: join(cwd, 'state'),
      XDG_DATA_HOME: join(cwd, 'data'),
      XDG_CACHE_HOME: join(cwd, 'cache'),
    },
    cols: 60,
    rows: 12,
    readImage: async path => new Uint8Array(readFileSync(path)),
  })

  try {
    await waitFor(() => editor.screen().some(line => line.includes('hello')), 'the note')
    // A fresh line below the text: the image link is the whole line, so the
    // rendered document hides it when the cursor leaves.
    editor.ui.inputNotation('GA')
    await waitFor(() => editor.ui.currentMode() === 'i', 'insert mode')
    editor.ui.pasteImage(image)
    await waitFor(() => editor.screen().some(line => line.includes('![](assets/')), 'the image link')
    await waitFor(
      () => editor.ui.renderScreen(60, 12, 'none', '').some(line => line.includes('\u001b_G')),
      'the kitty placement',
      8_000,
    )
    // The image line is the last row the paste wrote; one line below gives its
    // preview an anchor to hang the picture above. Leaving the line then hides
    // its Markdown source and the picture takes its place, and coming back to
    // the line shows the source again.
    editor.ui.inputNotation('<Esc>o<Esc>')
    await waitFor(() => editor.ui.currentMode() === 'n', 'normal mode')
    await waitFor(
      () => !editor.screen().some(line => line.includes('assets/')),
      'the concealed image source',
      8_000,
    )
    editor.ui.inputNotation('k')
    await waitFor(
      () => editor.screen().some(line => line.includes('assets/')),
      'the source returns under the cursor',
      8_000,
    )
    editor.ui.inputNotation(':q!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
  } finally {
    await editor.stop()
    resetCapabilitiesCache()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)

integration('an image link keeps its Markdown source when the terminal cannot draw it', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-image-source-'))
  const vendor = join(import.meta.dir, '..', '..', 'vendor')
  const settings = join(cwd, 'hulala.lua')
  writeFileSync(settings, NVIM_BASE_LUA)
  writeFileSync(join(cwd, 'notes.md'), 'hello\n\n![](assets/shot.png)\n\ntail\n')
  const editor = startEditor({
    cwd,
    args: [
      '--cmd', 'filetype plugin indent on',
      '--cmd', 'syntax enable',
      '--cmd', `lua dofile([[${settings}]])`,
      '--cmd', 'runtime plugin/render-markdown.lua',
      'notes.md',
    ],
    env: {
      HULALA_NVIM_THEME: JSON.stringify(FALLBACK_THEME),
      HULALA_NVIM_BUNDLED_PLUGINS: vendor,
      HULALA_NVIM_SNACKS: join(vendor, 'snacks.nvim'),
      HULALA_NVIM_PLUGIN_DIR: join(cwd, 'plugins'),
      XDG_STATE_HOME: join(cwd, 'state'),
      XDG_DATA_HOME: join(cwd, 'data'),
      XDG_CACHE_HOME: join(cwd, 'cache'),
    },
    cols: 60,
    rows: 12,
  })

  try {
    await waitFor(() => editor.screen().some(line => line.includes('hello')), 'the note')
    // Render-markdown conceals Markdown syntax while the cursor is elsewhere.
    // Without the editor's picture there is nothing to take the link's place, so
    // the source has to stay instead of leaving a blank row.
    await waitFor(
      () => editor.screen().some(line => line.includes('![](assets/shot.png)')),
      'the Markdown image source',
      8_000,
    )
    editor.ui.inputNotation(':q!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
  } finally {
    await editor.stop()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)

integration('a location lands in the file window even when the tree starts open', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-tree-line-'))
  const folder = join(cwd, '复盘')
  mkdirSync(folder, { recursive: true })
  const name = 'analysis.md'
  const lines = Array.from({ length: 60 }, (_, index) => `row ${String(index + 1)}`)
  writeFileSync(join(folder, name), `${lines.join('\n')}\n`)
  const settings = join(cwd, 'hulala.lua')
  writeFileSync(settings, NVIM_BASE_LUA)
  const snacks = join(import.meta.dir, '..', '..', 'vendor', 'snacks.nvim')
  // `.` is the argument the Host passes, and the explorer answers it by opening
  // its tree: the current window at the moment a click arrives is the tree's,
  // not the file's.
  const editor = startEditor({
    cwd,
    args: ['--cmd', `lua dofile([[${settings}]])`, '.'],
    env: {
      HULALA_NVIM_SNACKS: snacks,
      XDG_STATE_HOME: join(cwd, 'state'),
      XDG_DATA_HOME: join(cwd, 'data'),
      XDG_CACHE_HOME: join(cwd, 'cache'),
    },
    cols: 100,
    rows: 30,
  })
  const has = (text: string): boolean => editor.screen().some(line => line.includes(text))

  try {
    await waitFor(() => has('复盘'), 'the tree')
    editor.ui.editFile(join(folder, name), 42)
    // The file is shown where passages are read, and the viewport moved to the
    // line the link named instead of staying at the top behind the tree.
    await waitFor(() => has('row 42'), 'the requested line')
    expect(has('row 1')).toBe(false)
    // The keyboard is in the document, not in the tree's float.
    const diag = join(cwd, 'diag.txt')
    editor.ui.inputNotation(`:lua vim.fn.writefile({ vim.api.nvim_buf_get_name(0), vim.fn.line('.') }, [[${diag}]])<CR>`)
    await waitFor(() => existsSync(diag), 'the diagnostics')
    const [open, line] = readFileSync(diag, 'utf8').trim().split('\n')
    // The Host's path may carry a resolved prefix (`/private/var` on macOS);
    // what matters is that this buffer is the file, at the line.
    expect(open?.endsWith(`/${'复盘'}/${name}`)).toBe(true)
    expect(line).toBe('42')

    // The tree is a window of its own, so quitting means every window.
    editor.ui.inputNotation(':qa!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
  } finally {
    await editor.stop()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)

gitIntegration('the file tree keeps untracked and hidden names readable on its surface', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-tree-ink-'))
  writeFileSync(join(cwd, 'notes.md'), 'note\n')
  writeFileSync(join(cwd, '.dot.md'), 'dot\n')
  // A repository with nothing committed yet: both files are untracked, the
  // state the explorer paints by git status rather than by file kind.
  Bun.spawnSync([git ?? 'git', 'init', '-q'], { cwd })
  const settings = join(cwd, 'hulala.lua')
  writeFileSync(settings, NVIM_BASE_LUA)
  const snacks = join(import.meta.dir, '..', '..', 'vendor', 'snacks.nvim')
  const editor = startEditor({
    cwd,
    args: ['--cmd', `lua dofile([[${settings}]])`],
    env: {
      // The generated palette is what the client passes: without it the Lua
      // fallbacks collapse every theme key onto the foreground and the panel
      // colours this test checks would never be exercised.
      HULALA_NVIM_THEME: JSON.stringify(FALLBACK_THEME),
      HULALA_NVIM_SNACKS: snacks,
      XDG_STATE_HOME: join(cwd, 'state'),
      XDG_DATA_HOME: join(cwd, 'data'),
      XDG_CACHE_HOME: join(cwd, 'cache'),
    },
    cols: 100,
    rows: 30,
  })
  const has = (text: string): boolean => editor.screen().some(line => line.includes(text))
  const triple = (hex: string): string =>
    [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)].map(part => Number.parseInt(part, 16)).join(',')
  /** The foreground triple a row draws `text` in, read from the rendered SGR. */
  const inkOf = (text: string): string | undefined => {
    const row = editor.ui.renderScreen(100, 30, 'none', '').find(line => plain(line).includes(text)) ?? ''
    let fg = ''
    for (const match of row.matchAll(/\u001b\[([0-9;]*)m|([^\u001b]+)/gu)) {
      if (match[2] === undefined) {
        const params = (match[1] ?? '').split(';').map(Number)
        if (params.length === 1 && params[0] === 0) fg = ''
        for (let i = 0; i < params.length; i += 1) {
          if (params[i] === 38 && params[i + 1] === 2) {
            fg = `${params[i + 2]},${params[i + 3]},${params[i + 4]}`
            i += 4
          }
        }
      } else if (match[2].includes(text)) {
        return fg
      }
    }
    return undefined
  }
  // Either the ordinary foreground or the current-location ink is readable on
  // the panel; the editor's NonText border ink is the one that vanished.
  const readable = [triple(FALLBACK_THEME.foreground), triple(FALLBACK_THEME.highlight)]

  try {
    await waitFor(() => has('[No Name]'), 'the initial screen')
    editor.ui.inputNotation(' e')
    await waitFor(() => has('notes.md') && has('.dot.md'), 'the file tree')
    // `notes.md` is untracked, and its `?` mark arrives after the explorer's
    // first render when git has answered; only then has the tree painted the
    // name by its status.
    await waitFor(
      () => editor.screen().some(line => line.includes('notes.md') && line.includes('?')),
      'the untracked status',
    )
    await waitFor(() => {
      const notes = inkOf('notes.md')
      const dot = inkOf('.dot.md')
      return notes !== undefined && dot !== undefined && readable.includes(notes) && readable.includes(dot)
    }, 'readable tree inks')

    // The tree is a window of its own, so quitting means every window.
    editor.ui.inputNotation(':qa!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
  } finally {
    await editor.stop()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)

integration('the file tree prompt lives exactly as long as the tree', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hulala-nvim-tree-'))
  writeFileSync(join(cwd, 'alpha.txt'), 'alpha\n')
  // Hulala's own settings, so the test drives the keys a user presses rather
  // than a picker configured here.
  const settings = join(cwd, 'hulala.lua')
  writeFileSync(settings, NVIM_BASE_LUA)
  const snacks = join(import.meta.dir, '..', '..', 'vendor', 'snacks.nvim')
  const editor = startEditor({
    cwd,
    args: ['--cmd', `lua dofile([[${settings}]])`],
    // Neovim and its plugins write under these on their own terms; keep every
    // one of them in the temporary directory instead of the user's home.
    env: {
      HULALA_NVIM_SNACKS: snacks,
      XDG_STATE_HOME: join(cwd, 'state'),
      XDG_DATA_HOME: join(cwd, 'data'),
      XDG_CACHE_HOME: join(cwd, 'cache'),
    },
    cols: 100,
    rows: 30,
  })
  const has = (text: string): boolean => editor.screen().some(line => line.includes(text))

  try {
    await waitFor(() => has('[No Name]'), 'the initial screen')

    editor.ui.inputNotation(' e')
    await waitFor(() => has('alpha.txt'), 'the file tree')

    // `a` in the tree opens its own prompt: a floating window outside the
    // picker's layout, which is why closing the layout alone left it behind
    // with the keyboard still inside it.
    editor.ui.input('a')
    await waitFor(() => has('Add a new file or directory'), 'the tree prompt')

    // Esc leaves the prompt in normal mode and keeps it on screen, which is
    // where a user ended up before the toggle had anything to take away with
    // the tree.
    editor.ui.input('\u001b')
    await waitFor(() => editor.ui.currentMode() === 'n', 'normal mode in the prompt')
    expect(has('Add a new file or directory')).toBe(true)

    editor.ui.inputNotation(' e')
    await waitFor(() => !has('Add a new file or directory'), 'the prompt to close with the tree')
    expect(has('alpha.txt')).toBe(false)

    editor.ui.inputNotation(':q!<CR>')
    await waitFor(() => editor.exitCode() !== undefined, 'Neovim to exit')
    expect(editor.exitCode()).toBe(0)
  } finally {
    await editor.stop()
    rmSync(cwd, { recursive: true, force: true })
  }
}, 20_000)
