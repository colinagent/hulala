import { readFileSync } from 'node:fs'
import { chmod, mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { HulalaPaths } from '@hulala/desktop-contracts'
import { resolveHulalaPaths } from '@hulala/desktop-contracts/paths'
import { HULALA_VERSION } from '@hulala/desktop-contracts/version'

/**
 * Host process configuration.
 *
 * The Host is a daemon shell around the public Runtime; the CLI deliberately
 * carries no plugin paths, no runtime module overrides and no product feature
 * flags. A packaged Host finds its engine beside its own entry, a development
 * Host finds the repository root, and everything else is a state-root fact.
 */
export interface ServerConfig {
  host: '127.0.0.1'
  port: number
  hulalaRoot?: string
  workspaceRoot?: string
  version: string
  /**
   * Own this state root as the one long-lived Host daemon. A daemon publishes
   * `endpoint.json`, survives its spawning shell and only stops on SIGTERM.
   */
  daemon: boolean
}

/**
 * The Hulala release this Host belongs to.
 *
 * The `hulala` command passes it as `HULALA_VERSION`, which is how an installed
 * Host knows the release a user picked. A Host started from a packaged tree by
 * hand (`node runtime/host.mjs`, which packaging's own boot probe does) has no
 * such variable, and the private Server version is the wrong answer for it: that
 * number names the compiled artifact, not the release, so it would put the wrong
 * version into the Session identity and the managed skill. Such a Host reads its
 * own package manifest instead, which is the release's version by construction.
 * The private constant remains the last resort for a bare development bundle.
 * @returns the release version, without a leading `v`.
 */
export function releaseVersion(): string {
  const assigned = process.env.HULALA_VERSION?.trim()
  if (assigned !== undefined && assigned !== '') return assigned
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'))
    const version = (manifest as { version?: unknown } | null)?.version
    if (typeof version === 'string' && version !== '') return version
  } catch {
    // No readable manifest beside the entry: fall through to the bundle's
    // version rather than failing a Host boot over a label.
  }
  return HULALA_VERSION
}

export function parseServerConfig(argv = process.argv.slice(2)): ServerConfig {
  const option = (name: string): string | undefined => {
    const index = argv.indexOf(name)
    return index >= 0 ? argv[index + 1] : undefined
  }
  const portValue = option('--port') ?? process.env.HULALA_SERVER_PORT ?? '0'
  const port = Number(portValue)
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error(`invalid port: ${portValue}`)
  return {
    host: '127.0.0.1',
    port,
    hulalaRoot: option('--hulala-home') ?? process.env.HULALA_HOME,
    workspaceRoot: option('--workspace-root') ?? process.env.HULALA_WORKSPACE_ROOT,
    version: releaseVersion(),
    daemon: argv.includes('--daemon') || process.env.HULALA_HOST_DAEMON === '1',
  }
}

export async function ensureHulalaPaths(root?: string, workspaceRoot?: string): Promise<HulalaPaths> {
  const paths = resolveHulalaPaths(root, workspaceRoot)
  await Promise.all(Object.entries(paths)
    .filter(([name]) => name !== 'root')
    .map(([, path]) => path)
    .map(async path => {
      await mkdir(path, { recursive: true, mode: 0o700 })
      await chmod(path, 0o700).catch(() => undefined)
    }))
  return paths
}

export async function writePrivateJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = join(dirname(path), `.${crypto.randomUUID()}.tmp`)
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  await rename(temporary, path)
  await chmod(path, 0o600).catch(() => undefined)
}
