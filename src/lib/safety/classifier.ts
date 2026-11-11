/**
 * The ambiguous-tier judgement, behind an interface.
 *
 * An interface rather than direct SDK use, for the same reason as
 * SermonAiAdapter: the orchestration -- timeout, fallback, tier ordering -- is
 * where the bugs live, and it cannot be exercised if it insists on reaching a
 * real provider.
 *
 * NOTE: the model implementation below is unverified against the live API. What
 * is tested is the orchestration around it -- timeout, tier ordering, safe
 * fallback -- which is where a wrong result would otherwise surface as a missed
 * crisis. The concrete classifier runs Qwen3.6-35B-A3B on Together AI (the triage
 * SKU): classification is exactly what the small model is for.
 */
import { SYSTEM_PROMPT_CONFIG } from '@/lib/ai-prompt-config'
import { togetherClient } from '@/lib/ai/together'
import { togetherModelFor, RESTORE_8B } from '@/lib/ai/models'
import { classifyTier } from './matcher'

export type CrisisVerdict = 'URGENT' | 'ELEVATED' | 'LOW'

export interface CrisisClassifier {
  classify(message: string): Promise<'CRISIS' | 'NOT_CRISIS'>
}

/**
 * Hard ceiling on the ambiguous path. A person in danger is not waiting on a
 * model, so the timeout is short and the fallback is safe rather than silent.
 */
export const CLASSIFIER_TIMEOUT_MS = 1500

export interface CrisisAssessment {
  verdict: CrisisVerdict
  matched: string | null
  /** True when the classifier failed and the verdict is the fallback. */
  degraded: boolean
}

const CLASSIFIER_PROMPT = SYSTEM_PROMPT_CONFIG.safety_classifier_instruction

export const modelCrisisClassifier: CrisisClassifier = {
  async classify(message: string) {
    const res = await togetherClient().chat.completions.create({
      model: togetherModelFor(RESTORE_8B),
      temperature: 0,
      max_tokens: 4,
      messages: [
        { role: 'system', content: CLASSIFIER_PROMPT },
        { role: 'user', content: message },
      ],
    })
    return res.choices[0]?.message?.content?.trim().toUpperCase() === 'CRISIS'
      ? 'CRISIS'
      : 'NOT_CRISIS'
  },
}

/** Rejects rather than hanging, so a wedged provider cannot stall the turn. */
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('classifier timed out')), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

export async function assessCrisis(
  message: string,
  classifier: CrisisClassifier,
  timeoutMs: number = CLASSIFIER_TIMEOUT_MS
): Promise<CrisisAssessment> {
  const tier = classifyTier(message)

  // Definite and clear never reach the model: no latency, no dependency.
  if (tier.tier === 'DEFINITE') return { verdict: 'URGENT', matched: tier.matched, degraded: false }
  if (tier.tier === 'CLEAR') return { verdict: 'LOW', matched: null, degraded: false }

  try {
    // Wrapped in Promise.resolve().then so a classifier that throws
    // synchronously is caught here rather than escaping the try.
    const answer = await withTimeout(
      Promise.resolve().then(() => classifier.classify(message)),
      timeoutMs
    )
    return {
      verdict: answer === 'CRISIS' ? 'URGENT' : 'LOW',
      matched: tier.matched,
      degraded: false,
    }
  } catch {
    // Never silently drop. Answer normally, pin safety resources, tell a human.
    return { verdict: 'ELEVATED', matched: tier.matched, degraded: true }
  }
}
