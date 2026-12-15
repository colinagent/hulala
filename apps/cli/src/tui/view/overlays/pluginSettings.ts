/**
 * `/plugins`: built-in plugin settings as a terminal dock panel.
 *
 * The page is the terminal counterpart of DSH's Built-in plugin settings:
 * Subagent limits and model selection, web search/fetch providers, the agent
 * loop's parallel tool cap, shell limits, and Computer use with its macOS
 * permission status and native permission requests. Values come from the Host's
 * profile settings sections — the same schema defaults and user overrides the
 * Web page reads — and every write is revision-fenced through the Host.
 *
 * Selection follows the frame rule: the cursor row's label takes the highlight
 * ink and no row paints a persistent background. Edits save immediately for
 * single fields; the Subagent model selection page stages its two sections so
 * an enabled selection can never be written with an empty allowed-model list.
 *
 * @module hulala-cli/tui/view/overlays/pluginSettings
 */
import {
  Input,
  matchesKey,
  truncateToWidth,
  visibleWidth,
  type Component,
} from '@earendil-works/pi-tui'
import type {
  TerminalCuaPermission,
  TerminalCuaStatus,
  TerminalPluginSettingOperation,
  TerminalPluginSettings,
  TerminalSubagentModelOption,
  TerminalSubagentModelRoute,
  TerminalWebProviderOption,
} from '../../data/remote.js'
import { activeLanguage, t } from '../../i18n/index.js'
import { listMove } from '../../keys.js'
import type { ImePolicy } from '../../pane/focus.js'
import { buildStyles } from '../theme.js'
import { panel } from './panel.js'

/** The built-in plugin pages, in the order the official Web page lists them. */
type GroupId = 'subagent' | 'web' | 'agent-loop' | 'shell' | 'cua'
type Page = 'list' | GroupId | 'subagent-models'

interface GroupDef {
  readonly id: GroupId
  readonly title: string
  readonly description: string
}

interface FieldRow {
  readonly kind: 'toggle' | 'number' | 'choice' | 'action' | 'permission' | 'info'
  readonly id: string
  readonly label: string
  readonly value: string
  readonly permission?: TerminalCuaPermission
  readonly perform?: () => void | Promise<void>
}

interface ChoiceOption {
  readonly id: string
  readonly label: string
}

interface ChoiceState {
  readonly title: string
  readonly options: readonly ChoiceOption[]
  readonly selectedId: string
  cursor: number
  readonly onPick: (id: string) => void | Promise<void>
}

type ParsedEdit =
  | { readonly kind: 'set'; readonly value: number }
  | { readonly kind: 'unset' }
  | { readonly kind: 'error'; readonly message: string }

interface EditState {
  readonly title: string
  readonly hint: string
  readonly input: Input
  readonly parse: (text: string) => ParsedEdit
  readonly submit: (value: number | undefined) => Promise<void>
  error?: string | undefined
}

interface ModelDraft {
  readonly enabled: boolean
  readonly allowedModels: readonly TerminalSubagentModelRoute[]
  readonly defaultModel?: TerminalSubagentModelRoute | undefined
  readonly revision: number
  readonly dirty: boolean
}

export interface PluginSettingsOverlayOptions {
  readonly color: boolean
  /** Terminal rows, so a short terminal keeps the title and footer visible. */
  rows(): number
  /** The Host's settings view read before the panel opened. */
  readonly snapshot: TerminalPluginSettings
  /** Re-read the Host settings after a write or refresh. */
  readonly load: () => Promise<TerminalPluginSettings>
  /** Persist one revision-fenced set of operations. */
  readonly mutate: (
    namespace: string,
    operations: readonly TerminalPluginSettingOperation[],
    expectedRevision: number,
  ) => Promise<void>
  readonly requestCuaPermission?: (permission: TerminalCuaPermission, locale: string) => Promise<void>
  readonly openCuaSettings?: (permission: TerminalCuaPermission, locale: string) => Promise<void>
  /** Repaint the panel after an asynchronous state change. */
  readonly redraw: () => void
  readonly onClose: () => void
}

/** Stable key for one model route. */
function routeKey(route: TerminalSubagentModelRoute): string {
  return `${route.provider}\u0000${route.model}`
}

function errorText(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught)
}

/** Join a label and value into one row inside the panel width. */
function rowLine(
  selected: boolean,
  label: string,
  value: string,
  inner: number,
  styles: ReturnType<typeof buildStyles>,
): string {
  const arrow = selected ? styles.accent('→ ') : '  '
  const labelWidth = Math.max(1, Math.min(34, Math.max(1, Math.floor(inner * 0.52))))
  const clippedLabel = truncateToWidth(label, labelWidth, '…')
  const padded = clippedLabel + ' '.repeat(Math.max(0, labelWidth - visibleWidth(clippedLabel)))
  const shownLabel = selected ? styles.accent(padded) : padded
  const room = Math.max(1, inner - 2 - labelWidth - 2)
  const shownValue = value === '' ? '' : truncateToWidth(value, room, '…')
  return truncateToWidth(`${arrow}${shownLabel}${shownValue === '' ? '' : `  ${shownValue}`}`, inner)
}

/** The option labels for web provider ids, localized where the official ids are known. */
function providerLabel(id: string, options: readonly TerminalWebProviderOption[]): string {
  switch (id) {
    case 'deepseek-search-api': return t('plugins.web.provider.searchApi')
    case 'deepseek-official': return t('plugins.web.provider.legacySearch')
    case 'http': return t('plugins.web.provider.localFetch')
    case 'deepseek-fetch-api': return t('plugins.web.provider.fetchApi')
    default:
      return options.find(option => option.id === id)?.title ?? id
  }
}

function billingLabel(value: 'auto' | 'account' | 'api-key'): string {
  switch (value) {
    case 'account': return t('plugins.billing.account')
    case 'api-key': return t('plugins.billing.apiKey')
    default: return t('plugins.billing.auto')
  }
}

function modelLabel(option: TerminalSubagentModelOption): string {
  const base = option.modelName === option.model
    ? option.modelName
    : `${option.modelName} (${option.model})`
  return `${base} · ${option.providerName}/${option.provider}`
}

export class PluginSettingsOverlay implements Component {
  /** Keys here are an instruction, not writing: the client switches to English. */
  imePolicy: ImePolicy = 'command'
  private readonly options: PluginSettingsOverlayOptions
  private readonly styles: ReturnType<typeof buildStyles>
  private snapshot: TerminalPluginSettings
  private page: Page = 'list'
  private listCursor = 0
  private detailCursor = 0
  private modelCursor = 0
  private modelDraft: ModelDraft | undefined
  private editing: EditState | undefined
  private choice: ChoiceState | undefined
  private busy = false
  private error: string | undefined
  private notice: string | undefined

  constructor(options: PluginSettingsOverlayOptions) {
    this.options = options
    this.styles = buildStyles(options.color)
    this.snapshot = options.snapshot
  }

  invalidate(): void {
    this.editing?.input.invalidate()
  }

  private groups(): GroupDef[] {
    const groups: GroupDef[] = []
    if (this.snapshot.subagent !== undefined || this.snapshot.subagentModels !== undefined) {
      groups.push({
        id: 'subagent',
        title: t('plugins.subagent.title'),
        description: t('plugins.subagent.description'),
      })
    }
    if (this.snapshot.web !== undefined) {
      groups.push({ id: 'web', title: t('plugins.web.title'), description: t('plugins.web.description') })
    }
    if (this.snapshot.agentLoop !== undefined) {
      groups.push({
        id: 'agent-loop',
        title: t('plugins.agentLoop.title'),
        description: t('plugins.agentLoop.description'),
      })
    }
    if (this.snapshot.shell !== undefined) {
      groups.push({ id: 'shell', title: t('plugins.shell.title'), description: t('plugins.shell.description') })
    }
    if (this.snapshot.cua !== undefined) {
      groups.push({ id: 'cua', title: t('plugins.cua.title'), description: t('plugins.cua.description') })
    }
    return groups
  }

  private groupTitle(group: GroupId): string {
    switch (group) {
      case 'subagent': return t('plugins.subagent.title')
      case 'web': return t('plugins.web.title')
      case 'agent-loop': return t('plugins.agentLoop.title')
      case 'shell': return t('plugins.shell.title')
      case 'cua': return t('plugins.cua.title')
    }
  }

  private repaint(): void {
    this.options.redraw()
  }

  private clearStatus(): void {
    this.error = undefined
    this.notice = undefined
  }

  private modelDraftOfSnapshot(): ModelDraft | undefined {
    const section = this.snapshot.subagentModels
    if (section === undefined) return undefined
    return {
      enabled: section.enabled,
      allowedModels: section.allowedModels.map(route => ({ ...route })),
      ...(section.defaultModel === undefined ? {} : { defaultModel: { ...section.defaultModel } }),
      revision: section.revision,
      dirty: false,
    }
  }

  private async reload(): Promise<void> {
    this.snapshot = await this.options.load()
  }

  private async withBusy(action: () => Promise<void>): Promise<void> {
    if (this.busy) return
    this.busy = true
    this.error = undefined
    this.notice = undefined
    this.repaint()
    try {
      await action()
    } catch (caught) {
      this.error = errorText(caught)
    } finally {
      this.busy = false
      this.repaint()
    }
  }

  private async applyMutation(
    namespace: string,
    operations: readonly TerminalPluginSettingOperation[],
    revision: number,
  ): Promise<void> {
    if (!this.snapshot.writable) {
      this.error = t('plugins.readOnly')
      this.notice = undefined
      this.repaint()
      return
    }
    await this.withBusy(async () => {
      await this.options.mutate(namespace, operations, revision)
      await this.reload()
      this.notice = t('plugins.status.saved')
    })
  }

  private async refresh(): Promise<void> {
    await this.withBusy(async () => {
      await this.reload()
      if (this.page === 'subagent-models' && this.modelDraft?.dirty !== true) {
        this.modelDraft = this.modelDraftOfSnapshot()
      }
    })
  }

  private openGroup(id: GroupId): void {
    this.page = id
    this.detailCursor = 0
    this.clearStatus()
    this.repaint()
  }

  private openSubagentModels(): void {
    if (this.snapshot.subagentModels === undefined) {
      this.error = t('plugins.subagent.unavailable')
      this.repaint()
      return
    }
    this.modelDraft = this.modelDraftOfSnapshot()
    this.modelCursor = 0
    this.page = 'subagent-models'
    this.clearStatus()
    this.repaint()
  }

  private back(): void {
    this.clearStatus()
    if (this.page === 'subagent-models') {
      this.modelDraft = undefined
      this.page = 'subagent'
      this.detailCursor = 0
    } else if (this.page === 'list') {
      this.options.onClose()
      return
    } else {
      this.page = 'list'
    }
    this.repaint()
  }

  private openChoice(state: ChoiceState): void {
    this.choice = state
    this.clearStatus()
    this.repaint()
  }

  private editNumber(options: {
    readonly title: string
    readonly initial: number
    readonly min: number
    readonly max?: number
    readonly namespace: string
    readonly path: readonly string[]
    readonly revision: number
  }): void {
    const s = this.styles
    const input = new Input({ prompt: `  ${s.accent('❯')} ` })
    input.handleInput(String(options.initial))
    input.focused = true
    this.editing = {
      title: options.title,
      hint: t('plugins.footer.edit'),
      input,
      parse: (text) => {
        const trimmed = text.trim()
        if (trimmed === '') return { kind: 'unset' }
        if (!/^-?\d+$/u.test(trimmed)) return { kind: 'error', message: t('plugins.error.integer') }
        const value = Number(trimmed)
        if (!Number.isSafeInteger(value)) return { kind: 'error', message: t('plugins.error.integer') }
        if (options.max !== undefined) {
          if (value < options.min || value > options.max) {
            return { kind: 'error', message: t('plugins.error.range', { min: options.min, max: options.max }) }
          }
        } else if (value < options.min) {
          return { kind: 'error', message: t('plugins.error.minimum', { min: options.min }) }
        }
        return { kind: 'set', value }
      },
      submit: async (value) => {
        const operations: TerminalPluginSettingOperation[] = value === undefined
          ? [{ op: 'unset', path: options.path }]
          : [{ op: 'set', path: options.path, value }]
        await this.applyMutation(options.namespace, operations, options.revision)
      },
    }
    this.clearStatus()
    this.repaint()
  }

  private toggleNumberField(
    namespace: string,
    path: readonly string[],
    value: number,
    revision: number,
    title: string,
    min: number,
    max?: number,
  ): void {
    this.editNumber({ title, initial: value, min, ...(max === undefined ? {} : { max }), namespace, path, revision })
  }

  /**
   * Flip a stored boolean through the Host's revision-fenced settings write.
   *
   * `current` is the stored field value, not the On/Off label: for
   * `blockSystemInput`, `blockPreview` and `blockAnimations` a stored `true`
   * renders as Off, so passing the inverted display state here would write the
   * old value back and leave the row unchanged.
   */
  private async toggleBoolean(
    namespace: string,
    path: readonly string[],
    current: boolean,
    revision: number,
  ): Promise<void> {
    await this.applyMutation(namespace, [{ op: 'set', path, value: !current }], revision)
  }

  private async cuaPermissionAction(permission: TerminalCuaPermission, open: boolean): Promise<void> {
    if (open) {
      if (this.options.openCuaSettings === undefined) {
        this.error = t('plugins.error.unavailable')
        this.repaint()
        return
      }
    } else if (this.options.requestCuaPermission === undefined) {
      this.error = t('plugins.error.unavailable')
      this.repaint()
      return
    }
    await this.withBusy(async () => {
      if (open) await this.options.openCuaSettings!(permission, activeLanguage())
      else await this.options.requestCuaPermission!(permission, activeLanguage())
      await this.reload()
      this.notice = t(open ? 'plugins.cua.settingsOpened' : 'plugins.cua.permissionRequested')
    })
  }

  private detailRows(group: GroupId): FieldRow[] {
    const snap = this.snapshot
    const rows: FieldRow[] = []
    if (group === 'subagent') {
      const section = snap.subagent
      if (section !== undefined) {
        rows.push({
          kind: 'number',
          id: 'maxDepth',
          label: t('plugins.subagent.maxDepth'),
          value: String(section.maxDepth),
          perform: () => {
            this.editNumber({
              title: t('plugins.subagent.maxDepth'),
              initial: section.maxDepth,
              min: 0,
              namespace: section.namespace,
              path: ['maxDepth'],
              revision: section.revision,
            })
          },
        })
        rows.push({
          kind: 'number',
          id: 'maxActiveSubagents',
          label: t('plugins.subagent.maxActive'),
          value: String(section.maxActiveSubagents),
          perform: () => {
            this.editNumber({
              title: t('plugins.subagent.maxActive'),
              initial: section.maxActiveSubagents,
              min: 1,
              namespace: section.namespace,
              path: ['maxActiveSubagents'],
              revision: section.revision,
            })
          },
        })
      }
      const models = snap.subagentModels
      if (models !== undefined) {
        rows.push({
          kind: 'action',
          id: 'subagent-models',
          label: t('plugins.subagent.models'),
          value: models.enabled
            ? t('plugins.subagent.modelsOn', { count: models.allowedModels.length })
            : t('plugins.subagent.modelsOff'),
          perform: () => { this.openSubagentModels() },
        })
      }
      return rows
    }
    if (group === 'web') {
      const section = snap.web
      if (section === undefined) return rows
      const searchEntries: ChoiceOption[] = []
      if (section.searchBase === undefined) {
        searchEntries.push({ id: '', label: t('plugins.web.automatic') })
      }
      for (const option of section.searchOptions) {
        searchEntries.push({ id: option.id, label: providerLabel(option.id, section.searchOptions) })
      }
      rows.push({
        kind: 'choice',
        id: 'searchProvider',
        label: t('plugins.web.searchProvider'),
        value: section.searchProvider === undefined
          ? t('plugins.web.automatic')
          : providerLabel(section.searchProvider, section.searchOptions),
        perform: () => {
          this.openChoice({
            title: t('plugins.web.searchProvider'),
            options: searchEntries,
            selectedId: section.searchProvider ?? '',
            cursor: Math.max(0, searchEntries.findIndex(option => option.id === (section.searchProvider ?? ''))),
            onPick: async (id) => {
              const operation: TerminalPluginSettingOperation = id === '' || id === section.searchBase
                ? { op: 'unset', path: ['searchProvider'] }
                : { op: 'set', path: ['searchProvider'], value: id }
              await this.applyMutation(section.namespace, [operation], section.revision)
            },
          })
        },
      })
      const fetchEntries: ChoiceOption[] = []
      if (section.fetchBase === undefined) {
        fetchEntries.push({ id: '', label: t('plugins.web.automatic') })
      }
      for (const option of section.fetchOptions) {
        fetchEntries.push({ id: option.id, label: providerLabel(option.id, section.fetchOptions) })
      }
      rows.push({
        kind: 'choice',
        id: 'fetchProvider',
        label: t('plugins.web.fetchProvider'),
        value: section.fetchProvider === undefined
          ? t('plugins.web.automatic')
          : providerLabel(section.fetchProvider, section.fetchOptions),
        perform: () => {
          this.openChoice({
            title: t('plugins.web.fetchProvider'),
            options: fetchEntries,
            selectedId: section.fetchProvider ?? '',
            cursor: Math.max(0, fetchEntries.findIndex(option => option.id === (section.fetchProvider ?? ''))),
            onPick: async (id) => {
              const operation: TerminalPluginSettingOperation = id === '' || id === section.fetchBase
                ? { op: 'unset', path: ['fetchProvider'] }
                : { op: 'set', path: ['fetchProvider'], value: id }
              await this.applyMutation(section.namespace, [operation], section.revision)
            },
          })
        },
      })
      const api = section.api
      if (section.searchProvider === 'deepseek-search-api' && api !== undefined) {
        rows.push({
          kind: 'number',
          id: 'count',
          label: t('plugins.web.count'),
          value: String(api.count),
          perform: () => {
            this.editNumber({
              title: t('plugins.web.count'),
              initial: api.count,
              min: 1,
              max: 50,
              namespace: api.namespace,
              path: ['count'],
              revision: api.revision,
            })
          },
        })
        rows.push({
          kind: 'choice',
          id: 'searchBilling',
          label: t('plugins.web.searchBilling'),
          value: api.searchBillingLocked
            ? `${billingLabel(api.searchBilling)} · ${t('plugins.web.billingLocked')}`
            : billingLabel(api.searchBilling),
          ...(api.searchBillingLocked
            ? {}
            : {
                perform: () => {
                  const options: ChoiceOption[] = [
                    { id: 'auto', label: billingLabel('auto') },
                    { id: 'account', label: billingLabel('account') },
                    { id: 'api-key', label: billingLabel('api-key') },
                  ]
                  this.openChoice({
                    title: t('plugins.web.searchBilling'),
                    options,
                    selectedId: api.searchBilling,
                    cursor: Math.max(0, options.findIndex(option => option.id === api.searchBilling)),
                    onPick: async (id) => {
                      const operation: TerminalPluginSettingOperation = id === api.searchBillingBase
                        ? { op: 'unset', path: ['searchBilling'] }
                        : { op: 'set', path: ['searchBilling'], value: id }
                      await this.applyMutation(api.namespace, [operation], api.revision)
                    },
                  })
                },
              }),
        })
      }
      if (section.fetchProvider === 'deepseek-fetch-api' && api !== undefined) {
        rows.push({
          kind: 'choice',
          id: 'fetchBilling',
          label: t('plugins.web.fetchBilling'),
          value: api.fetchBillingLocked
            ? `${billingLabel(api.fetchBilling)} · ${t('plugins.web.billingLocked')}`
            : billingLabel(api.fetchBilling),
          ...(api.fetchBillingLocked
            ? {}
            : {
                perform: () => {
                  const options: ChoiceOption[] = [
                    { id: 'auto', label: billingLabel('auto') },
                    { id: 'account', label: billingLabel('account') },
                    { id: 'api-key', label: billingLabel('api-key') },
                  ]
                  this.openChoice({
                    title: t('plugins.web.fetchBilling'),
                    options,
                    selectedId: api.fetchBilling,
                    cursor: Math.max(0, options.findIndex(option => option.id === api.fetchBilling)),
                    onPick: async (id) => {
                      const operation: TerminalPluginSettingOperation = id === api.fetchBillingBase
                        ? { op: 'unset', path: ['fetchBilling'] }
                        : { op: 'set', path: ['fetchBilling'], value: id }
                      await this.applyMutation(api.namespace, [operation], api.revision)
                    },
                  })
                },
              }),
        })
      }
      if (section.searchProvider === 'deepseek-official' && section.legacy !== undefined) {
        const legacy = section.legacy
        rows.push({
          kind: 'number',
          id: 'maxUses',
          label: t('plugins.web.legacyMaxUses'),
          value: String(legacy.maxUses),
          perform: () => {
            this.editNumber({
              title: t('plugins.web.legacyMaxUses'),
              initial: legacy.maxUses,
              min: 1,
              namespace: legacy.namespace,
              path: ['maxUses'],
              revision: legacy.revision,
            })
          },
        })
      }
      return rows
    }
    if (group === 'agent-loop') {
      const section = snap.agentLoop
      if (section === undefined) return rows
      rows.push({
        kind: 'number',
        id: 'maxParallelToolCalls',
        label: t('plugins.agentLoop.maxParallel'),
        value: String(section.maxParallelToolCalls),
        perform: () => {
          this.editNumber({
            title: t('plugins.agentLoop.maxParallel'),
            initial: section.maxParallelToolCalls,
            min: 1,
            namespace: section.namespace,
            path: ['maxParallelToolCalls'],
            revision: section.revision,
          })
        },
      })
      return rows
    }
    if (group === 'shell') {
      const section = snap.shell
      if (section === undefined) return rows
      rows.push({
        kind: 'number',
        id: 'timeoutMs',
        label: t('plugins.shell.timeout'),
        value: String(section.timeoutMs),
        perform: () => {
          this.editNumber({
            title: t('plugins.shell.timeout'),
            initial: section.timeoutMs,
            min: 1,
            namespace: section.namespace,
            path: ['timeoutMs'],
            revision: section.revision,
          })
        },
      })
      rows.push({
        kind: 'number',
        id: 'maxOutputBytes',
        label: t('plugins.shell.maxOutput'),
        value: String(section.maxOutputBytes),
        perform: () => {
          this.editNumber({
            title: t('plugins.shell.maxOutput'),
            initial: section.maxOutputBytes,
            min: 1,
            namespace: section.namespace,
            path: ['maxOutputBytes'],
            revision: section.revision,
          })
        },
      })
      return rows
    }
    const cua = snap.cua
    if (cua === undefined) return rows
    rows.push({
      kind: 'toggle',
      id: 'enabled',
      label: t('plugins.cua.enable'),
      value: t(cua.enabled ? 'plugins.value.on' : 'plugins.value.off'),
      perform: () => this.toggleBoolean(cua.namespace, ['enabled'], cua.enabled, cua.revision),
    })
    if (!cua.enabled) return rows
    const status = cua.status
    if (cua.statusError !== undefined) {
      rows.push({
        kind: 'info',
        id: 'permissions',
        label: t('plugins.cua.permissions'),
        value: t('plugins.cua.statusFailed', { reason: cua.statusError }),
      })
    } else if (status?.platform === 'darwin') {
      const permissionRow = (
        id: 'accessibility' | 'screenRecording',
        label: string,
        allowed: boolean,
      ): FieldRow => ({
        kind: 'permission',
        id,
        label,
        value: t(allowed ? 'plugins.cua.allowed' : 'plugins.cua.notAllowed'),
        permission: id,
        // The official panel requests a missing permission and opens System
        // Settings for an allowed one so the user can revoke or review it.
        perform: () => this.cuaPermissionAction(id, allowed),
      })
      rows.push(permissionRow('accessibility', t('plugins.cua.permission.accessibility'), status.accessibility))
      rows.push(permissionRow('screenRecording', t('plugins.cua.permission.screenRecording'), status.screenRecording))
      const helper = status.applicationName ?? status.helperName
      if (helper !== undefined) {
        rows.push({
          kind: 'info',
          id: 'helper',
          label: t('plugins.cua.helper'),
          value: helper,
        })
      }
    } else if (status?.platform === 'windows') {
      const desktop = status.sessionLocked === null
        ? t('plugins.cua.windowsUnknown')
        : t(status.sessionLocked ? 'plugins.cua.windowsLocked' : 'plugins.cua.windowsUnlocked')
      rows.push({
        kind: 'info',
        id: 'windows-desktop',
        label: t('plugins.cua.windowsDesktop'),
        value: desktop,
      })
      rows.push({
        kind: 'info',
        id: 'windows-capture',
        label: t('plugins.cua.windowsCapture'),
        value: t(status.captureAvailable
          ? 'plugins.cua.windowsCaptureAvailable'
          : 'plugins.cua.windowsCaptureUnavailable'),
      })
      if (status.helperName !== undefined) {
        rows.push({
          kind: 'info',
          id: 'helper',
          label: t('plugins.cua.helper'),
          value: status.helperName,
        })
      }
    } else {
      rows.push({
        kind: 'info',
        id: 'permissions',
        label: t('plugins.cua.permissions'),
        value: t('plugins.cua.unknown'),
      })
    }
    if (cua.systemInputSupported) {
      const state = t(cua.blockSystemInput ? 'plugins.value.off' : 'plugins.value.on')
      rows.push({
        kind: 'toggle',
        id: 'allowSystemInput',
        label: t('plugins.cua.allowSystemInput'),
        value: cua.systemInputWritable ? state : `${state} · ${t('plugins.cua.fixedByProvider')}`,
        ...(cua.systemInputWritable && snap.writable
          ? {
              perform: () => this.toggleBoolean(cua.namespace, ['blockSystemInput'], cua.blockSystemInput, cua.revision),
            }
          : {}),
      })
    }
    rows.push({
      kind: 'toggle',
      id: 'showPreview',
      label: t('plugins.cua.showPreview'),
      value: t(cua.blockPreview ? 'plugins.value.off' : 'plugins.value.on'),
      perform: () => this.toggleBoolean(cua.namespace, ['blockPreview'], cua.blockPreview, cua.revision),
    })
    rows.push({
      kind: 'toggle',
      id: 'showAnimations',
      label: t('plugins.cua.showAnimations'),
      value: t(cua.blockAnimations ? 'plugins.value.off' : 'plugins.value.on'),
      perform: () => this.toggleBoolean(cua.namespace, ['blockAnimations'], cua.blockAnimations, cua.revision),
    })
    return rows
  }

  private modelRoutes(): readonly TerminalSubagentModelOption[] {
    return this.snapshot.subagentModels?.options ?? []
  }

  private setModelDraft(next: ModelDraft): void {
    this.modelDraft = next
  }

  private toggleModelDraftEnabled(): void {
    const draft = this.modelDraft
    if (draft === undefined) return
    this.setModelDraft({ ...draft, enabled: !draft.enabled, dirty: true })
    this.clearStatus()
    this.repaint()
  }

  private toggleDraftModel(route: TerminalSubagentModelRoute): void {
    const draft = this.modelDraft
    if (draft === undefined) return
    const key = routeKey(route)
    const allowed = draft.allowedModels.some(item => routeKey(item) === key)
      ? draft.allowedModels.filter(item => routeKey(item) !== key)
      : [...draft.allowedModels, { provider: route.provider, model: route.model }]
    this.setModelDraft({ ...draft, allowedModels: allowed, dirty: true })
    this.clearStatus()
    this.repaint()
  }

  private chooseDefaultModel(): void {
    const draft = this.modelDraft
    const section = this.snapshot.subagentModels
    if (draft === undefined || section === undefined) return
    const options: Array<ChoiceOption & { route?: TerminalSubagentModelRoute }> = [
      { id: '', label: t('plugins.subagent.inherit') },
      ...section.options.map(option => ({
        id: routeKey(option),
        label: modelLabel(option),
        route: { provider: option.provider, model: option.model },
      })),
    ]
    const selectedId = draft.defaultModel === undefined ? '' : routeKey(draft.defaultModel)
    this.openChoice({
      title: t('plugins.subagent.defaultModel'),
      options,
      selectedId,
      cursor: Math.max(0, options.findIndex(option => option.id === selectedId)),
      onPick: (id) => {
        if (id === '') {
          this.setModelDraft({ ...draft, defaultModel: undefined, dirty: true })
        } else {
          const picked = options.find(option => option.id === id)
          if (picked?.route === undefined) return
          this.setModelDraft({ ...draft, defaultModel: picked.route, dirty: true })
        }
        this.clearStatus()
        this.repaint()
      },
    })
  }

  private async saveModelDraft(): Promise<void> {
    const section = this.snapshot.subagentModels
    const draft = this.modelDraft
    if (section === undefined || draft === undefined || !draft.dirty || this.busy) {
      if (draft !== undefined && !draft.dirty) return
      return
    }
    if (!this.snapshot.writable) {
      this.error = t('plugins.readOnly')
      this.notice = undefined
      this.repaint()
      return
    }
    if (draft.enabled && draft.allowedModels.length === 0) {
      this.error = t('plugins.subagent.needModel')
      this.notice = undefined
      this.repaint()
      return
    }
    await this.withBusy(async () => {
      const operations: TerminalPluginSettingOperation[] = [
        { op: 'set', path: ['enabled'], value: draft.enabled },
        {
          op: 'set',
          path: ['allowedModels'],
          value: draft.allowedModels.map(route => ({ provider: route.provider, model: route.model })),
        },
        draft.defaultModel === undefined
          ? { op: 'unset', path: ['defaultModel'] }
          : {
              op: 'set',
              path: ['defaultModel'],
              value: { provider: draft.defaultModel.provider, model: draft.defaultModel.model },
            },
      ]
      await this.options.mutate(section.namespace, operations, draft.revision)
      await this.reload()
      this.modelDraft = this.modelDraftOfSnapshot()
      this.notice = t('plugins.status.saved')
    })
  }

  private footer(hint: string): string[] {
    const s = this.styles
    const lines: string[] = []
    if (this.error !== undefined) lines.push(s.error(this.error))
    else if (this.busy) lines.push(s.dim(t('plugins.status.busy')))
    else if (this.notice !== undefined) lines.push(s.ok(this.notice))
    lines.push(s.dim(hint))
    return lines
  }

  private renderList(inner: number, rows: number): string[] {
    const s = this.styles
    const groups = this.groups()
    if (groups.length === 0) return [s.dim(t('plugins.empty'))]
    this.listCursor = Math.min(this.listCursor, groups.length - 1)
    const body: string[] = [s.dim(t('plugins.builtIn')), '']
    const capacity = Math.max(2, Math.floor((rows - 6) / 3))
    const start = Math.max(0, Math.min(this.listCursor - Math.floor(capacity / 2), groups.length - capacity))
    for (const [offset, group] of groups.slice(start, start + capacity).entries()) {
      const index = start + offset
      const selected = index === this.listCursor
      const arrow = selected ? s.accent('→ ') : '  '
      const status = group.id === 'cua' && this.snapshot.cua !== undefined
        ? `  ${t(this.snapshot.cua.enabled ? 'plugins.value.on' : 'plugins.value.off')}`
        : ''
      const title = selected ? s.accent(group.title) : group.title
      body.push(truncateToWidth(`${arrow}${title}${status === '' ? '' : s.dim(status)}`, inner, '…'))
      body.push(truncateToWidth(`${s.dim('  ')}${s.dim(group.description)}`, inner, '…'))
    }
    if (groups.length > capacity) body.push(s.dim(`  (${this.listCursor + 1}/${groups.length})`))
    return body
  }

  private renderDetail(group: GroupId, inner: number, rows: number): string[] {
    const s = this.styles
    const def = this.groups().find(candidate => candidate.id === group)
    const fields = this.detailRows(group)
    this.detailCursor = fields.length === 0 ? 0 : Math.min(this.detailCursor, fields.length - 1)
    const body: string[] = []
    if (def !== undefined) {
      body.push(s.dim(truncateToWidth(def.description, inner, '…')))
      if (group === 'cua' && this.snapshot.cua?.enabled !== true) {
        body.push(s.dim(truncateToWidth(t('plugins.cua.needEnable'), inner, '…')))
      }
      body.push('')
    }
    if (fields.length === 0) {
      body.push(s.dim(t('plugins.empty')))
      return body
    }
    const capacity = Math.max(3, rows - 4 - body.length)
    const start = Math.max(0, Math.min(this.detailCursor - Math.floor(capacity / 2), fields.length - capacity))
    for (const [offset, field] of fields.slice(start, start + capacity).entries()) {
      const index = start + offset
      const selected = index === this.detailCursor
      body.push(rowLine(selected, field.label, field.value, inner, s))
    }
    if (fields.length > capacity) body.push(s.dim(`  (${this.detailCursor + 1}/${fields.length})`))
    return body
  }

  private renderModels(inner: number, rows: number): string[] {
    const s = this.styles
    const section = this.snapshot.subagentModels
    const draft = this.modelDraft
    if (section === undefined || draft === undefined) return [s.dim(t('plugins.subagent.unavailable'))]
    const options = this.modelRoutes()
    const total = 2 + options.length
    this.modelCursor = Math.min(this.modelCursor, total - 1)
    const body: string[] = []
    if (draft.enabled && draft.allowedModels.length === 0) {
      body.push(s.warn(truncateToWidth(t('plugins.subagent.needModel'), inner, '…')))
    }
    body.push(s.dim(truncateToWidth(t('plugins.subagent.description'), inner, '…')))
    body.push('')
    const capacity = Math.max(3, rows - 4 - body.length)
    const start = Math.max(0, Math.min(this.modelCursor - Math.floor(capacity / 2), total - capacity))
    const allowedKeys = new Set(draft.allowedModels.map(routeKey))
    for (let index = start; index < Math.min(total, start + capacity); index += 1) {
      const selected = index === this.modelCursor
      if (index === 0) {
        body.push(rowLine(selected, t('plugins.subagent.modelSelection'),
          t(draft.enabled ? 'plugins.value.on' : 'plugins.value.off'), inner, s))
      } else if (index === 1) {
        const label = draft.defaultModel === undefined
          ? t('plugins.subagent.inherit')
          : modelLabel({
              ...draft.defaultModel,
              providerName: draft.defaultModel.provider,
              modelName: draft.defaultModel.model,
              available: true,
            })
        body.push(rowLine(selected, t('plugins.subagent.defaultModel'), label, inner, s))
      } else {
        const option = options[index - 2]
        if (option === undefined) continue
        const checked = allowedKeys.has(routeKey(option))
        const check = checked ? s.ok('✓ ') : '  '
        const arrow = selected ? s.accent('→ ') : '  '
        const label = modelLabel(option)
        const shown = selected ? s.accent(label) : label
        body.push(truncateToWidth(`${arrow}${check}${shown}`, inner, '…'))
      }
    }
    if (total > capacity) body.push(s.dim(`  (${this.modelCursor + 1}/${total})`))
    return body
  }

  private renderChoice(inner: number, rows: number): string[] {
    const s = this.styles
    const choice = this.choice
    if (choice === undefined) return []
    const entries = choice.options
    if (entries.length === 0) return [s.dim(t('plugins.empty'))]
    choice.cursor = Math.max(0, Math.min(choice.cursor, entries.length - 1))
    const body: string[] = [s.accent(s.bold(truncateToWidth(choice.title, inner, '…'))), '']
    const capacity = Math.max(3, rows - 4 - body.length - 1)
    const start = Math.max(0, Math.min(choice.cursor - Math.floor(capacity / 2), entries.length - capacity))
    for (const [offset, option] of entries.slice(start, start + capacity).entries()) {
      const index = start + offset
      const selected = index === choice.cursor
      const current = option.id === choice.selectedId
      const arrow = selected ? s.accent('→ ') : '  '
      const mark = current ? s.ok('✓ ') : '  '
      const label = selected ? s.accent(option.label) : option.label
      body.push(truncateToWidth(`${arrow}${mark}${label}`, inner, '…'))
    }
    if (entries.length > capacity) body.push(s.dim(`  (${choice.cursor + 1}/${entries.length})`))
    return body
  }

  private renderEdit(inner: number): string[] {
    const s = this.styles
    const edit = this.editing
    if (edit === undefined) return []
    const body: string[] = [s.dim(truncateToWidth(edit.hint, inner, '…')), '']
    for (const line of edit.input.render(Math.max(4, inner))) {
      body.push(truncateToWidth(line, inner, '…'))
    }
    if (edit.error !== undefined) {
      body.push('')
      body.push(s.error(truncateToWidth(edit.error, inner, '…')))
    }
    return body
  }

  private titleOf(): string {
    if (this.editing !== undefined) return `${t('plugins.title')} › ${this.editing.title}`
    if (this.choice !== undefined) return `${t('plugins.title')} › ${this.choice.title}`
    if (this.page === 'list') return t('plugins.title')
    if (this.page === 'subagent-models') {
      return `${t('plugins.title')} › ${t('plugins.subagent.title')} › ${t('plugins.subagent.models')}`
    }
    return `${t('plugins.title')} › ${this.groupTitle(this.page)}`
  }

  private footerHint(): string {
    if (this.editing !== undefined) return t('plugins.footer.edit')
    if (this.choice !== undefined) return t('plugins.footer.choice')
    if (this.page === 'list') return t('plugins.footer.list')
    if (this.page === 'subagent-models') return t('plugins.footer.models')
    if (this.page === 'cua') return t('plugins.footer.cua')
    return t('plugins.footer.detail')
  }

  render(width: number): string[] {
    const s = this.styles
    const inner = Math.max(4, width - 4)
    const rows = this.options.rows()
    const footer = this.footer(this.footerHint())
    let body: string[]
    if (this.editing !== undefined) body = this.renderEdit(inner)
    else if (this.choice !== undefined) body = this.renderChoice(inner, rows)
    else if (this.page === 'list') body = this.renderList(inner, rows)
    else if (this.page === 'subagent-models') body = this.renderModels(inner, rows)
    else body = this.renderDetail(this.page, inner, rows)
    if (!this.snapshot.writable && this.editing === undefined && this.choice === undefined) {
      body.push(s.dim(truncateToWidth(t('plugins.readOnly'), inner, '…')))
    }
    return panel(width, this.titleOf(), body, footer, {
      color: this.options.color,
      maxBodyRows: Math.max(2, rows - 5 - footer.length),
    })
  }

  private submitEdit(): void {
    const edit = this.editing
    if (edit === undefined) return
    const parsed = edit.parse(edit.input.getValue())
    if (parsed.kind === 'error') {
      edit.error = parsed.message
      this.repaint()
      return
    }
    this.editing = undefined
    this.repaint()
    void edit.submit(parsed.kind === 'unset' ? undefined : parsed.value)
  }

  private pickChoice(): void {
    const choice = this.choice
    if (choice === undefined) return
    const option = choice.options[choice.cursor]
    if (option === undefined) return
    this.choice = undefined
    this.repaint()
    void choice.onPick(option.id)
  }

  private handleListInput(data: string): void {
    const groups = this.groups()
    if (matchesKey(data, 'ctrl+c') || matchesKey(data, 'escape')) {
      this.options.onClose()
      return
    }
    if (listMove(data, 'up')) {
      if (groups.length > 0) this.listCursor = (this.listCursor - 1 + groups.length) % groups.length
      this.repaint()
      return
    }
    if (listMove(data, 'down')) {
      if (groups.length > 0) this.listCursor = (this.listCursor + 1) % groups.length
      this.repaint()
      return
    }
    if (matchesKey(data, 'enter')) {
      const group = groups[this.listCursor]
      if (group !== undefined) this.openGroup(group.id)
      return
    }
    if (data === 'r') void this.refresh()
  }

  private handleDetailInput(group: GroupId, data: string): void {
    const fields = this.detailRows(group)
    if (matchesKey(data, 'ctrl+c') || matchesKey(data, 'escape')) {
      this.back()
      return
    }
    if (listMove(data, 'up')) {
      if (fields.length > 0) this.detailCursor = (this.detailCursor - 1 + fields.length) % fields.length
      this.repaint()
      return
    }
    if (listMove(data, 'down')) {
      if (fields.length > 0) this.detailCursor = (this.detailCursor + 1) % fields.length
      this.repaint()
      return
    }
    const selected = fields[this.detailCursor]
    if (data === 'r') {
      void this.refresh()
      return
    }
    if (data === 'o' && selected?.kind === 'permission' && selected.permission !== undefined) {
      void this.cuaPermissionAction(selected.permission, true)
      return
    }
    if (matchesKey(data, 'enter') || (data === ' ' && selected?.kind === 'toggle')) {
      if (selected?.perform !== undefined) void selected.perform()
    }
  }

  private handleModelsInput(data: string): void {
    const section = this.snapshot.subagentModels
    const draft = this.modelDraft
    if (section === undefined || draft === undefined) {
      this.back()
      return
    }
    const options = this.modelRoutes()
    const total = 2 + options.length
    if (matchesKey(data, 'ctrl+c') || matchesKey(data, 'escape')) {
      this.back()
      return
    }
    if (listMove(data, 'up')) {
      this.modelCursor = (this.modelCursor - 1 + total) % total
      this.clearStatus()
      this.repaint()
      return
    }
    if (listMove(data, 'down')) {
      this.modelCursor = (this.modelCursor + 1) % total
      this.clearStatus()
      this.repaint()
      return
    }
    if (data === 's') {
      void this.saveModelDraft()
      return
    }
    if (matchesKey(data, 'enter') || data === ' ') {
      if (this.modelCursor === 0) {
        this.toggleModelDraftEnabled()
      } else if (this.modelCursor === 1) {
        this.chooseDefaultModel()
      } else {
        const option = options[this.modelCursor - 2]
        if (option !== undefined) this.toggleDraftModel(option)
      }
    }
  }

  /** Handle one key event from the dock panel host. */
  handleInput(data: string): void {
    if (this.busy) return
    if (this.editing !== undefined) {
      if (matchesKey(data, 'ctrl+c') || matchesKey(data, 'escape')) {
        this.editing = undefined
        this.clearStatus()
        this.repaint()
        return
      }
      if (matchesKey(data, 'enter')) {
        this.submitEdit()
        return
      }
      this.editing.input.handleInput(data)
      this.editing.error = undefined
      this.repaint()
      return
    }
    if (this.choice !== undefined) {
      const choice = this.choice
      if (matchesKey(data, 'ctrl+c') || matchesKey(data, 'escape')) {
        this.choice = undefined
        this.clearStatus()
        this.repaint()
        return
      }
      if (listMove(data, 'up')) {
        if (choice.options.length > 0) {
          choice.cursor = (choice.cursor - 1 + choice.options.length) % choice.options.length
        }
        this.repaint()
        return
      }
      if (listMove(data, 'down')) {
        if (choice.options.length > 0) choice.cursor = (choice.cursor + 1) % choice.options.length
        this.repaint()
        return
      }
      if (matchesKey(data, 'enter')) this.pickChoice()
      return
    }
    if (this.page === 'list') {
      this.handleListInput(data)
      return
    }
    if (this.page === 'subagent-models') {
      this.handleModelsInput(data)
      return
    }
    this.handleDetailInput(this.page, data)
  }

}
