/**
 * The Host's version label: the release a user installed, never the private
 * artifact number.
 *
 * `HULALA_VERSION` is what the `hulala` command passes. The fallback matters for
 * the two boots that have no client behind them — the packaging probe and a Host
 * started from the packaged tree by hand — and a wrong answer there is visible
 * to users twice: the Session is told it is the wrong release, and the managed
 * `hulala` skill is stamped with it. The packaged case itself is proven by
 * `scripts/release/checkPackagedHost.ts`, which boots the staged tree and
 * asserts the skill names the release.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { releaseVersion } from '../src/config.ts'

const manifestVersion = (JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'),
) as { version?: string }).version as string

const saved = process.env.HULALA_VERSION

function withVersion(value: string | undefined, body: () => void): void {
  if (value === undefined) delete process.env.HULALA_VERSION
  else process.env.HULALA_VERSION = value
  try {
    body()
  } finally {
    if (saved === undefined) delete process.env.HULALA_VERSION
    else process.env.HULALA_VERSION = saved
  }
}

test('the release the client passed wins', () => {
  withVersion('0.3.40', () => expect(releaseVersion()).toBe('0.3.40'))
})

test('with no client behind the boot, the manifest beside the entry is read', () => {
  withVersion(undefined, () => expect(releaseVersion()).toBe(manifestVersion))
})

test('an empty variable is absence, not a version', () => {
  withVersion('  ', () => expect(releaseVersion()).toBe(manifestVersion))
})
