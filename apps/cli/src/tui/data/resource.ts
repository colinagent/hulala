/**
 * One link from the conversation, and the machine that has to resolve it.
 *
 * A transcript's links are the model's own text, so they arrive in every form a
 * person writes a reference in: a URL, an absolute path, a file beside the one
 * being discussed, or a bare name that only ever meant something inside the
 * directory the Session runs in. Which of those a link is decides *who* resolves
 * it, and that is the whole point of this module.
 *
 * A Session belongs to exactly one Host. The file a link names lives in that
 * Host's filesystem, under its sandbox and its workspace root, so a path is only
 * ever meaningful there — resolving it here would name a file on a machine the
 * link was never about. The Host is also the only part of this pair that can
 * tell whether the file exists, so classification stops at "a path on the Host"
 * and leaves the answering to the `workspaceFiles` Remote that already does it.
 *
 * `http`, `https` and `mailto` are the opposite: they are location-independent,
 * and the browser that opens one is the browser in front of the reader, never a
 * browser on the far side of the link. Everything else is a path.
 *
 * A link is an **address**, and the part after `#` or a `:line` suffix is not
 * part of the file's name: the model writes `[a.md](notes/a.md#L8-L14)` when it
 * wants the reader to land on a passage, and the Host must be asked about
 * `notes/a.md`. Splitting the location off here is what keeps that click from
 * becoming a search for a file literally named `a.md#L8-L14`.
 *
 * @module hulala-cli/tui/data/resource
 */

/** What one link names, as far as this client can tell without asking. */
export type ResourceTarget =
  /** A browser's, on the machine the reader is sitting at. */
  | { readonly kind: 'url'; readonly url: string }
  /**
   * A path in the Host's filesystem, absolute or relative to the Session.
   *
   * `line` is the place inside the file the link pointed at, never part of the
   * path: `notes/a.md#L12` names one file and a line in it, and the Host has to
   * be asked about the name it can actually find.
   */
  | { readonly kind: 'path'; readonly path: string; readonly line?: number }
  /** Neither: a fragment, an unknown scheme, or an empty link. */
  | { readonly kind: 'other'; readonly text: string }

/** The schemes a browser opens; the only links that are not a file. */
const BROWSER_SCHEMES: ReadonlySet<string> = new Set(['http', 'https', 'mailto'])

/** `<scheme>:` at the start of a link. */
const SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/u

/** A Windows drive prefix, which no link ever means as a scheme. */
const DRIVE = /^[a-zA-Z]:[\\/]/u

/** `#L24` or `#L24-L30`: the line range GitHub-style links carry. */
const LINE_FRAGMENT = /^L(\d+)(?:-L(\d+))?$/u

/** `:24`, `:24-30` or `:24:5`: the suffix an editor writes after a path. */
const LINE_SUFFIX = /:(\d+)(?::\d+|-\d+)?$/u

/** `file:` with an optional authority, whose payload is a path. */
const FILE_URL = /^file:(?:\/\/([^/]*))?(\/.*)$/iu

/**
 * Take the location off a file destination and decode the name.
 *
 * A fragment is parsed in preference to a colon suffix, because a name may
 * legally contain a colon and `#L8` is the more explicit spelling. A range opens
 * at its first line and a column is consumed but not selected, which is what the
 * reader means by "take me there" — the Web client of the Session does the same,
 * so one link behaves identically in both clients.
 * @param destination - the link's target, scheme already removed.
 * @returns the decoded path and its first line, when the link named one.
 */
function splitLocation(destination: string): { path: string; line?: number } {
  const hash = destination.indexOf('#')
  const body = hash < 0 ? destination : destination.slice(0, hash)
  const suffix = hash < 0 ? LINE_SUFFIX.exec(body) : null
  const name = suffix === null ? body : body.slice(0, -suffix[0].length)
  const fragment = hash < 0 ? null : LINE_FRAGMENT.exec(destination.slice(hash + 1))
  const line = suffix === null
    ? fragment === null ? undefined : Number(fragment[1])
    : Number(suffix[1])
  return lineName(decodeOrRaw(name), line)
}

/** Decode one path body, keeping the raw text when the escapes are malformed. */
function decodeOrRaw(body: string): string {
  try {
    return decodeURIComponent(body)
  } catch {
    return body
  }
}

/** Keep a location only when it names a real line. */
function lineName(path: string, line: number | undefined): { path: string; line?: number } {
  if (line === undefined || !Number.isSafeInteger(line) || line < 1) return { path }
  return { path, line }
}

/**
 * Decide what one link names.
 *
 * A link is an address, not a filename: the fragment and any `:line` suffix name
 * a place inside the resource, so they are split off here and travel to the
 * viewer separately. A `file:` URL is a path in disguise, which is why it is
 * resolved by the Host like every other path — a terminal that opened `file:`
 * itself would open it on the wrong machine the moment the attachment is remote.
 * @param href - the link's target, exactly as the markdown carried it.
 * @returns what it names.
 */
export function classifyResource(href: string): ResourceTarget {
  const text = href.trim()
  if (text === '') return { kind: 'other', text: href }
  if (DRIVE.test(text)) return { kind: 'path', ...splitLocation(text) }
  const scheme = SCHEME.exec(text)?.[1]?.toLowerCase()
  if (scheme !== undefined && BROWSER_SCHEMES.has(scheme)) return { kind: 'url', url: text }
  if (scheme === 'file') {
    const file = FILE_URL.exec(text)
    // A remote host in a `file:` URL names another machine's path, which this
    // attachment cannot answer for; a local one (`localhost` or empty) is the
    // Host's own filesystem.
    const host = file?.[1] ?? ''
    if (file === null || (host !== '' && host.toLowerCase() !== 'localhost')) return { kind: 'other', text }
    return { kind: 'path', ...splitLocation(file[2] ?? '/') }
  }
  if (scheme !== undefined) return { kind: 'other', text }
  // A bare fragment or query addresses the page, not a file on any machine.
  if (text.startsWith('#') || text.startsWith('?')) return { kind: 'other', text }
  return { kind: 'path', ...splitLocation(text) }
}

/**
 * What the client knows about the Host it is attached to.
 *
 * Both facts come from the Host itself — the Session's directory and the Host's
 * own home — because neither can be read off this machine: a `~` in a link is
 * the far side's home.
 */
export interface HostResolveContext {
  /** The Session's directory, as the Host reported it; empty before one runs. */
  readonly cwd: string
  /** The Host's home directory, when it reported one. */
  readonly home?: string
}

/** `<scheme>:`-less absoluteness, on either kind of Host (`/x`, `C:\\x`). */
function isAbsolute(path: string): boolean {
  return path.startsWith('/') || DRIVE.test(path)
}

/**
 * Turn a link's path into the absolute path the Host should be asked about.
 *
 * A relative link is relative to the Session's directory, which is where the
 * model's tools ran and therefore where the name was written from. A `~` is
 * expanded against the Host's home, never this machine's.
 *
 * Nothing is normalized here: `workspaceFiles.stat` resolves the path against the
 * real filesystem and answers with the canonical `absolutePath`, which is what the
 * editor column opens. A client that folded `.` and `..` itself would be guessing
 * at a filesystem it cannot see, and symlinks would make the guess wrong.
 * @param context - the Host's own coordinates for this Session.
 * @param path - the path as the link wrote it.
 * @returns an absolute path, or the path as written when there is no base.
 */
export function hostPath(context: HostResolveContext, path: string): string {
  const text = path.trim()
  if (text === '~' || text.startsWith('~/')) {
    const home = context.home
    return home === undefined || home === '' ? text : `${home}${text.slice(1)}`
  }
  if (isAbsolute(text)) return text
  // No Session directory (before the first one opens): the Host still gets the
  // name as written, and its refusal names the path the link carried.
  return context.cwd === '' ? text : `${context.cwd}/${text}`
}

/** `code/kind:` — the prefix a Remote failure carries in front of its reason. */
const REMOTE_CODE = /^[a-z0-9-]+\/[a-z0-9-]+:\s*/u

/**
 * The reason a Host refused something, without the Remote code in front of it.
 *
 * The code (`workspace-files/missing`) is for a program to branch on; a reader
 * deciding whether the file was deleted or the Host is too old needs the
 * sentence behind it.
 * @param caught - whatever the Remote call threw.
 * @returns one line, always non-empty.
 */
export function hostReason(caught: unknown): string {
  const message = caught instanceof Error ? caught.message : String(caught)
  const reason = message.replace(REMOTE_CODE, '').trim()
  return reason === '' ? 'the Host refused the request' : reason
}
