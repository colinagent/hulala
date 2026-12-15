import { afterEach, expect, test } from 'bun:test'
import { visibleWidth } from '@earendil-works/pi-tui'
import { setActiveLanguage } from '../../src/tui/i18n/index.js'
import type {
  TerminalPluginSettingOperation,
  TerminalPluginSettings,
} from '../../src/tui/data/remote.js'
import { PluginSettingsOverlay } from '../../src/tui/view/overlays/pluginSettings.js'

afterEach(() => { setActiveLanguage('en') })

const plain = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\u001b\[[0-9;]*m/gu, ''))

function snapshot(): TerminalPluginSettings {
  return {
    writable: true,
    subagent: { namespace: 'subagent', revision: 0, maxDepth: 1, maxActiveSubagents: 8 },
    subagentModels: {
      namespace: 'subagent-model-selection-settings',
      revision: 2,
      enabled: false,
      allowedModels: [],
      options: [
        { provider: 'deepseek', model: 'chat', providerName: 'DeepSeek', modelName: 'Chat', available: true },
        { provider: 'deepseek', model: 'reasoner', providerName: 'DeepSeek', modelName: 'Reasoner', available: true },
      ],
    },
    web: {
      namespace: 'web',
      revision: 1,
      fetchProvider: 'http',
      fetchBase: 'http',
      searchOptions: [{ id: 'deepseek-search-api' }, { id: 'deepseek-official' }],
      fetchOptions: [{ id: 'http' }, { id: 'deepseek-fetch-api' }],
      api: {
        namespace: 'web-deepseek-api',
        revision: 3,
        count: 10,
        searchBilling: 'auto',
        fetchBilling: 'auto',
        searchBillingBase: 'auto',
        fetchBillingBase: 'auto',
        searchBillingLocked: false,
        fetchBillingLocked: false,
      },
      legacy: { namespace: 'web-search-deepseek', revision: 4, maxUses: 5 },
    },
    agentLoop: { namespace: 'agent-loop', revision: 0, maxParallelToolCalls: 10 },
    shell: { namespace: 'bash-sandbox', revision: 0, timeoutMs: 60_000, maxOutputBytes: 64_000 },
    cua: {
      namespace: 'ui-cua',
      revision: 0,
      enabled: false,
      blockSystemInput: true,
      blockPreview: false,
      blockAnimations: false,
      systemInputSupported: true,
      systemInputWritable: true,
    },
  }
}

interface Harness {
  overlay: PluginSettingsOverlay
  current: TerminalPluginSettings
  mutations: Array<{ namespace: string; ops: readonly TerminalPluginSettingOperation[]; revision: number }>
  permissions: string[]
  closed: number
}

function harness(options: {
  initial?: TerminalPluginSettings
  load?: () => Promise<TerminalPluginSettings>
  mutate?: (namespace: string, ops: readonly TerminalPluginSettingOperation[], revision: number) => Promise<void>
} = {}): Harness {
  setActiveLanguage('en')
  const current = options.initial ?? snapshot()
  const mutations: Harness['mutations'] = []
  const permissions: string[] = []
  let closed = 0
  const overlay = new PluginSettingsOverlay({
    color: false,
    rows: () => 30,
    snapshot: current,
    load: options.load ?? (async () => current),
    mutate: options.mutate ?? (async (namespace, ops, revision) => {
      mutations.push({ namespace, ops, revision })
    }),
    requestCuaPermission: async (permission) => { permissions.push(permission) },
    openCuaSettings: async (permission) => { permissions.push(`open:${permission}`) },
    redraw: () => undefined,
    onClose: () => { closed += 1 },
  })
  return {
    overlay,
    current,
    mutations,
    permissions,
    get closed() { return closed },
  }
}

const tick = async (): Promise<void> => { await new Promise(resolve => setTimeout(resolve, 0)) }
const render = (h: Harness, width = 84): string[] => plain(h.overlay.render(width))

test('the page lists the built-in plugin settings and closes from the list', () => {
  const h = harness()
  const text = render(h).join('\n')
  for (const title of ['Subagent', 'Web search and fetch', 'Agent loop', 'Shell', 'Computer use']) {
    expect(text).toContain(title)
  }
  expect(text).toContain('Built-in plugin settings')
  expect(text).toContain('Off')
  h.overlay.handleInput('\u001b')
  expect(h.closed).toBe(1)
})

test('Computer use toggles through the Host settings and shows macOS permission status', async () => {
  let current = snapshot()
  const h = harness({
    initial: current,
    load: async () => current,
    mutate: async (namespace, ops, revision) => {
      h.mutations.push({ namespace, ops, revision })
      if (namespace === 'ui-cua' && ops[0]?.op === 'set' && ops[0].path[0] === 'enabled') {
        current = {
          ...current,
          cua: {
            ...current.cua!,
            revision: 1,
            enabled: true,
            status: { platform: 'darwin', accessibility: false, screenRecording: false, applicationName: 'DSH Computer Use.app' },
          },
        }
      }
    },
  })
  for (let i = 0; i < 4; i += 1) h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  expect(render(h).join('\n')).toContain('Enable computer use')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations).toEqual([{
    namespace: 'ui-cua',
    ops: [{ op: 'set', path: ['enabled'], value: true }],
    revision: 0,
  }])
  const enabledText = render(h).join('\n')
  expect(enabledText).toContain('Accessibility')
  expect(enabledText).toContain('Screen Recording')
  expect(enabledText).toContain('DSH Computer Use.app')
  // Move to Accessibility and request its native permission guide.
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.permissions).toEqual(['accessibility'])
  // `o` opens System Settings for the same permission row.
  h.overlay.handleInput('o')
  await tick()
  expect(h.permissions).toEqual(['accessibility', 'open:accessibility'])
})

test('Computer use preference toggles write the inverted block flag', async () => {
  const base = snapshot()
  const initial: TerminalPluginSettings = {
    ...base,
    cua: {
      ...base.cua!,
      enabled: true,
      status: { platform: 'darwin', accessibility: false, screenRecording: false, applicationName: 'DSH Computer Use.app' },
    },
  }
  let current = initial
  const h = harness({
    initial: current,
    load: async () => current,
    mutate: async (namespace, ops, revision) => {
      h.mutations.push({ namespace, ops, revision })
      const operation = ops[0]
      if (namespace !== 'ui-cua' || operation?.op !== 'set') return
      const field = operation.path[0] as 'blockSystemInput' | 'blockPreview' | 'blockAnimations'
      current = {
        ...current,
        cua: { ...current.cua!, revision: current.cua!.revision + 1, [field]: operation.value },
      }
    },
  })
  for (let i = 0; i < 4; i += 1) h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  // Enable, Accessibility, Screen Recording, Helper, then Allow requests.
  for (let i = 0; i < 4; i += 1) h.overlay.handleInput('\u001b[B')
  expect(render(h).join('\n')).toContain('Off')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations[0]).toEqual({
    namespace: 'ui-cua',
    ops: [{ op: 'set', path: ['blockSystemInput'], value: false }],
    revision: 0,
  })
  expect(render(h).join('\n')).toContain('On')
  // Show live previews starts on (blockPreview false), so it flips to true.
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations[1]).toEqual({
    namespace: 'ui-cua',
    ops: [{ op: 'set', path: ['blockPreview'], value: true }],
    revision: 1,
  })
  // Show operation animations starts on (blockAnimations false), so it flips to true.
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations[2]).toEqual({
    namespace: 'ui-cua',
    ops: [{ op: 'set', path: ['blockAnimations'], value: true }],
    revision: 2,
  })
})

test('an allowed permission opens System Settings while a missing one requests permission', async () => {
  const base = snapshot()
  const initial: TerminalPluginSettings = {
    ...base,
    cua: {
      ...base.cua!,
      enabled: true,
      status: { platform: 'darwin', accessibility: true, screenRecording: false, applicationName: 'DSH Computer Use.app' },
    },
  }
  const h = harness({ initial })
  for (let i = 0; i < 4; i += 1) h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.permissions).toEqual(['open:accessibility'])
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.permissions).toEqual(['open:accessibility', 'screenRecording'])
})

test('Allow requests stays read-only when the native provider pins the policy', async () => {
  const base = snapshot()
  const initial: TerminalPluginSettings = {
    ...base,
    cua: {
      ...base.cua!,
      enabled: true,
      blockSystemInput: true,
      systemInputWritable: false,
      status: { platform: 'darwin', accessibility: false, screenRecording: false, applicationName: 'DSH Computer Use.app' },
    },
  }
  const h = harness({ initial })
  for (let i = 0; i < 4; i += 1) h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  for (let i = 0; i < 4; i += 1) h.overlay.handleInput('\u001b[B')
  const text = render(h).join('\n')
  expect(text).toContain('Off · fixed by provider config')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations).toEqual([])
})

test('web provider menus keep Automatic and clear an override equal to the composed provider', async () => {
  const base = snapshot()
  let current: TerminalPluginSettings = {
    ...base,
    web: { ...base.web!, fetchProvider: 'deepseek-fetch-api' },
  }
  const h = harness({
    initial: current,
    load: async () => current,
    mutate: async (namespace, ops, revision) => {
      h.mutations.push({ namespace, ops, revision })
      const operation = ops[0]
      if (namespace !== 'web' || operation === undefined) return
      const field = operation.path[0] as 'searchProvider' | 'fetchProvider'
      const web = { ...current.web!, revision: current.web!.revision + 1 }
      if (operation.op === 'unset') delete web[field]
      else web[field] = String(operation.value)
      current = { ...current, web }
    },
  })
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  // Search starts Automatic; pick DeepSeek Search API and then return to Automatic.
  h.overlay.handleInput('\r')
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations[0]).toEqual({
    namespace: 'web',
    ops: [{ op: 'set', path: ['searchProvider'], value: 'deepseek-search-api' }],
    revision: 1,
  })
  h.overlay.handleInput('\r')
  expect(render(h).join('\n')).toContain('Automatic')
  h.overlay.handleInput('\u001b[A')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations[1]).toEqual({
    namespace: 'web',
    ops: [{ op: 'unset', path: ['searchProvider'] }],
    revision: 2,
  })
  // Fetch is composed as http; picking that same provider clears the override.
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  h.overlay.handleInput('\u001b[A')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations[2]).toEqual({
    namespace: 'web',
    ops: [{ op: 'unset', path: ['fetchProvider'] }],
    revision: 3,
  })
})

test('Subagent model selection stages enablement, routes and default before one save', async () => {
  const h = harness()
  // Subagent is the first card: open it, then its model selection row.
  h.overlay.handleInput('\r')
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  // Turning it on with no allowed routes refuses the save.
  h.overlay.handleInput('\r')
  h.overlay.handleInput('s')
  expect(render(h).join('\n')).toContain('Select at least one allowed model')
  expect(h.mutations).toEqual([])
  // Allow the first model route.
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  // Choose that route as the default model.
  h.overlay.handleInput('\u001b[A')
  h.overlay.handleInput('\r')
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  h.overlay.handleInput('s')
  await tick()
  expect(h.mutations).toHaveLength(1)
  expect(h.mutations[0]).toEqual({
    namespace: 'subagent-model-selection-settings',
    revision: 2,
    ops: [
      { op: 'set', path: ['enabled'], value: true },
      { op: 'set', path: ['allowedModels'], value: [{ provider: 'deepseek', model: 'chat' }] },
      { op: 'set', path: ['defaultModel'], value: { provider: 'deepseek', model: 'chat' } },
    ],
  })
})

test('web provider selection reveals provider fields and edits count with revision fencing', async () => {
  let current = snapshot()
  const h = harness({
    initial: current,
    load: async () => current,
    mutate: async (namespace, ops, revision) => {
      h.mutations.push({ namespace, ops, revision })
      if (namespace === 'web' && ops[0]?.op === 'set' && ops[0].path[0] === 'searchProvider') {
        current = {
          ...current,
          web: { ...current.web!, revision: 2, searchProvider: 'deepseek-search-api' },
        }
      } else if (namespace === 'web-deepseek-api' && ops[0]?.op === 'set' && ops[0].path[0] === 'count') {
        current = {
          ...current,
          web: { ...current.web!, api: { ...current.web!.api!, revision: 4, count: 25 } },
        }
      }
    },
  })
  // Web is the second card.
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  // Search provider menu: Automatic → DeepSeek Search API.
  h.overlay.handleInput('\r')
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations[0]).toEqual({
    namespace: 'web',
    revision: 1,
    ops: [{ op: 'set', path: ['searchProvider'], value: 'deepseek-search-api' }],
  })
  const text = render(h).join('\n')
  expect(text).toContain('Results per search')
  expect(text).toContain('Search billing')
  // Move to Results per search, clear the field and enter 25.
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  h.overlay.handleInput('\u0015')
  for (const char of '25') h.overlay.handleInput(char)
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations[1]).toEqual({
    namespace: 'web-deepseek-api',
    revision: 3,
    ops: [{ op: 'set', path: ['count'], value: 25 }],
  })
})

test('number validation rejects non-integers and range violations before writing', async () => {
  const h = harness()
  // Agent loop is the third card.
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\u001b[B')
  h.overlay.handleInput('\r')
  h.overlay.handleInput('\r')
  h.overlay.handleInput('\u0015')
  for (const char of '0') h.overlay.handleInput(char)
  h.overlay.handleInput('\r')
  expect(render(h).join('\n')).toContain('at least 1')
  expect(h.mutations).toEqual([])
  h.overlay.handleInput('\u0015')
  for (const char of 'abc') h.overlay.handleInput(char)
  h.overlay.handleInput('\r')
  expect(render(h).join('\n')).toContain('whole number')
  expect(h.mutations).toEqual([])
  h.overlay.handleInput('\u0015')
  h.overlay.handleInput('\r')
  await tick()
  expect(h.mutations).toEqual([{
    namespace: 'agent-loop',
    revision: 0,
    ops: [{ op: 'unset', path: ['maxParallelToolCalls'] }],
  }])
})

test('the page never paints past a narrow terminal', () => {
  const h = harness({ initial: snapshot() })
  for (const width of [84, 60, 44, 34]) {
    for (const line of h.overlay.render(width)) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(width)
    }
  }
  // Edit and choice surfaces keep the same bound.
  h.overlay.handleInput('\r')
  h.overlay.handleInput('\r')
  for (const width of [84, 44, 34]) {
    for (const line of h.overlay.render(width)) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(width)
    }
  }
  h.overlay.handleInput('\u001b')
  h.overlay.handleInput('\u001b\u001b')
  // Computer use's permission label is long; its detail page stays in bounds too.
  const cua = harness({ initial: snapshot() })
  for (let i = 0; i < 4; i += 1) cua.overlay.handleInput('\u001b[B')
  cua.overlay.handleInput('\r')
  cua.overlay.handleInput('\r')
  for (const width of [84, 60, 44, 34]) {
    for (const line of cua.overlay.render(width)) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(width)
    }
  }
})
