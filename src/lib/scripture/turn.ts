/**
 * The whole decision for one assistant turn, in one testable place.
 *
 * It used to live inline in the route's onFinish, with the verse lookup inside
 * the same try. A lookup failure -- table missing, timeout, pool exhausted --
 * was caught, logged, and the raw unverified object saved, skipping the
 * allowlist check that needs no database at all. That is fail-open in the one
 * place the design says fail closed, and no test could reach it.
 *
 * Every failure below has a test.
 */
import { type CanonId } from '@/lib/scripture/books'
import type { Citation } from '@/lib/scripture/citations'
import {
  verifyResponse,
  sanitiseResponse,
  citationsIn,
  stripAllCitationSentences,
  type Violation,
  type VerifyResult,
  type VerifyInput,
} from '@/lib/scripture/verify'

export interface TurnEvent {
  verdictKind: string
  ruleId: string
}

export interface TurnResult {
  /** Null means: do not send this turn. The caller sends the scripted fallback. */
  persisted: unknown | null
  violations: Violation[]
  events: TurnEvent[]
}

export interface TurnInput {
  object: unknown
  allowlist: string[]
  lookupVerses: (citations: Citation[]) => Promise<Map<string, string>>
  sermonText?: string
  /**
   * Which canon this member's library reads. See src/lib/scripture/context.ts.
   *
   * Reaches both the citation scan and the verifier, so a book another
   * tradition receives is resolved consistently in each: resolving it in one
   * and not the other would report a verse as unlisted when it was really
   * outside the canon, or the reverse.
   */
  canon?: CanonId
  /** Seam for testing the verifier-throws path. Defaults to the real verifier. */
  verifyImpl?: (input: VerifyInput) => VerifyResult
}

export async function verifyAndSanitiseTurn(input: TurnInput): Promise<TurnResult> {
  // No object means strict decoding rejected the schema, or generation failed.
  // There is nothing to check and nothing safe to send.
  if (input.object === undefined || input.object === null) {
    return {
      persisted: null,
      violations: [],
      events: [{ verdictKind: 'model_output', ruleId: 'schema_rejected' }],
    }
  }

  let verses: Map<string, string>
  try {
    verses = await input.lookupVerses(citationsIn(input.object, input.canon))
  } catch {
    // The wording question cannot be asked. The allowlist check does not need
    // the database and still runs below.
    verses = new Map()
  }

  const verify = input.verifyImpl ?? verifyResponse

  try {
    const verdict = verify({
      response: input.object,
      allowlist: input.allowlist,
      verses,
      canon: input.canon,
      sermonText: input.sermonText,
    })

    if (verdict.ok) {
      return { persisted: input.object, violations: [], events: [] }
    }

    return {
      persisted: sanitiseResponse(input.object, verdict.violations, input.allowlist),
      violations: verdict.violations,
      events: verdict.violations.map((v) => ({
        verdictKind: 'scripture_integrity',
        // A misquote the model repeated from the church's own sermon is named
        // apart, because the fix is a corrected transcript, not a prompt.
        ruleId: v.echoesSermon ? `scripture.sermon_${v.kind}` : `scripture.${v.kind}`,
      })),
    }
  } catch {
    // We cannot say which citations were sound, so none of them survive.
    return {
      persisted: stripAllCitationSentences(input.object),
      violations: [],
      events: [{ verdictKind: 'scripture_integrity', ruleId: 'scripture.verifier_failed' }],
    }
  }
}
