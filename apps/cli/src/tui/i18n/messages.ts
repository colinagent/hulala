/**
 * The shape of one client-language message table.
 *
 * Both tables implement this interface, so a key added here is a compile error
 * until every language has it. Entries that interpolate values are functions;
 * `t()` takes their parameters, so a caller cannot forget one either.
 *
 * @module hulala-cli/tui/i18n/messages
 */

/** Every string the terminal client itself writes. */
export interface MessageTable {
  'language.title': string
  'language.footer': string
  'language.optionEn': string
  'language.optionZh': string
  'language.problemEnv': (params: { value: string }) => string
  'language.problemConfig': (params: { reason: string }) => string
  'language.saveFailed': (params: { reason: string }) => string
  'language.changed': (params: { language: string }) => string

  'mermaid.incomplete': (params: { warning: string }) => string

  'clipboard.tooLarge': string
  'clipboard.wayland': string
  'clipboard.x11': string
  'clipboard.unsupported': string

  'changelog.updated': (params: { version: string }) => string
  'changelog.none': (params: { version: string }) => string

  'slash.help': string
  'slash.sessions': string
  'slash.new': string
  'slash.resume': string
  'slash.model': string
  'slash.permission': string
  'slash.thinking': string
  'slash.login': string
  'slash.rename': string
  'slash.cancel': string
  'slash.status': string
  'slash.plugins': string
  'slash.changelog': string
  'slash.editor': string
  'slash.terminal': string
  'slash.reasoning': string
  'slash.clear': string
  'slash.update': string
  'slash.remote': string
  'slash.restart': string
  'slash.quit': string
  'slash.language': string
  'slash.nvim': string
  'slash.rail': string
  'slash.chat': string
  'slash.commands': string
  'slash.keys': string
  'slash.createAutoTask': string
  'list.moveHint': string

  'palette.group.host': string
  'host.goal': string
  'host.plan': string
  'host.feedback': string
  'host.compact': string
  'host.permission': string
  'host.export': string

  'keymap.action.quit': string
  'keymap.action.interrupt': string
  'keymap.action.cancel': string
  'keymap.action.thinking': string
  'keymap.action.dequeue': string
  'keymap.action.expand': string
  'keymap.action.pasteImage': string
  'notice.pasteProblem': (values: { reason: 'empty' | 'too-large' | 'unsupported' | 'no-reader' | 'not-a-file' }) => string
  'keymap.action.redraw': string
  'keymap.action.sessionPrevious': string
  'keymap.action.sessionNext': string
  'keymap.action.rail': string
  'keymap.action.chat': string
  'keymap.action.terminal': string
  'keymap.action.editor': string
  'keymap.action.focusLeft': string
  'keymap.action.focusRight': string
  'keymap.action.editorOnly': string
  'keymap.action.commands': string
  'keymap.action.interactions': string
  'keymap.action.dividerLeft': string
  'keymap.action.dividerRight': string
  'keymap.title': string
  'keymap.footer': string
  'keymap.none': string
  'keymap.unbound': string
  'keymap.reloaded': (params: { count: number }) => string
  'keymap.problem.unreadable': (params: { reason: string }) => string
  'keymap.problem.malformed': (params: { reason: string }) => string
  'keymap.problem.unknownAction': (params: { action: string }) => string
  'keymap.problem.badKeys': (params: { action: string }) => string
  'keymap.problem.badKey': (params: { action: string; key: string }) => string
  'keymap.problem.duplicate': (params: { key: string; first: string; second: string }) => string
  'keymap.problem.noExit': string

  'palette.title': string
  'palette.footer': string
  'palette.noMatch': string
  'palette.hint': string
  'palette.group.session': string
  'palette.group.model': string
  'palette.group.frame': string
  'palette.group.app': string

  'help.title': string
  'help.keys': string
  'help.close': string
  'help.key.submit': string
  'help.key.move': string
  'help.key.thinking': (params: { thinking: string }) => string
  'help.key.escape': (params: { interrupt: string }) => string
  'help.key.exit': (params: { cancel: string; quit: string; redraw: string; expand: string }) => string
  'help.key.columns': (params: {
    rail: string
    terminal: string
    editor: string
    focusLeft: string
    focusRight: string
    editorOnly: string
    dividerLeft: string
    dividerRight: string
  }) => string
  'help.key.sessions': (params: { previous: string; next: string }) => string
  'help.key.commands': (params: { commands: string }) => string
  'help.key.rail': string
  'help.key.more': string
  'help.key.mouse': string

  'approval.title': string
  'approval.footer': string
  'approval.fullAccessHint': string
  'approval.fullAccessDetail': string
  'approval.delegateHint': string
  'confirm.title': string
  'confirm.body': string
  'confirm.failed': string
  'confirm.footer': string
  'conflict.title': string
  'conflict.body': (params: { name: string }) => string
  'conflict.detail': string
  'conflict.footer': string

  'question.title': string
  'question.custom': string
  'question.otherPrefix': string
  'question.footer.type': string
  'question.footer.confirm': string
  'question.footer.custom': string
  'question.footer.multi': string
  'question.footer.single': string
  'question.footer.timed': string
  'question.approvalTitle': string
  'question.countdown': (params: { n: number }) => string
  'question.parked': (params: { key: string }) => string
  'question.expired': string
  'question.continuedTitle': string
  'question.answerQueued': string
  'question.gone': string

  'resume.title': string
  'resume.currentFolder': string
  'resume.allFolders': string
  'resume.noContent': string
  'resume.noSession': string
  'resume.running': string
  'resume.pending': string
  'resume.more': string
  'resume.footer': string

  'selector.model.noProviders': string
  'selector.model.hint': string
  'selector.model.search': string
  'selector.model.noMatch': string
  'selector.model.default': string
  'selector.model.reasoning': (params: { effort: string }) => string
  'selector.model.name': (params: { name: string }) => string
  'selector.model.notAvailable': string
  'selector.model.reasoningLabel': string
  'selector.model.footer': string
  'selector.login.selectTitle': string
  'selector.login.search': string
  'selector.login.configured': string
  'selector.login.notConfigured': string
  'selector.login.noMatch': string
  'selector.login.footer': string
  'selector.login.apiKeyTitle': (params: { provider: string }) => string
  'selector.login.apiKeyPrompt': (params: { provider: string }) => string
  'selector.login.storage': string
  'selector.login.footerKeys': string
  'selector.thinking.title': string
  'selector.thinking.default': string
  'selector.thinking.footer': string
  'selector.thinking.persists': string
  'selector.permission.title': string
  'selector.permission.default': string
  'selector.permission.sessionOnly': string
  'selector.permission.exp': string
  'selector.permission.footer': string
  'selector.permission.persists': string
  'selector.permission.fullAccess': string
  'selector.permission.empty': string

  'permission.preset.readOnly': string
  'permission.preset.workspaceWrite': string
  'permission.preset.fullAccess': string
  'permission.preset.custom': string
  'permission.preset.auto': string

  'plugins.title': string
  'plugins.builtIn': string
  'plugins.empty': string
  'plugins.readOnly': string
  'plugins.value.on': string
  'plugins.value.off': string
  'plugins.status.busy': string
  'plugins.status.saved': string
  'plugins.status.refreshing': string
  'plugins.error.unavailable': string
  'plugins.error.integer': string
  'plugins.error.minimum': (params: { min: number }) => string
  'plugins.error.range': (params: { min: number; max: number }) => string
  'plugins.footer.list': string
  'plugins.footer.detail': string
  'plugins.footer.cua': string
  'plugins.footer.models': string
  'plugins.footer.choice': string
  'plugins.footer.edit': string
  'plugins.subagent.title': string
  'plugins.subagent.description': string
  'plugins.subagent.maxDepth': string
  'plugins.subagent.maxActive': string
  'plugins.subagent.models': string
  'plugins.subagent.modelSelection': string
  'plugins.subagent.defaultModel': string
  'plugins.subagent.inherit': string
  'plugins.subagent.allowedModels': string
  'plugins.subagent.modelsOn': (params: { count: number }) => string
  'plugins.subagent.modelsOff': string
  'plugins.subagent.needModel': string
  'plugins.subagent.unavailable': string
  'plugins.web.title': string
  'plugins.web.description': string
  'plugins.web.searchProvider': string
  'plugins.web.fetchProvider': string
  'plugins.web.automatic': string
  'plugins.web.count': string
  'plugins.web.searchBilling': string
  'plugins.web.fetchBilling': string
  'plugins.web.legacyMaxUses': string
  'plugins.web.billingLocked': string
  'plugins.web.provider.searchApi': string
  'plugins.web.provider.legacySearch': string
  'plugins.web.provider.localFetch': string
  'plugins.web.provider.fetchApi': string
  'plugins.billing.auto': string
  'plugins.billing.account': string
  'plugins.billing.apiKey': string
  'plugins.agentLoop.title': string
  'plugins.agentLoop.description': string
  'plugins.agentLoop.maxParallel': string
  'plugins.shell.title': string
  'plugins.shell.description': string
  'plugins.shell.timeout': string
  'plugins.shell.maxOutput': string
  'plugins.cua.title': string
  'plugins.cua.description': string
  'plugins.cua.enable': string
  'plugins.cua.permissions': string
  'plugins.cua.permission.accessibility': string
  'plugins.cua.permission.screenRecording': string
  'plugins.cua.allowed': string
  'plugins.cua.notAllowed': string
  'plugins.cua.unknown': string
  'plugins.cua.needEnable': string
  'plugins.cua.statusFailed': (params: { reason: string }) => string
  'plugins.cua.preferences': string
  'plugins.cua.allowSystemInput': string
  'plugins.cua.fixedByProvider': string
  'plugins.cua.showPreview': string
  'plugins.cua.showAnimations': string
  'plugins.cua.windowsDesktop': string
  'plugins.cua.windowsUnlocked': string
  'plugins.cua.windowsLocked': string
  'plugins.cua.windowsUnknown': string
  'plugins.cua.windowsCapture': string
  'plugins.cua.windowsCaptureAvailable': string
  'plugins.cua.windowsCaptureUnavailable': string
  'plugins.cua.helper': string
  'plugins.cua.permissionRequested': string
  'plugins.cua.settingsOpened': string

  'status.disconnected': (params: { restart: string }) => string
  'status.update': (params: { version: string }) => string
  'status.cacheHit': (params: { percent: string }) => string
  'status.pendingInteractions': (params: { n: number }) => string
  'status.parkedInteractions': (params: { n: number; key: string }) => string
  'status.updateAvailable': (params: { version: string }) => string
  'status.label.host': string
  'status.label.session': string
  'status.label.cwd': string
  'status.label.model': string
  'status.label.pane': string
  'status.label.rail': string
  'status.label.chat': string
  'status.label.turn': string
  'status.label.permission': string
  'status.label.defaultPermission': string
  'status.value.focus': string
  'status.value.visible': string
  'status.value.hidden': string
  'status.value.running': string
  'status.value.idle': string

  'hint.rail': string
  'hint.terminal': string
  'hint.editor': string
  'hint.editorOnly': string
  'hint.palette': string
  'hint.focus': string
  'hint.quit': string
  'hint.escape': string
  'hint.expand': string
  'hint.thinking': string
  'hint.queue': string
  'hint.commands': string

  'running.idle': string
  'running.elapsed': (params: { duration: string }) => string

  'pending.steering': string
  'pending.followUp': string
  'pending.attachments': string
  'pending.editHint': string

  'rail.search': string
  'rail.newRow': string
  'rail.newLabel': string
  'rail.more': (params: { hidden: number }) => string
  'rail.less': string
  'rail.all': string
  'rail.now': string
  'rail.minutes': (params: { n: number }) => string
  'rail.hours': (params: { n: number }) => string
  'rail.days': (params: { n: number }) => string
  'rail.months': (params: { n: number }) => string
  'rail.years': (params: { n: number }) => string
  'rail.tooNarrow': string

  'ime.noEnglishSource': string

  'transcript.summary': string
  /** One slash command the Host executed, rendered as a step row. */
  'command.title': string
  'command.running': string
  'command.done': string
  'command.failed': string
  /** The `/compact` row's own states, matching the web transcript. */
  'command.compacting': string
  'command.compacted': (params: { items: number; tokens: number }) => string
  'tool.in': string
  'tool.out': string
  'user.moreLines': (params: { n: number }) => string
  'tool.moreLines': (params: { n: number }) => string
  'tool.earlierLines': (params: { n: number }) => string
  'tool.exit': (params: { code: string }) => string
  'tool.signal': (params: { signal: string }) => string
  'think.label': string
  'think.moreLines': (params: { n: number }) => string

  'banner.interrupt': string
  'banner.clearExit': string
  'banner.commands': string
  'banner.bash': string
  'banner.sessions': string
  'banner.terminal': string
  'banner.editor': string
  'banner.chat': string
  'banner.expand': string
  'banner.more': string

  'startup.problems': string
  'startup.skills': string
  'startup.mcp': string

  'notice.cancelRequested': string
  'notice.openUnavailable': (params: { target: string }) => string
  'notice.openFailed': (params: { target: string; reason: string }) => string
  'notice.browserFailed': (params: { url: string }) => string
  'notice.renamed': (params: { title: string }) => string
  'notice.noQueued': string
  'notice.restored': (params: { count: number }) => string
  'notice.kept': (params: { count: number }) => string
  'notice.reasoning': (params: { mode: string }) => string
  'notice.model': (params: { selection: string }) => string
  'notice.thinking': (params: { level: string }) => string
  'notice.permission': (params: { preset: string; nextSession: string }) => string
  'notice.permissionDefault': (params: { preset: string }) => string
  'notice.permissionDefaultFailed': (params: { preset: string; reason: string }) => string
  'notice.createdSession': (params: { id: string }) => string
  'notice.savedKey': (params: { provider: string }) => string
  'notice.approval': (params: { outcome: string }) => string
  'notice.approvalFullAccess': (params: { preset: string }) => string
  'notice.approvalFullAccessFailed': (params: { reason: string }) => string
  'notice.approvalFullAccessUnavailable': string
  'notice.approvalDelegated': (params: { tool: string; session: string }) => string
  'notice.approvalLost': string
  'notice.approvalRetried': string
  'notice.questionDelegated': (params: { session: string }) => string
  'notice.questionAnswerFailed': (params: { reason: string }) => string
  'notice.approvalThisSession': string
  'notice.connectionUnavailable': (params: { reason: string }) => string
  'choice.footer': string
  'remote.restartUnavailable': string
  'remote.stopFailed': (values: { alias: string }) => string
  'remote.title': string
  'remote.hint': string
  'remote.empty': string
  'remote.local': string
  'remote.checking': (values: { alias: string }) => string
  'remote.already': (values: { host: string }) => string
  'remote.cancelled': (values: { alias: string }) => string
  'remote.installing': (values: { alias: string }) => string
  'remote.installFailed': (values: { alias: string; reason: string }) => string
  'remote.clientUpdate': (values: { alias: string }) => string
  'remote.unreachable': (values: { alias: string }) => string
  'remote.install.title': (values: { alias: string }) => string
  'remote.install.body': string
  'remote.update.title': (values: { alias: string }) => string
  'remote.update.body': string
  'remote.installHint': string
  'remote.updateHint': string
  'notice.sessionUnavailable': (values: { reason: string }) => string
  'notice.remoteLost': (values: { alias: string }) => string
  'notice.hostStopped': (params: { version: string }) => string
  'notice.hostReplaced': string
  'notice.remoteReviving': (params: { alias: string }) => string
  'notice.remoteReattaching': (params: { alias: string }) => string
  'notice.remoteStuck': (params: { alias: string }) => string
  'notice.remoteUnreachable': (params: { alias: string }) => string
  'notice.reconnected': (params: { alias: string }) => string
  'notice.reconnectedLocal': string
  'notice.hostMismatch': (params: { host: string; client: string }) => string
  'notice.resumeMissing': (params: { id: string }) => string

  'error.unknownCommand': (params: { command: string }) => string
  'error.unknownProvider': (params: { provider: string }) => string
  'error.modelUsage': string
  'error.thinkingUnavailable': string
  'error.thinkingUnknown': (params: { level: string; levels: string }) => string
  'error.permissionUsage': string
  'error.permissionDefaultUnavailable': string
  'error.permissionDefaultNotStorable': string
  'error.noProvider': string
  'error.languageUnsupported': (params: { value: string }) => string
  'error.pluginRender': (params: { plugin: string; id: string; reason: string }) => string
  'error.pluginLoad': (params: { plugin: string; reason: string }) => string
  'error.apiKeyRequired': string
  'error.providerNotConfigurable': (params: { provider: string }) => string
  'error.providerSignIn': (params: { provider: string }) => string
  'error.connectionTimeout': string
  'error.pasteRejected': (params: { status: string; reason: string }) => string
  'error.pasteUnnamed': string
  'error.pasteRouteMissing': string
  'error.pasteUnreachable': string

  'pane.unavailable': (params: { pane: string; reason: string }) => string
  'pane.terminal': string
  'pane.editor': string
  'pane.noPty': string
  'pane.hostBehind': (values: { pane: string }) => string
  'pane.noEditor': string
  'pane.notDirectory': (params: { path: string }) => string
  'pane.tooNarrow': (params: { columns: number }) => string

  'update.installing': string
  'update.cannotSelf': string
  'update.available': (params: { current: string; latest: string }) => string
  'update.downloaded': (params: { version: string }) => string
  'update.restarting': (params: { version: string }) => string
  'update.preflight.title': string
  'update.preflight.host': (params: { version: string }) => string
  'update.preflight.running': (params: { count: number }) => string
  'update.preflight.windows': string
  'update.preflight.editor': string
  'update.preflight.footer': string
  'update.entryMissing': string
  'update.installed': string
  'update.exitCode': (params: { code: number }) => string

  'input.pressAgain': string
  'input.keepPanel': string

  'plain.summary': string
  'plain.approval': (params: { tool: string }) => string
  'plain.approvalHint': string
  'plain.approvalOtherSession': (params: { session: string }) => string
  'plain.session': (params: { id: string }) => string
  'plain.turnFailed': string
  'plain.turnCancelled': string
  'plain.sessionError': string
  'plain.unknownCommand': (params: { command: string }) => string
  'plain.questionPrompt': string
  'plain.questionRequired': string

  'reasoning.tail': string
  'reasoning.full': string
  'reasoning.hidden': string

  'composer.autoTaskSeed': string
}

/** Every key a caller may pass to `t()`. */
export type MessageKey = keyof MessageTable

/** The parameters one key takes, or an empty tuple for a plain string. */
export type MessageParameters<K extends MessageKey> =
  MessageTable[K] extends (...args: infer A) => string ? A : []
