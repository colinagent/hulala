/**
 * `/plugins`: the terminal's built-in plugin settings page.
 *
 * The Host owns the settings values and their defaults; this plugin only reads
 * the initial snapshot, hands the overlay the revision-fenced write methods, and
 * lets the overlay repaint the modal after each asynchronous settlement.
 *
 * @module hulala-cli/tui/plugins/plugins
 */
import type { Context } from '@deepseek-ai/cordis'
import { t } from '../i18n/index.js'
import { PluginSettingsOverlay } from '../view/overlays/pluginSettings.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The built-in plugin settings page. */
    hulalaPlugins: TuiPlugins
  }
}

/** What the command surface does with `/plugins`. */
export interface TuiPlugins {
  /** Open the built-in plugin settings page. */
  open(): Promise<void>
}

/** Colour flag for the terminal this client attached to. */
export interface PluginsPluginConfig {
  readonly color: boolean
}

/** Provide the built-in plugin settings page. */
export function apply(ctx: Context, config: PluginsPluginConfig): void {
  const backend = ctx.backend
  const overlays = ctx.hulalaOverlays
  const render = ctx.hulalaRender
  const terminal = ctx.hulalaTerminal.terminal
  const reducer = ctx.hulalaViewModel.reducer
  const fail = (caught: unknown): void => {
    reducer.addError(caught instanceof Error ? caught.message : String(caught))
    render.repaint()
  }

  const open = async (): Promise<void> => {
    if (backend.pluginSettings === undefined || backend.mutatePluginSettings === undefined) {
      fail(new Error(t('plugins.error.unavailable')))
      return
    }
    let snapshot
    try {
      snapshot = await backend.pluginSettings()
    } catch (caught) {
      fail(caught)
      return
    }
    const requestPermission = backend.cuaRequestPermission
    const openSettings = backend.cuaOpenSettings
    await overlays.modal<undefined>(done => new PluginSettingsOverlay({
      color: config.color,
      rows: () => terminal.rows,
      snapshot,
      load: async () => await backend.pluginSettings!(),
      mutate: async (namespace, operations, revision) => {
        await backend.mutatePluginSettings!(namespace, operations, revision)
      },
      ...(requestPermission === undefined
        ? {}
        : { requestCuaPermission: async (permission, locale) => { await requestPermission.call(backend, permission, locale) } }),
      ...(openSettings === undefined
        ? {}
        : { openCuaSettings: async (permission, locale) => { await openSettings.call(backend, permission, locale) } }),
      redraw: () => { render.request() },
      onClose: () => done(undefined),
    }), { anchor: 'center', width: 78 })
  }

  ctx.provide('hulalaPlugins', { open })
}

/** Cordis object-form plugin. */
export const pluginsPlugin = {
  name: 'hulala-plugins',
  inject: ['backend', 'hulalaOverlays', 'hulalaRender', 'hulalaTerminal', 'hulalaViewModel'],
  apply,
}
