/**
 * Course scoring.
 *
 * Pure and deterministic, because a church relies on the result. When a couple
 * disputes a fail, the answer has to be a re-runnable calculation rather than
 * a model's opinion -- and model drift must never silently change who passes.
 *
 * Reflection questions carry no points and cannot fail anyone. The AI's
 * assessment of them is a draft a human reads, never an input to this
 * function.
 */

const BPS_DENOMINATOR = 10_000

export interface ScorableQuestion {
  id: string
  kind: 'OBJECTIVE' | 'REFLECTION'
  points: number
}

export interface ScorableAnswer {
  questionId: string
  /** Null for reflection answers, which are never marked. */
  isCorrect: boolean | null
}

export function scoreObjective(
  questions: ScorableQuestion[],
  answers: ScorableAnswer[]
): { pointsAwarded: number; pointsAvailable: number; scoreBps: number } {
  const objective = questions.filter((q) => q.kind === 'OBJECTIVE')

  for (const q of objective) {
    if (!Number.isInteger(q.points) || q.points < 0) {
      throw new Error(`Question ${q.id} has invalid points: ${q.points}`)
    }
  }

  const byQuestion = new Map(answers.map((a) => [a.questionId, a]))

  const pointsAvailable = objective.reduce((sum, q) => sum + q.points, 0)
  const pointsAwarded = objective.reduce(
    // An unanswered question is wrong, not skipped: leaving it out must not
    // make a paper easier.
    (sum, q) => sum + (byQuestion.get(q.id)?.isCorrect === true ? q.points : 0),
    0
  )

  // No objective questions means nothing to get wrong. A purely reflective
  // curriculum is a legitimate design and should not need a sham quiz.
  const scoreBps =
    pointsAvailable === 0
      ? BPS_DENOMINATOR
      : Math.floor((pointsAwarded * BPS_DENOMINATOR) / pointsAvailable)

  return { pointsAwarded, pointsAvailable, scoreBps }
}

export function hasPassed(scoreBps: number, passMarkBps: number): boolean {
  return scoreBps >= passMarkBps
}
