/**
 * The agent's opening identity line: Hulala, not the Harness it runs on.
 *
 * DSH's prompt registry opens every system prompt with a `harness:identity`
 * section whose text is hardcoded upstream — "You are an AI agent powered by
 * DeepSeek Harness." A session therefore reads that sentence first and concludes
 * it *is* DeepSeek Harness, which is the mistake every model has repeated back
 * to us. Hulala is the product; the Harness is the engine underneath it.
 *
 * The sentence cannot be fixed where it is written. `node_modules` is replaced
 * by every `hulala update`, and the agent preset that mounts the registry is
 * rewritten from the installed bundle on every boot (see `seedHostProfile` in
 * `@hulala/runtime`), so a patch on either loses the line at the next upgrade.
 * What is stable is DSH's own public seam: the `system-prompt/assemble`
 * waterfall, which the registry documents as authoritative over the assembled
 * text. This plugin is Hulala's, mounted by `hulalaHost`, and no upstream merge
 * touches it. The managed `hulala` skill (`~/.agents/skills/hulala/`) carries the
 * longer explanation of the relationship for the model to read on demand.
 *
 * Upstream can still move the seam, so the rewrite has three cases in order and
 * the identity is never silently absent:
 *  1. the `harness:identity` section exists — its text is replaced;
 *  2. the section was renamed but still carries upstream's sentence — that
 *     section is rewritten in place;
 *  3. neither is present — Hulala's identity is added as its own section.
 *
 * Exactly one identity section survives in every case, so the prompt never says
 * both things. `apps/server/tests/promptIdentity.test.ts` fails when upstream
 * renames the section or rewords the sentence, which is the signal to update
 * {@link UPSTREAM_IDENTITY} rather than let the fallback rot.
 *
 * @module hulala-server/prompt-identity
 */
import type { Context } from '@deepseek-ai/cordis'
import type { AssembledSection } from '@deepseek-ai/dsh-system-prompt'

/**
 * What a Hulala Session is told it is.
 *
 * One sentence, and it names both halves of the relationship: the product the
 * user is talking to, and the engine underneath it. Models that heard only "DeepSeek
 * Harness" reintroduced the Harness as their own name; the product's name comes
 * first here so the rest of the prompt cannot outvote it.
 */
export const HULALA_IDENTITY = 'You are Hulala, an AI agent built on DeepSeek Harness.'

/** The section name upstream registers; matched first because it is stable. */
export const IDENTITY_SECTION = 'harness:identity'

/** Upstream's placement for the identity section; kept when the fallback adds it. */
const IDENTITY_ORDER = -1000

/** Upstream's sentence, matching the installed registry's own text. */
export const UPSTREAM_IDENTITY = 'You are an AI agent powered by DeepSeek Harness.'

/**
 * Replace the assembled identity with Hulala's, in place.
 *
 * Mutates the presentation the waterfall handed over, which is what the event
 * documents as authoritative. No section is duplicated and no other section is
 * touched.
 * @param sections - the assembled prompt sections, in prompt order.
 * @returns which rule matched, for tests and for a future diagnostic.
 */
export function rewriteIdentity(sections: AssembledSection[]): 'named' | 'sentence' | 'added' {
  const named = sections.find(section => section.name === IDENTITY_SECTION)
  if (named !== undefined) {
    named.text = HULALA_IDENTITY
    named.interpolate = false
    return 'named'
  }
  const sentence = sections.find(section => section.text.trim() === UPSTREAM_IDENTITY)
  if (sentence !== undefined) {
    sentence.text = HULALA_IDENTITY
    sentence.interpolate = false
    return 'sentence'
  }
  // A Host whose registry predates the section, or a future one that drops it:
  // prepend rather than lose the product's name. No `{{…}}` groups are involved,
  // so interpolation is off and the sentence reaches the model verbatim.
  sections.unshift({ name: IDENTITY_SECTION, text: HULALA_IDENTITY, interpolate: false, order: IDENTITY_ORDER })
  return 'added'
}

/**
 * Contribute Hulala's identity to every system prompt this Host assembles.
 *
 * Registration is unconditional and needs no `inject`. A Host whose profile has
 * no prompt registry never emits this waterfall, so the listener is inert — but
 * testing for the service at mount time would make the identity depend on boot
 * order, and a Host that lost the race would quietly keep upstream's sentence.
 * @param ctx - the Host's context, which is global, so every agent scope — the
 * user's Sessions and their subagents — receives the rewrite.
 */
export function apply(ctx: Context): void {
  ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
    // `prepend` makes this the first link in the chain, so awaiting `next()`
    // first makes the rewrite the last word: a later listener that rebuilds the
    // identity section cannot put upstream's sentence back.
    const assembly = await next()
    rewriteIdentity(assembly.sections)
    return assembly
  }, { prepend: true })
}

/** Cordis object-form plugin. */
export const promptIdentityPlugin = {
  name: 'hulala-prompt-identity',
  apply,
}
