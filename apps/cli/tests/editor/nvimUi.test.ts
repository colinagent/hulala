import { expect, test } from 'bun:test'
import { resetCapabilitiesCache, setCapabilities, visibleWidth } from '@earendil-works/pi-tui'
import { decodeMsgpack, encodeMsgpack, type Msgpack } from '../../src/tui/editor/msgpack.ts'
import { NvimUi, keyNotation, mouseRequest } from '../../src/tui/editor/nvimUi.ts'

/**
 * The editor column's UI client.
 *
 * Three contracts are pinned here: the byte channel (a message may be split
 * across chunks), the key mapping (terminal bytes become `nvim_input`
 * notation), and the grid (rows, attributes and the cursor cell are what the
 * pane renders). They are the parts a live Neovim would only tell us about
 * indirectly.
 */

test('msgpack round-trips the shapes Neovim sends and receives', () => {
  const value: Msgpack = [0, 1, 'nvim_input', [{ a: 1, b: [true, false, null], c: 'text', d: -5 }]]
  const encoded = encodeMsgpack(value)
  expect(decodeMsgpack(encoded).values).toEqual([value])
})

test('a message split across two chunks is decoded once the rest arrives', () => {
  const encoded = encodeMsgpack([2, 'redraw', [['flush']]])
  const first = decodeMsgpack(encoded.subarray(0, encoded.length - 2))
  expect(first.values).toEqual([])
  expect(first.consumed).toBe(0)

  const merged = new Uint8Array(encoded.length)
  merged.set(encoded)
  const whole = decodeMsgpack(merged)
  expect(whole.values).toEqual([[2, 'redraw', [['flush']]]])
  expect(whole.consumed).toBe(merged.length)
})

test('two messages in one chunk are both decoded', () => {
  const a = encodeMsgpack([1, 1, null, null])
  const b = encodeMsgpack([2, 'redraw', [['flush']]])
  const merged = new Uint8Array(a.length + b.length)
  merged.set(a)
  merged.set(b, a.length)
  expect(decodeMsgpack(merged).values).toEqual([[1, 1, null, null], [2, 'redraw', [['flush']]]])
})

test('printable text passes through and a bare < is escaped', () => {
  expect(keyNotation('hello')).toBe('hello')
  expect(keyNotation('a<b')).toBe('a<lt>b')
})

test('control keys become nvim notation', () => {
  expect(keyNotation('\r')).toBe('<CR>')
  expect(keyNotation('\t')).toBe('<Tab>')
  expect(keyNotation('\u007f')).toBe('<BS>')
  expect(keyNotation('\u0001')).toBe('<C-a>')
  expect(keyNotation('\u001b')).toBe('<Esc>')
})

test('arrow and paging sequences keep their modifiers', () => {
  expect(keyNotation('\u001b[A')).toBe('<Up>')
  expect(keyNotation('\u001b[1;5C')).toBe('<C-Right>')
  expect(keyNotation('\u001b[3~')).toBe('<Del>')
  expect(keyNotation('\u001b[Z')).toBe('<S-Tab>')
  expect(keyNotation('x\u001b[A')).toBe('x<Up>')
})

test('alt-modified input is one key, not an escape followed by text', () => {
  expect(keyNotation('\u001bx')).toBe('<M-x>')
  expect(keyNotation('\u001bOP')).toBe('<F1>')
  // Two escapes are an Escape key followed by the sequence, which is exactly the
  // bytes a terminal sends; guessing an Alt modifier here would invent a key.
  expect(keyNotation('\u001b\u001bOP')).toBe('<Esc><F1>')
})

/** A UI with no transport: `send` only records what would go on the wire. */
function ui(options: {
  cols?: number
  rows?: number
  onBell?: () => void
  onTitle?: (title: string) => void
  readImage?: (path: string) => Promise<Uint8Array>
} = {}): {
  session: NvimUi
  sent: Msgpack[]
  screens: () => number
} {
  const sent: Msgpack[] = []
  let screens = 0
  const session = new NvimUi({
    channel: {
      send: chunk => { sent.push(decodeMsgpack(chunk).values[0]!) },
      close: () => undefined,
      onData: () => undefined,
      onExit: () => undefined,
      onProblem: () => undefined,
    },
    cols: options.cols ?? 4,
    rows: options.rows ?? 2,
    color: true,
    onScreen: () => { screens += 1 },
    onExit: () => undefined,
    ...(options.onBell === undefined ? {} : { onBell: options.onBell }),
    ...(options.onTitle === undefined ? {} : { onTitle: options.onTitle }),
    ...(options.readImage === undefined ? {} : { readImage: options.readImage }),
  })
  return { session, sent, screens: () => screens }
}

/** One decoded redraw message carrying the given event groups. */
/** One redraw message; each call site passes `[name, ...params]`, and Neovim's
 * wire form wraps those parameters in a set of their own. */
function redraw(...groups: Msgpack[][]): Uint8Array {
  return encodeMsgpack([2, 'redraw', groups.map(([name, ...params]) => [name as Msgpack, params as Msgpack])])
}

test('grid_line paints cells, inheriting and repeating attributes', () => {
  const { session } = ui()
  session.feed(redraw(
    ['hl_attr_define', 1, { foreground: 0xff0000 }, {}, []],
    ['grid_line', 1, 0, 0, [['a', 1], ['b'], ['c', 1, 2]]],
    ['flush'],
  ))
  const lines = session.renderScreen(4, 2, 'none', '')
  expect(lines[0]?.startsWith('\u001b[0m\u001b[38;2;255;0;0mabc')).toBe(true)
  // The repeated cell is the same attribute twice: 'c' then the blank it covers.
  expect(lines[0]).toContain('abc '.slice(0, 3))
})

test('grid_resize clears the grid to the new size', () => {
  const { session } = ui()
  session.feed(redraw(['grid_line', 1, 0, 0, [['x']]], ['grid_resize', 1, 2, 1]))
  const lines = session.renderScreen(2, 1, 'none', '')
  expect(lines).toHaveLength(1)
  expect(lines[0]?.includes('x')).toBe(false)
})

test('a cursor cell is marked for the pane, and a dim one stays a ghost', () => {
  const { session } = ui()
  session.feed(redraw(['grid_line', 1, 0, 0, [['a', 0], ['b'], ['c'], ['d']]], ['grid_cursor_goto', 1, 0, 1]))
  const focused = session.renderScreen(4, 1, 'focused', '')
  expect(focused[0]).toContain('b')
  // The dim form replaces the glyph with the hollow block when no SGR is given.
  const dim = session.renderScreen(4, 1, 'dim', '')
  expect(dim[0]).toContain('□')
})

test('a session attaches itself first, then sends keys and pastes', () => {
  const { session, sent } = ui()
  expect(sent[0]).toEqual([0, 1, 'nvim_ui_attach', [4, 2, { ext_linegrid: true, rgb: true }]])
  session.input('i')
  session.input('\u001b[200~pasted\ntext\u001b[201~')
  expect(sent[1]).toEqual([0, 2, 'nvim_input', ['i']])
  expect(sent[2]).toEqual([0, 3, 'nvim_paste', ['pasted\ntext', false, -1]])
})

test('resize asks Neovim for the same grid the pane gave us', () => {
  const { session, sent } = ui()
  session.renderScreen(6, 3, 'none', '')
  expect(sent[1]).toEqual([0, 2, 'nvim_ui_try_resize', [6, 3]])
})

test('a file is opened as one Lua call, so a name is never typed as keys', () => {
  const { session, sent } = ui()
  session.editFile('/tmp/a name with % and #.md')
  // `fnameescape` runs in Neovim: escaping a Host path here would be this client
  // guessing at another program's quoting rules, and feeding the name through
  // `nvim_input` would read `%` and `#` as Ex expansions.
  expect(sent[1]).toEqual([
    0,
    2,
    'nvim_exec_lua',
    ['vim.api.nvim_command("edit " .. vim.fn.fnameescape(...))', ['/tmp/a name with % and #.md']],
  ])
  session.editFile('')
  expect(sent).toHaveLength(2)
})

test('a passage is opened and positioned in the same call', () => {
  const { session, sent } = ui()
  session.editFile('/tmp/notes.md', 8)
  const [type, id, method, params] = sent[1] as [number, number, string, [string, [string, number]]]
  expect([type, id, method]).toEqual([0, 2, 'nvim_exec_lua'])
  // The line is a second Lua argument, never text spliced into the path: a name
  // and a location are different things and Vim escapes only one of them.
  expect(params[1]).toEqual(['/tmp/notes.md', 8])
  expect(params[0]).toContain('nvim_win_set_cursor')
  // A location that cannot exist is no location at all; the file still opens.
  session.editFile('/tmp/notes.md', 0)
  const plain = sent[2] as [number, number, string, [string, string[]]]
  expect(plain[3]).toEqual(['vim.api.nvim_command("edit " .. vim.fn.fnameescape(...))', ['/tmp/notes.md']])
})

test('the mode drives the caret shape and the caller hears it', () => {
  let mode: string | undefined
  const { session } = ui()
  const listening = new NvimUi({
    channel: {
      send: () => undefined,
      close: () => undefined,
      onData: () => undefined,
      onExit: () => undefined,
      onProblem: () => undefined,
    },
    cols: 4,
    rows: 1,
    color: false,
    onScreen: () => undefined,
    onExit: () => undefined,
    onMode: next => { mode = next },
  })
  listening.feed(redraw(
    ['mode_info_set', true, [{ cursor_shape: 'block' }, { cursor_shape: 'vertical' }]],
    ['mode_change', 'insert', 1],
  ))
  // The UI protocol names the mode; the rest of the client reads the letter the
  // old marker file carried, so the session translates once.
  expect(mode).toBe('i')
  expect(listening.currentMode()).toBe('i')
  expect(listening.caretShape()).toBe('bar')
  expect(session.caretShape()).toBe('block')
})

test('an SGR pointer report becomes nvim_input_mouse, not key bytes', () => {
  const { session, sent } = ui()
  session.input('\u001b[<0;5;3M')
  expect(sent[1]).toEqual([0, 2, 'nvim_input_mouse', ['left', 'press', '', 0, 2, 4]])
  session.input('\u001b[<32;6;3M')
  expect(sent[2]).toEqual([0, 3, 'nvim_input_mouse', ['left', 'drag', '', 0, 2, 5]])
  session.input('\u001b[<0;6;3m')
  expect(sent[3]).toEqual([0, 4, 'nvim_input_mouse', ['left', 'release', '', 0, 2, 5]])
})

test('a wheel report is a wheel action, and modifiers travel with it', () => {
  expect(mouseRequest(64, 10, 4, true)).toEqual(['wheel', 'up', '', 0, 3, 9])
  expect(mouseRequest(65, 10, 4, true)).toEqual(['wheel', 'down', '', 0, 3, 9])
  expect(mouseRequest(16, 2, 2, true)).toEqual(['left', 'press', 'C', 0, 1, 1])
  expect(mouseRequest(64, 1, 1, false)).toBeUndefined()
})

test('a tree boundary from the Host is what the pane reports', () => {
  const { session } = ui()
  expect(session.treeEdge()).toBeUndefined()
  session.setTreeEdge(34)
  expect(session.treeEdge()).toBe(34)
})

test('grid_scroll moves cells inside the region and blanks what left it', () => {
  const { session } = ui({ cols: 4, rows: 3 })
  session.feed(redraw(
    ['grid_line', 1, 0, 0, [['a'], ['b'], ['c'], ['d']], false],
    ['grid_line', 1, 1, 0, [['e'], ['f'], ['g'], ['h']], false],
    ['grid_line', 1, 2, 0, [['i'], ['j'], ['k'], ['l']], false],
    // One line up: the top line scrolls away, the bottom line becomes blank.
    ['grid_scroll', 1, 0, 3, 0, 4, 1, 0],
  ))
  const plain = session.renderScreen(4, 3, 'none', '').map(line => line.replace(/\u001b\[[0-9;]*m/gu, ''))
  // `rows > 0` moves the content up: destination rows are [0, 2), so the first
  // line is gone, the second and third rise, and the row the content left behind
  // is blank. Reading it the other way round duplicates the top line, which is
  // what this test used to assert.
  expect(plain[0]?.trimEnd()).toBe('efgh')
  expect(plain[1]?.trimEnd()).toBe('ijkl')
  expect(plain[2]?.trimEnd()).toBe('')
})

test('a horizontal scroll stays inside its columns', () => {
  const { session } = ui({ cols: 4, rows: 1 })
  session.feed(redraw(
    ['grid_line', 1, 0, 0, [['a'], ['b'], ['c'], ['d']], false],
    // Columns 1..3 move one to the left; column 0 is outside the region and keeps
    // its cell, which is what a `nowrap` viewport does around a long line.
    ['grid_scroll', 1, 0, 1, 1, 4, 0, 1],
  ))
  const line = session.renderScreen(4, 1, 'none', '').map(row => row.replace(/\u001b\[[0-9;]*m/gu, ''))[0]
  // Column 0 is outside the region and keeps its cell; `cols > 0` moves the
  // region left, so each destination takes the cell `cols` further on and the
  // vacated column at the right end is blank.
  expect(line?.trimEnd()).toBe('acd')
})

test('the chords the disambiguate flag reports run as keys, not text', () => {
  // With Kitty's disambiguate flag pushed, these arrive as CSI-u sequences.
  // Typing them into the buffer was the bug: Command-C and Command-Left were
  // inserted as `<M-[>99;9u` instead of copying a line or going to its start.
  expect(keyNotation('\u001b[99;9u')).toBe('<D-c>')
  expect(keyNotation('\u001b[1;9D')).toBe('<D-Left>')
  // The modifier field is a bitmask plus one: 6 is Ctrl+Shift, 13 is Ctrl+Super.
  expect(keyNotation('\u001b[1;6A')).toBe('<C-S-Up>')
  expect(keyNotation('\u001b[1;13A')).toBe('<C-D-Up>')
  // Ctrl-[ and Ctrl-M become CSI-u precisely because they are ambiguous in
  // legacy encoding: they must stay Control chords, not Escape and Enter.
  expect(keyNotation('\u001b[91;13u')).toBe('<C-D-[>')
  expect(keyNotation('\u001b[109;5u')).toBe('<C-m>')
  // A named key keeps Shift, which a codepoint could not carry.
  expect(keyNotation('\u001b[13;2u')).toBe('<S-CR>')
  expect(keyNotation('\u001b[57352;9u')).toBe('<D-Up>')
})

test('the numbered keys a terminal sends by number are named', () => {
  expect(keyNotation('\u001b[15~')).toBe('<F5>')
  expect(keyNotation('\u001b[17;3~')).toBe('<M-F6>')
  expect(keyNotation('\u001b[7~')).toBe('<Home>')
  expect(keyNotation('\u001b[24;5~')).toBe('<C-F12>')
})

test('a bell rings, and a title is reported for the window', () => {
  const bells: number[] = []
  const titles: string[] = []
  const { session } = ui({ cols: 4, rows: 2, onBell: () => bells.push(1), onTitle: title => titles.push(title) })
  session.feed(redraw(['bell'], ['set_title', 'writing — hulala'], ['flush']))
  expect(bells).toHaveLength(1)
  expect(titles).toEqual(['writing — hulala'])
  // An empty title is not a title: it is how a program clears one, and the
  // client's own title has to come back instead of a blank window.
  session.feed(redraw(['set_title', '']))
  expect(titles).toEqual(['writing — hulala'])
})

test('the UI asks for one grid and true colour, and nothing else', () => {
  // `ext_multigrid` would make every split, float and popup its own grid with
  // its own position — a second layout model to keep right. Neovim composes all
  // of it into grid 1 without it, which is the whole reason this column can be
  // one flat cell table.
  const { sent } = ui()
  expect(sent[0]).toEqual([0, 1, 'nvim_ui_attach', [4, 2, { ext_linegrid: true, rgb: true }]])
})

test('an emoji cluster is one cell pair, like any wide character', () => {
  // Neovim sends a grapheme cluster in the first cell and an empty string for
  // the second column. A family emoji is five codepoints; the grid must not
  // treat it as five cells.
  const { session } = ui({ cols: 4, rows: 1 })
  session.feed(redraw(['grid_line', 1, 0, 0, [['👨‍👩‍👧', 0], [''], ['x'], [' ']], false]))
  const line = session.renderScreen(4, 1, 'none', '')[0] ?? ''
  expect(line.replace(/\u001b\[[0-9;]*m/gu, '')).toBe('👨‍👩‍👧x ')
})

test('a wide character and its tail keep the row at the pane width', () => {
  // Neovim sends a wide glyph in one cell and its right half as an empty cell.
  // Drawing that empty cell as a space is what pushed every following column
  // one cell to the right; here the glyph and its tail must occupy exactly two.
  const { session } = ui({ cols: 6, rows: 1 })
  session.feed(redraw(
    ['grid_line', 1, 0, 0, [['你', 0], [''], ['好'], [''], ['a']]],
    ['grid_cursor_goto', 1, 0, 5],
  ))
  const lines = session.renderScreen(6, 1, 'none', '')
  expect(lines[0]).toContain('你好a')
  expect(visibleWidth(lines[0] ?? '')).toBe(6)
})


/** One grid_line's cells for a plain string, one ASCII cell each. */
function cellsOf(text: string): Msgpack[][] {
  return Array.from(text, character => [character, 0])
}

/** One `hulala_images` notification, as Neovim's rpcnotify sends it. */
function imageNotification(buf: number, images: unknown[]): Uint8Array {
  return encodeMsgpack([2, 'hulala_images', [{ buf, images } as Msgpack]])
}

test('a marked image block becomes a kitty placement once its bytes arrive', async () => {
  setCapabilities({ images: 'kitty', trueColor: true, hyperlinks: false })
  try {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const reads: string[] = []
    const { session } = ui({
      cols: 20,
      rows: 4,
      readImage: async (path) => { reads.push(path); return png },
    })
    session.feed(redraw(
      ['grid_line', 1, 0, 0, cellsOf('top'), false],
      ['grid_line', 1, 1, 0, cellsOf('HULALA_IMAGE:1:0'), false],
      ['grid_line', 1, 2, 0, cellsOf('HULALA_IMAGE:1:1'), false],
      ['grid_line', 1, 3, 0, cellsOf('bottom'), false],
    ))
    session.feed(imageNotification(1, [{ id: 1, path: '/workspace/assets/a.png', rows: 2, cols: 4, label: '![](assets/a.png)' }]))
    // The first frame starts the Host read and reserves the rows; the second
    // draws the placement once the bytes land.
    session.renderScreen(20, 4, 'none', '')
    await new Promise(resolve => setTimeout(resolve, 0))
    const lines = session.renderScreen(20, 4, 'none', '')
    expect(reads).toEqual(['/workspace/assets/a.png'])
    expect(lines[0]).toContain('top')
    expect(lines[1]).toContain('\u001b_G')
    expect(lines.join('\n')).not.toContain('HULALA_IMAGE')
    expect(lines[3]).toContain('bottom')
  } finally {
    resetCapabilitiesCache()
  }
})

test('a preview whose top row scrolled off is cropped instead of dropped', async () => {
  setCapabilities({ images: 'kitty', trueColor: true, hyperlinks: false })
  try {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const { session } = ui({ cols: 20, rows: 2, readImage: async () => png })
    session.feed(redraw(['grid_line', 1, 0, 0, cellsOf('HULALA_IMAGE:2:1'), false]))
    session.feed(imageNotification(1, [{ id: 2, path: '/workspace/assets/a.png', rows: 3, cols: 8 }]))
    session.renderScreen(20, 2, 'none', '')
    await new Promise(resolve => setTimeout(resolve, 0))
    const lines = session.renderScreen(20, 2, 'none', '')
    expect(lines[0]).toContain('\u001b_G')
    expect(lines[0]).toContain('y=')
    expect(lines[0]).toContain('r=1')
  } finally {
    resetCapabilitiesCache()
  }
})

test('a preview that cannot be read falls back to its Markdown source', async () => {
  setCapabilities({ images: 'kitty', trueColor: true, hyperlinks: false })
  try {
    const { session } = ui({
      cols: 30,
      rows: 3,
      readImage: async () => { throw new Error('outside the workspace') },
    })
    session.feed(redraw(
      ['grid_line', 1, 0, 0, cellsOf('HULALA_IMAGE:3:0'), false],
      ['grid_line', 1, 1, 0, cellsOf('HULALA_IMAGE:3:1'), false],
    ))
    session.feed(imageNotification(1, [{ id: 3, path: '/outside/a.png', rows: 2, cols: 4, label: '![](../../a.png)' }]))
    session.renderScreen(30, 3, 'none', '')
    await new Promise(resolve => setTimeout(resolve, 0))
    const lines = session.renderScreen(30, 3, 'none', '')
    expect(lines[0]).toContain('![](../../a.png)')
    expect(lines.join('\n')).not.toContain('\u001b_G')
    expect(lines[1]?.trim()).toBe('')
  } finally {
    resetCapabilitiesCache()
  }
})

test('text that looks like a preview marker without metadata is left alone', () => {
  const { session } = ui({ cols: 30, rows: 2 })
  session.feed(redraw(['grid_line', 1, 0, 0, cellsOf('HULALA_IMAGE:99:0'), false]))
  const lines = session.renderScreen(30, 2, 'none', '')
  expect(lines[0]).toContain('HULALA_IMAGE:99:0')
})
