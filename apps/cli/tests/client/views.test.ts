import { expect, test } from 'bun:test'
import { visibleWidth } from '@earendil-works/pi-tui'
import { CwdBar } from '../../src/tui/view/cwdBar.js'
import { Fade } from '../../src/tui/view/fade.js'
import { StatusBar } from '../../src/tui/view/statusBar.js'
import { faintCursorSgr, faintLines } from '../../src/tui/view/theme.js'
import { Transcript } from '../../src/tui/view/transcript.js'
import { RunningRow, formatRunDuration } from '../../src/tui/view/runningRow.js'
import { ResumeOverlay } from '../../src/tui/view/overlays/resume.js'
import { HelpOverlay } from '../../src/tui/view/overlays/help.js'
import { emptyMetrics } from '../../src/tui/data/viewModel.js'
import type { TranscriptItem } from '../../src/tui/data/viewModel.js'
import type { TerminalSession } from '../../src/tui/data/remote.js'

const NO_HINT = { keys: 'Ctrl-G', text: 'show or hide the Session rail' }

/**
 * Drop the card's padding.
 *
 * A tool card is a full-width surface, so every one of its rows ends in the
 * spaces that fill the slab. Assertions are about what the row *says*, so the
 * trailing fill is trimmed away rather than written out.
 */
function bare(lines: string[]): string[] {
  return lines.map(line => line.trimEnd())
}

test('StatusBar never carries the version', () => {
  const bar = new StatusBar(() => ({
    model: { provider: 'deepseek', model: 'chat' },
    metrics: emptyMetrics(),
    disconnected: false,
  }), false, () => NO_HINT)
  const line = bar.render(80)[0] ?? ''
  expect(line).not.toContain('hulala v')
  expect(line).toContain('chat')
  expect(visibleWidth(line)).toBe(79)
})

test('StatusBar never writes the terminal\'s last cell', () => {
  // The band is the frame's bottom row, so it is the one row whose overflow
  // would scroll the screen instead of spilling into a row that is about to be
  // erased. One cell is held back: a terminal that counts an ambiguous-width
  // `…` or `—` as two columns can then only cost that cell, never a shift.
  for (const width of [8, 9, 12, 24, 40, 60, 80, 100, 200]) {
    const bar = new StatusBar(() => ({
      branch: 'feature/session-rail',
      model: { provider: 'deepseek-official', model: 'deepseek-flash' },
      thinkingLevel: 'max',
      metrics: { decodeTokens: 80, decodeMs: 1000, totalTokens: 480, promptTokens: 1000, cacheReadTokens: 999 },
      disconnected: false,
      update: '0.1.9',
    }), false, () => NO_HINT)
    const line = bar.render(width)[0] ?? ''
    expect(visibleWidth(line)).toBe(Math.max(1, width - 1))
  }
})

test('StatusBar names the thinking level next to the model', () => {
  const bar = new StatusBar(() => ({
    model: { provider: 'deepseek-official', model: 'deepseek-flash' },
    thinkingLevel: 'max',
    metrics: emptyMetrics(),
    disconnected: false,
  }), false, () => NO_HINT)
  const line = bar.render(100)[0] ?? ''
  expect(line).toContain('deepseek-flash • max')
  expect(visibleWidth(line)).toBe(99)
})

test('StatusBar keeps the level visible when the row is too narrow for it', () => {
  const bar = new StatusBar(() => ({
    model: { provider: 'deepseek-official', model: 'deepseek-flash' },
    thinkingLevel: 'high',
    metrics: { decodeTokens: 80, decodeMs: 1000, totalTokens: 480 },
    disconnected: false,
  }), false, () => NO_HINT)
  // Without the provider the right slot is short enough to fit a 24-column
  // band whole; the clipping case needs a row narrower than the model itself.
  const line = bar.render(18)[0] ?? ''
  // The right slot keeps its tail, so the level survives the clipping…
  expect(line.trimEnd().endsWith('• high')).toBe(true)
  expect(line).toContain('…')
  // …and neither the reading nor the model runs past the band.
  expect(visibleWidth(line)).toBe(17)
})

test('StatusBar puts the branch on the left, readings and model in the centre, hint on the right', () => {
  const bar = new StatusBar(() => ({
    branch: 'main',
    model: { provider: 'deepseek', model: 'deepseek-flash' },
    thinkingLevel: 'max',
    metrics: {
      contextTokens: 142_000,
      contextLimit: 1_000_000,
      decodeTokens: 229,
      decodeMs: 1000,
      totalTokens: 1_500_000,
      promptTokens: 1000,
      cacheReadTokens: 980,
    },
    disconnected: false,
  }), false, () => NO_HINT)
  const line = bar.render(160)[0] ?? ''
  expect(line.startsWith(' ⎇ main')).toBe(true)
  const reading = '14.2%/1.0M · 229 tok/s · 1.5M tok · cache hit 98% · deepseek-flash • max'
  const at = line.indexOf(reading)
  expect(at).toBeGreaterThan(10)
  // The band is one row across the frame: the reading crosses the middle.
  expect(Math.abs(at + reading.length / 2 - 80)).toBeLessThan(4)
  expect(line.trimEnd().endsWith('Ctrl-G — show or hide the Session rail')).toBe(true)
  expect(line).not.toContain('~/')
  expect(visibleWidth(line)).toBe(159)
})

test('StatusBar puts the rotating hint in the right slot', () => {
  const bar = new StatusBar(() => ({
    metrics: emptyMetrics(),
    disconnected: false,
  }), false, () => NO_HINT)
  const line = bar.render(100)[0] ?? ''
  expect(line.trimEnd().endsWith('Ctrl-G — show or hide the Session rail')).toBe(true)
})

test('StatusBar paints the whole row as one band', () => {
  const bar = new StatusBar(() => ({
    model: { provider: 'deepseek', model: 'chat' },
    metrics: emptyMetrics(),
    disconnected: false,
  }), true)
  const line = bar.render(60)[0] ?? ''
  // A background of its own is the whole point: the footer needs no rule.
  expect(line).toContain('\u001b[48;')
  expect(line).toContain('\u001b[38;')
  expect(visibleWidth(line)).toBe(59)
  expect(line).toContain('chat')
})

test('StatusBar keeps the update hint after a reading arrives', () => {
  const bar = new StatusBar(() => ({
    model: { provider: 'deepseek', model: 'chat' },
    metrics: { decodeTokens: 80, decodeMs: 1000, totalTokens: 480 },
    disconnected: false,
    update: '0.1.9',
  }), false, () => NO_HINT)
  const line = bar.render(120)[0] ?? ''
  expect(line).toContain('update 0.1.9')
  expect(line).toContain('chat')
  expect(visibleWidth(line)).toBe(119)
})

test('StatusBar shows the context percentage over the window in the centre slot', () => {
  const bar = new StatusBar(() => ({
    metrics: { contextTokens: 142_000, contextLimit: 1_000_000 },
    disconnected: false,
  }), false, () => NO_HINT)
  const line = bar.render(160)[0] ?? ''
  expect(line).toContain('14.2%/1.0M')
  const at = line.indexOf('14.2%/1.0M')
  expect(Math.abs(at + '14.2%/1.0M'.length / 2 - 80)).toBeLessThan(4)
})

test('StatusBar drops cache hit until the Host reports prompt tokens', () => {
  const bar = new StatusBar(() => ({
    metrics: { totalTokens: 480 },
    disconnected: false,
  }), false, () => NO_HINT)
  expect(bar.render(120)[0] ?? '').not.toContain('cache hit')
})

test('StatusBar shows disconnected state on the left', () => {
  const bar = new StatusBar(() => ({ metrics: emptyMetrics(), disconnected: true }), false)
  const line = bar.render(80)[0] ?? ''
  expect(line).toContain('disconnected')
  expect(line).not.toContain('hulala v')
})

test('HelpOverlay keeps its close hint inside the terminal height', () => {
  const help = (rows: number): string[] => new HelpOverlay({
    color: false,
    rows: () => rows,
    onClose: () => undefined,
  }).render(74)
  const tall = help(40).join('\n')
  expect(tall).toContain('/thinking [level]')
  expect(tall).toContain('Click the ▸')
  const short = help(24)
  // pi-tui clamps a modal to the terminal height and drops its last lines, so
  // the panel gives up trailing detail rows instead of its close hint.
  expect(short.slice(0, 24).join('\n')).toContain('any key closes')
  expect(short.join('\n')).not.toContain('Click the ▸')
})

test('CwdBar renders just the working directory (no hint)', () => {
  const bar = new CwdBar(() => ({ cwd: '/work/hulala', hidden: false }), false)
  const line = bar.render(80)[0] ?? ''
  expect(line.startsWith('/work/hulala')).toBe(true)
  expect(line).not.toContain('Ctrl-C')
})

test('CwdBar shortens a long cwd', () => {
  const bar = new CwdBar(() => ({ cwd: '/a/very/deep/directory/tree/that/is/extremely/long/hulala', hidden: false }), false)
  const line = bar.render(40)[0] ?? ''
  expect(visibleWidth(line)).toBe(40)
  expect(line.startsWith('…')).toBe(true) // cwd truncated from the left
})

test('CwdBar takes no row while the completion menu is open', () => {
  const bar = new CwdBar(() => ({ cwd: '/work/hulala', hidden: true }), false)
  expect(bar.render(80)).toEqual([])
})

test('Transcript renders user, assistant markdown, and error items', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work' }))
  transcript.setItems([
    { kind: 'user', text: 'hello', time: 0 },
    { kind: 'assistant', text: '**bold** world', streaming: false, time: 0 },
    { kind: 'error', message: 'boom', time: 0 },
  ])
  const lines = transcript.render(40)
  expect(lines.some(line => line.includes('❯ hello'))).toBe(true)
  expect(lines.some(line => line.includes('bold'))).toBe(true)
  expect(lines.some(line => line.includes('! boom'))).toBe(true)
})

test('a code block is a frame with its language, and its lines are coloured', () => {
  const transcript = new Transcript(true, () => ({ cwd: '/work' }))
  transcript.setItems([
    {
      kind: 'assistant',
      text: 'Setup:\n\n```ts\nconst answer = 42 // the answer\n```\n',
      streaming: false,
      time: 0,
    },
  ])
  const lines = transcript.render(60)
  const text = lines.join('\n')
  // The fence lines become the block's two edges, with the language named; the
  // corner and the name carry their own colours, so compare the plain text.
  const plainText = text.replace(/\u001b\[[0-9;]*m/g, '')
  expect(plainText).not.toContain('```')
  expect(plainText).toContain('┌─ ts')
  expect(plainText).toContain('└─')
  // A keyword, a number and a comment each carry their own colour.
  const code = lines.find((line) => line.replace(/\u001b\[[0-9;]*m/g, '').includes('const answer'))
  expect(code).toBeDefined()
  expect(new Set(code!.match(/\u001b\[[0-9;]*m/g) ?? []).size).toBeGreaterThanOrEqual(3)
})

test('a heading takes pi’s ink, and inline code keeps its own', () => {
  const transcript = new Transcript(true, () => ({ cwd: '/work' }))
  transcript.setItems([{
    kind: 'assistant',
    text: '## 用 `bun run start` 启动\n\n正文',
    streaming: false,
    time: 0,
  }])
  const line = transcript.render(60).find((entry) => entry.includes('结论') || entry.includes('启动'))
  expect(line).toBeDefined()
  // pi's theme gives `mdHeading` yellow and `mdCode` violet; the weight is the
  // component's own doing, since pi-tui wraps every heading in `theme.bold`.
  expect(line).toContain('\u001b[33m')
  expect(line).toContain('\u001b[35m')
  expect(line).toContain('\u001b[1m')
  // Two inks on one line: the command cannot disappear into the heading.
  expect(line!.indexOf('\u001b[35m')).toBeLessThan(line!.indexOf('bun run start'))
})

test('a Mermaid block in an assistant message is drawn, not shown as source', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work' }))
  transcript.setItems([
    {
      kind: 'assistant',
      text: '流程：\n\n```mermaid\nflowchart LR\n  A[Start] --> B[Done]\n```\n',
      streaming: false,
      time: 0,
    },
  ])
  const lines = transcript.render(60).join('\n')
  expect(lines).not.toContain('```mermaid')
  expect(lines).not.toContain('A[Start]')
  expect(lines).toContain('Start')
  expect(lines).toContain('┌')
})

test('a streaming assistant item rewrites its markdown as it grows and settles', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work' }))
  const item: TranscriptItem = { kind: 'assistant', text: '你', streaming: true, time: 0 }
  transcript.setItems([item])
  expect(transcript.render(60)[0]).toContain('你▌')

  // Deltas mutate the same item object; the cached Markdown has to follow it.
  item.text = '你问的应该是 Ghostty 的标签页切换。'
  expect(transcript.render(60)[0]).toContain('你问的应该是 Ghostty 的标签页切换。▌')

  // The durable message settles the same item with the complete answer.
  item.text = '你问的应该是 **Ghostty**（终端模拟器）的标签页切换。'
  item.streaming = false
  const settled = transcript.render(60).join('\n')
  expect(settled).toContain('Ghostty')
  expect(settled).not.toContain('▌')
})

test('ResumeOverlay marks running sessions and hides blank sessions on empty query', () => {
  const sessions: TerminalSession[] = [
    { sessionId: 'aaaaaaaa-1111', updatedAt: 200, running: true, blank: false, cwd: '/work' },
    { sessionId: 'dddddddd-4444', updatedAt: 50, running: false, blank: true, cwd: '/work' },
  ]
  const overlay = new ResumeOverlay({
    sessions,
    cwd: '/work',
    color: false,
    onSearch: async () => ({ items: [], hasMore: false }),
    onResolve: () => undefined,
  })
  const lines = overlay.render(80)
  expect(lines.some(line => line.includes('● running'))).toBe(true)
  expect(lines.some(line => line.includes('dddddddd…4444'))).toBe(false)
})

test('a folded shell row keeps the end of its output under the title', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    {
      kind: 'tool',
      name: 'bash',
      args: JSON.stringify({ command: 'ls -la && cat package.json', description: 'List working directory contents' }),
      result: 'total 1328\ndrwxr-xr-x@ 23 colin staff\n[exit code: 0]',
      status: 'ok',
      time: 0,
      durationMs: 120,
    },
  ])
  const lines = bare(transcript.render(120))
  expect(lines).toEqual([
    '  >_ Bash · List working directory contents  0.1s',
    '',
    '  $ ls -la && cat package.json',
    '    total 1328',
    '    drwxr-xr-x@ 23 colin staff',
    '',
  ])
  expect(lines[0]).not.toContain('{')
})

test('a multi-line command preview is one row with no raw control bytes', () => {
  // A heredoc used to be truncated by visible width, which counts LF as zero
  // columns but keeps the byte: the frame row then moved the cursor down and
  // the diff never repainted what landed there. Fold it at the source instead.
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    {
      kind: 'tool',
      name: 'bash',
      args: JSON.stringify({
        command: "python3 - <<'PY'\nfor k,v in m.items():\n    print(k, v)\nPY",
        description: 'Check the fee math',
      }),
      result: 'ok\n[exit code: 0]',
      status: 'ok',
      time: 0,
    },
  ])
  const lines = bare(transcript.render(80))
  expect(lines[2]).toBe("  $ python3 - <<'PY'…")
  for (const line of lines) expect(line).not.toMatch(/[\r\x00-\x08\x0b-\x1f\x7f]/u)
  expect(visibleWidth(lines[2] ?? '')).toBeLessThanOrEqual(80)
  // The expanded card shows the same one-line command; a reader opens the body
  // for the rest, so no state may hand raw LF to the frame either.
  transcript.toggleExpandAll()
  const expanded = bare(transcript.render(80))
  expect(expanded[2]).toBe("  $ python3 - <<'PY'…")
  for (const line of expanded) expect(line).not.toMatch(/[\r\x00-\x08\x0b-\x1f\x7f]/u)
})

test('a folded shell row keeps its last lines and counts the ones above', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  const output = Array.from({ length: 9 }, (_, index) => `line ${index + 1}`).join('\n')
  transcript.setItems([
    { kind: 'tool', name: 'bash', args: JSON.stringify({ command: 'build', description: 'Build' }), result: `${output}\n[exit code: 0]`, status: 'ok', time: 0 },
  ])
  expect(bare(transcript.render(80))).toEqual([
    '  >_ Bash · Build',
    '',
    '  $ build',
    '    … 4 lines above',
    '    line 5',
    '    line 6',
    '    line 7',
    '    line 8',
    '    line 9',
    '',
  ])
})

test('expanding a tool call shows the command, the output, and the hidden count', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  const output = Array.from({ length: 26 }, (_, index) => `line ${index + 1}`).join('\n')
  transcript.setItems([
    {
      kind: 'tool',
      name: 'bash',
      args: JSON.stringify({ command: 'ls -la', description: 'List files' }),
      result: `${output}\n[exit code: 0]`,
      status: 'ok',
      time: 0,
      durationMs: 120,
    },
  ])
  transcript.toggleExpandAll()
  const lines = bare(transcript.render(80))
  expect(lines[0]).toBe('▾ >_ Bash · List files  0.1s')
  expect(lines[2]).toBe('  $ ls -la')
  expect(lines[3]).toBe('    line 1')
  expect(lines.at(-2)).toBe('    … +6 lines')
})

test('an edit row draws its change without a click and counts it in the title', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  const path = '/work/hulala/src/app.ts'
  transcript.setItems([
    {
      kind: 'tool',
      name: 'edit',
      args: JSON.stringify({ file_path: path, old_string: 'b', new_string: 'B' }),
      result: 'Edited src/app.ts',
      status: 'ok',
      meta: { path, diffs: [{ path: '/work/hulala/src/app.ts', oldText: 'a\nb\nc', newText: 'a\nB\nc' }] },
      time: 0,
    },
  ])
  expect(bare(transcript.render(80))).toEqual([
    '  ✎  Edit · src/app.ts  +1 -1',
    '',
    '    src/app.ts',
    '      a',
    '    - b',
    '    + B',
    '      c',
    '',
  ])
})

test('a long change folds to its head and tail with the rest counted', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  const path = '/work/hulala/big.ts'
  const content = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join('\n')
  transcript.setItems([
    {
      kind: 'tool',
      name: 'write',
      args: JSON.stringify({ file_path: path, content }),
      result: 'Wrote big.ts',
      status: 'ok',
      meta: { operation: 'create', diffs: [{ path, oldText: null, newText: content }] },
      time: 0,
    },
  ])
  const folded = bare(transcript.render(80))
  expect(folded[0]).toBe('  ✎  Write · big.ts  +20 -0')
  // The path plus twenty added lines is 21 rows: eight at the head, the count,
  // then the eight at the tail — the split the web client's DiffBlock uses.
  expect(folded).toHaveLength(20)
  expect(folded[2]).toBe('    big.ts')
  expect(folded[3]).toBe('    + line 1')
  expect(folded[9]).toBe('    + line 7')
  expect(folded[10]).toBe('    … +5 lines')
  expect(folded[11]).toBe('    + line 13')
  expect(folded[18]).toBe('    + line 20')

  transcript.toggleExpandAll()
  const opened = bare(transcript.render(80))
  expect(opened).toHaveLength(24)
  expect(opened[2]).toBe('    big.ts')
  expect(opened.at(-2)).toBe('    + line 20')
})

test('a change wraps a long line instead of cutting it at the card edge', () => {
  // pi draws a changed line to its end. Folding every row to one terminal line
  // put a `…` where the rest of the change was, so the one line the reader came
  // for — a signature, a URL — was the one they had to open the card to read.
  const transcript = new Transcript(false, () => ({ cwd: '/tmp' }))
  const path = '/tmp/long.py'
  const long = 'def http_post_json(url: str, payload: dict, timeout: int = 20) -> dict | list:'
  transcript.setItems([
    {
      kind: 'tool',
      name: 'edit',
      args: JSON.stringify({ file_path: path }),
      result: 'Edited long.py',
      status: 'ok',
      meta: { operation: 'update', diffs: [{ path, oldText: 'x\n', newText: `${long}\nx\n` }] },
      time: 0,
    },
  ])
  const rendered = transcript.render(50)
  expect(bare(rendered)).toEqual([
    '  ✎  Edit · long.py  +1 -0',
    '',
    '    long.py',
    '    + def http_post_json(url: str, payload: dict,',
    '    timeout: int = 20) -> dict | list:',
    '      x',
    '',
  ])
  // Wrapping is not permission to paint past the column: the card still ends at
  // the terminal's edge, and nothing is replaced by a cut mark.
  expect(rendered.every(line => visibleWidth(line) <= 50)).toBe(true)
  expect(bare(rendered).join('\n')).not.toContain('…')
})

test('a folded change counts the lines it wraps, not the rows it was given', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/tmp' }))
  const path = '/tmp/big.ts'
  const content = Array.from(
    { length: 20 },
    (_, index) => index === 2 ? `line 3 ${'w'.repeat(60)}` : `line ${index + 1}`,
  ).join('\n')
  transcript.setItems([
    {
      kind: 'tool',
      name: 'write',
      args: JSON.stringify({ file_path: path, content }),
      result: 'Wrote big.ts',
      status: 'ok',
      meta: { operation: 'create', diffs: [{ path, oldText: null, newText: content }] },
      time: 0,
    },
  ])
  const folded = bare(transcript.render(50))
  // 21 rows, and `line 3` wraps to three visual lines: eight at the head, the
  // count of the twenty-three lines the change draws, then the eight at the tail.
  expect(folded[9]).toBe('    + line 5')
  expect(folded[10]).toBe('    … +7 lines')
  expect(folded[11]).toBe('    + line 13')
})

test('a change keeps the context on both sides of the line it changed', () => {
  // The hunk DSH records carries three lines of context on each side. The card
  // used to keep only its first five rows, so a one-line edit showed the context
  // above the change and then a count where the added line's own context should
  // be.
  const transcript = new Transcript(false, () => ({ cwd: '/tmp' }))
  const path = '/tmp/repro.mjs'
  const before = ['first', 'second', 'third', 'replaced', 'fourth', 'fifth', 'sixth'].join('\n')
  const after = ['first', 'second', 'third', 'added', 'fourth', 'fifth', 'sixth'].join('\n')
  transcript.setItems([
    {
      kind: 'tool',
      name: 'edit',
      args: JSON.stringify({ file_path: path, old_string: 'replaced', new_string: 'added' }),
      result: 'Edited repro.mjs',
      status: 'ok',
      meta: { operation: 'update', diffs: [{ path, oldText: before, newText: after }] },
      time: 0,
    },
  ])
  expect(bare(transcript.render(80))).toEqual([
    '  ✎  Edit · repro.mjs  +1 -1',
    '',
    '    repro.mjs',
    '      first',
    '      second',
    '      third',
    '    - replaced',
    '    + added',
    '      fourth',
    '      fifth',
    '      sixth',
    '',
  ])
})

test('a search row previews the head of its result and counts the rest', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  const result = Array.from({ length: 9 }, (_, index) => `match ${index + 1}`).join('\n')
  transcript.setItems([
    { kind: 'tool', name: 'grep', args: JSON.stringify({ pattern: 'match' }), result, status: 'ok', time: 0 },
  ])
  const lines = bare(transcript.render(80))
  expect(lines[0]).toBe('  ⌕  Grep · match')
  expect(lines.slice(2, 8)).toEqual([
    '    match 1',
    '    match 2',
    '    match 3',
    '    match 4',
    '    match 5',
    '    match 6',
  ])
  expect(lines[8]).toBe('    … +3 lines')
})

test('a read row keeps its window in the title and its body closed', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    {
      kind: 'tool',
      name: 'read',
      args: JSON.stringify({ file_path: '/work/hulala/a.ts', offset: 10, limit: 5 }),
      result: '<path>a.ts</path>\n<type>file</type>\n<content>\nconst x = 1\n</content>',
      status: 'ok',
      time: 0,
    },
  ])
  expect(bare(transcript.render(80))).toEqual(['  ▤  Read · a.ts (10-14)'])
  transcript.toggleExpandAll()
  expect(bare(transcript.render(80))).toEqual(['▾ ▤  Read · a.ts (10-14)', '', '    const x = 1', ''])
})

test('a read row highlights its output as the file it read', () => {
  const transcript = new Transcript(true, () => ({ cwd: '/work' }))
  transcript.setItems([
    {
      kind: 'tool',
      name: 'read',
      args: JSON.stringify({ path: 'src/app.ts' }),
      result: 'const answer = 42 // the answer',
      status: 'ok',
      time: 0,
    },
  ])
  transcript.toggleExpandAll()
  const line = transcript.render(80).find((entry) => entry.includes('const'))
  expect(line).toBeDefined()
  const plain = line!.replace(/\u001b\[[0-9;]*m/g, '')
  expect(plain).toContain('const answer = 42')
  // Keyword, number and comment each carry their own colour, not one muted ink.
  expect(new Set(line!.match(/\u001b\[[0-9;]*m/g) ?? []).size).toBeGreaterThanOrEqual(3)
})

test('a bash row keeps its output in the muted body ink', () => {
  const transcript = new Transcript(true, () => ({ cwd: '/work' }))
  transcript.setItems([
    {
      kind: 'tool',
      name: 'bash',
      args: JSON.stringify({ command: 'cat src/app.ts' }),
      result: 'const answer = 42',
      status: 'ok',
      time: 0,
    },
  ])
  transcript.toggleExpandAll()
  const line = transcript.render(80).find((entry) => entry.includes('const answer'))
  expect(line).toBeDefined()
  // One ink: a shell's output is text, not a language. A plain card body row
  // carries exactly four sequences — the surface, its foreground, the body ink,
  // and the reset — while a highlighted one paints each token family separately.
  expect(new Set(line!.match(/\u001b\[[0-9;]*m/g) ?? []).size).toBe(4)
})

test('a failed call keeps its summary and shows the exit capsule', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    {
      kind: 'tool',
      name: 'bash',
      args: JSON.stringify({ command: 'npm test', description: 'Run tests' }),
      result: '1 failing\n[exit code: 2]',
      status: 'error',
      time: 0,
    },
  ])
  expect(bare(transcript.render(80))[0]).toBe('  >_ Bash · Run tests  exit 2')
})

test('a stopped call reads as stopped', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    { kind: 'tool', name: 'edit', args: JSON.stringify({ file_path: '/work/hulala/a.ts' }), result: '', status: 'stopped', time: 0 },
  ])
  expect(bare(transcript.render(80))[0]).toBe('  ✎  Edit · Stopped')
})

test('reasoning shows the end of the thought while streaming', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    { kind: 'reasoning', text: 'first\nsecond\nthird\nfourth\nfifth', streaming: true, time: 0 },
  ])
  expect(transcript.render(120)).toEqual([
    '  ✳  Think',
    '    first',
    '    second',
    '    third',
    '    fourth',
    '    fifth',
  ])
})

test('reasoning cycles its folded tail, the full text, and hidden', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([{ kind: 'reasoning', text: 'Check the repo\nSecond line', streaming: false, time: 0 }])
  expect(transcript.reasoning).toBe('tail')
  expect(transcript.render(120)).toEqual(['  ✳  Think', '    Check the repo', '    Second line'])
  expect(transcript.cycleReasoning()).toBe('full')
  expect(transcript.render(120)[0]).toBe('▾ ✳  Think')
  expect(transcript.render(120).join('\n')).toContain('Check the repo')
  expect(transcript.cycleReasoning()).toBe('hidden')
  expect(transcript.render(120)).toEqual([])
  expect(transcript.cycleReasoning()).toBe('tail')
})

test('reasoning hides itself when it only carries a provider signature', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([{ kind: 'reasoning', text: '<signature>b64payload</signature>\n\nreal thought', streaming: false, time: 0 }])
  expect(transcript.render(120)).toEqual(['  ✳  Think', '    real thought'])
})

test('the running indicator counts the elapsed turn', () => {
  const row = new RunningRow(() => ({ startedAt: Date.now() - 12_000, now: Date.now() }), false)
  expect(row.render(80)[0]).toBe('  ✷  Deep diving for 12s ···')
  expect(new RunningRow(() => ({}), false).render(80)[0]).toBe('  ✷  Deep diving ···')
  expect(formatRunDuration(80_000)).toBe('1m 20s')
  expect(formatRunDuration(3_930_000)).toBe('1h 5m')
})

test('the transcript appends the running indicator after the last item', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([{ kind: 'user', text: 'hello', time: 0 }])
  transcript.setRunning(Date.now() - 3_000)
  const lines = transcript.render(80)
  expect(lines.at(-1)?.startsWith('  ✷  Deep diving for 3s')).toBe(true)
  transcript.setRunning(undefined)
  expect(transcript.render(80).at(-1)).not.toContain('Deep diving')
})

test('an expanded call leaves no blank line behind the exit marker', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    {
      kind: 'tool',
      name: 'bash',
      args: JSON.stringify({ command: 'pwd', description: 'Show the directory' }),
      result: '/work/hulala\n[exit code: 0]',
      status: 'ok',
      time: 0,
    },
  ])
  transcript.toggleExpandAll()
  expect(bare(transcript.render(80))).toEqual(['▾ >_ Bash · Show the directory', '', '  $ pwd', '    /work/hulala', ''])
})

function clickEvent(y: number, type: 'press' | 'click' = 'click'): Parameters<Transcript['handleMouse']>[0] {
  return {
    type,
    button: 'left',
    x: 4,
    y,
    screenX: 4,
    screenY: y,
    width: 80,
    height: 1,
    shift: false,
    alt: false,
    ctrl: false,
  }
}

test('a click on a card folds and unfolds that row alone', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    { kind: 'tool', name: 'bash', args: JSON.stringify({ command: 'pwd', description: 'Show the directory' }), result: '/work/hulala', status: 'ok', time: 0 },
    { kind: 'tool', name: 'read', args: JSON.stringify({ file_path: '/work/hulala/a.ts' }), result: 'code', status: 'ok', time: 0 },
  ])
  expect(bare(transcript.render(80))).toEqual([
    '  >_ Bash · Show the directory',
    '',
    '  $ pwd',
    '    /work/hulala',
    '',
    '', // the page row between two cards
    '  ▤  Read · a.ts',
  ])

  // The press is left to the alternate screen's own text selection, so a drag
  // that starts on a row selects text instead of folding it. Both the title and
  // the body are targets: the whole card is the disclosure, as it is in pi.
  expect(transcript.handleMouse(clickEvent(0, 'press'))).toBeUndefined()
  expect(transcript.handleMouse(clickEvent(0))).toEqual({ handled: true, render: true })
  const opened = bare(transcript.render(80))
  expect(opened[0]).toBe('▾ >_ Bash · Show the directory')
  expect(opened.at(-1)).toBe('  ▤  Read · a.ts')

  transcript.handleMouse(clickEvent(0))
  expect(bare(transcript.render(80))[0]).toBe('  >_ Bash · Show the directory')

  // A click on the command row opens the same card, and the next card stays put.
  expect(transcript.handleMouse(clickEvent(2, 'press'))).toBeUndefined()
  expect(transcript.handleMouse(clickEvent(2))).toEqual({ handled: true, render: true })
  const openedFromBody = bare(transcript.render(80))
  expect(openedFromBody[0]).toBe('▾ >_ Bash · Show the directory')
  expect(openedFromBody.at(-1)).toBe('  ▤  Read · a.ts')

  transcript.handleMouse(clickEvent(3))
  expect(bare(transcript.render(80))[0]).toBe('  >_ Bash · Show the directory')
})

test('a click anywhere on a card body folds it', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    { kind: 'tool', name: 'bash', args: JSON.stringify({ command: 'pwd', description: 'Show the directory' }), result: '/work/hulala', status: 'ok', time: 0 },
  ])
  transcript.toggleExpandAll()
  expect(transcript.render(80)).toHaveLength(5)
  // Rows 2 and 3 are the command and its output, and they fold the card just
  // as its title does. The press is still nobody's, so the drag that selects
  // the text keeps working from here.
  expect(transcript.handleMouse(clickEvent(2, 'press'))).toBeUndefined()
  expect(transcript.handleMouse(clickEvent(2))).toEqual({ handled: true, render: true })
  expect(bare(transcript.render(80))[0]).toBe('  >_ Bash · Show the directory')
})

test('a drag that starts on a row stays available to text selection', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    { kind: 'tool', name: 'bash', args: JSON.stringify({ command: 'pwd', description: 'Show the directory' }), result: '/work/hulala', status: 'ok', time: 0 },
  ])
  transcript.render(80)
  // Nothing claims the gesture — not on the title and not on the card body — so
  // the alternate screen keeps drawing its own selection instead of folding.
  for (const y of [0, 2]) {
    expect(transcript.handleMouse(clickEvent(y, 'press'))).toBeUndefined()
    expect(transcript.handleMouse({ ...clickEvent(y, 'press'), type: 'drag', x: 12 })).toBeUndefined()
    expect(transcript.handleMouse({ ...clickEvent(y, 'press'), type: 'release', button: 'left' })).toBeUndefined()
  }
  expect(bare(transcript.render(80))[0]).toBe('  >_ Bash · Show the directory')
})

test('a click anywhere on a thought unfolds it', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([{ kind: 'reasoning', text: 'First thought\nSecond line', streaming: false, time: 0 }])
  expect(transcript.render(80)).toEqual(['  ✳  Think', '    First thought', '    Second line'])

  // A thought answers on any of its rows too, because its folded body *is* the
  // row; there is no separate title to aim at.
  expect(transcript.handleMouse(clickEvent(1))).toEqual({ handled: true, render: true })
  const opened = transcript.render(80)
  expect(opened[0]).toBe('▾ ✳  Think')
  expect(opened.join('\n')).toContain('Second line')

  expect(transcript.handleMouse(clickEvent(1))).toEqual({ handled: true, render: true })
  expect(transcript.render(80)[0]).toBe('  ✳  Think')
})

test('a long prompt folds after five rows and unfolds on click or Ctrl-O', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  const text = Array.from({ length: 8 }, (_value, index) => `line ${String(index + 1)}`).join('\n')
  transcript.setItems([{ kind: 'user', text, time: 0 }])
  const folded = bare(transcript.render(80))
  expect(folded.some(line => line.includes('line 5'))).toBe(true)
  expect(folded.some(line => line.includes('line 6'))).toBe(false)
  expect(folded.some(line => line.includes('▸ … +3 lines'))).toBe(true)

  // Ctrl-O opens every detail row, the folded prompt included.
  transcript.toggleExpandAll()
  const opened = bare(transcript.render(80))
  expect(opened.some(line => line.includes('line 8'))).toBe(true)
  expect(opened.some(line => line.includes('… +3 lines'))).toBe(false)

  // A click on the prompt closes just this one, and another opens it again.
  expect(transcript.handleMouse(clickEvent(1))).toEqual({ handled: true, render: true })
  expect(bare(transcript.render(80)).some(line => line.includes('line 8'))).toBe(false)
  expect(transcript.handleMouse(clickEvent(1))).toEqual({ handled: true, render: true })
  expect(bare(transcript.render(80)).some(line => line.includes('line 8'))).toBe(true)
})

test('rows that fold nothing ignore the pointer', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    { kind: 'user', text: 'hello', time: 0 },
    { kind: 'assistant', text: 'hi', streaming: false, time: 0 },
  ])
  const lines = transcript.render(80)
  for (let y = 0; y < lines.length; y += 1) {
    expect(transcript.handleMouse(clickEvent(y, 'press'))).toBeUndefined()
    expect(transcript.handleMouse(clickEvent(y))).toBeUndefined()
  }
})

test('hover marks the row the pointer is on without moving the text', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    { kind: 'tool', name: 'bash', args: JSON.stringify({ command: 'pwd', description: 'Show the directory' }), result: '/work/hulala', status: 'ok', time: 0 },
    { kind: 'tool', name: 'read', args: JSON.stringify({ file_path: '/work/hulala/a.ts' }), result: 'x', status: 'ok', time: 0 },
  ])
  const flat = transcript.render(80)
  const move = (y: number): unknown => transcript.handleMouse({ ...clickEvent(y, 'press'), type: 'move', button: 'none' })
  expect(move(0)).toEqual({ handled: true, render: true })
  const hovered = transcript.render(80)
  expect(bare(hovered)[0]).toBe('▸ >_ Bash · Show the directory')
  expect(hovered[2]).toBe(flat[2])
  expect(move(0)).toBeUndefined()
  // The body belongs to the same card, so the mark stays on it and nothing moves.
  expect(move(2)).toBeUndefined()
  expect(bare(transcript.render(80))[0]).toBe('▸ >_ Bash · Show the directory')
  // The page row between two cards is nobody's target, and taking the mark off
  // leaves the text where it was.
  expect(move(5)).toEqual({ handled: true, render: true })
  expect(bare(transcript.render(80))[0]).toBe('  >_ Bash · Show the directory')
})

test('Ctrl-O opens every body, the thought included, and a click closes one again', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    { kind: 'tool', name: 'bash', args: JSON.stringify({ command: 'pwd', description: 'Show the directory' }), result: '/work/hulala', status: 'ok', time: 0 },
    { kind: 'tool', name: 'read', args: JSON.stringify({ file_path: '/work/hulala/a.ts' }), result: 'x', status: 'ok', time: 0 },
    { kind: 'reasoning', text: 'A thought', streaming: false, time: 0 },
  ])
  expect(bare(transcript.render(80))).toEqual([
    '  >_ Bash · Show the directory',
    '',
    '  $ pwd',
    '    /work/hulala',
    '',
    '',
    '  ▤  Read · a.ts',
    '  ✳  Think',
    '    A thought',
  ])

  transcript.toggleExpandAll()
  const opened = bare(transcript.render(80))
  expect(opened[0]).toBe('▾ >_ Bash · Show the directory')
  expect(opened[6]).toBe('▾ ▤  Read · a.ts')
  expect(opened[8]).toBe('    x')
  expect(opened[10]).toBe('▾ ✳  Think')
  // Markdown pads each rendered line to the width, as it always has.
  expect(opened[11]?.trimEnd()).toBe('    A thought')

  transcript.handleMouse(clickEvent(0))
  const lines = bare(transcript.render(80))
  expect(lines[0]).toBe('  >_ Bash · Show the directory')
  expect(lines[2]).toBe('  $ pwd')
  expect(lines[3]).toBe('    /work/hulala')
  expect(lines[6]).toBe('▾ ▤  Read · a.ts')
})

test('every step row starts its title in the same column', () => {
  const transcript = new Transcript(false, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    { kind: 'reasoning', text: 'A thought', streaming: false, time: 0 },
    { kind: 'tool', name: 'bash', args: JSON.stringify({ command: 'ls', description: 'List files' }), result: 'ok', status: 'ok', time: 0 },
    { kind: 'tool', name: 'read', args: JSON.stringify({ file_path: '/work/hulala/a.ts' }), result: 'x', status: 'ok', time: 0 },
    { kind: 'tool', name: 'grep', args: JSON.stringify({ queries: ['x'] }), result: 'y', status: 'ok', time: 0 },
    { kind: 'tool', name: 'run_code', args: JSON.stringify({ description: 'Probe' }), result: 'z', status: 'ok', time: 0 },
    { kind: 'tool', name: 'hook_xyz', args: JSON.stringify({ target: 'build' }), result: 'w', status: 'ok', time: 0 },
  ])
  const lines = transcript.render(120)
  const titles = ['Think', 'Bash', 'Read', 'Grep', 'Code', 'Tool call']
  // Bodies sit under their rows, so find each title's own line rather than
  // assuming one line per row.
  const columns = new Set(titles.map(title => lines.find(line => line.includes(title))!.indexOf(title)))
  expect([...columns]).toEqual([5])
  expect(lines[0]).toBe('  ✳  Think')
  expect(lines[1]).toBe('    A thought')

  // The live turn clock is a step row too, so its label lands in that column.
  transcript.setRunning(Date.now() - 4_000)
  expect(transcript.render(120).at(-1)?.indexOf('Deep diving')).toBe(5)
})

test('an unfocused cursor is a ghost of the background, not a half-visible block', () => {
  // The assertion reads the truecolor SGR. Pin the capability the helper
  // consults, or a shell without COLORTERM gets the 256-colour form instead.
  const colorterm = process.env.COLORTERM
  process.env.COLORTERM = 'truecolor'
  try {
    // Dark background, light foreground: the unfocused block must sit much closer
    // to the background than to the foreground, or it reads as a live cursor.
    const sgr = faintCursorSgr(true, '#1e1e1e', '#d8d8d8')
    const match = /\u001b\[48;2;(\d+);(\d+);(\d+)m/u.exec(sgr)
    expect(match).not.toBeNull()
    const [r, g, b] = [Number(match?.[1]), Number(match?.[2]), Number(match?.[3])]
    const bg = 0x1e
    const fg = 0xd8
    const midpoint = (bg + fg) / 2
    expect(r).toBeLessThan(midpoint) // significantly darker than the 50% blend
    expect(r).toBeGreaterThan(bg) // still above the background, so it is findable
    expect(Math.abs(r - bg)).toBeLessThan(Math.abs(fg - r))
    expect([g, b]).toEqual([r, r])
    expect(faintCursorSgr(false, '#1e1e1e', '#d8d8d8')).toBe('')
  } finally {
    if (colorterm === undefined) delete process.env.COLORTERM
    else process.env.COLORTERM = colorterm
  }
})

test('a fade wrapper draws its leaf quieter without taking the keyboard', () => {
  let faded = true
  let pointers = 0
  let invalidations = 0
  const child = {
    render: (width: number) => ['\u001b[36mcyan\u001b[0m'.padEnd(width)],
    handleMouse: () => { pointers += 1; return { handled: true, focus: true } },
    invalidate: () => { invalidations += 1 },
  }
  const fade = new Fade(child, () => faded, true)
  expect(fade.render(8)[0]).toContain('\u001b[2m')
  faded = false
  expect(fade.render(8)[0]).toBe('\u001b[36mcyan\u001b[0m'.padEnd(8))
  // The pointer reaches the leaf, but a child's focus request is dropped: a
  // wrapper with no `handleInput` must never become the keyboard owner.
  const press = {
    type: 'press', button: 'left', x: 1, y: 1, screenX: 1, screenY: 1,
    width: 8, height: 1, shift: false, alt: false, ctrl: false,
  } as const
  expect(fade.handleMouse(press)).toEqual({ handled: true })
  expect(pointers).toBe(1)
  fade.invalidate()
  expect(invalidations).toBe(1)
})

test('a faded panel keeps every ink it was drawn with, only quieter', () => {
  // A row resets between runs (a link, a syntax token), which would drop SGR 2
  // for the rest of the line if the fade were only a prefix.
  const [row] = faintLines(['\u001b[36mcyan\u001b[0m and plain'], true)
  expect(row).toBe('\u001b[2m\u001b[36mcyan\u001b[0m\u001b[2m and plain\u001b[0m')
  // Fading is zero-width: the frame's geometry does not change with focus.
  expect(visibleWidth(row ?? '')).toBe('cyan and plain'.length)
  // Without colour output the rows pass through untouched.
  expect(faintLines(['plain'], false)).toEqual(['plain'])
})

test('a prompt is a padded panel, and two prompts do not fuse into one slab', () => {
  // The panel's vertical padding is its own fill (pi's user message is a
  // `Markdown` with `paddingY: 1` on a background), so a one-line prompt is
  // three rows of surface, not one line between two page rows.
  const surface = (row: string): 'panel' | 'page' =>
    /\u001b\[48;[25];/u.test(row) ? 'panel' : 'page'
  const transcript = new Transcript(true, () => ({ cwd: '/work/hulala' }))
  transcript.setItems([
    { kind: 'user', text: 'first prompt', time: 0 },
    { kind: 'user', text: 'a queued follow-up', time: 1 },
  ])
  // A page row separates the two chips: their padding rows are the same colour
  // on both sides, so back to back they would read as one six-row block.
  expect(transcript.render(24).map(surface)).toEqual([
    'panel', 'panel', 'panel',
    'page',
    'panel', 'panel', 'panel',
  ])
})
