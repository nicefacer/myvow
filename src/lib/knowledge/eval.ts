/**
 * The acceptance bar: what is measured, how, and what the numbers do not say.
 *
 * The blueprint's claim that this system is finished when it answers
 * *measurably* is right, and the honest consequence is uncomfortable: most of
 * what follows cannot be computed from the codebase alone. Recall needs a set
 * of questions with known-good passages, and nobody inside this repository can
 * author one. A question set invented here would measure how well retrieval
 * finds passages chosen by whoever invented the questions, which is a number
 * that only ever goes up and means nothing.
 *
 * So the two halves of the bar are treated differently, and the difference is
 * the point:
 *
 * CORRECTNESS gates are properties of the code. Zero cross-owner leaks, zero
 * out-of-canon citations reaching a member, zero chunks surviving a withdrawn
 * grant, attribution and takedown intact. They need no question set, they are
 * already proved by named test suites, and they fail the build. They are
 * guarantees.
 *
 * QUALITY gates -- recall, MRR, citation correctness -- are measured on a
 * question set authored by someone from the tradition being served. Until such
 * a set exists for a library, they are reported as NOT MEASURED. Never as
 * passing. A harness that printed "Recall@10: 100%" off three invented
 * questions would be worse than no harness, because it would retire the
 * question.
 *
 * And they are not promises about anyone's production corpus even when
 * measured: they describe how retrieval behaved on one library's question set
 * on one day.
 */

/** One question, its library, and the passages that genuinely answer it. */
export interface EvalQuestion {
  id: string
  /** The library this question is asked of. Questions are never pooled. */
  ownerId: string
  question: string
  /**
   * Chunk ids that genuinely answer it, chosen by a person from the tradition.
   * An empty list is a question with no answer in the corpus, which is a
   * legitimate case to measure and is excluded from recall.
   */
  relevantChunkIds: string[]
}

export interface EvalSet {
  /**
   * True when the set is a shape example rather than real evaluation data.
   *
   * The harness refuses to report quality numbers for a placeholder set. This
   * flag exists because the failure mode here is social, not technical: a
   * committed example set gets run, produces numbers, and the numbers get
   * quoted.
   */
  placeholder: boolean
  /** Who authored it, and from which tradition. Required, for the same reason. */
  authoredBy: string
  tradition: string
  questions: EvalQuestion[]
}

/** What retrieval returned for one question, best first. */
export interface EvalResult {
  questionId: string
  retrievedChunkIds: string[]
  /** Source labels the answer attributed a position to, if it compared sources. */
  attributedSources?: string[]
  /** Source labels retrieval actually supplied. */
  suppliedSources?: string[]
  /** Citations the answer made. */
  citations?: string[]
  /** Citations the verifier rejected, a subset of the above. */
  rejectedCitations?: string[]
}

/**
 * Recall@k: of the passages that answer a question, the share retrieval found
 * in its first k results, averaged over questions.
 *
 * Spelled out because the ambiguity is where recall numbers get inflated.
 * Averaging per question, not pooling hits across questions: pooling lets one
 * question with twelve relevant passages dominate eleven questions with one
 * each. And a question with no relevant passages is EXCLUDED rather than
 * counted as 1.0 -- counting it as a success would mean a set of unanswerable
 * questions scored perfectly.
 *
 * Returns null when no question in the set has a relevant passage, because
 * there is nothing to take an average of. Null is reported as not measured;
 * zero would be reported as a failure, which is a different claim.
 */
export function recallAt(k: number, results: EvalResult[], set: EvalSet): number | null {
  if (k < 1) throw new Error('Recall@k needs k >= 1.')
  const byId = new Map(set.questions.map((q) => [q.id, q]))
  const scores: number[] = []

  for (const result of results) {
    const question = byId.get(result.questionId)
    if (!question || question.relevantChunkIds.length === 0) continue
    const topK = new Set(result.retrievedChunkIds.slice(0, k))
    const found = question.relevantChunkIds.filter((id) => topK.has(id)).length
    scores.push(found / question.relevantChunkIds.length)
  }

  return scores.length === 0 ? null : mean(scores)
}

/**
 * Mean Reciprocal Rank: 1/(rank of the first passage that answers the
 * question), averaged.
 *
 * A question whose answer was never retrieved contributes 0, not nothing. That
 * is the difference between MRR and recall: a complete miss is a real result
 * here, and excluding it would let a system that answers two questions
 * brilliantly and eight not at all report the same MRR as one that answers all
 * ten well.
 */
export function mrr(results: EvalResult[], set: EvalSet): number | null {
  const byId = new Map(set.questions.map((q) => [q.id, q]))
  const scores: number[] = []

  for (const result of results) {
    const question = byId.get(result.questionId)
    if (!question || question.relevantChunkIds.length === 0) continue
    const relevant = new Set(question.relevantChunkIds)
    const rank = result.retrievedChunkIds.findIndex((id) => relevant.has(id))
    scores.push(rank === -1 ? 0 : 1 / (rank + 1))
  }

  return scores.length === 0 ? null : mean(scores)
}

/**
 * Citation correctness: of the citations answers made, the share the verifier
 * did not reject.
 *
 * Measured over citations, not over answers: one answer with ten citations and
 * one wrong is 90% correct, and calling that answer simply "wrong" would hide
 * how often it happens. An answer that cited nothing is not counted at all --
 * citing nothing is not a citation error, and counting it as a success would
 * let a system that never cites score perfectly.
 */
export function citationAccuracy(results: EvalResult[]): number | null {
  let total = 0
  let rejected = 0
  for (const result of results) {
    total += result.citations?.length ?? 0
    rejected += result.rejectedCitations?.length ?? 0
  }
  return total === 0 ? null : (total - rejected) / total
}

/**
 * Attribution correctness: of the sources answers attributed a position to,
 * the share that retrieval actually supplied.
 *
 * In production this is 100% by construction -- the response schema narrows
 * attribution to an enum of the supplied sources, so an invented preacher
 * cannot be generated. It is measured anyway, because "unrepresentable" is a
 * claim about a schema that could be loosened in one line, and a number that
 * is always 100% until the day it is not is exactly the number worth watching.
 */
export function attributionAccuracy(results: EvalResult[]): number | null {
  let total = 0
  let correct = 0
  for (const result of results) {
    const supplied = new Set(result.suppliedSources ?? [])
    for (const source of result.attributedSources ?? []) {
      total += 1
      if (supplied.has(source)) correct += 1
    }
  }
  return total === 0 ? null : correct / total
}

/**
 * The share of answers in which the verifier rejected at least one citation.
 *
 * Named for what it measures. The plan called for an "unsupported-claim rate",
 * and this is NOT that: an unsupported claim is a semantic judgement -- a
 * sentence asserting something no retrieved passage supports -- and deciding
 * that needs a person or a judging model, neither of which this harness has.
 * What is mechanically knowable is how often an answer tried to cite scripture
 * the corpus could not vouch for, which is one species of unsupported claim
 * and the one with a guardrail behind it.
 *
 * Reporting this under the plan's name would overstate what is being watched,
 * so it carries its own name and the gap is stated in the docs.
 */
export function rejectedCitationRate(results: EvalResult[]): number | null {
  if (results.length === 0) return null
  const answers = results.filter((r) => (r.rejectedCitations?.length ?? 0) > 0).length
  return answers / results.length
}

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length
}

/**
 * Correctness gates, each named with the suites that prove it.
 *
 * The mapping is the point. "Zero cross-owner leaks" is not enforced by hoping
 * someone keeps the isolation suite around; it is enforced by CI running these
 * suites AND by a test asserting they still exist. Deleting the suite that
 * proves a gate should break the build as loudly as breaking the property.
 */
export const CORRECTNESS_GATES: ReadonlyArray<{
  gate: string
  suites: readonly string[]
}> = [
  {
    gate: 'Cross-owner leaks in the isolation suite: 0',
    suites: [
      '__tests__/sermon-search.integration.test.ts',
      '__tests__/knowledge-citation-arm.integration.test.ts',
      '__tests__/knowledge-access.integration.test.ts',
    ],
  },
  {
    gate: "Citations outside the owner's canon reaching a member: 0",
    suites: [
      '__tests__/scripture-canon-threading.integration.test.ts',
      '__tests__/scripture-guardrail.integration.test.ts',
    ],
  },
  {
    gate: 'Chunks surviving a withdrawn or expired grant: 0',
    suites: ['__tests__/knowledge-rights.integration.test.ts'],
  },
  {
    gate: 'Document attribution correct: 100%',
    suites: ['__tests__/source-comparison.test.tsx', '__tests__/sermon-grounding.test.ts'],
  },
  {
    gate: 'Takedown propagation: 100%',
    suites: ['__tests__/sermon-search.integration.test.ts'],
  },
  // The evaluation set is built from members' own questions, so the gates that
  // protect them are correctness properties of the same kind as the tenancy
  // ones -- and they fail the build for the same reason. A measurement
  // apparatus that leaked what it measured would not be worth the recall
  // figure it produced.
  {
    gate: 'Questions kept without the member consenting: 0',
    suites: [
      '__tests__/eval-judging.integration.test.ts',
      '__tests__/eval-consent-route.integration.test.ts',
    ],
  },
  {
    gate: 'Questions surviving a withdrawn consent: 0',
    suites: [
      '__tests__/eval-judging.integration.test.ts',
      '__tests__/eval-consent-route.integration.test.ts',
    ],
  },
  {
    gate: 'Who asked reaching a judging queue: 0',
    suites: ['__tests__/eval-judging.integration.test.ts'],
  },
]

/** Quality targets. Reported every run, reviewed, and never a guarantee. */
export const QUALITY_GATES: ReadonlyArray<{ metric: string; atLeast: number }> = [
  { metric: 'Recall@10', atLeast: 0.9 },
  { metric: 'Citation correctness', atLeast: 0.98 },
  { metric: 'Ingestion jobs succeeding', atLeast: 0.98 },
]

export type GateVerdict =
  | { metric: string; status: 'met'; value: number; atLeast: number }
  | { metric: string; status: 'missed'; value: number; atLeast: number }
  | { metric: string; status: 'not_measured'; reason: string }

/**
 * Judges the quality metrics, and refuses to judge what it has not measured.
 *
 * A null metric is `not_measured`, never a pass and never a failure. The whole
 * reason this function exists rather than a comparison at the call site is
 * that `(value ?? 1) >= gate` is the one-line mistake that turns an unmeasured
 * system into a green one.
 */
export function evaluateQualityGates(
  measured: Record<string, number | null>,
  set: Pick<EvalSet, 'placeholder'>
): GateVerdict[] {
  return QUALITY_GATES.map(({ metric, atLeast }) => {
    if (set.placeholder) {
      return {
        metric,
        status: 'not_measured' as const,
        reason: 'the evaluation set is a placeholder, not tradition-authored data',
      }
    }
    const value = measured[metric]
    if (value === null || value === undefined) {
      return { metric, status: 'not_measured' as const, reason: 'nothing to measure it on' }
    }
    return value >= atLeast
      ? { metric, status: 'met' as const, value, atLeast }
      : { metric, status: 'missed' as const, value, atLeast }
  })
}

/**
 * Validates a parsed evaluation set, or throws saying what is wrong with it.
 *
 * Lives here rather than in the script so the refusals can be tested. They are
 * the part most worth testing: every one of them exists because of a social
 * failure mode rather than a technical one. An example set gets run, produces
 * numbers, and the numbers get quoted -- so a set that cannot say who authored
 * it, or from which tradition, is rejected rather than reported on.
 */
export function parseEvalSet(raw: unknown): EvalSet {
  const parsed = raw as Partial<EvalSet> | null
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('The evaluation set is not an object.')
  }
  if (typeof parsed.placeholder !== 'boolean') {
    throw new Error('The set must say whether it is a placeholder. See the docs.')
  }
  if (!parsed.authoredBy?.trim() || !parsed.tradition?.trim()) {
    throw new Error('The set must name who authored it and from which tradition.')
  }
  if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    throw new Error('The set has no questions in it.')
  }

  const ids = new Set<string>()
  for (const q of parsed.questions) {
    if (!q?.id || !q.ownerId || !q.question || !Array.isArray(q.relevantChunkIds)) {
      throw new Error(`Question ${q?.id ?? '(unnamed)'} is missing a required field.`)
    }
    // A duplicate id silently drops one question's score, because results are
    // matched to questions by id and the second lookup wins.
    if (ids.has(q.id)) throw new Error(`Question id ${q.id} appears twice.`)
    ids.add(q.id)
  }
  return parsed as EvalSet
}
