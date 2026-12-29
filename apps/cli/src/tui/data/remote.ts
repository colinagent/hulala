/**
 * DSH Remote client and transport-neutral contracts.
 *
 * The client never imports Cordis, the Host, or DSH directly: it consumes this
 * narrow backend. The real attachment maps Host frames into these contracts,
 * and the interactive surface can be tested with a fake Host.
 *
 * @module hulala-cli/tui/data/remote
 */
import { Context } from '@deepseek-ai/cordis'
import { apply as gatewayClient } from '@deepseek-ai/dsh-api-gateway/client'
import type {} from '@deepseek-ai/dsh-api-remotes/types'
import type { PromptContentPart, SessionControlFrame, SessionFollowFrame, SessionPromptRequest, SessionSelectModelRequest, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/types'
import type { ModelCatalog } from '@deepseek-ai/dsh-api-settings-controller/types'
import SessionRemote from '@deepseek-ai/dsh-api-session-controller/remote'
import SettingsRemote from '@deepseek-ai/dsh-api-settings-controller/remote'
import WorkspaceRemote from '@deepseek-ai/dsh-api-workspace-controller/remote'
import type { WorkspaceCreateRequest } from '@deepseek-ai/dsh-api-workspace-controller/types'
import { installConnection, type ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import CommandsRemote from '@deepseek-ai/dsh-commands/remote'
import CuaRemote from '@deepseek-ai/dsh-cua/remote'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands/types'
import type { AssistantStreamRecord, LlmConfigurableProvider } from '@deepseek-ai/dsh-llm'
import { expandAssistantStream } from '@deepseek-ai/dsh-llm'
import LlmRemote from '@deepseek-ai/dsh-llm/remote'
import PermissionPresetsRemote from '@deepseek-ai/dsh-permission-presets/remote'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import TerminalRemote from '@deepseek-ai/dsh-api-terminal-controller/remote'
import type { TerminalFrame, TerminalInput } from '@deepseek-ai/dsh-api-terminal-controller/types'
import WorkspaceFilesRemote from '@deepseek-ai/dsh-api-workspace-files/remote'
import type { WorkspaceDirectoryListing, WorkspaceFileStat, WorkspaceFileText } from '@deepseek-ai/dsh-api-workspace-files/types'
import type {} from '@deepseek-ai/dsh-user-approval/types'
import type { AskUserQuestionAnswer } from '@deepseek-ai/dsh-user-questions'
import UserQuestionsRemote from '@deepseek-ai/dsh-user-questions/remote'
import WebRemote from '@deepseek-ai/dsh-web/remote'
import { exchangeConnection, type HostAttachment } from '../../hostAttach.js'
import { webSocketClass } from './websocket.js'
import { createEditorChannel, type EditorChannel } from './editorChannel.js'
import type { ToolImage } from './viewModel.js'
import { t } from '../i18n/index.js'

/** Host settings namespace that owns `defaultPreset` for new Sessions. */
const PERMISSION_SETTINGS_NS = 'permission'

/**
 * Session identity carried by a scoped Client Context.
 *
 * DSH's `createScope` writes the same kind of tag plus a listener filter, but
 * that lives in the web-only `./client` bundle (`window.__ModuleLoader__`),
 * which a Node terminal cannot import. `registerClient('agent')` only requires
 * `resolve(id)` to return the Context representing that id, so the terminal
 * mints the equivalent Context with Cordis primitives directly.
 */
const kAgentSession = Symbol('hulala.client.agentSession')

/** Read the Session identity carried by an Agent Context. */
function agentSessionOf(candidate: Context): string | undefined {
  return (candidate as Context & { [kAgentSession]?: string })[kAgentSession]
}

/** One non-subagent Session as presented by the Host. */
export interface TerminalSession {
  sessionId: string
  updatedAt: number
  running: boolean
  blank: boolean
  cwd?: string
  /** Normalized title from the `session/title` projection; absent until one lands. */
  title?: string
  model?: TerminalModel
  /** Effective permission preset from the `permissions` projection; absent until one lands. */
  permission?: string
  agentAvailable?: boolean
}

/**
 * One incremental change to the Host's Session list.
 *
 * The Host publishes `api-session/added` (a whole summary), `removed`,
 * `status`, and `activity`; the terminal keeps its one `sessions` array in step
 * with them instead of polling persistence.
 */
export type SessionListEvent =
  | { kind: 'added'; session: TerminalSession }
  | { kind: 'removed'; sessionId: string }
  | { kind: 'status'; sessionId: string; running: boolean }
  | { kind: 'activity'; sessionId: string; updatedAt: number }

/** Prompt-side and output buckets DSH folds over the whole log (`tokenUsage`). */
export interface TerminalTokenUsage {
  uncachedInputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  outputTokens: number
}

/** Decode timing DSH folds over the whole log (`sessionStats`). */
export interface TerminalSessionStats {
  decodeMs: number
  decodeTokens: number
}

/** Session-wide readings, all from the Host's own projections. */
export interface TerminalMetrics {
  /** Context occupancy of the next request (`contextPressure`). */
  contextTokens?: number
  contextLimit?: number
  /** Provider output tokens and their decode wall time (`sessionStats`). */
  decodeTokens?: number
  decodeMs?: number
  /** Prompt and output tokens over the whole log (`tokenUsage`). */
  totalTokens?: number
  /** Prompt-side input tokens over the whole log (`tokenUsage`). */
  promptTokens?: number
  /** Prompt tokens served from the provider cache (`tokenUsage`). */
  cacheReadTokens?: number
}

/** One selectable model route. */
export interface TerminalModel {
  provider: string
  model: string
  reasoningEffort?: string
}

/** One reasoning effort a model advertises. */
export interface TerminalThinkingLevel {
  id: string
  name: string
  /** Adapter-authored sentence for the level; absent when it has none. */
  description?: string
}

/** One provider group in the model catalog. */
export interface TerminalModelGroup {
  id: string
  name: string
  models: ReadonlyArray<{
    id: string
    name: string
    reasoning?: { efforts: ReadonlyArray<TerminalThinkingLevel>; defaultEffort?: string }
  }>
}

/**
 * One provider route `/login` can configure with a stored API key.
 *
 * The terminal never learns a secret back: only whether the route already
 * resolves a credential, and what kind of route it is.
 */
export interface TerminalProvider {
  id: string
  name: string
  /** The route is registered and can serve requests now. */
  active: boolean
  /** A stored or ambient credential currently resolves for the route. */
  configured: boolean
  /** Credential source layer when configured (`file` for the Host's store). */
  source?: string
  /** Route endpoint advertised by the adapter, shown while adding a key. */
  baseURL?: string
}

/** The Host's model catalog. */
export interface TerminalModelCatalog {
  default: TerminalModel
  groups: readonly TerminalModelGroup[]
  failures: ReadonlyArray<{ id: string; name: string; message: string }>
}

/** One selectable permission preset, as the Host catalog describes it. */
export interface TerminalPermissionPreset {
  /** Stable preset key (`read-only`, `workspace-write`, `danger-full-access`, …). */
  value: string
  /** Host-supplied label; the key itself when the preset sets no name. */
  name: string
  /** Host-supplied sentence; absent for presets configured without one. */
  description?: string
}

/**
 * The Host's process-level permission catalog.
 *
 * `options` is every selectable preset; `defaultOptions` is the subset the Host
 * accepts as a new-session default (the derived `custom` value is in neither).
 */
export interface TerminalPermissionCatalog {
  options: readonly TerminalPermissionPreset[]
  defaultOptions: readonly TerminalPermissionPreset[]
  defaultPreset: string
}

/** One JSON value accepted by a profile settings mutation. */
export type TerminalPluginSettingValue =
  | string
  | number
  | boolean
  | null
  | readonly TerminalPluginSettingValue[]
  | { readonly [key: string]: TerminalPluginSettingValue }

/** One path-addressed edit to a profile settings namespace. */
export type TerminalPluginSettingOperation =
  | { readonly op: 'set'; readonly path: readonly string[]; readonly value: TerminalPluginSettingValue }
  | { readonly op: 'unset'; readonly path: readonly string[] }

/** One provider/model route stored in the Subagent model selection setting. */
export interface TerminalSubagentModelRoute {
  readonly provider: string
  readonly model: string
}

/** One model route offered by the live model catalogue. */
export interface TerminalSubagentModelOption extends TerminalSubagentModelRoute {
  readonly providerName: string
  readonly modelName: string
  readonly available: boolean
}

/** One registered web search or fetch provider. */
export interface TerminalWebProviderOption {
  readonly id: string
  readonly title?: string
}

/** Billing choice for a DeepSeek Search or Fetch API capability. */
export type TerminalWebBilling = 'auto' | 'account' | 'api-key'

/** macOS permission key Computer use can request. */
export type TerminalCuaPermission = 'accessibility' | 'screenRecording'

/** Native Computer use permission observation. */
export type TerminalCuaStatus =
  | {
    readonly platform: 'darwin'
    readonly accessibility: boolean
    readonly screenRecording: boolean
    readonly helperName?: string
    readonly applicationName?: string
  }
  | {
    readonly platform: 'windows'
    readonly sessionLocked: boolean | null
    readonly captureAvailable: boolean
    readonly elevated: boolean
    readonly helperName?: string
  }

/** One settings section's identity and optimistic-concurrency revision. */
export interface TerminalSettingsSection {
  readonly namespace: string
  readonly revision: number
}

/**
 * Built-in plugin settings as the Host resolves them.
 *
 * Each section is absent when the Host does not serve its namespace; the
 * terminal then omits that built-in plugin just as the Web plugin settings
 * page omits an unloaded plugin. Values are the Host's resolved defaults when
 * the user has not overridden them.
 */
export interface TerminalPluginSettings {
  readonly writable: boolean
  readonly subagent?: TerminalSettingsSection & {
    readonly maxDepth: number
    readonly maxActiveSubagents: number
  }
  readonly subagentModels?: TerminalSettingsSection & {
    readonly enabled: boolean
    readonly allowedModels: readonly TerminalSubagentModelRoute[]
    readonly defaultModel?: TerminalSubagentModelRoute
    readonly options: readonly TerminalSubagentModelOption[]
  }
  readonly web?: TerminalSettingsSection & {
    readonly searchProvider?: string
    readonly fetchProvider?: string
    /** Deployment-composed provider, when one exists; absent means Automatic is selectable. */
    readonly searchBase?: string
    readonly fetchBase?: string
    readonly searchOptions: readonly TerminalWebProviderOption[]
    readonly fetchOptions: readonly TerminalWebProviderOption[]
    readonly api?: TerminalSettingsSection & {
      readonly count: number
      readonly searchBilling: TerminalWebBilling
      readonly fetchBilling: TerminalWebBilling
      readonly searchBillingBase: TerminalWebBilling
      readonly fetchBillingBase: TerminalWebBilling
      readonly searchBillingLocked: boolean
      readonly fetchBillingLocked: boolean
    }
    readonly legacy?: TerminalSettingsSection & {
      readonly maxUses: number
    }
  }
  readonly agentLoop?: TerminalSettingsSection & {
    readonly maxParallelToolCalls: number
  }
  readonly shell?: TerminalSettingsSection & {
    readonly timeoutMs: number
    readonly maxOutputBytes: number
  }
  readonly cua?: TerminalSettingsSection & {
    readonly enabled: boolean
    readonly blockSystemInput: boolean
    readonly blockPreview: boolean
    readonly blockAnimations: boolean
    /** False when the native provider has no system-input route to authorize. */
    readonly systemInputSupported: boolean
    /** False when a native provider pins the policy instead of the `ui-cua` preference. */
    readonly systemInputWritable: boolean
    readonly status?: TerminalCuaStatus
    readonly statusError?: string
  }
}

/**
 * One slash command the Host's agent catalog offers.
 *
 * The catalog belongs to the composition, not to this client: compaction, goals,
 * plans and exports are plugin rows, and a client that hard-coded them would
 * drift from whatever the Host runs.
 */
export interface TerminalHostCommand {
  /** Lowercase command name without the leading slash. */
  name: string
  /** Host-authored summary, used unless the client localizes the row. */
  description: string
  /** Stable first-party identity; absent for other definitions. */
  definitionId?: CommandDefinitionId
  /** Free-form input the command accepts, when it declares any. */
  input?: { hint: string; attachments?: boolean }
}

/** How one dispatched command settled, as the Host's executor normalized it. */
export type TerminalCommandOutcome =
  | { kind: 'success'; text?: string; sourceEventSeq?: number }
  | { kind: 'error'; text: string }

/**
 * What the open Session loaded, for the welcome block under the banner.
 *
 * Both lists are the Host's answer for one Session: skills are the names its
 * composer may invoke, MCP servers the ones its directory documents declare.
 * The client never derives them from its own HOME, which behind `hulala ssh`
 * names a different machine.
 */
export interface TerminalStartupFacts {
  readonly skills: readonly string[]
  readonly mcp: readonly string[]
  /** What the Host declared and did not activate; absent on an older Host. */
  readonly problems?: readonly { readonly module: string, readonly version: string, readonly state: string }[]
}

/** One pending approval. */
export interface TerminalApproval {
  toolName: string
  reason?: string
  signal?: AbortSignal
  /**
   * The tool call being decided. A connection loss makes the Host replay the
   * pending waterfall, and the replayed delivery carries the same call id, so
   * this is what lets the client recognise an approval it already answered
   * rather than ask twice or lose the answer.
   */
  callId?: string
  /**
   * The Session whose Agent asked. DSH forwards the scoped waterfall with
   * `agentId` (the Session id) and rebuilds `request.agent` as that Session's
   * Client Context, so an answer can always be attributed to its owner.
   */
  sessionId?: string
}

/** One approval decision accepted by the Host. */
export type TerminalApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled'

/**
 * What this client's answerer may return.
 *
 * `delegate` is not a Host outcome: it tells the adapter to call the
 * waterfall's `next()` so the next answerer (a mounted bot channel, another
 * client) can decide. Returning DSH's `'unavailable'` instead would fail the
 * tool call closed and end the chain here.
 */
export type TerminalApprovalDecision = TerminalApprovalOutcome | 'delegate'

/** One question option. */
export interface TerminalQuestionOption {
  label: string
  description?: string
}

/** A localized sentence a caller wrote for its own card; `en` is the fallback. */
export type TerminalDisplayText = Readonly<Record<string, string>> & { readonly en: string }

/**
 * Caller-declared presentation intent.
 *
 * The tag changes *presentation only*: the answer is still the selected option
 * labels, so a terminal that does not know a tag renders the generic list and
 * loses nothing. Two tags matter here:
 *
 * - `plan-review` outranks an ordinary question in DSH's shared
 *   pending-interaction registry (precedence 2 over 1);
 * - `approval` is a blocking permission decision with fixed actions and no
 *   free-text answer — a Computer-Use agent asking through
 *   `user-questions/request` instead of the classic approval seam. DSH gives it
 *   precedence 1, so it outranks that seam, and `approve`/`reject`/`always`
 *   name the option labels whose meaning the card may draw.
 */
export interface TerminalQuestionIntent {
  readonly kind: string
  /** Label that approves the decision (`approval`). */
  readonly approve?: string
  /** Label that refuses it (`approval`). */
  readonly reject?: string
  /** Label that grants it for good (`approval`), when the caller offers one. */
  readonly always?: string
  /** What the decision is about; its icon is a URL the card may load. */
  readonly subject?: { readonly name: string; readonly icon?: string }
  /** Localized card copy the caller owns; fixed wording stays ours. */
  readonly display?: {
    readonly question?: TerminalDisplayText
    readonly detail?: TerminalDisplayText
    readonly approve?: TerminalDisplayText
  }
}

/** One pending question. */
export interface TerminalQuestion {
  id: string
  question: string
  detail?: string
  header?: string
  options?: readonly TerminalQuestionOption[]
  multiSelect?: boolean
  /** Optional presentation intent; absent asks for the generic option list. */
  intent?: TerminalQuestionIntent
}

/** One structured answer. */
export interface TerminalQuestionAnswer {
  id: string
  selected: string[]
  custom?: string
}

/**
 * One `user-questions/request`, bound to the Session whose turn is waiting.
 *
 * Like `approval/request` this is an Agent-scoped waterfall. The forwarded
 * frame carries `agentId`; the Gateway rebuilds `request.agent` through our
 * `registerClient('agent')` adapter, so the owning Session is recoverable and
 * an unrelated request can be handed down with `next()`.
 */
export interface TerminalQuestionRequest {
  readonly sessionId?: string
  readonly questions: readonly TerminalQuestion[]
  readonly signal?: AbortSignal
  /**
   * Present on a *timed* call: `askTimed` gives the request a foreground wait
   * keyed by the tool call, and the Host stops its own timer while a client
   * holds the claim. The client therefore owes two things — attach before
   * starting its countdown, and reject with `ASK_TIMED_OUT` when it ends.
   */
  readonly wait?: { readonly callId: string; readonly timed?: boolean }
}

/**
 * One client's claim on a timed question's foreground wait.
 *
 * The first frame carries the Host-computed remaining duration; the stream then
 * stays open until the wait ends (the question settled or the turn aborted).
 * Disposing it hands the wait back to the Host's own timer, which is what a
 * window that can no longer show the card must do.
 */
export interface QuestionWaitClaim {
  readonly frames: AsyncIterable<{ remainingMs: number }>
  dispose(): void
}

/** Rejection codes the Host restores into a `UserQuestionError`. */
export type TerminalQuestionRejection = 'ASK_CANCELLED' | 'ASK_ABORTED' | 'ASK_TIMED_OUT'

/**
 * What this client's question answerer may return.
 *
 * Questions have no `unavailable` outcome (unlike approvals): a user dismissal
 * or an abort is a *rejection* with a coded `UserQuestionError`, while `next()`
 * is only for delegation. See `dsh-user-questions` / `ui-user-questions`.
 */
export type TerminalQuestionDecision =
  | { answers: TerminalQuestionAnswer[] }
  | { rejected: TerminalQuestionRejection }
  | 'delegate'

/**
 * Build a wire-preserved `UserQuestionError`.
 *
 * `projectRemoteEventRejection` keeps only `name`, `message` and `code`, and
 * the Host's `restoreUserQuestionError` rebuilds a `UserQuestionError` from
 * exactly those fields. Newer DSH wraps a non-coded answerer failure as
 * `PROVIDER_ERROR`, so a coded error keeps cancellation stable across versions.
 */
function questionRejection(code: TerminalQuestionRejection): Error {
  const message = code === 'ASK_ABORTED'
    ? 'ask_user_question was aborted before the user answered'
    : code === 'ASK_TIMED_OUT'
      ? 'ask_user_question timed out before the user answered'
      : 'the user cancelled ask_user_question'
  const error = new Error(message) as Error & { code: string }
  error.name = 'UserQuestionError'
  error.code = code
  return error
}

/** One session-content search hit. */
export interface TerminalSearchItem {
  sessionId: string
  snippet: string
}

/**
 * Delivery mode of one ordinary composer message, in the Host's vocabulary.
 *
 * `queue` appends a follow-up turn after the running one; `steer` asks the
 * Agent Loop to claim the text at its next step boundary. A steer that misses
 * the open window parks in the inbox and becomes a plain queued item.
 */
export type TerminalPromptMode = 'queue' | 'steer'

/** One pending inbox occurrence the composer still owns. */
export interface TerminalPendingMessage {
  readonly id: string
  /**
   * Joined text blocks, or `undefined` when the occurrence carries non-text
   * content (an image the terminal cannot render or restore).
   */
  readonly text?: string
}

/** Both durable pending lists, in Host inbox order. */
export interface TerminalInbox {
  /** `next-step`: steering claimed at the running turn's next step boundary. */
  readonly steering: readonly TerminalPendingMessage[]
  /** `next-turn`: follow-up turns queued behind the running one. */
  readonly followUp: readonly TerminalPendingMessage[]
  /**
   * Tool-call ids whose `user-question-reply` is already queued. DSH's Web
   * client skips `continued` rows with a queued reply, so a client that just
   * submitted an answer does not rebuild the card before the row closes.
   * Present only when the projection actually listed one.
   */
  readonly replies?: readonly string[]
}

/**
 * One timed `ask_user_question` call the Host still lists as answerable.
 *
 * The projection is the durable half of the timed protocol: a call whose
 * foreground wait ended without an answer stays here as `continued` and can be
 * answered later, from any client. A call made under the blocking legacy tool
 * never appears — that one only lives in its waterfall.
 */
export interface TerminalPendingQuestion {
  readonly callId: string
  readonly questions: readonly TerminalQuestion[]
  readonly state: 'open' | 'continued'
}

/** Live markers delivered while a Session is open. */
export interface TerminalSessionHandlers {
  onEvent(event: TerminalSessionEvent): void
  onAssistantDelta(text: string): void
  /** One reasoning delta; reasoning always precedes the text of its attempt. */
  onReasoningDelta?(text: string): void
  onAssistantEnd(): void
  onError(message: string): void
  onRunning(running: boolean): void
  /** Context occupancy from the `contextPressure` projection (snapshot baseline). */
  onContextPressure?(pressure: { usedTokens?: number; contextWindow?: number }): void
  /** Decode timing from the `sessionStats` projection (snapshot and control stream). */
  onSessionStats?(stats: TerminalSessionStats): void
  /** Whole-log token buckets from the `tokenUsage` projection (snapshot and control stream). */
  onTokenUsage?(usage: TerminalTokenUsage): void
  /** Both durable pending lists from the `inbox` projection (snapshot and control stream). */
  onInbox?(inbox: TerminalInbox): void
  /**
   * Timed questions still answerable in this Session, from the `userQuestions`
   * projection (snapshot and control stream).
   */
  onUserQuestions?(pending: readonly TerminalPendingQuestion[]): void
  /** Effective permission preset from the `permissions` projection. */
  onPermission?(preset: string): void
}

/** A durable journal event. */
export interface TerminalSessionEvent {
  type: string
  seq: number
  time: number
  data: unknown
}

/** One pasted file, before it is written on the Host's machine. */
export interface PasteFile {
  /** The bytes exactly as the clipboard (or the named file) holds them. */
  readonly data: Uint8Array
  /** Declared media type, when the clipboard states one. */
  readonly mediaType?: string
  /** The original file name, so the stored path stays recognisable. */
  readonly name?: string
}

/**
 * Build one prompt's content parts.
 *
 * A pasted file is not an attachment: it is a path in the text, read by the
 * model's own tools where the file actually lives.
 * @param text - the typed message.
 * @returns the parts the Host's prompt request carries.
 */
export function promptContent(text: string): PromptContentPart[] {
  return [{ type: 'text', text }]
}

/**
 * The editor column's channel to the Host.
 *
 * One call per column: the Host starts Neovim for this Session's directory and
 * answers with the channel that carries its UI protocol.
 */
export interface HostEditor {
  /** Build the channel for one column; `open()` starts Neovim on it. */
  connect(): EditorChannel
}

/** One Host terminal as the client sees it: an identity, never a local process. */
export interface HostTerminal {
  readonly id: string
  readonly title: string
  readonly cols: number
  readonly rows: number
  readonly state: 'running' | 'exited' | 'failed'
  readonly exitCode: number | null
  /** Present when the Host reports why the process failed to start or run. */
  readonly error?: string
}

/** Limits the Host enforces on this Session's terminals, plus its working directory. */
export interface HostTerminalEnvironment {
  readonly cwd: string
  readonly maxCols: number
  readonly maxRows: number
  readonly scrollback: number
}

/** One running shell profile the Host verified in its own execution environment. */
export interface HostTerminalShell {
  readonly path: string
  readonly name: string
  readonly args: readonly string[]
}

/**
 * One terminal attachment: ordered frames down, numbered commands up.
 *
 * The process outlives the attachment, so disposing it detaches a viewer and
 * never ends the shell.
 */
export interface HostTerminalAttachment {
  onFrame(handler: (frame: TerminalFrame) => void): void
  /**
   * Called when this attachment failed, which is not the terminal dying.
   *
   * A dropped socket, a stalled forward and a replaced Host all end the stream
   * while the process on the other side keeps running, so the column can attach
   * again with the same identity. Without this the pane froze on its last frame
   * with nothing to say and no way back.
   * @param handler - called once with the reason; the attachment is spent.
   */
  onFailure?(handler: (message: string) => void): void
  send(input: TerminalInput): void
  dispose(): void
}

/**
 * Session-owned terminals on the Host.
 *
 * The client owns no pty: it creates an identity, attaches to the byte stream
 * and renders it, so the same code runs against a local or an SSH Host.
 */
export interface HostTerminals {
  environment(sessionId: string): Promise<HostTerminalEnvironment>
  shells(sessionId: string): Promise<readonly HostTerminalShell[]>
  list(sessionId: string): Promise<readonly HostTerminal[]>
  create(sessionId: string, request: { id: string; cols: number; rows: number; shellPath?: string }): Promise<HostTerminal>
  attach(sessionId: string, id: string): HostTerminalAttachment
  close(sessionId: string, id: string): Promise<void>
}

/**
 * Read-only workspace reads scoped to one Session.
 *
 * Every `stat` carries the Host's freshness token, which is what a later
 * mutation would have to present; the client never reads the file itself.
 */
export interface HostWorkspaceFiles {
  stat(sessionId: string, path: string): Promise<WorkspaceFileStat>
  list(sessionId: string, path: string): Promise<WorkspaceDirectoryListing>
  read(sessionId: string, path: string, range?: { offset?: number; limit?: number }): Promise<WorkspaceFileText>
  /**
   * Read raw bytes of one file inside the Session's workspace.
   *
   * Absent on a fake Host and an older Host. The editor column uses it for
   * inline Markdown image previews; the path is the Host's own absolute path
   * from Neovim, and the Host still confines the read to the workspace.
   */
  readBytes?(
    sessionId: string,
    path: string,
    options?: { readonly baseFile?: string; readonly range?: { readonly offset?: number; readonly length?: number } },
  ): Promise<Uint8Array>
}

/** The transport's own view of the attachment, as DSH reports it. */
export interface HostConnection {
  /** `undefined` until the first attempt has an outcome. */
  state(): 'connected' | 'connecting' | 'disconnected' | undefined
  /** Subscribe to state changes; returns the unsubscribe. */
  subscribe(handler: () => void): () => void
}

export interface TerminalBackend {
  readonly host: {
    url: string
    home?: string
    /** Daemon instance this transport belongs to. */
    instanceId?: string
    /**
     * Whether this backend's process runs on the client's own machine.
     *
     * Absent on a backend that does not say, which a paste reads as "another
     * machine": sending the bytes to the Host is correct either way, and only a
     * known-local Host lets a clipboard file keep the path it already has.
     */
    local?: boolean
  }
  /**
   * The transport's own view of the attachment.
   *
   * The status band and recovery both read it instead of inferring liveness from
   * a failed stream: the transport knows when it is reconnecting, and a client
   * that guessed would show "connected" for a window that is not.
   */
  readonly connection?: HostConnection
  /**
   * Session-owned Host terminals. Absent on a backend that serves no panes, so
   * a fake Host in a test never has to model pty semantics.
   */
  readonly terminal?: HostTerminals
  /** Read-only Session workspace reads; absent on a fake backend. */
  readonly workspaceFiles?: HostWorkspaceFiles
  /**
   * Read one durable image a tool result returned, for the transcript to draw.
   *
   * The bytes never ride the Session log: a result carries a reference into the
   * Host's attachment store, and this is the Session route that turns it back
   * into pixels. Absent on a backend with no attachment store (a fake Host in a
   * test, an older Host), and the row then keeps its text fallback.
   */
  readImage?(sessionId: string, image: ToolImage): Promise<Uint8Array>
  /** Session-owned Neovim, rendered as a grid instead of a pty. */
  readonly editor?: HostEditor
  ready(): Promise<void>
  listSessions(): Promise<TerminalSession[]>
  searchSessions(query: string): Promise<{ items: TerminalSearchItem[]; hasMore: boolean }>
  ensureWorkspace(path: string): Promise<string>
  /**
   * The Host's own default Workspace.
   *
   * A window attached to another machine has no meaningful local directory to
   * offer: `process.cwd()` names a path on this machine, and creating a Workspace
   * there would fail on the far side. The default is the Host's answer to "where
   * should a new Session start".
   */
  defaultWorkspace(): Promise<{ id: string; path: string } | undefined>
  createSession(workspaceId: string): Promise<string>
  follow(sessionId: string, handlers: TerminalSessionHandlers): () => void
  /**
   * Send one message. A pasted file travels as a path in `text`, never as bytes.
   */
  prompt(sessionId: string, text: string, mode: TerminalPromptMode): Promise<void>
  /**
   * Write bytes on the Host's machine and return the absolute path there.
   *
   * A paste is a file the model has to open where it runs, so a clipboard read
   * on this machine is only half of it: behind `hulala ssh` the path has to name
   * something on the far side. Absent on a backend with no write route (a fake
   * Host in a test, an older Host), and the paste then says so instead of
   * inserting a path nothing can open.
   */
  savePaste?(file: PasteFile): Promise<string>
  /** Drop one still-pending inbox occurrence; a claimed item is no longer removable. */
  removeQueued(sessionId: string, itemId: string): Promise<void>
  cancel(sessionId: string): Promise<void>
  modelCatalog(): Promise<TerminalModelCatalog>
  selectModel(sessionId: string, selection: TerminalModel): Promise<void>
  /** Every preset the Host offers as a current-session choice, plus their default. */
  permissionCatalog(): Promise<TerminalPermissionCatalog>
  /**
   * What this Session loaded: its skills and the MCP servers its directory
   * declares, for the welcome block.
   *
   * Absent on a backend with no such route — a fake Host in a test, an older
   * Host — and the block then shows only the banner. A failure is never fatal:
   * the block is a reminder, not a dependency of the window.
   */
  startupFacts?(sessionId: string): Promise<TerminalStartupFacts>
  /**
   * The checked-out Git branch of a Host directory, or `undefined` outside Git.
   *
   * The branch is read on the Host, like every other workspace fact: the client
   * can be attached to another machine whose paths name nothing here. Absent on
   * a backend with no Git route (a fake Host in a test, an older Host), and the
   * status band then simply leaves the branch out.
   */
  gitBranch?(cwd: string): Promise<string | undefined>
  /**
   * Switch one Session's preset through the Host's `/permission` command.
   *
   * The command is the single write path: it appends the selection and both
   * knob events to the Session log, so the change survives reconnect and every
   * other client sees it through the projection.
   */
  setPermission(sessionId: string, preset: string): Promise<void>
  /** Write the new-session default; it applies to Sessions created afterwards. */
  setDefaultPermission(preset: string): Promise<void>
  /**
   * Built-in plugin settings served by the Host: Subagent, web search/fetch,
   * agent loop, shell and Computer use, including Computer use permissions.
   * Absent on a backend that serves no settings surface (a fake Host in a test).
   */
  pluginSettings?(): Promise<TerminalPluginSettings>
  /** Persist one revision-fenced settings edit; resolves after the Host accepts it. */
  mutatePluginSettings?(
    namespace: string,
    operations: readonly TerminalPluginSettingOperation[],
    expectedRevision: number,
  ): Promise<void>
  /** Open the native Computer use permission guide/settings for one macOS permission. */
  cuaRequestPermission?(permission: TerminalCuaPermission, locale: string): Promise<void>
  /** Open macOS System Settings for one Computer use permission. */
  cuaOpenSettings?(permission: TerminalCuaPermission, locale: string): Promise<void>
  /**
   * Every slash command this Session's agent offers.
   *
   * Read from the Host instead of a client table so a plugin row the composition
   * mounts (compaction among them) is dispatchable without a client release.
   */
  commandCatalog(sessionId: string): Promise<TerminalHostCommand[]>
  /**
   * Dispatch one typed command line to the Host.
   *
   * The acknowledgment is admission, not outcome: the handler's result arrives
   * as the durable `command/run`/`command/done` pair the transcript renders.
   * `undefined` means no command registry claimed the line.
   */
  runCommand(sessionId: string, line: string): Promise<TerminalCommandOutcome | undefined>
  /** Provider routes this build can configure with an API key. */
  loginProviders(): Promise<TerminalProvider[]>
  /**
   * Store an API key for one provider route.
   *
   * The Host records the profile's credential reference when it has none, then
   * writes the secret through the credential seam; neither value is echoed back.
   */
  login(providerId: string, apiKey: string): Promise<void>
  rename(sessionId: string, title: string): Promise<void>
  onApproval(handler: (request: TerminalApproval) => Promise<TerminalApprovalDecision>): () => void
  onQuestion(handler: (request: TerminalQuestionRequest) => Promise<TerminalQuestionDecision>): () => void
  /**
   * Claim one timed question's foreground wait, so the countdown is ours.
   *
   * DSH stops its own timer while a client holds the claim, which is why the
   * claim and the local deadline have to be one thing: a card that counted down
   * without attaching would be counting down a race it does not own. Absent on
   * a backend whose Host serves no `userQuestions` Remote (the fake Host in a
   * test), and the card then simply has no countdown.
   */
  attachQuestionWait?(sessionId: string, callId: string, signal: AbortSignal): QuestionWaitClaim
  /**
   * Answer one *continued* question — a timed call that ended unanswered.
   *
   * The reply is steered into the agent as a `user-question-reply` message and
   * closes the question in the projection; `false` means the call is no longer
   * answerable (another client answered it, or the Session moved on).
   */
  answerQuestion?(sessionId: string, callId: string, answer: readonly TerminalQuestionAnswer[]): Promise<boolean>
  onSessionStatus(handler: (sessionId: string, running: boolean) => void): () => void
  onSessionError(handler: (sessionId: string, message: string) => void): () => void
  /**
   * Every incremental change to the visible Session list.
   *
   * Subagent Sessions are filtered out here, so a caller never has to repeat the
   * `origin` check. The returned function unsubscribes all four Host events.
   * @param handler - receives each list change as it lands.
   * @returns unsubscribe; the Host connection itself is closed separately.
   */
  onSessionList(handler: (event: SessionListEvent) => void): () => void
  close(): Promise<void>
}

/** Read a plain object out of an untyped settings JSON value. */
function settingObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

/** Read one settings field with its expected primitive type and fallback. */
function settingNumber(record: Record<string, unknown>, key: string, fallback: number): number {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function settingBoolean(record: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = record[key]
  return typeof value === 'boolean' ? value : fallback
}

function settingString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' && value !== '' ? value : undefined
}

function settingBilling(record: Record<string, unknown>, key: string, fallback: TerminalWebBilling): TerminalWebBilling {
  const value = record[key]
  return value === 'auto' || value === 'account' || value === 'api-key' ? value : fallback
}

function settingRoute(value: unknown): TerminalSubagentModelRoute | undefined {
  const record = settingObject(value)
  const provider = settingString(record, 'provider')
  const model = settingString(record, 'model')
  return provider === undefined || model === undefined ? undefined : { provider, model }
}

function settingRoutes(value: unknown): TerminalSubagentModelRoute[] {
  if (!Array.isArray(value)) return []
  const routes: TerminalSubagentModelRoute[] = []
  for (const entry of value) {
    const route = settingRoute(entry)
    if (route !== undefined) routes.push(route)
  }
  return routes
}

/** Narrow a settings namespace view's resolved value and deployment base to plain objects. */
function namespaceValue(
  described: { namespaces: readonly { ns: string; revision: number; value: unknown; base?: unknown }[] },
  name: string,
): { revision: number; value: Record<string, unknown>; base: Record<string, unknown> } | undefined {
  const view = described.namespaces.find(candidate => candidate.ns === name)
  if (view === undefined) return undefined
  return { revision: view.revision, value: settingObject(view.value), base: settingObject(view.base) }
}

/** Unwrap one Host Remote result or throw its stable failure. */
function unwrap<T>(result: RemoteResult<T>): T {
  if (result.ok) return result.value
  throw new Error(`${result.error.code}: ${result.error.message}`)
}

/**
 * The skill names one Session's composer may invoke.
 *
 * The Harness Remote is the authority here, not a directory listing: it resolves
 * the Session's preset scope and returns exactly the names `/` offers. Any
 * failure — an older Host with no such namespace, a Session that has not
 * settled — is no names, because the welcome block is a reminder.
 * @param ctx - the client context carrying the Host's Remotes.
 * @param sessionId - the Session whose composition selects the skills.
 * @returns skill names, or none.
 */
async function skillsOf(ctx: Context, sessionId: string): Promise<string[]> {
  try {
    const value = unwrap(await ctx.remote.skills.list({ sessionId: sessionId as never }))
    return value.skills.map(skill => skill.name)
  } catch {
    return []
  }
}

/**
 * What the Host's startup route reports for one Session.
 *
 * One authenticated GET, which reads the two `mcp.json` documents with the same
 * roster the mounting plugin uses and repeats the composition failures its
 * readiness route reports. Every failure — an older Host without the route, a
 * forward being rebuilt, a body that is not the shape we asked for — is nothing:
 * the block is a reminder, and a reminder is not worth a retry loop or an error
 * row.
 * @param baseUrl - the attachment's origin, which a reconnect may have replaced.
 * @param cookie - the connection cookie that origin accepts.
 * @param sessionId - the Session whose directory selects the documents.
 * @returns server names in the Host's order, and the failures it reported.
 */
async function startupRoute(
  baseUrl: string,
  cookie: string,
  sessionId: string,
): Promise<{ mcp: string[], problems: { module: string, version: string, state: string }[] }> {
  const nothing = { mcp: [], problems: [] }
  let response: Response
  try {
    response = await fetch(new URL(`/api/startup?session=${encodeURIComponent(sessionId)}`, baseUrl), {
      headers: { cookie },
    })
  } catch {
    return nothing
  }
  if (!response.ok) return nothing
  const value = await response.json().catch(() => undefined) as { mcp?: unknown, problems?: unknown } | undefined
  const mcp = Array.isArray(value?.mcp) ? value.mcp.filter((name): name is string => typeof name === 'string') : []
  const problems = Array.isArray(value?.problems)
    ? value.problems.flatMap((row) => {
      if (row === null || typeof row !== 'object') return []
      const { module, version, state } = row as { module?: unknown, version?: unknown, state?: unknown }
      if (typeof module !== 'string' || typeof version !== 'string' || typeof state !== 'string') return []
      return [{ module, version, state }]
    })
    : []
  return { mcp, problems }
}

/** Read the `permissions` projection's current preset out of a value block. */
function permissionOf(values: unknown): string | undefined {
  if (values === null || typeof values !== 'object') return undefined
  const selection = (values as { permissions?: { currentValue?: unknown } }).permissions
  if (selection === null || typeof selection !== 'object') return undefined
  return typeof selection.currentValue === 'string' && selection.currentValue !== ''
    ? selection.currentValue
    : undefined
}

/**
 * Read the `contextPressure` projection out of a projection value block.
 *
 * Occupancy prefers `projectedTokens` — the sample plus the surface's movement
 * since — and falls back to the raw prompt-side `pressureTokens`, the same pair
 * DSH's context meter resolves.
 */
function pressureOf(values: unknown): { usedTokens?: number; contextWindow?: number } | undefined {
  if (values === null || typeof values !== 'object') return undefined
  const pressure = (values as {
    contextPressure?: { projectedTokens?: number; pressureTokens?: number; contextWindow?: number }
  }).contextPressure
  if (pressure === null || typeof pressure !== 'object') return undefined
  const used = pressure.projectedTokens ?? pressure.pressureTokens
  return {
    ...(typeof used === 'number' ? { usedTokens: used } : {}),
    ...(typeof pressure.contextWindow === 'number' ? { contextWindow: pressure.contextWindow } : {}),
  }
}

/** Read the `sessionStats` projection's decode timing out of a value block. */
function sessionStatsOf(values: unknown): TerminalSessionStats | undefined {
  if (values === null || typeof values !== 'object') return undefined
  const stats = (values as { sessionStats?: { decodeMs?: unknown; decodeTokens?: unknown } }).sessionStats
  if (stats === null || typeof stats !== 'object') return undefined
  if (typeof stats.decodeMs !== 'number' || typeof stats.decodeTokens !== 'number') return undefined
  return { decodeMs: stats.decodeMs, decodeTokens: stats.decodeTokens }
}

/** Read the `tokenUsage` projection's whole-log buckets out of a value block. */
function tokenUsageOf(values: unknown): TerminalTokenUsage | undefined {
  if (values === null || typeof values !== 'object') return undefined
  const usage = (values as { tokenUsage?: Record<string, unknown> }).tokenUsage
  if (usage === null || typeof usage !== 'object') return undefined
  const { uncachedInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens } = usage
  if (typeof uncachedInputTokens !== 'number' || typeof cacheReadTokens !== 'number'
    || typeof cacheWriteTokens !== 'number' || typeof outputTokens !== 'number') return undefined
  return { uncachedInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens }
}

/** Join a pending occurrence's text blocks; `undefined` when any block is not text. */
function pendingTextOf(content: unknown): string | undefined {
  if (!Array.isArray(content) || content.length === 0) return undefined
  const parts: string[] = []
  for (const block of content) {
    if (block === null || typeof block !== 'object') return undefined
    const record = block as { type?: unknown; text?: unknown }
    if (record.type !== 'text' || typeof record.text !== 'string') return undefined
    parts.push(record.text)
  }
  return parts.join('')
}

/** One provider entry joined with the credential reference it resolves through. */
interface ProviderProfile {
  entry: LlmConfigurableProvider
  /** Reference a typed key is stored under; absent when the route takes no API key. */
  keyRef: string | undefined
}

/** Read a nested value from a settings view or profile. */
function valueAt(root: unknown, path: readonly string[]): unknown {
  let current = root
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

/** The credential reference a profile names, when it names one. */
function namedKeyRef(profile: unknown): string | undefined {
  if (profile === null || typeof profile !== 'object') return undefined
  const ref = (profile as { apiKeyEnv?: unknown }).apiKeyEnv
  return typeof ref === 'string' && ref.length > 0 ? ref : undefined
}

/**
 * Conventional reference for a route that names none: `<ROUTE>_API_KEY`.
 *
 * This is the same derivation the Web Models page uses, so a key typed in the
 * terminal and a key typed in the Desktop land on the same stored reference.
 * @param provider - provider route id, e.g. `minimax-cn`.
 * @returns the reference name, e.g. `MINIMAX_CN_API_KEY`.
 */
function deriveKeyRef(provider: string): string {
  return `${provider.toUpperCase().replace(/[^A-Z0-9]+/gu, '_')}_API_KEY`
}

/** Whether this route authenticates with an API key at all. */
function acceptsApiKey(entry: LlmConfigurableProvider, named: string | undefined): boolean {
  if (named !== undefined) return true
  // The DeepSeek adapter ships one key-based route whose reference comes from
  // the resolved profile default rather than the route name.
  if (entry.settingsNs === 'llm-deepseek') return true
  // A pi-ai route takes a derived key unless the adapter advertises no
  // environment authentication and only an account sign-in (e.g. Codex).
  if (entry.settingsNs === 'llm-pi-ai') return entry.nativeAuth === undefined || entry.nativeAuth.env.length > 0
  return false
}

/** Narrow the `inbox` projection to the two lists the terminal can show.
 *
 * The wire value is a JSON-safe copy of the Agent's pending messages, so every
 * field is read defensively. Non-user producers (injected context and recalled
 * material) also reach `next-step`, but the composer never restores them, so
 * they stay out of the pending display rather than appearing as prompts.
 * @param value - the `inbox` projection value, if the Session has one.
 * @returns both pending lists in inbox order; empty when the projection is absent.
 */
export function inboxOf(value: unknown): TerminalInbox {
  const empty: TerminalInbox = { steering: [], followUp: [] }
  if (value === null || typeof value !== 'object') return empty
  const replies = new Set<string>()
  const narrow = (list: unknown): TerminalPendingMessage[] => {
    if (!Array.isArray(list)) return []
    const items: TerminalPendingMessage[] = []
    for (const entry of list) {
      if (entry === null || typeof entry !== 'object') continue
      const record = entry as { id?: unknown; source?: unknown; content?: unknown }
      const source = record.source
      if (source === null || typeof source !== 'object') continue
      const kind = (source as { kind?: unknown }).kind
      // A late answer waits in the same inbox as a prompt. It is not a prompt
      // the composer restores, but its call id is what stops a `continued`
      // question from being shown twice (DSH Web's `publishContinuedQuestions`).
      if (kind === 'user-question-reply') {
        const callId = (source as { callId?: unknown }).callId
        if (typeof callId === 'string' && callId !== '') replies.add(callId)
        continue
      }
      if (kind !== 'user') continue
      if (typeof record.id !== 'string') continue
      const text = pendingTextOf(record.content)
      items.push({ id: record.id, ...(text === undefined ? {} : { text }) })
    }
    return items
  }
  const inbox = value as { 'next-step'?: unknown; 'next-turn'?: unknown }
  return {
    steering: narrow(inbox['next-step']),
    followUp: narrow(inbox['next-turn']),
    ...(replies.size === 0 ? {} : { replies: [...replies] }),
  }
}

/** A question as the Host writes it, before this client narrows it. */
interface WireQuestion {
  readonly id: string
  readonly question: string
  readonly detail?: string
  readonly header?: string
  readonly options?: readonly { readonly label: string; readonly description?: string }[]
  readonly multiSelect?: boolean
  readonly intent?: {
    readonly kind: string
    readonly approve?: string
    readonly reject?: string
    readonly always?: string
    readonly subject?: { readonly name: string; readonly icon?: string }
    readonly display?: {
      readonly question?: TerminalDisplayText
      readonly detail?: TerminalDisplayText
      readonly approve?: TerminalDisplayText
    }
  }
}

/**
 * Narrow one Host question to the card's shape.
 *
 * Both carriers — the forwarded waterfall and the `userQuestions` projection —
 * spell a question the same way, so one narrowing serves the card and the
 * transcript. `intent` is copied field by field rather than spread: the intent
 * is caller-authored data, and a terminal that forwards an unknown field would
 * be inventing protocol it does not implement.
 */
function questionOf(question: WireQuestion): TerminalQuestion {
  const intent = question.intent
  return {
    id: question.id,
    question: question.question,
    ...(question.detail === undefined ? {} : { detail: question.detail }),
    ...(question.header === undefined ? {} : { header: question.header }),
    ...(question.options === undefined ? {} : {
      options: question.options.map(option => ({
        label: option.label,
        ...(option.description === undefined ? {} : { description: option.description }),
      })),
    }),
    ...(question.multiSelect === undefined ? {} : { multiSelect: question.multiSelect }),
    ...(intent === undefined ? {} : {
      intent: {
        kind: intent.kind,
        ...(intent.approve === undefined ? {} : { approve: intent.approve }),
        ...(intent.reject === undefined ? {} : { reject: intent.reject }),
        ...(intent.always === undefined ? {} : { always: intent.always }),
        ...(intent.subject === undefined ? {} : {
          subject: {
            name: intent.subject.name,
            ...(intent.subject.icon === undefined ? {} : { icon: intent.subject.icon }),
          },
        }),
        ...(intent.display === undefined ? {} : {
          display: {
            ...(intent.display.question === undefined ? {} : { question: intent.display.question }),
            ...(intent.display.detail === undefined ? {} : { detail: intent.display.detail }),
            ...(intent.display.approve === undefined ? {} : { approve: intent.display.approve }),
          },
        }),
      },
    }),
  }
}

/**
 * Narrow the `userQuestions` projection to the timed calls still answerable.
 *
 * Only a call made under the timed schema is listed, so an empty result is also
 * how the terminal learns that a blocking question it just answered is gone.
 * @param value - the `userQuestions` projection value, if the Session has one.
 * @returns the pending calls in ask order; empty when nothing is answerable.
 */
export function pendingQuestionsOf(value: unknown): TerminalPendingQuestion[] {
  if (value === null || typeof value !== 'object') return []
  const active = (value as { active?: unknown }).active
  if (!Array.isArray(active)) return []
  const pending: TerminalPendingQuestion[] = []
  for (const row of active) {
    if (row === null || typeof row !== 'object') continue
    const record = row as { callId?: unknown; questions?: unknown; state?: unknown }
    if (typeof record.callId !== 'string' || record.callId === '') continue
    if (!Array.isArray(record.questions) || record.questions.length === 0) continue
    const questions = record.questions.filter((question): question is WireQuestion =>
      question !== null && typeof question === 'object'
      && typeof (question as { id?: unknown }).id === 'string'
      && typeof (question as { question?: unknown }).question === 'string')
    if (questions.length !== record.questions.length) continue
    pending.push({
      callId: record.callId,
      questions: questions.map(questionOf),
      state: record.state === 'continued' ? 'continued' : 'open',
    })
  }
  return pending
}

/** Narrow one summary to the terminal's non-subagent row. */
function sessionOf(summary: SessionSummary): TerminalSession {
  const values = summary.projections?.values as {
    modelSelection?: { next?: TerminalModel | null }
    permissions?: { currentValue?: unknown }
    title?: unknown
  } | undefined
  const selection = values?.modelSelection?.next
  const permission = permissionOf(values)
  const title = typeof values?.title === 'string' && values.title.trim() !== '' ? values.title : undefined
  return {
    sessionId: summary.sessionId,
    updatedAt: summary.updatedAt,
    running: summary.running,
    blank: summary.blank,
    agentAvailable: summary.agentAvailable,
    ...(permission === undefined ? {} : { permission }),
    ...(summary.cwd === undefined ? {} : { cwd: summary.cwd }),
    ...(title === undefined ? {} : { title }),
    ...(selection === undefined || selection === null ? {} : { model: { ...selection } }),
  }
}

/** Narrow the Host catalog to the terminal's provider groups. */
function catalogOf(catalog: ModelCatalog): TerminalModelCatalog {
  return {
    default: { ...catalog.default },
    groups: catalog.groups.map(group => ({
      id: group.id,
      name: group.name,
      models: group.models.map(model => ({
        id: model.id,
        name: model.name,
        ...(model.reasoning === undefined ? {} : {
          reasoning: {
            efforts: model.reasoning.efforts.map(effort => ({
              id: effort.id,
              name: effort.name,
              ...(effort.description === undefined ? {} : { description: effort.description }),
            })),
            ...(model.reasoning.defaultEffort === undefined ? {} : { defaultEffort: model.reasoning.defaultEffort }),
          },
        }),
      })),
    })),
    failures: catalog.failures.map(failure => ({ id: failure.id, name: failure.name, message: failure.message })),
  }
}

/**
 * Attach one DSH Node client to the already-authenticated Host.
 *
 * When `context` is given, the transport plugins are installed on that context
 * and the caller owns its lifetime — the terminal kernel disposes it when the
 * window closes. Without one this function makes and owns its own context,
 * which is what keeps it usable on its own.
 * @param attachment - endpoint plus the Cookie `/connect` issued.
 * @param context - the kernel's context to install into, if any.
 * @returns the terminal backend, ready for Session calls.
 */
export async function createHostBackend(attachment: HostAttachment, context?: Context): Promise<TerminalBackend> {
  const ownsContext = context === undefined
  const ctx = context ?? new Context()
  /**
   * The credential every request carries, replaced whenever the Host retires it.
   *
   * A `/connect` cookie names the Peer the Host published for it, and that Peer
   * dies with the socket that owned it — so one dropped socket invalidates the
   * cookie for the whole origin, on HTTP and on the mux alike. The launch token
   * does not expire with a socket, so re-connecting is an exchange, not a new
   * window: this cell is what makes the retry carry the fresh one.
   */
  let cookie = attachment.cookie
  /** The launch token that mints cookies for this origin; it outlives sockets. */
  const launchToken = attachment.record.descriptor.token
  /**
   * Deadline for one delivered interaction result.
   *
   * An approval or question answer is the one POST whose loss strands a turn:
   * the Host keeps the waterfall pending while the transport still reports the
   * client as attached, so nothing above this call retries. A forward that
   * black-holes can hold the socket for minutes; failing this request quickly
   * ends the event generation, lets the Host replay the pending waterfall on
   * the next one, and gives the remembered choice a chance to answer it.
   */
  const RESULT_TIMEOUT_MS = 10_000
  /**
   * The cookie the live mux socket opened with.
   *
   * The Host binds a socket's Peer to that socket, and HTTP authenticates with
   * the cookie cell. A cookie exchange that lands after the socket opened but
   * before the transport reported `connected` would leave the two on different
   * Peers: every forwarded-event result (an approval answer) would be refused
   * and tear down the event stream. Remembering the opened credential lets the
   * connected transition repair that race instead of inheriting it.
   */
  let liveSocketCookie: string | undefined
  installConnection(ctx, {
    interactions: 'answer',
    transport: {
      streamBaseUrl: attachment.baseUrl,
      fetch: (input, init) => {
        const url = new URL(String(input), attachment.baseUrl)
        const resultDelivery = url.pathname.endsWith('/$events/result')
        const signal = resultDelivery
          ? init.signal == null
            ? AbortSignal.timeout(RESULT_TIMEOUT_MS)
            : AbortSignal.any([init.signal, AbortSignal.timeout(RESULT_TIMEOUT_MS)])
          : init.signal
        return fetch(url, {
          ...init,
          ...(signal == null ? {} : { signal }),
          headers: { ...Object.fromEntries(new Headers(init.headers)), cookie },
        })
      },
      createWebSocket: (url) => {
        liveSocketCookie = cookie
        return new (webSocketClass())(url, {
          headers: { cookie, origin: attachment.baseUrl },
          // Without this a handshake that never answers holds the socket in
          // CONNECTING forever: the mux keeps waiting on its own attempt and never
          // starts another, so a single stalled upgrade is a permanently dead
          // window instead of one retry. Anywhere a forward can black-hole, that is
          // the difference between a blip and a restart.
          handshakeTimeout: 10_000,
        }) as never
      },
    },
  })
  await ctx.plugin(TypertRegistry)
  await ctx.plugin({ apply: gatewayClient, inject: ['typert', 'connection'] })
  await ctx.remote.$mount(SessionRemote)
  await ctx.remote.$mount(TerminalRemote)
  await ctx.remote.$mount(WorkspaceFilesRemote)
  await ctx.remote.$mount(WorkspaceRemote)
  await ctx.remote.$mount(LlmRemote)
  await ctx.remote.$mount(SettingsRemote)
  await ctx.remote.$mount(WebRemote)
  await ctx.remote.$mount(CuaRemote)
  await ctx.remote.$mount(CommandsRemote)
  await ctx.remote.$mount(PermissionPresetsRemote)
  // Timed questions: the claim stream and the late answer are both Remote
  // methods of this service, so the terminal mounts it the same way the Web
  // client's assembly does.
  await ctx.remote.$mount(UserQuestionsRemote)
  /**
   * A forwarded scoped waterfall carries `agentId` (the Session id) and the
   * Gateway rebuilds `request.agent` from whatever this adapter resolves.
   * Returning the root context for every id flattens that identity: every
   * Session's approval lands on one untagged context, the Session that asked
   * cannot be recovered, and an unrelated request cannot be attributed for
   * `next()` delegation. Mint one borrowed per-Session Context instead — the
   * same contract the official browser answerer relies on.
   */
  const agentScopes = new Map<string, Context>()
  const scopeFor = (sessionId: string): Context => {
    let scoped = agentScopes.get(sessionId)
    if (scoped === undefined) {
      scoped = ctx.extend({
        [kAgentSession]: sessionId,
        [Context.filter](listener: Context) {
          const tag = agentSessionOf(listener)
          return tag === undefined || tag === sessionId
        },
      })
      agentScopes.set(sessionId, scoped)
    }
    return scoped
  }
  ctx.typert.contexts.registerClient('agent', {
    // `identity` projects a scoped Context back to the wire's branded
    // SessionId. The terminal never issues an @RemoteScope('agent') call, but
    // keeping the reverse half of the adapter intact avoids a Context silently
    // losing its identity on any future scoped RPC.
    identity: candidate => agentSessionOf(candidate) as never,
    resolve: sessionId => scopeFor(String(sessionId)),
  })
  /**
   * Both scoped waterfalls are answered by listeners installed here, not when
   * the UI boots. The transport can open `$events` before the overlays plugin
   * finishes loading, and a waterfall that arrives with no listener is answered
   * `next()` by the Gateway — silently delegating the request to the next Host
   * answerer. Buffer until the window installs its handler instead.
   */
  interface Buffered<T, D> {
    answer(request: T): Promise<D>
    install(handler: (request: T) => Promise<D>): () => void
  }
  const bufferedAnswer = <T extends { signal?: AbortSignal }, D>(onAbort: D): Buffered<T, D> => {
    let handler: ((request: T) => Promise<D>) | undefined
    const waiting: { request: T; settle: (decision: D) => void }[] = []
    return {
      answer(request) {
        if (handler !== undefined) return handler(request)
        return new Promise<D>(settle => {
          const item = { request, settle }
          waiting.push(item)
          request.signal?.addEventListener('abort', () => {
            const index = waiting.indexOf(item)
            if (index === -1) return
            waiting.splice(index, 1)
            settle(onAbort)
          }, { once: true })
        })
      },
      install(next) {
        handler = next
        for (const item of waiting.splice(0)) {
          void Promise.resolve()
            .then(() => next(item.request))
            .then(item.settle, () => item.settle(onAbort))
        }
        return () => { if (handler === next) handler = undefined }
      },
    }
  }
  const approvals = bufferedAnswer<TerminalApproval, TerminalApprovalDecision>('cancelled')
  const questions = bufferedAnswer<TerminalQuestionRequest, TerminalQuestionDecision>({ rejected: 'ASK_ABORTED' })

  /** Recover the Session whose Agent asked, from the rebuilt Client Context. */
  const ownerOf = (request: object): string | undefined => {
    const agent = (request as { agent?: Context }).agent
    return agent === undefined ? undefined : agentSessionOf(agent)
  }

  ctx.remote.$on('approval/request', async (request, next) => {
    const sessionId = ownerOf(request)
    const approval: TerminalApproval = {
      toolName: request.toolName,
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(request.callId === undefined ? {} : { callId: String(request.callId) }),
      ...(request.reason === undefined ? {} : { reason: request.reason }),
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    }
    const decision = await approvals.answer(approval)
    // `next()` keeps the scoped waterfall alive for the next answerer; a
    // fail-closed outcome here would reject the tool call instead of handing
    // it to the channel mounted to this Session.
    return decision === 'delegate' ? await next() : decision
  })

  ctx.remote.$on('user-questions/request', async (request, next) => {
    const sessionId = ownerOf(request)
    const pending: TerminalQuestionRequest = {
      questions: request.questions.map(questionOf),
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(request.signal === undefined ? {} : { signal: request.signal }),
      // The wait is what makes the countdown ours: without it the Host keeps
      // its own timer and the card would be counting down a race it lost.
      ...(request.wait === undefined ? {} : {
        wait: {
          callId: String(request.wait.callId),
          ...(request.wait.timed === undefined ? {} : { timed: request.wait.timed }),
        },
      }),
    }
    const decision = await questions.answer(pending)
    if (decision === 'delegate') return await next()
    // A dismissal is a coded rejection, never `next()`: delegating a cancel
    // would hand a dead request to another answerer instead of ending the turn.
    if ('rejected' in decision) throw questionRejection(decision.rejected)
    return { answers: decision.answers } satisfies AskUserQuestionAnswer
  })
  const connection = ctx.get('connection') as ConnectionHandle
  const home = (): string | undefined => ctx.remote.$host.home
  let closed = false

  /**
   * Mint a new cookie for this origin, at most one exchange at a time.
   *
   * The transport reports `connecting` only when it is retrying — the first
   * attempt never announces itself — so such a report means the previous socket
   * is gone and its Peer with it. The exchange itself can land while the forward
   * is still being rebuilt, which is why a failed one is retried rather than
   * abandoned: a cookie is what makes the next attempt succeed, and the retry
   * loop is the only thing that knows when the way through is open again.
   * @returns whether the cookie changed, which is what makes a retry worth
   *   forcing now instead of waiting out the transport's backoff.
   */
  let refreshing: Promise<boolean> | undefined
  const refreshPeer = (): Promise<boolean> => {
    if (refreshing !== undefined) return refreshing
    refreshing = exchangeConnection({
      baseUrl: attachment.baseUrl,
      token: launchToken,
      interactions: 'answer',
    }).then((exchange) => {
      const changed = exchange.cookie !== cookie
      cookie = exchange.cookie
      return changed
    }).catch(() => false).finally(() => {
      refreshing = undefined
    })
    return refreshing
  }

  let refreshTimer: ReturnType<typeof setTimeout> | undefined
  const stopRefresh = (): void => {
    if (refreshTimer === undefined) return
    clearTimeout(refreshTimer)
    refreshTimer = undefined
  }
  const scheduleRefresh = (): void => {
    if (closed || refreshTimer !== undefined) return
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined
      void attemptRefresh()
    }, 1_000)
    refreshTimer.unref?.()
  }
  const attemptRefresh = async (): Promise<void> => {
    // The state can heal between the event that scheduled this attempt and the
    // attempt itself. Exchanging now would mint a Peer the live mux socket is not
    // using — and every approval answer POST would then be refused as belonging
    // to another Peer, tearing down the event stream that asks for it. The live
    // socket is the authority: keep the cookie it opened with.
    if (connection.state.getSnapshot() === 'connected') {
      stopRefresh()
      return
    }
    const changed = await refreshPeer()
    if (closed) return
    if (connection.state.getSnapshot() === 'connected') {
      // The exchange itself raced the reconnect. Adopt the fresh cookie by
      // replacing the socket the transport just established; leaving the two on
      // different Peers is the failure the guard above exists to prevent.
      if (changed) connection.reconnect()
      return
    }
    // A fresh cookie only helps once something uses it, and the transport is
    // otherwise asleep in its backoff for up to ten seconds.
    if (changed) connection.reconnect()
    scheduleRefresh()
  }
  const stopPeerWatch = connection.state.subscribe(() => {
    if (closed) return
    if (connection.state.getSnapshot() === 'connected') {
      stopRefresh()
      // The socket that just became ready may have opened before a concurrent
      // cookie exchange finished. Its Peer is the Host's socket Peer, while the
      // HTTP path would carry the newer one; replace the socket so both halves
      // speak for the same Peer again.
      if (liveSocketCookie !== undefined && liveSocketCookie !== cookie) connection.reconnect()
      return
    }
    void attemptRefresh()
  })

  /**
   * Wait until the transport is carrying requests again.
   *
   * A window that lost its ssh forward, or a Host that restarted under it, has a
   * transport that answers nothing for a moment: the request fails at the socket
   * rather than at the Host. A bounded wait here is what turns that into a paste
   * that lands instead of a raw `fetch failed` in the transcript; when nothing
   * comes back, the message says so in words.
   * @param timeoutMs - how long to wait for a live generation.
   * @returns whether the transport reported connected before the deadline.
   */
  const waitForTransport = async (timeoutMs: number): Promise<boolean> => {
    if (connection.state.getSnapshot() === 'connected') return true
    return await new Promise<boolean>(resolve => {
      const timer = setTimeout(() => {
        unsubscribe()
        resolve(false)
      }, timeoutMs)
      const unsubscribe = connection.state.subscribe(() => {
        if (connection.state.getSnapshot() !== 'connected') return
        clearTimeout(timer)
        unsubscribe()
        resolve(true)
      })
    })
  }

  const terminalOf = (info: {
    id: string; title: string; cols: number; rows: number
    state: 'running' | 'exited' | 'failed'; exitCode: number | null; error?: string
  }): HostTerminal => ({
    id: info.id,
    title: info.title,
    cols: info.cols,
    rows: info.rows,
    state: info.state,
    exitCode: info.exitCode,
    ...(info.error === undefined ? {} : { error: info.error }),
  })

  // The columns' processes belong to the Host, so these two faces are the whole
  // client-side surface of the terminal and file panes: no pty, no file reads.
  const terminal: HostTerminals = {
    async environment(sessionId) {
      const value = unwrap(await ctx.remote.terminal.environment(sessionId as never))
      return { cwd: value.cwd, maxCols: value.maxCols, maxRows: value.maxRows, scrollback: value.scrollback }
    },
    async shells(sessionId) {
      return unwrap(await ctx.remote.terminal.shells(sessionId as never)).map(shell => ({
        path: shell.path,
        name: shell.name,
        args: shell.args,
      }))
    },
    async list(sessionId) {
      return unwrap(await ctx.remote.terminal.list(sessionId as never)).map(info => terminalOf(info))
    },
    async create(sessionId, request) {
      const created = unwrap(await ctx.remote.terminal.create(sessionId as never, {
        id: request.id as never,
        cols: request.cols,
        rows: request.rows,
        ...(request.shellPath === undefined ? {} : { shellPath: request.shellPath }),
      }))
      return terminalOf(created)
    },
    attach(sessionId, id) {
      const stream = ctx.remote.terminal.attach(sessionId as never, id as never)
      let failed: ((message: string) => void) | undefined
      return {
        onFrame(handler) {
          void (async () => {
            try {
              for await (const frame of stream) handler(frame)
              // The Host ended the attachment without an error: the terminal is
              // gone (its `state` frame already said so), or the carrier did.
              failed?.('the Host ended this terminal attachment')
            } catch (error) {
              failed?.(error instanceof Error ? error.message : String(error))
            }
          })()
        },
        onFailure(handler) { failed = handler },
        send: input => stream.send(input),
        dispose: () => stream.dispose(),
      }
    },
    async close(sessionId, id) {
      unwrap(await ctx.remote.terminal.close(sessionId as never, id as never))
    },
  }

  // The editor channel is per column, not per backend: one socket, one Neovim.
  const editor: HostEditor = {
    // The live cookie, not the one this backend opened with: an editor column
    // reconnects on its own, and after a socket loss only the newest cookie can
    // attach to the Neovim the Host kept.
    connect: () => createEditorChannel({ baseUrl: attachment.baseUrl, cookie: () => cookie }),
  }

  const workspaceFiles: HostWorkspaceFiles = {
    async stat(sessionId, path) {
      return unwrap(await ctx.remote.workspaceFiles.stat(sessionId as never, { path }))
    },
    async list(sessionId, path) {
      return unwrap(await ctx.remote.workspaceFiles.list(sessionId as never, { path }))
    },
    async read(sessionId, path, range) {
      return unwrap(await ctx.remote.workspaceFiles.read(sessionId as never, { path }, range ?? {}))
    },
    async readBytes(sessionId, path, options) {
      const value = unwrap(await ctx.remote.workspaceFiles.readBytes(sessionId as never, { path }, options ?? {}))
      return value.data instanceof Uint8Array ? value.data : Uint8Array.from(value.data as never)
    },
  }

  /**
   * Join the provider directory with each route's credential reference.
   *
   * The directory names the settings profile that activates a route; the
   * settings view is where a profile's `apiKeyEnv` (and its revision) comes
   * from, because only the Host may read a stored profile.
   */
  const describeProviders = async (): Promise<Array<ProviderProfile & { named: string | undefined; revision: number }>> => {
    const directory = unwrap(await ctx.remote.llm.listConfigurableProviders())
    const described = unwrap(await ctx.remote.settings.describe())
    return directory.map(entry => {
      const namespace = described.namespaces.find(candidate => candidate.ns === entry.settingsNs)
      const profile = namespace === undefined ? undefined : valueAt(namespace.value, entry.settingsPath)
      const named = namedKeyRef(profile)
      return {
        entry,
        named,
        keyRef: acceptsApiKey(entry, named) ? named ?? deriveKeyRef(entry.provider) : undefined,
        revision: namespace?.revision ?? 0,
      }
    })
  }

  return {
    get host() {
      const hostHome = home()
      return {
        url: attachment.baseUrl,
        instanceId: attachment.record.descriptor.instanceId,
        local: !('alias' in attachment),
        ...(hostHome === undefined ? {} : { home: hostHome }),
      }
    },

    get connection() {
      return {
        state: () => connection.state.getSnapshot(),
        subscribe: (handler: () => void) => connection.state.subscribe(handler),
      }
    },

    async ready() {
      if (connection.generation.getSnapshot() !== undefined) return
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          unsubscribe()
          reject(new Error(t('error.connectionTimeout')))
        }, 15_000)
        const check = (): void => {
          if (connection.generation.getSnapshot() === undefined) return
          clearTimeout(timer)
          unsubscribe()
          resolve()
        }
        const unsubscribe = connection.generation.subscribe(check)
        check()
      })
    },

    async listSessions() {
      const value = unwrap(await ctx.remote.session.list({}))
      return value.items
        .filter(summary => summary.origin !== 'subagent')
        .map(sessionOf)
        .sort((left, right) => right.updatedAt - left.updatedAt)
    },

    async searchSessions(query) {
      const abort = new AbortController()
      const items: TerminalSearchItem[] = []
      let hasMore = false
      try {
        for await (const frame of ctx.remote.session.searchStream({ query, archived: 'include' }, abort.signal)) {
          if (frame.type === 'matches') {
            for (const item of frame.items) items.push({ sessionId: item.sessionId, snippet: item.snippet })
          } else if (frame.type === 'done') {
            hasMore = frame.hasMore
          }
        }
      } finally {
        abort.abort()
      }
      return { items, hasMore }
    },

    async ensureWorkspace(path) {
      const request: WorkspaceCreateRequest = { path }
      return unwrap(await ctx.remote.workspace.create(request)).workspace.workspaceId
    },

    async defaultWorkspace() {
      // A Host with nothing in it can mint its own default workspace.
      const initialised = unwrap(await ctx.remote.workspace.initializeDefault())
      if (initialised !== undefined) {
        return { id: initialised.workspace.workspaceId, path: initialised.workspace.path }
      }
      // An established Host refuses that on purpose: it already has workspaces and
      // Sessions. Continue where that machine works — the newest Session's
      // directory is a path the Host proved it can open.
      const newest = unwrap(await ctx.remote.session.list({}))
        .items
        .filter(item => item.origin !== 'subagent' && (item.cwd ?? '').startsWith('/'))
        .sort((left, right) => right.updatedAt - left.updatedAt)[0]
      if (newest?.cwd === undefined) return undefined
      const id = unwrap(await ctx.remote.workspace.create({ path: newest.cwd } as WorkspaceCreateRequest)).workspace.workspaceId
      return { id, path: newest.cwd }
    },

    async createSession(workspaceId) {
      return unwrap(await ctx.remote.session.create({ workspaceId: workspaceId as never })).sessionId
    },

    follow(sessionId, handlers) {
      const abort = new AbortController()
      let lastSeq = -1
      const stream = ctx.remote.session.follow({
        address: { kind: 'session', sessionId: sessionId as never },
        maxMessages: 200,
        assistantStream: true,
      }, abort.signal)
      const emit = (event: { type: string; seq: number; time: number; data: unknown }): void => {
        if (event.seq <= lastSeq) return
        lastSeq = event.seq
        handlers.onEvent(event as TerminalSessionEvent)
      }
      const pump = async (): Promise<void> => {
        try {
          for await (const frame of stream as AsyncIterable<SessionFollowFrame>) {
            if (abort.signal.aborted) return
            if (frame.type === 'snapshot') {
              const pressure = pressureOf(frame.projections.values)
              if (pressure !== undefined) handlers.onContextPressure?.(pressure)
              const stats = sessionStatsOf(frame.projections.values)
              if (stats !== undefined) handlers.onSessionStats?.(stats)
              const usage = tokenUsageOf(frame.projections.values)
              if (usage !== undefined) handlers.onTokenUsage?.(usage)
              const permission = permissionOf(frame.projections.values)
              if (permission !== undefined) handlers.onPermission?.(permission)
              handlers.onInbox?.(inboxOf((frame.projections.values as { inbox?: unknown }).inbox))
              handlers.onUserQuestions?.(pendingQuestionsOf(
                (frame.projections.values as { userQuestions?: unknown }).userQuestions,
              ))
              for (const record of frame.records) emit(record.event)
              lastSeq = Math.max(lastSeq, frame.cursor)
              if (frame.assistantStream !== undefined) {
                if (frame.assistantStream.activeAttempt !== undefined) {
                  const chunks = expandAssistantStream(frame.assistantStream.activeAttempt.stream as readonly AssistantStreamRecord[])
                  const reasoning = chunks
                    .filter(entry => entry.chunk.type === 'reasoning-delta')
                    .map(entry => entry.chunk.type === 'reasoning-delta' ? entry.chunk.text : '')
                    .join('')
                  if (reasoning !== '') handlers.onReasoningDelta?.(reasoning)
                  const text = chunks
                    .filter(entry => entry.chunk.type === 'text-delta')
                    .map(entry => entry.chunk.type === 'text-delta' ? entry.chunk.text : '')
                    .join('')
                  if (text !== '') handlers.onAssistantDelta(text)
                }
              }
              continue
            }
            if (frame.type === 'assistant-stream') {
              if (frame.frame.type === 'chunk') {
                const chunk = frame.frame.chunk as { type?: string; text?: string }
                if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') handlers.onReasoningDelta?.(chunk.text)
                else if (chunk.type === 'text-delta' && typeof chunk.text === 'string') handlers.onAssistantDelta(chunk.text)
              } else if (frame.frame.type === 'end') {
                handlers.onAssistantEnd()
              }
              continue
            }
            emit(frame.event)
          }
        } catch (error) {
          if (!abort.signal.aborted) handlers.onError(error instanceof Error ? error.message : String(error))
        }
      }
      void pump()

      // Live projection updates (`contextPressure` occupancy, pending `inbox`) ride the
      // control stream, which is also where a reconnect re-reads the baseline.
      const controlAbort = new AbortController()
      const control = ctx.remote.session.control(controlAbort.signal)
      void (async () => {
        try {
          for await (const frame of control as AsyncIterable<SessionControlFrame>) {
            if (controlAbort.signal.aborted) return
            if (frame.type === 'baseline') {
              const block = frame.value.projections[sessionId as never]
              const pressure = pressureOf(block?.values)
              if (pressure !== undefined) handlers.onContextPressure?.(pressure)
              const stats = sessionStatsOf(block?.values)
              if (stats !== undefined) handlers.onSessionStats?.(stats)
              const usage = tokenUsageOf(block?.values)
              if (usage !== undefined) handlers.onTokenUsage?.(usage)
              const permission = permissionOf(block?.values)
              if (permission !== undefined) handlers.onPermission?.(permission)
              handlers.onInbox?.(inboxOf((block?.values as { inbox?: unknown } | undefined)?.inbox))
              handlers.onUserQuestions?.(pendingQuestionsOf(
                (block?.values as { userQuestions?: unknown } | undefined)?.userQuestions,
              ))
            } else if (frame.type === 'projection' && frame.sessionId === sessionId) {
              // One update carries every key the committed event changed.
              for (const change of frame.changes) {
                if (change.key === 'contextPressure') {
                  const pressure = pressureOf({ contextPressure: change.val })
                  if (pressure !== undefined) handlers.onContextPressure?.(pressure)
                } else if (change.key === 'sessionStats') {
                  const stats = sessionStatsOf({ sessionStats: change.val })
                  if (stats !== undefined) handlers.onSessionStats?.(stats)
                } else if (change.key === 'tokenUsage') {
                  const usage = tokenUsageOf({ tokenUsage: change.val })
                  if (usage !== undefined) handlers.onTokenUsage?.(usage)
                } else if (change.key === 'inbox') {
                  handlers.onInbox?.(inboxOf(change.val))
                } else if (change.key === 'userQuestions') {
                  handlers.onUserQuestions?.(pendingQuestionsOf(change.val))
                } else if (change.key === 'permissions') {
                  const permission = permissionOf({ permissions: change.val })
                  if (permission !== undefined) handlers.onPermission?.(permission)
                }
              }
            }
          }
        } catch {
          // Control stream loss is non-fatal; the follow stream owns the error path.
        }
      })()

      return () => {
        abort.abort()
        controlAbort.abort()
        stream.dispose()
        control.dispose()
      }
    },

    async savePaste(file) {
      const body = JSON.stringify({
        data: Buffer.from(file.data).toString('base64'),
        ...(file.mediaType === undefined ? {} : { mediaType: file.mediaType }),
        ...(file.name === undefined ? {} : { name: file.name }),
      })
      /**
       * One POST; `undefined` when the socket failed before the Host answered.
       *
       * A refusal the Host did answer (too large, unauthorised) is a real error
       * and is thrown: retrying it would fail the same way.
       */
      const post = async (): Promise<string | undefined> => {
        let response: Response
        try {
          response = await fetch(new URL('/api/paste', attachment.baseUrl), {
            method: 'POST',
            // The same cookie every other request on this origin carries; it is
            // re-read here because a reconnect replaces it.
            headers: { cookie, 'content-type': 'application/json' },
            body,
          })
        } catch {
          return undefined
        }
        if (!response.ok) {
          const detail = (await response.text().catch(() => '')).trim()
          throw new Error(t('error.pasteRejected', {
            status: String(response.status),
            reason: detail === '' ? response.statusText : detail,
          }))
        }
        const value = await response.json().catch(() => undefined) as { path?: unknown } | undefined
        if (typeof value?.path !== 'string' || value.path === '') throw new Error(t('error.pasteUnnamed'))
        return value.path
      }
      const first = await post()
      if (first !== undefined) return first
      // A forward that is being rebuilt comes back in a second or two; waiting
      // out that window is what turns a paste dropped by a blip into one that
      // lands. The bound stays short: the composer is blocked while it waits,
      // and a window that lost its Host for real is recovery's business.
      if (await waitForTransport(5_000)) {
        const second = await post()
        if (second !== undefined) return second
      }
      throw new Error(t('error.pasteUnreachable'))
    },

    async startupFacts(sessionId) {
      // Two sources, one answer: skills are a Harness Remote that already knows
      // which ones this Session's preset scope may invoke, and MCP servers are
      // the Host's own read of the documents the mounting plugin will use. The
      // same route also names what the Host failed to load, so the welcome block
      // can say so before the reader trusts the list below it.
      const [skills, startup] = await Promise.all([
        skillsOf(ctx, sessionId),
        startupRoute(attachment.baseUrl, cookie, sessionId),
      ])
      return { skills, mcp: startup.mcp, problems: startup.problems }
    },

    async gitBranch(cwd) {
      // The Host's existing `hulalaGit` gap plugin already owns Git reads; the
      // client only displays its `branches` result. Every failure (outside Git,
      // an older Host without the plugin, a dropped carrier) means "no branch
      // row" rather than an error in the rail.
      try {
        const result = await connection.rpc.call(
          '/api',
          'hulalaGit/branches',
          { args: { workspaceRoot: cwd } },
          AbortSignal.timeout(5_000),
        )
        if (!result.ok) return undefined
        const value = result.value as { current?: unknown } | null
        const branch = typeof value?.current === 'string' ? value.current.trim() : ''
        return branch === '' ? undefined : branch
      } catch {
        return undefined
      }
    },

    async prompt(sessionId, text, mode) {
      const request: SessionPromptRequest = {
        requestId: crypto.randomUUID() as never,
        sessionId: sessionId as never,
        mode,
        content: promptContent(text),
        clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }
      unwrap(await ctx.remote.session.prompt(request))
    },

    async removeQueued(sessionId, itemId) {
      unwrap(await ctx.remote.session.updateQueue({
        sessionId: sessionId as never,
        itemId: itemId as never,
        action: { kind: 'remove' },
      }))
    },

    async cancel(sessionId) {
      unwrap(await ctx.remote.session.cancel({ sessionId: sessionId as never }))
    },

    async modelCatalog() {
      return catalogOf(unwrap(await ctx.remote.models.catalog()))
    },

    async selectModel(sessionId, selection: TerminalModel) {
      const request: SessionSelectModelRequest = {
        sessionId: sessionId as never,
        provider: selection.provider,
        model: selection.model,
        ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort as never }),
      }
      unwrap(await ctx.remote.session.selectModel(request))
    },

    async permissionCatalog() {
      const catalog = unwrap(await ctx.remote.permissionPresets.catalog())
      const narrow = (option: { value: string; name: string; description?: string }): TerminalPermissionPreset => ({
        value: option.value,
        name: option.name,
        ...(option.description === undefined ? {} : { description: option.description }),
      })
      return {
        options: catalog.options.map(narrow),
        defaultOptions: catalog.defaultOptions.map(narrow),
        defaultPreset: catalog.defaultPreset,
      }
    },

    async setPermission(sessionId, preset) {
      unwrap(await ctx.remote.commands.execute(sessionId as never, `/permission ${preset}`, []))
    },

    async commandCatalog(sessionId) {
      const descriptors = unwrap(await ctx.remote.commands.list(sessionId as never))
      return descriptors.map(descriptor => ({
        name: descriptor.name,
        description: descriptor.description,
        ...(descriptor.definitionId === undefined ? {} : { definitionId: descriptor.definitionId }),
        ...(descriptor.input === undefined
          ? {}
          : {
              input: {
                hint: descriptor.input.hint,
                ...(descriptor.input.attachments === undefined ? {} : { attachments: descriptor.input.attachments }),
              },
            }),
      }))
    },

    async runCommand(sessionId, line) {
      const execution = unwrap(await ctx.remote.commands.execute(sessionId as never, line, []))
      if (execution === undefined) return undefined
      const result = execution.result
      return result.kind === 'success'
        ? {
            kind: 'success' as const,
            ...(result.text === undefined ? {} : { text: result.text }),
            ...(result.sourceEventSeq === undefined ? {} : { sourceEventSeq: result.sourceEventSeq as number }),
          }
        : { kind: 'error' as const, text: result.text }
    },

    async setDefaultPermission(preset) {
      // The revision is read immediately before the write: a Settings document
      // edited from another client in between must fail rather than overwrite.
      const described = unwrap(await ctx.remote.settings.describe())
      const namespace = described.namespaces.find(candidate => candidate.ns === PERMISSION_SETTINGS_NS)
      if (namespace === undefined) throw new Error(t('error.permissionDefaultUnavailable'))
      unwrap(await ctx.remote.settings.mutate(
        PERMISSION_SETTINGS_NS,
        [{ op: 'set', path: ['defaultPreset'], value: preset }],
        namespace.revision,
      ))
    },

    async pluginSettings() {
      const described = unwrap(await ctx.remote.settings.describe())
      const section = namespaceValue(described, 'subagent')
      const subagent = section === undefined
        ? undefined
        : {
            namespace: 'subagent',
            revision: section.revision,
            maxDepth: settingNumber(section.value, 'maxDepth', 1),
            maxActiveSubagents: settingNumber(section.value, 'maxActiveSubagents', 8),
          }
      const modelSection = namespaceValue(described, 'subagent-model-selection-settings')
      let modelOptions: TerminalSubagentModelOption[] = []
      if (modelSection !== undefined) {
        try {
          const catalog = unwrap(await ctx.remote.models.catalog())
          modelOptions = catalog.groups.flatMap(group => group.models.map(model => ({
            provider: group.id,
            model: model.id,
            providerName: group.name,
            modelName: model.name,
            available: true,
          })))
        } catch {
          // A catalogue failure keeps saved routes visible as unavailable below.
        }
      }
      const allowedModels = modelSection === undefined ? [] : settingRoutes(modelSection.value.allowedModels)
      const defaultModel = modelSection === undefined ? undefined : settingRoute(modelSection.value.defaultModel)
      if (modelSection !== undefined) {
        const known = new Set(modelOptions.map(option => `${option.provider}\0${option.model}`))
        for (const route of [...allowedModels, ...(defaultModel === undefined ? [] : [defaultModel])]) {
          const key = `${route.provider}\0${route.model}`
          if (known.has(key)) continue
          known.add(key)
          modelOptions.push({
            ...route,
            providerName: route.provider,
            modelName: route.model,
            available: false,
          })
        }
      }
      const subagentModels = modelSection === undefined
        ? undefined
        : {
            namespace: 'subagent-model-selection-settings',
            revision: modelSection.revision,
            enabled: settingBoolean(modelSection.value, 'enabled', false),
            allowedModels,
            ...(defaultModel === undefined ? {} : { defaultModel }),
            options: modelOptions,
          }
      const webSection = namespaceValue(described, 'web')
      const apiSection = namespaceValue(described, 'web-deepseek-api')
      const legacySection = namespaceValue(described, 'web-search-deepseek')
      let searchOptions: TerminalWebProviderOption[] = [
        { id: 'deepseek-search-api' },
        { id: 'deepseek-official' },
      ]
      let fetchOptions: TerminalWebProviderOption[] = [
        { id: 'http' },
        { id: 'deepseek-fetch-api' },
      ]
      try {
        const providers = unwrap(await ctx.remote.web.listProviders())
        const narrow = (entries: readonly { id: string; title?: string }[]): TerminalWebProviderOption[] =>
          entries.map(entry => ({ id: entry.id, ...(entry.title === undefined ? {} : { title: entry.title }) }))
        // The official Web page lists the built-in providers first in this
        // fixed order, then any plugin-provided provider in Host order.
        const ordered = (entries: readonly { id: string; title?: string }[], first: readonly string[]) => {
          const list = narrow(entries)
          return [
            ...first.flatMap(id => list.filter(entry => entry.id === id)),
            ...list.filter(entry => !first.includes(entry.id)),
          ]
        }
        if (providers.search.length > 0) {
          searchOptions = ordered(providers.search, ['deepseek-search-api', 'deepseek-official'])
        }
        if (providers.fetch.length > 0) {
          fetchOptions = ordered(providers.fetch, ['http', 'deepseek-fetch-api'])
        }
      } catch {
        // Fall back to the official provider ids when the web seam is absent.
      }
      const ensureSelected = (
        options: TerminalWebProviderOption[],
        selected: string | undefined,
      ): TerminalWebProviderOption[] => selected === undefined || options.some(option => option.id === selected)
        ? options
        : [...options, { id: selected }]
      const searchProvider = webSection === undefined ? undefined : settingString(webSection.value, 'searchProvider')
      const fetchProvider = webSection === undefined ? undefined : settingString(webSection.value, 'fetchProvider')
      const searchBase = webSection === undefined ? undefined : settingString(webSection.base, 'searchProvider')
      const fetchBase = webSection === undefined ? undefined : settingString(webSection.base, 'fetchProvider')
      const web = webSection === undefined
        ? undefined
        : {
            namespace: 'web',
            revision: webSection.revision,
            ...(searchProvider === undefined ? {} : { searchProvider }),
            ...(fetchProvider === undefined ? {} : { fetchProvider }),
            ...(searchBase === undefined ? {} : { searchBase }),
            ...(fetchBase === undefined ? {} : { fetchBase }),
            searchOptions: ensureSelected(searchOptions, searchProvider),
            fetchOptions: ensureSelected(fetchOptions, fetchProvider),
            ...(apiSection === undefined
              ? {}
              : {
                  api: {
                    namespace: 'web-deepseek-api',
                    revision: apiSection.revision,
                    count: settingNumber(apiSection.value, 'count', 10),
                    searchBilling: settingBilling(apiSection.value, 'searchBilling', 'auto'),
                    fetchBilling: settingBilling(apiSection.value, 'fetchBilling', 'auto'),
                    searchBillingBase: settingBilling(apiSection.base, 'searchBilling', 'auto'),
                    fetchBillingBase: settingBilling(apiSection.base, 'fetchBilling', 'auto'),
                    searchBillingLocked: settingString(apiSection.value, 'searchBaseURL') !== undefined
                      || settingString(apiSection.value, 'searchApiKeyEnv') !== undefined,
                    fetchBillingLocked: settingString(apiSection.value, 'fetchBaseURL') !== undefined
                      || settingString(apiSection.value, 'fetchApiKeyEnv') !== undefined,
                  },
                }),
            ...(legacySection === undefined
              ? {}
              : {
                  legacy: {
                    namespace: 'web-search-deepseek',
                    revision: legacySection.revision,
                    maxUses: settingNumber(legacySection.value, 'maxUses', 5),
                  },
                }),
          }
      const loopSection = namespaceValue(described, 'agent-loop')
      const agentLoop = loopSection === undefined
        ? undefined
        : {
            namespace: 'agent-loop',
            revision: loopSection.revision,
            maxParallelToolCalls: settingNumber(loopSection.value, 'maxParallelToolCalls', 10),
          }
      const bashShell = namespaceValue(described, 'bash-sandbox')
      const pwshShell = namespaceValue(described, 'pwsh-sandbox')
      const shellSection = bashShell ?? pwshShell
      const shell = shellSection === undefined
        ? undefined
        : {
            namespace: bashShell === undefined ? 'pwsh-sandbox' : 'bash-sandbox',
            revision: shellSection.revision,
            timeoutMs: settingNumber(shellSection.value, 'timeoutMs', 60_000),
            maxOutputBytes: settingNumber(shellSection.value, 'maxOutputBytes', 64_000),
          }
      const cuaSection = namespaceValue(described, 'ui-cua')
      const cuaEnabled = cuaSection === undefined ? false : settingBoolean(cuaSection.value, 'enabled', false)
      let blockSystemInput = cuaSection === undefined ? true : settingBoolean(cuaSection.value, 'blockSystemInput', true)
      let systemInputSupported = true
      let systemInputWritable = described.writable
      let status: TerminalCuaStatus | undefined
      let statusError: string | undefined
      if (cuaSection !== undefined && cuaEnabled) {
        try {
          const input = unwrap(await ctx.remote.cuaAccess.systemInputConfiguration())
          if (input.blocked === null) {
            systemInputSupported = false
          } else {
            blockSystemInput = input.blocked
            systemInputWritable = input.writable
          }
        } catch {
          // The provider did not expose the policy query; keep the profile value.
        }
        try {
          const raw = unwrap(await ctx.remote.cuaAccess.systemStatus())
          if (raw.platform === 'darwin') {
            status = {
              platform: 'darwin',
              accessibility: raw.accessibility,
              screenRecording: raw.screenRecording,
              ...(raw.helper.name === undefined ? {} : { helperName: raw.helper.name }),
              ...(raw.launchApplication?.name === undefined ? {} : { applicationName: raw.launchApplication.name }),
            }
          } else {
            status = {
              platform: 'windows',
              sessionLocked: raw.sessionLocked,
              captureAvailable: raw.captureAvailable,
              elevated: raw.elevated,
              ...(raw.helper.name === undefined ? {} : { helperName: raw.helper.name }),
            }
          }
        } catch (caught) {
          statusError = caught instanceof Error ? caught.message : String(caught)
        }
      }
      const cua = cuaSection === undefined
        ? undefined
        : {
            namespace: 'ui-cua',
            revision: cuaSection.revision,
            enabled: cuaEnabled,
            blockSystemInput,
            blockPreview: settingBoolean(cuaSection.value, 'blockPreview', false),
            blockAnimations: settingBoolean(cuaSection.value, 'blockAnimations', false),
            systemInputSupported,
            systemInputWritable,
            ...(status === undefined ? {} : { status }),
            ...(statusError === undefined ? {} : { statusError }),
          }
      return {
        writable: described.writable,
        ...(subagent === undefined ? {} : { subagent }),
        ...(subagentModels === undefined ? {} : { subagentModels }),
        ...(web === undefined ? {} : { web }),
        ...(agentLoop === undefined ? {} : { agentLoop }),
        ...(shell === undefined ? {} : { shell }),
        ...(cua === undefined ? {} : { cua }),
      }
    },

    async mutatePluginSettings(namespace, operations, expectedRevision) {
      const wire = operations.map(operation => operation.op === 'set'
        ? { op: 'set' as const, path: [...operation.path], value: operation.value as never }
        : { op: 'unset' as const, path: [...operation.path] })
      unwrap(await ctx.remote.settings.mutate(namespace, wire, expectedRevision))
    },

    async cuaRequestPermission(permission, locale) {
      unwrap(await ctx.remote.cuaAccess.requestPermission(permission, locale))
    },

    async cuaOpenSettings(permission, locale) {
      unwrap(await ctx.remote.cuaAccess.openSettings(permission, locale))
    },

    async loginProviders() {
      const [profiles, registered] = await Promise.all([
        describeProviders(),
        ctx.remote.llm.listProviders(),
      ])
      const active = new Set(unwrap(registered).map(provider => provider.id))
      const refs = [...new Set(profiles.flatMap(profile => profile.keyRef === undefined ? [] : [profile.keyRef]))].slice(0, 64)
      const credentials = refs.length === 0 ? {} : unwrap(await ctx.remote.credentials.describe(refs))
      return profiles.flatMap(profile => {
        if (profile.keyRef === undefined) return []
        const credential = credentials[profile.keyRef]
        return [{
          id: profile.entry.provider,
          name: profile.entry.displayName,
          active: active.has(profile.entry.provider),
          configured: credential?.configured === true,
          ...(credential?.source === undefined ? {} : { source: credential.source }),
          ...(profile.entry.defaultBaseURL === undefined ? {} : { baseURL: profile.entry.defaultBaseURL }),
        }]
      }).sort((left, right) =>
        Number(right.active) - Number(left.active)
        || Number(right.configured) - Number(left.configured)
        || left.name.localeCompare(right.name))
    },

    async login(providerId, apiKey) {
      const key = apiKey.trim()
      if (key === '') throw new Error(t('error.apiKeyRequired'))
      const profile = (await describeProviders()).find(candidate => candidate.entry.provider === providerId)
      if (profile === undefined) throw new Error(t('error.providerNotConfigurable', { provider: providerId }))
      if (profile.keyRef === undefined) {
        throw new Error(t('error.providerSignIn', { provider: profile.entry.displayName }))
      }
      // The pi-ai adapter only reads a stored key when the profile names its
      // reference, so record the derived one first, exactly like the Web Models
      // page; the DeepSeek adapter already ships `DEEPSEEK_API_KEY`.
      if (profile.entry.settingsNs === 'llm-pi-ai' && profile.named === undefined) {
        unwrap(await ctx.remote.settings.mutate(
          profile.entry.settingsNs,
          [{ op: 'set', path: [...profile.entry.settingsPath, 'apiKeyEnv'], value: profile.keyRef }],
          profile.revision,
        ))
      }
      unwrap(await ctx.remote.credentials.set(profile.keyRef, key))
    },

    async rename(sessionId, title) {
      unwrap(await ctx.remote.session.rename({ sessionId: sessionId as never, title }))
    },

    async readImage(sessionId, image) {
      // The reference is opaque and branded on the wire; this client only ever
      // passes back what the Session log handed it, so the envelope is rebuilt
      // from the narrowed fields rather than a second parsed shape.
      const value = unwrap(await ctx.remote.session.attachment({
        sessionId: sessionId as never,
        attachment: image as never,
      }))
      return Uint8Array.from(Buffer.from(value.data, 'base64'))
    },

    onApproval(handler) {
      return approvals.install(handler)
    },

    onQuestion(handler) {
      return questions.install(handler)
    },

    attachQuestionWait(sessionId, callId, signal) {
      const stream = ctx.remote.userQuestions.attachWait(sessionId as never, callId as never, signal)
      return {
        frames: stream,
        // Disposing the stream is what releases the Host's claim: it then
        // resumes its own deadline timer, so a window that stops showing the
        // card never leaves the question claimed by nobody.
        dispose: () => { stream.dispose() },
      }
    },

    async answerQuestion(sessionId, callId, answer) {
      const batch: AskUserQuestionAnswer = {
        answers: answer.map(item => ({
          id: item.id,
          selected: [...item.selected],
          ...(item.custom === undefined ? {} : { custom: item.custom }),
        })),
      }
      return unwrap(await ctx.remote.userQuestions.answer(sessionId as never, callId as never, batch))
    },

    onSessionStatus(handler) {
      return ctx.remote.$on('api-session/status', (sessionId, running) => { handler(sessionId, running) })
    },

    onSessionError(handler) {
      return ctx.remote.$on('api-session/error', (sessionId, message) => { handler(sessionId, message) })
    },

    onSessionList(handler) {
      const disposers = [
        ctx.remote.$on('api-session/added', summary => {
          if (summary.origin === 'subagent') return
          handler({ kind: 'added', session: sessionOf(summary) })
        }),
        ctx.remote.$on('api-session/removed', sessionId => { handler({ kind: 'removed', sessionId }) }),
        ctx.remote.$on('api-session/status', (sessionId, running) => { handler({ kind: 'status', sessionId, running }) }),
        ctx.remote.$on('api-session/activity', (sessionId, updatedAt) => { handler({ kind: 'activity', sessionId, updatedAt }) }),
      ]
      return () => { for (const dispose of disposers) dispose() }
    },

    get terminal(): HostTerminals {
      return terminal
    },

    get workspaceFiles(): HostWorkspaceFiles {
      return workspaceFiles
    },

    get editor(): HostEditor {
      return editor
    },

    async close() {
      if (closed) return
      closed = true
      stopPeerWatch()
      stopRefresh()
      agentScopes.clear()
      // The kernel owns a context it supplied; only a self-made one goes with
      // this backend.
      if (ownsContext) await ctx.fiber.dispose()
    },
  }
}
