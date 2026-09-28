/**
 * Deterministic quiz scoring, shared by the player (instant feedback) and,
 * from Slice 11, the server (the recorded result). Pure so the two can never
 * disagree and so pass/fail is reproducible -- the same rule the platform
 * certificate courses follow: the AI never decides a score.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Question } from './schemas'

/** A learner's answer: chosen indexes for choice questions, text for fill-in. */
export type Answer = { selected?: number[]; text?: string }

export function normaliseAnswerText(s: string): string {
  return s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function isAnswerCorrect(q: Question, answer: Answer | undefined): boolean {
  if (!answer) return false
  switch (q.kind) {
    case 'FILL_BLANK': {
      const given = normaliseAnswerText(answer.text ?? '')
      return given.length > 0 && q.acceptedAnswers.some((a) => normaliseAnswerText(a) === given)
    }
    case 'MULTI_SELECT': {
      const chosen = [...new Set(answer.selected ?? [])].sort((a, b) => a - b)
      const correct = [...q.correct].sort((a, b) => a - b)
      return chosen.length === correct.length && chosen.every((v, i) => v === correct[i])
    }
    case 'MULTIPLE_CHOICE':
    case 'TRUE_FALSE':
    default: {
      const chosen = answer.selected ?? []
      return chosen.length === 1 && q.correct.length === 1 && chosen[0] === q.correct[0]
    }
  }
}

export type QuizResult = {
  correct: number
  total: number
  /** Whole percent, rounded down so a pass is never granted by rounding. */
  percent: number
  passed: boolean
  perQuestion: Record<string, boolean>
}

export function scoreQuiz(questions: Question[], answers: Record<string, Answer>, passMarkPct: number): QuizResult {
  const perQuestion: Record<string, boolean> = {}
  let correct = 0
  for (const q of questions) {
    const ok = isAnswerCorrect(q, answers[q.id])
    perQuestion[q.id] = ok
    if (ok) correct += 1
  }
  const total = questions.length
  const percent = total === 0 ? 0 : Math.floor((correct * 100) / total)
  return { correct, total, percent, passed: total > 0 && percent >= passMarkPct, perQuestion }
}
