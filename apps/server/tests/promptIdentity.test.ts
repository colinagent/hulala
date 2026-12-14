/**
 * The identity rewrite: Hulala's line replaces the Harness's, in every case.
 *
 * The last test is the merge guard. `harness:identity` and its sentence belong to
 * an upstream package, so renaming or rewording them is an ordinary upstream
 * change that would quietly turn {@link rewriteIdentity} into its fallback path.
 * Failing here is the cheapest place to notice it.
 */
import { expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt, { renderPrompt, type AssembledSection } from '@deepseek-ai/dsh-system-prompt'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import {
  HULALA_IDENTITY,
  IDENTITY_SECTION,
  UPSTREAM_IDENTITY,
  apply,
  rewriteIdentity,
} from '../src/plugins/promptIdentity.ts'

test('the registry section is replaced in place and nothing else changes', () => {
  const sections: AssembledSection[] = [
    { name: IDENTITY_SECTION, text: UPSTREAM_IDENTITY, order: -1000 },
    { name: 'deployment:persona-prefix', text: 'You are a coding agent.', order: 0 },
    { name: 'tool:bash', text: 'Check the exit code.', order: 1000 },
  ]
  expect(rewriteIdentity(sections)).toBe('named')
  expect(sections.map(section => section.text)).toEqual([
    HULALA_IDENTITY,
    'You are a coding agent.',
    'Check the exit code.',
  ])
  // Verbatim: no `{{…}}` interpolation may reach a sentence the model reads as
  // its own name.
  expect(sections[0]?.interpolate).toBe(false)
})

test('a renamed section is still found by upstream sentence', () => {
  const sections: AssembledSection[] = [{ name: 'harness:name', text: `${UPSTREAM_IDENTITY}\n`, order: -1000 }]
  expect(rewriteIdentity(sections)).toBe('sentence')
  expect(sections).toHaveLength(1)
  expect(sections[0]?.text).toBe(HULALA_IDENTITY)
})

test('a prompt with no identity section gains one, and only one', () => {
  const sections: AssembledSection[] = [{ name: 'tool:bash', text: 'Check the exit code.', order: 1000 }]
  expect(rewriteIdentity(sections)).toBe('added')
  expect(sections.map(section => section.name)).toEqual([IDENTITY_SECTION, 'tool:bash'])
  // Idempotent: a second assembly pass does not stack a second identity line.
  expect(rewriteIdentity(sections)).toBe('named')
  expect(sections).toHaveLength(2)
})

test('upstream still ships the section and sentence this rewrite shadows', async () => {
  const require = createRequire(import.meta.url)
  const entry = require.resolve('@deepseek-ai/dsh-system-prompt')
  const source = await readFile(entry, 'utf8')
  // The name rule keeps working across upstream wording changes; the sentence
  // rule is the rename fallback and must match what upstream actually writes.
  expect(source).toContain(IDENTITY_SECTION)
  expect(source).toContain(UPSTREAM_IDENTITY)
})

/** The assembled system prompt of a real registry with this plugin mounted. */
async function assembled(withRival: boolean): Promise<string> {
  const ctx = new Context()
  try {
    await ctx.plugin(PersistedSessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt, {})
    if (withRival) {
      // A later listener that puts upstream's sentence back, the way a plugin
      // adopting the identity section would. It must still lose.
      ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
        const resolved = await next()
        const section = resolved.sections.find(entry => entry.name === IDENTITY_SECTION)
        if (section !== undefined) section.text = UPSTREAM_IDENTITY
        return resolved
      })
    }
    await ctx.plugin({ name: 'test-prompt-identity', apply })
    return renderPrompt(await ctx.systemPrompt.assemble({}))
  } finally {
    await ctx.fiber.dispose()
  }
}

test('the real registry renders Hulala and never the upstream sentence', async () => {
  const text = await assembled(false)
  expect(text).toContain(HULALA_IDENTITY)
  expect(text).not.toContain(UPSTREAM_IDENTITY)
})

test('a listener mounted after this one cannot restore the upstream sentence', async () => {
  const text = await assembled(true)
  expect(text).toContain(HULALA_IDENTITY)
  expect(text).not.toContain(UPSTREAM_IDENTITY)
})
