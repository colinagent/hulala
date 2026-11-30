/**
 * Publish the release's managed `hulala` skill on install, update and rollback.
 *
 * The skill is a product document that names the running release, and it belongs
 * to the machine that installs the release, not to the terminal window: other
 * agents read the same shared directory, and a Host may not start for hours. So
 * the action that changes the installed version is the action that publishes it —
 * the installation owns the versioned artifact, exactly like the command file and
 * the launcher it writes.
 *
 * The document is not rendered here. It ships inside the release archive
 * (`skills/hulala/SKILL.md`, written by `scripts/release/packageRelease.ts` from
 * the same module the Host uses), so this module only copies bytes. That is what
 * makes the publishing correct from an *older* client: `hulala update` runs the
 * code that was installed before, but the text it copies is the new release's.
 *
 * The Host republishes the same document at boot. That is the fallback for the
 * paths this one cannot reach: a Host started from a source checkout, a rollback
 * performed by another installation, a hand-edited file, or an install whose
 * agent home was not writable at the time. Both writers compare before writing,
 * so a second pass costs one read.
 *
 * A failure never fails the install: documentation that cannot be written is not
 * a broken release, so the reason is returned and the caller prints it.
 *
 * @module hulala-cli/distribution/skill
 */
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { resolveAgentsHome } from '@deepseek-ai/dsh-home-paths'

/** Where the archive keeps the rendered skill, and where it lands in the agent home. */
export const MANAGED_SKILL_FILE = 'skills/hulala/SKILL.md'

/** One attempt to publish the release's skill. */
export interface PublishedSkill {
  /** `absent` when the package predates the file (an older release, a fixture). */
  readonly status: 'written' | 'unchanged' | 'absent' | 'failed'
  /** Absolute target path, when one was resolved. */
  readonly path?: string
  /** Why the write failed; present only when `status` is `failed`. */
  readonly reason?: string
}

/**
 * Copy the packaged skill into the shared agent home.
 * @param packageRoot - the installed version directory of the release.
 * @returns what happened, for the caller's warning line.
 */
export async function publishPackagedSkill(packageRoot: string): Promise<PublishedSkill> {
  const text = await readFile(join(packageRoot, MANAGED_SKILL_FILE), 'utf8').catch(() => undefined)
  // An older archive simply has no skill; the Host's boot pass covers it.
  if (text === undefined) return { status: 'absent' }
  const path = join(resolveAgentsHome(), MANAGED_SKILL_FILE)
  try {
    const existing = await readFile(path, 'utf8').catch(() => undefined)
    if (existing === text) return { status: 'unchanged', path }
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    // A reader never sees half a document, and an interrupted install leaves the
    // previous release's skill in place instead of a truncated one.
    const temporary = `${path}.${String(process.pid)}.tmp`
    await writeFile(temporary, text, { encoding: 'utf8', mode: 0o644 })
    await chmod(temporary, 0o644)
    await rename(temporary, path)
    return { status: 'written', path }
  } catch (error) {
    return { status: 'failed', path, reason: error instanceof Error ? error.message : String(error) }
  }
}
