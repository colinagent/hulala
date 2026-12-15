import { expect, test } from 'bun:test'
import { visibleWidth } from '@earendil-works/pi-tui'
import type { TerminalQuestion } from '../../src/tui/data/remote.js'
import { QuestionOverlay, type QuestionAnswer, type QuestionResult } from '../../src/tui/view/overlays/question.js'

const strip = (lines: readonly string[]): string[] => lines.map(line => line
  .replace(/\u001b\[[0-9;]*m/gu, '')
  .replace(/\u001b_pi:[^\u0007]*\u0007/gu, ''))

/** Answers a card produced, with a dismissal recorded as `undefined`. */
function overlay(
  question: TerminalQuestion,
  options: { parkable?: boolean; deadline?: number; continued?: boolean; rows?: () => number } = {},
): { view: QuestionOverlay; answers: Array<QuestionAnswer | undefined>; results: QuestionResult[] } {
  const answers: Array<QuestionAnswer | undefined> = []
  const results: QuestionResult[] = []
  const view = new QuestionOverlay({
    question,
    color: false,
    ...options,
    onResult: (result) => {
      results.push(result)
      answers.push(result.kind === 'answer' ? result.answer : undefined)
    },
  })
  return { view, answers, results }
}

function text(view: QuestionOverlay, width = 72): string {
  return strip(view.render(width)).join('\n')
}

/** Move the cursor from the first option onto the "other" row. */
function toCustom(view: QuestionOverlay, options: number): void {
  for (let index = 0; index < options; index += 1) view.handleInput('\u000e') // Ctrl-N
}

const single: TerminalQuestion = {
  id: 'dev',
  header: 'dev offline',
  question: '[dev offline] SSH to dev (100.64.0.30) timed out',
  options: [
    { label: 'Power dev back on, then retry (Recommended)', description: 'Ping me when up' },
    { label: 'Use another online host' },
    { label: 'Supply another address/port for dev' },
  ],
}

test('a listed question ends with a typed-answer row without disturbing the options', () => {
  const { view } = overlay(single)
  const rendered = text(view)
  expect(rendered).toContain('› Power dev back on, then retry (Recommended) — Ping me when up')
  expect(rendered).toContain('  Use another online host')
  expect(rendered).toContain('  Other (type your answer)')
  expect(rendered).toContain('Enter confirms · Esc cancels')
  expect(rendered).not.toContain('▌')
})

test('Enter on the other row opens the field and submits exactly what was typed', () => {
  const { view, answers } = overlay(single)
  toCustom(view, 3)
  view.handleInput('\r')
  expect(text(view)).toContain('› Other (type your answer)▌')
  expect(text(view)).toContain('Enter confirms · Esc back to options')
  for (const character of 'switch to cn01') view.handleInput(character)
  view.handleInput('\r')
  expect(answers).toEqual([{ selected: [], custom: 'switch to cn01' }])
})

test('typing on the other row starts the answer without a separate Enter', () => {
  const { view, answers } = overlay(single)
  toCustom(view, 3)
  view.handleInput('j')
  view.handleInput('p')
  view.handleInput('0')
  view.handleInput('1')
  expect(text(view)).toContain('Other: jp01▌')
  view.handleInput('\r')
  expect(answers).toEqual([{ selected: [], custom: 'jp01' }])
})

test('Enter on an option row still answers with that label alone', () => {
  const { view, answers } = overlay(single)
  view.handleInput('\u000e') // Ctrl-N: second row
  view.handleInput('\r')
  expect(answers).toEqual([{ selected: ['Use another online host'] }])
})

test('a multi-select typed answer keeps every checked label', () => {
  const { view, answers } = overlay({ ...single, options: single.options!.slice(0, 2), multiSelect: true })
  view.handleInput(' ') // check the first row
  toCustom(view, 2)
  view.handleInput('\r')
  for (const character of 'try this first') view.handleInput(character)
  view.handleInput('\r')
  expect(answers).toEqual([{ selected: ['Power dev back on, then retry (Recommended)'], custom: 'try this first' }])
})

test('Escape while typing returns to the options and keeps the draft; a second Escape cancels', () => {
  const { view, answers } = overlay(single)
  toCustom(view, 3)
  view.handleInput('\r')
  for (const character of 'cn01') view.handleInput(character)
  view.handleInput('\u001b')
  expect(answers).toEqual([])
  const rendered = text(view)
  expect(rendered).toContain('› Other: cn01')
  expect(rendered).toContain('Esc cancels')
  view.handleInput('\u001b')
  expect(answers).toEqual([undefined])
})

test('the cursor stops on the other row instead of wrapping', () => {
  const { view, answers } = overlay(single)
  for (let index = 0; index < 8; index += 1) view.handleInput('\u000e')
  expect(text(view)).toContain('› Other (type your answer)')
  expect(text(view)).toContain('Enter types your answer · Esc cancels')
  view.handleInput('\r')
  expect(answers).toEqual([])
  expect(text(view)).toContain('Esc back to options')
})

test('Space on the other row of a multi-select list toggles nothing', () => {
  const { view, answers } = overlay({ ...single, options: single.options!.slice(0, 2), multiSelect: true })
  toCustom(view, 2)
  view.handleInput(' ')
  view.handleInput('\r')
  for (const character of 'try them all') view.handleInput(character)
  view.handleInput('\r')
  expect(answers).toEqual([{ selected: [], custom: 'try them all' }])
})

test('an empty Enter in the field answers nothing: it returns to the rows', () => {
  const { view, answers } = overlay(single)
  toCustom(view, 3)
  view.handleInput('\r')
  view.handleInput('\r')
  expect(answers).toEqual([])
  expect(text(view)).toContain('› Other (type your answer)')
})

test('key sequences and an empty line never become the answer', () => {
  const { view, answers } = overlay(single)
  toCustom(view, 3)
  view.handleInput('\r')
  view.handleInput('jp01')
  view.handleInput('\u001b[A') // Up: a key, not text
  view.handleInput('\u001b[200~cn01\u001b[201~') // bracketed paste is text
  view.handleInput('\u001b[3~') // Delete key: ignored
  view.handleInput('\u007f') // Backspace: edits
  view.handleInput('\r')
  expect(answers).toEqual([{ selected: [], custom: 'jp01cn0' }])
})

test('a question without options is still a bare field', () => {
  const question: TerminalQuestion = { id: 'host', question: 'Which host should I use?' }
  const { view, answers } = overlay(question)
  expect(text(view)).toContain('> ▌')
  expect(text(view)).toContain('Type an answer · Enter confirms · Esc cancels')
  for (const character of 'jp01') view.handleInput(character)
  view.handleInput('\r')
  expect(answers).toEqual([{ selected: [], custom: 'jp01' }])
})

test('a long CJK draft keeps the caret and its tail inside the panel', () => {
  const { view } = overlay(single)
  toCustom(view, 3)
  view.handleInput('\r')
  for (const character of '把 dev 换成 jp01，用公网地址，端口 22，密钥不变') view.handleInput(character)
  const lines = view.render(48)
  for (const line of lines) expect(visibleWidth(line) <= 48).toBe(true)
  const row = strip(lines).find(line => line.includes('Other: ')) ?? ''
  expect(row).toContain('…')
  expect(row).toContain('▌')
  expect(row.trimEnd().endsWith('▌')).toBe(true)
})

test('the draft is clamped to the panel width while the rows still move', () => {
  const { view } = overlay(single)
  toCustom(view, 3)
  view.handleInput('\r')
  for (let index = 0; index < 40; index += 1) view.handleInput('x')
  const lines = view.render(72)
  for (const line of lines) expect(visibleWidth(line) <= 72).toBe(true)
})

/** The card a `9091 怎么处理` question produced: a description per option. */
const described: TerminalQuestion = {
  id: 'port',
  header: '9091 怎么处理',
  question: '[9091 怎么处理] 既然 9091 是 DSH 面板的后端，你想怎么处理？',
  options: [
    { label: '只收窄到 127.0.0.1（推荐）', description: '停掉 tailnet 直接暴露，DSH 的 /transport 就没有了外部入口' },
    { label: '保持 0.0.0.0:9091 现状', description: '现在就能用浏览器直连看板，但 tailnet 之外也能访问' },
    { label: '照样 stop + disable', description: '按你说的杀掉；我确认 DSH 面板会 502，且眼下的远程访问会断' },
  ],
}

test('an option long enough to wrap is read in full instead of ending in an ellipsis', () => {
  const { view } = overlay(described)
  const frame = text(view)
  expect(frame).toContain('只收窄到 127.0.0.1（推荐）')
  expect(frame).toContain('/transport 就没有了外部入口')
  expect(frame).toContain('外也能访问')
  // Nothing was dropped: a clipped option is an option whose reason is gone.
  expect(frame).not.toContain('…')
  // The continuation sits under the label, not under the marker.
  const lines = strip(view.render(72))
  const start = lines.findIndex(line => line.includes('只收窄到'))
  expect(lines[start + 1]).toMatch(/^ {4}\S/u)
})

test('a card taller than the window scrolls with the keyboard instead of hiding it', () => {
  const { view } = overlay(described, { rows: () => 12 })
  const frame = text(view)
  expect(frame.split('\n').length).toBeLessThanOrEqual(12)
  expect(frame).toContain('Enter confirms · Esc cancels')
  // The rows under the cut are reachable: the window follows the cursor onto the
  // typed-answer row and says that something above it was dropped.
  toCustom(view, described.options!.length)
  const scrolled = text(view)
  expect(scrolled).toContain('› Other (type your answer)')
  expect(scrolled).toContain('…')
  expect(scrolled).toContain('Esc cancels')
  for (const line of strip(view.render(72))) expect(visibleWidth(line) <= 72).toBe(true)
})

test('a question longer than the window keeps its opening and the answer being chosen', () => {
  // A 2000-character question cannot fit, and the two halves of the card want
  // opposite ends of it: the reader needs the ask from its first sentence, the
  // keyboard needs the option under the cursor. The head is pinned; the list
  // scrolls under it; both cuts are marked.
  const endless = { ...described, question: `${'既然 9091 是 DSH 面板的后端，而且现在同时有 tailnet 和公网两个入口。'.repeat(20)}结尾的暗号。` }
  const { view } = overlay(endless, { rows: () => 24 })
  const frame = text(view)
  expect(frame.split('\n').length).toBeLessThanOrEqual(24)
  expect(frame).toContain('既然 9091 是 DSH 面板的后端')
  expect(frame).not.toContain('结尾的暗号')
  expect(frame).toContain('› 只收窄到 127.0.0.1（推荐）')
  expect(frame).toContain('…')
  // Every option stays reachable, and the question's opening does not move.
  const expectEach = [described.options![1]!.label, described.options![2]!.label, 'Other (type your answer)']
  for (const label of expectEach) {
    view.handleInput('\u000e') // Ctrl-N: one row down
    expect(text(view)).toContain(label)
    expect(text(view)).toContain('既然 9091 是 DSH 面板的后端')
  }
})

test('a window that shrinks while the card waits shrinks the card with it', () => {
  // The card's height is the dock's, so the row count is read per frame: a card
  // that kept the height it was built with would push its own keys off screen.
  let rows = 40
  const { view } = overlay(described, { rows: () => rows })
  expect(view.render(72).length).toBeGreaterThan(12)
  rows = 12
  const shrunk = view.render(72)
  expect(shrunk.length).toBeLessThanOrEqual(12)
  expect(shrunk.at(-1)).toBe('─'.repeat(72))
  expect(strip(shrunk).join('\n')).toContain('Esc cancels')
})
