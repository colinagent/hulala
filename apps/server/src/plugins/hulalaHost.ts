/**
 * Hulala Host assembly.
 *
 * The public Runtime already composes the DeepSeek Harness engine — it boots
 * DSH's own `web` profile bundles, so `api-remotes`, the Web carrier and its
 * Remote surfaces are the upstream rows. This plugin adds only what the Harness
 * does not own: the daemon's readiness route, the product gap plugins, and the
 * endpoint facts every client needs to attach. HTTP, WebSocket, `/connect`,
 * `/api` and authentication belong to `dsh-host-webserver` +
 * `dsh-client-connection`; no second REST layer is mounted here.
 *
 * @module hulala-server/host-plugin
 */
import type { Context } from '@deepseek-ai/cordis'
import { apply as connectionPlugin } from '@deepseek-ai/dsh-client-connection'
import { WebServer, isLoopbackHost, type WebEntryUrl } from '@deepseek-ai/dsh-host-webserver'
import { HOST_DAEMON_PROTOCOL, type ConnectionDescriptor } from '@hulala/desktop-contracts'
import type { HulalaPaths } from '@hulala/desktop-contracts'
import { ensureHulalaPaths, type ServerConfig } from '../config.ts'
import { apiEditorPlugin } from './apiEditor.ts'
import { apiFilesPlugin } from './apiFiles.ts'
import { apiGitPlugin } from './apiGit.ts'
import { apiPastePlugin } from './apiPaste.ts'
import { apiStartupPlugin } from './apiStartup.ts'
import { commandTasksPlugin } from './commandTasks.ts'
import { promptIdentityPlugin } from './promptIdentity.ts'
import { readComposition, type Composition } from './composition.ts'
import { ensureHulalaSkill } from '../skills/managedSkill.ts'

/** Host transport facts exposed to sibling plugins and the Host bootstrap. */
export interface HulalaHostService {
  readonly descriptor: ConnectionDescriptor
  readonly paths: HulalaPaths
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    hulalaHost: HulalaHostService
  }
}

/** Stable plugin name used by lifecycle diagnostics. */
export const name = 'hulala-host'


/** Mount the DSH web carrier when the profile did not already provide it. */
async function ensureWebServer(ctx: Context, port: number): Promise<WebServer> {
  if (ctx.get('webServer') === undefined) {
    await ctx.plugin(WebServer, { host: '127.0.0.1', port })
  }
  const webServer = ctx.get('webServer')
  if (webServer === undefined) throw new Error('Hulala Host could not mount the Harness web server')
  // A profile must not turn the product Host into a LAN service by accident.
  if (!isLoopbackHost(webServer.host)) throw new Error(`Hulala Host requires a loopback web server, not ${webServer.host}`)
  return webServer
}

/** Mount DSH's authenticated Connection transport when it is absent. */
async function ensureConnection(ctx: Context): Promise<void> {
  if (ctx.get('connection') === undefined) await ctx.plugin(connectionPlugin, {})
  if (ctx.get('connection') === undefined) throw new Error('Hulala Host could not mount the Harness Connection transport')
}

/**
 * Own the public Hulala Host as one Cordis plugin.
 *
 * @param ctx - Host plugin context after the public Runtime settled.
 * @param config - Resolved Host configuration from process inputs.
 */
export async function apply(ctx: Context, config: ServerConfig): Promise<void> {
  const paths = await ensureHulalaPaths(config.hulalaRoot, config.workspaceRoot)
  // The `hulala` skill is a product document that names this release, so the
  // boot that knows the release is the one that publishes it: an update rewrites
  // it, and a rollback rewrites the older text back. A home this process cannot
  // write is reported and survives; documentation is not a reason to fail boot.
  const skill = await ensureHulalaSkill(config.version)
  if (skill.status === 'failed') {
    console.error(`hulala: the hulala skill at ${skill.path} is stale: ${skill.reason ?? 'unknown error'}`)
  }
  const webServer = await ensureWebServer(ctx, config.port)
  await ensureConnection(ctx)
  const connection = ctx.get('connection')
  if (connection === undefined) throw new Error('Hulala Host has no Connection transport')

  // The launch token stays inside DSH: the authentication-token row publishes
  // it only as a signed entry URL through the public `webserver/entry-url`
  // collector, so read it back from there rather than minting a second
  // credential the transport would reject.
  const httpUrl = webServer.getOrigin()
  const entries: WebEntryUrl[] = []
  ctx.emit(webServer, 'webserver/entry-url', httpUrl, entries)
  const origin = new URL(httpUrl)
  const tokenEntry = entries.find((entry) => {
    const url = new URL(entry.url)
    return url.origin === origin.origin
      && url.searchParams.getAll('token').length === 1
      && Boolean(url.searchParams.get('token'))
  })
  const token = tokenEntry === undefined ? null : new URL(tokenEntry.url).searchParams.get('token')
  if (token === null || token.length < 32) throw new Error('Hulala Host could not read the Harness launch token')

  const instanceId = crypto.randomUUID()
  const startedAt = new Date().toISOString()
  const descriptor: ConnectionDescriptor = {
    httpUrl,
    eventsUrl: `${httpUrl.replace(/^http/u, 'ws')}/api/remote.mux`,
    token,
    instanceId,
    // Retained in the endpoint contract for clients that still publish a
    // resource cookie; DSH authentication uses the `/connect` exchange instead.
    authCookieName: `hulala_${instanceId.replace(/[^A-Za-z0-9]/gu, '_')}`,
  }

  const health = {
    name: 'hulala-desktop-server' as const,
    protocol: HOST_DAEMON_PROTOCOL,
    version: config.version,
    instanceId,
    pid: process.pid,
    startedAt,
    runtime: { state: 'running' as const },
  }
  ctx.effect(
    () => webServer.register({
      kind: 'exact',
      path: '/health',
      auth: 'anonymous',
      handler: (_request, response) => {
        // Read on every request, not captured at boot: an entry can fail after
        // startup, and a roster frozen at readiness would keep reporting a
        // composition the process no longer has.
        let composition: Composition = { plugins: [], degraded: [] }
        try {
          composition = readComposition(ctx)
        } catch (error) {
          // A roster this Host cannot read must not take the readiness route
          // down with it: the Host is still answering, it just cannot say what
          // it loaded.
          console.error(`hulala: composition read failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
        }
        response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        response.end(JSON.stringify({ ...health, ...composition }))
      },
    }),
    'hulala-host: readiness route',
  )

  // First, and awaited: the identity rewrite answers every prompt assembly, so
  // it must be listening before any client can open a Session on this Host.
  await ctx.plugin(promptIdentityPlugin)
  // `/tasks` reads the Host schedule service directly: listing is a human
  // command, not a model turn, and the client only renders the text. Not
  // awaited: a composition without the `schedule` row simply has no command.
  ctx.plugin(commandTasksPlugin)
  await ctx.plugin(apiFilesPlugin)
  // A pasted file is written on this machine, not on the client's: the model's
  // tools run here, so the path in the prompt has to exist here.
  await ctx.plugin(apiPastePlugin)
  // The welcome block asks what this Session's directory gives it in MCP
  // servers; the answer is the roster the mounting plugin will resolve.
  ctx.plugin(apiStartupPlugin)
  // The editor column runs Neovim here, not in the client: one authenticated
  // socket per editor carries Neovim's own msgpack channel.
  await ctx.plugin(apiEditorPlugin)
  // Git needs the subprocess provider, which can settle after the HTTP carrier is
  // ready; the Gateway discovers the service once it registers.
  ctx.plugin(apiGitPlugin)
  ctx.provide('hulalaHost', { descriptor, paths })
}

/** Cordis object-form plugin used by the Host bootstrap. */
export const hulalaHostPlugin = { name, apply }
