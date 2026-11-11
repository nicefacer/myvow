/**
 * The models the product runs on, and where they are served.
 *
 * MyVow's base model is Qwen3.6-35B-A3B (Apache 2.0), served through Together
 * AI. There is one base model and no size variants. What the two product ids
 * name is two jobs, not two checkpoints:
 *
 *   myvow-restore-8b   triage, classification, screening
 *   myvow-restore-70b  full pastoral guidance and plans
 *
 * Those ids keep their historical names because they are persisted: the
 * default on ChatRestoreSubscription.model, what a token-metering row records,
 * and what the chat route validates against. The "8b" and "70b" in them are no
 * longer parameter counts, and nothing user-facing prints them -- the pricing
 * page and the workspace model picker show the labels in src/lib/pricing.ts.
 *
 * Nothing here talks to OpenAI. Together AI exposes an OpenAI-compatible API,
 * so both the `openai` SDK (pointed at Together's base URL) and the Vercel AI
 * SDK (through a Together provider) can reach it; src/lib/ai/together.ts builds
 * those clients from the ids below.
 *
 * Both ids resolve to the same checkpoint today. They stay separately
 * overridable because the specialised models are made by training that one
 * base on different corpora, so triage and guidance become two fine-tune ids
 * over one checkpoint -- a deployment variable, not a code change, and no call
 * site has to learn the new name.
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
 * Both run the base Qwen3.6-35B-A3B checkpoint on Together AI -- no fine-tune
 * exists yet; that is a post-raise step. When one does, set
 * MYVOW_RESTORE_8B_MODEL / MYVOW_RESTORE_70B_MODEL to the Together fine-tune id
 * and nothing else moves.
 *
 * The FP8 handle is the one Together documents for this checkpoint. Together
 * offers it for fine-tuning and on dedicated endpoints; if serverless is not
 * enabled for the account, point the two env vars at the dedicated endpoint
 * (or another host) and no call site changes.
 */
const DEFAULT_TOGETHER_MODEL: Record<RestoreModelId, string> = {
  [RESTORE_8B]: 'Qwen/Qwen3.6-35B-A3B-FP8',
  [RESTORE_70B]: 'Qwen/Qwen3.6-35B-A3B-FP8',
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
