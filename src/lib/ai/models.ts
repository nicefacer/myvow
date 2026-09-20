/**
 * The two models the product runs on, and where they are served.
 *
 * MyVow's models are Meta Llama 3.1, served through Together AI. There are two,
 * matching the two SKUs the /ai pricing page lists:
 *
 *   myvow-restore-8b   Llama 3.1 8B  -- triage, classification, screening
 *   myvow-restore-70b  Llama 3.1 70B -- full pastoral guidance and plans
 *
 * Nothing here talks to OpenAI. Together AI exposes an OpenAI-compatible API,
 * so both the `openai` SDK (pointed at Together's base URL) and the Vercel AI
 * SDK (through a Together provider) can reach it; src/lib/ai/together.ts builds
 * those clients from the ids below.
 *
 * The product id (`myvow-restore-8b`) is stable: it is what the pricing page
 * shows, what a token-metering row records, and the default on
 * ChatRestoreSubscription.model. The Together model string it resolves to is
 * NOT stable -- it is a base instruct model today and becomes a fine-tune id
 * once we train one on Together, which is the whole reason the resolution is
 * env-overridable. Swapping in a fine-tune is then a deployment variable, not
 * a code change, and no call site has to learn the new name.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** The stable, product-facing model ids. These are what the rest of the app names. */
export const RESTORE_8B = 'myvow-restore-8b'
export const RESTORE_70B = 'myvow-restore-70b'

export type RestoreModelId = typeof RESTORE_8B | typeof RESTORE_70B

/**
 * Where each product id is served today.
 *
 * The MVP runs the base Meta Llama 3.1 Instruct Turbo checkpoints on Together
 * AI -- no fine-tune exists yet; that is a post-raise step. When one does, set
 * MYVOW_RESTORE_8B_MODEL / MYVOW_RESTORE_70B_MODEL to the Together fine-tune id
 * and nothing else moves.
 */
const DEFAULT_TOGETHER_MODEL: Record<RestoreModelId, string> = {
  [RESTORE_8B]: 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo',
  [RESTORE_70B]: 'meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo',
}

const MODEL_ENV: Record<RestoreModelId, string> = {
  [RESTORE_8B]: 'MYVOW_RESTORE_8B_MODEL',
  [RESTORE_70B]: 'MYVOW_RESTORE_70B_MODEL',
}

/**
 * The Together model string a product id resolves to.
 *
 * Reads the override as a whole `process.env.X` member expression rather than
 * destructuring, so a build step that inlines env vars textually still sees it.
 * An unset or blank override falls back to the base checkpoint; it never
 * resolves to an empty string, which Together would reject with an opaque 404.
 */
export function togetherModelFor(id: RestoreModelId): string {
  const override =
    id === RESTORE_8B
      ? process.env.MYVOW_RESTORE_8B_MODEL
      : process.env.MYVOW_RESTORE_70B_MODEL
  const trimmed = override?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_TOGETHER_MODEL[id]
}

/** The env var name that overrides a given product id, for documentation and errors. */
export function overrideEnvVar(id: RestoreModelId): string {
  return MODEL_ENV[id]
}
