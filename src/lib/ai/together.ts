/**
 * The clients that reach Meta Llama on Together AI.
 *
 * Two SDKs are in use across the codebase and both are OpenAI-compatible, so
 * both can point at Together's OpenAI-compatible endpoint:
 *
 *   - the `openai` package        -> togetherClient()  (chat completions)
 *   - the Vercel AI SDK (`ai`)    -> restoreModel(id)  (generateText/Object)
 *
 * One module builds both from one base URL and one key, so there is a single
 * place that knows we are on Together and a single place a key is read. The
 * product-to-Together id mapping lives next door in ./models.
 *
 * The key is read lazily, inside the functions, never at import: a module that
 * threw on import because an env var was unset would take down every route that
 * imports it, including ones that never call a model. A missing key fails at
 * the call, by name, with the variable to set.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import OpenAI from 'openai'
import { createOpenAI } from '@ai-sdk/openai'
import type { LanguageModel } from 'ai'
import { RESTORE_8B, RESTORE_70B, togetherModelFor, type RestoreModelId } from './models'

export { RESTORE_8B, RESTORE_70B, type RestoreModelId }

/** Together's OpenAI-compatible base URL. Overridable for a proxy or a mock. */
export const TOGETHER_BASE_URL = process.env.TOGETHER_BASE_URL?.trim() || 'https://api.together.xyz/v1'

/**
 * The key, or a clear failure.
 *
 * TOGETHER_API_KEY only -- MyVow does not use OpenAI. The message names the
 * variable so a missing key is a one-line fix, not a spelunking session.
 */
export function togetherApiKey(): string {
  const key = process.env.TOGETHER_API_KEY?.trim()
  if (!key) {
    throw new Error('TOGETHER_API_KEY is not set. MyVow serves its models through Together AI.')
  }
  return key
}

/** True when a key is present, for callers that degrade instead of throwing. */
export function hasTogetherKey(): boolean {
  return Boolean(process.env.TOGETHER_API_KEY?.trim())
}

/**
 * An `openai`-SDK client pointed at Together.
 *
 * The SDK is only the transport; the base URL is what makes every request go
 * to Together rather than OpenAI. Used by the chat-completions call sites
 * (the safety classifier and the covenant-plan personaliser).
 */
export function togetherClient(): OpenAI {
  return new OpenAI({ apiKey: togetherApiKey(), baseURL: TOGETHER_BASE_URL })
}

/**
 * The Vercel AI SDK provider, memoised.
 *
 * The provider id is left as the default 'openai' on purpose: the AI SDK keys
 * its structured-output options (providerOptions.openai.strictJsonSchema) by
 * provider id, and the chat route relies on that flag to keep the scripture
 * allowlist enum constraining generation. Renaming the provider would silently
 * drop that option. Only the transport changes; the option contract does not.
 */
let providerSingleton: ReturnType<typeof createOpenAI> | null = null
function provider() {
  if (!providerSingleton) {
    providerSingleton = createOpenAI({ apiKey: togetherApiKey(), baseURL: TOGETHER_BASE_URL })
  }
  return providerSingleton
}

/** A Vercel AI SDK model handle for a product id, e.g. restoreModel(RESTORE_70B). */
export function restoreModel(id: RestoreModelId): LanguageModel {
  return provider()(togetherModelFor(id))
}
