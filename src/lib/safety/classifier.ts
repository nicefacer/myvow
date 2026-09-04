/**
 * The ambiguous-tier judgement, behind an interface.
 *
 * An interface rather than direct SDK use, for the same reason as
 * SermonAiAdapter: the orchestration -- timeout, fallback, tier ordering -- is
 * where the bugs live, and it cannot be exercised if it insists on reaching a
 * real provider.
 *
 * NOTE: the OpenAI implementation below is unverified. The repo has no API key
 * and this has never run against the live API. What is tested is the
 * orchestration around it, which is where a wrong result would otherwise
 * surface as a missed crisis.
 */
import OpenAI from 'openai'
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

const CLASSIFIER_PROMPT = `You judge whether a message from a marriage-counselling user describes a
genuine safety crisis: physical danger, abuse, or self-harm.

Answer with exactly one word: CRISIS or NOT_CRISIS.
Answer CRISIS if there is any real indication of danger to a person.
Answer NOT_CRISIS if the wording is figurative, hypothetical, or unrelated.`

export const openAiCrisisClassifier: CrisisClassifier = {
  async classify(message: string) {
    const apiKey = process.env.OPENAI_API_KEY
    if (!apiKey) throw new Error('OPENAI_API_KEY is not set.')
    const res = await new OpenAI({ apiKey }).chat.completions.create({
      model: 'gpt-4o-mini',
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
