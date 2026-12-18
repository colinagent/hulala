import { expect, test } from 'bun:test'
import { CURSOR_MARKER, visibleWidth } from '@earendil-works/pi-tui'
import type { TerminalSession } from '../../src/tui/data/remote.js'
import {
  railLists,
  railStepTarget,
  relativeTimeLabel,
  sameDirectory,
  SessionRail,
  sessionLabel,
  spinnerFrame,
  SPINNER_FRAMES,
  type RailState,
} from '../../src/tui/view/sessionRail.js'

const NOW = 1_800_000_000_000

const strip = (line: string): string => line.replace(/\u001b\[[0-9;]*m/gu, '')

function session(overrides: Partial<TerminalSession> & { sessionId: string }): TerminalSession {
  return {
    updatedAt: NOW - 60_000,
    running: false,
    blank: false,
    cwd: '/workspace',
    ...overrides,
  }
}

function state(overrides: Partial<RailState> = {}): RailState {
  return {
    sessions: [
      session({ sessionId: 'session-current', title: '修 TUI 会话面板', updatedAt: NOW - 3 * 60_000 }),
      session({ sessionId: 'session-idle', title: '侧栏焦点方案', updatedAt: NOW - 2 * 3_600_000 }),
    ],
    cwd: '/workspace',
    currentId: 'session-current',
    query: '',
    allExpanded: false,
    revealed: false,
    pageRows: 30,
    now: NOW,
    ...overrides,
  }
}

interface Harness {
  rail: SessionRail
  opened: string[]
  created: number
  queries: string[]
  folds: boolean[]
  reveals: boolean[]
  refreshed: number
  /** Pointer presses that asked for the keyboard. */
  focusCalls: number
}

function harness(overrides: Partial<RailState> = {}, rows = 12, color = false): Harness {
  const opened: string[] = []
  const queries: string[] = []
  const folds: boolean[] = []
  const reveals: boolean[] = []
  const result: Harness = { rail: undefined as unknown as SessionRail, opened, created: 0, queries, folds, reveals, refreshed: 0, focusCalls: 0 }
  let current = state({ pageRows: Math.max(1, rows - 3), ...overrides })
  result.rail = new SessionRail({
    state: () => current,
    rows: () => rows,
    color,
    onOpen: id => { opened.push(id) },
    onNew: () => { result.created += 1 },
    onQuery: query => { queries.push(query); current = { ...current, query } },
    onAllExpanded: (expanded) => { folds.push(expanded); current = { ...current, allExpanded: expanded } },
    onRevealed: (revealed) => { reveals.push(revealed); current = { ...current, revealed } },
    onRefresh: () => { result.refreshed += 1 },
    onFocus: () => { result.focusCalls += 1 },
  })
  return result
}


test('the Session walk follows the list: this directory, then the rest, blank rows skipped', () => {
  const sessions = [
    // A blank Session that is not open never enters the walk.
    session({ sessionId: 'session-blank', blank: true, updatedAt: NOW - 30_000 }),
    session({ sessionId: 'session-current', updatedAt: NOW - 60_000 }),
    session({ sessionId: 'session-elder', updatedAt: NOW - 120_000 }),
    // Another directory sits after this one however recent it is.
    session({ sessionId: 'session-foreign', cwd: '/notes', updatedAt: NOW }),
  ]
  const base = state({ sessions, currentId: 'session-current' })
  expect(railStepTarget(base, 1)).toBe('session-elder')
  // The `all` fold decides what is painted, not what the key can reach.
  expect(railStepTarget({ ...base, allExpanded: false }, 1)).toBe('session-elder')
  expect(railStepTarget(base, 1) === 'session-blank').toBe(false)
  // Past the last row of this directory the walk crosses into the next one.
  expect(railStepTarget({ ...base, currentId: 'session-elder' }, 1)).toBe('session-foreign')
  expect(railStepTarget({ ...base, currentId: 'session-foreign' }, -1)).toBe('session-elder')
  // The ends are stops, not wraps: the top row has no previous Session and the
  // bottom row has no next one.
  expect(railStepTarget({ ...base, currentId: 'session-current' }, -1)).toBeUndefined()
  expect(railStepTarget({ ...base, currentId: 'session-foreign' }, 1)).toBeUndefined()
})

test('a lone Session has nowhere to step, and an unlisted one starts at an end', () => {
  const only = state({ sessions: [session({ sessionId: 'session-current' })] })
  expect(railStepTarget(only, 1)).toBeUndefined()
  expect(railStepTarget(only, -1)).toBeUndefined()
  // The Host has not listed the open Session yet (a fresh window): the first
  // press lands on the head, or on the tail when it walks backwards.
  const unlisted = state({ sessions: [session({ sessionId: 'a' }), session({ sessionId: 'b' })], currentId: 'missing' })
  expect(railStepTarget(unlisted, 1)).toBe('a')
  expect(railStepTarget(unlisted, -1)).toBe('b')
})


test('the running indicator turns through the braille frames once a second tenth', () => {
  expect(spinnerFrame(0)).toBe(SPINNER_FRAMES[0])
  expect(spinnerFrame(100)).toBe(SPINNER_FRAMES[1])
  expect(spinnerFrame(1_000)).toBe(SPINNER_FRAMES[0])
})

test('relative time uses the Web client buckets', () => {
  expect(relativeTimeLabel(NOW - 10_000, NOW)).toBe('now')
  expect(relativeTimeLabel(NOW - 5 * 60_000, NOW)).toBe('5m')
  expect(relativeTimeLabel(NOW - 3 * 3_600_000, NOW)).toBe('3h')
  expect(relativeTimeLabel(NOW - 2 * 86_400_000, NOW)).toBe('2d')
  expect(relativeTimeLabel(NOW - 65 * 86_400_000, NOW)).toBe('2mo')
  expect(relativeTimeLabel(NOW - 800 * 86_400_000, NOW)).toBe('2y')
})

test('a trailing separator is the same directory', () => {
  expect(sameDirectory('/workspace/', '/workspace')).toBe(true)
  expect(sameDirectory('/workspace', '/workspace-2')).toBe(false)
  expect(sameDirectory(undefined, '/workspace')).toBe(false)
})

test('blank Sessions only appear while they are the open one', () => {
  const lists = railLists(state({
    currentId: 'session-fresh',
    sessions: [
      session({ sessionId: 'session-fresh', blank: true }),
      session({ sessionId: 'session-old-blank', blank: true }),
      session({ sessionId: 'session-filled', title: 'Old work' }),
    ],
  }))
  expect(lists.current.map(entry => entry.sessionId)).toEqual(['session-fresh', 'session-filled'])
  expect(sessionLabel(session({ sessionId: 'session-fresh', blank: true }))).toBe('new session')
  expect(sessionLabel(session({ sessionId: 'abcdefgh-1234' }))).toBe('abcd…1234')
})

test('a title outranks the blank placeholder', () => {
  // The Host titles a Session as soon as its first prompt lands, while the
  // client's own fresh row may still carry the blank flag from creation; the
  // row has to rename itself from the journal instead of staying `new session`.
  expect(sessionLabel(session({ sessionId: 'session-fresh', blank: true, title: 'Hacker and Trader X Bio' })))
    .toBe('Hacker and Trader X Bio')
})

test('the current directory heads the list and `all` holds the rest', () => {
  const sessions = [
    session({ sessionId: 'here-new', title: 'here new', updatedAt: NOW - 1_000 }),
    session({ sessionId: 'there', title: 'there', cwd: '/elsewhere' }),
    session({ sessionId: 'here-old', title: 'here old', updatedAt: NOW - 9_000 }),
  ]
  const folded = railLists(state({ sessions }))
  expect(folded.current.map(entry => entry.sessionId)).toEqual(['here-new', 'here-old'])
  expect(folded.foreign).toEqual([])

  const unfolded = railLists(state({ sessions, allExpanded: true }))
  expect(unfolded.foreign.map(entry => entry.sessionId)).toEqual(['there'])
})

test('a query searches the current directory first and stays inside it while `all` is folded', () => {
  const sessions = [
    session({ sessionId: 'here-1', title: 'rail work' }),
    session({ sessionId: 'there-1', title: 'rail elsewhere', cwd: '/elsewhere' }),
  ]
  const folded = railLists(state({ sessions, query: 'rail' }))
  expect(folded.current.map(entry => entry.sessionId)).toEqual(['here-1'])
  expect(folded.foreign).toEqual([])

  const unfolded = railLists(state({ sessions, query: 'rail', allExpanded: true }))
  expect(unfolded.current.map(entry => entry.sessionId)).toEqual(['here-1'])
  expect(unfolded.foreign.map(entry => entry.sessionId)).toEqual(['there-1'])
})

test('the rail paints the path, the filter box, the rows and the folded `all`', () => {
  const test = harness()
  const lines = test.rail.render(20).map(strip)
  expect(lines).toHaveLength(12)
  expect(lines[0]).toBe('/workspace'.padEnd(20))
  expect(lines[1]).toBe('> search'.padEnd(20))
  expect(lines[2]?.trimEnd()).toBe('+ new session')
  expect(lines[3]).toStartWith('  修 TUI 会话面板')
  expect(lines[3]?.trimEnd()).toEndWith('3m')
  expect(lines[4]?.trimEnd()).toEndWith('2h')
  expect(lines[11]).toBe('▸ all'.padEnd(20))
  for (const line of lines) expect(visibleWidth(line)).toBe(20)
})

test('a Git branch sits under `all` at the bottom, and no row appears outside Git', () => {
  const repo = harness({ branch: 'feature/session-rail' }, 8)
  const lines = repo.rail.render(20).map(strip)
  expect(lines).toHaveLength(8)
  expect(lines[6]).toBe('▸ all'.padEnd(20))
  expect(lines[7]).toBe('⎇ feature/session-r…'.padEnd(20))
  // `all` remains the last cursor stop even with the row below it.
  repo.rail.focused = true
  repo.rail.startEditing('session-idle')
  repo.rail.handleInput('\u001b[B')
  const cursor = repo.rail.render(20)
  expect(cursor[6]).toContain(CURSOR_MARKER)
  // The branch row never takes the keyboard cursor.
  expect(cursor[7]).not.toContain(CURSOR_MARKER)
  expect(strip(cursor[7] ?? '')).toBe('⎇ feature/session-r…'.padEnd(20))

  const plain = harness({}, 8)
  const outside = plain.rail.render(20).map(strip)
  expect(outside).toHaveLength(8)
  expect(outside[7]).toBe('▸ all'.padEnd(20))
  for (const line of [...lines, ...outside]) expect(visibleWidth(line)).toBe(20)
})

test('a running Session shows its spinner in the marker column', () => {
  const test = harness({
    sessions: [session({ sessionId: 'session-current', title: 'running now', running: true })],
  })
  const lines = test.rail.render(20).map(strip)
  expect(lines[3]?.startsWith('⠋')).toBe(true)
})

test('a pending interaction outranks the spinner in the marker column', () => {
  const test = harness({
    sessions: [session({ sessionId: 'session-idle', title: 'waiting', running: true })],
    pendingInteractions: new Set(['session-idle']),
  })
  const lines = test.rail.render(20).map(strip)
  expect(lines[3]?.startsWith('!')).toBe(true)
})

test('a pending interaction raises the page watermark like a running Session', () => {
  const sessions = Array.from({ length: 45 }, (_, index) => session({
    sessionId: `session-${index}`,
    title: `title ${index}`,
    updatedAt: NOW - index * 1_000,
  }))
  const lists = railLists(state({
    sessions,
    currentId: 'session-0',
    pendingInteractions: new Set(['session-34']),
  }))
  expect(lists.current).toHaveLength(35)
  expect(lists.current.at(-1)?.sessionId).toBe('session-34')
})

test('the open Session is marked by its title colour, never by a glyph', () => {
  const rail = new SessionRail({
    state: () => state(),
    rows: () => 12,
    color: true,
    onOpen: () => undefined,
    onNew: () => undefined,
    onQuery: () => undefined,
    onAllExpanded: () => undefined,
    onRevealed: () => undefined,
    onRefresh: () => undefined,
  })
  const lines = rail.render(20)
  const current = lines[3] ?? ''
  const other = lines[4] ?? ''
  expect(strip(current).startsWith('  修 TUI 会话面板')).toBe(true)
  expect(current).not.toContain('▸')
  // The title carries a foreground colour; a plain row only dims its time.
  expect(current.slice(0, current.indexOf('修 TUI'))).toMatch(/\u001b\[38;[25];/)
  expect(other).not.toMatch(/\u001b\[38;[25];/)
})

test('Ctrl-N, Ctrl-P and Vim j/k move the cursor like the arrows', () => {
  const test = harness()
  test.rail.selectCurrent('session-current')
  test.rail.handleInput('\u000e') // Ctrl-N
  test.rail.handleInput('\r')
  expect(test.opened).toEqual(['session-idle'])
  test.rail.startEditing('session-idle')
  test.rail.handleInput('k')
  test.rail.handleInput('\r')
  expect(test.opened).toEqual(['session-idle', 'session-current'])
  test.rail.startEditing('session-current')
  test.rail.handleInput('j')
  test.rail.handleInput('\r')
  expect(test.opened).toEqual(['session-idle', 'session-current', 'session-idle'])
  test.rail.startEditing('session-idle')
  test.rail.handleInput('\u0010') // Ctrl-P
  test.rail.handleInput('\r')
  expect(test.opened.at(-1)).toBe('session-current')
})

test('Enter opens the cursor row, `n` creates, `r` refreshes', () => {
  const test = harness()
  test.rail.selectCurrent('session-idle')
  test.rail.handleInput('\r')
  expect(test.opened).toEqual(['session-idle'])
  test.rail.handleInput('n')
  expect(test.created).toBe(1)
  test.rail.handleInput('r')
  expect(test.refreshed).toBe(1)
  expect(test.folds).toEqual([])
})

test('the `all` row is the last cursor stop and Enter folds it', () => {
  const test = harness()
  test.rail.selectCurrent('session-current')
  test.rail.handleInput('\r')
  expect(test.opened).toEqual(['session-current'])
  test.rail.handleInput('\u001b[B') // down twice: idle Session, then `all`
  test.rail.handleInput('\u001b[B')
  test.rail.handleInput('\r')
  expect(test.folds).toEqual([true])
  test.rail.handleInput('\u001b[D') // left folds again
  expect(test.folds).toEqual([true, false])
})

test('the filter box takes typing, filters, and clears on Escape', () => {
  const test = harness()
  test.rail.handleInput('/')
  expect(test.rail.filterFocused).toBe(true)
  test.rail.handleInput('r')
  test.rail.handleInput('a')
  test.rail.handleInput('i')
  expect(test.queries).toEqual(['r', 'ra', 'rai'])
  // Enter opens the first matching row, never the `+ new session` action.
  test.rail.handleInput('\r')
  expect(test.created).toBe(0)
  expect(test.opened).toEqual([])
  test.rail.handleInput('\u007f') // backspace
  expect(test.queries.at(-1)).toBe('ra')
  test.rail.handleInput('\u001b')
  expect(test.queries.at(-1)).toBe('')
  expect(test.rail.filterFocused).toBe(false)
})

test('a long list scrolls so the cursor stays inside the window', () => {
  const sessions = Array.from({ length: 12 }, (_, index) => session({
    sessionId: `session-${index}`,
    title: `title ${index}`,
    updatedAt: NOW - index * 1_000,
  }))
  // Keep the page larger than the list here: this test is about the window.
  const test = harness({ sessions, currentId: 'session-0', pageRows: 30 }, 8)
  test.rail.selectCurrent('session-0')
  // 8 rows: path, filter, five list rows, `all`.
  const first = test.rail.render(20).map(strip)
  expect(first[1]).toBe('> search'.padEnd(20))
  expect(first[2]?.trimEnd()).toBe('+ new session')
  expect(first[3]?.startsWith('  title 0')).toBe(true)
  for (let press = 0; press < 5; press += 1) test.rail.handleInput('\u001b[B')
  const scrolled = test.rail.render(20).map(strip)
  expect(scrolled[7]).toBe('▸ all'.padEnd(20))
  expect(scrolled.slice(3, 7).some(line => line.includes('title 5'))).toBe(true)
  expect(scrolled.slice(3, 7).some(line => line.startsWith('+ new session'))).toBe(false)
})

test('entering the rail puts the cursor on the open Session', () => {
  const test = harness()
  test.rail.handleInput('\u001b[B')
  test.rail.startEditing('session-idle')
  test.rail.handleInput('\r')
  expect(test.opened).toEqual(['session-idle'])
})

test('the current directory shows one page of 30 with a More row', () => {
  const sessions = Array.from({ length: 45 }, (_, index) => session({
    sessionId: `session-${index}`,
    title: `title ${index}`,
    updatedAt: NOW - index * 1_000,
  }))
  const lists = railLists(state({ sessions, currentId: 'session-0' }))
  expect(lists.current).toHaveLength(30)
  expect(lists.hidden).toBe(15)
  expect(lists.total).toBe(45)

  const test = harness({ sessions, currentId: 'session-0' }, 40)
  const lines = test.rail.render(24).map(strip)
  expect(lines.some(line => line.includes('↓ More · 15'))).toBe(true)
  expect(lines.some(line => line.includes('title 44'))).toBe(false)
})

test('a running or open Session pulls the page out far enough to stay visible', () => {
  const sessions = Array.from({ length: 45 }, (_, index) => session({
    sessionId: `session-${index}`,
    title: `title ${index}`,
    updatedAt: NOW - index * 1_000,
    running: index === 34,
  }))
  const running = railLists(state({ sessions, currentId: 'session-0' }))
  expect(running.current).toHaveLength(35)
  expect(running.current.at(-1)?.sessionId).toBe('session-34')

  const currentLast = railLists(state({
    sessions: sessions.map(entry => ({ ...entry, running: false })),
    currentId: 'session-44',
  }))
  expect(currentLast.current).toHaveLength(45)
  expect(currentLast.hidden).toBe(0)
})

test('the automatic raise stops at 50 and More reveals the rest', () => {
  const sessions = Array.from({ length: 80 }, (_, index) => session({
    sessionId: `session-${index}`,
    title: `title ${index}`,
    updatedAt: NOW - index * 1_000,
    running: index === 70,
  }))
  const capped = railLists(state({ sessions, currentId: 'session-0' }))
  expect(capped.current).toHaveLength(50)
  expect(capped.hidden).toBe(30)

  const revealed = railLists(state({ sessions, currentId: 'session-0', revealed: true }))
  expect(revealed.current).toHaveLength(80)
  expect(revealed.hidden).toBe(0)
})

test('a query shows every match instead of a page', () => {
  const sessions = Array.from({ length: 45 }, (_, index) => session({
    sessionId: `session-${index}`,
    title: `rail ${index}`,
    updatedAt: NOW - index * 1_000,
  }))
  const lists = railLists(state({ sessions, currentId: 'session-0', query: 'rail' }))
  expect(lists.current).toHaveLength(45)
  expect(lists.hidden).toBe(0)
})

test('Enter on the More row reveals the section, and Less folds it back', () => {
  const sessions = Array.from({ length: 45 }, (_, index) => session({
    sessionId: `session-${index}`,
    title: `title ${index}`,
    updatedAt: NOW - index * 1_000,
  }))
  const test = harness({ sessions, currentId: 'session-0' }, 40)
  // Cursor on `session-0`; 30 rows down is the More row at the end of the page.
  test.rail.selectCurrent('session-0')
  for (let step = 0; step < 30; step += 1) test.rail.handleInput('j')
  test.rail.handleInput('\r')
  expect(test.reveals).toEqual([true])
  const lines = test.rail.render(24).map(strip)
  expect(lines.some(line => line.includes('↑ Less'))).toBe(true)
  test.rail.handleInput('\r')
  expect(test.reveals).toEqual([true, false])
})

test('the More row is the row after the page, inside the scroll', () => {
  const sessions = Array.from({ length: 45 }, (_, index) => session({
    sessionId: `session-${index}`,
    title: `title ${index}`,
    updatedAt: NOW - index * 1_000,
  }))
  const test = harness({ sessions, currentId: 'session-0' }, 10)
  test.rail.selectCurrent('session-0')
  // 10 rows: path, filter, seven list rows and the `all` row. A short window
  // shows fewer Sessions (six fit below `+ new session`), so More follows row 6
  // and is one line below the fold until the cursor walks down to it.
  const start = test.rail.render(24).map(strip)
  expect(start).toHaveLength(10)
  expect(start[8]?.trimEnd()).not.toContain('More')
  expect(start[9]?.trimEnd()).toBe('▸ all')
  for (let step = 0; step < 7; step += 1) test.rail.handleInput('j')
  const scrolled = test.rail.render(24).map(strip)
  expect(scrolled[8]?.trimEnd()).toBe('↓ More · 38')
  expect(scrolled[9]?.trimEnd()).toBe('▸ all')
  // Enter right there reveals the rest; the row becomes Less in the same slot.
  test.rail.handleInput('\r')
  const revealed = test.rail.render(24).map(strip)
  expect(revealed[8]?.trimEnd()).toBe('↑ Less')
})

test('a focused rail puts the keyboard cursor on its cursor row', () => {
  const test = harness()
  test.rail.focused = true
  test.rail.startEditing('session-current')
  const lines = test.rail.render(24)
  // Row 0 is the directory, row 1 the filter, row 2 the `+ new session` action,
  // so the first Session is row 3. The cursor cell is the marker pair pi-tui
  // turns into the terminal cursor, the same one the editor column shows.
  expect(lines[3]).toContain(CURSOR_MARKER)
  expect(lines[3]?.startsWith(`${CURSOR_MARKER}\u001b_pi:fc\u0007`)).toBe(true)
  // Exactly one cursor: a second marker would move it back up the frame.
  expect(lines.filter(line => line.includes(CURSOR_MARKER))).toHaveLength(1)

  test.rail.handleInput('j')
  const moved = test.rail.render(24)
  expect(moved[3]).not.toContain(CURSOR_MARKER)
  expect(moved[4]).toContain(CURSOR_MARKER)
})

test('the filter box takes the cursor while a query is being typed', () => {
  const test = harness()
  test.rail.focused = true
  test.rail.handleInput('/')
  test.rail.handleInput('p')
  const lines = test.rail.render(24)
  // The caret leaves the list for the query, at the end of what was typed.
  expect(lines[1]).toContain(CURSOR_MARKER)
  expect(lines.slice(2).every(line => !line.includes(CURSOR_MARKER))).toBe(true)
  expect(strip(lines[1] ?? '')).toStartWith('> p')
})

test('the cursor block is neutral, never painted in the selection ink', () => {
  const test = harness({}, 12, true)
  test.rail.focused = true
  test.rail.startEditing('session-current')
  const row = test.rail.render(24)[3] ?? ''
  // The cursor is an inverted cell, so the SGR open around it decides the
  // block's colour. It opens on the default pen, then the accent starts: that is
  // what makes it the same neutral block as the composer's.
  expect(row.startsWith(`${CURSOR_MARKER}\u001b_pi:fc\u0007`)).toBe(true)
  expect(row.indexOf('\u001b[36m')).toBeGreaterThan(row.indexOf(CURSOR_MARKER))
})

test('an unfocused rail shows the selection ink but no cursor', () => {
  const test = harness()
  test.rail.focused = false
  const lines = test.rail.render(24)
  expect(lines.join('')).not.toContain(CURSOR_MARKER)
})

test('a press takes the keyboard; the wheel and bare motion do not', () => {
  const test = harness()
  const base = { type: 'press', button: 'left', x: 3, y: 4, screenX: 3, screenY: 4, width: 24, height: 12, shift: false, alt: false, ctrl: false } as const
  expect(test.rail.handleMouse(base)).toEqual({ handled: true })
  expect(test.focusCalls).toBe(1)
  test.rail.handleMouse({ ...base, type: 'release' })
  test.rail.handleMouse({ ...base, type: 'click', clickCount: 1 })
  test.rail.handleMouse({ ...base, type: 'move' })
  test.rail.handleMouse({ ...base, type: 'wheel', button: 'none', wheelDelta: -3 })
  expect(test.focusCalls).toBe(1)
})

test('a rail beside the focused column is faded, a focused one is not', () => {
  const test = harness({}, 12, true)
  const faint = '\u001b[2m'
  const faded = test.rail.render(24)
  test.rail.focused = true
  const lit = test.rail.render(24)
  // Row 4 is an unselected Session: nothing in its own ink starts dim, so the
  // attribute there is the panel's, not the row's.
  expect(faded[4]).toStartWith(faint)
  expect(lit[4]).not.toStartWith(faint)
  // The fade does not change a single cell of the list (the focused rail's
  // cursor marker is a zero-width APC, not a cell).
  const cells = (rows: string[]): string[] => rows.map(row => strip(row).replace(/\u001b_pi:[^\u0007]*\u0007/gu, ''))
  expect(cells(faded)).toEqual(cells(lit))
})
