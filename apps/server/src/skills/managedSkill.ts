/**
 * Publish the `hulala` skill into the user's shared agent directory, once per
 * release.
 *
 * The skill is a product document that names the running version, so it cannot be
 * a file this repository ships — it has to be written where DSH's skill provider
 * looks (`$DSH_AGENTS_HOME` or `~/.agents/skills/`), on the machine that runs the
 * model. The Host therefore writes it at boot:
 *
 *  - a release change rewrites it, which is what "integrated with the update
 *    mechanism" means here — no separate migration step, and a rollback writes
 *    the older release's text back;
 *  - the text is compared before writing, so a boot with nothing to change does
 *    one read and no write;
 *  - the file is generated, not owned by the user: a hand edit is replaced on the
 *    next start, and {@link MANAGED_SKILL_PATH} says so in prose. Anything a user
 *    wants to keep belongs in a skill of their own.
 *
 * A failure never stops the Host. An unwritable home is a degraded documentation
 * surface, not a broken product, so the reason is returned and the caller logs it.
 *
 * @module hulala-server/skills/managed-skill
 */
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { resolveAgentsHome } from '@deepseek-ai/dsh-home-paths'
import { renderHulalaSkill } from './hulalaSkill.ts'

/** Where the skill lives, relative to the agent home, for a reader to quote. */
export const MANAGED_SKILL_PATH = 'skills/hulala/SKILL.md'

/** One attempt to publish the skill. */
export interface ManagedSkill {
  /** Absolute path of the `SKILL.md` this attempt targeted. */
  readonly path: string
  /** `written` on a first install or a release change, `unchanged` otherwise. */
  readonly status: 'written' | 'unchanged' | 'failed'
  /** Why the write failed; present only when `status` is `failed`. */
  readonly reason?: string
}

/**
 * The shared agent home DSH's skill provider scans.
 *
 * The provider resolves it through `resolveAgentsHome`, so this is that same
 * function rather than a second rule: `$DSH_AGENTS_HOME` when it is set and
 * non-empty, `~/.agents` otherwise. The client's install-time publisher
 * (`apps/cli/src/distribution/skill.ts`) calls it too, which is what keeps the
 * boot-time and install-time copies on one path.
 * @param env - environment to read; injected by tests.
 * @returns the absolute agent home.
 */
export function agentsHome(env: Readonly<Record<string, string | undefined>> = process.env): string {
  return resolveAgentsHome(undefined, env)
}

/**
 * Publish the skill for this release.
 * @param version - the running Hulala release, written into the document.
 * @param options - `agentsHome` to override discovery (tests, an alternate home).
 * @returns what happened, including the path even when it failed.
 */
export async function ensureHulalaSkill(
  version: string,
  options: { agentsHome?: string } = {},
): Promise<ManagedSkill> {
  const home = options.agentsHome ?? agentsHome()
  const path = join(home, MANAGED_SKILL_PATH)
  const text = renderHulalaSkill(version)
  try {
    const existing = await readFile(path, 'utf8').catch(() => undefined)
    if (existing === text) return { path, status: 'unchanged' }
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    // Write beside the target and rename: a reader never sees half a document,
    // and a crash leaves the previous release's skill intact.
    const temporary = `${path}.${String(process.pid)}.tmp`
    await writeFile(temporary, text, { encoding: 'utf8', mode: 0o644 })
    await chmod(temporary, 0o644)
    await rename(temporary, path)
    return { path, status: 'written' }
  } catch (error) {
    return { path, status: 'failed', reason: error instanceof Error ? error.message : String(error) }
  }
}
