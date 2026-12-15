/**
 * User-question card: single select, multi select, free text, and the typed
 * "other" row that keeps an option list from being a closed menu.
 *
 * The card is drawn in the composer's dock (`overlays.present()`) on a frame
 * that has one, and floats above the frame only when the composer is off screen.
 * Either way it is a reading surface: every option wraps under its own label
 * instead of being clipped at the border, and a card taller than the window
 * scrolls with the cursor rather than losing the row it is on.
 *
 * The Harness answer is `{ selected, custom? }`, so a listed question can still
 * take a sentence the caller did not offer: every list ends with an "other"
 * row, `Enter` there opens the same field an optionless question shows, and
 * printable keys typed on that row open it too. A single-select typed answer
 * replaces the highlighted option; a multi-select one rides along with every
 * checked label, which is what the Harness web composer submits as well.
 *
 * `Esc` while typing goes back to the list instead of dropping the card, so the
 * draft survives a second look at the choices. What a second `Esc` means
 * depends on the request: a *timed* call is parked (the Host keeps the question
 * answerable and its countdown keeps running), while a blocking one is
 * cancelled, because nothing would ever bring a parked blocking question back.
 * Nothing typed is ever submitted empty, so a stray `Enter` cannot answer for
 * the user.
 *
 * Two caller-declared intents change presentation only. `approval` — a
 * Computer-Use agent asking through `user-questions/request` — is drawn as a
 * permission card: the subject on its own line, the caller's localized question
 * as the heading, and the action labels the caller named. `plan-review` keeps
 * the generic list. The answer encoding is identical either way.
 *
 * `Alt-D` hands the request to the next answerer on DSH's waterfall (another
 * client, or the bot channel mounted to this Session). A plain `d` cannot carry
 * that meaning: every printable key on this card belongs to the user's answer.
 *
 * @module hulala-cli/tui/view/overlays/question
 */
import type { Component } from '@earendil-works/pi-tui'
import { matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui'
import type { TerminalDisplayText, TerminalQuestion, TerminalQuestionOption } from '../../data/remote.js'
import { activeLanguage, t } from '../../i18n/index.js'
import { listMove } from '../../keys.js'
import { buildStyles } from '../theme.js'
import { panel } from './panel.js'
import type { ImePolicy } from '../../pane/focus.js'

export interface QuestionAnswer {
  selected: string[]
  custom?: string
}

/** How one question card ended. */
export type QuestionResult =
  /** The user answered; `answer` is the Harness's structured shape. */
  | { kind: 'answer'; answer: QuestionAnswer }
  /** The user dismissed a blocking card, or the request aborted under it. */
  | { kind: 'cancel' }
  /** The timed window closed: the Host keeps the call answerable. */
  | { kind: 'timeout' }
  /** The user put the card away; it is still pending and can be reopened. */
  | { kind: 'park' }
  /** The user handed the request to the next answerer on the waterfall. */
  | { kind: 'delegate' }

export interface QuestionOverlayOptions {
  question: TerminalQuestion
  color: boolean
  /** Wall-clock deadline of a timed call; the card shows what is left of it. */
  deadline?: number
  /** Whether `Esc` may park this card instead of cancelling it. */
  parkable?: boolean
  /** A card reopened after its foreground window closed (`continued`). */
  continued?: boolean
  /**
   * Terminal rows, read when the card renders. The card stands in the composer's
   * dock, so it cannot spend more than the window has: without a ceiling a long
   * question and its options push the keys off the bottom of the frame. A getter
   * rather than a count, because a window resized while the card waits has to
   * change the answer.
   */
  rows?: () => number
  onResult(result: QuestionResult): void
}

/**
 * Text carried by one input event, or `''` when the event is a key.
 *
 * Mouse reports, arrows and other keys arrive as escape sequences, and a
 * bracketed paste arrives wrapped; only the paste's body is text. An empty
 * result leaves the draft untouched so a key gesture never types itself.
 * @param data - one raw input event.
 * @returns the event's text, or `''` when it carries none.
 */
function printable(data: string): string {
  const pasted = /^\u001b\[200~([\s\S]*)\u001b\[201~$/u.exec(data)
  if (pasted !== null) return (pasted[1] ?? '').replace(/[\r\n\t]/gu, '')
  if (data.startsWith('\u001b')) return ''
  return data.replace(/[\u0000-\u001f\u007f]/gu, '')
}

/**
 * Clip to `width` from the left.
 *
 * The typed answer and every list row share one line, and the caret sits at the
 * end of that line: when the draft outgrows the panel, trimming its head keeps
 * both the cursor and the words just typed on screen.
 * @param text - one rendered line.
 * @param width - cells available.
 * @returns the tail of the line, prefixed with `…` when anything was dropped.
 */
function tailToWidth(text: string, width: number): string {
  if (visibleWidth(text) <= width) return text
  let tail = ''
  for (const character of [...text].reverse()) {
    if (visibleWidth(`${character}${tail}`) > width - 1) break
    tail = `${character}${tail}`
  }
  return `…${tail}`
}

/**
 * One list row as the rows it wraps to, indented under its own label.
 *
 * An option is a sentence the caller wrote — `只收窄到 127.0.0.1（推荐）— 停掉
 * tailnet 直接暴露，DSH 的 /transport 就没有了外部入口` — and clipping it at the
 * border hides the very reason the user is choosing between two answers.
 * Continuation rows keep the marker column empty so a marker still names a
 * whole option rather than its first line.
 * @param line - the row's text, style codes included.
 * @param width - cells available between the panel's borders and padding.
 * @returns the row's rows, the first flush and the rest indented by two cells.
 */
function hangRows(line: string, width: number): string[] {
  const indent = '  '
  const room = Math.max(1, width - visibleWidth(indent))
  return wrapTextWithAnsi(line, room).map((row, index) => (index === 0 ? row : `${indent}${row}`))
}

/** One body row and what it belongs to: an option index, or `TEXT` for prose. */
interface BodyRow {
  readonly line: string
  readonly owner: number
}

/** Owner of the rows that are the question rather than one of its answers. */
const TEXT = -1

/** One option's rows: the smallest unit the list window grows by. */
interface Block {
  readonly owner: number
  readonly start: number
  end: number
}

/**
 * The list's rows grouped by the option they belong to.
 *
 * An option wraps over several rows, and half of one is not a choice the reader
 * can make: `…DSH 的 /transport 就没有了外部方向` under a marker that belongs to
 * another answer reads as a third answer. The window therefore moves by whole
 * options.
 * @param rows - the list's rows, tagged with their option index.
 * @returns the blocks, in list order.
 */
function blocksOf(rows: readonly BodyRow[]): Block[] {
  const blocks: Block[] = []
  for (const [index, row] of rows.entries()) {
    const last = blocks.at(-1)
    if (last !== undefined && last.owner === row.owner) last.end = index + 1
    else blocks.push({ owner: row.owner, start: index, end: index + 1 })
  }
  return blocks
}

/**
 * The rows of one option list a card can show, keeping the row the keyboard is on.
 *
 * The cursor is never optional: a card that hides the option it would answer with
 * is a card that cannot be answered. So the window starts on the cursor's option
 * and grows both ways — a whole option at a time — until the budget is gone, and
 * a `…` says where content was dropped.
 * @param rows - one row per wrapped line, tagged with the option it belongs to.
 * @param cursor - the option index holding the keyboard.
 * @param budget - body rows the window may print, `…` rows included.
 * @param above - the question above was already cut, so its own `…` speaks for
 *   whatever this window drops at its top.
 * @returns the visible rows, top to bottom.
 */
function windowOfList(
  rows: readonly BodyRow[],
  cursor: number,
  budget: number,
  above: boolean,
): string[] {
  if (budget <= 0) return []
  if (rows.length <= budget) return rows.map(row => row.line)
  const blocks = blocksOf(rows)
  const found = blocks.findIndex(block => block.owner === cursor)
  let first = found === -1 ? 0 : found
  let last = first
  const printed = (from: number, to: number): number =>
    blocks[to]!.end - blocks[from]!.start
    + (from > 0 && !above ? 1 : 0)
    + (to < blocks.length - 1 ? 1 : 0)
  // One option longer than the whole budget is the only block that is ever cut:
  // its opening rows are what name it, so they are what survives.
  if (printed(first, last) > budget) {
    const from = blocks[first]!.start
    return [...rows.slice(from, Math.min(from + budget - 1, rows.length)).map(row => row.line), '…']
  }
  for (let grew = true; grew;) {
    grew = false
    if (first > 0 && printed(first - 1, last) <= budget) {
      first -= 1
      grew = true
    }
    if (last < blocks.length - 1 && printed(first, last + 1) <= budget) {
      last += 1
      grew = true
    }
  }
  const from = blocks[first]!.start
  const to = blocks[last]!.end
  return [
    ...(from > 0 && !above ? ['…'] : []),
    ...rows.slice(from, to).map(row => row.line),
    ...(to < rows.length ? ['…'] : []),
  ]
}

/** Share of the body the answers keep when the question wants all of it. */
const LIST_SHARE = 0.4

/**
 * Rows the option list keeps however long the question is.
 *
 * A card is answered, not read: a question long enough to fill the window would
 * otherwise leave one option visible at a time, and the reader cannot compare
 * answers they cannot see. Two fifths holds the four answers a question usually
 * offers, with their descriptions, on a window of ordinary height; the floor
 * covers the smallest card this client draws.
 * @param budget - body rows the card may print.
 * @returns the rows the list may claim.
 */
function listFloor(budget: number): number {
  return Math.max(3, Math.round(budget * LIST_SHARE))
}

/**
 * The body rows a card can show when they do not all fit.
 *
 * Two things are competing for one fixed height, and they are not equal: the
 * question has to be read from its **beginning** — its first sentence is the ask,
 * the tail is elaboration — while the option list has to keep the row the keyboard
 * is on and enough of its neighbours to choose between. So the question's opening
 * rows are pinned at the top (with a `…` when they too are cut) and the list below
 * them scrolls with the cursor. The floor is what stops a 2000-character question
 * from consuming the answers it is asking about.
 * @param head - the question's rows, top to bottom.
 * @param list - the option and typed-answer rows, tagged with their option index.
 * @param cursor - the option index holding the keyboard.
 * @param budget - body rows the card may print.
 * @returns the visible rows, top to bottom.
 */
function windowOf(head: readonly BodyRow[], list: readonly BodyRow[], cursor: number, budget: number): string[] {
  if (head.length + list.length <= budget) return [...head, ...list].map(row => row.line)
  const headRoom = Math.min(head.length, Math.max(0, budget - listFloor(budget)))
  const cut = head.length > headRoom
  const headLines = headRoom === 0
    ? []
    : cut
      ? [...head.slice(0, headRoom - 1).map(row => row.line), '…']
      : head.slice(0, headRoom).map(row => row.line)
  // The list's own top `…` is spent only when nothing above it already said the
  // content was cut; two of them in a row would read as two separate gaps.
  return [...headLines, ...windowOfList(list, cursor, budget - headRoom, headLines.at(-1) === '…')]
}

/**
 * One caller-authored sentence in the terminal's language.
 *
 * A caller supplies `en` plus whatever locales it knows; the terminal picks its
 * own and falls back to English rather than showing a locale key.
 * @param text - the caller's localized text, if it wrote one.
 * @returns the sentence to render, or `undefined` when there is none.
 */
function displayText(text: TerminalDisplayText | undefined): string | undefined {
  if (text === undefined) return undefined
  const preferred = activeLanguage() === 'zh-CN' ? text.zh : text.en
  return preferred ?? text.en
}

export class QuestionOverlay implements Component {
  /** Keys here are the user's own writing, answers included: their source stays. */
  imePolicy: ImePolicy = 'text'
  private readonly options: QuestionOverlayOptions
  private cursor = 0
  private readonly toggled = new Set<number>()
  private text = ''
  private editing = false

  constructor(options: QuestionOverlayOptions) {
    this.options = options
  }

  invalidate(): void {}

  /** Whether this card is the approval-intent presentation. */
  private get approval(): boolean {
    return this.options.question.intent?.kind === 'approval'
  }

  /** Seconds left on a timed card, or `undefined` when it is not timed. */
  private secondsLeft(): number | undefined {
    const deadline = this.options.deadline
    if (deadline === undefined) return undefined
    return Math.max(0, Math.ceil((deadline - Date.now()) / 1_000))
  }

  /**
   * The "other" row, under the options it complements.
   *
   * The marker follows the list's own vocabulary: a single-select list marks the
   * row the keyboard is on with its cursor arrow, while a multi-select list owns
   * that column with a pencil, because its toggles describe choices and this row
   * is not one. An answer typed here never joins a single-select selection; it
   * replaces it. An approval card has fixed actions and no free-text answer, so
   * it has no such row at all.
   */
  private renderCustomRow(inner: number): string {
    const s = buildStyles(this.options.color)
    const question = this.options.question
    const current = this.cursor === (question.options?.length ?? 0)
    const marker = question.multiSelect === true ? '✎' : current ? '›' : ' '
    const caret = this.editing ? '▌' : ''
    const draft = this.text.replace(/[\r\n\t]/gu, ' ')
    // The label stays put and only the draft is trimmed from the left, so a long
    // answer never scrolls away the row that says what it is.
    const lead = `${marker} ${draft === '' ? t('question.custom') : t('question.otherPrefix')}`
    const room = Math.max(1, inner - visibleWidth(`${lead}${caret}`))
    const line = draft === ''
      ? truncateToWidth(`${lead}${caret}`, inner)
      : `${lead}${tailToWidth(draft, room)}${caret}`
    return current ? s.accent(line) : line
  }

  /** The marker one option carries on an approval card, by what it decides. */
  private approvalMark(label: string): string {
    const intent = this.options.question.intent
    if (intent === undefined) return ' '
    if (intent.approve === label) return '✓'
    if (intent.reject === label) return '✕'
    if (intent.always === label) return '∞'
    return ' '
  }

  render(width: number): string[] {
    const s = buildStyles(this.options.color)
    const question = this.options.question
    const panelWidth = width
    // The panel spends four cells on its borders and padding, and never less than
    // two; a row built to that width is a row `panel` will not have to re-wrap.
    const inner = Math.max(2, panelWidth - 4)
    const body: BodyRow[] = []
    /**
     * Append a sentence as the rows it takes.
     *
     * Prose is wrapped here rather than left to `panel`, because the height the
     * card may spend is decided from the rows it will print: a 2000-character
     * question counts as thirty rows only if it has become thirty rows first.
     */
    const add = (line: string, owner = TEXT): void => {
      const rows = wrapTextWithAnsi(line, inner)
      if (rows.length === 0) body.push({ line: '', owner })
      else for (const row of rows) body.push({ line: row, owner })
    }

    if (this.approval) {
      // The subject is who or what asks: a URL icon is caller metadata the
      // terminal cannot fetch, so the name carries the recognition on its own.
      const subject = question.intent?.subject
      if (subject !== undefined) add(s.accent(subject.name))
      const heading = displayText(question.intent?.display?.question) ?? question.question
      add(heading)
      const detail = displayText(question.intent?.display?.detail) ?? question.detail
      if (detail !== undefined && detail !== '') add(s.dim(detail))
    } else {
      // The heading and its detail are sentences, so they wrap; a clipped
      // question is a question the reader answers without reading.
      const heading = question.header === undefined ? '' : `[${question.header}] `
      add(`${heading}${question.question}`)
      if (question.detail !== undefined && question.detail !== '') {
        add(s.dim(question.detail))
      }
    }
    add('')

    const options = question.options ?? []
    if (options.length > 0) {
      // A CUA approval ships display translations for its approve label while
      // the wire choice stays English. Show the terminal's language, but keep
      // `option.label` as the selected value the Host compares by identity.
      const approveLabel = displayText(question.intent?.display?.approve)
      options.forEach((option, index) => {
        const isCurrent = index === this.cursor
        const marker = this.approval
          ? this.approvalMark(option.label)
          : question.multiSelect === true
            ? (this.toggled.has(index) ? '●' : '○')
            : isCurrent ? '›' : ' '
        const shown = this.approval && option.label === question.intent?.approve && approveLabel !== undefined
          ? approveLabel
          : option.label
        const label = `${marker} ${shown}${option.description === undefined ? '' : ` — ${option.description}`}`
        for (const line of hangRows(isCurrent ? s.accent(label) : label, inner)) body.push({ line, owner: index })
      })
      if (!this.approval) body.push({ line: this.renderCustomRow(inner), owner: options.length })
    } else {
      body.push({ line: s.accent(tailToWidth(`> ${this.text}▌`, inner)), owner: this.cursor })
    }

    const onCustom = this.cursor === options.length
    const base = options.length === 0
      ? t('question.footer.type')
      : this.editing
        ? t('question.footer.confirm')
        : this.options.deadline !== undefined
          ? t('question.footer.timed')
          : this.approval
            ? t('question.footer.single')
            : onCustom
              ? t('question.footer.custom')
              : question.multiSelect === true
                ? t('question.footer.multi')
                : t('question.footer.single')
    // A timed card says what is left of its window before it says what the keys
    // do: the countdown is the one reading that changes while it waits.
    const left = this.secondsLeft()
    const footer = [s.dim(left === undefined ? base : `${t('question.countdown', { n: left })} · ${base}`)]

    const title = this.approval
      ? t('question.approvalTitle')
      : this.options.continued === true
        ? t('question.continuedTitle')
        : question.header ?? t('question.title')
    // The card stands in the composer's dock, so its height is the frame's: two
    // borders, the keys and one row of conversation are what it may not spend,
    // and the rest is the body's budget. `panel` still caps the body, because the
    // one thing a card must never do is push its own keys off screen.
    const rows = this.options.rows?.()
    const budget = rows === undefined ? undefined : Math.max(3, rows - 6)
    // Prose and answers are windowed by different rules: the question from its
    // beginning, the list around the cursor (see `windowOf`).
    const split = body.findIndex(row => row.owner !== TEXT)
    const head = split === -1 ? body : body.slice(0, split)
    const list = split === -1 ? [] : body.slice(split)
    const lines = budget === undefined
      ? body.map(row => row.line)
      : windowOf(head, list, this.cursor, budget)
    return panel(panelWidth, title, lines, footer, {
      color: this.options.color,
      ...(budget === undefined ? {} : { maxBodyRows: budget }),
    })
  }

  /** Checked labels for a multi-select question, otherwise none. */
  private checked(options: readonly TerminalQuestionOption[]): string[] {
    return this.options.question.multiSelect === true
      ? options.filter((_option, index) => this.toggled.has(index)).map(option => option.label)
      : []
  }

  private submit(options: readonly TerminalQuestionOption[], custom: string): void {
    if (custom !== '') {
      // The typed answer replaces a single-select highlight and rides along with
      // every checked label of a multi-select question, as the Harness web
      // composer does.
      this.options.onResult({ kind: 'answer', answer: { selected: this.checked(options), custom } })
      return
    }
    const selected = this.options.question.multiSelect === true
      ? this.checked(options)
      : [options[this.cursor]?.label ?? '']
    this.options.onResult({ kind: 'answer', answer: { selected } })
  }

  /** Field input, shared by an optionless question and the "other" row. */
  private edit(data: string, options: readonly TerminalQuestionOption[]): void {
    if (matchesKey(data, 'backspace')) {
      this.text = this.text.slice(0, -1)
      return
    }
    if (matchesKey(data, 'ctrl+u')) {
      this.text = ''
      return
    }
    if (matchesKey(data, 'ctrl+w')) {
      this.text = this.text.replace(/\s*\S+$/u, '')
      return
    }
    if (matchesKey(data, 'enter')) {
      const custom = this.text.trim()
      if (custom === '') {
        // An optionless question has nothing to fall back on and keeps waiting;
        // a listed one returns to its rows so the empty field is not a dead end.
        if (options.length > 0) this.editing = false
        return
      }
      this.submit(options, custom)
      return
    }
    this.text += printable(data)
  }

  handleInput(data: string): void {
    const question = this.options.question
    const options = question.options ?? []
    const onCustom = this.cursor === options.length

    if (matchesKey(data, 'ctrl+c')) {
      this.options.onResult({ kind: 'cancel' })
      return
    }
    if (matchesKey(data, 'alt+d')) {
      this.options.onResult({ kind: 'delegate' })
      return
    }
    if (matchesKey(data, 'escape')) {
      if (this.editing) {
        this.editing = false
        return
      }
      this.options.onResult(this.options.parkable === true ? { kind: 'park' } : { kind: 'cancel' })
      return
    }

    if (options.length === 0 || this.editing) {
      this.edit(data, options)
      return
    }

    if (listMove(data, 'up')) {
      this.cursor = Math.max(0, this.cursor - 1)
      return
    }
    if (listMove(data, 'down')) {
      // An approval card has fixed actions: the cursor never reaches a free-text
      // row it does not have.
      const last = this.approval ? options.length - 1 : options.length
      this.cursor = Math.min(last, this.cursor + 1)
      return
    }

    if (matchesKey(data, 'space') && question.multiSelect === true) {
      if (!onCustom) {
        if (this.toggled.has(this.cursor)) this.toggled.delete(this.cursor)
        else this.toggled.add(this.cursor)
      }
      return
    }
    if (matchesKey(data, 'enter')) {
      if (onCustom) {
        this.editing = true
        return
      }
      this.submit(options, '')
      return
    }
    // Typing on the "other" row is the same gesture as opening it.
    const typed = printable(data)
    if (onCustom && typed !== '') {
      this.editing = true
      this.text += typed
    }
  }
}
