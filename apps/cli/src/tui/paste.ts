/**
 * What a clipboard read becomes in the draft.
 *
 * A paste is text, the way pi does it: a screenshot or a copied file is stored
 * on the Host's machine and its **path** is inserted, so the model opens it with
 * its own tools and the user can see, keep and re-use what was pasted. That is
 * also the only shape that works behind `hulala ssh`: the model's tools run on
 * the Host, and a path from this machine's `/var/folders/...` names nothing
 * there, so anything that crosses is written on the far side first.
 *
 * The rules are here rather than in the command plugin because they are the part
 * with decisions in them — which paths are kept, which are copied — and the
 * plugin around them is only clipboard reading and cursor insertion.
 *
 * @module hulala-cli/tui/paste
 */
import { basename } from 'node:path'
import type { PasteFile } from './data/remote.js'
import {
  PASTE_MAX_BYTES,
  imageMediaTypeOf,
  type ClipboardImage,
  type ClipboardPaste,
  type PasteImageProblem,
} from './clipboard.js'

/** What one clipboard path is, before any of its bytes are read. */
export interface LocalFileInfo {
  /** Byte size on disk. */
  readonly size: number
  /** False for a directory, a device, a fifo: nothing pasteable as a file. */
  readonly regular: boolean
}

/** What one paste needs from the Host, injected so a test needs no daemon. */
export interface PasteTarget {
  /** Whether the Host's filesystem is this machine's. */
  readonly local: boolean
  /** Write one file on the Host and return the absolute path there. */
  readonly save: (file: PasteFile) => Promise<string>
  /** Read one file from this machine, for a copy that has to cross. */
  readonly read: (path: string) => Promise<Uint8Array>
  /**
   * Stat one clipboard path.
   *
   * A copy that has to cross is refused on its size *before* its bytes are read:
   * the clipboard can name a 2 GB video, and reading it to discover that it is
   * too large would put the client's own memory on the line. Absent on a target
   * that cannot stat, and the read's own size check is then the backstop.
   */
  readonly inspect?: (path: string) => Promise<LocalFileInfo | undefined>
}

/** What the draft receives: text, a list of paths, or the reason for nothing. */
export type PastedDraft =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'paths'; readonly paths: readonly string[] }
  | { readonly kind: 'refused'; readonly reason: PasteImageProblem }

/**
 * Turn one clipboard read into the draft's content.
 * @param pasted - what the clipboard held.
 * @param target - the Host's write side and this machine's read side.
 * @returns text to insert, paths to insert, or why there is nothing.
 */
export async function draftFromClipboard(pasted: ClipboardPaste, target: PasteTarget): Promise<PastedDraft> {
  if (pasted.kind === 'empty') return { kind: 'refused', reason: pasted.reason }
  if (pasted.kind === 'text') return { kind: 'text', text: pasted.text }
  if (pasted.kind === 'image') {
    const path = await target.save({
      data: Buffer.from(pasted.image.data, 'base64'),
      mediaType: pasted.image.mediaType,
    })
    return { kind: 'paths', paths: [path] }
  }
  // A local Host already has these files, and copying would only duplicate what
  // the user keeps editing; another machine has none of them, so the bytes cross
  // once and the stored copy's path is what goes into the draft.
  if (target.local) return { kind: 'paths', paths: [...pasted.paths] }
  const copied: string[] = []
  for (const path of pasted.paths) {
    const info = await target.inspect?.(path)
    if (info !== undefined && !info.regular) return { kind: 'refused', reason: 'not-a-file' }
    // The same ceiling a screenshot gets: the route on the far side refuses
    // anything larger, and saying so here names the file that was too big.
    if (info !== undefined && info.size > PASTE_MAX_BYTES) return { kind: 'refused', reason: 'too-large' }
    const data = await target.read(path)
    // Backstop: the file can grow between the stat and the read.
    if (data.length > PASTE_MAX_BYTES) return { kind: 'refused', reason: 'too-large' }
    copied.push(await target.save({ data, name: basename(path) }))
  }
  return { kind: 'paths', paths: copied }
}

/**
 * What one clipboard read becomes inside the editor column.
 *
 * The editor has no draft to put a path into: its Neovim owns the note on the
 * Host. An image therefore travels as bytes, and anything that is not an image
 * leaves `Ctrl-V` to Neovim's own meaning rather than swallowing the key.
 */
export type EditorImageRead =
  | { readonly kind: 'image'; readonly image: ClipboardImage }
  | { readonly kind: 'none' }
  | { readonly kind: 'refused'; readonly reason: PasteImageProblem }

/** How the editor paste reads a copied file from this machine, injected for tests. */
export interface EditorImageTarget {
  readonly read: (path: string) => Promise<Uint8Array>
  readonly inspect?: (path: string) => Promise<LocalFileInfo | undefined>
}

/** File extensions that name an image even before its bytes are read. */
const IMAGE_NAME = /\.(?:png|jpe?g|webp|gif)$/iu

/**
 * Turn one clipboard read into the image bytes the editor sends to its Host.
 *
 * A screenshot is already pixels. A Finder copy is a path on this machine, so
 * the bytes are read here and cross the same way — the Host may be another
 * computer, and a path from this one would name nothing there. Text and
 * non-image files return `none` so the key keeps its Neovim behaviour.
 * @param pasted - what the clipboard held.
 * @param target - this machine's file read side.
 * @returns the image to send, no image, or why an image cannot be sent.
 */
export async function editorImageFromClipboard(
  pasted: ClipboardPaste,
  target: EditorImageTarget,
): Promise<EditorImageRead> {
  if (pasted.kind === 'image') return { kind: 'image', image: pasted.image }
  if (pasted.kind === 'empty') {
    return pasted.reason === 'too-large'
      ? { kind: 'refused', reason: pasted.reason }
      : { kind: 'none' }
  }
  if (pasted.kind !== 'files') return { kind: 'none' }
  for (const path of pasted.paths) {
    let info: LocalFileInfo | undefined
    try {
      info = await target.inspect?.(path)
    } catch {
      continue
    }
    if (info !== undefined && !info.regular) continue
    if (info !== undefined && info.size > PASTE_MAX_BYTES) {
      if (IMAGE_NAME.test(path)) return { kind: 'refused', reason: 'too-large' }
      continue
    }
    let bytes: Uint8Array
    try {
      bytes = await target.read(path)
    } catch {
      continue
    }
    if (bytes.length === 0 || bytes.length > PASTE_MAX_BYTES) {
      if (IMAGE_NAME.test(path)) return { kind: 'refused', reason: 'too-large' }
      continue
    }
    const mediaType = imageMediaTypeOf(bytes)
    if (mediaType === undefined) continue
    return {
      kind: 'image',
      image: { data: Buffer.from(bytes).toString('base64'), mediaType, bytes: bytes.length },
    }
  }
  return { kind: 'none' }
}
