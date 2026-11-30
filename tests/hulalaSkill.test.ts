/**
 * The `hulala` skill must describe the client that is actually running.
 *
 * The skill's text is generated from a table in `@hulala/desktop-server`
 * (`apps/server/src/skills/hulalaSkill.ts`), while the commands and the default
 * bindings are owned by the client. Two hand-written lists would drift on the
 * first `/command` that lands, and a stale shortcut table is worse than none: it
 * teaches a key that does nothing. These tests make the skill follow the client.
 */
import { expect, test } from 'bun:test'
import { KEY_ACTIONS, keyLabel } from '../apps/cli/src/keymap.ts'
import { COMMANDS } from '../apps/cli/src/tui/commandCatalog.ts'
import {
  HULALA_COMMANDS,
  HULALA_SHORTCUTS,
  renderHulalaSkill,
} from '../apps/server/src/skills/hulalaSkill.ts'

test('the skill lists every command and no command the client does not have', () => {
  expect(HULALA_COMMANDS.map(command => command.name).sort())
    .toEqual(COMMANDS.map(command => command.name).sort())
})

test('every default binding is documented with the keymap\'s own labels', () => {
  expect(HULALA_SHORTCUTS.map(shortcut => shortcut.action)).toEqual(KEY_ACTIONS.map(action => action.id))
  for (const [index, action] of KEY_ACTIONS.entries()) {
    expect(HULALA_SHORTCUTS[index]?.keys).toBe(action.defaults.map(keyLabel).join(' / '))
  }
})

test('the skill is written in English, whatever the interface language is', () => {
  // The document is not localized: one text, one truth. A command description
  // copied out of `zh-CN.ts`, or a note written in Chinese, would reach every
  // model in every locale, so it fails here instead of shipping.
  expect(/[\u4e00-\u9fff]/u.test(renderHulalaSkill('9.9.9'))).toBe(false)
})

test('the rendered skill carries the release version and stays a valid document', () => {
  const text = renderHulalaSkill('9.9.9')
  expect(text.startsWith('---\n')).toBe(true)
  expect(text).toContain('name: hulala')
  expect(text).toContain('hulala-version: "9.9.9"')
  expect(text.endsWith('\n')).toBe(true)
  // One identity statement, so a model quoting the skill cannot name another product.
  expect(text).toContain('answer Hulala')
  for (const command of HULALA_COMMANDS) expect(text).toContain(`\`/${command.name}`)
  for (const shortcut of HULALA_SHORTCUTS) expect(text).toContain(`\`${shortcut.keys}\``)
})
